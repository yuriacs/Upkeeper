from django.test import TestCase

from tables import state
from tables.card_actions import parse

TREASURE = "https://cards.scryfall.io/normal/front/t/r/treasure.jpg"

EVOLVING_WILDS = (
    "{T}, Sacrifice Evolving Wilds: Search your library for a basic land card, put it onto the battlefield tapped, "
    "then shuffle."
)
CULTIVATE = (
    "Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped "
    "and the other into your hand, then shuffle."
)


class ParseTests(TestCase):
    """O texto oficial vira atalhos só quando encaixa com certeza num modelo."""

    def test_land_search(self):
        self.assertEqual(
            parse("Evolving Wilds", "Land", EVOLVING_WILDS),
            [{"k": "search", "n": 1, "to": ["field_tapped"], "basic": True, "types": ["land"], "sac": True, "tap": True}],
        )
        self.assertEqual(
            parse("Cultivate", "Sorcery", CULTIVATE),
            [{"k": "search", "n": 2, "to": ["field_tapped", "hand"], "upto": True, "basic": True, "types": ["land"]}],
        )
        farseek = "Search your library for a Plains, Island, Swamp, or Mountain card, put it onto the battlefield tapped, then shuffle."
        self.assertEqual(parse("Farseek", "Sorcery", farseek)[0]["sub"], ["Plains", "Island", "Swamp", "Mountain"])
        fetch = "{T}, Pay 1 life, Sacrifice Flooded Strand: Search your library for a Plains or Island card, put it onto the battlefield, then shuffle."
        act = parse("Flooded Strand", "Land", fetch)[0]
        self.assertEqual((act["to"], act["life"], act["sac"]), (["field"], 1, True))

    def test_unknown_search_has_no_shortcut(self):
        text = "Search your library for a legendary creature card with mana value 3 or less, reveal it, put it into your hand, then shuffle."
        self.assertEqual(parse("X", "Sorcery", text), [])

    def test_tokens(self):
        self.assertEqual(
            parse("Hornet Queen", "Creature", "Flying, deathtouch\nWhen this creature enters, create four 1/1 green Insect creature tokens with flying and deathtouch."),
            [{"k": "tokens", "n": 4, "name": "Insect", "p": "1", "t": "1", "c": "g"}],
        )
        self.assertEqual(parse("X", "Artifact", "{T}: Create a Treasure token.")[0], {"k": "tokens", "n": 1, "name": "Treasure", "tap": True})
        avenger = parse("Avenger", "Creature", "When this creature enters, create a 0/1 green Plant creature token for each land you control.")
        self.assertEqual(avenger[0]["n"], 0)  # quantidade perguntada ao jogador

    def test_simple_effects_in_text_order(self):
        self.assertEqual(
            [a["k"] for a in parse("Preordain", "Sorcery", "Scry 2, then draw a card.")], ["scry", "draw"]
        )
        self.assertEqual(parse("Wrath of God", "Sorcery", "Destroy all creatures. They can't be regenerated."),
                         [{"k": "wipe", "to": "graveyard", "what": ["creature"]}])
        self.assertEqual(parse("X", "Enchantment", "Whenever a creature you control enters, each opponent loses 1 life and you gain 1 life."),
                         [{"k": "drain", "n": 1, "gain": 1}])
        self.assertEqual(parse("X", "Sorcery", "Each player draws two cards."), [])  # mexe na mão dos outros
        self.assertEqual(parse("Forest", "Basic Land — Forest", "({T}: Add {G}.)"), [])


def row(name, type_line, text="", qty=1):
    return {"name": name, "image": "", "quantity": qty, "is_commander": False, "type_line": type_line, "oracle_text": text}


