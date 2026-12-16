"""Símbolos próprios: validação, na carta e guardados na conta."""

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient

from tables import state, symbols

URL = "/api/tables/symbols/"


class CleanTests(SimpleTestCase):
    def test_accepts_emoji(self):
        for emoji in ("🔥", "❤️", "👩‍👩‍👧", "👍🏽", "🇧🇷", "1️⃣", "★"):
            self.assertEqual(symbols.clean(emoji, " Meu   nome "), (emoji, "Meu nome"), emoji)

    def test_refuses_text_and_bad_names(self):
        for emoji in ("", "a", "abc", "🔥 🔥", "🔥a", ":", "7", "é", "\x00", "🔥" * 11, None):
            self.assertIsNone(symbols.clean(emoji, "x"), emoji)
        for name in ("", "   ", "x" * 21, "\u202e", None):
            self.assertIsNone(symbols.clean("🔥", name), name)


class OnCardTests(TestCase):
    def setUp(self):
        t = self.t = state.Table(state.new_table("SYMB1"))
        for uid in (1, 2):
            t.join(uid, f"p{uid}")
        rows = [{"name": f"C{i}", "image": "", "quantity": 1, "is_commander": False} for i in range(6)]
        t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        t.draw_to(1, 1, "battlefield")
        self.card = t.seat_of(1)["zones"]["battlefield"][0]["id"]

    def on_card(self, viewer=2):
        seat = next(p for p in self.t.view(viewer)["players"] if p["id"] == 1)
        return seat["battlefield"][0]["symbols"]

    def test_toggle_and_everyone_sees(self):
        t = self.t
        t.symbol(1, self.card, "flying")
        t.symbol(1, self.card, "c:🔥: Queimando ")
        self.assertEqual(self.on_card(), ["flying", "c:🔥:Queimando"])
        self.assertEqual(t.data["log"][-1]["text"], "c:🔥:Queimando")
        t.symbol(1, self.card, "c:🔥:Queimando")
        self.assertEqual(self.on_card(), ["flying"])

    def test_refuses_bad_and_limits_custom(self):
        t = self.t
        for bad in ("c:abc:x", "c:🔥", "c:🔥:", "🔥", 5, ["c:🔥:x"]):
            with self.assertRaises(state.ActionError):
                t.symbol(1, self.card, bad)
        for i in range(state.MAX_CUSTOM_SYMBOLS):
            t.symbol(1, self.card, f"c:🔥:n{i}")
        with self.assertRaises(state.ActionError):
            t.symbol(1, self.card, "c:🔥:mais um")
        t.symbol(1, self.card, "flying")  # os prontos continuam cabendo
        self.assertIn("flying", self.on_card())


class AccountTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user("ana", password="x")
        self.api = APIClient()
        self.api.force_authenticate(self.user)

    def test_save_and_read(self):
        self.assertEqual(self.api.get(URL).json(), {"symbols": [], "max": symbols.MAX_MINE})
        rows = [{"emoji": "🔥", "name": "Queimando"}, {"emoji": "🔥", "name": "Queimando"}, {"emoji": "⭐", "name": "Meta"}]
        res = self.api.put(URL, {"symbols": rows}, format="json")
        self.assertEqual(res.json()["symbols"], rows[1:])
        self.assertEqual(self.api.get(URL).json()["symbols"], rows[1:])

    def test_refuses_bad_lists_and_visitors(self):
        for bad in (None, "x", [1], [{"emoji": "a", "name": "x"}], [{"emoji": "🔥", "name": f"n{i}"} for i in range(25)]):
            self.assertEqual(self.api.put(URL, {"symbols": bad}, format="json").status_code, 400)
        self.assertEqual(APIClient().get(URL).status_code, 401)
