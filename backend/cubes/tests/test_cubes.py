import urllib.error
import uuid
from unittest import mock

from asgiref.sync import sync_to_async
from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import TestCase, TransactionTestCase
from rest_framework.authtoken.models import Token

from cubes import consumers as draft_consumers
from cubes import draft as engine
from cubes import services
from cubes.routing import websocket_urlpatterns as draft_urls
from tables.routing import websocket_urlpatterns as table_urls
from cubes.models import Cube, Draft, DraftSeat
from decks.models import Card
from pools.services.decklist import DecklistError
from tables import state, store

User = get_user_model()
COLORS = "WUBRG"


def make_card(name, colors="", type_line="Creature — Elf", text=""):
    return Card.objects.create(
        scryfall_id=uuid.uuid4(), oracle_id=uuid.uuid4(), name=name, colors=colors, type_line=type_line,
        oracle_text=text, image_normal=f"https://cards.scryfall.io/{name.replace(' ', '_')}.jpg",
    )


def make_pool(n, commanders=0):
    cards = [make_card(f"Card {i}", COLORS[i % 5]) for i in range(n)]
    cards += [make_card(f"Boss {i}", COLORS[i % 5], "Legendary Creature — Human") for i in range(commanders)]
    return cards


def snap(n, commanders=0):
    return [services.snapshot(c) for c in make_pool(n, commanders)]


class ScryfallDownTests(TestCase):
    def test_saving_a_cube_explains_the_outage(self):
        user = User.objects.create_user("ana", "ana@example.com", "senha-forte-123")
        token = Token.objects.get_or_create(user=user)[0]
        text = "\n".join(f"Missing {i}" for i in range(50))
        busy = urllib.error.HTTPError("u", 503, "Service Unavailable", None, None)
        with mock.patch("decks.services.scryfall.fetch_json", side_effect=busy):
            res = self.client.post("/api/cubes/", {"name": "X", "kind": "classic", "text": text},
                                   content_type="application/json", headers={"Authorization": f"Token {token.key}"})
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.json()["code"], "scryfall_down")
        self.assertFalse(Cube.objects.exists())


class ParseTests(TestCase):
    def test_reads_quantities_sets_and_stops_at_maybeboard(self):
        text = "# mainboard\n2 Lightning Bolt\n1x Sol Ring (CMR) 472\nCounterspell *F*\n" + "\n".join(
            f"Card {i}" for i in range(50)
        ) + "\n# maybeboard\nBlack Lotus\n"
        lines = services.parse_cube(text)
        names = [p.name for p in lines]
        self.assertEqual(names[:3], ["Lightning Bolt", "Sol Ring", "Counterspell"])
        self.assertEqual(lines[0].quantity, 2)
        self.assertNotIn("Black Lotus", names)

    def test_size_limits(self):
        with self.assertRaises(DecklistError):
            services.parse_cube("Sol Ring\n" * 10)

    def test_cubecobra_links(self):
        self.assertEqual(services.cubecobra_id("https://cubecobra.com/cube/overview/thepaupercube"), "thepaupercube")
        self.assertEqual(services.cubecobra_id("cubecobra.com/cube/list/LSVCube"), "LSVCube")
        self.assertEqual(services.cubecobra_id("vintage-cube"), "vintage-cube")
        self.assertIsNone(services.cubecobra_id("https://evil.example/cube"))

    def test_can_command(self):
        self.assertTrue(services.can_command(make_card("A", type_line="Legendary Creature — Elf")))
        self.assertTrue(services.can_command(make_card("B", type_line="Legendary Planeswalker", text="B can be your commander.")))
        self.assertFalse(services.can_command(make_card("C", type_line="Legendary Artifact")))


