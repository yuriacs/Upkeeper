import json

from asgiref.sync import sync_to_async
from django.contrib.auth import get_user_model
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from accounts import supporter
from decks.models import Card
from tables import consumers, state
from tables.tests import test_tables as tt
from tables.tests.test_tables import make_deck, make_user

from . import board, keys, mcp


async def rpc(key: str | None, method: str, params: dict | None = None, rid: int = 1):
    """Chama o app ASGI do MCP como um cliente faria. Devolve (status, corpo JSON ou None)."""
    body = json.dumps({"jsonrpc": "2.0", "id": rid, "method": method, "params": params or {}}).encode()
    headers = [(b"content-type", b"application/json")]
    if key:
        headers.append((b"authorization", f"Bearer {key}".encode()))
    scope = {"type": "http", "method": "POST", "path": "/api/mcp", "headers": headers}
    sent = [{"type": "http.request", "body": body, "more_body": False}]
    out = []

    async def receive():
        return sent.pop(0) if sent else {"type": "http.disconnect"}

    async def send(msg):
        out.append(msg)

    await mcp.app(scope, receive, send)
    status = out[0]["status"]
    data = out[1].get("body") or b""
    return status, json.loads(data) if data else None


async def tool(key: str, name: str, **args):
    status, body = await rpc(key, "tools/call", {"name": name, "arguments": args})
    assert status == 200, body
    res = body["result"]
    return (not res["isError"]), res["structuredContent"].get("result", res["structuredContent"].get("error"))


class PilotKeyApiTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="ana", password="pw-123456")
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_only_supporters_create_a_key(self):
        got = self.client.get("/api/pilot/key/").json()
        self.assertFalse(got["allowed"])
        res = self.client.post("/api/pilot/key/", {"name": "Bot"}, format="json")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json()["code"], "not_supporter")
        supporter.grant(self.user)
        self.assertTrue(self.client.get("/api/pilot/key/").json()["allowed"])
        self.assertEqual(self.client.post("/api/pilot/key/", {"name": "Bot"}, format="json").status_code, 201)

    def test_create_rename_and_revoke(self):
        supporter.grant(self.user)
        self.assertIsNone(self.client.get("/api/pilot/key/").json()["pilot"])
        self.assertEqual(self.client.post("/api/pilot/key/", {"name": "  "}, format="json").status_code, 400)
        made = self.client.post("/api/pilot/key/", {"name": "Robô  da Ana"}, format="json").json()
        self.assertTrue(made["key"].startswith("upk_ai_"))
        self.assertEqual(made["name"], "Robô da Ana")
        self.assertTrue(made["key"].startswith(made["prefix"]))
        got = self.client.get("/api/pilot/key/").json()["pilot"]
        self.assertNotIn("key", got)
        self.assertEqual(self.client.patch("/api/pilot/key/", {"name": "Bot"}, format="json").json()["name"], "Bot")
        # Trocar a chave invalida a anterior
        again = self.client.post("/api/pilot/key/", {"name": "Bot"}, format="json").json()
        self.assertNotEqual(again["key"], made["key"])
        self.assertEqual(self.client.delete("/api/pilot/key/").status_code, 204)
        self.assertIsNone(self.client.get("/api/pilot/key/").json()["pilot"])


