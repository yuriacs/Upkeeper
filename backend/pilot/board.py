"""
A mesa em texto, do lugar da IA (get_board): o que um oponente de carne e osso veria, nem mais.

Monta em cima de Table.view(lugar da IA), que já esconde a mão e o grimório do dono e as cartas
viradas para baixo. O texto das cartas (custo, tipo, regras) vem do catálogo (decks.Card), com um
cache na memória: a mesa guarda só o nome, a imagem e os campos que ela usa.
"""

from channels.db import database_sync_to_async

from tables import state

_texts: dict[str, dict] = {}
TEXTS_MAX = 6000
LOG_LINES = 15


def _load_texts(names: list[str]) -> dict[str, dict]:
    from decks.models import Card

    out: dict[str, dict] = {}
    for row in Card.objects.filter(name__in=names).values("name", "mana_cost", "type_line", "oracle_text"):
        out.setdefault(row["name"], {"cost": row["mana_cost"], "type": row["type_line"], "text": row["oracle_text"]})
    return out


async def card_texts(names) -> dict[str, dict]:
    """Custo, tipo e texto de cada nome (os que o catálogo conhece). Fichas e cartas de fora ficam sem."""
    missing = sorted({n for n in names if n and n not in _texts})
    if missing:
        found = await database_sync_to_async(_load_texts)(missing)
        if len(_texts) + len(missing) > TEXTS_MAX:
            _texts.clear()
        for name in missing:
            _texts[name] = found.get(name) or {}
    return {n: _texts.get(n) or {} for n in names if n}


def visible_names(view: dict) -> set[str]:
    names = set()
    for p in view["players"]:
        for c in p.get("battlefield") or ():
            names.add(c.get("name"))
        for z in ("hand", "graveyard", "exile", "command", "facedown"):
            for c in p.get(z) or ():
                names.add(c.get("name"))
    for e in view.get("stack") or ():
        names.add(e.get("name"))
    names.discard(None)
    names.discard("")
    return names


def _oneline(text: str) -> str:
    return " / ".join(line.strip() for line in (text or "").splitlines() if line.strip())


def card_line(c: dict, texts: dict, full: bool = True) -> str:
    """`c12 "Sol Ring" {1} Artifact — {T}: Add {C}{C}.` (+ estado, no campo)."""
    if not c.get("name"):
        return f"{c['id']} (face-down card)"
    info = texts.get(c["name"]) or {}
    bits = [f'{c["id"]} "{c["name"]}"']
    if info.get("cost"):
        bits.append(info["cost"])
    if info.get("type"):
        bits.append(info["type"])
    elif c.get("token"):
        bits.append("Token")
    line = " ".join(bits)
    if full and info.get("text"):
        line += " — " + _oneline(info["text"])
    return line


def _field_state(c: dict, names: dict) -> str:
    tags = []
    if c.get("tapped"):
        tags.append("TAPPED")
    stats = c.get("stats")
    if stats:
        tags.append(f"{stats.get('p')}/{stats.get('t')}")
    for kind, n in (c.get("counters") or {}).items():
        tags.append(f"{n} {kind}")
    if c.get("token"):
        tags.append("token")
    if c.get("face_down"):
        tags.append("face down")
    host = c.get("attached_to")
    if host:
        tags.append(f"attached to {names.get(host, host)}")
    if c.get("note"):
        tags.append(f"note: {c['note']}")
    return f" [{', '.join(tags)}]" if tags else ""


def _log_line(e: dict) -> str:
    who = e.get("who") or "?"
    kind = e.get("kind")
    if kind == "chat":
        return f'{who} says: "{e.get("text")}"'
    if kind == "spectator_chat":
        return f'(spectator) {who} says: "{e.get("text")}"'
    if kind == "turn":
        return f"Turn {e.get('n')}: {e.get('next')}'s turn"
    if kind == "move":
        card = e.get("card") or "a card"
        owner = f" ({e['owner']}'s)" if e.get("owner") else ""
        return f"{who} moved {card}{owner} {e.get('frm')} → {e.get('to')}"
    if kind == "draw":
        return f"{who} drew {e.get('n')}"
    if kind == "joined":
        return f"{who} sat down"
    if kind == "deck":
        return f"{who} loaded the deck {e.get('deck')} ({e.get('n')} cards)"
    if kind == "mulligan":
        return f"{who} took a mulligan (drew {e.get('n')})"
    if kind in ("tap", "untap"):
        return f"{who} {kind}ped {e.get('card') or 'a face-down card'}"
    if kind == "cast":
        return f"{who} cast {e.get('card')} (on the stack)"
    if kind == "resolve":
        return f"{who} resolved {e.get('card') or e.get('text') or 'the top of the stack'}"
    if kind == "life":
        return f"{who}: life {e.get('frm')} → {e.get('to')}"
    if kind == "signal":
        return f"{who}: {'ALERT — wait, I have a response' if e.get('what') == 'alert' else 'OK, no response'}"
    bits = [f"{who}: {kind}"]
    for key in ("card", "n", "to", "text", "what", "deck", "counter"):
        if e.get(key) not in (None, ""):
            bits.append(f"{key}={e[key]}")
    return " ".join(bits)


def log_lines(entries: list[dict]) -> list[str]:
    return [_log_line(e) for e in entries]


