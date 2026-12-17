import asyncio
import time
from unittest import mock

from asgiref.sync import sync_to_async
from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import TestCase, TransactionTestCase
from rest_framework.authtoken.models import Token

from decks.models import Card, Deck, DeckCard, Edition
from tables import closer, consumers, state, store
from tables.models import TableGame
from tables.routing import websocket_urlpatterns

app = URLRouter(websocket_urlpatterns)

def saved_table(code: str, data: dict) -> None:
    """Mesa salva no banco (servidor reiniciado), com os lugares como store.save_table grava."""
    from tables.models import TableSeat

    TableGame.objects.create(code=code, data=data)
    TableSeat.objects.bulk_create(TableSeat(table_id=code, user_id=int(uid)) for uid in data["seats"] if int(uid) > 0)



def make_user(name):
    user = get_user_model().objects.create_user(username=name, email=f"{name}@x.com", password="pw-123456")
    return Token.objects.create(user=user).key


def make_deck():
    ed = Edition.objects.create(code="TST", name="Test")
    deck = Deck.objects.create(name="Test Deck", slug="test-deck", edition=ed)
    for i, (name, qty, cmd) in enumerate([("Boss", 1, True), ("Forest", 30, False), ("Bear", 69, False)]):
        card = Card.objects.create(
            scryfall_id=f"00000000-0000-0000-0000-0000000000{i:02d}", name=name, image_normal=f"https://img/{name}.jpg"
        )
        DeckCard.objects.create(deck=deck, card=card, quantity=qty, is_commander=cmd)
    return deck.slug


class TableSocketTests(TransactionTestCase):
    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    async def open(self, token, code="ABCD"):
        ws = WebsocketCommunicator(app, f"/ws/tables/{code}/")
        connected, _ = await ws.connect()
        self.assertTrue(connected)
        await ws.send_json_to({"type": "auth", "token": token})
        return ws

    async def latest(self, ws):
        """Última mensagem que chegou (descarta as anteriores)."""
        msg = await ws.receive_json_from()
        while not await ws.receive_nothing(timeout=0.05):
            msg = await ws.receive_json_from()
        return msg

    def player(self, msg, name):
        return next(p for p in msg["players"] if p["name"] == name)

    async def test_life_syncs_between_players(self):
        ana, beto = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("beto")
        a = await self.open(ana)
        first = await a.receive_json_from()
        self.assertEqual(self.player(first, "ana")["life"], 40)
        b = await self.open(beto)
        joined = await self.latest(b)
        self.assertEqual([(p["name"], p["seat"]) for p in joined["players"]], [("ana", 1), ("beto", 2)])
        await self.latest(a)
        await b.send_json_to({"type": "life", "delta": -3})
        seen = await self.latest(a)
        self.assertEqual(self.player(seen, "beto")["life"], 37)
        self.assertEqual(seen["log"][-1]["kind"], "life")
        await b.disconnect()
        left = await self.latest(a)
        self.assertFalse(self.player(left, "beto")["online"])
        await a.disconnect()

    async def test_deck_draw_and_hidden_hand(self):
        slug = await sync_to_async(make_deck)()
        ana, beto = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("beto")
        a, b = await self.open(ana), await self.open(beto)
        await self.latest(a)
        await self.latest(b)

        await a.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
        mine = self.player(await self.latest(a), "ana")
        self.assertEqual(mine["counts"]["library"], 99)
        self.assertEqual([(c["name"], c["x"], c["y"]) for c in mine["battlefield"]], [("Boss", 0.0, 0.0)])
        await self.latest(b)

        await a.send_json_to({"type": "draw", "n": 7})
        mine = self.player(await self.latest(a), "ana")
        theirs = self.player(await self.latest(b), "ana")
        self.assertEqual(len(mine["hand"]), 7)
        self.assertIsNone(theirs["hand"])  # beto não vê a mão da ana
        self.assertEqual(theirs["counts"]["hand"], 7)

        card = mine["hand"][0]["id"]
        await a.send_json_to({"type": "move", "card": card, "to": "battlefield", "x": 0.25, "y": 0.75})
        theirs = self.player(await self.latest(b), "ana")
        self.assertEqual([(c["id"], c["x"], c["y"]) for c in theirs["battlefield"]][-1], (card, 0.25, 0.75))
        await self.latest(a)

        await a.send_json_to({"type": "tap", "card": card})
        self.assertTrue(self.player(await self.latest(b), "ana")["battlefield"][-1]["tapped"])
        await self.latest(a)

        # beto pode virar a carta da ana no campo (fica no log), mas não arrastar nem mexer na mão dela
        await b.send_json_to({"type": "tap", "card": card})
        self.assertFalse(self.player(await self.latest(b), "ana")["battlefield"][-1]["tapped"])
        await self.latest(a)
        await b.send_json_to({"type": "move", "card": card, "to": "battlefield", "x": 0.1, "y": 0.1})
        self.assertEqual(await b.receive_json_from(), {"type": "error", "code": "not_your_card", "ack": 0})
        await b.send_json_to({"type": "move", "card": mine["hand"][2]["id"], "to": "graveyard"})
        self.assertEqual(await b.receive_json_from(), {"type": "error", "code": "not_your_card", "ack": 0})

        # mão → grimório não revela o nome no log
        hidden = mine["hand"][1]["id"]
        await a.send_json_to({"type": "move", "card": hidden, "to": "library", "position": "bottom"})
        log = (await self.latest(b))["log"]
        self.assertIsNone(log[-1]["card"])
        await a.disconnect()
        await b.disconnect()

    async def test_each_applies_to_selected_cards(self):
        """Várias cartas selecionadas: a ação vale para todas (uma mensagem, um desfazer)."""
        slug = await sync_to_async(make_deck)()
        ana, beto = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("beto")
        a, b = await self.open(ana), await self.open(beto)
        await self.latest(a)
        await self.latest(b)
        for ws in (a, b):
            await ws.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
            await self.latest(a)
            await self.latest(b)
        await a.send_json_to({"type": "draw_to", "n": 2, "to": "battlefield"})
        mine = [c["id"] for c in self.player(await self.latest(a), "ana")["battlefield"]]
        beto_card = self.player(await self.latest(b), "beto")["battlefield"][0]["id"]  # o comandante dele

        # +1/+1 em todas (a do beto fica de fora: só quem controla mexe nos marcadores)
        await a.send_json_to({"type": "each", "cards": [*mine, beto_card],
                              "action": {"type": "counter", "kind": "+1/+1", "delta": 1}})
        seen = await self.latest(a)
        self.assertEqual([c["counters"].get("+1/+1") for c in self.player(seen, "ana")["battlefield"]], [1, 1, 1])
        self.assertEqual(self.player(seen, "beto")["battlefield"][0]["counters"], {})
        self.assertEqual(seen["undo"]["count"], 3)  # deck, pôr no campo e o lote: o lote é um desfazer só
        await self.latest(b)

        # inverter vale também para a carta do oponente; tipo que não vale em lote é recusado
        await a.send_json_to({"type": "each", "cards": [mine[0], beto_card], "action": {"type": "invert"}})
        seen = await self.latest(a)
        self.assertTrue(self.player(seen, "ana")["battlefield"][0]["inverted"])
        self.assertTrue(self.player(seen, "beto")["battlefield"][0]["inverted"])
        await a.send_json_to({"type": "each", "cards": mine, "action": {"type": "draw"}})
        self.assertEqual(await a.receive_json_from(), {"type": "error", "code": "invalid", "ack": 0})
        await a.disconnect()
        await b.disconnect()

    async def test_state_survives_restart(self):
        slug = await sync_to_async(make_deck)()
        ana = await sync_to_async(make_user)("ana")
        a = await self.open(ana)
        await self.latest(a)
        await a.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
        await self.latest(a)
        await a.send_json_to({"type": "draw", "n": 3})
        await self.latest(a)
        await a.disconnect()
        state.TABLES.clear()  # servidor reiniciou: memória vazia
        self.assertTrue(await sync_to_async(TableGame.objects.filter(code="ABCD").exists)())
        again = await self.open(ana)
        mine = self.player(await self.latest(again), "ana")
        self.assertEqual(len(mine["hand"]), 3)
        self.assertEqual(mine["counts"]["library"], 96)
        await again.disconnect()

    async def test_bad_token_is_closed(self):
        ws = await self.open("nope")
        # o motivo chega antes numa mensagem (o quadro de fechamento às vezes se perde no caminho)
        self.assertEqual(await ws.receive_json_from(), {"type": "bye", "code": 4401})
        out = await ws.receive_output()
        self.assertEqual(out, {"type": "websocket.close", "code": 4401})

    async def test_fifth_player_is_refused(self):
        socks = []
        for name in ["p1", "p2", "p3", "p4"]:
            ws = await self.open(await sync_to_async(make_user)(name))
            # Espera sentar: sem isso, a entrada do quinto às vezes terminava antes da do quarto e
            # o quinto pegava o último lugar (o teste esperava um fechamento que não vinha)
            self.assertEqual((await ws.receive_json_from(timeout=5))["type"], "state")
            socks.append(ws)
        extra = await self.open(await sync_to_async(make_user)("p5"))
        while (out := await extra.receive_output())["type"] != "websocket.close":
            pass
        self.assertEqual(out["code"], 4403)
        for ws in socks:
            await ws.disconnect()

    async def test_invalid_actions(self):
        ws = await self.open(await sync_to_async(make_user)("ana"))
        await ws.receive_json_from()
        await ws.send_json_to({"type": "life", "delta": 5000})
        self.assertEqual(await ws.receive_json_from(), {"type": "error", "code": "bad_delta", "ack": 0})
        await ws.send_json_to({"type": "draw"})
        self.assertEqual(await ws.receive_json_from(), {"type": "error", "code": "library_empty", "ack": 0})
        await ws.send_json_to({"type": "load_deck", "kind": "precon", "ref": "nope"})
        self.assertEqual(await ws.receive_json_from(), {"type": "error", "code": "deck_not_found", "ack": 0})
        await ws.disconnect()


class AbuseLimitTests(TransactionTestCase):
    """Limites da mesa virtual contra abuso: ritmo de ações, tamanho, mesas por conta e no servidor."""

    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    async def open(self, token, code="ABCD", spectate=False):
        ws = WebsocketCommunicator(app, f"/ws/tables/{code}/")
        connected, _ = await ws.connect()
        self.assertTrue(connected)
        await ws.send_json_to({"type": "auth", "token": token, "spectate": spectate})
        return ws

    async def bye_code(self, ws):
        msg = await ws.receive_json_from()
        while msg["type"] != "bye":
            msg = await ws.receive_json_from()
        return msg["code"]

    async def test_flood_gets_too_fast_then_kicked(self):
        ana = await sync_to_async(make_user)("ana")
        a = await self.open(ana)
        await a.receive_json_from()
        # Sem recarga do balde durante o teste: o resultado não depende da velocidade da máquina
        with mock.patch.object(consumers, "KICK_AFTER", 20), mock.patch.object(consumers, "RATE", 0.0):
            for i in range(int(consumers.BURST) + 25):
                await a.send_json_to({"type": "life", "delta": -1, "cid": i + 1})
            codes = []
            while True:
                msg = await a.receive_json_from()
                if msg["type"] == "error":
                    codes.append(msg["code"])
                if msg["type"] == "bye":
                    break
        self.assertIn("too_fast", codes)
        self.assertEqual(msg["code"], 4429)
        # só as ações dentro do limite mexeram na vida
        self.assertEqual(state.TABLES["ABCD"].seat_of(next(iter(state.TABLES["ABCD"].online)))["life"],
                         state.STARTING_LIFE - int(consumers.BURST))

    async def test_huge_message_is_refused(self):
        ana = await sync_to_async(make_user)("ana")
        a = await self.open(ana)
        await a.receive_json_from()
        await a.send_to(text_data='{"type":"chat","text":"' + "x" * (consumers.MAX_MESSAGE + 10) + '"}')
        self.assertEqual(await self.bye_code(a), 4413)

    async def test_tables_per_account_and_server_full(self):
        ana, beto = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("beto")
        with mock.patch.object(state, "TABLES_PER_USER", 2), mock.patch.object(state, "MAX_TABLES", 3):
            for code in ("MESA1", "MESA2"):
                await (await self.open(ana, code)).receive_json_from()
            self.assertEqual(await self.bye_code(await self.open(ana, "MESA3")), 4430)
            # entrar numa mesa que já existe não conta como abrir mesa nova
            first = await (await self.open(ana, "MESA1")).receive_json_from()
            self.assertEqual(first["type"], "state")
            await (await self.open(beto, "MESA4")).receive_json_from()
            self.assertEqual(await self.bye_code(await self.open(beto, "MESA5")), 4503)

    async def test_new_tab_replaces_the_oldest(self):
        # Conexões que caíram e o servidor ainda não percebeu não podem prender a pessoa fora da mesa
        ana = await sync_to_async(make_user)("ana")
        tabs = []
        for _ in range(state.MAX_TABS):
            tab = await self.open(ana)
            await tab.receive_json_from()
            tabs.append(tab)
        newest = await self.open(ana)
        self.assertEqual((await newest.receive_json_from())["type"], "state")
        self.assertEqual(await self.bye_code(tabs[0]), 4429)
        self.assertEqual(state.TABLES["ABCD"].online[next(iter(state.TABLES["ABCD"].online))], state.MAX_TABS)


class TableStateTests(TestCase):
    def table_with_deck(self):
        t = state.Table(state.new_table("ROOM1"))
        t.join(1, "a")
        rows = [
            {"name": "Boss", "image": "", "quantity": 1, "is_commander": True},
            {"name": "Card", "image": "", "quantity": 99, "is_commander": False},
        ]
        t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        return t

    def test_huge_deck_is_refused_and_the_old_one_stays(self):
        t = self.table_with_deck()
        before = len(t.data["seats"]["1"]["cards"])
        rows = [{"name": "Forest", "image": "", "quantity": 30_000, "is_commander": False}]
        with self.assertRaises(state.ActionError) as ctx:
            t.load_deck(1, {"kind": "user", "ref": "1", "name": "Y"}, rows)
        self.assertEqual(ctx.exception.code, "deck_too_big")
        self.assertEqual(len(t.data["seats"]["1"]["cards"]), before)

    def test_idle_clock(self):
        t = state.Table(state.new_table("ROOM1"))
        start = t.data["changed_at"]
        self.assertEqual(t.idle_left(start + 60), state.IDLE_CLOSE - 60)
        self.assertFalse(t.expired(start + state.IDLE_CLOSE - 1))
        self.assertTrue(t.expired(start + state.IDLE_CLOSE + 1))
        t.data["changed_at"] = start - 500
        t.join(1, "a")  # lugar novo conta como alteração
        self.assertGreater(t.data["changed_at"], start - 1)
        t.data["changed_at"] = start - 500
        t.leave(1)
        t.join(1, "a")  # voltar ao mesmo lugar (reconexão) não conta
        self.assertEqual(t.data["changed_at"], start - 500)

    def test_life_is_clamped(self):
        t = state.Table(state.new_table("ROOM1"))
        t.join(1, "a")
        for _ in range(20):
            t.change_life(1, 100)
        self.assertEqual(t.seat_of(1)["life"], state.LIFE_LIMIT)

    def test_mulligan_and_restart(self):
        t = self.table_with_deck()
        t.draw(1, 7)
        t.mulligan(1)
        zones = t.seat_of(1)["zones"]
        self.assertEqual((len(zones["hand"]), len(zones["library"])), (7, 92))
        card = zones["hand"][0]
        t.move(1, card, "battlefield", 0.1, 0.1)
        commander = zones["battlefield"][0]["id"]
        t.move(1, commander, "graveyard")
        t.change_life(1, -10)
        t.restart(1)
        seat = t.seat_of(1)
        self.assertEqual(len(seat["zones"]["library"]), 99)
        self.assertEqual(seat["zones"]["battlefield"], [{"id": commander, "x": 0.0, "y": 0.0, "tapped": False, "counters": {}, "stats": None, "slot": 0}])
        self.assertEqual(seat["life"], 40)

    def test_move_battlefield_reposition_and_library_position(self):
        t = self.table_with_deck()
        t.draw(1, 2)
        a, b = t.seat_of(1)["zones"]["hand"]
        t.move(1, a, "battlefield", 0.2, 0.2)
        t.move(1, a, "battlefield", 2, -1)  # fora da mesa: encosta na borda
        self.assertEqual(t.seat_of(1)["zones"]["battlefield"][-1], {"id": a, "x": 1.0, "y": 0.0, "tapped": False, "counters": {}, "stats": None, "attached_to": None})
        t.move(1, b, "library", position="bottom")
        self.assertEqual(t.seat_of(1)["zones"]["library"][-1], b)
        t.move(1, a, "library")
        self.assertEqual(t.seat_of(1)["zones"]["library"][0], a)

    def test_old_command_zone_is_moved_to_battlefield(self):
        data = state.new_table("ROOM1")
        t = state.Table(data)
        t.join(1, "a")
        seat = t.seat_of(1)
        seat["cards"]["c1"] = {"name": "Boss", "image": "", "back": "", "commander": True}
        seat["zones"]["command"] = ["c1"]
        again = state.Table(data)
        self.assertEqual(again.seat_of(1)["zones"]["command"], [])
        self.assertEqual(again.seat_of(1)["zones"]["battlefield"][0]["id"], "c1")


