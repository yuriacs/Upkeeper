"""
Cubos: ler a lista colada (ou baixada do CubeCobra), achar as cartas (banco local e Scryfall, como na
importação de decks) e montar a "foto" das cartas que o draft usa. E o deck do draft para a mesa.
"""

import re
import urllib.error
import urllib.request

from decks.models import Card
from pools.services.decklist import DecklistError, ParsedLine
from pools.services.import_deck import resolve_cards

MIN_CARDS = 45
MAX_CARDS = 1080
# Seções que não são do cubo (CubeCobra exporta "# maybeboard" no fim)
SKIP_SECTIONS = re.compile(r"^(#|//)?\s*(maybe|maybeboard|sideboard|considering)\b", re.I)
LINE_RE = re.compile(r"^(?:(?P<qty>\d{1,2})x?\s+)?(?P<name>.+?)(?:\s+\((?P<set>[A-Za-z0-9]{2,6})\)(?:\s+\S+)?)?(?:\s+\*F\*)?$")
CUBECOBRA_RE = re.compile(r"^(?:https?://)?(?:www\.)?cubecobra\.com/cube/(?:overview|list|playtest|about|analysis)/(?P<id>[A-Za-z0-9_-]{1,64})")
CUBECOBRA_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
BASICS = {"W": "Plains", "U": "Island", "B": "Swamp", "R": "Mountain", "G": "Forest", "C": "Wastes"}


def parse_cube(text: str) -> list[ParsedLine]:
    """Lista de cartas do cubo: uma por linha, com quantidade opcional ("2 Island", "1x Sol Ring")."""
    if not isinstance(text, str):
        raise DecklistError("The list is empty.")
    parsed: list[ParsedLine] = []
    bad: list[str] = []
    for i, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line:
            continue
        if SKIP_SECTIONS.match(line):
            break
        if line.startswith(("#", "//")):
            continue
        m = LINE_RE.match(line)
        if not m or not m.group("name").strip():
            bad.append(f"Line {i}: {line}")
            continue
        qty = max(1, min(int(m.group("qty") or 1), 20))
        parsed.append(ParsedLine(line_no=i, quantity=qty, name=m.group("name").strip(), set_code=None,
                                 collector_number=None, is_commander=False))
    if bad:
        raise DecklistError("Some lines could not be read.", bad[:20])
    total = sum(p.quantity for p in parsed)
    if total < MIN_CARDS:
        raise DecklistError(f"A cube needs at least {MIN_CARDS} cards.")
    if total > MAX_CARDS:
        raise DecklistError(f"A cube has at most {MAX_CARDS} cards.")
    return parsed


def cubecobra_id(value: str) -> str | None:
    """Id do cubo a partir do link do CubeCobra (ou do id puro)."""
    value = (value or "").strip()
    m = CUBECOBRA_RE.match(value)
    if m:
        return m.group("id")
    return value if CUBECOBRA_ID_RE.match(value) else None


def fetch_cubecobra(cube_id: str) -> str:
    """A lista do cubo em texto (exportação do CubeCobra). Só o id do cubo vai para lá."""
    url = f"https://cubecobra.com/cube/download/plaintext/{cube_id}"
    req = urllib.request.Request(url, headers={"User-Agent": "Upkeeper/1.0 (cube import)", "Accept": "text/plain"})
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            if "text/plain" not in res.headers.get("Content-Type", ""):
                raise DecklistError("Cube not found on CubeCobra.")
            return res.read(400_000).decode("utf-8", "replace")
    except urllib.error.HTTPError as err:
        raise DecklistError("Cube not found on CubeCobra.") from err
    except (urllib.error.URLError, TimeoutError) as err:
        raise DecklistError("CubeCobra did not answer. Try again in a moment.") from err


def resolve_cube(lines: list[ParsedLine], *, fetch=None) -> list[int]:
    """Ids das cartas (uma entrada por cópia). Levanta DecklistError com as que não foram achadas."""
    pairs = resolve_cards(lines, **({"fetch": fetch} if fetch else {}))
    return [card.pk for line, card in pairs for _ in range(line.quantity)]


def can_command(card: Card) -> bool:
    front = (card.type_line or "").split(" // ")[0]
    if "Legendary" in front and "Creature" in front:
        return True
    return "can be your commander" in (card.oracle_text or "")


def snapshot(card: Card) -> dict:
    """O que o draft mostra de cada carta (sem ir ao banco durante o draft)."""
    return {
        "id": card.pk,
        "name": card.name,
        "image": card.image_normal,
        "back": card.image_back or "",
        "type": card.type_line,
        "mana": card.mana_cost,
        "cmc": float(card.cmc or 0),
        "colors": card.colors,
        "cmd": can_command(card),
    }


def cube_snapshot(ids: list[int]) -> list[dict]:
    cards = {c.pk: c for c in Card.objects.filter(pk__in=set(ids))}
    return [snapshot(cards[i]) for i in ids if i in cards]


def basic_cards(colors) -> dict[str, Card]:
    """Uma impressão de cada terreno básico pedido (do banco; o que faltar vem do Scryfall)."""
    from decks.services.scryfall import fetch_cards

    names = [BASICS[c] for c in colors if c in BASICS]
    found: dict[str, Card] = {}
    for card in Card.objects.filter(name__in=names).exclude(image_normal="").order_by("pk"):
        found.setdefault(card.name, card)
    missing = [n for n in names if n not in found]
    if missing:
        got = fetch_cards([{"name": n} for n in missing])
        for i, card in got.items():
            found[missing[i]] = card
    return {c: found[BASICS[c]] for c in colors if BASICS.get(c) in found}


def draft_deck(code: str, user_id: int):
    """
    Deck que o jogador montou no draft, no formato da mesa (meta, linhas) — ou None. O deck
    clássico começa com 20 de vida; o de Commander, com 40 (o da mesa).
    """
    from tables.store import _card_row

    from .models import Draft

    draft = Draft.objects.filter(code=code).first()
    if draft is None:
        return None
    data = draft.data
    deck = (data.get("decks") or {}).get(str(user_id))
    if not deck or not deck.get("main"):
        return None
    pool = data.get("cards") or []
    ids = [pool[i]["id"] for i in deck["main"] if 0 <= i < len(pool)]
    cmd_ids = {pool[i]["id"] for i in deck.get("commanders") or [] if 0 <= i < len(pool)}
    cards = {c.pk: c for c in Card.objects.filter(pk__in=set(ids))}
    counts: dict[tuple[int, bool], int] = {}
    for cid in ids:
        if cid in cards:
            key = (cid, cid in cmd_ids)
            counts[key] = counts.get(key, 0) + 1
    rows = [_card_row(cards[cid], quantity=n, is_commander=is_cmd) for (cid, is_cmd), n in counts.items()]
    basics = {c: n for c, n in (deck.get("basics") or {}).items() if isinstance(n, int) and n > 0}
    for color, card in basic_cards(list(basics)).items():
        rows.append(_card_row(card, quantity=basics[color]))
    classic = (data.get("cube") or {}).get("kind") != "commander"
    meta = {"kind": "draft", "ref": f"{code}:{user_id}", "name": deck.get("name") or (data.get("cube") or {}).get("name", "Draft")}
    if classic:
        meta["life"] = 20
    return meta, rows
