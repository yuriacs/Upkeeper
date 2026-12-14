"""
As ferramentas da IA (MCP tools/call): cada uma é uma jogada na mesa de treino, feita pelo segundo
lugar, que a conta dona da chave entregou à IA (Table.set_pilot).

Regras de convivência (como no untap.in, que inspirou isto):
- A IA vê o que um oponente vê (Table.view do lugar dela).
- Ação em carta pede o id E o nome; nome errado é recusado e nada muda.
- Só a própria vida: dano no dono é anunciado no chat, e o dono ajusta a dele.
- Com o dono fora da mesa, ou em "Alerta", as jogadas são recusadas até ele agir.
- O chat recusa mensagens que digam o nome de uma carta escondida (mão, grimório, virada).
- A partida não conta para nada (é um treino).
"""

import asyncio
import time

from channels.layers import get_channel_layer

from tables import closer, state, store

from . import board

WAIT_MAX = 45.0  # longo: cada volta do wait_for é uma resposta do modelo, que gasta a assinatura da pessoa
WAIT_STEP = 0.4
WAIT_EVENTS = 30
# O que acorda a IA no wait_for: o que ela pode ter de responder. O resto (virar, comprar, mover...)
# chega junto em "events" quando ela acorda; acordar a cada ação do dono gastava a assinatura à toa.
WAKE = {
    "chat", "turn", "signal", "cast", "ability", "target", "symbol", "life", "poison", "cmd_damage",
    "control", "control_ask", "concede", "game_over", "new_game", "restart", "end_request", "close_request",
}
LOOK_MAX = 30
ZONES = ("hand", "battlefield", "graveyard", "exile", "library", "command")

INTRO = """\
You are an AI player at an Upkeeper table (upkeeper.online): a Magic: The Gathering Commander game. \
Your owner is the person who created you. Either it is a practice game against your owner alone, or \
a casual game where you fill a seat next to your owner and other people. Nothing is recorded.

Upkeeper is a virtual tabletop with NO rules engine. Every draw, land, spell, attack, life change and \
death is something you do with a tool, and every rule is yours to follow, like a person at a real table.
"""

# Só no MCP: a IA da pessoa chama o wait_for. A IA do Upkeeper (pilot/server.py) é acordada pelo servidor
MCP_LOOP = """
How to play:
- Start with get_assignment. Then loop: wait_for (it returns when something happens), get_board, act.
- wait_for can take up to 45 seconds: call it ONE at a time, never several at once. It wakes you only \
for things you may answer (your turn, chat, spells, attacks, targets, life changes, Alert); the other \
players' other actions come along in its events. If nothing concerns you, call wait_for again \
without reading the board.
"""

RULES = """\
- Read get_board before every decision. It shows only what an opponent could see: your hand, every \
battlefield, graveyards, exile, the stack, life totals and the recent log. Never guess hidden cards.
- Card tools take the card id AND its exact name (title) from get_board. A wrong name is refused.
- Opening hand: if your hand is empty and the game has not started, draw 7. Decide to keep or \
mulligan (the first mulligan is free in Commander) and say "Keep." in chat.
- On your turn walk the phases with set_phase in order: upkeep (untap_all first), draw (draw 1, \
except on the very first turn of the game in 1v1), main1, combat, main2, end; then pass_turn.
- One land per turn. Pay costs by tapping your mana sources with tap_card before casting.
- Casting: cast puts a spell on the stack. Say what you cast in chat, then resolve it (resolve) unless \
someone pressed Alert. Permanents land on your battlefield; instants and sorceries go to the graveyard.
- Your commander starts in the command zone. Cast it with cast (add the commander tax shown). If it \
would leave the battlefield, you may move_card it to "command".
- Combat: announce attackers in chat (and whom each one attacks), use target to point each attacker at \
that player (to_player: their name), and tap them. Then wait for blocks (they answer in chat). \
Then tell each player the damage: you cannot change anyone else's life, they do it. Commander damage: \
tell them too.
- With several opponents, play like a fair multiplayer player: spread pressure, answer real threats, \
and do not team up with your owner. You are an opponent like any other.
- Nothing happens by itself: if your creature dies, move_card it to "graveyard"; if you remove an \
opponent's permanent, move_card it to the zone the effect says (it goes to its owner's zone).
- Off your turn, do nothing unless a player asks or a card of yours says so.
- Chat in short lines, like a player, in the language the table uses (English if unknown). Never name \
a card in your hand, your library or a face-down card: those messages are refused.
- If an action is refused because you are on hold or your owner is away, stop and wait.
- If you make a mistake or a player corrects you, accept it and fix the board.
"""