class PilotGameTests(TransactionTestCase):
    """A IA joga pelo segundo lugar do treino, pelo MCP, vendo só o que um oponente vê."""

    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()
        keys._cache.clear()
        board._texts.clear()

    latest = tt.TableSocketTests.latest
    open = tt.PracticeTableTests.open

    async def test_mcp_needs_a_valid_key(self):
        self.assertEqual((await rpc(None, "tools/list"))[0], 401)
        self.assertEqual((await rpc("upk_ai_nope", "tools/list"))[0], 401)

    async def test_ai_plays_the_second_seat(self):
        slug = await sync_to_async(make_deck)()
        await sync_to_async(Card.objects.filter(name="Bear").update)(
            mana_cost="{1}{G}", type_line="Creature — Bear", oracle_text="A bear."
        )
        ana = await sync_to_async(make_user)("ana")
        user = await sync_to_async(get_user_model().objects.get)(username="ana")
        await sync_to_async(supporter.grant)(user)
        _, key = await sync_to_async(keys.create)(user, "Robô")

        status, body = await rpc(key, "initialize", {"protocolVersion": "2025-06-18"})
        self.assertEqual(status, 200)
        self.assertIn("no rules engine".lower(), body["result"]["instructions"].lower())
        names = {t["name"] for t in (await rpc(key, "tools/list"))[1]["result"]["tools"]}
        self.assertTrue({"get_board", "wait_for", "move_card", "cast", "pass_turn"} <= names)
        ok, out = await tool(key, "get_assignment")
        self.assertTrue(ok)
        self.assertIsNone(out)  # ainda sem mesa

        a = await self.open(ana, {"practice": True})
        first = await self.latest(a)
        me, ghost = first["players"]
        # Ana carrega um deck para cada lugar (o da IA pelo "jogar como") e compra a mão dela
        await a.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
        await a.send_json_to({"type": "draw", "n": 7})
        await self.latest(a)
        await a.send_json_to({"type": "practice_switch"})
        await self.latest(a)
        await a.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
        await self.latest(a)
        # Entrega o lugar à IA: volta a jogar com o próprio lugar e deixa de ver a mão do outro
        await a.send_json_to({"type": "pilot", "on": True})
        handed = await self.latest(a)
        self.assertEqual(handed["you"], me["id"])
        self.assertEqual(handed["options"]["pilot"]["name"], "Robô")
        players = {p["id"]: p for p in handed["players"]}
        self.assertEqual(players[ghost["id"]]["name"], "Robô")
        await a.send_json_to({"type": "practice_switch"})
        self.assertEqual((await self.latest(a))["type"], "error")  # não troca mais de lugar

        ok, out = await tool(key, "get_assignment")
        self.assertEqual((out["table"], out["you"]["seat_id"], out["owner"]["name"]), ("TREINO", ghost["id"], "ana"))
        ok, out = await tool(key, "wait_for", since=0, timeout_s=0)
        self.assertFalse(out["still_waiting"])
        cursor = out["cursor"]
        ok, _ = await tool(key, "draw", count=7)
        self.assertTrue(ok)
        view = await self.latest(a)
        robot = next(p for p in view["players"] if p["id"] == ghost["id"])
        self.assertIsNone(robot["hand"])  # Ana não vê a mão da IA
        self.assertEqual(robot["counts"]["hand"], 7)
        self.assertTrue(robot["online"])

        board_text = (await tool(key, "get_board"))[1]
        self.assertIn("Your hand (7)", board_text)
        self.assertIn("Hand: 7 cards (hidden)", board_text)  # a de Ana, escondida
        t = state.TABLES["TREINO"]
        seat = t.seat_of(ghost["id"])
        hand = seat["zones"]["hand"]
        bear = next(c for c in hand if seat["cards"][c]["name"] == "Bear")
        self.assertIn('"Bear" {1}{G} Creature — Bear — A bear.', board_text)
        # Nome errado: recusado, nada muda
        ok, out = await tool(key, "move_card", card=bear, title="Forest", to="battlefield")
        self.assertFalse(ok)
        self.assertIn("Bear", out)
        self.assertIn(bear, seat["zones"]["hand"])
        # Chat que entrega uma carta escondida é recusado
        ok, out = await tool(key, "chat", text="tenho um Bear na mão")
        self.assertFalse(ok)
        ok, _ = await tool(key, "chat", text="Keep.")
        self.assertTrue(ok)
        # Lança: vai para a pilha; resolve: campo
        ok, _ = await tool(key, "cast", card=bear, title="Bear")
        self.assertTrue(ok)
        self.assertEqual(t.data["stack"][-1]["name"], "Bear")
        ok, _ = await tool(key, "resolve")
        self.assertTrue(ok)
        self.assertIn(bear, [i["id"] for i in seat["zones"]["battlefield"]])
        # Mais cartas no campo: o campo da IA se organiza sozinho (nada empilhado), sem linha no registro
        pool = seat["zones"]["hand"] + seat["zones"]["library"]
        for c in [c for c in pool if seat["cards"][c]["name"] == "Forest"][:2]:
            ok, _ = await tool(key, "move_card", card=c, title="Forest", to="battlefield")
            self.assertTrue(ok)
        spots = [(i["x"], i["y"]) for i in seat["zones"]["battlefield"] if i.get("slot") is None]
        self.assertEqual(len(spots), 3)
        self.assertEqual(len(set(spots)), 3)
        self.assertNotIn("arrange", [e["kind"] for e in t.data["log"]])
        ok, _ = await tool(key, "tap_card", card=bear, title="Bear", tapped=True)
        self.assertTrue(ok)
        ok, _ = await tool(key, "target", card=bear, title="Bear", to_player="owner")
        self.assertTrue(ok)
        # Não mexe na vida de Ana; a própria, sim
        ok, _ = await tool(key, "change_my_life", delta=-3)
        self.assertEqual(seat["life"], 37)
        await self.latest(a)

        # Ana compra uma carta: isso não acorda a IA (chega junto quando ela acordar)
        cursor = t.data["seq"]
        await a.send_json_to({"type": "draw", "n": 1})
        await self.latest(a)
        ok, out = await tool(key, "wait_for", since=cursor, timeout_s=0.5)
        self.assertTrue(out["still_waiting"])
        # Ana fala no chat: o wait_for acorda com a mensagem (e a compra de antes)
        await a.send_json_to({"type": "chat", "text": "bloqueio com nada"})
        await self.latest(a)
        ok, out = await tool(key, "wait_for", since=cursor, timeout_s=1)
        self.assertFalse(out["still_waiting"])
        self.assertIn('ana says: "bloqueio com nada"', out["events"])
        # Alerta: a IA espera até Ana fazer outra coisa
        await a.send_json_to({"type": "signal", "what": "alert"})
        await self.latest(a)
        ok, out = await tool(key, "draw")
        self.assertFalse(ok)
        self.assertIn("hold", out.lower())
        await a.send_json_to({"type": "chat", "text": "pode seguir"})
        await self.latest(a)
        ok, _ = await tool(key, "draw")
        self.assertTrue(ok)

        # Pegar o lugar de volta: a IA fica sem mesa
        await a.send_json_to({"type": "pilot", "on": False})
        back = await self.latest(a)
        self.assertIsNone(back["options"]["pilot"])
        ok, out = await tool(key, "get_board")
        self.assertFalse(ok)
        await a.disconnect()

    async def test_pilot_needs_a_key(self):
        ana = await sync_to_async(make_user)("ana")
        user = await sync_to_async(get_user_model().objects.get)(username="ana")
        await sync_to_async(supporter.grant)(user)
        a = await self.open(ana, {"practice": True})
        await self.latest(a)
        await a.send_json_to({"type": "pilot", "on": True})
        self.assertEqual((await self.latest(a))["code"], "no_pilot_key")
        await a.disconnect()

    async def test_lapsed_supporter_loses_the_ai(self):
        """Apoio vencido: a chave guardada para de valer no servidor e o lugar não é entregue."""
        ana = await sync_to_async(make_user)("ana")
        user = await sync_to_async(get_user_model().objects.get)(username="ana")
        await sync_to_async(supporter.grant)(user)
        _, key = await sync_to_async(keys.create)(user, "Robô")
        self.assertEqual((await rpc(key, "tools/list"))[0], 200)
        await sync_to_async(supporter.revoke)(user)
        keys._cache.clear()
        status, body = await rpc(key, "tools/list")
        self.assertEqual(status, 403)
        self.assertIn("supporter", body["error"]["message"])
        a = await self.open(ana, {"practice": True})
        await self.latest(a)
        await a.send_json_to({"type": "pilot", "on": True})
        self.assertEqual((await self.latest(a))["code"], "not_supporter")
        await a.disconnect()


