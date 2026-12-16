"""
Cada ação desfazível, no meio de uma partida, pelo mesmo caminho da mesa (TableConsumer.receive_json):
desfazer volta a mesa exatamente para antes dela. Pega o que mexe na mesa depois da foto do
desfazer (como as conquistas mexiam no lugar do jogador), que fazia o desfazer dar "undo_conflict".
"""

from unittest import mock

from asgiref.sync import async_to_sync
from django.contrib.auth import get_user_model
from django.test import TestCase

from tables import consumers, state, store
from tables.tests.test_tables import make_deck

User = get_user_model()
IMG = "https://cards.scryfall.io/normal/x.jpg"
BACK = "https://cards.scryfall.io/normal/back/x.jpg"


def deck_rows():
    def row(name, type_line, qty=1, commander=False, text="", back="", cost=""):
        return {"name": name, "image": IMG, "back": back, "quantity": qty, "type_line": type_line,
                "is_commander": commander, "power": "2", "toughness": "2", "loyalty": "", "oracle_text": text,
                "mana_cost": cost, "cmc": 2}

    return [
        row("Boss", "Legendary Creature — Bear", commander=True),
        row("Divination", "Sorcery", text="Draw two cards."),
        row("Werebear", "Creature — Bear", back=BACK),
        row("Bear", "Creature — Bear", qty=40, cost="{1}{G}"),
        row("Forest", "Basic Land — Forest", qty=57),
    ]


