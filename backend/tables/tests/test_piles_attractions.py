from unittest import mock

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


PLANE = "https://cards.scryfall.io/normal/front/a/b/plane.jpg"


def plane(name, phenomenon=False):
    return {"name": name, "image": PLANE, "phenomenon": phenomenon}


def scheme(name, ongoing=False):
    return {"name": name, "image": PLANE, "ongoing": ongoing}


class PlanechaseTests(TestCase):
    def setUp(self):
        self.t = state.Table(state.new_table("PLAN1"))
        self.t.join(1, "ana")
        self.t.join(2, "beto")

    def test_first_plane_is_never_a_phenomenon(self):
        for _ in range(20):
            self.t.set_planes(1, [plane("Chaotic Aether", True), plane("Interplanar Tunnel", True), plane("Naya")])
            view = self.t.view(2)["planechase"]
            self.assertEqual((view["current"]["name"], view["left"]), ("Naya", 2))

    def test_planeswalk_sends_current_to_bottom(self):
        t = self.t
        t.set_planes(1, [plane(f"Plane {i}") for i in range(5)])
        first = t.data["planechase"]["current"]
        t.planeswalk(2)
        self.assertEqual(t.data["planechase"]["deck"][-1], first)
        self.assertNotEqual(t.data["planechase"]["current"], first)
        self.assertEqual(t.data["log"][-1]["kind"], "planeswalk")

    def test_planar_roll_counts_cost_per_turn(self):
        t = self.t
        t.set_planes(1, [plane(f"Plane {i}") for i in range(5)])
        t.pass_turn(1)
        with mock.patch.object(state._random, "choice", return_value="blank"):
            t.planar_roll(1)
            t.planar_roll(1)
            t.planar_roll(2)
        self.assertEqual([e["n"] for e in t.data["log"][-3:]], [0, 1, 0])
        self.assertEqual(t.view(1)["planechase"]["rolls"], {1: 2, 2: 1})
        t.pass_turn(1)
        self.assertEqual(t.view(1)["planechase"]["rolls"], {})
        with mock.patch.object(state._random, "choice", return_value="walk"):
            before = t.data["planechase"]["current"]
            t.planar_roll(1)
        self.assertEqual(t.data["log"][-1]["n"], 0)
        self.assertNotEqual(t.data["planechase"]["current"], before)

    def test_remove_and_errors(self):
        t = self.t
        with self.assertRaises(state.ActionError) as err:
            t.planeswalk(1)
        self.assertEqual(err.exception.code, "no_planes")
        with self.assertRaises(state.ActionError):
            t.set_planes(1, [{"name": "X", "image": "https://evil.example/x.jpg"}])
        t.set_planes(1, [plane("Naya")])
        t.set_planes(1, [])
        self.assertIsNone(t.view(1)["planechase"])

    def test_undo_restores_the_plane(self):
        t = self.t
        t.set_planes(1, [plane(f"Plane {i}") for i in range(5)])
        before, seq = t.snapshot(), t.data["seq"]
        first = t.data["planechase"]["current"]
        t.planeswalk(1)
        t.record_undo(1, "planeswalk", before, seq)
        t._apply_undo(1)
        self.assertEqual(t.data["planechase"]["current"], first)

    def test_new_game_reshuffles_planes(self):
        t = self.t
        t.set_planes(1, [plane(f"Plane {i}") for i in range(5)])
        t.planeswalk(1)
        t.new_game(1)
        pc = t.data["planechase"]
        self.assertEqual(len(pc["deck"]) + 1, 5)
        self.assertEqual(pc["rolls"], {})