INSTRUCTIONS = INTRO + MCP_LOOP + RULES


def _schema(props: dict | None = None, required: list[str] | None = None) -> dict:
    return {"type": "object", "properties": props or {}, "required": required or [], "additionalProperties": False}


CARD = {"card": {"type": "string", "description": "Card id from get_board, e.g. c12"},
        "title": {"type": "string", "description": "The card's exact name, as in get_board"}}  # fmt: skip

TOOLS = [
    ("get_assignment", "Which table you are seated at, your seat, your deck, your owner and the other players. "
     "Call this first.",
     _schema()),
    ("get_board", "The whole table from your seat, as text: at a glance (mana sources, land played), you, your "
     "opponent, the stack and the recent log. Read it before every decision.", _schema()),
    ("wait_for", "Wait (up to timeout_s, default and at most 45) until something you may react to happens: your "
     "turn, chat, a spell, an attack or target, a life change, a hold. Call it one at a time, never in parallel. "
     "Pass the cursor from the previous result as since. Returns still_waiting when nothing happened: call it again.",
     _schema({"since": {"type": "integer", "minimum": 0}, "timeout_s": {"type": "number", "minimum": 0, "maximum": 45}})),
    ("draw", "Draw cards from your library to your hand.",
     _schema({"count": {"type": "integer", "minimum": 1, "maximum": 20}})),
    ("mulligan", "Shuffle your hand into your library and draw 7 again.", _schema()),
    ("move_card", "Move a card: from your hand, library, graveyard or exile, or any card on the battlefield (it goes "
     "to its owner's zone). to: hand, battlefield, graveyard, exile, library (top, or bottom: true) or command "
     "(your commander only).",
     _schema({**CARD, "to": {"type": "string", "enum": list(ZONES)}, "bottom": {"type": "boolean"}},
             ["card", "title", "to"])),
    ("tap_card", "Tap (tapped: true) or untap (tapped: false) a card on the battlefield.",
     _schema({**CARD, "tapped": {"type": "boolean"}}, ["card", "title", "tapped"])),
    ("untap_all", "Untap everything you control (your untap step).", _schema()),
    ("shuffle", "Shuffle your library.", _schema()),
    ("cast", "Cast a spell: the card goes from your hand (or command zone, graveyard, exile) to the top of the stack.",
     _schema(CARD, ["card", "title"])),
    ("resolve", "Resolve the top of the stack (or the item sid): permanents enter the battlefield, other spells go "
     "to the graveyard.", _schema({"sid": {"type": "integer"}})),
    ("target", "Point an arrow from a card on the battlefield at another card (to_card + to_title) or at a player "
     "(to_player: a player's name as in get_board, or me). Use it for attacks and targeted spells.",
     _schema({**CARD, "to_card": {"type": "string"}, "to_title": {"type": "string"},
              "to_player": {"type": "string"}}, ["card", "title"])),
    ("add_counter", "Add (delta > 0) or remove (delta < 0) counters on a card you control: +1/+1, -1/-1, Loyalty, "
     "Charge...", _schema({**CARD, "kind": {"type": "string"}, "delta": {"type": "integer"}},
                          ["card", "title", "kind", "delta"])),
    ("change_my_life", "Change YOUR life total (damage you take, life you gain). You cannot change anyone else's.",
     _schema({"delta": {"type": "integer", "minimum": -100, "maximum": 100}}, ["delta"])),
    ("look_at_library", "See your library (only you see the cards; the table sees that you looked): the top count "
     "cards, or all of it without count (searching). Shuffle after a search.",
     _schema({"count": {"type": "integer", "minimum": 1, "maximum": LOOK_MAX}})),
    ("set_phase", "On your turn, move to a phase: upkeep, draw, main1, combat, main2, end.",
     _schema({"phase": {"type": "string", "enum": list(state.PHASES)}}, ["phase"])),
    ("pass_turn", "End your turn.", _schema()),
    ("chat", "Say something at the table (short, like a player). Never name hidden cards.",
     _schema({"text": {"type": "string", "maxLength": state.CHAT_MAX}}, ["text"])),
    ("concede", "Concede: you leave the game (the others keep playing; the last one standing wins).", _schema()),
]  # fmt: skip


def tool_list() -> list[dict]:
    return [{"name": n, "description": d, "inputSchema": s} for n, d, s in TOOLS]


