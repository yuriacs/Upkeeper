from django.test import TestCase

from tables import state

ART = "https://cards.scryfall.io/normal/front/a/b/attraction.jpg"


def attraction(name, lights):
    return {"name": name, "image": ART, "lights": lights}


class PileMarkTests(TestCase):
    """Marcadores e notas nas cartas do cemitério e do exílio."""

    def setUp(self):
        self.t = state.Table(state.new_table("PILE1"))
        self.t.join(1, "ana")
        self.t.join(2, "beto")
        rows = [{"name": "Card", "image": "", "quantity": 20, "is_commander": False}]
        self.t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.t.draw_to(1, 2, "exile")
        self.card = self.t.seat_of(1)["zones"]["exile"][0]

    def exile(self, viewer=2):
        return self.t.view(viewer)["players"][0]["exile"]

    def test_counters_and_note_show_to_everyone(self):
        t = self.t
        t.zone_counter(1, self.card, "Time", 4)
        t.zone_counter(1, self.card, "Time", -1)
        t.zone_note(1, self.card, "  exiled by   Myra ")
        first = self.exile()[0]
        self.assertEqual(first["counters"], {"Time": 3})
        self.assertEqual(first["note"], "exiled by Myra")
        self.assertNotIn("counters", self.exile()[1])
        self.assertEqual(t.data["log"][-1]["kind"], "zone_note")

    def test_only_owner_and_only_piles(self):
        t = self.t
        with self.assertRaises(state.ActionError):
            t.zone_counter(2, self.card, "Time", 1)
        hand_card = t.seat_of(1)["zones"]["library"][0]
        with self.assertRaises(state.ActionError) as err:
            t.zone_note(1, hand_card, "x")
        self.assertEqual(err.exception.code, "not_in_pile")
        with self.assertRaises(state.ActionError):
            t.zone_counter(1, self.card, "Time", True)

    def test_marks_clear_when_card_leaves_the_pile(self):
        t = self.t
        t.zone_counter(1, self.card, "Silver", 1)
        t.move(1, self.card, "graveyard")
        t.prune_marks()
        self.assertNotIn("marks", t.seat_of(1))
        t.move(1, self.card, "exile")
        self.assertNotIn("counters", self.exile()[-1])

    def test_move_many_from_graveyard_to_exile(self):
        t = self.t
        t.draw_to(1, 5, "graveyard")
        gy = list(t.seat_of(1)["zones"]["graveyard"])
        t.move_many(1, gy[:3], "exile")
        zones = t.seat_of(1)["zones"]
        self.assertEqual((len(zones["graveyard"]), len(zones["exile"])), (2, 5))
        self.assertEqual(t.data["log"][-1]["kind"], "move_many")
        with self.assertRaises(state.ActionError):
            t.move_many(2, zones["graveyard"], "exile")  # cemitério dos outros não

    def test_removing_last_counter_cleans_up(self):
        t = self.t
        t.zone_counter(1, self.card, "Time", 1)
        t.zone_counter(1, self.card, "Time", -1)
        self.assertNotIn("marks", t.seat_of(1))


class RandomHandTests(TestCase):
    def setUp(self):
        self.t = state.Table(state.new_table("RAND1"))
        self.t.join(1, "ana")
        rows = [{"name": f"C{i}", "image": f"img{i}", "quantity": 1, "is_commander": False} for i in range(10)]
        self.t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.t.draw(1, 5)

    def test_reveal_keeps_card_in_hand(self):
        self.t.random_hand(1, "reveal")
        entry = self.t.data["log"][-1]
        self.assertEqual((entry["kind"], entry["n"], entry["to"]), ("random_hand", 5, "reveal"))
        self.assertIn(entry["ref"], self.t.seat_of(1)["zones"]["hand"])

    def test_discard_and_exile(self):
        zones = self.t.seat_of(1)["zones"]
        self.t.random_hand(1, "graveyard")
        self.assertEqual((len(zones["hand"]), len(zones["graveyard"])), (4, 1))
        self.assertEqual(self.t.data["log"][-1]["ref"], zones["graveyard"][0])
        self.t.random_hand(1, "exile")
        self.assertEqual((len(zones["hand"]), len(zones["exile"])), (3, 1))

    def test_empty_hand_and_bad_target(self):
        with self.assertRaises(state.ActionError):
            self.t.random_hand(1, "library")
        self.t.seat_of(1)["zones"]["hand"].clear()
        with self.assertRaises(state.ActionError) as err:
            self.t.random_hand(1, "reveal")
        self.assertEqual(err.exception.code, "hand_empty")


