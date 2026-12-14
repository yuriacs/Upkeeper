"""
Pré-release (selado): cada inscrito ganha 6 pacotes de uma coleção e uma carta promocional (rara ou
mítica foil), sorteados aqui no servidor e guardados (SealedPool), para ninguém sortear de novo.
O deck é montado com essas cartas e terrenos básicos à vontade (mínimo de 40) e entra sozinho na
mesa da partida, com 20 de vida.

As cartas vêm do Scryfall (todas as impressões da coleção que saem em booster); a lista da coleção
fica em cache por um dia. A montagem do pacote é a mesma da página de abrir boosters
(frontend/src/lib/packs.ts): play booster a partir de Karlov Manor, draft booster antes.
"""

import random
import time
import urllib.error
import urllib.parse

from django.core.cache import cache

from decks.services.http import fetch_json

SCRYFALL = "https://api.scryfall.com"
PACKS = 6
DECK_MIN = 40
MAX_BASICS = 40
SET_TYPES = {"core", "expansion", "masters", "draft_innovation", "funny"}
PLAY_BOOSTER_FROM = "2024-02-09"
BASICS = {"W": "Plains", "U": "Island", "B": "Swamp", "R": "Mountain", "G": "Forest"}
CACHE_SECONDS = 24 * 3600
VARIANT_CHANCE = {"common": 0.03, "uncommon": 0.05, "rare": 0.12, "mythic": 0.2}
RARITIES = ("common", "uncommon", "rare", "mythic")