class PhaseTwoStateTests(TestCase):
    def setUp(self):
        self.t = state.Table(state.new_table("ROOM2"))
        self.t.join(1, "a")
        self.t.join(2, "b")
        rows = [
            {"name": "Boss", "image": "", "quantity": 1, "is_commander": True},
            {"name": "Card", "image": "", "quantity": 99, "is_commander": False},
        ]
        self.t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.boss = self.t.seat_of(1)["zones"]["battlefield"][0]["id"]

    def test_counters_tax_and_damage(self):
        t = self.t
        t.counter(1, self.boss, "+1/+1", 3)
        t.counter(1, self.boss, "+1/+1", -1)
        self.assertEqual(t.view(2)["players"][0]["battlefield"][0]["counters"], {"+1/+1": 2})
        t.counter(1, self.boss, "+1/+1", -5)
        self.assertEqual(t.view(2)["players"][0]["battlefield"][0]["counters"], {})
        t.commander_tax(1, self.boss, 1)
        self.assertEqual(t.view(2)["players"][0]["tax"], {self.boss: 1})
        t.commander_damage(2, 1, 7)
        b = t.seat_of(2)
        self.assertEqual((b["cmd_damage"], b["life"]), ({"1": 7}, 33))
        with self.assertRaises(state.ActionError):
            t.commander_damage(2, 2, 1)  # de si mesmo, não
        t.poison(2, 3)
        self.assertEqual(b["poison"], 3)

    def test_peek_reveal_and_search(self):
        t = self.t
        top = t.peek(1, 3)
        self.assertEqual([c["id"] for c in top], t.seat_of(1)["zones"]["library"][:3])
        self.assertEqual(t.data["log"][-1]["kind"], "look")
        self.assertEqual(len(t.peek(1, None)), 99)
        t.reveal(1, top[0]["id"])
        self.assertEqual(t.data["log"][-1]["card"], "Card")
        # buscar e mover direto do grimório
        t.move(1, top[1]["id"], "hand")
        self.assertIn(top[1]["id"], t.seat_of(1)["zones"]["hand"])

    def test_tokens_clone_and_cleanup(self):
        t = self.t
        t.create_token(1, "Soldier", "https://cards.scryfall.io/normal/x.jpg", 0.3, 0.3)
        with self.assertRaises(state.ActionError):
            t.create_token(1, "Evil", "https://evil.example/x.jpg")
        # Ficha personalizada guardada no site vale; outro caminho do site, não
        t.create_token(1, "Gatinho", "/api/card-art/6ad8011d-3471-4369-9d68-b264cc027487/", power="1", toughness="1")
        with self.assertRaises(state.ActionError):
            t.create_token(1, "Evil", "/api/card-art/../me/")
        t.move(1, t.seat_of(1)["zones"]["battlefield"][-1]["id"], "graveyard")
        t.clone(1, self.boss)
        field = t.seat_of(1)["zones"]["battlefield"]
        tokens = [i["id"] for i in field if t.seat_of(1)["cards"][i["id"]].get("token")]
        self.assertEqual(len(tokens), 2)
        t.move(1, tokens[0], "graveyard")  # ficha some ao sair do campo
        self.assertNotIn(tokens[0], t.seat_of(1)["cards"])
        self.assertEqual(t.seat_of(1)["zones"]["graveyard"], [])
        t.restart(1)
        self.assertFalse(any(c.get("token") for c in t.seat_of(1)["cards"].values()))

    def test_roll_chat_and_log_ids(self):
        t = self.t
        t.roll(1, 20)
        self.assertTrue(1 <= t.data["log"][-1]["n"] <= 20)
        with self.assertRaises(state.ActionError):
            t.roll(1, 1)  # d7 agora vale (dado personalizado); 1 lado não
        t.chat(2, "  hi  ")
        last = t.data["log"][-1]
        self.assertEqual((last["kind"], last["text"]), ("chat", "hi"))
        ids = [e["id"] for e in t.data["log"]]
        self.assertEqual(ids, sorted(set(ids)))

    def test_dealt_decks_are_claimed(self):
        data = state.new_table("DRAW1", [{"position": 1, "player": "a", "user_id": 1, "deck": {"kind": "precon", "ref": "x", "name": "X"}}])
        t = state.Table(data)
        t.join(1, "a")
        self.assertEqual(t.dealt_for(1)["ref"], "x")
        t.claim_dealt(1, {"kind": "precon", "ref": "x", "name": "X"})
        self.assertIsNone(t.dealt_for(1))
        self.assertTrue(t.view(1)["dealt"][0]["claimed"])


class PlayNowTests(TransactionTestCase):
    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    async def test_room_player_gets_dealt_deck_automatically(self):
        from decks.models import Draw, DrawEntry

        slug = await sync_to_async(make_deck)()
        key = await sync_to_async(make_user)("ana")

        def make_draw():
            user = get_user_model().objects.get(username="ana")
            draw = Draw.objects.create(code="abc234")
            DrawEntry.objects.create(draw=draw, position=1, player_name="Ana", player=user, deck=Deck.objects.get(slug=slug))

        await sync_to_async(make_draw)()
        ws = WebsocketCommunicator(app, "/ws/tables/ABC234/")
        await ws.connect()
        await ws.send_json_to({"type": "auth", "token": key})
        msg = await ws.receive_json_from()
        while not await ws.receive_nothing(timeout=0.1):
            msg = await ws.receive_json_from()
        me = msg["players"][0]
        self.assertEqual(me["deck"]["ref"], slug)
        self.assertEqual(me["counts"]["library"], 99)
        self.assertTrue(msg["dealt"][0]["claimed"])
        await ws.send_json_to({"type": "peek", "n": 2})
        peek = await ws.receive_json_from()
        self.assertEqual((peek["type"], len(peek["cards"])), ("peek", 2))
        await ws.disconnect()


class TurnTests(TestCase):
    def test_pass_turn_cycles_seats(self):
        t = state.Table(state.new_table("TURN1"))
        for uid, name in [(1, "a"), (2, "b"), (3, "c")]:
            t.join(uid, name)
        t.pass_turn(2)  # ninguém tinha o turno: quem aperta começa
        self.assertEqual(
            {k: v for k, v in t.view(1)["turn"].items() if k != "started_at"}, {"player": 2, "number": 1, "phase": "upkeep", "lands": {},
                                                                                  "first": 2, "round": 1}
        )
        with self.assertRaises(state.ActionError):
            t.pass_turn(1)  # não é a vez dele (e o b está online)
        t.pass_turn(2)
        self.assertEqual(t.data["turn"]["player"], 3)
        t.pass_turn(3)
        self.assertEqual((t.data["turn"]["player"], t.data["turn"]["number"]), (1, 3))
        self.assertEqual(t.data["log"][-1]["next"], "a")
        t.leave(1)  # quem está com o turno caiu: outro pode passar
        t.pass_turn(2)
        self.assertEqual(t.data["turn"]["player"], 2)


class TurnTimeTests(TestCase):
    """Quanto durou cada turno (no registro) e o tempo da partida para as horas jogadas."""

    def setUp(self):
        self.t = state.Table(state.new_table("TIME1"))
        for uid, name in [(1, "a"), (2, "b"), (3, "c")]:
            self.t.join(uid, name)
        self.clock = 1000.0
        patcher = mock.patch("tables.state.time.time", side_effect=lambda: self.clock)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_turn_duration_in_the_log(self):
        t = self.t
        t.pass_turn(1)
        self.assertNotIn("took", t.data["log"][-1])  # primeiro turno: não tem anterior
        self.assertEqual(t.data["turn"]["started_at"], 1000.0)
        self.clock += 133
        t.pass_turn(1)
        self.assertEqual((t.data["log"][-1]["took"], t.data["turn"]["started_at"]), (133, 1133.0))

    def test_play_time_once_per_game_with_two_decks(self):
        t = self.t
        for uid in (1, 2):
            t.seat_of(uid)["deck"] = {"kind": "precon", "ref": "x", "name": "X"}
        self.assertEqual(t.take_play_time(), {})  # não começou
        t.pass_turn(1)
        self.clock += 1800
        self.assertEqual(t.take_play_time(), {1: 1800, 2: 1800})  # quem não tem deck (3) não conta
        self.assertEqual(t.take_play_time(), {})  # já contou
        t.new_game(1)
        t.pass_turn(2)
        self.clock += 10 * 3600
        self.assertEqual(t.take_play_time(), {1: 8 * 3600, 2: 8 * 3600})  # limite por partida


class PlayTimeStoreTests(TransactionTestCase):
    def test_sums_into_the_profile(self):
        from asgiref.sync import async_to_sync

        from tables.models import PlayTime

        make_user("ana")
        ana = get_user_model().objects.get(username="ana")
        async_to_sync(store.save_play_time)({ana.id: 1800})
        async_to_sync(store.save_play_time)({ana.id: 3600, 99999: 60})  # conta que não existe: ignora
        row = PlayTime.objects.get(user=ana)
        self.assertEqual((row.seconds, row.games), (5400, 2))
        self.assertEqual(self.client.get("/api/users/ana/").json()["stats"]["seconds_played"], 5400)


class CloseRequestTests(TestCase):
    """Fechar a mesa: outro jogador confirma (basta um); sem ninguém online para confirmar, fecha na hora."""

    def setUp(self):
        self.t = state.Table(state.new_table("SHUT1"))
        for uid, name in [(1, "a"), (2, "b"), (3, "c")]:
            self.t.join(uid, name)

    def test_alone_closes_now(self):
        t = state.Table(state.new_table("SHUT2"))
        t.join(1, "a")
        self.assertTrue(t.request_close(1))
        t.join(2, "b")
        t.leave(2)  # o outro caiu: não tem quem confirme
        self.assertTrue(t.request_close(1))

    def test_one_other_player_confirms(self):
        t = self.t
        self.assertFalse(t.request_close(1))
        self.assertEqual(t.view(2)["close_request"]["name"], "a")
        with self.assertRaises(state.ActionError):
            t.request_close(2)  # já tem um pedido aberto
        with self.assertRaises(state.ActionError):
            t.vote_close(1, True)  # quem pediu não confirma o próprio pedido
        self.assertEqual(t.vote_close(3, True)["name"], "a")  # basta um
        self.assertIsNone(t.view(1)["close_request"])

    def test_decline_and_cancel(self):
        t = self.t
        t.request_close(1)
        self.assertIsNone(t.vote_close(2, False))
        self.assertEqual(t.data["log"][-1]["kind"], "close_rejected")
        t.request_close(1)
        self.assertIsNone(t.vote_close(1, False))
        self.assertEqual(t.data["log"][-1]["kind"], "close_cancel")
        with self.assertRaises(state.ActionError):
            t.vote_close(2, True)  # não tem mais pedido


