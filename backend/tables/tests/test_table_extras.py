"""
Ações da mesa vindas da comparação com outras mesas virtuais: clonar várias, ordenar a mão, revelar
do topo até achar, pedir uma carta do grimório de outro jogador, caixas no campo, pagar o custo e o
turno em que cada carta chegou onde está.
"""

from django.test import SimpleTestCase

from tables import state

IMG = "https://cards.scryfall.io/normal/x.jpg"


def row(name, type_line, qty=1, cost="", text="", commander=False):
    return {"name": name, "image": IMG, "back": "", "quantity": qty, "type_line": type_line,
            "is_commander": commander, "power": "2", "toughness": "2", "loyalty": "", "oracle_text": text,
            "mana_cost": cost}


ROWS = [
    row("Boss", "Legendary Creature — Bear", cost="{2}{G}{G}", commander=True),
    row("Bear", "Creature — Bear", qty=20, cost="{1}{G}"),
    row("Divination", "Sorcery", qty=10, cost="{2}{U}", text="Draw two cards."),
    row("Sol Ring", "Artifact", qty=1, cost="{1}", text="{T}: Add {C}{C}."),
    row("Charm", "Instant", qty=5, cost="{G/U}"),
    row("Forest", "Basic Land — Forest", qty=30),
    row("Island", "Basic Land — Island", qty=33),
]