class SealedError(Exception):
    """Coleção inválida ou o Scryfall não respondeu."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _get(url: str):
    try:
        return fetch_json(url, timeout=30)
    except urllib.error.HTTPError as err:
        if err.code == 404:
            return None
        raise SealedError("scryfall") from err
    except (urllib.error.URLError, TimeoutError, ValueError) as err:
        raise SealedError("scryfall") from err


def set_info(code: str, fetch=None) -> dict:
    """Nome, ícone, data e tipo de booster de uma coleção com booster. SealedError("bad_set") se não serve."""
    fetch = fetch or _get
    code = (code or "").strip().lower()
    if not code.isalnum() or len(code) > 8:
        raise SealedError("bad_set")
    key = f"sealed-set-info:{code}"
    hit = cache.get(key)
    if hit:
        return hit
    data = fetch(f"{SCRYFALL}/sets/{urllib.parse.quote(code)}")
    today = time.strftime("%Y-%m-%d")
    if (
        not data
        or data.get("set_type") not in SET_TYPES
        or data.get("digital")
        or (data.get("card_count") or 0) < 60
        or (data.get("released_at") or "9") > today
    ):
        raise SealedError("bad_set")
    released = data.get("released_at") or ""
    info = {
        "set": data["code"],
        "name": data.get("name") or data["code"].upper(),
        "icon": data.get("icon_svg_uri") or "",
        "released": released,
        "pack": "play" if released >= PLAY_BOOSTER_FROM else "draft",
    }
    cache.set(key, info, CACHE_SECONDS)
    return info


# ---- as cartas da coleção ---------------------------------------------------------------------


def _special(c: dict) -> str | None:
    fx = c.get("frame_effects") or []
    if "showcase" in fx:
        return "showcase"
    if "extendedart" in fx:
        return "extended"
    if c.get("border_color") == "borderless":
        return "borderless"
    if c.get("full_art") and not (c.get("type_line") or "").startswith("Basic Land"):
        return "fullart"
    return None


def _price(v) -> float | None:
    try:
        return float(v) if v else None
    except (TypeError, ValueError):
        return None


def _print(c: dict) -> dict | None:
    """Uma impressão, com o que a página mostra e o que a mesa usa (texto, força, lealdade)."""
    faces = c.get("card_faces") or []
    front = (c.get("image_uris") or (faces[0].get("image_uris") if faces else None) or {}).get("normal")
    if not front:
        return None
    back = None if c.get("image_uris") else ((faces[1].get("image_uris") or {}).get("normal") if len(faces) > 1 else None)
    rarity = c.get("rarity") if c.get("rarity") in RARITIES else "mythic"  # special/bonus contam como míticas
    finishes = c.get("finishes") or ["nonfoil"]
    first = faces[0] if faces else {}
    oracle = c.get("oracle_text")
    if oracle is None and faces:
        oracle = "\n//\n".join(f.get("oracle_text", "") for f in faces)
    prices = c.get("prices") or {}
    return {
        "id": c.get("id"),
        "name": c.get("name"),
        "rarity": rarity,
        "image": front,
        "back": back,
        "special": _special(c),
        "land": (c.get("type_line") or "").startswith("Basic Land"),
        "usd": _price(prices.get("usd")),
        "usd_foil": _price(prices.get("usd_foil")) or _price(prices.get("usd_etched")),
        "can_foil": "foil" in finishes or "etched" in finishes,
        "can_nonfoil": "nonfoil" in finishes,
        "type": c.get("type_line") or "",
        "mana": c.get("mana_cost") or first.get("mana_cost") or "",
        "cmc": float(c.get("cmc") or 0),
        "colors": c.get("colors") if c.get("colors") is not None else first.get("colors") or [],
        "power": c.get("power") or first.get("power") or "",
        "toughness": c.get("toughness") or first.get("toughness") or "",
        "loyalty": c.get("loyalty") or first.get("loyalty") or "",
        "oracle": oracle or "",
    }


def set_pool(code: str, fetch=None) -> dict:
    """As cartas da coleção que saem em booster, separadas por raridade (cache de um dia)."""
    fetch = fetch or _get
    key = f"sealed-set-pool:{code}"
    hit = cache.get(key)
    if hit:
        return hit
    q = urllib.parse.quote(f"e:{code} game:paper")
    url = f"{SCRYFALL}/cards/search?q={q}&unique=prints&order=set"
    raw: list[dict] = []
    while url:
        page = fetch(url)
        if not page:
            break
        raw.extend(page.get("data") or [])
        url = page.get("next_page") if page.get("has_more") else None
        if url:
            time.sleep(0.1)  # o Scryfall pede no máximo ~10 consultas por segundo
    fun = lambda c: "boosterfun" in (c.get("promo_types") or [])  # noqa: E731
    in_booster = [c for c in raw if c.get("booster") or fun(c)] if any(c.get("booster") for c in raw) else raw
    pool = {"common": [], "uncommon": [], "rare": [], "mythic": [], "lands": [], "variants": {r: [] for r in RARITIES}}
    seen = set()
    for c in in_booster:
        if c.get("digital"):
            continue
        p = _print(c)
        if p is None:
            continue
        if p["land"]:
            pool["lands"].append(p)
        elif p["special"] or fun(c):
            p["special"] = p["special"] or "showcase"
            pool["variants"][p["rarity"]].append(p)
        elif p["name"] not in seen:
            seen.add(p["name"])
            pool[p["rarity"]].append(p)
    if not (pool["common"] or pool["uncommon"] or pool["rare"]):
        raise SealedError("bad_set")
    cache.set(key, pool, CACHE_SECONDS)
    return pool


# ---- montar os pacotes -------------------------------------------------------------------------

FALLBACK = {
    "mythic": ("mythic", "rare", "uncommon", "common"),
    "rare": ("rare", "mythic", "uncommon", "common"),
    "uncommon": ("uncommon", "common", "rare"),
    "common": ("common", "uncommon", "rare"),
}


def _list(pool: dict, rarity: str) -> list[dict]:
    for r in FALLBACK[rarity]:
        if pool[r]:
            return pool[r]
    return pool["common"]


def _card(p: dict, foil: bool) -> dict:
    """A carta no kit do jogador (sem os campos que só servem para sortear)."""
    is_foil = (p["can_foil"] or not p["can_nonfoil"]) if foil else (not p["can_nonfoil"] and p["can_foil"])
    out = {k: v for k, v in p.items() if k not in ("usd_foil", "can_foil", "can_nonfoil")}
    out["foil"] = is_foil
    out["usd"] = (p["usd_foil"] or p["usd"]) if is_foil else (p["usd"] or p["usd_foil"])
    return out


def _pick(pool: dict, rarity: str, foil: bool, avoid: set, rng: random.Random) -> dict:
    options = _list(pool, rarity)
    variants = pool["variants"][rarity]
    if variants and rng.random() < VARIANT_CHANCE[rarity]:
        options = variants
    p = rng.choice(options)
    for _ in range(6):
        if p["name"] not in avoid or len(options) < 2:
            break
        p = rng.choice(options)
    avoid.add(p["name"])
    return _card(p, foil)


def _land(pool: dict, foil: bool, avoid: set, rng: random.Random) -> dict:
    if not pool["lands"]:
        return _pick(pool, "common", foil, avoid, rng)
    p = rng.choice(pool["lands"])
    card = _card(p, foil and p["can_foil"])
    card["special"] = None
    return card


def _rare_slot(pool: dict, rng: random.Random) -> str:
    if not pool["mythic"]:
        return "rare"
    if not pool["rare"]:
        return "mythic"
    return "mythic" if rng.random() < 1 / 7.4 else "rare"


def _wild(pool: dict, rng: random.Random) -> str:
    r = rng.random()
    if r < 0.04 and pool["mythic"]:
        return "mythic"
    if r < 0.16:
        return "rare"
    if r < 0.48:
        return "uncommon"
    return "common"


def build_pack(pool: dict, kind: str, rng: random.Random) -> list[dict]:
    """Um pacote, na ordem em que as cartas aparecem (comuns primeiro, a rara por último)."""
    avoid: set[str] = set()
    out = []
    if kind == "play":
        out += [_pick(pool, "common", False, avoid, rng) for _ in range(7)]
        out += [_pick(pool, "uncommon", False, avoid, rng) for _ in range(3)]
        out.append(_land(pool, rng.random() < 0.2, avoid, rng))
        out.append(_pick(pool, _wild(pool, rng), False, avoid, rng))
        out.append(_pick(pool, _wild(pool, rng), True, avoid, rng))
        out.append(_pick(pool, _rare_slot(pool, rng), False, avoid, rng))
    else:
        foil = rng.random() < 1 / 3
        out += [_pick(pool, "common", False, avoid, rng) for _ in range(9 if foil else 10)]
        out.append(_land(pool, False, avoid, rng))
        out += [_pick(pool, "uncommon", False, avoid, rng) for _ in range(3)]
        if foil:
            out.append(_pick(pool, _wild(pool, rng), True, avoid, rng))
        out.append(_pick(pool, _rare_slot(pool, rng), False, avoid, rng))
    return out


def promo(pool: dict, rng: random.Random) -> dict:
    """A carta promocional do kit: rara ou mítica da coleção, em foil."""
    rarity = _rare_slot(pool, rng)
    p = rng.choice(_list(pool, rarity))
    card = _card({**p, "can_foil": True}, True)
    card["promo"] = True
    return card


def basic_prints(pool: dict) -> dict[str, dict]:
    """Um terreno básico de cada cor, da própria coleção quando ela tem (para o deck)."""
    out = {}
    for color, name in BASICS.items():
        land = next((p for p in pool["lands"] if p["name"] == name), None)
        if land:
            out[color] = {k: land[k] for k in ("name", "image", "type", "oracle")}
    return out


def new_kit(info: dict, fetch=None, rng: random.Random | None = None) -> dict:
    """O kit de um inscrito: as cartas (6 pacotes e a promo, nessa ordem) e o tamanho de cada pacote."""
    rng = rng or random.Random()
    pool = set_pool(info["set"], fetch)
    packs = [build_pack(pool, info["pack"], rng) for _ in range(PACKS)]
    cards = [c for pack in packs for c in pack] + [promo(pool, rng)]
    return {"cards": cards, "packs": [len(p) for p in packs], "basics": basic_prints(pool)}


# ---- o deck ------------------------------------------------------------------------------------


def clean_deck(cards: list[dict], deck) -> dict:
    """Confere o deck enviado: cartas do kit (índices, sem repetir), básicos de 0 a 40, mínimo de 40."""
    if not isinstance(deck, dict):
        raise SealedError("bad_deck")
    main, basics = deck.get("main"), deck.get("basics") or {}
    if not isinstance(main, list) or not isinstance(basics, dict):
        raise SealedError("bad_deck")
    if any(not isinstance(i, int) or isinstance(i, bool) or not 0 <= i < len(cards) for i in main):
        raise SealedError("bad_deck")
    if len(set(main)) != len(main):
        raise SealedError("bad_deck")
    clean = {}
    for color, n in basics.items():
        if color not in BASICS or not isinstance(n, int) or isinstance(n, bool) or not 0 <= n <= MAX_BASICS:
            raise SealedError("bad_deck")
        if n:
            clean[color] = n
    if len(main) + sum(clean.values()) < DECK_MIN:
        raise SealedError("deck_small")
    return {"main": sorted(main), "basics": clean}


def table_rows(kit: dict, deck: dict) -> list[dict]:
    """As cartas do deck no formato da mesa (tables/store.py, _card_row)."""

    def row(c: dict, n: int) -> dict:
        return {
            "name": c["name"],
            "image": c["image"],
            "back": c.get("back"),
            "quantity": n,
            "is_commander": False,
            "power": c.get("power") or "",
            "toughness": c.get("toughness") or "",
            "loyalty": c.get("loyalty") or "",
            "type_line": c.get("type") or "",
            "oracle_text": c.get("oracle") or "",
            "mana_cost": c.get("mana") or "",
        }

    cards = kit.get("cards") or []
    rows = [row(cards[i], 1) for i in deck.get("main") or [] if 0 <= i < len(cards)]
    basics = {c: n for c, n in (deck.get("basics") or {}).items() if n}
    own = kit.get("basics") or {}
    missing = [c for c in basics if c not in own]
    if missing:
        # Coleção sem básicos: os do banco (ou do Scryfall), como no draft de cubo
        from cubes.services import basic_cards
        from tables.store import _card_row

        for color, card in basic_cards(missing).items():
            rows.append(_card_row(card, quantity=basics[color]))
    for color, n in basics.items():
        if color in own:
            rows.append(row(own[color], n))
    return rows