class ArchenemyTests(TestCase):
    def setUp(self):
        self.t = state.Table(state.new_table("ARCH1"))
        self.t.join(1, "ana")
        self.t.join(2, "beto")
        self.seat = self.t.seat_of(1)

    def me(self, viewer=2):
        return self.t.view(viewer)["players"][0]

    def test_scheme_in_motion_and_ongoing(self):
        t = self.t
        t.set_schemes(1, [scheme("Plan A"), scheme("Plan B", ongoing=True)])
        self.assertEqual((self.me()["schemes"], self.me()["ongoing"]), (2, []))
        self.seat["schemes"]["deck"].sort(key=lambda c: c["name"], reverse=True)  # Plan B no topo
        t.scheme(1)
        self.assertEqual([c["name"] for c in self.me()["ongoing"]], ["Plan B"])
        self.assertEqual(self.me()["schemes"], 1)
        t.scheme(1)  # não contínuo: vai para o fundo
        self.assertEqual(self.me()["schemes"], 1)
        self.assertEqual(t.data["log"][-1]["card"], "Plan A")
        t.abandon_scheme(1, 0)
        self.assertEqual((self.me()["schemes"], self.me()["ongoing"]), (2, []))
        with self.assertRaises(state.ActionError):
            t.abandon_scheme(1, 0)

    def test_new_game_returns_ongoing_and_empty_list_removes(self):
        t = self.t
        t.set_schemes(1, [scheme("Plan B", ongoing=True)])
        t.scheme(1)
        rows = [{"name": "Card", "image": "", "quantity": 20, "is_commander": False}]
        t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        t.new_game(1)
        self.assertEqual((self.me()["schemes"], self.me()["ongoing"]), (1, []))
        t.set_schemes(1, [])
        self.assertEqual(self.me()["schemes"], 0)
        with self.assertRaises(state.ActionError) as err:
            t.scheme(1)
        self.assertEqual(err.exception.code, "no_schemes")


class StackTests(TestCase):
    def setUp(self):
        self.t = state.Table(state.new_table("STACK1"))
        self.t.join(1, "ana")
        self.t.join(2, "beto")

        def row(name, type_line, qty=1, commander=False):
            return {"name": name, "image": PLANE, "quantity": qty, "is_commander": commander, "type_line": type_line}

        rows = [
            row("Boss", "Legendary Creature — Bear", commander=True),
            row("Divination", "Sorcery"),
            row("Bear", "Creature — Bear", qty=20),
        ]
        self.t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.seat = self.t.seat_of(1)
        self.named = {c["name"]: cid for cid, c in self.seat["cards"].items()}
        self.t.move(1, self.named["Divination"], "hand")
        self.t.draw(1, 1)

    def stack(self, viewer=2):
        return self.t.view(viewer)["stack"]

    def test_cast_and_resolve_in_order(self):
        t, z = self.t, self.seat["zones"]
        bear = next(c for c in z["hand"] if c != self.named["Divination"])
        t.cast(1, self.named["Divination"])
        t.cast(1, bear)
        t.ability(2, None, "Counter target spell unless its controller pays 2")
        self.assertEqual([e["name"] for e in self.stack()], ["Divination", "Bear", ""])
        self.assertEqual(z["hand"], [])
        t.resolve(2)  # habilidade: só sai
        t.resolve(1)  # Bear: permanente → campo
        self.assertIn(bear, [i["id"] for i in z["battlefield"]])
        t.resolve(1)  # feitiço → cemitério
        self.assertEqual(z["graveyard"], [self.named["Divination"]])
        self.assertEqual(self.stack(), [])
        with self.assertRaises(state.ActionError) as err:
            t.resolve(1)
        self.assertEqual(err.exception.code, "not_on_stack")

    def test_counter_and_commander_from_command_zone(self):
        t, z = self.t, self.seat["zones"]
        t.cast(1, self.named["Boss"])
        self.assertEqual(self.stack()[0]["name"], "Boss")
        self.assertNotIn(self.named["Boss"], [i["id"] for i in z["battlefield"]])
        sid = self.stack()[0]["sid"]
        t.unstack(2, sid, "graveyard")  # anulada pelo oponente: cemitério do dono
        self.assertEqual(z["graveyard"], [self.named["Boss"]])
        self.assertEqual(t.data["log"][-1]["kind"], "unstack")

    def test_only_owner_casts_and_ability_from_field(self):
        t = self.t
        with self.assertRaises(state.ActionError):
            t.cast(2, self.named["Divination"])
        t.ability(2, self.named["Boss"], "")
        self.assertEqual((self.stack()[0]["name"], self.stack()[0]["ability"]), ("Boss", True))
        with self.assertRaises(state.ActionError):
            t.ability(2, None, "  ")

    def test_restart_and_new_deck_clear_the_stack(self):
        t = self.t
        t.cast(1, self.named["Divination"])
        t.restart(1)
        self.assertEqual(self.stack(), [])
        self.assertEqual(len(self.seat["zones"]["library"]) + len(self.seat["zones"]["battlefield"]), 22)
        t.draw(1, 1)
        t.cast(1, self.seat["zones"]["hand"][0])
        t.load_deck(1, {"kind": "precon", "ref": "x", "name": "X"}, [{"name": "A", "image": "", "quantity": 5, "is_commander": False}])
        self.assertEqual(self.stack(), [])