class CardActionStateTests(TestCase):
    def setUp(self):
        self.t = state.Table(state.new_table("ACT1"))
        self.t.join(1, "a")
        self.t.join(2, "b")
        rows = [
            row("Forest", "Basic Land — Forest", "({T}: Add {G}.)", 10),
            row("Evolving Wilds", "Land", EVOLVING_WILDS),
            row("Cultivate", "Sorcery", CULTIVATE),
            row("Bear", "Creature — Bear", "", 5),
            row("Wrath of God", "Sorcery", "Destroy all creatures."),
            row("Hornet Queen", "Creature — Insect", "When this creature enters, create four 1/1 green Insect creature tokens."),
        ]
        for uid in (1, 2):
            self.t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.seat = self.t.seat_of(1)

    def find(self, name, seat=None):
        seat = seat or self.seat
        return next(cid for cid, c in seat["cards"].items() if c["name"] == name)

    def to(self, name, zone, seat=None):
        seat, cid = seat or self.seat, self.find(name, seat)
        z, _ = self.t._find(seat, cid)
        seat["zones"][z].remove(cid) if z != "battlefield" else None
        if zone == "battlefield":
            seat["zones"]["battlefield"].append(state._field_item(cid, 0.5, 0.5, seat["cards"][cid]))
        else:
            seat["zones"][zone].append(cid)
        return cid

    def test_fetch_land_two_steps(self):
        t = self.t
        wilds = self.to("Evolving Wilds", "battlefield")
        self.assertTrue(t.view(1)["players"][0]["battlefield"][-1]["acts"])
        seq = t.data["seq"]
        picks = t.card_action(1, wilds, 0)["pick"]
        self.assertEqual({c["name"] for c in picks}, {"Forest"})
        self.assertEqual(t.data["seq"], seq)  # escolher não muda nada
        t.card_action(1, wilds, 0, pick=[picks[0]["id"]])
        field = {self.seat["cards"][i["id"]]["name"]: i for i in self.seat["zones"]["battlefield"]}
        self.assertTrue(field["Forest"]["tapped"])
        self.assertIn(wilds, self.seat["zones"]["graveyard"])  # sacrificada
        self.assertEqual(t.data["log"][-2]["kind"], "card_action")
        with self.assertRaises(state.ActionError):
            t.card_action(1, wilds, 0)  # já não está no campo

    def test_cultivate_from_hand_goes_to_graveyard(self):
        t = self.t
        cult = self.to("Cultivate", "hand")
        forests = [c["id"] for c in t.card_action(1, cult, 0)["pick"]][:2]
        t.card_action(1, cult, 0, pick=forests)
        self.assertIn(forests[1], self.seat["zones"]["hand"])
        self.assertTrue(any(i["id"] == forests[0] and i["tapped"] for i in self.seat["zones"]["battlefield"]))
        self.assertIn(cult, self.seat["zones"]["graveyard"])

    def test_bad_pick_leaves_no_log(self):
        t = self.t
        wilds = self.to("Evolving Wilds", "battlefield")
        bear = self.find("Bear")
        seq, size = t.data["seq"], len(t.data["log"])
        with self.assertRaises(state.ActionError):
            t.card_action(1, wilds, 0, pick=[bear])
        self.assertEqual((t.data["seq"], len(t.data["log"])), (seq, size))
        self.assertTrue(any(i["id"] == wilds for i in self.seat["zones"]["battlefield"]))

    def test_tokens_and_wipe(self):
        t = self.t
        queen = self.to("Hornet Queen", "battlefield")
        t.card_action(1, queen, 0, image=TREASURE)
        insects = [i for i in self.seat["zones"]["battlefield"] if self.seat["cards"][i["id"]]["name"] == "Insect"]
        self.assertEqual(len(insects), 4)
        self.to("Bear", "battlefield", t.seat_of(2))
        wrath = self.to("Wrath of God", "hand")
        t.card_action(1, wrath, 0)
        self.assertEqual(self.seat["zones"]["battlefield"], [])
        self.assertEqual(t.seat_of(2)["zones"]["battlefield"], [])
        self.assertIn("Bear", [t.seat_of(2)["cards"][c]["name"] for c in t.seat_of(2)["zones"]["graveyard"]])
        with self.assertRaises(state.ActionError):
            t.card_action(2, queen, 0, image=TREASURE)  # carta de outro jogador

    def test_spell_on_battlefield_tapped_and_stolen(self):
        """Casos da mesa manual: mágica arrastada para o campo, carta já virada e carta de outro que você controla."""
        t = self.t
        cult = self.to("Cultivate", "battlefield")  # "conjurou" arrastando para o campo
        forests = [c["id"] for c in t.card_action(1, cult, 0)["pick"]][:2]
        t.card_action(1, cult, 0, pick=forests)
        self.assertIn(cult, self.seat["zones"]["graveyard"])

        wilds = self.to("Evolving Wilds", "battlefield")
        next(i for i in self.seat["zones"]["battlefield"] if i["id"] == wilds)["tapped"] = True  # virou antes
        pick = t.card_action(1, wilds, 0)["pick"][0]["id"]
        t.card_action(1, wilds, 0, pick=[pick])
        self.assertIn(wilds, self.seat["zones"]["graveyard"])

        other = t.seat_of(2)
        queen = self.to("Hornet Queen", "battlefield", other)
        next(i for i in other["zones"]["battlefield"] if i["id"] == queen)["controller"] = 1
        t.card_action(1, queen, 0, image=TREASURE)
        self.assertEqual(sum(1 for c in self.seat["cards"].values() if c["name"] == "Insect"), 4)
        with self.assertRaises(state.ActionError):
            t.card_action(2, queen, 0, image=TREASURE)  # o dono não controla mais