class EngineTests(TestCase):
    def new(self, players=3, packs=3, size=5, kind="classic", pool=60, commanders=0, cmd_per_pack=0):
        data = engine.new_draft("ABCDEFG", 1, "ana", {"id": 1, "name": "Cubo", "kind": kind}, snap(pool, commanders),
                                {"packs": packs, "size": size, "commanders": cmd_per_pack})
        s = engine.DraftState(data)
        for uid in range(2, players + 1):
            self.assertTrue(s.join(uid, f"p{uid}"))
        return s

    def first(self, s, uid):
        return s.data["queues"][str(uid)][0][0]

    def test_full_draft_passes_left_then_right(self):
        s = self.new()
        with self.assertRaises(engine.DraftError):
            s.start(2)  # só quem criou começa
        s.start(1)
        self.assertEqual(s.data["status"], "drafting")
        opened = list(s.data["queues"]["1"][0])
        s.pick(1, opened[0])
        # 1ª rodada: o pacote vai para o próximo da roda (jogador 2)
        self.assertEqual(s.data["queues"]["2"][1], opened[1:])
        for _ in range(200):
            moved = False
            for uid in (1, 2, 3):
                if s.data["status"] == "drafting" and s.data["queues"].get(str(uid)):
                    if s.data["round"] == 1 and s.data["picked"] == 0 and uid == 1:
                        pack = list(s.data["queues"]["1"][0])
                        s.pick(1, pack[0])
                        self.assertEqual(s.data["queues"]["3"][-1], pack[1:])  # 2ª rodada: para o outro lado
                    else:
                        s.pick(uid, self.first(s, uid))
                    moved = True
            if not moved:
                break
        self.assertEqual(s.data["status"], "building")
        self.assertEqual([len(s.data["picks"][str(u)]) for u in (1, 2, 3)], [15, 15, 15])
        every = sum(s.data["picks"].values(), [])
        self.assertEqual(len(every), len(set(every)))  # ninguém pegou a mesma cópia

    def test_pick_rules(self):
        s = self.new(players=2)
        with self.assertRaises(engine.DraftError):
            s.pick(1, 0)  # ainda na sala de espera
        s.start(1)
        mine = s.data["queues"]["1"][0]
        other = next(i for i in range(len(s.data["cards"])) if i not in mine)
        for bad in (other, "1", True, None):
            with self.assertRaises(engine.DraftError):
                s.pick(1, bad)
        self.assertFalse(s.join(9, "late"))  # draft começado: só olha

    def test_cube_too_small(self):
        s = self.new(players=3, packs=3, size=15, pool=60)
        with self.assertRaises(engine.DraftError) as err:
            s.start(1)
        self.assertEqual(err.exception.code, "cube_too_small")

    def test_commander_packs(self):
        s = self.new(players=2, packs=2, size=5, kind="commander", pool=40, commanders=8, cmd_per_pack=2)
        s.start(1)
        for packs in s.data["packs"]:
            for pack in packs:
                self.assertEqual(sum(1 for i in pack if s.data["cards"][i]["cmd"]), 2)
        s2 = self.new(players=2, packs=3, size=5, kind="commander", pool=40, commanders=4, cmd_per_pack=2)
        with self.assertRaises(engine.DraftError) as err:
            s2.start(1)
        self.assertEqual(err.exception.code, "not_enough_commanders")

    def test_auto_pick_by_host_and_lobby(self):
        s = self.new(players=3)
        with self.assertRaises(engine.DraftError):
            s.leave(1)  # quem criou não sai
        s.leave(3)
        s.kick(1, 2)
        self.assertEqual([p["uid"] for p in s.data["players"]], [1])
        s.join(2, "p2")
        s.start(1)
        with self.assertRaises(engine.DraftError):
            s.auto_pick(2, 1)
        s.auto_pick(1, 2)
        self.assertEqual(len(s.data["picks"]["2"]), 1)

    def test_save_deck_and_view(self):
        s = self.new(players=2, packs=1, size=5)
        s.start(1)
        while s.data["status"] == "drafting":
            for uid in (1, 2):
                if s.data["queues"].get(str(uid)):
                    s.pick(uid, self.first(s, uid))
        picks = s.data["picks"]["1"]
        other = s.data["picks"]["2"][0]
        for bad in ({"main": [other]}, {"main": picks + picks[:1]}, {"main": picks, "basics": {"X": 3}},
                    {"main": picks, "basics": {"W": 99}}, {"main": []}):
            with self.assertRaises(engine.DraftError):
                s.save_deck(1, bad)
        s.save_deck(1, {"name": "  Meu   deck ", "main": picks[:3], "basics": {"W": 8, "U": 0}})
        self.assertEqual(s.data["decks"]["1"], {"name": "Meu deck", "main": picks[:3], "commanders": [], "basics": {"W": 8}})
        view = s.view(1)
        self.assertEqual(view["status"], "building")
        self.assertEqual(len(view["picks"]), 5)
        self.assertTrue(view["players"][0]["deck"])
        self.assertEqual(s.view(99)["picks"], [])  # quem só olha não vê as escolhas de ninguém

    def test_commander_deck_needs_a_commander(self):
        s = self.new(players=1, packs=1, size=5, kind="commander", pool=20, commanders=2, cmd_per_pack=1)
        s.start(1)
        while s.data["status"] == "drafting":
            s.pick(1, self.first(s, 1))
        picks = s.data["picks"]["1"]
        with self.assertRaises(engine.DraftError) as err:
            s.save_deck(1, {"main": picks})
        self.assertEqual(err.exception.code, "need_commander")
        cmd = next(i for i in picks if s.data["cards"][i]["cmd"])
        s.save_deck(1, {"main": picks, "commanders": [cmd]})