class EndGameTests(TestCase):
    def test_end_and_new_game(self):
        t = state.Table(state.new_table("END01", [{"position": 2, "player": "B", "user_id": 2, "deck": {"kind": "precon", "ref": "x", "name": "X"}}]))
        t.join(1, "a")
        t.join(2, "b")
        rows = [{"name": "Card", "image": "", "quantity": 10, "is_commander": False}]
        t.load_deck(2, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        t.claim_dealt(2, {"kind": "precon", "ref": "x", "name": "X"})
        t.pass_turn(1)
        t.draw(2, 3)
        self.assertEqual(t.end_game(1, 2), 2)  # posição do vencedor no sorteio
        self.assertEqual(t.view(1)["result"]["winner_name"], "b")
        with self.assertRaises(state.ActionError):
            t.end_game(1, 99)
        t.new_game(2)
        v = t.view(2)
        self.assertIsNone(v["result"])
        self.assertEqual(v["turn"], {"player": None, "number": 0})
        self.assertEqual(t.seat_of(2)["zones"]["library"].__len__(), 10)


class StatsTests(TestCase):
    def test_creatures_enter_with_stats_and_walkers_with_loyalty(self):
        t = state.Table(state.new_table("STAT1"))
        t.join(1, "a")
        rows = [
            {"name": "Apex Devastator", "image": "", "quantity": 1, "is_commander": True, "power": "10", "toughness": "10"},
            {"name": "Goyf", "image": "", "quantity": 1, "is_commander": False, "power": "*", "toughness": "1+*"},
            {"name": "Jace", "image": "", "quantity": 1, "is_commander": False, "loyalty": "3"},
            {"name": "Sol Ring", "image": "", "quantity": 1, "is_commander": False},
        ]
        t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        seat = t.seat_of(1)
        apex = seat["zones"]["battlefield"][0]
        self.assertEqual(apex["stats"], {"p": 10, "t": 10})
        for cid in list(seat["zones"]["library"]):
            t.move(1, cid, "battlefield", 0.5, 0.5)
        by_name = {seat["cards"][i["id"]]["name"]: i for i in seat["zones"]["battlefield"]}
        self.assertEqual(by_name["Goyf"]["stats"], {"p": 0, "t": 1})
        self.assertEqual(by_name["Jace"]["counters"], {"Loyalty": 3})
        self.assertIsNone(by_name["Sol Ring"]["stats"])

        t.stat(1, apex["id"], "p", 2)
        t.stat(1, apex["id"], "t", -3)
        view = next(c for c in t.view(1)["players"][0]["battlefield"] if c["id"] == apex["id"])
        self.assertEqual((view["stats"], view["base"]), ({"p": 12, "t": 7}, {"p": 10, "t": 10}))
        with self.assertRaises(state.ActionError):
            t.stat(1, by_name["Sol Ring"]["id"], "p", 1)
        t.toggle_stats(1, by_name["Sol Ring"]["id"])  # vira criatura (ex.: animado): começa em 0/0
        self.assertEqual(by_name["Sol Ring"]["stats"], {"p": 0, "t": 0})
        t.toggle_stats(1, by_name["Sol Ring"]["id"])
        self.assertIsNone(by_name["Sol Ring"]["stats"])
        # saiu do campo e voltou: volta com a força/resistência impressa
        t.move(1, apex["id"], "hand")
        t.move(1, apex["id"], "battlefield", 0.1, 0.1)
        self.assertEqual(seat["zones"]["battlefield"][-1]["stats"], {"p": 10, "t": 10})


class ClosingTests(TransactionTestCase):
    """Mesa fecha depois de 10 minutos sem alteração, ou quando um jogador encerra."""

    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    open = TableSocketTests.open
    latest = TableSocketTests.latest

    async def closed_with(self, ws):
        msg = await ws.receive_json_from()
        while msg["type"] != "closed":
            msg = await ws.receive_json_from()
        out = await ws.receive_output()
        self.assertEqual(out, {"type": "websocket.close", "code": closer.CLOSE_CODE})
        return msg

    async def test_save_table_creates_then_updates(self):
        await store.save_table("SAVE1", {"v": 1})
        await store.save_table("SAVE1", {"v": 2})
        rows = await sync_to_async(list)(TableGame.objects.filter(code="SAVE1").values_list("data", flat=True))
        self.assertEqual(rows, [{"v": 2}])

    async def test_saved_table_is_compressed_in_the_database(self):
        import json
        import zlib

        from django.db import connection

        data = {"log": [{"text": "Sol Ring"}] * 200}
        await store.save_table("ZIP01", data)

        def raw():
            with connection.cursor() as cur:
                cur.execute("SELECT data FROM tables_tablegame WHERE code = %s", ["ZIP01"])
                return bytes(cur.fetchone()[0])

        packed = await sync_to_async(raw)()
        self.assertEqual(json.loads(zlib.decompress(packed)), data)
        self.assertLess(len(packed), len(json.dumps(data)) / 10)

    @mock.patch.object(store, "SAVE_DELAY", 0.05)
    async def test_actions_renew_and_idle_table_closes(self):
        ana = await sync_to_async(make_user)("ana")
        a = await self.open(ana)
        first = await self.latest(a)
        self.assertEqual(first["idle_close"], state.IDLE_CLOSE)
        table = state.TABLES["ABCD"]
        table.data["changed_at"] -= 300
        await a.send_json_to({"type": "keep_alive"})
        await self.latest(a)
        self.assertGreater(table.idle_left(), state.IDLE_CLOSE - 5)
        await a.send_json_to({"type": "life", "delta": -1})
        await self.latest(a)
        await asyncio.sleep(0.5)  # deixa a gravação em segundo plano terminar
        self.assertTrue(await sync_to_async(TableGame.objects.filter(code="ABCD").exists)())

        self.assertEqual(await closer.sweep(now=time.time() + state.IDLE_CLOSE + 1), ["ABCD"])
        msg = await self.closed_with(a)
        self.assertEqual(msg["reason"], "idle")
        self.assertNotIn("ABCD", state.TABLES)
        self.assertFalse(await sync_to_async(TableGame.objects.filter(code="ABCD").exists)())
        # O mesmo código abre uma mesa nova, vazia
        again = await self.open(ana)
        fresh = await self.latest(again)
        self.assertEqual(fresh["players"][0]["life"], 40)
        await again.disconnect()

    async def test_player_closes_table(self):
        ana, beto = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("beto")
        a, b = await self.open(ana), await self.open(beto)
        await self.latest(a)
        await self.latest(b)
        await b.send_json_to({"type": "close_table"})
        # Com outro jogador online, vira um pedido: a ana confirma e a mesa fecha
        msg = await self.latest(a)
        self.assertEqual(msg["close_request"]["name"], "beto")
        await a.send_json_to({"type": "close_vote", "approve": True})
        for ws in (a, b):
            msg = await self.closed_with(ws)
            self.assertEqual((msg["reason"], msg["by"]), ("closed", "beto"))
        self.assertEqual(state.TABLES, {})
        self.assertFalse(await sync_to_async(TableGame.objects.filter(code="ABCD").exists)())

    async def test_expired_saved_table_starts_over(self):
        ana = await sync_to_async(make_user)("ana")
        old = state.new_table("ABCD")
        old["changed_at"] = time.time() - state.IDLE_CLOSE - 5
        old["seats"]["99"] = state.new_seat(99, "velho", 1)
        await sync_to_async(TableGame.objects.create)(code="ABCD", data=old)
        a = await self.open(ana)
        msg = await self.latest(a)
        self.assertEqual([p["name"] for p in msg["players"]], ["ana"])
        await a.disconnect()


class OpenTablesApiTests(TransactionTestCase):
    """Lista pública: todas as mesas abertas com alguém sentado (cheias aparecem para assistir)."""

    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    def test_lists_open_tables_for_anyone(self):
        from rest_framework.test import APIClient

        full = state.TABLES["FULL1"] = state.Table(state.new_table("FULL1"))
        for uid in (1, 2, 3, 4):
            full.join(uid, f"p{uid}")
        full.watch(9, "eva")
        state.TABLES["EMPTY"] = state.Table(state.new_table("EMPTY"))  # ninguém sentado: não aparece
        saved = state.new_table("SAVED")
        saved["seats"]["5"] = state.new_seat(5, "ana", 1)
        saved_table(code="SAVED", data=saved)
        stale = state.new_table("STALE")
        stale["seats"]["5"] = state.new_seat(5, "ana", 1)
        stale["changed_at"] = time.time() - state.IDLE_CLOSE - 5
        saved_table(code="STALE", data=stale)

        res = APIClient().get("/api/tables/open/").json()
        codes = [t["code"] for t in res["tables"]]
        self.assertEqual(codes, ["FULL1", "SAVED"])  # quem tem gente conectada vem primeiro
        row = res["tables"][0]
        self.assertEqual((len(row["players"]), row["max_seats"], row["spectators"]), (4, 4, 1))

    def test_friends_only_table_shows_to_friends_of_players(self):
        from rest_framework.test import APIClient

        from accounts.models import Friendship

        User = get_user_model()
        ana, beto, dani, eva = (User.objects.create_user(n, "", "x") for n in ("ana", "beto", "dani", "eva"))
        Friendship.objects.create(from_user=ana, to_user=beto, accepted=True)
        Friendship.objects.create(from_user=dani, to_user=beto, accepted=True)
        table = state.TABLES["AMIGO"] = state.Table(state.new_table("AMIGO", setup=state.table_setup({"friends_only": True}, ana.id)))
        table.join(ana.id, "ana")
        table.join(beto.id, "beto")

        def listed(user):
            client = APIClient()
            client.force_authenticate(user)
            return {t["code"]: t["can_join"] for t in client.get("/api/tables/open/").json()["tables"]}

        self.assertEqual(listed(dani), {"AMIGO": False})  # amiga do Beto: vê para assistir
        self.assertEqual(listed(eva), {})  # não é amiga de ninguém: nem vê
        self.assertEqual(APIClient().get("/api/tables/open/").json()["tables"], [])


class MyTablesApiTests(TransactionTestCase):
    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    def test_lists_only_open_tables_with_my_seat(self):
        from rest_framework.test import APIClient

        token = make_user("ana")
        ana_id = Token.objects.get(key=token).user_id
        live = state.TABLES["LIVE1"] = state.Table(state.new_table("LIVE1"))
        live.join(ana_id, "ana")
        live.join(999, "beto")
        other = state.TABLES["OTHER"] = state.Table(state.new_table("OTHER"))
        other.join(999, "beto")
        saved = state.new_table("SAVED")
        saved["seats"][str(ana_id)] = state.new_seat(ana_id, "ana", 1)
        saved_table(code="SAVED", data=saved)
        stale = state.new_table("STALE")
        stale["seats"][str(ana_id)] = state.new_seat(ana_id, "ana", 1)
        stale["changed_at"] = time.time() - state.IDLE_CLOSE - 5
        saved_table(code="STALE", data=stale)

        client = APIClient()
        self.assertEqual(client.get("/api/tables/mine/").status_code, 401)
        client.credentials(HTTP_AUTHORIZATION=f"Token {token}")
        res = client.get("/api/tables/mine/").json()
        self.assertEqual(sorted(t["code"] for t in res["tables"]), ["LIVE1", "SAVED"])
        live_row = next(t for t in res["tables"] if t["code"] == "LIVE1")
        self.assertEqual([(p["name"], p["online"], p["you"]) for p in live_row["players"]],
                         [("ana", True, True), ("beto", True, False)])

    def test_tables_in_memory_are_not_loaded_from_the_database(self):
        saved = state.new_table("LIVE1")
        saved["seats"]["5"] = state.new_seat(5, "ana", 1)
        saved_table(code="LIVE1", data=saved)
        saved_table(code="SAVED", data={**saved, "code": "SAVED"})
        self.assertEqual([d["code"] for d in store.recent_rows(skip=["LIVE1"])], ["SAVED"])
        self.assertEqual([d["code"] for d in store.active_rows_for(5, skip=["LIVE1"])], ["SAVED"])


class OpeningAndDiceTests(TestCase):
    def test_opening_phase_ends_when_player_passes_first_turn(self):
        t = state.Table(state.new_table("ROOM1"))
        t.join(1, "a")
        t.join(2, "b")
        rows = [{"name": "Card", "image": "", "quantity": 99, "is_commander": False}]
        for uid in (1, 2):
            t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        opening = lambda: {p["name"]: p["opening"] for p in t.view(1)["players"]}
        self.assertEqual(opening(), {"a": True, "b": True})
        t.pass_turn(1)  # a começa: ainda ninguém passou
        self.assertEqual(opening(), {"a": True, "b": True})
        t.pass_turn(1)  # a passa o primeiro turno
        self.assertEqual(opening(), {"a": False, "b": True})
        t.pass_turn(2)
        self.assertEqual(opening(), {"a": False, "b": False})
        t.restart(1)
        self.assertEqual(opening(), {"a": True, "b": False})
        t.new_game(2)
        self.assertEqual(opening(), {"a": True, "b": True})

    def test_custom_die(self):
        t = state.Table(state.new_table("ROOM1"))
        t.join(1, "a")
        t.roll(1, 37)
        entry = t.data["log"][-1]
        self.assertEqual(entry["sides"], 37)
        self.assertTrue(1 <= entry["n"] <= 37)
        for bad in (1, 0, state.MAX_DIE + 1):
            with self.assertRaises(state.ActionError):
                t.roll(1, bad)


class StartRollAndPhaseTests(TestCase):
    def table(self, n=3):
        t = state.Table(state.new_table("ROOM1"))
        for uid in range(1, n + 1):
            t.join(uid, f"p{uid}")
        return t

    def test_highest_d20_starts_turn_one(self):
        t = self.table()
        with mock.patch.object(state._random, "randint", side_effect=[5, 17, 9]):
            t.roll_start(1)
        entry = next(e for e in t.data["log"] if e["kind"] == "roll_start")
        self.assertEqual(entry["winner"], "p2")
        self.assertEqual([r["name"] for r in entry["rolls"]], ["p2", "p3", "p1"])
        self.assertEqual(t.data["turn"]["player"], 2)
        self.assertEqual(t.data["turn"]["number"], 1)
        self.assertEqual(t.data["turn"]["phase"], "upkeep")
        # Sem sortear os lugares, eles ficam como estavam
        self.assertEqual({s["user_id"]: s["seat"] for s in t.data["seats"].values()}, {1: 1, 2: 2, 3: 3})
        with self.assertRaises(state.ActionError):
            t.roll_start(1)  # só antes do primeiro turno

    def test_tie_rerolls_only_the_tied(self):
        t = self.table()
        # p1 e p3 empatam no 18; desempate: p1 4, p3 11
        with mock.patch.object(state._random, "randint", side_effect=[18, 6, 18, 4, 11]):
            t.roll_start(2)
        entry = t.data["log"][-2]
        self.assertEqual(entry["kind"], "roll_start")
        self.assertEqual(entry["rolls"][0], {"name": "p3", "seat": 3, "n": [18, 11]})
        self.assertEqual(entry["rolls"][1]["n"], [18, 4])
        self.assertEqual(entry["rolls"][2]["n"], [6])
        self.assertEqual(t.data["turn"]["player"], 3)

    def test_seats_follow_the_rolls(self):
        t = self.table()
        with mock.patch.object(state._random, "randint", side_effect=[5, 17, 9]):
            t.roll_start(1, seats_too=True)
        self.assertEqual({s["user_id"]: s["seat"] for s in t.data["seats"].values()}, {2: 1, 3: 2, 1: 3})
        t.pass_turn(2)  # a roda segue a nova ordem
        self.assertEqual(t.data["turn"]["player"], 3)

    def test_needs_two_players(self):
        t = self.table(1)
        with self.assertRaises(state.ActionError):
            t.roll_start(1)

    def test_end_game_summary(self):
        t = self.table(2)
        rows = [{"name": "Boss", "image": "https://cards.scryfall.io/boss.jpg", "quantity": 1, "is_commander": True},
                {"name": "Bolt", "image": "https://cards.scryfall.io/bolt.jpg", "quantity": 9, "is_commander": False}]
        for uid in (1, 2):
            t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        t.pass_turn(1)
        bolt = t.data["seats"]["1"]["zones"]["library"][0]
        t.move(1, bolt, "battlefield", 0.5, 0.5)
        t.change_life(2, -7)
        t.end_game(2, 1)
        summary = t.data["result"]["summary"]
        self.assertEqual(summary["turns"], 1)
        self.assertEqual([p["name"] for p in summary["players"]], ["p1", "p2"])
        self.assertEqual(summary["players"][1]["life"], 33)
        self.assertEqual(summary["players"][0]["commanders"], [{"name": "Boss", "image": "https://cards.scryfall.io/boss.jpg"}])
        self.assertEqual(summary["decisive"], {"card": "Bolt", "image": "https://cards.scryfall.io/bolt.jpg", "damage": 7})

    def test_land_played_this_turn(self):
        t = self.table(2)
        rows = [{"name": "Forest", "image": "", "type_line": "Basic Land — Forest", "quantity": 5, "is_commander": False},
                {"name": "Bear", "image": "", "type_line": "Creature — Bear", "quantity": 5, "is_commander": False}]
        for uid in (1, 2):
            t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        seat = t.data["seats"]["1"]
        forest = next(c for c in seat["zones"]["library"] if seat["cards"][c]["name"] == "Forest")
        bear = next(c for c in seat["zones"]["library"] if seat["cards"][c]["name"] == "Bear")
        t.move(1, forest, "hand")
        t.move(1, bear, "hand")
        t.move(1, forest, "battlefield", 0.5, 0.9)  # sem turno ainda: não conta
        self.assertNotIn("lands", t.data["turn"])
        with self.assertRaises(state.ActionError):
            t.set_land(1, True)
        t.pass_turn(1)
        t.move(1, forest, "hand")
        before = t.view(1)["turn"]
        t.move(1, forest, "battlefield", 0.5, 0.9)
        t.move(1, bear, "battlefield", 0.5, 0.1)  # criatura não conta
        self.assertEqual(t.data["turn"]["lands"], {"1": 1})
        # A foto anterior não muda junto: sem isso a atualização não chegava aos jogadores (só com F5)
        self.assertEqual(before["lands"], {})
        self.assertEqual(t.view(1)["turn"]["lands"], {"1": 1})
        t.set_land(1, False)
        self.assertEqual(t.data["turn"]["lands"], {})
        t.set_land(2, True)  # qualquer um marca o próprio
        self.assertEqual(t.data["turn"]["lands"], {"2": 1})
        t.pass_turn(1)
        self.assertEqual(t.data["turn"]["lands"], {})

    def test_phase_only_by_active_player_and_resets_each_turn(self):
        t = self.table(2)
        with self.assertRaises(state.ActionError):
            t.set_phase(1, "combat")  # ainda sem turno
        t.pass_turn(1)
        t.set_phase(1, "combat")
        self.assertEqual(t.data["turn"]["phase"], "combat")
        for bad_user, bad_phase in ((2, "main2"), (1, "fight")):
            with self.assertRaises(state.ActionError):
                t.set_phase(bad_user, bad_phase)
        t.pass_turn(1)
        self.assertEqual(t.data["turn"]["phase"], "upkeep")

class ShakeTests(TestCase):
    def test_shake_any_battlefield_card(self):
        t = state.Table(state.new_table("ROOM1"))
        t.join(1, "a")
        t.join(2, "b")
        rows = [{"name": "Boss", "image": "", "quantity": 1, "is_commander": True},
                {"name": "Card", "image": "", "quantity": 9, "is_commander": False}]
        for uid in (1, 2):
            t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        boss_b = t.seat_of(2)["zones"]["battlefield"][0]["id"]
        t.shake(1, boss_b)  # a sacode a carta do oponente
        last = t.data["log"][-1]
        self.assertEqual((last["kind"], last["who"], last["owner"], last["card"], last["ref"]),
                         ("shake", "a", "b", "Boss", boss_b))
        with self.assertRaises(state.ActionError) as err:
            t.shake(1, boss_b)  # rápido demais
        self.assertEqual(err.exception.code, "too_fast")
        t._shaken.clear()
        in_library = t.seat_of(2)["zones"]["library"][0]
        with self.assertRaises(state.ActionError):
            t.shake(1, in_library)  # só cartas no campo
        with self.assertRaises(state.ActionError):
            t.shake(1, "nope")


class SharedFieldTests(TestCase):
    """Ações no campo valem para qualquer carta; a mão e as pilhas continuam só do dono."""

    def setUp(self):
        t = self.t = state.Table(state.new_table("ROOM1"))
        t.join(1, "a")
        t.join(2, "b")
        t.join(3, "c")
        rows = [
            {"name": "Boss", "image": "img-boss", "back": "img-boss-back", "quantity": 1, "is_commander": True,
             "power": "3", "toughness": "3"},
            {"name": "Bear", "image": "img-bear", "quantity": 9, "is_commander": False, "power": "2", "toughness": "2"},
        ]
        for uid in (1, 2, 3):
            t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.boss_b = t.seat_of(2)["zones"]["battlefield"][0]["id"]
        t.draw(1, 3)
        self.bear_a = t.seat_of(1)["zones"]["hand"][0]
        t.move(1, self.bear_a, "battlefield", 0.3, 0.6)

    def field(self, viewer, board):
        return {c["id"]: c for c in next(p for p in self.t.view(viewer)["players"] if p["id"] == board)["battlefield"]}

    def test_marks_on_opponent_card(self):
        t, boss = self.t, self.boss_b
        t.invert(1, boss)
        t.highlight(1, boss)
        t.lock(1, boss)
        t.note(1, boss, "  não   desvira ")
        t.symbol(1, boss, "attack")
        # números da carta (marcadores, força/resistência) só quem controla muda
        for change in (lambda u: t.counter(u, boss, "+1/+1", 2), lambda u: t.stat(u, boss, "p", 1), lambda u: t.toggle_stats(u, boss)):
            with self.assertRaisesMessage(state.ActionError, "not_controller"):
                change(1)
        t.counter(2, boss, "+1/+1", 2)
        t.stat(2, boss, "p", 1)
        c = self.field(3, 2)[boss]
        self.assertEqual(
            (c["inverted"], c["highlight"], c["locked"], c["note"], c["symbols"], c["counters"], c["stats"]),
            (True, True, True, "não desvira", ["attack"], {"+1/+1": 2}, {"p": 4, "t": 3}),
        )
        last = next(e for e in reversed(t.data["log"]) if e["kind"] == "symbol")
        self.assertEqual((last["who"], last["owner"], last["card"]), ("a", "b", "Boss"))
        # com o controle, o oponente passa a poder
        t.give_control(2, boss, 1)
        t.counter(1, boss, "+1/+1", 1)
        self.assertEqual(self.field(3, 1)[boss]["counters"], {"+1/+1": 3})
        t.give_control(1, boss, 2)
        with self.assertRaises(state.ActionError):
            t.symbol(1, boss, "nope")
        with self.assertRaises(state.ActionError):
            t.note(1, boss, "x" * 121)
        # travada: nem o dono arrasta
        with self.assertRaises(state.ActionError):
            t.move(2, boss, "battlefield", 0.5, 0.5)

    def test_face_down_hides_card_from_others(self):
        t, boss = self.t, self.boss_b
        t.face_down(2, boss)
        mine, theirs = self.field(2, 2)[boss], self.field(1, 2)[boss]
        self.assertEqual((mine["name"], mine["face_down"]), ("Boss", True))
        self.assertEqual((theirs["name"], theirs["image"], theirs["base"], theirs["stats"]), ("", "", None, {"p": 2, "t": 2}))
        self.assertIsNone(t.data["log"][-1]["card"])
        t.move(1, boss, "graveyard")  # a destrói: vai para o cemitério do dono, revelada
        self.assertIn(boss, t.seat_of(2)["zones"]["graveyard"])
        self.assertEqual((t.data["log"][-1]["card"], t.data["log"][-1]["owner"]), ("Boss", "b"))

    def test_flip_shows_back_face(self):
        t, boss = self.t, self.boss_b
        t.flip(3, boss)
        self.assertEqual(self.field(1, 2)[boss]["image"], "img-boss-back")
        with self.assertRaises(state.ActionError):
            t.flip(1, self.bear_a)  # sem verso

    def test_control_moves_card_to_other_board_and_back(self):
        t, bear = self.t, self.bear_a
        t.give_control(1, bear, 2)
        self.assertNotIn(bear, self.field(1, 1))
        self.assertEqual(self.field(1, 2)[bear]["controller"], 2)
        t.move(2, bear, "battlefield", 0.9, 0.9)  # quem controla arrasta
        t.tap(2, bear)
        t.untap_all(2)
        self.assertFalse(self.field(1, 2)[bear]["tapped"])
        t.move(2, bear, "hand")  # volta para a mão do dono
        self.assertIn(bear, t.seat_of(1)["zones"]["hand"])
        t.move(1, bear, "battlefield", 0.5, 0.5)
        self.assertIsNone(self.field(1, 1)[bear]["controller"])

    def test_attach_follows_host_and_detaches_when_host_leaves(self):
        t, bear, boss = self.t, self.bear_a, self.boss_b
        t.attach(1, bear, boss)  # aura da a na carta do b: aparece no campo do b
        self.assertEqual(self.field(1, 2)[bear]["attached_to"], boss)
        self.assertNotIn(bear, self.field(1, 1))
        with self.assertRaises(state.ActionError):
            t.attach(1, bear, bear)
        t.move(2, boss, "exile")
        self.assertIsNone(self.field(1, 1)[bear]["attached_to"])

    def test_clone_and_target(self):
        t, boss = self.t, self.boss_b
        t.clone(1, boss)
        tokens = [c for c in self.field(1, 1).values() if c["token"]]
        self.assertEqual([c["name"] for c in tokens], ["Boss"])
        t.target(1, self.bear_a, to_card=boss)
        last = t.data["log"][-1]
        self.assertEqual((last["kind"], last["ref"], last["to_ref"], last["to"]), ("target", self.bear_a, boss, "Boss"))
        t._shaken.clear()
        t.target(1, self.bear_a, to_player=3)
        self.assertEqual((t.data["log"][-1]["to"], t.data["log"][-1]["to_seat"]), ("c", 3))
        with self.assertRaises(state.ActionError):
            t.target(1, self.bear_a, to_player=99)


class LibraryMenuTests(TestCase):
    def setUp(self):
        t = self.t = state.Table(state.new_table("ROOM1"))
        t.join(1, "a")
        t.join(2, "b")
        rows = [{"name": "Boss", "image": "boss", "quantity": 1, "is_commander": True}] + [
            {"name": f"C{i}", "image": f"img{i}", "quantity": 1, "is_commander": False} for i in range(10)
        ]
        t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.lib = t.seat_of(1)["zones"]["library"]

    def test_draw_to_from_top_and_bottom(self):
        t, lib = self.t, self.lib
        top2, bottom1 = lib[:2], lib[-1]
        t.draw_to(1, 2, "graveyard")
        self.assertEqual(t.seat_of(1)["zones"]["graveyard"], top2)
        self.assertIn(t.seat_of(1)["cards"][top2[0]]["name"], t.data["log"][-1]["text"])
        t.draw_to(1, 1, "battlefield_down", bottom=True)
        item = t.seat_of(1)["zones"]["battlefield"][-1]
        self.assertEqual((item["id"], item["face_down"]), (bottom1, True))
        self.assertIsNone(t.data["log"][-1]["text"])  # virada: ninguém vê o nome
        t.draw_to(1, 1, "facedown")
        t.draw_to(1, 1, "hand")
        self.assertEqual(len(lib), 5)
        with self.assertRaises(state.ActionError):
            t.draw_to(1, 1, "library")

    def test_reveal_top_and_keep_top_revealed(self):
        t, lib = self.t, self.lib
        t.reveal_top(1, 3)
        self.assertEqual([c["image"] for c in t.data["log"][-1]["cards"]], [t.seat_of(1)["cards"][c]["image"] for c in lib[:3]])
        self.assertIsNone(t.view(2)["players"][0]["top"])
        t.toggle_top_revealed(1)
        self.assertEqual(t.view(2)["players"][0]["top"]["id"], lib[0])

    def test_last_draw_and_scoop(self):
        t = self.t
        with self.assertRaises(state.ActionError):
            t.reveal_last_draw(1)
        t.draw(1, 2)
        t.reveal_last_draw(1)
        self.assertEqual(t.data["log"][-1]["kind"], "reveal")
        t.scoop(1)
        zones = t.seat_of(1)["zones"]
        self.assertEqual((len(zones["library"]), zones["hand"], zones["battlefield"]), (11, [], []))


class SelectionAndAttachTests(TestCase):
    def setUp(self):
        t = self.t = state.Table(state.new_table("ROOM1"))
        t.join(1, "a")
        t.join(2, "b")
        rows = [
            {"name": "Sword", "image": "s", "quantity": 1, "is_commander": False, "type_line": "Artifact — Equipment"},
            {"name": "Pacifism", "image": "p", "quantity": 1, "is_commander": False, "type_line": "Enchantment — Aura"},
            {"name": "Bear", "image": "b", "quantity": 8, "is_commander": False, "type_line": "Creature — Bear"},
        ]
        for uid in (1, 2):
            t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.a = list(t.seat_of(1)["zones"]["library"])
        self.b = list(t.seat_of(2)["zones"]["library"])
        t.draw_to(1, 10, "battlefield")
        t.draw_to(2, 10, "battlefield")

    def test_attach_kind_from_type_line(self):
        kinds = {c["name"]: c["attach"] for c in self.t.view(1)["players"][0]["battlefield"]}
        self.assertEqual((kinds["Sword"], kinds["Pacifism"], kinds["Bear"]), ("equipment", "aura", None))

    def test_tap_move_and_place_many(self):
        t, a, b = self.t, self.a, self.b
        t.tap_many(1, [a[0], a[1], b[0]], True)  # inclui carta do oponente
        field = {i["id"]: i for s in t.data["seats"].values() for i in s["zones"]["battlefield"]}
        self.assertTrue(all(field[c]["tapped"] for c in (a[0], a[1], b[0])))
        t.place_many(1, [{"card": a[2], "x": 0.1, "y": 0.2}, {"card": a[3], "x": 0.2, "y": 0.2}])
        self.assertEqual((field[a[2]]["x"], field[a[3]]["x"]), (0.1, 0.2))
        with self.assertRaises(state.ActionError):
            t.place_many(1, [{"card": b[1], "x": 0.1, "y": 0.1}])  # arrastar é de quem controla
        t.move_many(1, [a[0], b[0]], "graveyard")
        self.assertIn(a[0], t.seat_of(1)["zones"]["graveyard"])
        self.assertIn(b[0], t.seat_of(2)["zones"]["graveyard"])
        last = t.data["log"][-1]
        self.assertEqual((last["kind"], last["n"]), ("move_many", 2))
        with self.assertRaises(state.ActionError):
            t.move_many(1, [], "exile")

    def test_move_many_to_library_in_random_order(self):
        t = state.Table(state.new_table("RANDO"))
        for uid in (1, 2):
            t.join(uid, f"p{uid}")
            rows = [{"name": f"P{uid}C{i}", "image": "", "quantity": 1, "is_commander": False} for i in range(90)]
            t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
            for _ in range(8):
                t.draw_to(uid, 10, "graveyard")
        mine = t.seat_of(1)["zones"]
        grave, rest = list(mine["graveyard"]), list(mine["library"])
        with self.assertRaises(state.ActionError):
            t.move_many(1, grave, "library", "bottom")  # sem sorteio o limite continua 60
        t.move_many(1, grave, "library", "bottom", shuffled=True)
        self.assertEqual(mine["library"][: len(rest)], rest)  # o resto do grimório não mexe
        bottom = mine["library"][len(rest) :]
        self.assertCountEqual(bottom, grave)
        self.assertNotEqual(bottom, grave)
        self.assertNotEqual(bottom, grave[::-1])
        last = t.data["log"][-1]
        self.assertEqual((last["n"], last["position"], last["random"]), (80, "bottom", True))
        # Os nomes saem na ordem da seleção: o registro não entrega a ordem sorteada
        names = [t.seat_of(1)["cards"][c]["name"] for c in grave[:8]]
        self.assertEqual(last["text"], ", ".join(names) + "…")

    def test_random_order_goes_to_each_owner_and_only_in_the_library(self):
        t = state.Table(state.new_table("RAND2"))
        field = {}
        for uid in (1, 2):
            t.join(uid, f"p{uid}")
            rows = [{"name": f"P{uid}C{i}", "image": "", "quantity": 1, "is_commander": False} for i in range(10)]
            t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
            t.draw_to(uid, 3, "battlefield")
            field[uid] = [c["id"] for c in t.seat_of(uid)["zones"]["battlefield"]]
        t.move_many(1, field[1] + field[2][:2], "library", "top", shuffled=True)
        self.assertCountEqual(t.seat_of(1)["zones"]["library"][:3], field[1])
        self.assertCountEqual(t.seat_of(2)["zones"]["library"][:2], field[2][:2])
        t.move_many(2, field[2][2:], "graveyard", shuffled=True)
        self.assertNotIn("random", t.data["log"][-1])


class SymbolsAndScryTests(TestCase):
    def setUp(self):
        t = self.t = state.Table(state.new_table("ROOM1"))
        t.join(1, "a")
        rows = [{"name": "Boss", "image": "", "quantity": 1, "is_commander": True}] + [
            {"name": f"C{i}", "image": "", "quantity": 1, "is_commander": False} for i in range(6)
        ]
        t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.boss = t.seat_of(1)["zones"]["battlefield"][0]

    def test_several_symbols_toggle(self):
        t, boss = self.t, self.boss
        t.symbol(1, boss["id"], "flying")
        t.symbol(1, boss["id"], "deathtouch")
        self.assertEqual(t.view(1)["players"][0]["battlefield"][0]["symbols"], ["flying", "deathtouch"])
        t.symbol(1, boss["id"], "flying")
        self.assertEqual(boss["symbols"], ["deathtouch"])
        t.symbol(1, boss["id"], None)
        self.assertEqual(boss["symbols"], [])
        boss.pop("symbols")
        boss["symbol"] = "star"  # mesa salva por uma versão antiga
        self.assertEqual(t.view(1)["players"][0]["battlefield"][0]["symbols"], ["star"])

    def test_reorder_top(self):
        t = self.t
        lib = t.seat_of(1)["zones"]["library"]
        top3, rest = lib[:3], lib[3:]
        t.reorder_top(1, [top3[2], top3[0], top3[1]])
        self.assertEqual(lib, [top3[2], top3[0], top3[1], *rest])
        with self.assertRaises(state.ActionError):
            t.reorder_top(1, [rest[0], top3[0]])  # só cartas do topo
        with self.assertRaises(state.ActionError):
            t.reorder_top(1, [top3[0], top3[0]])


class UndoTests(TestCase):
    """Desfazer: só as próprias ações; com outros conectados, todos precisam aprovar."""

    def setUp(self):
        t = self.t = state.Table(state.new_table("ROOM1"))
        t.join(1, "a")
        t.join(2, "b")
        rows = [{"name": "Boss", "image": "", "quantity": 1, "is_commander": True}] + [
            {"name": f"C{i}", "image": "", "quantity": 1, "is_commander": False} for i in range(9)
        ]
        for uid in (1, 2):
            t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)

    def act(self, uid, kind, fn):
        before, seq = self.t.snapshot(), self.t.data["seq"]
        fn()
        self.t.record_undo(uid, kind, before, seq)

    def test_alone_undoes_at_once(self):
        t = self.t
        t.leave(2)  # b saiu: a está sozinho
        self.act(1, "draw", lambda: t.draw(1, 2))
        self.assertEqual(len(t.seat_of(1)["zones"]["hand"]), 2)
        self.assertEqual(t.undo_view(1)["last"]["kind"], "draw")
        self.assertTrue(t.request_undo(1))
        self.assertEqual(t.seat_of(1)["zones"]["hand"], [])
        last = t.data["log"][-1]
        self.assertEqual((last["kind"], last["undone"]["kind"]), ("undo", "draw"))
        with self.assertRaises(state.ActionError):
            t.request_undo(1)  # nada mais para desfazer

    def test_needs_everyone_online_to_approve(self):
        t = self.t
        self.act(1, "life", lambda: t.change_life(1, -5))
        self.assertFalse(t.request_undo(1))  # b está conectado: abre o pedido
        req = t.undo_view(2)["request"]
        self.assertEqual((req["name"], [n["name"] for n in req["needed"]]), ("a", ["b"]))
        self.assertEqual(t.seat_of(1)["life"], 35)
        with self.assertRaises(state.ActionError):
            t.vote_undo(1, True)  # quem pediu não aprova o próprio
        t.vote_undo(2, True)
        self.assertEqual(t.seat_of(1)["life"], 40)
        self.assertIsNone(t.undo_request)

    def test_rejected_or_cancelled(self):
        t = self.t
        self.act(1, "life", lambda: t.change_life(1, -1))
        t.request_undo(1)
        t.vote_undo(2, False)
        self.assertEqual((t.seat_of(1)["life"], t.data["log"][-1]["kind"]), (39, "undo_rejected"))
        t.request_undo(1)
        t.vote_undo(1, False)  # a desiste
        self.assertIsNone(t.undo_request)
        self.assertEqual(t.seat_of(1)["life"], 39)

    def test_only_own_actions_and_conflicts(self):
        t = self.t
        boss_b = t.seat_of(2)["zones"]["battlefield"][0]["id"]
        self.act(1, "tap", lambda: t.tap(1, boss_b))  # a vira a carta do b
        self.act(2, "life", lambda: t.change_life(2, -3))  # b mexe no próprio lugar depois
        t.leave(2)
        with self.assertRaises(state.ActionError) as err:
            t.request_undo(1)  # o lugar do b mudou depois da ação da a
        self.assertEqual(err.exception.code, "undo_conflict")
        self.assertEqual(t.undo_view(2)["count"], 1)  # b tem a própria pilha

    def test_disconnect_counts_as_not_needed(self):
        t = self.t
        self.act(1, "life", lambda: t.change_life(1, -2))
        t.request_undo(1)
        t.leave(2)
        self.assertEqual(t.seat_of(1)["life"], 40)