class TargetedParseTests(TestCase):
    """Efeitos num alvo, cemitério, olhar o topo, entra virada e gatilhos."""

    def test_targets(self):
        self.assertEqual(parse("Murder", "Instant", "Destroy target creature."),
                         [{"k": "target", "do": "destroy", "what": ["creature"]}])
        self.assertEqual(parse("Doom Blade", "Instant", "Destroy target nonblack creature.")[0]["what"], ["creature"])
        self.assertEqual(parse("Putrefy", "Instant", "Destroy target artifact or creature. It can't be regenerated.")[0]["what"],
                         ["artifact", "creature"])
        self.assertEqual(parse("X", "Instant", "Exile target nonland permanent.")[0]["what"], ["nonland"])
        self.assertEqual(parse("X", "Instant", "Exile target creature an opponent controls.")[0]["ctl"], "opp")
        self.assertEqual(parse("Unsummon", "Instant", "Return target creature to its owner's hand.")[0]["do"], "bounce")
        self.assertEqual(parse("X", "Creature", "{T}: Untap target land.")[0], {"k": "target", "do": "untap", "what": ["land"], "tap": True})
        self.assertEqual(parse("X", "Instant", "Put two +1/+1 counters on target creature you control.")[0],
                         {"k": "target", "do": "counters", "what": ["creature"], "n": 2, "c": "+1/+1", "ctl": "you"})
        # Restrições que mudam o efeito, ou mais de um alvo: sem atalho
        self.assertEqual(parse("X", "Instant", "Destroy target creature with flying."), [])
        self.assertEqual(parse("X", "Instant", "Destroy target artifact and target enchantment."), [])
        # Sai e volta (blink) não é exilar; habilidade entre aspas é da ficha, não da carta
        self.assertEqual(parse("X", "Instant", "Exile target nonland permanent. Return it to the battlefield tapped under its owner's control."),
                         [{"k": "target", "do": "blink", "what": ["nonland"], "tapped": True}])
        self.assertEqual(
            [a["k"] for a in parse("X", "Sorcery", 'Create a 1/1 red Devil creature token with "When this token dies, it deals 1 damage to any target."')],
            ["tokens"],
        )
        self.assertEqual(parse("X", "Creature", "When this creature enters, it deals 1 damage to target opponent for each creature card in your graveyard.")[0],
                         {"k": "damage", "n": 0})

    def test_modes_spend_the_spell(self):
        acts = parse("Hull Breach", "Sorcery", "Choose one —\n• Destroy target artifact.\n• Destroy target enchantment.\n"
                     "• Destroy target artifact and target enchantment.")
        self.assertEqual([(a["what"], a["mode"]) for a in acts], [(["artifact"], True), (["enchantment"], True)])

    def test_damage(self):
        self.assertEqual(parse("Lightning Bolt", "Instant", "Lightning Bolt deals 3 damage to any target."), [{"k": "damage", "n": 3}])
        self.assertEqual(parse("Guttersnipe", "Creature", "Whenever you cast an instant or sorcery spell, Guttersnipe deals 2 damage to each opponent."),
                         [{"k": "drain", "n": 2}])
        self.assertEqual(parse("X", "Instant", "X deals X damage to any target.")[0], {"k": "damage", "n": 0})

    def test_graveyard_look_investigate_draw(self):
        self.assertEqual(parse("Eternal Witness", "Creature", "When this creature enters, return target card from your graveyard to your hand."),
                         [{"k": "regrow", "n": 1, "to": "hand"}])
        self.assertEqual(parse("X", "Sorcery", "Return up to two target creature cards from your graveyard to your hand.")[0],
                         {"k": "regrow", "n": 2, "to": "hand", "types": ["creature"], "upto": True})
        self.assertEqual(parse("X", "Sorcery", "Return target creature card with mana value 3 or less from your graveyard to the battlefield."), [])
        impulse = "Look at the top four cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order."
        self.assertEqual(parse("Impulse", "Instant", impulse)[0], {"k": "look", "n": 4})
        self.assertEqual(parse("X", "Creature", "Whenever a land you control enters, investigate.")[0], {"k": "tokens", "n": 1, "name": "Clue"})
        self.assertEqual(parse("Sign in Blood", "Sorcery", "Target player draws two cards and loses 2 life."), [{"k": "draw", "n": 2}])

    def test_enters_tapped_and_triggers(self):
        from tables.card_actions import enters_tapped, triggers

        self.assertTrue(enters_tapped("Dismal Backwater", "This land enters tapped.\nWhen this land enters, you gain 1 life."))
        self.assertTrue(enters_tapped("Old Land", "Old Land enters the battlefield tapped."))
        self.assertFalse(enters_tapped("Sunken Hollow", "This land enters tapped unless you control two or more basic lands."))
        text = ("Flying\nAt the beginning of your upkeep, you may draw a card.\n"
                "Raid — At the beginning of your end step, if you attacked this turn, create a Treasure token.")
        self.assertEqual(
            triggers(text),
            [{"w": "upkeep", "who": "you", "text": "At the beginning of your upkeep, you may draw a card."},
             {"w": "end", "who": "you", "text": "At the beginning of your end step, if you attacked this turn, create a Treasure token."}],
        )
        self.assertEqual(triggers("At the beginning of each combat, goad target creature.")[0]["who"], "each")
        self.assertEqual(triggers("At the beginning of each opponent's upkeep, that player loses 1 life.")[0]["who"], "opp")