def _mana_sources(table: state.Table, seat_id: int) -> tuple[list[str], int]:
    """Cartas desviradas que geram mana (com as cores) e quantas são, do campo da IA."""
    seat = table.seat_of(seat_id)
    out = []
    for item in seat["zones"]["battlefield"]:
        if item["tapped"] or item.get("slot") is not None or item.get("controller") not in (None, seat_id):
            continue
        mana = state._mana_value(seat["cards"].get(item["id"]), item)
        if mana:
            out.append(f'{item["id"]} {seat["cards"][item["id"]]["name"]} ({mana})')
    return out, len(out)


async def render(table: state.Table, seat_id: int) -> str:
    view = table.view(seat_id)
    texts = await card_texts(visible_names(view))
    turn = view["turn"]
    players = view["players"]
    me = next(p for p in players if p["id"] == seat_id)
    names = {c["id"]: c.get("name") or "face-down card" for p in players for c in p.get("battlefield") or ()}
    active = next((p for p in players if p["id"] == turn.get("player")), None)
    kind = "practice game against your owner" if table.practice else "casual game"
    lines = [f"TABLE {view['code']} — {kind}, Commander (start at {state.STARTING_LIFE} life)."]
    if active is None:
        lines.append("The game has not started: nobody has taken the first turn yet (mulligans happen now).")
    else:
        whose = "YOUR TURN" if active["id"] == seat_id else f"{active['name']}'s turn"
        lines.append(f"Turn {turn['number']}: {whose}, phase {turn.get('phase') or '?'}.")
    pilot = table.pilot or {}
    if pilot.get("hold"):
        lines.append("ON HOLD: a player pressed Alert. Do nothing until they act again.")

    # --- num relance
    sources, n_sources = _mana_sources(table, seat_id)
    land = (turn.get("lands") or {}).get(str(seat_id), 0)
    lines += ["", "== AT A GLANCE =="]
    lines.append(f"Untapped mana sources: {n_sources}" + (f" — {', '.join(sources)}" if sources else ""))
    pool = me.get("mana") or {}
    if pool:
        lines.append("Floating mana: " + ", ".join(f"{n}×{c}" for c, n in pool.items()))
    if active is not None and active["id"] == seat_id:
        lines.append(f"Land played this turn: {'yes' if land else 'no'}.")
    if view.get("stack"):
        lines.append(f"The stack has {len(view['stack'])} item(s): see STACK below.")

    owner_id = (table.pilot or {}).get("owner")
    for p in sorted(players, key=lambda p: (p["id"] != seat_id, p.get("seat") or 0)):
        mine = p["id"] == seat_id
        title = "YOU" if mine else ("OPPONENT (your owner)" if p["id"] == owner_id else "OPPONENT")
        extra = [f"life {p['life']}"]
        if p.get("poison"):
            extra.append(f"poison {p['poison']}")
        for src, n in (p.get("cmd_damage") or {}).items():
            src_name = next((q["name"] for q in players if str(q["id"]) == str(src)), src)
            extra.append(f"{n} commander damage from {src_name}")
        lines += ["", f"== {title}: {p['name']} ({', '.join(extra)}) =="]
        if not p.get("deck"):
            lines.append("No deck loaded yet.")
            continue
        field = p.get("battlefield") or []
        cmd_zone = [c for c in field if c.get("slot") is not None]
        board = [c for c in field if c.get("slot") is None]
        tax = p.get("tax") or {}
        if cmd_zone:
            lines.append("Command zone:")
            for c in cmd_zone:
                t = tax.get(c["id"], 0)
                lines.append(f"  - {card_line(c, texts)}" + (f" [commander tax +{t}]" if t else ""))
        lines.append(f"Battlefield ({len(board)}):" if board else "Battlefield: empty")
        for c in sorted(board, key=lambda c: (c.get("y", 0), c.get("x", 0))):
            lines.append(f"  - {card_line(c, texts, full=True)}{_field_state(c, names)}")
        if mine:
            hand = p.get("hand") or []
            lines.append(f"Your hand ({len(hand)}):" if hand else "Your hand: empty")
            for c in hand:
                lines.append(f"  - {card_line(c, texts)}")
        else:
            lines.append(f"Hand: {p['counts']['hand']} cards (hidden)")
        lines.append(f"Library: {p['counts']['library']} cards")
        for z, label in (("graveyard", "Graveyard"), ("exile", "Exile")):
            cards = p.get(z) or []
            if cards:
                lines.append(f"{label} ({len(cards)}): " + "; ".join(card_line(c, texts, full=False) for c in cards))
        for pile in p.get("piles") or ():
            cards = pile.get("cards")
            shown = "; ".join(card_line(c, texts, full=False) for c in cards) if cards else f"{pile['n']} cards"
            lines.append(f'Pile "{pile["label"]}" ({"face up" if pile["open"] else "face down"}): {shown}')
    if view.get("stack"):
        lines += ["", "== STACK (top first) =="]
        for e in reversed(view["stack"]):
            owner = next((q["name"] for q in players if q["id"] == e["owner"]), "?")
            what = f'ability: {e.get("text")}' if e.get("ability") else f'"{e["name"]}"'
            lines.append(f"  - sid {e['sid']}: {what} (by {owner})")
    lines += ["", "== RECENT LOG =="] + [f"  {line}" for line in log_lines(view["log"][-LOG_LINES:])]
    return "\n".join(lines)