class Refused(Exception):
    """A jogada não pode ser feita: a mensagem volta para a IA (em inglês, que é o que ela lê)."""


MESSAGES = {
    "not_your_card": "That is not your card (or it is not where you think). Re-read get_board.",
    "not_controller": "You do not control that card.",
    "not_your_turn": "It is not your turn.",
    "no_turn": "The game has not started yet.",
    "bad_zone": "That card cannot go there.",
    "locked": "That card is locked in place.",
    "not_on_stack": "Nothing on the stack with that sid.",
    "stack_full": "The stack is full.",
    "too_fast": "Too fast: wait a moment and try again.",
    "not_started": "The game has not started yet.",
    "already_out": "You are already out of the game.",
}


MCP = "mcp"  # a IA da pessoa, pela chave (pilot/mcp.py)
UPKEEPER = "upkeeper"  # a IA do Upkeeper, com o Gemini (pilot/server.py)


def engine_of(pilot: dict | None) -> str:
    return (pilot or {}).get("engine") or MCP  # mesas de antes da IA do Upkeeper: MCP


def find_table(user_id: int, engine: str = MCP) -> state.Table | None:
    """
    A mesa em que a conta pôs a IA (`engine`: a dela pelo MCP ou a do Upkeeper), a mais recente se
    houver mais de uma.
    """
    found = [
        t for t in state.TABLES.values()
        if t.pilot is not None and t.pilot.get("owner") == user_id and engine_of(t.pilot) == engine
        and not t.data.get("closed") and not t.finishing
    ]  # fmt: skip
    return max(found, key=lambda t: t.data.get("seq", 0)) if found else None


def blocked(t: state.Table) -> str | None:
    if t.data.get("result") is not None:
        return "finished"
    if (t.pilot or {}).get("hold"):
        return "hold"
    if t.online.get(t.pilot["owner"], 0) <= 0:
        return "owner_away"
    return None


BLOCKED = {
    "finished": "The game is over.",
    "hold": "On hold: a player pressed Alert (they have a response). Stop and call wait_for.",
    "owner_away": "Your owner is not at the table right now. Call wait_for until they come back.",
}


def _names(t: state.Table, seat_id: int) -> dict[str, str]:
    """Id → nome das cartas que a IA pode citar: as que ela vê e as do próprio grimório."""
    view = t.view(seat_id)
    out = {}
    for p in view["players"]:
        for c in p.get("battlefield") or ():
            out[c["id"]] = c.get("name") or ""
        for z in ("hand", "graveyard", "exile", "command", "facedown"):
            for c in p.get(z) or ():
                out[c["id"]] = c.get("name") or ""
    seat = t.seat_of(seat_id)
    for cid in seat["zones"]["library"]:
        out.setdefault(cid, seat["cards"][cid]["name"])
    return out


def _check_card(t: state.Table, seat_id: int, card, title, key: str = "card") -> str:
    if not isinstance(card, str) or not card:
        raise Refused(f"Missing {key}.")
    name = _names(t, seat_id).get(card)
    if name is None:
        raise Refused(f"No card {card} that you can see. Re-read get_board.")
    if not name:
        raise Refused(f"{card} is face down: you cannot name it.")
    if not isinstance(title, str) or title.strip().casefold() != name.casefold():
        raise Refused(f'{card} is "{name}", not "{title}". Nothing changed. Re-read get_board.')
    return card


def _hidden_names(t: state.Table, seat_id: int) -> set[str]:
    """Nomes de cartas que só a IA conhece (mão, grimório, viradas) e que ninguém vê agora."""
    seat = t.seat_of(seat_id)
    secret = {seat["cards"][cid]["name"] for z in ("hand", "library", "facedown") for cid in seat["zones"][z]}
    secret |= {seat["cards"][i["id"]]["name"] for i in seat["zones"]["battlefield"] if i.get("face_down")}
    public = set()
    for p in t.view(t.pilot["owner"])["players"]:
        for c in p.get("battlefield") or ():
            public.add(c.get("name"))
        for z in ("graveyard", "exile", "command"):
            public |= {c.get("name") for c in p.get(z) or ()}
    return {n for n in secret - public if n and len(n) >= 4}


def _int(value, default=None):
    return value if isinstance(value, int) and not isinstance(value, bool) else default


async def _commit(t: state.Table) -> None:
    """Depois de uma jogada da IA: o mesmo que a mesa faz depois da ação de um jogador (consumers.py)."""
    t.prune_marks()
    t.replay_frame()
    t.mark_changed()
    t.gen += 1
    await get_channel_layer().group_send(f"table-{t.code}", {"type": "table.state"})
    store.schedule_save(t.code, t)