class MoreParseTests(TestCase):
    """Atalhos de 12/2026: "may", X, a própria carta, até o fim do turno, cópia, sai e volta, perder vida."""

    def test_may_and_variable_amounts(self):
        self.assertEqual(parse("Lu Xun", "Creature", "Whenever Lu Xun deals damage to an opponent, you may draw a card."),
                         [{"k": "draw", "n": 1}])
        self.assertEqual(parse("X", "Sorcery", "Draw a card for each creature you control.")[0], {"k": "draw", "n": 0})
        self.assertEqual(parse("Blue Sun", "Sorcery", "Draw X cards.")[0], {"k": "draw", "n": 0})
        self.assertEqual(parse("X", "Creature", "When this creature enters, you gain 1 life for each Elf you control.")[0],
                         {"k": "gain", "n": 0})
        # "draws" é de outro jogador: a roda (wheel) mexe na mão de todos, sem atalho
        self.assertEqual(parse("Wheel of Fate", "Sorcery", "Each player discards their hand, then draws seven cards."), [])
        self.assertEqual(parse("X", "Enchantment", "Whenever a creature dies, you gain an emblem."), [])
        self.assertEqual(parse("Exsanguinate", "Sorcery", "Each opponent loses X life. You gain life equal to the life lost this way."),
                         [{"k": "drain", "n": 0, "gain_lost": True}])

    def test_self_counters_and_pump(self):
        self.assertEqual(parse("Animar, Soul of Elements", "Creature", "Whenever you cast a creature spell, put a +1/+1 counter on Animar."),
                         [{"k": "self", "do": "counters", "n": 1, "c": "+1/+1"}])
        self.assertEqual(parse("X", "Land", "{1}, {T}: Put a storage counter on this land.")[0],
                         {"k": "self", "do": "counters", "n": 1, "c": "Storage", "tap": True})
        self.assertEqual(parse("X", "Creature", "{6}{R}{R}: Monstrosity 3.")[0], {"k": "self", "do": "counters", "n": 3, "c": "+1/+1"})
        self.assertEqual(parse("Nantuko Husk", "Creature", "Sacrifice a creature: Nantuko Husk gets +2/+2 until end of turn."),
                         [{"k": "self", "do": "pump", "p": 2, "t": 2}])
        self.assertEqual(parse("X", "Creature", "{R}: This creature gets +1/+0 until end of turn.")[0], {"k": "self", "do": "pump", "p": 1, "t": 0})
        # "it" pode ser outra criatura ("Whenever a creature attacks, it gets..."): sem atalho
        self.assertEqual(parse("X", "Enchantment", "Whenever a creature you control attacks, it gets +1/+0 until end of turn."), [])

    def test_target_and_team_pump(self):
        self.assertEqual(parse("Giant Growth", "Instant", "Target creature gets +3/+3 until end of turn."),
                         [{"k": "target", "do": "pump", "what": ["creature"], "p": 3, "t": 3}])
        self.assertEqual(parse("X", "Instant", "Target creature an opponent controls gets -2/-2 until end of turn.")[0]["ctl"], "opp")
        self.assertEqual(parse("Overrun", "Sorcery", "Creatures you control get +3/+3 and gain trample until end of turn."),
                         [{"k": "team", "do": "pump", "p": 3, "t": 3}])
        self.assertEqual(parse("Infest", "Sorcery", "All creatures get -2/-2 until end of turn.")[0]["who"], "all")
        self.assertEqual(parse("X", "Sorcery", "Until end of turn, other creatures you control get +1/+1 and gain haste.")[0],
                         {"k": "team", "do": "pump", "p": 1, "t": 1, "other": True})
        self.assertEqual(parse("X", "Sorcery", "White creatures you control get +1/+1 until end of turn."), [])

    def test_bounce_own_other_target_blink_copy_lose(self):
        karoo = "This land enters tapped.\nWhen this land enters, return a land you control to its owner's hand.\n{T}: Add {G}{W}."
        self.assertEqual(parse("Karoo", "Land", karoo), [{"k": "target", "do": "bounce", "what": ["land"], "ctl": "you"}])
        oring = ("When this enchantment enters, exile another target nonland permanent.\n"
                 "When this enchantment leaves the battlefield, return the exiled card to the battlefield under its owner's control.")
        self.assertEqual(parse("Oblivion Ring", "Enchantment", oring), [{"k": "target", "do": "exile", "what": ["nonland"]}])
        self.assertEqual(parse("X", "Enchantment", "When this enchantment enters, exile target nonland permanent an opponent controls "
                                                   "until this enchantment leaves the battlefield.")[0]["ctl"], "opp")
        self.assertEqual(parse("Eldrazi Displacer", "Creature", "{2}{C}: Exile another target creature, then return it to the battlefield "
                                                               "tapped under its owner's control."),
                         [{"k": "target", "do": "blink", "what": ["creature"], "tapped": True}])
        self.assertEqual(parse("Flickerwisp", "Creature", "When this creature enters, exile another target permanent. Return that card to "
                                                          "the battlefield under its owner's control at the beginning of the next end step."), [])
        kiki = ("{T}: Create a token that's a copy of target nonlegendary creature you control, except it has haste. "
                "Sacrifice it at the beginning of the next end step.")
        self.assertEqual(parse("Kiki-Jiki", "Creature", kiki),
                         [{"k": "target", "do": "copy", "what": ["creature"], "ctl": "you", "tap": True}])
        self.assertEqual(parse("X", "Sorcery", "Populate.")[0]["token"], True)
        self.assertEqual(parse("Sovereign's Bite", "Sorcery", "Target player loses 3 life and you gain 3 life."),
                         [{"k": "lose", "n": 3, "gain": 3}])

    def test_enters_with_counters(self):
        from tables.card_actions import enters_tapped, etb_counters

        self.assertEqual(etb_counters("Fertilid", "Fertilid enters with two +1/+1 counters on it."), {"+1/+1": 2})
        vivid = "This land enters tapped with two charge counters on it.\n{T}: Add {G}."
        self.assertEqual(etb_counters("Vivid Grove", vivid), {"Charge": 2})
        self.assertTrue(enters_tapped("Vivid Grove", vivid))
        self.assertEqual(etb_counters("X", "Modular 2"), {"+1/+1": 2})
        self.assertEqual(etb_counters("X", "This creature enters with X +1/+1 counters on it."), {})


