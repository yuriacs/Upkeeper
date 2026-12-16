import random
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from tables.store import deck_cards_sync, tournament_setup
from tournaments import sealed, services
from tournaments.models import SealedPool, Tournament


def card(i, rarity, **extra):
    return {
        "id": f"id-{i}",
        "name": extra.pop("name", f"{rarity.title()} {i}"),
        "rarity": rarity,
        "booster": True,
        "type_line": extra.pop("type_line", "Creature — Test"),
        "image_uris": {"normal": f"https://img/{i}.jpg"},
        "finishes": ["nonfoil", "foil"],
        "prices": {"usd": "0.10", "usd_foil": "0.50"},
        "oracle_text": "Flying",
        "power": "2",
        "toughness": "2",
        "mana_cost": "{1}{W}",
        "cmc": 2,
        "colors": ["W"],
        **extra,
    }


CARDS = (
    [card(i, "common") for i in range(40)]
    + [card(100 + i, "uncommon") for i in range(20)]
    + [card(200 + i, "rare") for i in range(12)]
    + [card(300 + i, "mythic") for i in range(4)]
    + [card(400 + i, "common", name=n, type_line=f"Basic Land — {n}") for i, n in enumerate(sealed.BASICS.values())]
)
SET = {"code": "tst", "name": "Test Set", "icon_svg_uri": "https://svg/tst.svg", "released_at": "2024-06-01",
       "set_type": "expansion", "card_count": 300, "digital": False}


def fake_fetch(url):
    if "/sets/" in url:
        return SET if url.endswith("/tst") else None
    return {"data": CARDS, "has_more": False}


def users(n):
    User = get_user_model()
    return [User.objects.create_user(username=f"s{i}", email=f"s{i}@x.com", password="pw-123456") for i in range(n)]