class UndoSocketTests(TransactionTestCase):
    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    open = TableSocketTests.open
    latest = TableSocketTests.latest
    player = TableSocketTests.player

    async def test_undo_over_the_socket(self):
        slug = await sync_to_async(make_deck)()
        ana, beto = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("beto")
        a = await self.open(ana)
        await self.latest(a)
        await a.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
        await self.latest(a)
        await a.send_json_to({"type": "draw", "n": 3})
        msg = await self.latest(a)
        self.assertEqual(msg["undo"]["last"]["kind"], "draw")
        b = await self.open(beto)
        await self.latest(b)
        await self.latest(a)
        await a.send_json_to({"type": "undo"})
        req = (await self.latest(b))["undo"]["request"]
        self.assertEqual(req["name"], "ana")
        await self.latest(a)
        await b.send_json_to({"type": "undo_vote", "approve": True})
        done = await self.latest(a)
        self.assertEqual(len(self.player(done, "ana")["hand"]), 0)
        self.assertEqual(done["log"][-1]["kind"], "undo")
        await a.disconnect()
        await b.disconnect()


class RewindTests(TestCase):
    setUp = UndoTests.setUp
    act = UndoTests.act

    def test_rewind_to_a_moment_needs_approval(self):
        t = self.t
        self.act(1, "draw", lambda: t.draw(1, 2))
        point = t.data["log"][-1]["id"]
        self.act(2, "life", lambda: t.change_life(2, -7))
        self.act(1, "draw", lambda: t.draw(1, 1))
        self.assertIn(point, t.undo_view(1)["checkpoints"])
        self.assertFalse(t.request_rewind(1, point))
        self.assertEqual(t.undo_view(2)["request"]["kind"], "rewind")
        t.vote_undo(2, True)
        self.assertEqual((len(t.seat_of(1)["zones"]["hand"]), t.seat_of(2)["life"]), (2, 40))
        self.assertEqual(t.data["log"][-1]["kind"], "rewind")
        self.assertEqual(t.undo_view(1)["checkpoints"][-1], point)  # o que veio depois sumiu
        self.assertEqual(t.undo_view(1)["count"], 0)
        with self.assertRaises(state.ActionError):
            t.request_rewind(1, 99999)


