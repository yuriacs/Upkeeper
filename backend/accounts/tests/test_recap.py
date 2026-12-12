import json
import uuid
from datetime import datetime
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.authtoken.models import Token

from accounts.models import PrivateProfile
from accounts.serializers import profile_of
from achievements.models import UserAchievement
from decks.models import Card, Deck, Draw, DrawEntry, Edition
from tables import state, store
from tables.models import PlayerGameStats, PlayTime, PlayYear, TableResult

User = get_user_model()
IMG = "https://cards.scryfall.io/normal/x.jpg"
TZ = timezone.get_current_timezone()


def card(name, type_line="Creature — Elf", identity="G"):
    return Card.objects.create(
        scryfall_id=uuid.uuid4(), name=name, type_line=type_line, color_identity=identity,
        image_normal=IMG, image_art_crop=IMG,
    )


def row(name, commander=False, type_line="Creature", quantity=1):
    return {
        "name": name, "image": IMG, "back": "", "quantity": quantity, "type_line": type_line, "is_commander": commander,
        "power": "1", "toughness": "1", "loyalty": "", "oracle_text": "", "mana_cost": "", "cmc": 1,
    }


def at(year, month, day, hour=20):
    return datetime(year, month, day, hour, tzinfo=TZ)


class GameNumbersTests(TestCase):
    """Os números de cada jogador saem da partida para rever quando ela é salva."""

    def setUp(self):
        card("Forest", "Basic Land — Forest", "")
        self.ana = User.objects.create_user("ana", "", "x")
        self.beto = User.objects.create_user("beto", "", "x")
        self.t = t = state.Table(state.new_table("RECAP01"))
        t.join(self.ana.id, "ana")
        t.join(self.beto.id, "beto")
        t.load_deck(self.ana.id, {"kind": "precon", "ref": "elfos", "name": "Elfos"}, [
            row("Elf Lord", commander=True), row("Llanowar Elves", quantity=3),
            row("Forest", type_line="Basic Land — Forest", quantity=5),
        ])
        t.load_deck(self.beto.id, {"kind": "precon", "ref": "dragoes", "name": "Dragões"},
                    [row("Dragon King", commander=True)] + [row(f"Carta {i}") for i in range(10)])
        self.clock = 1000.0
        patcher = mock.patch("tables.state.time.time", side_effect=lambda: self.clock)
        patcher.start()
        self.addCleanup(patcher.stop)

    def act(self, fn, *args, **kwargs):  # como o consumer: a foto do campo depois de cada ação
        fn(*args, **kwargs)
        self.t.replay_frame()

    def ids(self, user, name):
        seat = self.t.seat_of(user.id)
        return [cid for cid, c in seat["cards"].items() if c["name"] == name]

    def test_cards_commander_dice_and_life(self):
        t, ana = self.t, self.ana
        elves, forest = self.ids(ana, "Llanowar Elves"), self.ids(ana, "Forest")[0]
        commander = self.ids(ana, "Elf Lord")[0]
        self.act(t.pass_turn, ana.id)  # turno 1: ana
        for cid in (elves[0], elves[1], forest):
            self.act(t.move, ana.id, cid, "hand")
        self.act(t.move, ana.id, elves[0], "battlefield")  # da mão para o campo
        self.act(t.move, ana.id, forest, "battlefield")  # terreno: não conta
        self.act(t.cast, ana.id, elves[1])  # pela pilha
        self.act(t.move, ana.id, commander, "battlefield", x=0.5, y=0.5)  # comandante sai da zona dele
        with mock.patch.object(state._random, "randint", return_value=20):
            self.act(t.roll, ana.id, 20)
        with mock.patch.object(state._random, "randint", return_value=1):
            self.act(t.roll, ana.id, 2)  # moeda: cara
        self.act(t.change_life, ana.id, -35)
        self.clock += 600
        self.act(t.end_game, ana.id, ana.id)
        pk = store.save_replay.func(t.take_replay())

        mine = PlayerGameStats.objects.get(user=ana, replay_id=pk).data
        self.assertEqual(mine["cards"], {"Llanowar Elves": 2})
        self.assertEqual(mine["commander"], 1)
        self.assertEqual((mine["d20"], mine["nat20"], mine["nat1"], mine["rolls"]), (1, 1, 0, 1))
        self.assertEqual((mine["coins"], mine["heads"]), (1, 1))
        self.assertEqual((mine["won"], mine["low"], mine["seconds"]), (True, 5, 600))
        self.assertEqual(mine["deck"]["ref"], "elfos")
        theirs = PlayerGameStats.objects.get(user=self.beto, replay_id=pk).data
        self.assertEqual((theirs["won"], theirs["cards"], theirs["commander"]), (False, {}, 0))

    def test_restored_game_replaces_the_numbers(self):
        def replay(winner=None, replaces=None):
            data = {
                "code": "RECAP01", "cards": {}, "started": 1000.0, "ended": 1600.0, "winner": winner, "cut": False,
                "players": [
                    {"user": u.id, "name": u.username, "seat": i + 1, "deck": {"kind": "precon", "ref": "x", "name": "X"}}
                    for i, u in enumerate((self.ana, self.beto))
                ],
                "turns": [{"turn": 1, "player": "ana", "took": 60, "boards": [], "events": []}],
            }
            if replaces:
                data["replaces"] = replaces
            return data

        first = store.save_replay.func(replay())
        self.assertEqual(PlayerGameStats.objects.filter(replay_id=first).count(), 2)
        second = store.save_replay.func(replay(winner="beto", replaces=first))
        self.assertFalse(PlayerGameStats.objects.filter(replay_id=first).exists())
        self.assertTrue(PlayerGameStats.objects.get(user=self.beto, replay_id=second).data["won"])

    def test_play_time_by_year(self):
        store.save_play_time.func({self.ana.id: 600})
        store.save_play_time.func({self.ana.id: 300})
        year = PlayYear.objects.get(user=self.ana, year=timezone.localdate().year)
        self.assertEqual((year.seconds, year.games), (900, 2))
        self.assertEqual(PlayTime.objects.get(user=self.ana).seconds, 900)