class MoreStateTests(TestCase):
    def setUp(self):
        self.t = state.Table(state.new_table("ACT3"))
        self.t.join(1, "a")
        self.t.join(2, "b")
        rows = [
            row("Forest", "Basic Land — Forest", "({T}: Add {G}.)", 5),
            {**row("Husk", "Creature — Insect", "Sacrifice a creature: Husk gets +2/+2 until end of turn.\n"
                                                "Whenever you cast a spell, put a +1/+1 counter on Husk."), "power": "1", "toughness": "1"},
            {**row("Bear", "Creature — Bear", "", 3), "power": "2", "toughness": "2"},
            {**row("Fertilid", "Creature — Elemental", "Fertilid enters with two +1/+1 counters on it."), "power": "0", "toughness": "0"},
            row("Overrun", "Sorcery", "Creatures you control get +3/+3 and gain trample until end of turn."),
            row("Infest", "Sorcery", "All creatures get -2/-2 until end of turn."),
            row("Closet", "Artifact", "{T}: Exile target creature you control, then return that card to the battlefield under your control."),
            row("Clone Spell", "Sorcery", "Create a token that's a copy of target creature."),
            row("Bite", "Sorcery", "Target opponent loses 3 life and you gain 3 life."),
            row("Grave", "Sorcery", "Each opponent loses X life and you gain X life."),
        ]
        for uid in (1, 2):
            self.t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.seat, self.other = self.t.seat_of(1), self.t.seat_of(2)

    find = CardActionStateTests.find
    to = CardActionStateTests.to

    def item(self, cid, seat=None):
        return next(i for i in (seat or self.seat)["zones"]["battlefield"] if i["id"] == cid)

    def test_self_counters_and_pump_until_end_of_turn(self):
        t = self.t
        husk = self.to("Husk", "battlefield")
        t.card_action(1, husk, 1)  # +1/+1 nela mesma
        self.assertEqual(self.item(husk)["counters"], {"+1/+1": 1})
        t.card_action(1, husk, 0)
        t.card_action(1, husk, 0)
        self.assertEqual(self.item(husk)["stats"], {"p": 5, "t": 5})
        seen = {c["id"]: c for p in t.view(2)["players"] for c in p["battlefield"]}
        self.assertEqual(seen[husk]["eot"], {"p": 4, "t": 4})  # os outros veem que é até o fim do turno
        t.stat(1, husk, "p", 1)  # mudança à mão fica
        t.pass_turn(1)
        self.assertEqual(self.item(husk)["stats"], {"p": 2, "t": 1})
        self.assertNotIn("eot", self.item(husk))
        hand = self.to("Husk", "hand", self.other)
        with self.assertRaises(state.ActionError):
            t.card_action(2, hand, 0)  # na própria carta: só no campo

    def test_team_pump_and_confirmable_all(self):
        t = self.t
        bear = self.to("Bear", "battlefield")
        theirs = self.to("Bear", "battlefield", self.other)
        t.card_action(1, self.to("Overrun", "hand"), 0)
        self.assertEqual(self.item(bear)["stats"], {"p": 5, "t": 5})
        self.assertEqual(self.item(theirs, self.other)["stats"], {"p": 2, "t": 2})
        t.card_action(1, self.to("Infest", "hand"), 0)
        self.assertEqual(self.item(bear)["stats"], {"p": 3, "t": 3})
        self.assertEqual(self.item(theirs, self.other)["stats"], {"p": 0, "t": 0})  # morrer fica com o jogador
        t.pass_turn(1)
        self.assertEqual((self.item(bear)["stats"], self.item(theirs, self.other)["stats"]), ({"p": 2, "t": 2}, {"p": 2, "t": 2}))

    def test_enters_with_counters_and_blink(self):
        t = self.t
        fert = self.to("Fertilid", "hand")
        t.move(1, fert, "battlefield", 0.3, 0.6)
        self.assertEqual(self.item(fert)["counters"], {"+1/+1": 2})
        self.item(fert)["counters"]["+1/+1"] = 5
        self.item(fert)["tapped"] = True
        closet = self.to("Closet", "battlefield")
        theirs = self.to("Bear", "battlefield", self.other)
        with self.assertRaises(state.ActionError):
            t.card_action(1, closet, 0, target=theirs)  # "you control"
        t.card_action(1, closet, 0, target=fert)
        back = self.item(fert)
        self.assertEqual((back["counters"], back["tapped"], back["x"]), ({"+1/+1": 2}, False, 0.3))  # nova, no mesmo lugar
        self.assertTrue(self.item(closet)["tapped"])

    def test_copy_lose_and_drain_x(self):
        t = self.t
        theirs = self.to("Bear", "battlefield", self.other)
        t.card_action(1, self.to("Clone Spell", "hand"), 0, target=theirs)
        copies = [i for i in self.seat["zones"]["battlefield"] if self.seat["cards"][i["id"]].get("token")]
        self.assertEqual(len(copies), 1)
        self.assertEqual(self.seat["cards"][copies[0]["id"]]["name"], "Bear")
        bite = self.to("Bite", "hand")
        with self.assertRaises(state.ActionError):
            t.card_action(1, bite, 0)  # sem jogador
        t.card_action(1, bite, 0, player=2)
        self.assertEqual((self.other["life"], self.seat["life"]), (state.STARTING_LIFE - 3, state.STARTING_LIFE + 3))
        grave = self.to("Grave", "hand")
        with self.assertRaises(state.ActionError):
            t.card_action(1, grave, 0)  # X: o jogador diz quanto
        t.card_action(1, grave, 0, n=2)
        self.assertEqual((self.other["life"], self.seat["life"]), (state.STARTING_LIFE - 5, state.STARTING_LIFE + 5))

    def test_commander_in_command_zone_is_not_a_target(self):
        t = self.t
        bear = self.to("Bear", "battlefield", self.other)
        self.item(bear, self.other)["slot"] = 0
        with self.assertRaises(state.ActionError):
            t.card_action(1, self.to("Clone Spell", "hand"), 0, target=bear)