def apply_delta(before: dict, patch: dict) -> dict:
    """O que o cliente faz com o delta (mesma regra do useTableSocket), para conferir a ida e volta."""
    import copy

    out = copy.deepcopy(before)
    for key, value in patch.items():
        if key not in {"players", "order", "log_add", "type", "rev", "ack"}:
            out[key] = value
    out["log"] = (out["log"] + patch.get("log_add", []))[-100:]
    players = {p["id"]: p for p in out["players"]}
    for pid, change in patch.get("players", {}).items():
        pid = int(pid)
        if "full" in change:
            players[pid] = change["full"]
            continue
        p = players[pid]
        bf = {c["id"]: c for c in p["battlefield"]}
        for c in change.get("bf_set", []):
            bf[c["id"]] = c
        for cid in change.get("bf_del", []):
            bf.pop(cid, None)
        ids = change.get("bf_order") or [c["id"] for c in p["battlefield"] if c["id"] in bf]
        for key, value in change.items():
            if not key.startswith("bf_"):
                p[key] = value
        p["battlefield"] = [bf[i] for i in ids]
    order = patch.get("order") or [p["id"] for p in out["players"]]
    out["players"] = [players[i] for i in order]
    return out


class DeltaTests(TestCase):
    """O delta, aplicado sobre a visão anterior, dá exatamente a visão nova (e é bem menor)."""

    def test_round_trip_and_size(self):
        import json

        from tables import delta

        t = state.Table(state.new_table("ROOM1"))
        rows = [{"name": "Boss", "image": "x" * 80, "quantity": 1, "is_commander": True, "power": "4", "toughness": "4"}] + [
            {"name": f"Card {i}", "image": "y" * 80, "quantity": 1, "is_commander": False, "power": "2", "toughness": "2"}
            for i in range(99)
        ]
        t.join(1, "a")
        t.join(2, "b")
        for uid in (1, 2):
            t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
            t.draw_to(uid, 20, "battlefield")
        steps = [
            lambda: t.tap(1, t.seat_of(1)["zones"]["battlefield"][3]["id"]),
            lambda: t.change_life(2, -3),
            lambda: t.draw(1, 2),
            lambda: t.move(1, t.seat_of(1)["zones"]["battlefield"][5]["id"], "graveyard"),
            lambda: t.join(3, "c"),
            lambda: t.counter(1, t.seat_of(1)["zones"]["battlefield"][0]["id"], "+1/+1", 2),
            lambda: t.give_control(1, t.seat_of(1)["zones"]["battlefield"][1]["id"], 2),
            lambda: t.face_down(2, t.seat_of(2)["zones"]["battlefield"][2]["id"]),
        ]
        for viewer in (1, 2):
            before = json.loads(json.dumps(t.view(viewer)))
            for step in steps if viewer == 1 else []:
                step()
                after = json.loads(json.dumps(t.view(viewer)))
                patch = delta.diff(before, after)
                self.assertEqual(apply_delta(before, json.loads(json.dumps(patch))), after)
                self.assertLess(len(json.dumps(patch)), len(json.dumps(after)) / 5)
                before = after

    def test_idle_left_always_sent(self):
        # Depois de uma ação o tempo volta ao máximo, igual ao enviado antes: precisa ir mesmo assim,
        # senão o navegador continua a contagem antiga e avisa que a mesa vai fechar no meio do jogo
        from tables import delta

        t = state.Table(state.new_table("ROOM1"))
        t.join(1, "a")
        view = t.view(1)
        patch = delta.diff(view, t.view(1))
        self.assertEqual(patch.get("idle_left"), view["idle_left"])


class DeltaSocketTests(TransactionTestCase):
    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    async def test_client_that_asks_gets_deltas(self):
        slug = await sync_to_async(make_deck)()
        ana = await sync_to_async(make_user)("ana")
        ws = WebsocketCommunicator(app, "/ws/tables/ABCD/")
        await ws.connect()
        await ws.send_json_to({"type": "auth", "token": ana, "delta": True})
        first = await ws.receive_json_from()
        self.assertEqual((first["type"], first["rev"]), ("state", 1))
        await ws.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug, "cid": 1})
        msg = await ws.receive_json_from()
        self.assertEqual((msg["type"], msg["rev"], msg["ack"]), ("delta", 2, 1))
        self.assertIn("players", msg)
        state_now = apply_delta(first, msg)
        await ws.send_json_to({"type": "resync"})
        full = await ws.receive_json_from()
        self.assertEqual(full["type"], "state")
        self.assertEqual(full["players"], state_now["players"])
        await ws.disconnect()


class FieldLayoutTests(TestCase):
    """Cartas novas procuram espaço livre; "organizar" põe o campo em fileiras."""

    def setUp(self):
        self.t = state.Table(state.new_table("ROOM9"))
        self.t.join(1, "a")
        self.t.join(2, "b")
        rows = [
            {"name": "Boss", "image": "", "quantity": 1, "is_commander": True, "power": "4", "toughness": "4",
             "type_line": "Legendary Creature — Elf"},
            {"name": "Forest", "image": "", "quantity": 30, "is_commander": False, "type_line": "Basic Land — Forest"},
            {"name": "Bear", "image": "", "quantity": 30, "is_commander": False, "power": "2", "toughness": "2",
             "type_line": "Creature — Bear"},
            {"name": "Ring", "image": "", "quantity": 39, "is_commander": False, "type_line": "Artifact"},
        ]
        for uid in (1, 2):
            self.t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)

    def field(self, uid=1):
        return self.t.seat_of(uid)["zones"]["battlefield"]

    def test_new_cards_do_not_pile_up(self):
        self.t.draw_to(1, 20, "battlefield")
        spots = [(c["x"], c["y"]) for c in self.field()]
        self.assertEqual(len(set(spots)), len(spots))
        # da mão sem ponto (atalho): também num lugar livre
        self.t.draw(1, 1)
        cid = self.t.seat_of(1)["zones"]["hand"][-1]
        self.t.move(1, cid, "battlefield")
        spots = [(c["x"], c["y"]) for c in self.field()]
        self.assertEqual(len(set(spots)), len(spots))
        # terreno prefere a fileira de baixo
        lands = [c for c in self.field() if self.t.seat_of(1)["cards"][c["id"]]["kind"] == "land"]
        self.assertTrue(lands and all(c["y"] >= 0.75 for c in lands))

    def test_arrange_rows(self):
        self.t.draw_to(1, 15, "battlefield")
        locked = self.field()[3]
        locked.update(locked=True, x=0.33, y=0.44)
        self.t.arrange(1)
        cards = self.t.seat_of(1)["cards"]
        for c in self.field():
            if c is locked:
                self.assertEqual((c["x"], c["y"]), (0.33, 0.44))
                continue
            if cards[c["id"]]["commander"]:
                self.assertEqual((c["x"], c["y"], c["slot"]), (state.CMD_X, 0.0, 0))
                continue
            want = {"creature": 0.0, "other": 0.5, "land": 1.0}[cards[c["id"]]["kind"]]
            self.assertEqual(c["y"], want, cards[c["id"]]["name"])
            self.assertTrue((state.TOP_X0 if want == 0.0 else state.FREE_X0) <= c["x"] <= state.ROW_X1)
        self.assertEqual(self.t.data["log"][-1]["kind"], "arrange")
        # o campo do outro jogador não muda
        before = [(c["x"], c["y"]) for c in self.field(2)]
        self.t.arrange(1)
        self.assertEqual(before, [(c["x"], c["y"]) for c in self.field(2)])

    def test_arrange_follows_the_grid(self):
        self.t.draw_to(1, 15, "battlefield")
        cards = self.t.seat_of(1)["cards"]
        pin = next(c for c in self.field() if c.get("slot") is None)
        pin.update(locked=True, x=0.5, y=0.0)
        seen = []
        # campo de 1270 × 340 com carta de 104 px
        for size, cell in ((1, 26), (2, 52), (3, 104)):
            grid = {"size": size, "cols": 1166 / cell, "rows": 194 / cell, "left": 120 / cell, "top": 190 / cell}
            self.t.arrange(1, grid=grid)
            rows = {}
            for c in self.field():
                if c is pin or c.get("slot") is not None:
                    continue
                col = c["x"] * grid["cols"]
                self.assertAlmostEqual(col, round(col), places=1, msg=f"{size} {col}")
                line = c["y"] * grid["rows"]
                self.assertTrue(c["y"] == 1.0 or abs(line - round(line)) < 0.01)
                if c["y"] == 0.0:
                    self.assertGreaterEqual(abs(col - 0.5 * grid["cols"]), state.GRID_CARD[size] - 0.01)
                rows.setdefault(cards[c["id"]]["kind"], set()).add(c["y"])
            self.assertTrue(all(len(v) == 1 for v in rows.values()))
            seen.append([(c["x"], c["y"]) for c in self.field()])
            free = [(c["y"], c["x"]) for c in self.field() if c is not pin and c.get("slot") is None]
            self.assertEqual(free, sorted(free))  # a da direita é desenhada por cima
        self.assertEqual(len({tuple(s) for s in seen}), 3)  # cada grade, um arranjo
        # medidas sem sentido: as fileiras de sempre
        self.t.arrange(1)
        plain = [(c["x"], c["y"]) for c in self.field()]
        for bad in ("x", {"size": 9}, {"size": 1, "cols": "a"}, {"size": 2, "cols": float("nan"), "rows": 1, "left": 0, "top": 0}):
            self.t.arrange(1, grid=bad)
            self.assertEqual(plain, [(c["x"], c["y"]) for c in self.field()])

    def test_grid_spots_copies_and_crowded_row(self):
        grid = {"size": 1, "cols": 40.0, "rows": 7.0, "left": 5.0, "top": 7.0}
        cells = lambda keys: [round(x * 40, 3) for x in state._grid_spots(keys, grid, 5, [])]  # noqa: E731
        a = cells(["Forest", "Forest", "Island"])
        self.assertEqual([a[1] - a[0], a[2] - a[1]], [1, 5])
        full = cells(list(range(20)))  # vinte cartas diferentes: aperta, ainda nos quadrados
        self.assertTrue(all(x == int(x) and 5 <= x <= 40 for x in full))
        self.assertIsNone(state._grid_spots(list(range(60)), grid, 5, []))
        self.assertEqual(state._grid_spots([], grid, 5, []), [])  # fileira vazia

    def test_arrange_goes_around_locked_cards(self):
        self.t.draw_to(1, 15, "battlefield")
        cards = self.t.seat_of(1)["cards"]
        free = [c for c in self.field() if c.get("slot") is None]
        # uma travada no meio de cada fileira (um pouco fora da linha)
        pins = [(0.6, 0.05), (0.5, 0.42), (0.55, 0.9)]
        locked = free[: len(pins)]
        for c, (x, y) in zip(locked, pins):
            c.update(locked=True, x=x, y=y)
        self.t.arrange(1)
        for c, (x, y) in zip(locked, pins):
            self.assertEqual((c["x"], c["y"]), (x, y))
        for c in self.field():
            if c in locked or c.get("slot") is not None:
                continue
            for lc in locked:
                if abs(lc["y"] - c["y"]) < state.LOCK_GAP_Y:
                    self.assertGreaterEqual(abs(lc["x"] - c["x"]), state.FREE_STEP_X - 1e-4, cards[c["id"]]["name"])
            self.assertTrue(state.FREE_X0 <= c["x"] <= state.ROW_X1)

    def test_row_spots_squeeze_around_locked(self):
        # muitas cartas e uma travada no meio: apertam nos dois vãos, nunca por cima dela
        xs = state._row_spots(30, state.FREE_X0, [0.5])
        self.assertEqual(len(xs), 30)
        self.assertTrue(all(abs(x - 0.5) >= state.FREE_STEP_X - 1e-9 for x in xs))
        self.assertTrue(all(state.FREE_X0 - 1e-9 <= x <= state.ROW_X1 + 1e-9 for x in xs))
        self.assertEqual(xs, sorted(xs))
        # travada longe da fileira centralizada: nada muda
        self.assertEqual(state._row_spots(2, state.FREE_X0, [0.05]), state._row_spots(2, state.FREE_X0, []))

    def test_arrange_centers_rows_and_leaves_commander_zone(self):
        boss = self.field()[0]
        self.assertEqual(boss["slot"], 0)
        self.t.draw_to(1, 12, "battlefield")
        self.t.arrange(1)
        self.assertEqual((boss["x"], boss["y"], boss["slot"]), (state.CMD_X, 0.0, 0))
        cards = self.t.seat_of(1)["cards"]
        others = [c for c in self.field() if c is not boss]
        for kind, y, x0 in (("creature", 0.0, state.TOP_X0), ("land", 1.0, state.FREE_X0), ("other", 0.5, state.FREE_X0)):
            row = [c for c in others if cards[c["id"]]["kind"] == kind]
            if row:
                xs = sorted(c["x"] for c in row)
                self.assertTrue(all(c["y"] == y for c in row))
                self.assertAlmostEqual((xs[0] + xs[-1]) / 2, (x0 + state.ROW_X1) / 2, places=3)
        # cartas que entram sem ponto nas fileiras de cima não caem no quadro do comandante
        self.assertTrue(all(c["x"] >= state.TOP_X0 for c in others if c["y"] < 0.5))

    def test_commander_out_of_zone_and_back(self):
        boss = self.field()[0]["id"]
        # arrastado para fora do quadro: sai da zona e "Organizar" trata como criatura
        self.t.move(1, boss, "battlefield", 0.6, 0.2)
        item = next(c for c in self.field() if c["id"] == boss)
        self.assertNotIn("slot", item)
        self.t.arrange(1)
        self.assertEqual(item["y"], 0.0)
        self.assertEqual(self.t.view(1)["players"][0]["battlefield"][0]["slot"], None)
        # solto no quadro: volta para a zona
        self.t.move(1, boss, "battlefield", 0.1, 0.1, slot=True)
        self.assertEqual((item["slot"], item["x"], item["y"]), (0, state.CMD_X, 0.0))
        # foi para a zona de comando e voltou (sem ponto): direto para a vaga
        self.t.move(1, boss, "command")
        self.t.move(1, boss, "battlefield")
        item = next(c for c in self.field() if c["id"] == boss)
        self.assertEqual(item["slot"], 0)
        self.assertEqual(self.t.view(2)["players"][0]["commanders"], 1)

    def test_partners_side_by_side_and_old_tables(self):
        rows = [{"name": n, "image": "", "quantity": 1, "is_commander": True} for n in ("A", "B")]
        self.t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.assertEqual([c["slot"] for c in self.field()], [0, 1])
        # mesa salva antes da zona: comandante no canto de cima à direita entra na zona
        data = self.t.data
        seat = self.t.seat_of(1)
        seat.pop("cmd_zone")
        for k, item in enumerate(self.field()):
            item.pop("slot")
            item["x"] = round(1 - k * 0.09, 4)
        t2 = state.Table(data)
        self.assertEqual(sorted(c["slot"] for c in t2.seat_of(1)["zones"]["battlefield"]), [0, 1])

    def test_zone_cards_have_types(self):
        self.t.draw_to(1, 10, "graveyard")
        grave = self.t.view(2)["players"][0]["graveyard"]
        names = {c["name"]: c.get("types") for c in grave}
        for name, want in (("Bear", ["creature"]), ("Forest", ["land"]), ("Ring", ["artifact"])):
            if name in names:
                self.assertEqual(names[name], want)
        self.assertEqual(state._card_types("Artifact Creature — Golem // Sorcery"), ["creature", "artifact"])
        self.assertEqual(state._card_types("Legendary Enchantment — Saga"), ["enchantment"])
        self.assertEqual(state._card_types(""), [])

    def test_many_symbols_and_counters(self):
        boss = self.field()[0]["id"]
        for sym in sorted(state.SYMBOLS):
            self.t.symbol(1, boss, sym)
        self.assertEqual(len(self.field()[0]["symbols"]), len(state.SYMBOLS))
        for k in range(12):
            self.t.counter(1, boss, f"Mark{k}", 1)
        self.assertEqual(len(self.field()[0]["counters"]), 12)