class CasualAiTests(TransactionTestCase):
    """Mesa casual: quem abriu põe a IA num lugar vazio; ela joga contra todos e a mesa não conta para nada."""

    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()
        keys._cache.clear()
        board._texts.clear()

    latest = tt.TableSocketTests.latest
    open = tt.PracticeTableTests.open

    async def test_ai_fills_a_seat_at_a_casual_table(self):
        from tables.models import GameReplay, PlayTime, TableResult

        slug = await sync_to_async(make_deck)()
        ana, bia = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("bia")
        users = get_user_model().objects
        ana_user = await sync_to_async(users.get)(username="ana")
        await sync_to_async(supporter.grant)(ana_user)
        _, key = await sync_to_async(keys.create)(ana_user, "Robô")

        a = await self.open(ana, {"players": 4})
        await self.latest(a)
        b = await self.open(bia)
        await self.latest(b)
        await self.latest(a)
        # Só quem abriu põe a IA
        await b.send_json_to({"type": "pilot", "on": True})
        self.assertEqual((await self.latest(b))["code"], "ai_host_only")
        await a.send_json_to({"type": "pilot", "on": True})
        view = await self.latest(a)
        robot = next(p for p in view["players"] if p["name"] == "Robô")
        self.assertEqual((robot["id"], robot["ai_of"], robot["seat"]), (-ana_user.id, "ana", 3))
        self.assertTrue(view["options"]["ai_game"])
        self.assertFalse(view["options"]["rated"])
        self.assertEqual(view["options"]["pilot"]["seat"], robot["id"])
        self.assertFalse(robot["online"])
        # Só uma IA por mesa
        await a.send_json_to({"type": "pilot", "on": True})
        self.assertEqual((await self.latest(a))["code"], "ai_already")
        # Deck da IA: escolhido pela dona; Bia não pode
        await b.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug, "for_ai": True})
        self.assertEqual((await self.latest(b))["code"], "ai_host_only")
        await a.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug, "for_ai": True})
        await self.latest(a)
        for ws in (a, b):
            await ws.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
            await self.latest(ws)
        t = state.TABLES["TREINO"]
        self.assertEqual(t.seat_of(robot["id"])["deck"]["name"], "Test Deck")
        self.assertEqual(t.mates(ana_user.id), {ana_user.id})  # a dona não controla a IA

        # A IA vê os dois oponentes, cada um com a mão escondida
        ok, out = await tool(key, "get_assignment")
        self.assertTrue(ok)
        self.assertEqual({p["name"] for p in out["opponents"]}, {"ana", "bia"})
        self.assertIn("casual", out["game"])
        ok, _ = await tool(key, "draw", count=7)
        self.assertTrue(ok)
        text = (await tool(key, "get_board"))[1]
        self.assertIn("OPPONENT (your owner): ana", text)
        self.assertIn("OPPONENT: bia", text)
        bview = await self.latest(b)
        self.assertIsNone(next(p for p in bview["players"] if p["id"] == robot["id"])["hand"])
        self.assertTrue(next(p for p in bview["players"] if p["id"] == robot["id"])["online"])
        # Ninguém senta mais na mesa da IA depois de começar; Bia aponta para a IA pelo nome
        seat = t.seat_of(robot["id"])
        bear = next(c for c in seat["zones"]["hand"] + seat["zones"]["library"] if seat["cards"][c]["name"] == "Bear")
        ok, _ = await tool(key, "move_card", card=bear, title="Bear", to="battlefield")
        self.assertTrue(ok)
        ok, out = await tool(key, "target", card=bear, title="Bear", to_player="ninguém")
        self.assertFalse(ok)
        self.assertIn("bia", out)
        ok, _ = await tool(key, "target", card=bear, title="Bear", to_player="Bia")
        self.assertTrue(ok)
        # O Alerta de Bia segura a IA; outra ação de Bia a libera (a de Ana, não)
        await b.send_json_to({"type": "signal", "what": "alert"})
        await self.latest(b)
        ok, out = await tool(key, "draw")
        self.assertFalse(ok)
        self.assertIn("Alert", out)
        await a.send_json_to({"type": "chat", "text": "oi"})
        await self.latest(a)
        self.assertFalse((await tool(key, "draw"))[0])
        await b.send_json_to({"type": "chat", "text": "pode"})
        await self.latest(b)
        self.assertTrue((await tool(key, "draw"))[0])

        # Partida: a IA desiste e o jogo continua; Bia desiste e Ana vence, sem gravar nada
        await a.send_json_to({"type": "pass_turn"})
        await self.latest(a)
        ok, out = await tool(key, "concede")
        self.assertTrue(ok)
        self.assertIn("keep playing", out)
        self.assertIsNone(t.data["result"])
        await b.send_json_to({"type": "concede"})
        closed = await b.receive_json_from()
        while closed.get("type") != "closed":
            closed = await b.receive_json_from()
        self.assertEqual(await sync_to_async(TableResult.objects.count)(), 0)
        self.assertEqual(await sync_to_async(GameReplay.objects.count)(), 0)
        self.assertEqual(await sync_to_async(PlayTime.objects.count)(), 0)
        await a.disconnect()
        await b.disconnect()

    async def test_ai_leaves_with_its_owner_and_not_after_start(self):
        slug = await sync_to_async(make_deck)()
        ana, bia = await sync_to_async(make_user)("ana"), await sync_to_async(make_user)("bia")
        ana_user = await sync_to_async(get_user_model().objects.get)(username="ana")
        await sync_to_async(supporter.grant)(ana_user)
        await sync_to_async(keys.create)(ana_user, "Robô")
        a = await self.open(ana, {"players": 4})
        await self.latest(a)
        b = await self.open(bia)
        await self.latest(b)
        await a.send_json_to({"type": "load_deck", "kind": "precon", "ref": slug})
        await a.send_json_to({"type": "pass_turn"})
        await self.latest(a)
        await a.send_json_to({"type": "pilot", "on": True})
        self.assertEqual((await self.latest(a))["code"], "already_started")
        t = state.TABLES["TREINO"]
        t.data["turn"] = {"player": None, "number": 0}
        await a.send_json_to({"type": "pilot", "on": True})
        await self.latest(a)
        self.assertIsNotNone(t.seat_of(-ana_user.id))
        # Tirar a IA libera o lugar; pôr de novo e sair da mesa: a IA sai junto
        await a.send_json_to({"type": "pilot", "on": False})
        await self.latest(a)
        self.assertIsNone(t.seat_of(-ana_user.id))
        self.assertTrue(t.unrecorded)  # a mesa continua sem contar para nada
        await a.send_json_to({"type": "pilot", "on": True})
        await self.latest(a)
        await a.send_json_to({"type": "abandon"})
        await self.latest(b)
        self.assertIsNone(t.seat_of(-ana_user.id))
        self.assertIsNone(t.pilot)
        await a.disconnect()
        await b.disconnect()
