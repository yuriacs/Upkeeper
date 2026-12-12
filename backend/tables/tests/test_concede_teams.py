"""Desistir (colocação e turnos pulados) e Two-Headed Giant (duplas, vida dividida, turno da dupla)."""

from django.test import TestCase

from tables import state

ROWS = [
    {"name": "Sol Ring", "image": "", "back": None, "quantity": 20, "is_commander": False},
    {"name": "Atraxa", "image": "", "back": None, "quantity": 1, "is_commander": True},
]


def deck(uid):
    return {"kind": "precon", "ref": f"d{uid}", "name": f"Deck {uid}"}


def table(n=4, teams=False):
    t = state.Table(state.new_table("ROOM1", setup=state.table_setup({"players": 4, "teams": teams}, 1)))
    for uid in range(1, n + 1):
        t.join(uid, f"p{uid}")
        t.load_deck(uid, deck(uid), ROWS)
    return t


class ConcedeTests(TestCase):
    def test_needs_a_started_game(self):
        t = table()
        with self.assertRaises(state.ActionError):
            t.concede(2)

    def test_place_and_skipped_turns(self):
        t = table()
        t.pass_turn(1)  # p1 começa
        self.assertIsNone(t.concede(3))
        self.assertEqual(t.seat_of(3)["out"]["place"], 4)
        t.pass_turn(1)
        self.assertEqual(t.data["turn"]["player"], 2)
        t.pass_turn(2)
        self.assertEqual(t.data["turn"]["player"], 4)  # p3 saiu: pulado
        self.assertEqual(t.concede(2), None)
        self.assertEqual(t.seat_of(2)["out"]["place"], 3)
        with self.assertRaises(state.ActionError):
            t.concede(2)  # já saiu

    def test_active_player_conceding_passes_the_turn(self):
        t = table()
        t.pass_turn(1)
        t.concede(1)
        self.assertEqual(t.data["turn"]["player"], 2)

    def test_last_one_standing_wins_with_placings(self):
        t = table(3)
        t.pass_turn(1)
        t.concede(2)
        winner = t.concede(1)
        self.assertEqual(winner, 3)
        t.end_game(1, winner)
        result = t.data["result"]
        self.assertEqual(result["places"], {"2": 3, "1": 2, "3": 1})
        self.assertEqual(result["winners"], [3])
        self.assertEqual(result["summary"]["players"][1]["place"], 3)

    def test_new_game_brings_everyone_back(self):
        t = table(3)
        t.pass_turn(1)
        t.concede(2)
        t.new_game(1)
        self.assertNotIn("out", t.seat_of(2))
        self.assertIsNone(t.view(1)["players"][1]["out"])

    def test_undo_restores_the_player(self):
        t = table(3)
        t.pass_turn(1)
        before, seq = t.snapshot(), t.data["seq"]
        t.concede(2)
        t.record_undo(2, "concede", before, seq)
        t.online.clear()  # ninguém mais conectado: desfaz na hora
        self.assertTrue(t.request_undo(2))
        self.assertNotIn("out", t.seat_of(2))


class TwoHeadedGiantTests(TestCase):
    def test_setup_and_seating(self):
        t = table(teams=True)
        self.assertTrue(t.options()["teams"])
        self.assertEqual(t.max_seats, 4)
        self.assertEqual([t.seat_of(u)["team"] for u in (1, 2, 3, 4)], [1, 2, 1, 2])
        self.assertEqual(t.seat_of(1)["life"], state.TEAM_LIFE)
        with self.assertRaises(state.ActionError):
            t.set_team(1, 2)  # dupla 2 cheia
        practice = state.table_setup({"players": 4, "teams": True, "practice": True}, 1)
        self.assertFalse(practice["teams"])

    def test_switch_team_before_start(self):
        t = state.Table(state.new_table("ROOM1", setup=state.table_setup({"players": 4, "teams": True}, 1)))
        t.join(1, "p1")
        t.join(2, "p2")
        t.set_team(2, 1)
        self.assertEqual(t.seat_of(2)["team"], 1)
        t.pass_turn(1)
        with self.assertRaises(state.ActionError):
            t.set_team(2, 2)

    def test_shared_life_and_poison(self):
        t = table(teams=True)
        before = t.lives()
        t.change_life(1, -7)
        t.sync_teams(before)
        self.assertEqual(t.seat_of(3)["life"], 53)
        self.assertEqual(t.seat_of(1)["life"], 53)
        self.assertEqual(t.seat_of(2)["life"], 60)
        before = t.lives()
        t.poison(4, 2)
        t.sync_teams(before)
        self.assertEqual(t.seat_of(2)["poison"], 2)

    def test_loading_a_deck_mid_game_takes_the_team_life(self):
        t = table(teams=True)
        t.pass_turn(1)
        t.seat_of(1)["life"] = t.seat_of(3)["life"] = 41
        before = t.lives()
        t.load_deck(3, deck(3), ROWS)
        t.sync_teams(before, adopt=3)
        self.assertEqual(t.seat_of(3)["life"], 41)
        self.assertEqual(t.seat_of(1)["life"], 41)

    def test_turns_go_team_by_team(self):
        t = table(teams=True)
        t.pass_turn(1)
        self.assertEqual(t.data["turn"]["team"], 1)
        t.pass_turn(3)  # a dupla de quem está com a vez também passa
        self.assertEqual(t.data["turn"]["team"], 2)
        with self.assertRaises(state.ActionError):
            t.pass_turn(1)  # dupla 1 não está com a vez
        t.pass_turn(4)
        self.assertEqual(t.data["turn"]["team"], 1)

    def test_conceding_takes_out_the_team_and_they_win_together(self):
        t = table(teams=True)
        t.pass_turn(1)
        winner = t.concede(2)
        self.assertIn(winner, (1, 3))
        self.assertEqual(t.seat_of(4)["out"]["place"], 2)
        t.end_game(2, winner)
        result = t.data["result"]
        self.assertEqual(sorted(result["winners"]), [1, 3])
        self.assertEqual(result["winner_name"], "p1 & p3")
        self.assertEqual(result["places"], {"1": 1, "3": 1, "2": 2, "4": 2})

    def test_teammate_cannot_confirm_the_end(self):
        t = table(teams=True)
        t.request_end(1, 1)
        with self.assertRaises(state.ActionError):
            t.vote_end(3, True)
        self.assertIsNotNone(t.vote_end(2, True))