class ControlAndAfkTests(TestCase):
    """Pedir o controle de uma carta (quem controla aceita ou recusa) e jogador ausente."""

    def setUp(self):
        self.t = state.Table(state.new_table("ROOM8"))
        for uid, name in ((1, "a"), (2, "b"), (3, "c")):
            self.t.join(uid, name)
        rows = [{"name": "Boss", "image": "", "quantity": 1, "is_commander": True}]
        for uid in (1, 2, 3):
            self.t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.boss_b = self.t.seat_of(2)["zones"]["battlefield"][0]["id"]

    def item(self):
        return self.t._on_field(self.boss_b)[1]

    def test_request_accept_and_refuse(self):
        t, boss = self.t, self.boss_b
        # dar o controle de carta alheia não vale mais: só pedindo
        with self.assertRaisesMessage(state.ActionError, "not_controller"):
            t.give_control(1, boss, 1)
        t.request_control(1, boss)
        with self.assertRaisesMessage(state.ActionError, "control_pending"):
            t.request_control(3, boss)
        self.assertEqual([r["from"] for r in t.control_view(2)], [1])
        self.assertEqual(t.control_view(3), [])  # quem não está no pedido não vê
        with self.assertRaisesMessage(state.ActionError, "no_control_request"):
            t.answer_control(1, boss, True)  # quem pediu não responde
        t.answer_control(2, boss, False)
        self.assertIsNone(self.item().get("controller"))
        self.assertEqual(t.data["log"][-1]["kind"], "control_no")
        t.request_control(1, boss)
        t.answer_control(2, boss, True)
        self.assertEqual(self.item()["controller"], 1)
        self.assertEqual(t.control_view(1), [])
        # agora quem responde é o novo controlador
        t.request_control(2, boss)
        self.assertEqual(t.control_view(1)[0]["to"], 1)
        t.answer_control(1, boss, True)
        self.assertIsNone(self.item()["controller"])

    def test_request_expires(self):
        t, boss = self.t, self.boss_b
        t.request_control(1, boss)
        t.control_requests[boss]["at"] -= state.CONTROL_TIMEOUT + 1
        self.assertEqual(t.control_view(2), [])
        t.request_control(3, boss)  # vencido: outro pode pedir

    def test_afk_skips_turn_and_others_can_pass(self):
        t = self.t
        for uid in (1, 2, 3):
            t.online[uid] = 1
        t.pass_turn(1)  # a começa
        t.set_afk(1, 2, True)
        self.assertTrue(next(p for p in t.view(1)["players"] if p["id"] == 2)["afk"])
        t.pass_turn(1)
        self.assertEqual(t.data["turn"]["player"], 3)  # pulou b
        with self.assertRaisesMessage(state.ActionError, "not_your_turn"):
            t.pass_turn(1)
        # c some: alguém marca como ausente e passa por ele
        t.set_afk(1, 3, True)
        t.pass_turn(1)
        self.assertEqual(t.data["turn"]["player"], 1)
        self.assertTrue(t.back_from_afk(2))
        self.assertFalse(t.seat_of(2)["afk"])
        self.assertEqual(t.data["log"][-1]["kind"], "back")


class AfkSocketTests(TransactionTestCase):
    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    open = TableSocketTests.open
    latest = TableSocketTests.latest
    player = TableSocketTests.player

    async def test_marked_afk_comes_back_by_acting(self):
        ana, beto = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("beto")
        a = await self.open(ana)
        await self.latest(a)
        b = await self.open(beto)
        await self.latest(b)
        await self.latest(a)
        beto_id = await sync_to_async(lambda: Token.objects.get(key=beto).user_id)()
        await a.send_json_to({"type": "set_afk", "player": beto_id, "afk": True})
        msg_b = await self.latest(b)
        self.assertTrue(self.player(msg_b, "beto")["afk"])
        await b.send_json_to({"type": "life", "delta": -1})
        msg_a = await self.latest(a)
        self.assertFalse(self.player(msg_a, "beto")["afk"])
        await a.disconnect()
        await b.disconnect()


class HelperCardTests(TestCase):
    """Cartas de ajuda: Monarca/Iniciativa/Dia-Noite únicas na mesa; verso para virar."""

    IMG = "https://cards.scryfall.io/normal/front/x.jpg"
    BACK = "https://cards.scryfall.io/normal/back/x.jpg"

    def setUp(self):
        self.t = state.Table(state.new_table("ROOM7"))
        self.t.join(1, "a")
        self.t.join(2, "b")

    def names(self, uid):
        seat = self.t.seat_of(uid)
        return [seat["cards"][i["id"]]["name"] for i in seat["zones"]["battlefield"]]

    def test_unique_helper_moves_to_who_takes_it(self):
        t = self.t
        t.create_token(1, "The Monarch", self.IMG, helper=True)
        t.create_token(1, "Radiation", self.IMG, helper=True)
        t.create_token(2, "Radiation", self.IMG, helper=True)  # não é única: cada um tem a sua
        t.create_token(2, "The Monarch", self.IMG, helper=True)
        self.assertEqual(self.names(1), ["Radiation"])
        self.assertEqual(sorted(self.names(2)), ["Radiation", "The Monarch"])
        last = t.data["log"][-1]
        self.assertEqual((last["kind"], last["card"], last["owner"]), ("helper", "The Monarch", "a"))
        # ficha comum com o mesmo nome não conta como a carta de ajuda
        t.create_token(1, "The Monarch", self.IMG)
        self.assertIn("The Monarch", self.names(2))
        field = {c["name"]: c for c in next(p for p in t.view(2)["players"] if p["id"] == 2)["battlefield"]}
        self.assertTrue(field["The Monarch"]["helper"])

    def test_back_face_and_flip(self):
        t = self.t
        t.create_token(1, "Day // Night", self.IMG, back=self.BACK, helper=True)
        cid = t.seat_of(1)["zones"]["battlefield"][0]["id"]
        t.flip(1, cid)
        card = next(p for p in t.view(1)["players"] if p["id"] == 1)["battlefield"][0]
        self.assertEqual(card["image"], self.BACK)
        with self.assertRaises(state.ActionError):
            t.create_token(1, "X", self.IMG, back="https://evil.example/x.jpg", helper=True)


class ViewIsolationTests(TestCase):
    """A visão é cópia (a conexão guarda a última para o delta) e a parte comum é reaproveitada."""

    def setUp(self):
        self.t = state.Table(state.new_table("ROOM6"))
        rows = [
            {"name": "Boss", "image": "", "quantity": 1, "is_commander": True, "power": "3", "toughness": "3"},
            {"name": "Card", "image": "", "quantity": 20, "is_commander": False, "power": "1", "toughness": "1"},
        ]
        for uid, name in ((1, "a"), (2, "b")):
            self.t.join(uid, name)
            self.t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.boss = self.t.seat_of(1)["zones"]["battlefield"][0]["id"]

    def mine(self, view, uid=1):
        return next(p for p in view["players"] if p["id"] == uid)

    def test_view_does_not_change_with_the_table(self):
        import copy

        t = self.t
        t.pass_turn(1)
        before = t.view(1)
        frozen = copy.deepcopy(before)
        t.counter(1, self.boss, "+1/+1", 2)
        t.stat(1, self.boss, "p", 1)
        t.commander_damage(1, 2, 3)
        t.pass_turn(1)
        t.tap(1, self.boss)
        self.assertEqual(before, frozen)

    def test_shared_part_reused_per_update(self):
        t = self.t
        t.draw_to(1, 2, "battlefield_down")
        a1, b1 = t.view(1, gen=5), t.view(2, gen=5)
        down = [c for c in self.mine(a1)["battlefield"] if c["face_down"]]
        self.assertTrue(all(c["name"] == "Card" for c in down))
        hidden = [c for c in self.mine(b1)["battlefield"] if c["face_down"]]
        self.assertTrue(hidden and all(c["name"] == "" for c in hidden))
        # cartas iguais para todos: o mesmo objeto nas duas visões (montado uma vez)
        self.assertIs(self.mine(a1)["battlefield"][0], self.mine(b1)["battlefield"][0])
        self.assertIsNone(self.mine(b1)["hand"])
        # nova atualização: monta de novo com o estado novo
        t.tap(1, self.boss)
        self.assertTrue(self.mine(t.view(2, gen=6))["battlefield"][0]["tapped"])


class ShowHandTests(TestCase):
    """Mostrar a mão a um jogador (ou a todos): ele vê ao vivo até o dono esconder."""

    def setUp(self):
        self.t = state.Table(state.new_table("ROOM5"))
        rows = [{"name": "Card", "image": "", "quantity": 30, "is_commander": False}]
        for uid, name in ((1, "a"), (2, "b"), (3, "c")):
            self.t.join(uid, name)
            self.t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.t.draw(1, 3)

    def hand_of_1(self, viewer):
        return next(p for p in self.t.view(viewer)["players"] if p["id"] == 1)["hand"]

    def test_show_to_one_then_all_then_hide(self):
        t = self.t
        self.assertIsNone(self.hand_of_1(2))
        t.show_hand(1, 2, True)
        self.assertEqual(len(self.hand_of_1(2)), 3)
        self.assertIsNone(self.hand_of_1(3))
        t.draw(1, 1)  # ao vivo: a carta nova também aparece
        self.assertEqual(len(self.hand_of_1(2)), 4)
        self.assertEqual(t.data["log"][-2]["kind"], "show_hand")
        t.show_hand(1, None, True)
        self.assertEqual(len(self.hand_of_1(3)), 4)
        self.assertEqual(next(p for p in t.view(3)["players"] if p["id"] == 1)["hand_shown"], [2, 3])
        # a pilha virada continua só do dono
        self.assertIsNone(next(p for p in t.view(2)["players"] if p["id"] == 1)["facedown"])
        t.show_hand(1, 3, False)
        self.assertIsNone(self.hand_of_1(3))
        t.show_hand(1, None, False)
        self.assertIsNone(self.hand_of_1(2))
        with self.assertRaises(state.ActionError):
            t.show_hand(1, 1, True)  # para si mesmo não


class TableOptionsTests(TestCase):
    """Opções da mesa nova: um contra um, partida começada não aceita jogador novo."""

    def test_setup_is_checked(self):
        opts = state.table_setup({"title": "  Mesa   da  noite ", "style": "janky", "players": 2, "friends_only": True}, 7)
        self.assertEqual((opts["title"], opts["style"], opts["max_seats"], opts["friends_only"]), ("Mesa da noite", "janky", 2, True))
        bad = state.table_setup({"style": "hacker", "players": 9, "allow_watch": "no", "title": 5}, None)
        self.assertEqual((bad["style"], bad["max_seats"], bad["allow_watch"], bad["title"]), (None, 4, True, ""))

    def test_friends_only_access(self):
        # Ana (1) abriu; Beto (2) está sentado. Sentar: amigo da Ana. Assistir: amigo de qualquer sentado.
        t = state.Table(state.new_table("AMIGOS", setup=state.table_setup({"friends_only": True}, 1)))
        t.join(1, "ana")
        t.join(2, "beto")
        self.assertEqual(t.access(3, {1}), (True, True))  # amigo da Ana
        self.assertEqual(t.access(3, {2}), (False, True))  # só amigo do Beto: assiste
        self.assertEqual(t.access(3, {9}), (False, False))
        self.assertEqual(t.access(2, set()), (True, True))  # já sentado volta sempre
        open_table = state.Table(state.new_table("ABERTA"))
        self.assertEqual(open_table.access(3, set()), (True, True))

    def test_two_player_table_and_start_lock(self):
        t = state.Table(state.new_table("DUEL", setup=state.table_setup({"players": 2}, 1)))
        t.join(1, "a")
        t.join(2, "b")
        with self.assertRaises(state.TableFull):
            t.join(3, "c")
        self.assertEqual(t.view(1)["max_seats"], 2)
        four = state.Table(state.new_table("FOUR"))
        four.join(1, "a")
        four.join(2, "b")
        four.join(3, "c")
        four.pass_turn(1)  # começou com 3: o quarto lugar não espera ninguém
        with self.assertRaises(state.GameStarted):
            four.join(4, "d")
        four.join(2, "b")  # quem já estava sentado volta normalmente
        self.assertTrue(four.view(1)["started"])


    def test_five_player_table(self):
        self.assertEqual(state.table_setup({"players": 5}, 1)["max_seats"], 5)
        self.assertEqual(state.table_setup({"players": 5, "practice": True}, 1)["max_seats"], 2)
        self.assertEqual(state.table_setup({"players": 3}, 1)["max_seats"], 4)
        t = state.Table(state.new_table("FIVE", setup=state.table_setup({"players": 5}, 1)))
        for uid in range(1, 6):
            t.join(uid, f"p{uid}")
        self.assertEqual(sorted(s["seat"] for s in t.data["seats"].values()), [1, 2, 3, 4, 5])
        with self.assertRaises(state.TableFull):
            t.join(6, "f")
        self.assertEqual(t.view(1)["max_seats"], 5)
        seen = []
        for _ in range(6):  # o turno passa pelos 5 e volta ao primeiro
            t.pass_turn(t.data["turn"]["player"] or 1)
            seen.append(t.data["turn"]["player"])
        self.assertEqual(seen, [1, 2, 3, 4, 5, 1])
        # mesa "3+" continua fechando em 4; mesa salva sem tamanho também
        four = state.Table(state.new_table("FOUR"))
        for uid in range(1, 5):
            four.join(uid, f"p{uid}")
        with self.assertRaises(state.TableFull):
            four.join(5, "e")
        old = state.new_table("OLD")
        old.pop("max_seats", None)
        self.assertEqual(state.Table(old).max_seats, 4)