class ApiTests(TestCase):
    def setUp(self):
        self.ana = User.objects.create_user("ana", password="x")
        self.beto = User.objects.create_user("beto", password="x")
        self.cards = make_pool(50) + [make_card(n, type_line="Basic Land — X") for n in services.BASICS.values()]
        self.text = "\n".join(f"Card {i}" for i in range(50))
        engine.DRAFTS.clear()

    def auth(self, user):
        return {"HTTP_AUTHORIZATION": f"Token {Token.objects.get_or_create(user=user)[0].key}"}

    def test_create_from_list_and_cubecobra(self):
        r = self.client.post("/api/cubes/", {"name": "Meu cubo", "kind": "classic", "text": self.text},
                             content_type="application/json", **self.auth(self.ana))
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["size"], 50)
        with mock.patch("cubes.services.fetch_cubecobra", return_value="# mainboard\n" + self.text) as fetch:
            r = self.client.post("/api/cubes/", {"name": "Pauper", "kind": "classic",
                                                 "cubecobra": "https://cubecobra.com/cube/overview/thepaupercube"},
                                 content_type="application/json", **self.auth(self.ana))
        self.assertEqual(r.status_code, 201, r.content)
        fetch.assert_called_once_with("thepaupercube")
        self.assertEqual(Cube.objects.get(pk=r.json()["id"]).source, "cubecobra:thepaupercube")
        r = self.client.post("/api/cubes/", {"name": "X", "kind": "classic", "cubecobra": "https://evil.example/x"},
                             content_type="application/json", **self.auth(self.ana))
        self.assertEqual(r.status_code, 400)
        self.assertEqual(len(self.client.get("/api/cubes/", **self.auth(self.ana)).json()), 2)
        self.assertEqual(self.client.get("/api/cubes/", **self.auth(self.beto)).json(), [])

    def test_cube_is_private_and_editable(self):
        cube = Cube.objects.create(owner=self.ana, name="C", cards=[c.pk for c in self.cards[:50]])
        self.assertEqual(self.client.get(f"/api/cubes/{cube.pk}/", **self.auth(self.beto)).status_code, 404)
        r = self.client.patch(f"/api/cubes/{cube.pk}/", {"name": "Novo", "kind": "commander"},
                              content_type="application/json", **self.auth(self.ana))
        self.assertEqual((r.json()["name"], r.json()["kind"], len(r.json()["cards"])), ("Novo", "commander", 50))
        self.assertEqual(self.client.delete(f"/api/cubes/{cube.pk}/", **self.auth(self.ana)).status_code, 204)

    def test_draft_to_table(self):
        cube = Cube.objects.create(owner=self.ana, name="C", cards=[c.pk for c in self.cards[:50]])
        self.assertEqual(self.client.post(f"/api/cubes/{cube.pk}/draft/", {}, content_type="application/json",
                                          **self.auth(self.beto)).status_code, 404)
        r = self.client.post(f"/api/cubes/{cube.pk}/draft/", {"packs": 1, "size": 10},
                             content_type="application/json", **self.auth(self.ana))
        self.assertEqual(r.status_code, 201, r.content)
        code = r.json()["code"]
        self.assertTrue(DraftSeat.objects.filter(draft_id=code, user=self.ana).exists())
        mine = self.client.get("/api/cubes/drafts/", **self.auth(self.ana)).json()
        self.assertEqual((mine[0]["code"], mine[0]["status"], mine[0]["host"]), (code, "lobby", True))

        # O draft corre (como no WebSocket) e o deck vai para a mesa com 20 de vida
        row = Draft.objects.get(code=code)
        s = engine.DraftState(row.data)
        s.join(self.beto.id, "beto")
        s.start(self.ana.id)
        while s.data["status"] == "drafting":
            for uid in (self.ana.id, self.beto.id):
                if s.data["queues"].get(str(uid)):
                    s.pick(uid, s.data["queues"][str(uid)][0][0])
        picks = s.data["picks"][str(self.ana.id)]
        s.save_deck(self.ana.id, {"main": picks, "basics": {"R": 7, "G": 3}})
        Draft.objects.filter(code=code).update(data=s.data)

        meta, rows = store.deck_cards_sync("draft", f"{code}:{self.ana.id}")
        self.assertEqual((meta["kind"], meta["life"]), ("draft", 20))
        self.assertEqual(sum(r["quantity"] for r in rows), len(picks) + 10)
        self.assertIsNone(store.deck_cards_sync("draft", f"{code}:{self.beto.id}"))  # ainda não montou
        self.assertIsNone(store.deck_cards_sync("draft", "nada"))

        t = state.Table(state.new_table(f"{code}1"))
        t.join(self.ana.id, "ana")
        t.load_deck(self.ana.id, meta, rows)
        seat = t.seat_of(self.ana.id)
        self.assertEqual(seat["life"], 20)
        seat["life"] = 3
        state._reset_seat(seat)
        self.assertEqual(seat["life"], 20)

        # Quem só entrou tira o draft da lista; quem criou apaga
        self.assertEqual(self.client.delete(f"/api/cubes/drafts/{code}/", **self.auth(self.beto)).status_code, 404)
        self.assertEqual(self.client.delete(f"/api/cubes/drafts/{code}/", **self.auth(self.ana)).status_code, 204)
        self.assertFalse(Draft.objects.filter(code=code).exists())