class TargetedStateTests(TestCase):
    def setUp(self):
        self.t = state.Table(state.new_table("ACT2"))
        self.t.join(1, "a")
        self.t.join(2, "b")
        rows = [
            row("Forest", "Basic Land — Forest", "({T}: Add {G}.)", 5),
            row("Murder", "Instant", "Destroy target creature."),
            row("Hull Breach", "Sorcery", "Choose one —\n• Destroy target artifact.\n• Destroy target enchantment."),
            row("Lightning Bolt", "Instant", "Lightning Bolt deals 3 damage to any target."),
            row("Eternal Witness", "Creature — Human Shaman", "When this creature enters, return target card from your graveyard to your hand."),
            row("Bear", "Creature — Bear", "", 3),
            row("Ring", "Artifact", "{T}: Add {C}{C}."),
            row("Tapland", "Land", "This land enters tapped.\n{T}: Add {G}."),
            row("Phyrexian Arena", "Enchantment", "At the beginning of your upkeep, you draw a card and you lose 1 life."),
            row("Swords", "Instant", "Exile target creature an opponent controls."),
        ]
        for uid in (1, 2):
            self.t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.seat, self.other = self.t.seat_of(1), self.t.seat_of(2)

    find = CardActionStateTests.find
    to = CardActionStateTests.to

    def test_destroy_target_from_hand(self):
        t = self.t
        murder = self.to("Murder", "hand")
        bear = self.to("Bear", "battlefield", self.other)
        ring = self.to("Ring", "battlefield", self.other)
        with self.assertRaises(state.ActionError):
            t.card_action(1, murder, 0)  # sem alvo
        with self.assertRaises(state.ActionError):
            t.card_action(1, murder, 0, target=ring)  # artefato não é criatura
        t.card_action(1, murder, 0, target=bear)
        self.assertIn(bear, self.other["zones"]["graveyard"])
        self.assertIn(murder, self.seat["zones"]["graveyard"])
        self.assertEqual(next(e for e in t.data["log"] if e["kind"] == "card_action")["to"], "Bear")

    def test_opponent_only_target(self):
        t = self.t
        swords = self.to("Swords", "hand")
        mine = self.to("Bear", "battlefield")
        with self.assertRaises(state.ActionError):
            t.card_action(1, swords, 0, target=mine)
        theirs = self.to("Bear", "battlefield", self.other)
        t.card_action(1, swords, 0, target=theirs)
        self.assertIn(theirs, self.other["zones"]["exile"])

    def test_mode_sends_spell_to_graveyard(self):
        t = self.t
        breach = self.to("Hull Breach", "hand")
        ring = self.to("Ring", "battlefield", self.other)
        t.card_action(1, breach, 0, target=ring)  # primeiro de dois modos
        self.assertIn(breach, self.seat["zones"]["graveyard"])

    def test_damage_to_player(self):
        t = self.t
        bolt = self.to("Lightning Bolt", "hand")
        with self.assertRaises(state.ActionError):
            t.card_action(1, bolt, 0, player=99)
        t.card_action(1, bolt, 0, player=2)
        self.assertEqual(self.other["life"], state.STARTING_LIFE - 3)

    def test_regrow_two_steps(self):
        t = self.t
        murder = self.to("Murder", "graveyard")
        witness = self.to("Eternal Witness", "battlefield")
        picks = t.card_action(1, witness, 0)["pick"]
        self.assertEqual([c["id"] for c in picks], [murder])
        t.card_action(1, witness, 0, pick=[murder])
        self.assertIn(murder, self.seat["zones"]["hand"])
        self.assertTrue(any(i["id"] == witness for i in self.seat["zones"]["battlefield"]))  # continua no campo

    def test_enters_tapped_and_triggers_in_view(self):
        t = self.t
        land = self.to("Tapland", "hand")
        t.move(1, land, "battlefield", 0.5, 0.5)
        item = next(i for i in self.seat["zones"]["battlefield"] if i["id"] == land)
        self.assertTrue(item["tapped"])
        self.assertEqual(self.seat["mana"], {})  # entrar virada não gera mana
        arena = self.to("Phyrexian Arena", "battlefield")
        field = {c["id"]: c for p in t.view(1)["players"] for c in p["battlefield"]}
        self.assertEqual(field[arena]["trig"][0]["w"], "upkeep")