class UndoEveryActionTests(TestCase):
    def setUp(self):
        state.TABLES.clear()
        self.ana = User.objects.create_user("ana", "", "x")
        self.beto = User.objects.create_user("beto", "", "x")
        self.slug = make_deck()
        patcher = mock.patch.object(store, "schedule_save")
        patcher.start()
        self.addCleanup(patcher.stop)

    def mid_game(self):
        """Mesa no turno 2, com cartas na mão, no campo (uma virada) e no cemitério."""
        t = state.TABLES["UNDO1"] = state.Table(state.new_table("UNDO1"))
        for user in (self.ana, self.beto):
            t.join(user.id, user.username)
            t.load_deck(user.id, {"kind": "precon", "ref": "x", "name": "X"}, deck_rows())
        a = self.ana.id
        t.pass_turn(a)
        t.draw(a, 7)
        seat = t.seat_of(a)
        named = {c["name"]: cid for cid, c in seat["cards"].items()}
        t.move(a, named["Divination"], "hand")
        t.move(a, named["Werebear"], "battlefield", 0.3, 0.5)
        t.draw_to(a, 3, "battlefield")
        t.draw_to(a, 2, "graveyard")
        t.tap(a, self.field(t)[1])
        t.change_life(a, -5)
        t.set_attractions(a, [{"name": f"Ride {i}", "image": IMG, "lights": [i + 1, 6]} for i in range(3)])
        t.open_attraction(a)
        t.set_planes(a, [{"name": f"Plane {i}", "image": IMG} for i in range(4)])
        t.set_schemes(a, [{"name": f"Plan {i}", "image": IMG, "ongoing": True} for i in range(3)])
        t.scheme(a)
        t.cast(a, seat["zones"]["hand"][0])
        t.ability(self.beto.id, None, "Trigger")
        t.zone_counter(a, seat["zones"]["graveyard"][0], "Time", 2)
        t.pass_turn(a)
        t.pass_turn(self.beto.id)  # turno 3: ana de novo
        # Dois terrenos desvirados no campo, a mão com um terreno no meio e um Bear (que dá para
        # pagar) no fim, uma carta revelada do topo, uma caixa no campo e o pedido do grimório do Beto
        lib = seat["zones"]["library"]
        forests = [c for c in lib if seat["cards"][c]["name"] == "Forest"][:3]
        bear = next(c for c in lib if seat["cards"][c]["name"] == "Bear")
        for cid in forests[:2]:
            t.move(a, cid, "battlefield", 0.9, 0.9)
        lib.remove(forests[2])
        lib.remove(bear)
        seat["zones"]["hand"].insert(1, forests[2])
        seat["zones"]["hand"].append(bear)
        t.reveal_next(a)
        t.box_add(a, 0.5, 0.0, 0.3, 0.4, "Combat")
        t.pile_new(a, "Meu", False, False, 12)  # grande o bastante para o embaralhar sempre mudar a ordem
        t.pile_new(self.beto.id, "De todos", False, True, 4)
        t.pile_draw(a, self.beto.id, "p1", 1)  # uma carta do Beto na mão da Ana
        mine = t.seat_of(a)["zones"]["hand"]
        mine.insert(2, mine.pop())
        t.request_library(a, self.beto.id, "battlefield", None)
        t.answer_library(self.beto.id, a, True)
        t.request_library(self.beto.id, a, "play_up")
        t.settle()  # como o consumer faz depois de cada ação
        t.track_achievements()  # como o consumer faz depois de cada ação
        t.online = {self.ana.id: 1}  # Beto desconectado: o desfazer vale na hora, sem esperar o "ok" dele
        return t

    def field(self, t) -> list[str]:
        seat = t.seat_of(self.ana.id)
        return [i["id"] for i in seat["zones"]["battlefield"] if not seat["cards"][i["id"]].get("commander")]

    def messages(self, t) -> dict[str, dict]:
        seat = t.seat_of(self.ana.id)
        named = {c["name"]: cid for cid, c in seat["cards"].items()}
        bf, hand, lib = self.field(t), seat["zones"]["hand"], seat["zones"]["library"]
        gy = seat["zones"]["graveyard"]
        boss = next(cid for cid, c in seat["cards"].items() if c.get("commander"))
        return {
            "load_deck": {"kind": "precon", "ref": self.slug},
            "draw": {"n": 1},
            "answer_library": {"from": self.beto.id, "accept": True},
            "move": {"card": hand[0], "to": "battlefield", "x": 0.5, "y": 0.5},
            "tap": {"card": bf[0]},
            "untap_all": {},
            "shuffle": {},
            "mulligan": {},
            "restart": {},
            "life": {"delta": -2},
            "counter": {"card": bf[0], "kind": "+1/+1", "delta": 1},
            "stat": {"card": bf[0], "which": "p", "delta": 1},
            "toggle_stats": {"card": bf[0]},
            "tax": {"card": boss, "delta": 1},
            "cmd_damage": {"from": self.beto.id, "delta": 3},
            "poison": {"delta": 1},
            "token": {"name": "Soldier", "image": IMG, "x": 0.5, "y": 0.5},
            "clone": {"card": bf[0]},
            "pass_turn": {},
            "invert": {"card": bf[0]},
            "highlight": {"card": bf[0]},
            "lock": {"card": bf[0]},
            "note": {"card": bf[0], "text": "alvo"},
            "symbol": {"card": bf[0], "symbol": "attack"},
            "face_down": {"card": bf[0]},
            "flip": {"card": named["Werebear"]},
            "control": {"card": bf[0], "to": self.beto.id},
            "attach": {"card": bf[1], "to": bf[0]},
            "draw_to": {"n": 1, "to": "exile"},
            "top_revealed": {},
            "scoop": {},
            "reorder_top": {"order": [lib[1], lib[0]]},
            "tap_many": {"cards": bf[:2], "tapped": True},
            "move_many": {"cards": hand[:2], "to": "graveyard"},
            "place_many": {"places": [{"card": bf[0], "x": 0.8, "y": 0.2}]},
            "arrange": {},
            "card_action": {"card": named["Divination"], "index": 0},
            "each": {"cards": bf[:2], "action": {"type": "counter", "kind": "+1/+1", "delta": 1}},
            "zone_counter": {"card": gy[0], "kind": "Time", "delta": -1},
            "zone_note": {"card": gy[1], "text": "Myra"},
            "random_hand": {"to": "graveyard"},
            "attractions": {"cards": [{"name": "Solo", "image": IMG, "lights": [3]}]},
            "open_attraction": {},
            "planes": {"cards": [{"name": "Naya", "image": IMG}]},
            "planeswalk": {},
            "planar_roll": {},
            "schemes": {"cards": [{"name": "Plan X", "image": IMG}]},
            "scheme": {},
            "abandon_scheme": {"index": 0},
            "cast": {"card": hand[0]},
            "ability": {"card": bf[0], "text": "Draw a card"},
            "resolve": {},
            "unstack": {"sid": t.data["stack"][0]["sid"], "to": "graveyard"},
            "sort_hand": {"by": "type"},
            "pay": {"card": hand[-1]},
            "reveal_next": {},
            "reveal_bottom": {},
            "reveal_back": {},
            "take_library": {"card": t.seat_of(self.beto.id)["zones"]["library"][0]},
            "box_add": {"x": 0.1, "y": 0.1, "w": 0.3, "h": 0.3, "label": "Mana"},
            "box_set": {"box": "b1", "n": 3},
            "box_remove": {"box": "b1"},
            "pile_new": {"label": "Novo", "top": 2, "open": True},
            "pile_set": {"pile": "p1", "open": True, "shared": True, "label": "Outro", "x": 0.1},
            "pile_put": {"owner": self.beto.id, "pile": "p1", "cards": [hand[0], bf[0]]},
            "pile_draw": {"owner": self.beto.id, "pile": "p1", "n": 2},
            "pile_shuffle": {"pile": "p1"},
            "pile_remove": {"pile": "p1", "to": "hand"},
        }

    def connection(self, t):
        """O consumer da Ana, sem o WebSocket: o que ele mandaria fica em `sent`."""
        c = consumers.TableConsumer()
        c.user, c.joined, c.code, c.table = self.ana, True, "UNDO1", t
        c.sent_messages = []

        async def send_json(content, close=False):
            c.sent_messages.append(content)

        c.send_json = send_json
        c.broadcast = mock.AsyncMock()
        return c

    def test_every_undoable_action_comes_back_exactly(self):
        kinds = self.messages(self.mid_game())
        # ação desfazível nova: entra aqui também. Desistir numa mesa de 2 encerra a partida: o
        # desfazer dela (com 3 ou mais) fica em test_concede_teams
        self.assertEqual(set(kinds) | {"concede"}, state.UNDOABLE)
        for kind in sorted(kinds):
            with self.subTest(kind=kind):
                t = self.mid_game()
                c = self.connection(t)
                before = t.snapshot()
                async_to_sync(c.receive_json)({"type": kind, **self.messages(t)[kind]})
                errors = [m for m in c.sent_messages if m.get("type") == "error"]
                self.assertEqual(errors, [], "a ação não valeu")
                self.assertTrue(t._undo.get(self.ana.id), "a ação não mudou nada")
                async_to_sync(c.receive_json)({"type": "undo"})
                errors = [m for m in c.sent_messages if m.get("type") == "error"]
                self.assertEqual(errors, [], "o desfazer falhou")
                self.assertEqual(t.snapshot(), before)