class EndRequestTests(TestCase):
    """Fim de partida: um jogador marca o vencedor, outro confirma."""

    def setUp(self):
        self.t = state.Table(state.new_table("FIM"))
        for uid, name in ((1, "ana"), (2, "beto"), (3, "caio")):
            self.t.join(uid, name)

    def test_request_confirm_reject_cancel(self):
        t = self.t
        t.request_end(1, 2)
        self.assertEqual(t.view(3)["end_request"]["winner_name"], "beto")
        self.assertIsNone(t.data["result"])  # ainda não acabou
        with self.assertRaises(state.ActionError):
            t.request_end(2, 1)  # já tem um pedido aberto
        with self.assertRaises(state.ActionError):
            t.vote_end(1, True)  # quem pediu não confirma o próprio pedido
        self.assertIsNone(t.vote_end(3, False))  # recusado
        self.assertIsNone(t.view(1)["end_request"])
        t.request_end(1, None)
        self.assertIsNone(t.vote_end(1, False))  # quem pediu desistiu
        t.request_end(1, 2)
        confirmed = t.vote_end(2, True)
        self.assertEqual((confirmed["by"], confirmed["winner"]), (1, 2))
        self.assertEqual(t.data["log"][-1]["kind"], "end_confirmed")

    def test_alone_or_expired(self):
        alone = state.Table(state.new_table("SO"))
        alone.join(1, "ana")
        with self.assertRaises(state.ActionError):
            alone.request_end(1, 1)
        self.t.request_end(1, 2)
        self.t.data["end_request"]["at"] -= state.END_TIMEOUT + 1
        self.assertIsNone(self.t.view(1)["end_request"])
        with self.assertRaises(state.ActionError):
            self.t.vote_end(2, True)


class EndRequestSocketTests(TransactionTestCase):
    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    open = TableSocketTests.open
    latest = TableSocketTests.latest

    async def test_confirmed_win_counts_and_closes_the_table(self):
        from tables.models import TableResult

        slug = await sync_to_async(make_deck)()
        ana, beto = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("beto")
        a = await self.open(ana, code="VITORIA")
        await self.latest(a)
        b = await self.open(beto, code="VITORIA")
        await self.latest(b)
        for ws in (a, b):
            await ws.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
            await self.latest(ws)
        await self.latest(a)
        seen = state.TABLES["VITORIA"].view(0)
        winner = next(p["id"] for p in seen["players"] if p["name"] == "ana")
        await a.send_json_to({"type": "end_game", "winner": winner})
        req = (await self.latest(b))["end_request"]
        self.assertEqual(req["winner_name"], "ana")
        self.assertEqual(await sync_to_async(TableResult.objects.count)(), 0)  # sem confirmação, não conta
        await b.send_json_to({"type": "end_vote", "approve": True})
        msg = await b.receive_json_from()
        while msg["type"] != "closed":
            msg = await b.receive_json_from()
        self.assertEqual((msg["reason"], msg["by"]), ("finished", "ana"))
        self.assertEqual(await sync_to_async(TableResult.objects.count)(), 1)
        self.assertNotIn("VITORIA", state.TABLES)

    async def test_result_shows_before_saving(self):
        # O resultado chega para todos na hora; a gravação no banco (aqui travada) vem depois
        ana, beto = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("beto")
        a = await self.open(ana, code="RAPIDO")
        await self.latest(a)
        b = await self.open(beto, code="RAPIDO")
        await self.latest(b)
        await self.latest(a)
        table = state.TABLES["RAPIDO"]
        winner = next(p["id"] for p in table.view(0)["players"] if p["name"] == "ana")
        await a.send_json_to({"type": "end_game", "winner": winner})
        await self.latest(a)
        await self.latest(b)
        release = asyncio.Event()
        real = store.save_table_result

        async def slow(*args, **kwargs):
            await release.wait()
            return await real(*args, **kwargs)

        with mock.patch.object(store, "save_table_result", slow):
            await b.send_json_to({"type": "end_vote", "approve": True})
            msg = await a.receive_json_from(timeout=2)
            self.assertEqual(msg["type"], "state")
            self.assertEqual(msg["result"]["winner_name"], "ana")
            self.assertTrue(table.finishing)
            # gravando: a mesa não aceita mais ações
            await a.send_json_to({"type": "life", "delta": -1})
            self.assertTrue(await a.receive_nothing(timeout=0.2))
            release.set()
            msg = await a.receive_json_from(timeout=5)
            while msg["type"] != "closed":
                msg = await a.receive_json_from(timeout=5)
        self.assertEqual(msg["reason"], "finished")
        self.assertNotIn("RAPIDO", state.TABLES)


class DeckRulesTests(TestCase):
    """Regras da mesa para os decks: bracket máximo, tutores e valor."""

    def test_rules_are_checked(self):
        rules = state.deck_rules({"max_bracket": 3, "max_tutors": 1, "max_price": 150})
        self.assertEqual(rules, {"bracket": 3, "tutors": 1, "price": 150})
        self.assertEqual(state.deck_rules({"max_bracket": 9, "max_price": "100", "max_tutors": True}),
                         {"bracket": None, "tutors": None, "price": None})
        ok = {"bracket": 2, "tutors": 1, "price": 80.0}
        self.assertEqual(state.rule_problems(rules, ok), [])
        self.assertEqual(state.rule_problems(rules, {**ok, "bracket": 4}), ["rule_bracket"])
        self.assertEqual(state.rule_problems(rules, {**ok, "tutors": 2, "price": 170}), ["rule_tutors", "rule_price"])
        self.assertIsNone(state.deck_rules({"max_price": 100})["price"])  # opção antiga: não existe mais
        self.assertEqual(state.rule_problems(rules, {**ok, "bracket": None}), ["rule_bracket_unknown"])
        self.assertEqual(state.rule_problems(state.deck_rules(None), {"bracket": None, "tutors": 9, "price": 999}), [])


class DeckRulesSocketTests(TransactionTestCase):
    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    latest = TableSocketTests.latest

    async def test_deck_outside_the_rules_is_refused(self):
        from decimal import Decimal

        slug = await sync_to_async(make_deck)()
        await sync_to_async(Deck.objects.filter(slug=slug).update)(bracket=3, price_usd=Decimal("150.00"))
        ana = await sync_to_async(make_user)("ana")
        ws = WebsocketCommunicator(app, "/ws/tables/REGRAS/")
        await ws.connect()
        await ws.send_json_to({"type": "auth", "token": ana, "setup": {"max_bracket": 2}})
        first = await self.latest(ws)
        self.assertEqual(first["options"]["rules"], {"bracket": 2, "tutors": None, "price": None})
        await ws.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
        err = await ws.receive_json_from()
        self.assertEqual((err["type"], err["code"]), ("error", "rule_bracket"))
        await ws.disconnect()
        # Numa mesa com limite de valor que o deck cumpre, ele entra
        ws2 = WebsocketCommunicator(app, "/ws/tables/REGRAS2/")
        await ws2.connect()
        await ws2.send_json_to({"type": "auth", "token": ana, "setup": {"max_price": 300, "max_bracket": 4}})
        await self.latest(ws2)
        await ws2.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
        loaded = await self.latest(ws2)
        self.assertEqual(loaded["players"][0]["deck"]["ref"], slug)
        await ws2.disconnect()

    async def test_missing_bracket_is_computed_away_from_the_database_thread(self):
        slug = await sync_to_async(make_deck)()
        ana = await sync_to_async(make_user)("ana")

        async def fill(kind, ref):
            await sync_to_async(Deck.objects.filter(slug=ref).update)(bracket=2)

        ws = WebsocketCommunicator(app, "/ws/tables/REGRAS3/")
        await ws.connect()
        await ws.send_json_to({"type": "auth", "token": ana, "setup": {"max_bracket": 2}})
        await self.latest(ws)
        with self.settings(BRACKETS_ENABLED=True), mock.patch.object(store, "fill_bracket", side_effect=fill) as calls:
            await ws.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
            self.assertEqual((await self.latest(ws))["players"][0]["deck"]["ref"], slug)
        calls.assert_called_once_with("precon", slug)
        self.assertFalse(store.fill_bracket._thread_sensitive)
        await ws.disconnect()


class TableOptionsSocketTests(TransactionTestCase):
    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    async def open(self, token, setup=None, spectate=False, code="OPTS"):
        ws = WebsocketCommunicator(app, f"/ws/tables/{code}/")
        await ws.connect()
        msg = {"type": "auth", "token": token, "spectate": spectate}
        if setup is not None:
            msg["setup"] = setup
        await ws.send_json_to(msg)
        return ws

    latest = TableSocketTests.latest

    async def bye(self, ws):
        msg = await ws.receive_json_from()
        while msg["type"] != "bye":
            msg = await ws.receive_json_from()
        return msg

    async def test_friends_only_and_no_spectators(self):
        from accounts.models import Friendship

        ana, beto, caio = [await sync_to_async(make_user)(n) for n in ("ana", "beto", "caio")]
        users = await sync_to_async(lambda: {u.username: u for u in get_user_model().objects.all()})()
        await sync_to_async(Friendship.objects.create)(from_user=users["ana"], to_user=users["beto"], accepted=True)
        a = await self.open(ana, setup={"friends_only": True, "allow_watch": False, "title": "Só nós", "players": 2})
        first = await self.latest(a)
        self.assertEqual(first["options"]["title"], "Só nós")
        self.assertEqual(first["max_seats"], 2)
        c = await self.open(caio)  # não é amigo de ninguém da mesa
        self.assertEqual(await self.bye(c), {"type": "bye", "code": 4408, "watch": False})
        b = await self.open(beto, setup={"players": 4})  # a mesa já existe: o setup dele não vale
        self.assertEqual((await self.latest(b))["max_seats"], 2)
        await a.send_json_to({"type": "pass_turn"})
        await self.latest(a)
        await sync_to_async(Friendship.objects.create)(from_user=users["caio"], to_user=users["ana"], accepted=True)
        c2 = await self.open(caio, spectate=True)  # amigo agora, mas a mesa não aceita espectadores
        self.assertEqual((await self.bye(c2))["code"], 4407)
        c3 = await self.open(caio)
        self.assertEqual(await self.bye(c3), {"type": "bye", "code": 4403, "watch": False})
        for ws in (a, b):
            await ws.disconnect()

    async def test_friend_of_a_player_can_only_watch(self):
        from accounts.models import Friendship

        ana, beto, dani = [await sync_to_async(make_user)(n) for n in ("ana", "beto", "dani")]
        users = await sync_to_async(lambda: {u.username: u for u in get_user_model().objects.all()})()
        await sync_to_async(Friendship.objects.create)(from_user=users["ana"], to_user=users["beto"], accepted=True)
        await sync_to_async(Friendship.objects.create)(from_user=users["dani"], to_user=users["beto"], accepted=True)
        a = await self.open(ana, setup={"friends_only": True}, code="FOLLOW")
        await self.latest(a)
        b = await self.open(beto, code="FOLLOW")
        await self.latest(b)
        d = await self.open(dani, code="FOLLOW")  # amiga do Beto, não da Ana: não senta...
        self.assertEqual(await self.bye(d), {"type": "bye", "code": 4408, "watch": True})
        d2 = await self.open(dani, spectate=True, code="FOLLOW")  # ...mas assiste
        self.assertEqual((await self.latest(d2))["spectators"], ["dani"])
        for ws in (a, b, d2):
            await ws.disconnect()

    async def test_started_table_offers_watching(self):
        ana, beto, caio = [await sync_to_async(make_user)(n) for n in ("ana", "beto", "caio")]
        a = await self.open(ana, code="LATE")
        await self.latest(a)
        b = await self.open(beto, code="LATE")
        await self.latest(b)
        await a.send_json_to({"type": "pass_turn"})
        await self.latest(a)
        c = await self.open(caio, code="LATE")
        self.assertEqual(await self.bye(c), {"type": "bye", "code": 4409, "watch": True})
        c2 = await self.open(caio, spectate=True, code="LATE")
        self.assertEqual((await self.latest(c2))["spectators"], ["caio"])
        for ws in (a, b, c2):
            await ws.disconnect()


class AbandonTests(TestCase):
    """Abandonar a mesa: o lugar fica livre de vez (fechar a aba só desconecta)."""

    def setUp(self):
        self.t = state.Table(state.new_table("ROOM6"))
        rows = [{"name": "Card", "image": "", "quantity": 30, "is_commander": False}]
        for uid, name in ((1, "a"), (2, "b"), (3, "c")):
            self.t.join(uid, name)
            self.t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.t.data["created_by"] = 2

    def test_seat_is_freed_and_turn_moves_on(self):
        t = self.t
        t.pass_turn(1)
        t.pass_turn(1)  # turno de b
        t.commander_damage(1, 2, 5)
        t.show_hand(1, 2, True)
        t.abandon(2)
        self.assertIsNone(t.seat_of(2))
        self.assertEqual(t.data["turn"]["player"], 3)
        self.assertEqual(t.seat_of(1)["cmd_damage"], {})
        self.assertEqual(t.seat_of(1)["hand_shown"], [])
        self.assertEqual(t.data["log"][-1]["kind"], "abandoned")
        self.assertIsNone(t.data["created_by"])
        self.assertEqual([p["id"] for p in t.view(1)["players"]], [1, 3])
        # partida em andamento: o lugar vago não recebe ninguém; numa partida nova, recebe
        with self.assertRaises(state.GameStarted):
            t.join(4, "d")
        t.new_game(1)
        self.assertEqual(t.join(4, "d")["seat"], 2)
        with self.assertRaises(state.ActionError):
            t.abandon(2)

    def test_borrowed_and_attached_cards_are_released(self):
        t = self.t
        t.draw(1, 2)
        t.draw(2, 1)
        mine, other = t.seat_of(1)["zones"]["hand"][:2]
        theirs = t.seat_of(2)["zones"]["hand"][0]
        t.move(1, mine, "battlefield", 0.5, 0.5)
        t.move(1, other, "battlefield", 0.6, 0.5)
        t.move(2, theirs, "battlefield", 0.5, 0.5)
        t.give_control(1, mine, 2)
        t.attach(1, other, theirs)
        t.abandon(2)
        field = {i["id"]: i for i in t.seat_of(1)["zones"]["battlefield"]}
        self.assertIsNone(field[mine]["controller"])
        self.assertIsNone(field[other]["attached_to"])

    def test_undo_and_rewind_do_not_bring_the_seat_back(self):
        t = self.t
        before, seq = t.snapshot(), t.data["seq"]
        t.change_life(2, -3)
        t.record_undo(2, "life", before, seq)
        point = t.data["log"][-1]["id"]
        t.abandon(2)
        t._apply_rewind(1, point)
        self.assertIsNone(t.seat_of(2))
        self.assertNotIn(2, t._undo)

    def test_spectators_see_hand_only_when_shown_to_them(self):
        t = self.t
        t.draw(1, 3)
        t.watch(9, "eva")

        def hand_of_1(viewer):
            return next(p for p in t.view(viewer)["players"] if p["id"] == 1)["hand"]

        self.assertIsNone(hand_of_1(9))  # escondida de quem assiste por padrão
        t.show_hand(1, "spectators", True)
        self.assertEqual(len(hand_of_1(9)), 3)
        self.assertTrue(t.view(2)["players"][0]["hand_spectators"])
        self.assertTrue(t.data["log"][-1]["spectators"])
        t.show_hand(1, "spectators", False)
        self.assertIsNone(hand_of_1(9))
        self.assertIsNone(hand_of_1(2))  # os jogadores não
        t.show_hand(1, 2, True)
        self.assertEqual(len(hand_of_1(2)), 3)  # só quando o dono mostra
        self.assertIsNone(next(p for p in t.view(9)["players"] if p["id"] == 1)["facedown"])  # a pilha virada não