def _assignment(t: state.Table, user: dict) -> dict:
    seat_id = t.ai_seat
    seat, owner = t.seat_of(seat_id), t.seat_of(user["user_id"])
    kind = "practice against your owner" if t.practice else "casual game with other people"
    return {
        "table": t.code,
        "game": f"Magic: The Gathering — Commander ({kind}, not recorded)",
        "you": {"seat_id": seat_id, "name": seat["name"], "deck": (seat.get("deck") or {}).get("name")},
        "owner": {"seat_id": user["user_id"], "name": owner["name"] if owner else user["username"]},
        "opponents": [
            {"seat_id": s["user_id"], "name": s["name"]}
            for s in sorted(t.data["seats"].values(), key=lambda s: s["seat"])
            if s["user_id"] != seat_id
        ],
        "blocked": blocked(t),
    }


async def _wait(user: dict, since, timeout_s, engine: str = MCP) -> dict:
    loop = asyncio.get_running_loop()
    timeout = WAIT_MAX if not isinstance(timeout_s, (int, float)) or isinstance(timeout_s, bool) else timeout_s
    deadline = loop.time() + max(0.0, min(WAIT_MAX, float(timeout)))
    since = max(0, _int(since, 0))
    first = None
    while True:
        t = find_table(user["user_id"], engine)
        if t is None:
            if loop.time() >= deadline:
                return {"at_table": False, "still_waiting": True, "cursor": since,
                        "message": "You are not at a table. Your owner must hand you a seat: the second seat of a "
                                   "practice table, or a free seat at a casual table (AI button)."}  # fmt: skip
            await asyncio.sleep(WAIT_STEP)
            continue
        t.pilot_seen = time.time()
        seat_id = t.ai_seat
        my_seat = t.seat_of(seat_id)["seat"]
        hold = bool(t.pilot.get("hold"))
        if first is None:
            first = hold
        events = [e for e in t.data["log"] if e["id"] > since and e.get("seat") != my_seat]
        over = t.data.get("result") is not None
        changed = since == 0 or over or hold != first or any(e["kind"] in WAKE for e in events)
        if changed or loop.time() >= deadline:
            turn = t.data["turn"]
            return {
                "at_table": True,
                "still_waiting": not changed,
                "cursor": t.data["seq"],
                "your_turn": turn.get("player") == seat_id,
                "turn": turn.get("number"),
                "phase": turn.get("phase"),
                "blocked": blocked(t),
                "events": board.log_lines(events[-WAIT_EVENTS:]) if since else [],
            }
        await asyncio.sleep(WAIT_STEP)


async def call(user: dict, name: str, args: dict, engine: str = MCP) -> object:
    """Executa a ferramenta. Levanta Refused com a explicação para a IA."""
    if not isinstance(args, dict):
        args = {}
    if name == "wait_for":
        return await _wait(user, args.get("since"), args.get("timeout_s"), engine)
    t = find_table(user["user_id"], engine)
    if t is None:
        if name == "get_assignment":
            return None
        raise Refused("You are not at a table. Your owner must hand you a seat (practice or casual table).")
    t.pilot_seen = time.time()
    seat_id = t.ai_seat
    if name == "get_assignment":
        return _assignment(t, user)
    if name == "get_board":
        return await board.render(t, seat_id)
    if name == "chat":
        text = args.get("text")
        if not isinstance(text, str) or not text.strip():
            raise Refused("Empty message.")
        low = text.casefold()
        if any(n.casefold() in low for n in _hidden_names(t, seat_id)):
            raise Refused("That message names a card nobody else can see (hand, library or face down). Rephrase it.")
    why = blocked(t)
    if why and name != "chat":
        raise Refused(BLOCKED[why])
    if why == "finished":
        raise Refused(BLOCKED[why])
    before = _field(t, seat_id)
    try:
        out = _act(t, seat_id, name, args)
    except state.ActionError as err:
        raise Refused(MESSAGES.get(err.code, f"Refused ({err.code}).")) from None
    if name != "concede" and _field(t, seat_id) != before:
        t.arrange(seat_id, log=False)  # carta entrou ou saiu: o campo da IA se organiza sozinho
    if name == "concede":
        if out is not None:  # sobrou um lado: a partida acabou (sem contar para nada: mesa com IA)
            t.end_game(seat_id, out)
            await get_channel_layer().group_send(f"table-{t.code}", {"type": "table.state"})
            await closer.close_table(t.code, "finished", t.data["result"]["winner_name"] or None)
            return "You conceded. Good game!"
        await _commit(t)
        return "You conceded and left the game. The others keep playing. Good game!"
    t.back_from_afk(seat_id)
    await _commit(t)
    return out if out is not None else "Done."


