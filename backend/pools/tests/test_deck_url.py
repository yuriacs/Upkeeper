import json

from django.test import SimpleTestCase

from pools.services.deck_url import DeckUrlError, fetch_deck
from pools.services.decklist import parse_decklist


def _card(name, qty=1, cats=(), set_code="cmr", number="1", deleted=False):
    return {
        "quantity": qty,
        "categories": list(cats),
        "deletedAt": "2024-01-01" if deleted else None,
        "card": {"oracleCard": {"name": name}, "edition": {"editioncode": set_code}, "collectorNumber": number},
    }


ARCHIDEKT = {
    "name": "Fungos",
    "categories": [
        {"name": "Commander", "includedInDeck": True},
        {"name": "Ramp", "includedInDeck": True},
        {"name": "Maybeboard", "includedInDeck": False},
        {"name": "Fora", "includedInDeck": False},
    ],
    "cards": [
        _card("Thelon of Havenwood", cats=["Commander"]),
        _card("Sol Ring", cats=["Ramp"], number="472"),
        _card("Forest", qty=30, cats=["Land"], set_code="", number=""),
        _card("Fire // Ice", cats=["Removal"]),
        _card("Lightning Bolt", cats=["Maybeboard"]),
        _card("Island", cats=["Fora"]),
        _card("Apagada", deleted=True),
    ],
}


class DeckUrlTests(SimpleTestCase):
    def fetch(self, url, body):
        calls = []

        def get(u, accept):
            calls.append(u)
            return body if isinstance(body, bytes) else json.dumps(body).encode()

        return fetch_deck(url, get=get), calls

    def test_archidekt(self):
        out, calls = self.fetch("https://archidekt.com/decks/123456/fungos?x=1", ARCHIDEKT)
        self.assertEqual(calls, ["https://archidekt.com/api/decks/123456/"])
        self.assertEqual(out["name"], "Fungos")
        self.assertEqual(out["warnings"], [])
        lines = parse_decklist(out["decklist"])
        self.assertEqual(
            [(l.quantity, l.name, l.is_commander) for l in lines],
            [(1, "Thelon of Havenwood", True), (1, "Sol Ring", False), (30, "Forest", False), (1, "Fire // Ice", False)],
        )
        self.assertEqual((lines[1].set_code, lines[1].collector_number), ("CMR", "472"))
        self.assertIn("Maybeboard\n1 Lightning Bolt (CMR) 1", out["decklist"])
        self.assertNotIn("Island", out["decklist"])
        self.assertNotIn("Apagada", out["decklist"])

    def test_archidekt_without_commander_warns(self):
        deck = {**ARCHIDEKT, "cards": ARCHIDEKT["cards"][1:3]}
        out, _ = self.fetch("archidekt.com/decks/9", deck)
        self.assertEqual(len(out["warnings"]), 1)

    def test_goldfish(self):
        out, calls = self.fetch("https://www.mtggoldfish.com/deck/6539015#paper", b"1 Sol Ring\n1 Island\n")
        self.assertEqual(calls, ["https://www.mtggoldfish.com/deck/download/6539015"])
        self.assertEqual(out["decklist"], "1 Sol Ring\n1 Island")

    def test_moxfield(self):
        body = {
            "name": "Winota",
            "boards": {
                "commanders": {"cards": {"a": {"quantity": 1, "card": {"name": "Winota, Joiner of Forces", "set": "iko", "cn": "216"}}}},
                "mainboard": {"cards": {
                    "b": {"quantity": 1, "card": {"name": "Sol Ring", "set": "c14", "cn": "270"}},
                    "c": {"quantity": 30, "card": {"name": "Mountain", "set": "", "cn": ""}},
                }},
                "maybeboard": {"cards": {"d": {"quantity": 1, "card": {"name": "Lightning Bolt", "set": "m10", "cn": "146"}}}},
            },
        }
        out, calls = self.fetch("https://moxfield.com/decks/j-0aJlxuOUm9FnKRvJcfZw?x=1", body)
        self.assertEqual(calls, ["https://api2.moxfield.com/v3/decks/all/j-0aJlxuOUm9FnKRvJcfZw"])
        self.assertEqual(out["name"], "Winota")
        lines = parse_decklist(out["decklist"])
        self.assertEqual(
            [(l.quantity, l.name, l.is_commander) for l in lines],
            [(1, "Winota, Joiner of Forces", True), (1, "Sol Ring", False), (30, "Mountain", False)],
        )
        self.assertIn("Maybeboard\n1 Lightning Bolt (M10) 146", out["decklist"])

    def test_moxfield_refusing_the_server_explains_the_export(self):
        def get(u, a):
            raise DeckUrlError("x", 403)

        with self.assertRaisesRegex(DeckUrlError, "Export"):
            fetch_deck("https://www.moxfield.com/decks/abcdef", get=get)

    def test_mtgtop8_commander_from_sideboard(self):
        out, calls = self.fetch(
            "https://mtgtop8.com/event?e=94911&d=920194&f=EDH", b"1 Sol Ring\n1 Badlands\nSideboard\n1 Slimefoot and Squee\n"
        )
        self.assertEqual(calls, ["https://mtgtop8.com/mtgo?d=920194"])
        lines = parse_decklist(out["decklist"])
        self.assertEqual([(l.name, l.is_commander) for l in lines],
                         [("Slimefoot and Squee", True), ("Sol Ring", False), ("Badlands", False)])

    def test_edhrec_deck_and_average(self):
        body = {"header": "Deck with Atraxa", "deck": {"commander": ["Atraxa, Praetors' Voice"],
                                                       "cards": {"Land": [["Command Tower", 1], ["Forest", 5]]}}}
        out, calls = self.fetch("https://edhrec.com/deckpreview/MsDJfT7V6LbLOsMpOFpTsw", body)
        self.assertEqual(calls, ["https://edhrec.com/api/deckpreview/MsDJfT7V6LbLOsMpOFpTsw"])
        lines = parse_decklist(out["decklist"])
        self.assertEqual([(l.quantity, l.name, l.is_commander) for l in lines],
                         [(1, "Atraxa, Praetors' Voice", True), (1, "Command Tower", False), (5, "Forest", False)])
        out, calls = self.fetch("https://edhrec.com/average-decks/atraxa-praetors-voice/budget", body)
        self.assertEqual(calls, ["https://json.edhrec.com/pages/average-decks/atraxa-praetors-voice/budget.json"])
        self.assertIn("Atraxa", out["name"])

    def test_pastebin(self):
        out, calls = self.fetch("https://pastebin.com/AbCd1234", b"1 Sol Ring\n")
        self.assertEqual(calls, ["https://pastebin.com/raw/AbCd1234"])
        self.assertEqual(out["decklist"], "1 Sol Ring")

    def test_sites_that_block_and_unknown_links(self):
        for url in ("https://moxfield.com/users/abc", "https://tappedout.net/mtg-decks/x/", "https://deckstats.net/decks/1/2-x/",
                    "https://evil.example/decks/1", "https://pastebin.com/raw/abc/../../x"):
            with self.assertRaises(DeckUrlError):
                fetch_deck(url, get=lambda u, a: self.fail("não deveria buscar"))

    def test_only_built_urls_are_fetched(self):
        # Um host parecido não passa: o endereço buscado é sempre montado a partir do id
        with self.assertRaises(DeckUrlError):
            fetch_deck("https://archidekt.com.evil.example/decks/1", get=lambda u, a: self.fail("não deveria buscar"))