class SocketTests(TransactionTestCase):
    """O draft pelo WebSocket, do começo ao deck carregado na mesa do draft."""

    app = URLRouter(draft_urls + table_urls)

    def setUp(self):
        engine.DRAFTS.clear()
        state.TABLES.clear()
        patcher = mock.patch.object(draft_consumers, "SAVE_DELAY", 0)
        patcher.start()
        self.addCleanup(patcher.stop)

    def make(self):
        ana = User.objects.create_user("ana", password="x")
        beto = User.objects.create_user("beto", password="x")
        cards = make_pool(30) + [make_card("Mountain", type_line="Basic Land — Mountain")]
        cube = Cube.objects.create(owner=ana, name="C", cards=[c.pk for c in cards[:30]])
        data = engine.new_draft("QWERTYU", ana.id, "ana", {"id": cube.pk, "name": "C", "kind": "classic"},
                                services.cube_snapshot(cube.cards), {"packs": 1, "size": 5})
        Draft.objects.create(code="QWERTYU", host=ana, data=data)
        return (Token.objects.create(user=ana).key, ana.id), (Token.objects.create(user=beto).key, beto.id)

    async def open(self, token, path="/ws/drafts/QWERTYU/"):
        ws = WebsocketCommunicator(self.app, path)
        self.assertTrue((await ws.connect())[0])
        await ws.send_json_to({"type": "auth", "token": token})
        return ws

    async def latest(self, ws):
        msg = await ws.receive_json_from()
        while not await ws.receive_nothing(timeout=0.05):
            msg = await ws.receive_json_from()
        return msg

    async def test_flood_is_dropped_and_then_disconnected(self):
        (ana, _), _ = await sync_to_async(self.make)()
        a = await self.open(ana)
        await self.latest(a)
        with mock.patch.multiple(draft_consumers, RATE=0.0, KICK_AFTER=5):
            for _ in range(40):
                await a.send_json_to({"type": "nada"})
            self.assertEqual(await a.receive_json_from(), {"type": "error", "code": "too_fast"})
            self.assertEqual(await a.receive_json_from(), {"type": "bye", "code": 4429})

    async def test_draft_over_socket(self):
        (ana, ana_id), (beto, beto_id) = await sync_to_async(self.make)()
        a = await self.open(ana)
        self.assertEqual((await self.latest(a))["status"], "lobby")
        b = await self.open(beto)
        self.assertFalse((await self.latest(b))["seated"])
        await b.send_json_to({"type": "join"})
        self.assertTrue((await self.latest(b))["seated"])
        await b.send_json_to({"type": "start"})
        self.assertEqual((await self.latest(b))["type"], "error")  # só quem abriu começa
        await a.send_json_to({"type": "start"})
        views = {}
        for ws in (a, b):
            views[ws] = await self.latest(ws)
            self.assertEqual((views[ws]["status"], len(views[ws]["pack"])), ("drafting", 5))
        for _ in range(5):
            for ws in (a, b):
                await ws.send_json_to({"type": "pick", "card": views[ws]["pack"][0]["idx"]})
                for other in (a, b):
                    views[other] = await self.latest(other)
        view = views[a]
        self.assertEqual((view["status"], len(view["picks"])), ("building", 5))
        await a.send_json_to({"type": "deck", "deck": {"main": [c["idx"] for c in view["picks"]], "basics": {"R": 5}}})
        self.assertIsNotNone((await self.latest(a))["deck"])
        await a.disconnect()
        await b.disconnect()
        # Todos saíram: gravado no banco e fora da memória
        self.assertNotIn("QWERTYU", engine.DRAFTS)
        saved = await sync_to_async(lambda: Draft.objects.get(code="QWERTYU").data)()
        self.assertEqual(saved["status"], "building")
        seats = await sync_to_async(lambda: set(DraftSeat.objects.filter(draft_id="QWERTYU").values_list("user_id", flat=True)))()
        self.assertEqual(seats, {ana_id, beto_id})

        # Mesa do draft: o deck montado entra sozinho, com 20 de vida
        t = await self.open(ana, "/ws/tables/QWERTYU1/")
        me = next(p for p in (await self.latest(t))["players"] if p["name"] == "ana")
        self.assertEqual((me["life"], me["counts"]["library"]), (20, 10))
        await t.disconnect()

    async def test_unknown_draft(self):
        (ana, _), _ = await sync_to_async(self.make)()
        ws = await self.open(ana, "/ws/drafts/ZZZZZZZ/")
        self.assertEqual(await ws.receive_json_from(), {"type": "bye", "code": 4404})
        await ws.disconnect()