class StackAndLibraryParseTests(TestCase):
    def test_impulse(self):
        self.assertEqual(parse("X", "Sorcery", "Exile the top two cards of your library. Until end of turn, you may play those cards."),
                         [{"k": "impulse", "n": 2}])
        self.assertEqual(parse("X", "Sorcery", "Exile the top X cards of your library. You may play them this turn."), [{"k": "impulse", "n": 0}])
        self.assertEqual(parse("X", "Sorcery", "Exile the top card of your library for each opponent."), [{"k": "impulse", "n": 0}])
        # Virada para baixo fica de fora (o exílio da mesa é aberto)
        self.assertEqual(parse("X", "Creature", "Whenever X attacks, exile the top card of your library face down."), [])
        self.assertEqual(parse("X", "Sorcery", "Exile the top four cards of your library in a face-down pile."), [])

    def test_counter(self):
        self.assertEqual(parse("X", "Instant", "Counter target spell."), [{"k": "counter"}])
        self.assertEqual(parse("X", "Instant", "Counter target noncreature spell."), [{"k": "counter", "what": ["noncreature"]}])
        self.assertEqual(parse("X", "Instant", "Counter target instant or sorcery spell."), [{"k": "counter", "what": ["instant", "sorcery"]}])
        self.assertEqual(parse("X", "Instant", "Counter target activated or triggered ability."), [{"k": "counter", "ability": True}])
        self.assertEqual(parse("X", "Instant", "Counter target spell, activated ability, or triggered ability."), [{"k": "counter", "any": True}])
        self.assertEqual(parse("X", "Instant", "Counter target spell you don't control."), [{"k": "counter", "ctl": "opp"}])
        # Restrição que o modelo não confere fica com o jogador
        self.assertEqual(parse("X", "Instant", "Counter target legendary spell."), [{"k": "counter"}])
        self.assertEqual(parse("X", "Instant", "Counter target spell unless its controller pays {3}."), [])
        self.assertEqual(parse("X", "Creature", "When this creature enters, counter target spell. If that spell is countered this way, "
                                                "exile it instead of putting it into its owner's graveyard."), [{"k": "counter", "to": "exile"}])
        self.assertEqual(parse("X", "Instant", "Counter target spell. If that spell is countered this way, put it on the bottom of "
                                               "its owner's library instead of into that player's graveyard."), [])

    def test_tuck_untap_helpers_and_connive(self):
        self.assertEqual(parse("Condemn", "Instant", "Put target attacking creature on the bottom of its owner's library. "
                                                     "Its controller gains life equal to its toughness."),
                         [{"k": "target", "do": "tuck", "what": ["creature"], "pos": "bottom"}])
        self.assertEqual(parse("X", "Instant", "The owner of target permanent shuffles it into their library, then reveals the top card of their library."),
                         [{"k": "target", "do": "tuck", "what": ["permanent"], "pos": "shuffle"}])
        self.assertEqual(parse("X", "Land", "{5}, {T}, Exile this land: Target creature's owner shuffles it into their library."),
                         [{"k": "target", "do": "tuck", "what": ["creature"], "pos": "shuffle", "tap": True}])
        self.assertEqual(parse("X", "Enchantment", "At the beginning of your end step, untap all lands you control."),
                         [{"k": "untap", "what": ["land"]}])
        self.assertEqual(parse("X", "Creature", "When you do, untap all other creatures you control."),
                         [{"k": "untap", "what": ["creature"], "other": True}])
        self.assertEqual(parse("X", "Creature", "When this creature enters, you become the monarch."), [{"k": "helper", "name": "The Monarch"}])
        self.assertEqual(parse("X", "Artifact", "When this artifact enters, you take the initiative."), [{"k": "helper", "name": "The Initiative"}])
        # "Whenever you become the monarch" é condição, não efeito
        self.assertEqual(parse("X", "Creature", "Whenever you become the monarch, draw a card."), [{"k": "draw", "n": 1}])
        self.assertEqual(parse("Ultron", "Creature", "Whenever Ultron attacks, he connives."), [{"k": "draw", "n": 1}])
        self.assertEqual(parse("X", "Equipment", "Whenever equipped creature deals combat damage to a player, it connives X."), [])