class RecapApiTests(TestCase):
    def setUp(self):
        cache.clear()
        ed = Edition.objects.create(code="RCP", name="Retrospectiva")
        commanders = {
            "elfos": card("Elf Lord", identity="G"),
            "anjos": card("Angel Lady", "Creature — Angel", "W"),
            "dragoes": card("Dragon King", "Creature — Dragon", "R"),
        }
        for slug, c in commanders.items():
            Deck.objects.create(name=slug.title(), slug=slug, edition=ed, color_identity=c.color_identity, face_commander=c)
        card("Sol Ring", "Artifact", "")
        self.ana, self.beto, self.caio, self.dani = (User.objects.create_user(n, "", "x") for n in ("anaq", "betoq", "caioq", "daniq"))
        p = profile_of(self.caio)
        p.social_opt_in = True
        p.save()

        def game(when, winner, turns, *seats):
            data = {
                "seats": {str(i): {"user_id": u.id, "deck": {"kind": "precon", "ref": slug}} for i, (u, slug) in enumerate(seats, 1)},
                "result": {"winner": winner.id, "turn": turns},
            }
            pk = store.save_table_result.func(data, None)
            TableResult.objects.filter(pk=pk).update(finished_at=when)

        ana, beto, caio = self.ana, self.beto, self.caio
        game(at(2026, 10, 20), ana, 6, (ana, "elfos"), (beto, "dragoes"))
        game(at(2026, 11, 5), beto, 12, (ana, "elfos"), (beto, "dragoes"))
        game(at(2026, 11, 6), beto, 9, (ana, "anjos"), (beto, "dragoes"))
        game(at(2026, 11, 20), ana, 8, (ana, "elfos"), (caio, "anjos"))
        game(at(2026, 12, 1), ana, 20, (ana, "elfos"), (caio, "anjos"))
        game(at(2025, 12, 31, 22), ana, 3, (ana, "elfos"), (self.dani, "dragoes"))  # outro ano: fica de fora
        draw = Draw.objects.create(code="RCPDRAW", winner_position=2, result_at=at(2026, 11, 10))
        DrawEntry.objects.create(draw=draw, position=1, player_name="anaq", player=ana, deck=Deck.objects.get(slug="anjos"))
        DrawEntry.objects.create(draw=draw, position=2, player_name="daniq", player=self.dani, deck=Deck.objects.get(slug="dragoes"))

        PlayYear.objects.create(user=ana, year=2026, seconds=7200, games=5)
        PlayYear.objects.create(user=ana, year=2025, seconds=999, games=1)
        numbers = {"commander": 2, "tokens": 4, "rolls": 2, "d20": 2, "nat20": 1, "nat1": 0, "coins": 1, "heads": 1}
        PlayerGameStats.objects.create(user=ana, replay_id=1, finished_at=at(2026, 12, 1), data={
            **numbers, "won": True, "low": 3, "seconds": 3600, "deck": {"kind": "precon", "ref": "elfos"},
            "cards": {"Sol Ring": 3, "Llanowar Elves": 1},
        })
        PlayerGameStats.objects.create(user=ana, replay_id=2, finished_at=at(2026, 11, 5), data={
            **numbers, "won": False, "low": 1, "seconds": 1800, "deck": {"kind": "precon", "ref": "elfos"},
            "cards": {"Sol Ring": 1, "Counterspell": 2},
        })
        PlayerGameStats.objects.create(user=ana, replay_id=3, finished_at=at(2025, 6, 1), data={
            **numbers, "won": True, "low": 1, "cards": {"Black Lotus": 99},
        })
        UserAchievement.objects.create(user=ana, key="mulligan_survivor", progress=1, earned_at=at(2026, 11, 20))
        self.auth = {"HTTP_AUTHORIZATION": f"Token {Token.objects.create(user=ana).key}"}

    def test_personal_recap(self):
        PrivateProfile.objects.filter(user=self.beto).update(social_opt_in=False)  # padrão é ligado; o caio continua
        data = self.client.get("/api/recap/2026/me/", **self.auth).json()
        self.assertEqual((data["games"], data["wins"], data["seconds"], data["days"]), (6, 3, 7200, 6))
        self.assertEqual((data["opponents"], data["streak"], data["first_game"]), (3, 2, "2026-10-20"))
        self.assertEqual(data["busiest_month"], {"month": 11, "games": 4})
        self.assertEqual([(c["name"], c["games"], c["wins"]) for c in data["commanders"]],
                         [("Elf Lord", 4, 3), ("Angel Lady", 2, 0)])
        self.assertEqual((data["colors"], data["identity"]), ({"W": 2, "G": 4}, "G"))
        self.assertEqual((data["partner"]["username"], data["partner"]["games"]), ("betoq", 3))
        self.assertEqual((data["nemesis"]["username"], data["nemesis"]["games"], data["nemesis"]["public"]), ("betoq", 2, False))
        self.assertEqual((data["victim"]["username"], data["victim"]["games"], data["victim"]["public"]), ("caioq", 2, True))
        self.assertEqual((data["fastest_win"]["turns"], data["fastest_win"]["commander"]["name"]), (6, "Elf Lord"))
        self.assertEqual(data["longest_game"], {"turns": 20, "date": "2026-12-01"})
        self.assertEqual(data["longest_minutes"], {"minutes": 60, "date": "2026-12-01"})
        self.assertEqual(data["cards"]["played"], 7)  # sem o Black Lotus de 2025
        self.assertEqual([(c["name"], c["times"]) for c in data["cards"]["top"]][0], ("Sol Ring", 4))
        self.assertEqual(data["cards"]["top"][0]["image"], IMG)
        self.assertEqual((data["commander_casts"], data["tokens"]), (4, 8))
        self.assertEqual(data["dice"], {"rolls": 4, "d20": 4, "nat20": 2, "nat1": 0, "coins": 2, "heads": 2})
        self.assertEqual((data["comeback"]["life"], data["comeback"]["commander"]["name"]), (3, "Elf Lord"))
        self.assertIn("mulligan_survivor", data["achievements"])
        self.assertNotIn("first_game", data["achievements"])  # a primeira partida foi em 2025
        self.assertEqual(data["user"]["username"], "anaq")

    def test_someone_without_games(self):
        auth = {"HTTP_AUTHORIZATION": f"Token {Token.objects.create(user=self.caio).key}"}
        mine = self.client.get("/api/recap/2026/me/", **auth).json()
        self.assertEqual((mine["games"], mine["wins"]), (2, 0))
        self.assertIsNone(mine["nemesis"]["avatar"])
        nobody = User.objects.create_user("ninguem", "", "x")
        auth = {"HTTP_AUTHORIZATION": f"Token {Token.objects.create(user=nobody).key}"}
        empty = self.client.get("/api/recap/2026/me/", **auth).json()
        self.assertEqual((empty["games"], empty["commanders"], empty["partner"], empty["comeback"]), (0, [], None, None))
        self.assertEqual((empty["cards"]["top"], empty["first_game"], empty["busiest_month"]), ([], None, None))

    def test_site_recap_has_no_player_names(self):
        response = self.client.get("/api/recap/2026/")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual((data["games"], data["players"], data["seconds"]), (6, 4, 7200))
        self.assertEqual((data["longest_game"], data["fastest_win"]), (20, 6))
        self.assertEqual({c["name"] for c in data["commanders"]}, {"Elf Lord", "Angel Lady", "Dragon King"})
        self.assertEqual(data["precons"][0]["slug"] in {"elfos", "anjos", "dragoes"}, True)
        self.assertEqual([(c["name"], c["times"]) for c in data["cards"]["top"]][0], ("Sol Ring", 4))
        self.assertNotIn("Black Lotus", json.dumps(data))
        text = json.dumps(data)
        for name in ("anaq", "betoq", "caioq", "daniq"):
            self.assertNotIn(name, text)

    def test_only_from_2026_and_mine_needs_an_account(self):
        self.assertEqual(self.client.get("/api/recap/2025/").status_code, 404)
        self.assertEqual(self.client.get(f"/api/recap/{timezone.localdate().year + 1}/me/", **self.auth).status_code, 404)
        self.assertIn(self.client.get("/api/recap/2026/me/").status_code, (401, 403))