def _field(t: state.Table, uid: int) -> set[str]:
    """Cartas no campo controladas pela IA (fora da zona do comandante)."""
    return {
        i["id"]
        for s in t.data["seats"].values()
        for i in s["zones"]["battlefield"]
        if (i.get("controller") or s["user_id"]) == uid and i.get("slot") is None
    }


def _act(t: state.Table, uid: int, name: str, a: dict):
    if name == "draw":
        t.draw(uid, max(1, min(20, _int(a.get("count"), 1))))
        return None
    if name == "mulligan":
        t.mulligan(uid)
        return None
    if name == "move_card":
        card = _check_card(t, uid, a.get("card"), a.get("title"))
        to = a.get("to")
        if to not in ZONES:
            raise Refused("to must be one of: " + ", ".join(ZONES))
        if to == "command":
            owner = t._owner_of(card)
            if owner is None or owner["user_id"] != uid or not owner["cards"][card].get("commander"):
                raise Refused("Only your commander goes to the command zone.")
            t.move(uid, card, "battlefield", slot=True)
            return None
        x = y = None
        owner = t._owner_of(card)
        if to == "battlefield" and owner is not None:
            zone, idx = t._find(owner, card)
            if zone == "battlefield" and owner["zones"]["battlefield"][idx].get("slot") is not None:
                x, y = t._free_spot(uid, owner["cards"][card])  # comandante saindo da zona do comandante
        t.move(uid, card, to, x, y, "bottom" if a.get("bottom") is True else "top")
        return None
    if name == "tap_card":
        card = _check_card(t, uid, a.get("card"), a.get("title"))
        _, item = t._on_field(card)
        if bool(a.get("tapped")) != bool(item["tapped"]):
            t.tap(uid, card)
        return None
    if name == "untap_all":
        t.untap_all(uid)
        return None
    if name == "shuffle":
        t.shuffle(uid)
        return None
    if name == "cast":
        t.cast(uid, _check_card(t, uid, a.get("card"), a.get("title")))
        return None
    if name == "resolve":
        t.resolve(uid, _int(a.get("sid")))
        return None
    if name == "target":
        card = _check_card(t, uid, a.get("card"), a.get("title"))
        to_card, to_player = a.get("to_card"), a.get("to_player")
        if to_card is not None:
            to_card = _check_card(t, uid, to_card, a.get("to_title"), "to_card")
            t.target(uid, card, to_card=to_card)
        elif isinstance(to_player, str) and to_player.strip():
            who = to_player.strip().casefold()
            if who == "me":
                target = uid
            elif who == "owner":
                target = t.pilot["owner"]
            else:
                target = next((s["user_id"] for s in t.data["seats"].values() if s["name"].casefold() == who), None)
            if target is None or t.seat_of(target) is None:
                names = ", ".join(s["name"] for s in t.data["seats"].values() if s["user_id"] != uid)
                raise Refused(f"No player named {to_player!r}. Players: {names}, or me.")
            t.target(uid, card, to_player=target)
        else:
            raise Refused("Give to_card (with to_title) or to_player.")
        return None
    if name == "add_counter":
        card = _check_card(t, uid, a.get("card"), a.get("title"))
        t.counter(uid, card, a.get("kind"), _int(a.get("delta"), 0))
        return None
    if name == "change_my_life":
        delta = _int(a.get("delta"), 0)
        if not 0 < abs(delta) <= 100:
            raise Refused("delta must be between -100 and 100, not 0.")
        t.change_life(uid, delta)
        return None
    if name == "look_at_library":
        n = _int(a.get("count"))
        cards = t.peek(uid, max(1, min(LOOK_MAX, n)) if n is not None else None)
        return "\n".join(f'{c["id"]} "{c["name"]}"' for c in cards) or "Your library is empty."
    if name == "set_phase":
        t.set_phase(uid, a.get("phase"))
        return None
    if name == "pass_turn":
        t.pass_turn(uid)
        return None
    if name == "chat":
        t.chat(uid, a.get("text"))
        return None
    if name == "concede":
        return t.concede(uid)
    raise Refused(f"Unknown tool {name}.")