class PrereleaseTests(TestCase):
    def setUp(self):
        cache.clear()
        patcher = mock.patch("tournaments.sealed._get", fake_fetch)  # nada vai ao Scryfall
        patcher.start()
        self.addCleanup(patcher.stop)
        self.users = users(3)
        self.t = services.create(self.users[0], {"name": "Pré", "kind": "league", "format": "prerelease", "set": "tst"})

    def test_create_forces_a_1v1_bracket_with_the_set(self):
        self.assertEqual(self.t.kind, Tournament.BRACKET)
        self.assertEqual(self.t.team_size, 1)
        self.assertEqual(self.t.sealed["name"], "Test Set")
        self.assertEqual(self.t.sealed["pack"], "play")
        with self.assertRaises(services.TournamentError) as err:
            services.create(self.users[0], {"name": "X", "kind": "bracket", "format": "prerelease", "set": "nope"})
        self.assertEqual(err.exception.code, "bad_set")

    def test_join_gives_six_packs_and_a_foil_promo(self):
        entry = services.join(self.t, self.users[1], set())
        kit = SealedPool.objects.get(entry=entry).kit
        self.assertEqual(kit["packs"], [14] * 6)
        self.assertEqual(len(kit["cards"]), 6 * 14 + 1)
        promo = kit["cards"][-1]
        self.assertTrue(promo["promo"] and promo["foil"])
        self.assertIn(promo["rarity"], ("rare", "mythic"))
        self.assertEqual(set(kit["basics"]), set(sealed.BASICS))

    def test_leaving_and_joining_again_gives_the_same_kit(self):
        def kit(user):
            return SealedPool.objects.get(entry=services.join(self.t, user, set())).kit

        first, other = kit(self.users[1]), kit(self.users[2])
        self.assertNotEqual(first, other)
        services.leave(self.t, services.entry_of(self.t, self.users[1].id))
        self.t = Tournament.objects.get(pk=self.t.pk)
        self.assertEqual(kit(self.users[1]), first)

    def test_cannot_join_if_it_started_meanwhile(self):
        Tournament.objects.filter(pk=self.t.pk).update(status=Tournament.RUNNING)  # self.t ainda diz "aberto"
        with self.assertRaises(services.TournamentError) as err:
            services.join(self.t, self.users[1], set())
        self.assertEqual(err.exception.code, "not_open")

    def test_draft_booster_packs_before_play_boosters(self):
        pool = sealed.set_pool("tst", fake_fetch)
        pack = sealed.build_pack(pool, "draft", random.Random(3))
        self.assertEqual(len(pack), 15)
        self.assertIn(pack[-1]["rarity"], ("rare", "mythic"))

    def test_deck_rules(self):
        cards = [{}] * 85
        with self.assertRaises(sealed.SealedError):
            sealed.clean_deck(cards, {"main": [1, 1], "basics": {}})
        with self.assertRaises(sealed.SealedError):
            sealed.clean_deck(cards, {"main": [90], "basics": {}})
        with self.assertRaises(sealed.SealedError) as err:
            sealed.clean_deck(cards, {"main": list(range(20)), "basics": {"W": 19}})
        self.assertEqual(err.exception.code, "deck_small")
        deck = sealed.clean_deck(cards, {"main": list(range(23)), "basics": {"W": 17, "U": 0}})
        self.assertEqual(deck["basics"], {"W": 17})

    def test_start_needs_every_deck_and_the_table_loads_it(self):
        a = services.join(self.t, self.users[1], set())
        b = services.join(self.t, self.users[2], set())
        with self.assertRaises(services.TournamentError) as err:
            services.start(self.t, random.Random(1))
        self.assertEqual(err.exception.code, "decks_missing")
        for e in (a, b):
            services.save_sealed(self.t, e, {"deck": {"main": list(range(23)), "basics": {"G": 17}}})
        services.start(self.t, random.Random(1))
        self.t.refresh_from_db()
        self.assertEqual(self.t.status, Tournament.RUNNING)
        match = self.t.matches.get(round=1)
        setup = tournament_setup.func(match.code)  # o mesmo que a mesa chama (sem o async)
        self.assertTrue(setup["tournament"]["sealed"])
        meta, rows = deck_cards_sync("sealed", f"{self.t.pk}:{self.users[1].id}")
        self.assertEqual(meta["life"], 20)
        self.assertEqual(sum(r["quantity"] for r in rows), 40)
        self.assertIn("Forest", [r["name"] for r in rows])
        self.assertIsNone(deck_cards_sync("sealed", f"{self.t.pk}:{self.users[0].id}"))

    def test_api_kit_and_deck(self):
        client = APIClient()
        client.force_authenticate(self.users[1])
        r = client.post(f"/api/tournaments/{self.t.pk}/join/", format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["format"], "prerelease")
        self.assertFalse(r.data["entries"][0]["deck_ready"])
        r = client.get(f"/api/tournaments/{self.t.pk}/sealed/")
        self.assertEqual(len(r.data["cards"]), 85)
        self.assertFalse(r.data["opened"])
        r = client.put(f"/api/tournaments/{self.t.pk}/sealed/", {"opened": True}, format="json")
        self.assertTrue(r.data["opened"])
        r = client.put(f"/api/tournaments/{self.t.pk}/sealed/", {"deck": {"main": [0], "basics": {}}}, format="json")
        self.assertEqual(r.data["code"], "deck_small")
        r = client.put(
            f"/api/tournaments/{self.t.pk}/sealed/", {"deck": {"main": list(range(25)), "basics": {"R": 15}}}, format="json"
        )
        self.assertEqual(r.data["deck"]["basics"], {"R": 15})
        r = client.get(f"/api/tournaments/{self.t.pk}/")
        self.assertTrue(r.data["entries"][0]["deck_ready"])
        # Quem não está inscrito não vê kit nenhum
        other = APIClient()
        other.force_authenticate(self.users[2])
        self.assertEqual(other.get(f"/api/tournaments/{self.t.pk}/sealed/").status_code, 404)