class StackAndLibraryStateTests(TestCase):
    MONARCH = "https://cards.scryfall.io/normal/front/m/o/monarch.jpg"

    def setUp(self):
        self.t = state.Table(state.new_table("ACT4"))
        self.t.join(1, "a")
        self.t.join(2, "b")
        rows = [
            row("Forest", "Basic Land — Forest", "({T}: Add {G}.)", 6),
            {**row("Bear", "Creature — Bear", "", 2), "power": "2", "toughness": "2"},
            {**row("Boss", "Legendary Creature — Human", ""), "is_commander": True, "power": "3", "toughness": "3"},
            row("Counterspell", "Instant", "Counter target spell."),
            row("Negate", "Instant", "Counter target noncreature spell."),
            row("Stifle", "Instant", "Counter target activated or triggered ability."),
            row("Light Up", "Sorcery", "Exile the top two cards of your library. Until the end of your next turn, you may play those cards."),
            {**row("Jailer", "Creature — Human", "When this creature enters, you become the monarch."), "power": "3", "toughness": "2"},
            row("Reclamation", "Enchantment", "At the beginning of your end step, untap all lands you control."),
            {**row("Druid", "Creature — Elf", "{T}: Untap target land."), "power": "1", "toughness": "1"},
            row("Castle", "Land", "{T}: Add {U}.\n{1}, {T}: Draw a card."),
            row("Condemn", "Instant", "Put target attacking creature on the bottom of its owner's library."),
            row("Chaos Warp", "Instant", "The owner of target permanent shuffles it into their library."),
        ]
        for uid in (1, 2):
            self.t.load_deck(uid, {"kind": "precon", "ref": "x", "name": "X"}, rows)
        self.seat, self.other = self.t.seat_of(1), self.t.seat_of(2)

    find = CardActionStateTests.find
    to = CardActionStateTests.to
    item = MoreStateTests.item

    def test_counter_top_of_stack(self):
        t = self.t
        with self.assertRaises(state.ActionError):
            t.card_action(1, self.to("Counterspell", "hand"), 0)  # pilha vazia
        bear = self.to("Bear", "hand", self.other)
        t.cast(2, bear)
        with self.assertRaises(state.ActionError):
            t.card_action(1, self.to("Negate", "hand"), 0)  # criatura não serve para "noncreature"
        with self.assertRaises(state.ActionError):
            t.card_action(1, self.to("Stifle", "hand"), 0)  # mágica não é habilidade
        counter = self.find("Counterspell")
        t.card_action(1, counter, 0)
        self.assertEqual(t.data["stack"], [])
        self.assertIn(bear, self.other["zones"]["graveyard"])
        self.assertIn(counter, self.seat["zones"]["graveyard"])
        self.assertEqual(t.data["log"][-1]["to"], "Bear")
        t.ability(2, None, "Trigger")
        t.card_action(1, self.find("Stifle"), 0)
        self.assertEqual(t.data["stack"], [])

    def test_impulse_and_helper(self):
        t = self.t
        light = self.to("Light Up", "hand")  # antes de ver o topo: embaralhada, ela pode estar lá
        top = self.seat["zones"]["library"][:2]
        t.card_action(1, light, 0)
        self.assertEqual(self.seat["zones"]["exile"], top)
        mine = self.to("Jailer", "battlefield")
        with self.assertRaises(state.ActionError):
            t.card_action(1, mine, 0)  # sem a imagem da carta de ajuda
        t.card_action(1, mine, 0, image=self.MONARCH)
        monarchs = lambda s: [i for i in s["zones"]["battlefield"] if s["cards"][i["id"]]["name"] == "The Monarch"]
        self.assertEqual((len(monarchs(self.seat)), len(monarchs(self.other))), (1, 0))
        t.card_action(2, self.to("Jailer", "battlefield", self.other), 0, image=self.MONARCH)
        self.assertEqual((len(monarchs(self.seat)), len(monarchs(self.other))), (0, 1))  # só um monarca na mesa

    def test_untap_effects_keep_mana(self):
        t = self.t
        forests = [cid for cid, c in self.seat["cards"].items() if c["name"] == "Forest"][:2]
        for cid in forests:
            self.seat["zones"]["library"].remove(cid)
            self.seat["zones"]["battlefield"].append(state._field_item(cid, 0.5, 0.5, self.seat["cards"][cid]))
        bear = self.to("Bear", "battlefield")
        for cid in (*forests, bear):
            t.tap(1, cid)
        self.assertEqual(self.seat["mana"], {"G": 2})
        t.card_action(1, self.to("Reclamation", "battlefield"), 0)
        self.assertEqual([self.item(c)["tapped"] for c in (*forests, bear)], [False, False, True])
        self.assertEqual(self.seat["mana"], {"G": 2})  # desvirar por efeito não devolve a mana gerada
        t.tap(1, forests[0])
        t.card_action(1, self.to("Druid", "battlefield"), 0, target=forests[0])
        self.assertFalse(self.item(forests[0])["tapped"])
        self.assertEqual(self.seat["mana"], {"G": 3})
        castle = self.to("Castle", "battlefield")
        t.card_action(1, castle, 0)
        self.assertTrue(self.item(castle)["tapped"])
        self.assertEqual(self.seat["mana"], {"G": 3})  # virar para pagar a habilidade não gera mana

    def test_tuck_and_commander(self):
        t = self.t
        bear = self.to("Bear", "battlefield", self.other)
        t.card_action(1, self.to("Condemn", "hand"), 0, target=bear)
        self.assertEqual(self.other["zones"]["library"][-1], bear)
        bear2 = self.to("Bear", "battlefield", self.other)
        size = len(self.other["zones"]["library"])
        t.card_action(1, self.to("Chaos Warp", "hand"), 0, target=bear2)
        self.assertEqual(len(self.other["zones"]["library"]), size + 1)
        self.assertIn(bear2, self.other["zones"]["library"])
        boss = self.find("Boss", self.other)
        self.item(boss, self.other).pop("slot")  # o comandante saiu da zona de comando
        self.seat["zones"]["graveyard"].remove(self.find("Condemn"))
        self.seat["zones"]["hand"].append(self.find("Condemn"))
        t.card_action(1, self.find("Condemn"), 0, target=boss)
        self.assertEqual(self.item(boss, self.other)["slot"], 0)  # volta para a zona de comando
        self.assertNotIn(boss, self.other["zones"]["library"])