class AbandonSocketTests(TransactionTestCase):
    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    open = TableSocketTests.open
    latest = TableSocketTests.latest

    async def until_abandoned(self, ws):
        """Espera a resposta "abandoned" e devolve o código com que a conexão fecha."""
        while (await ws.receive_json_from())["type"] != "abandoned":
            pass
        return (await ws.receive_output())["code"]

    async def test_abandon_frees_the_seat_and_last_one_closes(self):
        ana, beto = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("beto")
        a = await self.open(ana)
        await self.latest(a)
        b = await self.open(beto)
        await self.latest(b)
        await self.latest(a)
        await b.send_json_to({"type": "abandon"})
        self.assertEqual(await self.until_abandoned(b), 4000)
        seen = await self.latest(a)
        self.assertEqual([p["name"] for p in seen["players"]], ["ana"])
        await a.send_json_to({"type": "abandon"})
        self.assertEqual(await self.until_abandoned(a), 4000)
        self.assertNotIn("ABCD", state.TABLES)


class SpectatorSocketTests(TransactionTestCase):
    """Mesa cheia: o quinto pode assistir (vê os campos, não vê mãos, não mexe em nada)."""

    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    open = TableSocketTests.open
    latest = TableSocketTests.latest

    async def test_full_table_can_be_watched(self):
        tokens = [await sync_to_async(make_user)(n) for n in ("ana", "beto", "caio", "dani", "eva")]
        socks = []
        for tok in tokens[:4]:
            ws = await self.open(tok)
            await self.latest(ws)
            socks.append(ws)
        # sem pedir para assistir: mesa cheia
        full = WebsocketCommunicator(app, "/ws/tables/ABCD/")
        await full.connect()
        await full.send_json_to({"type": "auth", "token": tokens[4]})
        self.assertEqual(await full.receive_json_from(), {"type": "bye", "code": 4403, "watch": True})
        self.assertEqual((await full.receive_output())["code"], 4403)
        # assistindo
        eva = WebsocketCommunicator(app, "/ws/tables/ABCD/")
        await eva.connect()
        await eva.send_json_to({"type": "auth", "token": tokens[4], "spectate": True})
        msg = await self.latest(eva)
        self.assertEqual(len(msg["players"]), 4)
        self.assertTrue(all(p["hand"] is None for p in msg["players"]))  # mão escondida de quem assiste
        self.assertEqual(msg["spectators"], ["eva"])
        seen = await self.latest(socks[1])
        self.assertEqual(seen["spectators"], ["eva"])
        await eva.send_json_to({"type": "life", "delta": -5})
        err = await eva.receive_json_from()
        self.assertEqual((err["type"], err["code"]), ("error", "spectating"))
        await eva.disconnect()
        self.assertEqual((await self.latest(socks[1]))["spectators"], [])
        for ws in socks:
            await ws.disconnect()


class WatchdogTests(TestCase):
    """Fila de banco da mesa travada: o vigia percebe e o /api/health/ passa a dar 503."""

    def tearDown(self):
        from tables import watchdog

        watchdog.stuck_since = None

    def test_detects_stuck_thread_and_recovers(self):
        from unittest import mock

        from asgiref.sync import sync_to_async

        from tables import watchdog

        async def run():
            blocker = asyncio.ensure_future(sync_to_async(time.sleep, thread_sensitive=True)(0.6))
            await asyncio.sleep(0.05)
            with mock.patch.object(watchdog, "PROBE_TIMEOUT", 0.2):
                self.assertFalse(await watchdog.probe())
            self.assertIsNotNone(watchdog.stuck_since)
            await blocker
            self.assertTrue(await watchdog.probe())
            self.assertIsNone(watchdog.stuck_since)

        asyncio.run(run())

    def test_health_reports_stuck(self):
        from tables import watchdog

        self.assertEqual(self.client.get("/api/health/").status_code, 200)
        watchdog.stuck_since = time.time() - watchdog.STUCK_UNHEALTHY - 1
        res = self.client.get("/api/health/")
        self.assertEqual((res.status_code, res.json()["status"]), (503, "tables_stuck"))


class ManaPoolTests(TestCase):
    """Mana em aberto, por cor: virar fonte de mana soma, desvirar tira, o jogador gasta à mão, o turno zera."""

    def setUp(self):
        t = self.t = state.Table(state.new_table("MANA1"))
        t.join(1, "a")
        t.join(2, "b")
        rows = [
            {"name": "Forest", "image": "f", "quantity": 3, "is_commander": False,
             "type_line": "Basic Land — Forest", "oracle_text": "({T}: Add {G}.)"},
            {"name": "Sol Ring", "image": "s", "quantity": 1, "is_commander": False,
             "type_line": "Artifact", "oracle_text": "{T}: Add {C}{C}."},
            {"name": "Bear", "image": "b", "quantity": 1, "is_commander": False, "power": "2", "toughness": "2",
             "type_line": "Creature — Bear", "oracle_text": ""},
        ]
        for uid in (1, 2):
            t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.ids = {}
        for uid in (1, 2):
            cards = t.seat_of(uid)["cards"]
            for cid in list(t.seat_of(uid)["zones"]["library"]):
                t.move(uid, cid, "battlefield", 0.5, 0.5)
            self.ids[uid] = {n: [c for c, v in cards.items() if v["name"] == n] for n in ("Forest", "Sol Ring", "Bear")}

    def pool(self, uid):
        return self.t.view(uid)["players"][uid - 1]["mana"]

    def test_parser(self):
        cases = {
            ("Basic Land — Forest", "({T}: Add {G}.)"): "G",
            ("Artifact", "{T}: Add {C}{C}."): "CC",
            ("Artifact", "{1}, {T}: Add {W}{U}."): "WU",
            ("Land", "{T}: Add {C}.\n{U/R}, {T}: Add {U}{U}, {U}{R}, or {R}{R}."): "C",
            ("Land", "{T}: Add {U} or {R}."): "A",
            ("Land", "{T}: Add three mana of any one color."): "AAA",
            ("Artifact", "{T}: Add one mana of any color in your commander's color identity."): "A",
            ("Land", "{T}, Sacrifice this land: Search your library for a basic land card."): "",
            ("Instant", "Add {R}{R}{R}."): "",
            ("Sorcery", 'Create a Treasure token. (It\'s an artifact with "{T}, Sacrifice this token: Add one mana.")'): "",
            ("Creature — Elf", "{T}: Add {G}."): "G",
            ("Land", ""): "A",
        }
        for (type_line, text), mana in cases.items():
            self.assertEqual(state._mana_of(type_line, text)["mana"], mana, text)
        self.assertEqual(state._mana_of("Basic Land — Island", "", "Island")["mana"], "U")
        self.assertEqual(state._mana_of("Sorcery // Land", "Deal 3.\n//\n{T}: Add {R}."), {"mana": "", "mana_back": "R"})

    def test_tap_untap_spend_and_turn(self):
        t, mine = self.t, self.ids[1]
        t.tap(1, mine["Forest"][0])
        t.tap(1, mine["Sol Ring"][0])
        t.tap(1, mine["Bear"][0])  # não gera mana
        self.assertEqual(self.pool(1), {"G": 1, "C": 2})
        t.change_mana(1, "C", -2)
        self.assertEqual(self.pool(1), {"G": 1})
        t.tap(1, mine["Sol Ring"][0])  # desvirou: tira (sem ficar negativo)
        self.assertEqual(self.pool(1), {"G": 1})
        t.tap_many(1, mine["Forest"], True)  # a primeira já estava virada: só as outras duas contam
        t.tap_many(1, mine["Forest"], True)
        self.assertEqual(self.pool(1), {"G": 3})
        t.tap(2, mine["Forest"][0])  # outro jogador desvira a sua carta: a mana é de quem controla
        self.assertEqual((self.pool(1), self.pool(2)), ({"G": 2}, {}))
        t.tap(1, self.ids[2]["Forest"][0])
        self.assertEqual(self.pool(2), {"G": 1})
        t.change_mana(1, "A", 1)
        t.untap_all(1)
        self.assertEqual(self.pool(1), {"A": 1})
        t.clear_mana(1)
        self.assertEqual(self.pool(1), {})
        t.tap(1, mine["Forest"][0])
        t.pass_turn(1)
        self.assertEqual((self.pool(1), self.pool(2)), ({}, {}))
        for color, delta in (("X", 1), ("G", 5000)):
            with self.assertRaises(state.ActionError):
                t.change_mana(1, color, delta)

    def test_old_tables(self):
        t, forest, ring = self.t, self.ids[1]["Forest"][0], self.ids[1]["Sol Ring"][0]
        cards = t.seat_of(1)["cards"]
        del cards[forest]["mana"]  # carta de antes do contador: terreno básico gera a cor dele
        cards[ring]["mana"] = 2  # versão que só contava o total
        t.seat_of(1)["mana"] = 1
        t = state.Table(t.data)
        t.tap(1, forest)
        t.tap(1, ring)
        self.assertEqual(t.seat_of(1)["mana"], {"A": 3, "G": 1})


class ManaBackfillTests(TestCase):
    def test_saved_table_gets_mana_from_card_text(self):
        Card.objects.create(scryfall_id="00000000-0000-0000-0000-00000000501a", name="Sol Ring",
                            type_line="Artifact", oracle_text="{T}: Add {C}{C}.")
        t = state.Table(state.new_table("FILL1"))
        t.join(1, "a")
        rows = [{"name": "Sol Ring", "image": "s", "quantity": 1, "is_commander": False}]
        t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        ring = t.seat_of(1)["zones"]["library"][0]
        del t.seat_of(1)["cards"][ring]["mana"]  # deck carregado antes do contador
        store._fill_mana(t.data)  # ao carregar a mesa salva (store.load_table)
        self.assertEqual(t.seat_of(1)["cards"][ring]["mana"], "CC")


class SignalTests(TestCase):
    def test_alert_and_no_response(self):
        t = state.Table(state.new_table("SIG1"))
        t.join(1, "a")
        t.signal(1, "alert")
        self.assertEqual((t.data["log"][-1]["kind"], t.data["log"][-1]["what"]), ("signal", "alert"))
        with self.assertRaises(state.ActionError):
            t.signal(1, "ok")  # rápido demais
        t._shaken.clear()
        t.signal(1, "ok")
        with self.assertRaises(state.ActionError):
            t.signal(1, "boom")


class SpectatorChatTests(TestCase):
    def test_spectator_can_chat_marked_as_spectator(self):
        t = state.Table(state.new_table("SPC1"))
        t.join(1, "ana")
        t.watch(9, "zé")
        t.spectator_chat(9, "zé", "  boa jogada!  ")
        e = t.data["log"][-1]
        self.assertEqual((e["kind"], e["who"], e["seat"], e["text"]), ("spectator_chat", "zé", 0, "boa jogada!"))
        with self.assertRaises(state.ActionError):
            t.spectator_chat(1, "ana", "oi")  # jogador sentado usa o chat normal
        t._shaken.clear()
        with self.assertRaises(state.ActionError):
            t.spectator_chat(9, "zé", "   ")


class PracticeTableTests(TransactionTestCase):
    """Treino: um contra um contra você mesmo, controlando os dois lugares, sem contar para nada."""

    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()

    latest = TableSocketTests.latest
    bye = TableOptionsSocketTests.bye

    async def open(self, token, setup=None, spectate=False):
        ws = WebsocketCommunicator(app, "/ws/tables/TREINO/")
        await ws.connect()
        msg = {"type": "auth", "token": token, "spectate": spectate}
        if setup is not None:
            msg["setup"] = setup
        await ws.send_json_to(msg)
        return ws

    async def test_one_player_controls_both_seats(self):
        slug = await sync_to_async(make_deck)()
        ana, beto = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("beto")
        a = await self.open(ana, {"practice": True, "players": 4, "friends_only": True})
        first = await self.latest(a)
        me, ghost = first["players"]
        self.assertEqual((first["max_seats"], first["options"]["practice"]), (2, True))
        self.assertFalse(first["options"]["friends_only"])
        self.assertEqual((me["name"], ghost["name"], ghost["id"]), ("ana", "ana (2)", -me["id"]))
        self.assertTrue(ghost["online"])  # o segundo lugar está online com quem o controla
        # Um deck em cada lugar, os dois com a mão aberta para quem treina
        await a.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
        await a.send_json_to({"type": "draw", "n": 7})
        await self.latest(a)
        await a.send_json_to({"type": "practice_switch"})
        switched = await self.latest(a)
        self.assertEqual(switched["you"], ghost["id"])
        await a.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
        await a.send_json_to({"type": "draw", "n": 3})
        state_ = await self.latest(a)
        players = {p["id"]: p for p in state_["players"]}
        self.assertEqual((len(players[me["id"]]["hand"]), len(players[ghost["id"]]["hand"])), (7, 3))
        # Passar o turno troca para o outro lugar sozinho
        await a.send_json_to({"type": "pass_turn"})  # turno 1: o segundo lugar
        await self.latest(a)
        await a.send_json_to({"type": "pass_turn"})  # turno 2: ana
        back = await self.latest(a)
        self.assertEqual((back["turn"]["number"], back["turn"]["player"], back["you"]), (2, me["id"], me["id"]))
        # Desfazer não pede o ok de ninguém (os dois lugares são seus)
        await a.send_json_to({"type": "life", "delta": -2})
        await self.latest(a)
        await a.send_json_to({"type": "undo"})
        undone = await self.latest(a)
        self.assertIn("players", undone, undone)
        self.assertEqual(next(p for p in undone["players"] if p["id"] == me["id"])["life"], 40)
        # Outra conta só assiste
        b = await self.open(beto)
        self.assertEqual((await self.bye(b))["code"], 4403)  # mesa cheia: pode assistir
        # Fim do treino: fecha sem confirmação e sem contar para nada
        await a.send_json_to({"type": "end_game", "winner": ghost["id"]})
        closed = await a.receive_json_from()
        while closed["type"] != "closed":
            closed = await a.receive_json_from()
        self.assertEqual((closed["reason"], closed["by"]), ("finished", "ana (2)"))
        from tables.models import GameReplay, PlayTime, TableResult

        self.assertEqual(await sync_to_async(TableResult.objects.count)(), 0)
        self.assertEqual(await sync_to_async(GameReplay.objects.count)(), 0)
        self.assertEqual(await sync_to_async(PlayTime.objects.count)(), 0)
        await a.disconnect()
        await b.disconnect()

    async def test_practice_is_hidden_from_the_public_list(self):
        ana, beto = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("beto")
        a = await self.open(ana, {"practice": True})
        await self.latest(a)

        def listing(token):
            return self.client.get("/api/tables/open/", HTTP_AUTHORIZATION=f"Token {token}").json()["tables"]

        self.assertEqual(await sync_to_async(listing)(beto), [])
        self.assertEqual([t["code"] for t in await sync_to_async(listing)(ana)], ["TREINO"])
        await a.disconnect()