class AttractionTests(TestCase):
    def setUp(self):
        self.t = state.Table(state.new_table("ATTR1"))
        self.t.join(1, "ana")
        self.t.join(2, "beto")
        rows = [
            {"name": "Myra the Magnificent", "image": "", "quantity": 1, "is_commander": True},
            {"name": "Card", "image": "", "quantity": 30, "is_commander": False},
        ]
        self.t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.seat = self.t.seat_of(1)
        self.t.set_attractions(1, [attraction(f"Ride {i}", [i % 6 + 1, 6]) for i in range(10)])

    def me(self, viewer=1):
        return self.t.view(viewer)["players"][0]

    def test_load_open_and_lights(self):
        self.assertEqual((self.me()["attractions"], self.me()["attraction_total"]), (10, 10))
        self.t.open_attraction(1)
        field = [c for c in self.me(2)["battlefield"] if c.get("lights")]
        self.assertEqual(len(field), 1)
        self.assertIn(6, field[0]["lights"])
        self.assertEqual(self.me()["attractions"], 9)
        self.assertEqual(len(self.seat["zones"]["library"]), 30)  # o grimório não mudou

    def test_visit_rolls_d6_and_lists_lit_attractions(self):
        t = self.t
        t.open_attraction(1)
        cid = self.seat["zones"]["battlefield"][-1]["id"]
        t.counter(1, cid, "Midway", 1)
        for _ in range(30):
            t.visit_attractions(1)
            e = t.data["log"][-1]
            self.assertEqual(e["kind"], "visit")
            lit = e["n"] in self.seat["cards"][cid]["lights"]
            self.assertEqual(len(e["cards"]), 1 if lit else 0)
            if lit:
                self.assertTrue(e["cards"][0]["midway"])

    def test_attraction_to_library_goes_back_to_attraction_deck(self):
        t = self.t
        t.open_attraction(1)
        cid = self.seat["zones"]["battlefield"][-1]["id"]
        t.move(1, cid, "library")
        self.assertEqual(self.seat["attractions"][0], cid)
        self.assertNotIn(cid, self.seat["zones"]["library"])

    def test_restart_and_scoop_keep_attractions_apart(self):
        t = self.t
        t.open_attraction(1)
        t.open_attraction(1)
        t.restart(1)
        self.assertEqual(len(self.seat["attractions"]), 10)
        self.assertEqual(len(self.seat["zones"]["library"]), 30)
        t.open_attraction(1)
        t.scoop(1)
        self.assertEqual(len(self.seat["attractions"]), 10)
        self.assertEqual(len(self.seat["zones"]["library"]), 31)  # o comandante vai junto ao recolher

    def test_replace_clear_and_validation(self):
        t = self.t
        t.open_attraction(1)
        t.set_attractions(1, [attraction("Solo", [1])])
        self.assertEqual(self.me()["attraction_total"], 1)
        self.assertFalse(any(c.get("lights") for c in self.me()["battlefield"]))
        t.set_attractions(1, [])
        self.assertEqual((self.me()["attractions"], self.me()["attraction_total"]), (0, 0))
        with self.assertRaises(state.ActionError):
            t.open_attraction(1)
        for bad in ([attraction("X", [7])], [{"name": "X", "image": "http://evil/x.jpg", "lights": [1]}], "x"):
            with self.assertRaises(state.ActionError):
                t.set_attractions(1, bad)

    def test_new_deck_drops_attractions(self):
        rows = [{"name": "Other", "image": "", "quantity": 5, "is_commander": False}]
        self.t.load_deck(1, {"kind": "precon", "ref": "y", "name": "Y"}, rows)
        self.assertEqual((self.me()["attractions"], self.me()["attraction_total"]), (0, 0))
