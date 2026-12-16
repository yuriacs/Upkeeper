"""Montes no campo: abertos ou fechados, só do dono ou de todos (state.py, pile_*)."""

from django.test import SimpleTestCase

from tables import state

IMG = "https://cards.scryfall.io/normal/x.jpg"


def rows(prefix):
    card = {"image": IMG, "back": "", "quantity": 1, "type_line": "Creature — Bear", "power": "2", "toughness": "2",
            "loyalty": "", "oracle_text": "", "mana_cost": "{1}{G}", "cmc": 2}
    return [{**card, "name": f"{prefix} Boss", "is_commander": True}] + [
        {**card, "name": f"{prefix} {i}", "is_commander": False} for i in range(40)]


class FieldPileTests(SimpleTestCase):
    def setUp(self):
        self.t = t = state.Table(state.new_table("PILE01"))
        for uid, name in ((1, "ana"), (2, "beto"), (3, "caio")):
            t.join(uid, name)
            t.load_deck(uid, {"kind": "precon", "ref": "x", "name": name}, rows(name))
        t.settle()

    def seat(self, uid):
        return self.t.seat_of(uid)

    def pile(self, viewer, owner=1, n=0):
        return next(p for p in self.t.view(viewer)["players"] if p["id"] == owner)["piles"][n]

    def zone(self, uid, z):
        return self.seat(uid)["zones"][z]

    def refuses(self, code, fn, *args, **kw):
        with self.assertRaises(state.ActionError) as err:
            fn(*args, **kw)
        self.assertEqual(err.exception.code, code)

    def total(self):
        """Nenhuma carta some nem se repete."""
        ids = [i["id"] if isinstance(i, dict) else i
               for s in self.t.data["seats"].values() for z in s["zones"].values() for i in z]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(set(ids), {c for s in self.t.data["seats"].values() for c in s["cards"]})
        return len(ids)

    def test_closed_pile_hides_the_cards_from_everyone(self):
        self.t.pile_new(1, "Exilio", False, True, 5)
        for viewer in (1, 2):
            p = self.pile(viewer)
            self.assertEqual((p["n"], p["cards"]), (5, None))
        self.assertNotIn("ana", str([e.get("card") for e in self.t.data["log"]]))
        self.assertEqual(len(self.t.pile_look(1, "p1")), 5)
        self.assertEqual(self.t.data["log"][-1]["kind"], "pile_look")
        self.refuses("no_pile", self.t.pile_look, 2, "p1")
        self.assertEqual(self.total(), 123)

    def test_open_pile_shows_the_cards(self):
        self.t.pile_new(1, "", True, False, 3)
        self.assertEqual(len(self.pile(2)["cards"]), 3)

    def test_private_pile_is_only_for_the_owner(self):
        self.t.pile_new(1, "", True, False, 3)
        for fn in (self.t.pile_draw, self.t.pile_shuffle):
            self.refuses("pile_private", fn, 2, 1, "p1")
        self.refuses("pile_private", self.t.pile_put, 2, 1, "p1", [self.zone(2, "library")[0]])
        self.t.pile_draw(1, None, "p1", 2)
        self.assertEqual(len(self.zone(1, "hand")), 2)

    def test_everyone_draws_and_the_card_goes_home_when_it_dies(self):
        self.t.pile_new(1, "Todos", False, True, 5)
        top = self.zone(1, "pile:p1")[0]
        self.t.pile_draw(2, 1, "p1")
        self.t.settle()
        self.assertEqual(self.zone(2, "hand"), [top])
        self.assertIsNone(self.t.data["log"][-1]["card"])
        self.t.move(2, top, "battlefield", 0.5, 0.5)
        self.t.settle()
        field = next(p for p in self.t.view(3)["players"] if p["id"] == 2)["battlefield"]
        self.assertIn(top, [c["id"] for c in field])
        self.t.move(2, top, "graveyard")
        self.t.settle()
        self.assertEqual((self.zone(2, "graveyard"), self.zone(1, "graveyard")), ([], [top]))
        self.assertNotIn("home", self.seat(1)["cards"][top])
        self.assertEqual(self.total(), 123)

    def test_bounced_card_returns_to_its_owners_hand(self):
        self.t.pile_new(1, "", False, True, 1)
        self.t.pile_draw(2, 1, "p1")
        cid = self.zone(2, "hand")[0]
        self.t.settle()
        self.t.move(2, cid, "battlefield", 0.5, 0.5)
        self.t.settle()
        self.t.move(3, cid, "hand")
        self.t.settle()
        self.assertEqual((self.zone(1, "hand"), self.zone(2, "hand")), ([cid], []))

    def test_card_on_top_of_the_library_goes_to_the_owners_top(self):
        self.t.pile_new(1, "", False, True, 1)
        self.t.pile_draw(2, 1, "p1")
        cid = self.zone(2, "hand")[0]
        self.t.move(2, cid, "library")
        self.t.settle()
        self.assertEqual(self.zone(1, "library")[0], cid)

    def test_others_put_cards_and_remain_the_owners(self):
        self.t.pile_new(1, "", True, True)
        cid = self.zone(2, "library")[0]
        self.t.pile_put(2, 1, "p1", [cid])
        self.assertEqual(self.seat(1)["cards"][cid]["home"], 2)
        self.t.pile_remove(1, "p1", "graveyard")
        self.t.settle()
        self.assertEqual(self.zone(2, "graveyard"), [cid])
        self.assertEqual(self.total(), 123)

    def test_pick_a_card_only_from_open_piles(self):
        self.t.pile_new(1, "", False, True, 3)
        cid = self.zone(1, "pile:p1")[2]
        self.refuses("card_missing", self.t.pile_draw, 2, 1, "p1", 1, cid)
        self.t.pile_set(1, "p1", open_=True)
        self.t.pile_draw(2, 1, "p1", 1, cid)
        self.assertEqual(self.zone(2, "hand"), [cid])

    def test_bad_card_creates_no_pile(self):
        boss = self.zone(1, "battlefield")[0]["id"]
        self.refuses("bad_pile_card", self.t.pile_new, 1, "", True, True, 0, [boss])
        self.refuses("not_your_card", self.t.pile_new, 1, "", True, True, 0, [self.zone(2, "library")[0]])
        self.assertFalse(self.seat(1).get("piles"))
        for _ in range(state.MAX_PILES):
            self.t.pile_new(1, "", True, True)
        self.refuses("too_many_piles", self.t.pile_new, 1, "", True, True)

    def test_restart_new_game_and_leaving_give_the_cards_back(self):
        def setup():
            self.setUp()
            self.t.pile_new(1, "", False, True, 4)
            self.t.pile_draw(2, 1, "p1", 2)
            self.t.pile_put(3, 1, "p1", [self.zone(3, "library")[0]])
            self.t.cast(2, self.zone(2, "hand")[0])
            self.t.settle()

        setup()
        self.t.restart(1)
        self.t.settle()
        self.assertEqual(len(self.zone(1, "library")), 40)
        self.assertEqual(len(self.zone(3, "exile")), 1)
        self.assertFalse(self.seat(1).get("piles"))
        self.assertEqual(self.total(), 123)
        setup()
        self.t.new_game(1)
        self.t.settle()
        self.assertEqual([len(self.zone(u, "library")) for u in (1, 2, 3)], [40, 40, 40])
        setup()
        self.t.scoop(2)
        self.t.settle()
        self.assertEqual(len(self.zone(1, "exile")), 2)
        setup()
        self.t.abandon(1)
        self.t.settle()
        self.assertEqual(self.total(), 82)
        self.assertFalse([c for s in self.t.data["seats"].values() for c in s["cards"].values() if "home" in c])

    def test_saved_table_comes_back(self):
        import json

        self.t.pile_new(1, "X", True, True, 2)
        again = state.Table(json.loads(json.dumps(self.t.data)))
        self.assertEqual(len(next(p for p in again.view(1)["players"] if p["id"] == 1)["piles"][0]["cards"]), 2)

    def test_replay_hides_closed_piles(self):
        self.t.pass_turn(1)
        self.t.pile_new(1, "Fechado", False, False, 2)
        self.t.pile_new(1, "Aberto", True, False, 2)
        self.t.replay_frame()
        self.t.pass_turn(1)
        self.t.pass_turn(2)
        board = next(b for b in self.t.take_replay()["turns"][-1]["boards"] if b["seat"] == 1)
        self.assertEqual([(p["n"], len(p["cards"])) for p in board["pl"]], [(2, 0), (2, 2)])
