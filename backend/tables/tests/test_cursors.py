"""Cursor ao vivo (tables/cursors.py) e a medição do custo dele (tables/livecost.py)."""

import asyncio
from unittest import mock

from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase, override_settings
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from tables import consumers, cursors, livecost, state
from tables.models import LiveCostDay
from tables.tests.test_admin import staff_client, table_with_two
from tables.tests.test_tables import app

User = get_user_model()


class CursorTests(TransactionTestCase):
    def setUp(self):
        state.TABLES.clear()
        consumers._loading.clear()
        cursors.ROOMS.clear()
        livecost.totals = livecost._zero()

    async def sit(self, uid, on=True):
        token = await sync_to_async(lambda: Token.objects.get_or_create(user_id=uid)[0].key)()
        ws = WebsocketCommunicator(app, "/ws/tables/CURSOR/")
        await ws.connect()
        await ws.send_json_to({"type": "auth", "token": token, "delta": True})
        while (await ws.receive_json_from())["type"] != "state":
            pass
        if on:
            await ws.send_json_to({"type": "cursors", "on": True})
        return ws

    async def next(self, ws, kind="cur"):
        while (msg := await ws.receive_json_from())["type"] != kind:
            pass
        return msg

    async def quiet(self, ws):
        """Nenhum cursor chega nas próximas batidas."""
        while not await ws.receive_nothing(timeout=0.5):
            self.assertNotEqual((await ws.receive_json_from())["type"], "cur")

    async def test_relay(self):
        t, ana, beto = await sync_to_async(table_with_two)("CURSOR")
        a, b = await self.sit(ana), await self.sit(beto)
        gen = t.gen
        # Vários movimentos na mesma batida: só o último vai
        for x in (100, 200, 300):
            await a.send_json_to({"type": "cur", "b": beto, "x": x, "y": 5000, "c": "c12"})
        self.assertEqual((await self.next(b))["p"], [[ana, beto, 300, 1050, "c12"]])
        # Os dois na mesma batida: uma mensagem com os dois
        await a.send_json_to({"type": "cur", "b": ana, "x": 1, "y": 2})
        await b.send_json_to({"type": "cur"})
        self.assertCountEqual((await self.next(a))["p"], [[ana, ana, 1, 2], [beto]])
        await self.next(b)
        # Não mexe na mesa; campo de ninguém e números estranhos não passam
        self.assertEqual(t.gen, gen)
        for bad in ({"b": 999, "x": 1, "y": 1}, {"b": beto, "x": "1", "y": 1}, {"b": True, "x": 1, "y": 1}, {"b": beto, "x": 1.5, "y": 1}):
            await a.send_json_to({"type": "cur", **bad})
        await self.quiet(b)
        self.assertEqual(cursors.ROOMS["CURSOR"].moved, {})
        # Quem desligou não recebe, e ninguém olhando o servidor nem guarda
        await b.send_json_to({"type": "cursors", "on": False})
        await a.send_json_to({"type": "cur", "b": ana, "x": 5, "y": 5})
        await self.quiet(b)
        await a.disconnect()
        self.assertEqual(cursors.ROOMS, {})
        await b.disconnect()
        self.assertGreater(livecost.totals["cursor_in"], 6)
        self.assertEqual(livecost.totals["cursor_out"], 3)
        before = livecost.totals["game_out"]
        c = await self.sit(ana, on=False)
        await c.send_json_to({"type": "life", "delta": -1})
        await self.next(c, "delta")
        self.assertGreaterEqual(livecost.totals["game_out"], before + 2)  # a mesa inteira e a mudança
        await c.disconnect()

    def test_slower_with_many_tables(self):
        self.assertEqual(cursors.pace(), cursors.TICK)
        cursors.ROOMS.update({str(n): None for n in range(30)})
        self.assertAlmostEqual(cursors.pace(), cursors.TICK * 3)
        cursors.ROOMS.clear()

    async def test_too_fast_is_dropped(self):
        _, ana, beto = await sync_to_async(table_with_two)("CURSOR")
        a, b = await self.sit(ana), await self.sit(beto)
        with mock.patch.object(cursors, "moved") as moved:
            for x in range(100):
                await a.send_json_to({"type": "cur", "b": ana, "x": x, "y": 1})
            await a.send_json_to({"type": "cursors", "on": True})
            await asyncio.sleep(0.2)
            self.assertLess(moved.call_count, 40)
        await a.disconnect()
        await b.disconnect()

    @override_settings(LIVE_CURSORS=False)
    async def test_off_on_the_server(self):
        _, ana, beto = await sync_to_async(table_with_two)("CURSOR")
        a = await self.sit(ana)
        self.assertEqual(await self.next(a, "cursors"), {"type": "cursors", "on": False})
        self.assertEqual(cursors.ROOMS, {})
        await a.disconnect()

    def test_report(self):
        client = staff_client()
        livecost.add("cursor", "in", 50)
        livecost.add("cursor", "out", 150)
        livecost.add("game", "out", 800)
        livecost.totals["cursor_cpu"] += 2
        livecost.totals["cursor_seconds"] += 1800
        livecost.flush()
        self.assertEqual(livecost.totals["cursor_in"], 0)
        livecost.add("cursor", "in", 1000)  # ainda na memória
        livecost.flush()  # soma ao mesmo dia
        self.assertEqual(LiveCostDay.objects.get().cursor_in, 2)
        data = client.get("/api/admin/live-cost/").data
        self.assertEqual(data["total"]["cursor_in_bytes"], 1050)
        self.assertEqual((data["hour_cpu"], data["hour_bytes"], data["share_bytes"]), (4, 2400, 0.6))
        self.assertEqual((len(data["by_day"]), data["by_day"][-1]["cursor_in"]), (30, 2))
        self.assertIn(APIClient().get("/api/admin/live-cost/").status_code, (401, 403))