class ExtrasTests(SimpleTestCase):
    def setUp(self):
        state.TABLES.clear()
        self.t = state.Table(state.new_table("XTRA1"))
        for uid, name in ((1, "ana"), (2, "beto")):
            self.t.join(uid, name)
            self.t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, ROWS)
        self.ana = self.t.seat_of(1)

    def named(self, name, seat=None, zone="library"):
        seat = seat or self.ana
        return [c for c in seat["zones"][zone] if seat["cards"][c]["name"] == name]

    def to_field(self, name, n=1):
        ids = self.named(name)[:n]
        for cid in ids:
            self.t.move(1, cid, "battlefield", 0.5, 0.9)
        return ids

    def to_hand(self, name):
        cid = self.named(name)[0]
        self.ana["zones"]["library"].remove(cid)
        self.ana["zones"]["hand"].append(cid)
        return cid

    # ---- clonar ----

    def test_clone_many_at_once(self):
        bear = self.to_field("Bear")[0]
        self.t.clone(1, bear, n=4)
        tokens = [i for i in self.ana["zones"]["battlefield"] if self.ana["cards"][i["id"]].get("token")]
        self.assertEqual(len(tokens), 4)
        self.assertEqual(len({(i["x"], i["y"]) for i in tokens}), 4)  # em escadinha, não empilhadas
        self.assertEqual(self.t.data["log"][-1]["n"], 4)
        with self.assertRaises(state.ActionError):
            self.t.clone(1, bear, n=11)

    # ---- ordenar a mão ----

    def test_sort_hand(self):
        hand = self.ana["zones"]["hand"]
        for name in ("Forest", "Divination", "Charm", "Bear", "Sol Ring"):
            self.to_hand(name)
        names = lambda: [self.ana["cards"][c]["name"] for c in hand]  # noqa: E731
        self.t.sort_hand(1, "cost")
        self.assertEqual(names(), ["Charm", "Sol Ring", "Bear", "Divination", "Forest"])
        self.t.sort_hand(1, "type")
        self.assertEqual(names(), ["Bear", "Sol Ring", "Charm", "Divination", "Forest"])
        self.t.sort_hand(1, "color")
        self.assertEqual(names(), ["Divination", "Bear", "Charm", "Sol Ring", "Forest"])
        with self.assertRaises(state.ActionError):
            self.t.sort_hand(1, "name")

    # ---- revelar do topo ----

    def test_reveal_until_found(self):
        lib = self.ana["zones"]["library"]
        top = lib[:3]
        for _ in range(3):
            self.t.reveal_next(1)
        self.assertEqual(self.ana["zones"]["revealed"], top)
        view = self.t.view(2)
        mine = next(p for p in view["players"] if p["id"] == 1)
        self.assertEqual([c["id"] for c in mine["revealed"]], top)  # todos veem
        self.t.move(1, top[1], "hand")  # achou: vai para a mão
        self.t.reveal_bottom(1)  # o resto, no fundo em ordem aleatória
        self.assertEqual(self.ana["zones"]["revealed"], [])
        self.assertEqual(sorted(lib[-2:]), sorted([top[0], top[2]]))
        with self.assertRaises(state.ActionError):
            self.t.reveal_bottom(1)

    def test_stop_revealing(self):
        lib = self.ana["zones"]["library"]
        before = list(lib)
        for _ in range(4):
            self.t.reveal_next(1)
        self.t.move(1, before[1], "hand")
        self.t.reveal_back(1)  # o resto volta ao topo, na ordem em que estava
        self.assertEqual(self.ana["zones"]["revealed"], [])
        self.assertEqual(self.ana["zones"]["library"], [before[0], *before[2:]])
        with self.assertRaises(state.ActionError):
            self.t.reveal_back(1)

    # ---- pedir uma carta do grimório de outro ----

    def test_library_request_to_battlefield(self):
        beto = self.t.seat_of(2)
        with self.assertRaises(state.ActionError):
            self.t.library_cards(1)  # sem pedido
        self.t.request_library(1, 2, "battlefield", None)
        with self.assertRaises(state.ActionError):
            self.t.take_library(1, beto["zones"]["library"][0])  # o Beto ainda não aceitou
        self.assertEqual(self.t.library_view(2)[0]["from"], 1)
        self.t.answer_library(2, 1, True)
        owner, cards = self.t.library_cards(1)
        self.assertEqual(owner, 2)
        self.assertEqual(len(cards), len(beto["zones"]["library"]))
        pick = self.named("Bear", beto)[0]
        self.t.take_library(1, pick)
        item = next(i for i in beto["zones"]["battlefield"] if i["id"] == pick)
        self.assertEqual(item["controller"], 1)
        self.assertNotIn(pick, beto["zones"]["library"])
        self.assertEqual(self.t.library_requests, {})

    def test_library_request_face_up_lends_the_card(self):
        beto = self.t.seat_of(2)
        self.t.request_library(1, 2, "up", 3)
        self.t.answer_library(2, 1, True)
        _, cards = self.t.library_cards(1)
        self.assertEqual([c["id"] for c in cards], beto["zones"]["library"][:3])  # só as 3 do topo
        with self.assertRaises(state.ActionError):
            self.t.take_library(1, beto["zones"]["library"][5])
        pick = beto["zones"]["library"][2]
        self.t.take_library(1, pick)
        self.assertIn(pick, beto["zones"]["exile"])
        view = next(p for p in self.t.view(1)["players"] if p["id"] == 2)
        self.assertEqual(next(c for c in view["exile"] if c["id"] == pick)["lent"], 1)
        # A Ana joga a carta do exílio do Beto: entra no campo dela, sob o controle dela
        self.t.move(1, pick, "battlefield", 0.4, 0.4)
        item = next(i for i in beto["zones"]["battlefield"] if i["id"] == pick)
        self.assertEqual(item["controller"], 1)
        self.assertNotIn(pick, beto.get("lent") or {})

    def test_library_request_face_down_and_refusal(self):
        beto = self.t.seat_of(2)
        self.t.request_library(1, 2, "down", None)
        with self.assertRaises(state.ActionError):
            self.t.request_library(1, 2, "up", None)  # um pedido de cada vez
        self.t.answer_library(2, 1, False)
        self.assertEqual(self.t.library_requests, {})
        self.assertEqual(self.t.data["log"][-1]["kind"], "library_no")
        self.t.request_library(1, 2, "down", None)
        self.t.answer_library(2, 1, True)
        pick = beto["zones"]["library"][0]
        self.t.take_library(1, pick)
        item = next(i for i in beto["zones"]["battlefield"] if i["id"] == pick)
        self.assertTrue(item["face_down"])
        self.assertIsNone(self.t.data["log"][-1]["card"])  # virada para baixo: o nome não vai para o log
        with self.assertRaises(state.ActionError):
            self.t.request_library(1, 1, "up", None)  # do próprio grimório, não

    # ---- pedir para jogar o topo ----

    def seen(self, viewer, card):
        """O nome da carta do campo como este jogador a vê."""
        return next(c["name"] for p in self.t.view(viewer)["players"] for c in p["battlefield"] if c["id"] == card)

    def test_play_top_face_up(self):
        beto = self.t.seat_of(2)
        top = beto["zones"]["library"][0]
        self.t.request_library(1, 2, "play_up")
        self.assertIn(top, beto["zones"]["library"])  # só depois do "sim"
        self.t.answer_library(2, 1, True)
        item = next(i for i in beto["zones"]["battlefield"] if i["id"] == top)
        self.assertIsNone(item.get("controller"))
        self.assertEqual(self.t.library_requests, {})
        self.assertEqual(self.t.data["log"][-1]["card"], beto["cards"][top]["name"])

    def test_play_top_face_down_nobody_sees(self):
        beto = self.t.seat_of(2)
        top = beto["zones"]["library"][0]
        self.t.request_library(1, 2, "play_down")
        self.t.answer_library(2, 1, True)
        self.assertEqual((self.seen(1, top), self.seen(2, top)), ("", ""))
        self.assertIsNone(self.t.data["log"][-1]["card"])
        self.t.face_down(2, top)  # vira para cima: todos veem; virar de novo segue a regra comum
        self.assertTrue(self.seen(1, top))
        self.t.face_down(2, top)
        self.assertEqual(self.seen(1, top), "")
        self.assertTrue(self.seen(2, top))

    def test_play_top_under_my_control_only_i_see(self):
        beto = self.t.seat_of(2)
        top = beto["zones"]["library"][0]
        self.t.request_library(1, 2, "play_mine")
        self.t.answer_library(2, 1, True)
        self.assertTrue(self.seen(1, top))
        self.assertEqual(self.seen(2, top), "")
        self.t.give_control(1, top, 2)  # devolveu: agora é o Beto que vê
        self.assertEqual(self.seen(1, top), "")
        self.assertTrue(self.seen(2, top))

    def test_clone_of_face_down_stays_hidden(self):
        beto = self.t.seat_of(2)
        top = beto["zones"]["library"][0]
        self.t.request_library(1, 2, "play_down")
        self.t.answer_library(2, 1, True)
        self.t.clone(1, top)
        copy = self.ana["zones"]["battlefield"][-1]["id"]
        self.assertEqual((self.seen(1, copy), self.seen(2, copy)), ("", ""))
        self.assertIsNone(self.t.data["log"][-1]["card"])

    # ---- soltar virada para baixo e mirar com várias ----

    def test_drop_face_down(self):
        cid = self.ana["zones"]["library"][0]
        self.t.move(1, cid, "battlefield", 0.4, 0.4, down=True)
        self.assertEqual(self.seen(2, cid), "")
        self.assertTrue(self.seen(1, cid))
        entry = self.t.data["log"][-1]
        self.assertEqual((entry["card"], entry["down"]), (None, True))
        self.assertNotIn("ref", {k for k, v in entry.items() if v})

    def test_target_with_many(self):
        ids = self.ana["zones"]["library"][:3]
        for cid in ids:
            self.t.move(1, cid, "battlefield", 0.4, 0.4)
        self.t.target(1, "None", to_player=2, cards=ids)
        entry = self.t.data["log"][-1]
        self.assertEqual((entry["kind"], entry["refs"], entry["n"]), ("target", ids, 3))
        self.t._shaken.clear()
        self.t.target(1, "None", to_card=ids[0], cards=ids)  # o alvo não mira em si mesmo
        self.assertEqual(self.t.data["log"][-1]["refs"], ids[1:])
        self.t._shaken.clear()
        with self.assertRaises(state.ActionError):
            self.t.target(1, "None", to_card=ids[0], cards=[ids[0]])

    # ---- caixas ----

    def test_boxes(self):
        self.t.box_add(1, 0.9, 0.1, 0.4, 0.3, "  Zona   de combate  ")
        box = self.ana["boxes"][0]
        self.assertEqual(box["label"], "Zona de combate")
        self.assertEqual(box["x"], 0.6)  # cabe no campo
        self.t.box_set(1, box["id"], n=2, label="Combate")
        self.assertEqual((box["n"], box["label"]), (2, "Combate"))
        self.t.box_set(1, box["id"], w=0.01)
        self.assertEqual(box["w"], state.BOX_MIN)
        view = next(p for p in self.t.view(2)["players"] if p["id"] == 1)
        self.assertEqual(view["boxes"][0]["label"], "Combate")
        for _ in range(state.MAX_BOXES - 1):
            self.t.box_add(1, 0, 0, 0.2, 0.2, "")
        with self.assertRaises(state.ActionError):
            self.t.box_add(1, 0, 0, 0.2, 0.2, "")
        self.t.box_remove(1, box["id"])
        self.assertEqual(len(self.ana["boxes"]), state.MAX_BOXES - 1)
        with self.assertRaises(state.ActionError):
            self.t.box_set(1, box["id"], n=1)

    # ---- pagar o custo ----

    def test_plan_payment(self):
        f, i, sol = ({"id": "f"}, "G", True), ({"id": "i"}, "U", True), ({"id": "s"}, "CC", False)
        plan = state._plan_payment({}, [f, i, sol], "{1}{G}")
        self.assertEqual([x["id"] for x in plan[0]], ["f", "i"])  # a cor primeiro, terreno antes do Sol Ring
        self.assertIsNone(state._plan_payment({}, [i, sol], "{G}"))
        plan = state._plan_payment({}, [f, sol], "{2}{G}")
        self.assertEqual(sorted(x["id"] for x in plan[0]), ["f", "s"])
        self.assertEqual(plan[1], {"C": 0, "G": 0})
        self.assertEqual(state._plan_payment({"G": 1, "A": 1}, [], "{1}{G}")[0], [])  # só a mana em aberto
        self.assertIsNotNone(state._plan_payment({}, [i], "{G/U}"))  # híbrido
        self.assertIsNotNone(state._plan_payment({}, [], "{G/P}"))  # phyrexiano: paga com vida
        self.assertIsNone(state._plan_payment({"A": 1}, [], "{C}"))  # qualquer cor não é incolor
        self.assertEqual(state._plan_payment({}, [], "{X}{X}")[0], [])
        self.assertEqual(state._cost_value("{X}{2/W}{R} // {5}"), 3)

    def test_pay_taps_lands_and_marks_hand(self):
        forests = self.to_field("Forest", 2)
        islands = self.to_field("Island", 1)
        bear, div = self.to_hand("Bear"), self.to_hand("Divination")
        hand = {c["id"]: c for c in next(p for p in self.t.view(1)["players"] if p["id"] == 1)["hand"]}
        self.assertEqual(hand[bear]["cost"], "{1}{G}")
        self.assertTrue(hand[bear]["payable"])
        self.assertTrue(hand[div]["payable"])
        other = next(p for p in self.t.view(2)["players"] if p["id"] == 1)
        self.assertIsNone(other["hand"])  # a mão do outro não vem
        self.t.pay(1, div)
        tapped = {i["id"] for i in self.ana["zones"]["battlefield"] if i["tapped"]}
        self.assertEqual(tapped, set(forests) | set(islands))
        self.assertEqual(self.ana["mana"], {})
        hand = {c["id"]: c for c in next(p for p in self.t.view(1)["players"] if p["id"] == 1)["hand"]}
        self.assertFalse(hand[bear]["payable"])
        with self.assertRaises(state.ActionError):
            self.t.pay(1, bear)

    # ---- turno em que a carta chegou ----

    def test_since_turn(self):
        self.t.pass_turn(1)  # turno 1
        bear = self.to_field("Bear")[0]
        self.t.stamp_zones()
        self.t.pass_turn(1)
        self.t.pass_turn(2)  # turno 3
        self.t.move(1, bear, "battlefield", 0.1, 0.1)  # só mexeu no campo: continua do turno 1
        self.t.stamp_zones()
        card = next(c for c in next(p for p in self.t.view(2)["players"] if p["id"] == 1)["battlefield"] if c["id"] == bear)
        self.assertEqual(card["since"], 1)
        self.t.move(1, bear, "graveyard")
        self.t.stamp_zones()
        gy = next(p for p in self.t.view(2)["players"] if p["id"] == 1)["graveyard"]
        self.assertEqual(next(c for c in gy if c["id"] == bear)["since"], 3)

    # ---- rodada e duração (lista de mesas) ----

    def test_round_counts_laps_around_the_table(self):
        self.t.join(3, "caio")
        self.assertIsNone(self.t.summary(1)["round"])
        self.t.pass_turn(2)  # beto começa: a volta é contada a partir dele
        rounds = [self.t.summary(1)["round"]]
        for _ in range(6):
            self.t.data["turn"]["started_at"] -= 1  # (o servidor recusa passar duas vezes no mesmo instante)
            self.t.pass_turn(self.t.data["turn"]["player"])
            rounds.append(self.t.summary(1)["round"])
        # beto, caio, ana | beto, caio, ana | beto
        self.assertEqual(rounds, [1, 1, 1, 2, 2, 2, 3])
        self.assertEqual(self.t.summary(1)["turn"], 7)
        self.assertIsNotNone(self.t.summary(1)["game_started"])

    # ---- cochicho ----

    def test_whisper_only_reaches_the_two_players(self):
        self.t.join(3, "caio")
        self.t.chat(1, "oi mesa")
        self.t.whisper(1, 2, "  ataca o caio  ")
        self.assertEqual([w["text"] for w in self.t.view(1)["whispers"]], ["ataca o caio"])
        got = self.t.view(2)["whispers"][0]
        self.assertEqual((got["from"], got["to"], got["from_name"], got["to_name"]), (1, 2, "ana", "beto"))
        self.assertEqual(got["after"], self.t.data["seq"])
        self.assertEqual(self.t.view(3)["whispers"], [])
        self.assertEqual(self.t.view(None)["whispers"], [])
        self.assertNotIn("ataca", repr(self.t.data))  # não vai para o registro nem para o banco
        for bad in ((1, 1, "eu"), (1, 99, "x"), (1, 2, ""), (1, "2", "x"), (1, 2, "x" * 301)):
            with self.assertRaises(state.ActionError):
                self.t.whisper(*bad)
