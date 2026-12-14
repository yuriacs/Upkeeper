"""
Importar um deck pelo link de outro site: o servidor busca a lista e devolve o texto, no mesmo
formato que a pessoa colaria (quem salva é a importação de sempre, pools/services/import_deck.py).

- Archidekt: API pública em JSON (comandante pela categoria "Commander"; maybeboard à parte).
- MTGGoldfish: o download em texto do próprio site (não marca o comandante: a prévia pede para conferir).
- Moxfield: a API do próprio site (comandantes, deck e maybeboard). Se ela recusar o servidor
  (Cloudflare), a mensagem ensina a copiar o export.
- MTGTop8: o download "MTGO" (o comandante vem no "Sideboard", como no Duel Commander).
- EDHREC: deck de usuário (deckpreview) e deck médio de um comandante (average-decks).
- Pastebin: o texto cru da colagem.
- TappedOut, Deckstats e mtgdecks.net recusam robôs: a mensagem ensina a copiar o export.

Só endereços montados aqui a partir do id do deck (nunca o link recebido): nada de buscar URL qualquer.
"""

import json
import re
import urllib.error
import urllib.request

from django.utils.translation import gettext as _

from decks.services.http import USER_AGENT

ARCHIDEKT_RE = re.compile(r"^(?:https?://)?(?:www\.)?archidekt\.com/(?:api/)?decks/(?P<id>\d+)", re.IGNORECASE)
GOLDFISH_RE = re.compile(
    r"^(?:https?://)?(?:www\.)?mtggoldfish\.com/deck/(?:download/|visual/|arena_download/)?(?P<id>\d+)", re.IGNORECASE
)
MOXFIELD_RE = re.compile(r"^(?:https?://)?(?:www\.)?moxfield\.com/decks/(?P<id>[A-Za-z0-9_-]{4,40})", re.IGNORECASE)
MOXFIELD_ANY_RE = re.compile(r"^(?:https?://)?(?:www\.)?moxfield\.com/", re.IGNORECASE)
TAPPEDOUT_RE = re.compile(r"^(?:https?://)?(?:www\.)?tappedout\.net/", re.IGNORECASE)
TOP8_RE = re.compile(r"^(?:https?://)?(?:www\.)?mtgtop8\.com/(?:event|mtgo|dec|export_files/\w+)?\?(?:[^#]*&)?d=(?P<id>\d+)",
                     re.IGNORECASE)
EDHREC_DECK_RE = re.compile(r"^(?:https?://)?(?:www\.)?edhrec\.com/(?:api/)?deckpreview/(?P<id>[A-Za-z0-9_-]{6,40})",
                            re.IGNORECASE)
EDHREC_AVG_RE = re.compile(
    r"^(?:https?://)?(?:www\.)?edhrec\.com/average-decks/(?P<slug>[a-z0-9-]{2,80}(?:/[a-z0-9-]{2,30})?)", re.IGNORECASE
)
PASTEBIN_RE = re.compile(r"^(?:https?://)?(?:www\.)?pastebin\.com/(?:raw/)?(?P<id>[A-Za-z0-9]{6,12})/?(?:[?#].*)?$",
                         re.IGNORECASE)
BLOCKED_SITES = {
    "deckstats.net": "Deckstats",
    "mtgdecks.net": "mtgdecks.net",
}

MAX_BYTES = 3_000_000
TIMEOUT = 15
COMMANDER_CATEGORIES = {"commander", "commanders"}
MAYBE_CATEGORIES = {"maybeboard", "considering"}
SKIP_CATEGORIES = {"sideboard", "tokens", "token"}


class DeckUrlError(Exception):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


def _get(url: str, accept: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": accept})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as res:
            return res.read(MAX_BYTES)
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403, 404):
            raise DeckUrlError(_("Deck not found. Check the link and whether the deck is public."), exc.code) from None
        raise DeckUrlError(
            _("The site did not answer ({code}). Try again in a moment or paste the list.").format(code=exc.code),
            exc.code,
        ) from None
    except (urllib.error.URLError, TimeoutError):
        raise DeckUrlError(_("Could not reach the site. Try again in a moment or paste the list.")) from None


def fetch_deck(url: str, *, get=_get) -> dict:
    """{"name", "decklist", "source", "warnings"} do deck no link. Levanta DeckUrlError."""
    url = (url or "").strip()
    if m := ARCHIDEKT_RE.match(url):
        return _archidekt(m.group("id"), get)
    if m := GOLDFISH_RE.match(url):
        return _goldfish(m.group("id"), get)
    if m := MOXFIELD_RE.match(url):
        return _moxfield(m.group("id"), get)
    if MOXFIELD_ANY_RE.match(url):
        raise DeckUrlError(_moxfield_help())
    if m := TOP8_RE.match(url):
        return _top8(m.group("id"), get)
    if m := EDHREC_DECK_RE.match(url):
        return _edhrec(f"https://edhrec.com/api/deckpreview/{m.group('id')}", get, average=False)
    if m := EDHREC_AVG_RE.match(url):
        return _edhrec(f"https://json.edhrec.com/pages/average-decks/{m.group('slug').lower()}.json", get, average=True)
    if m := PASTEBIN_RE.match(url):
        return _pastebin(m.group("id"), get)
    for host, site in BLOCKED_SITES.items():
        if re.match(rf"^(?:https?://)?(?:www\.)?{re.escape(host)}/", url, re.IGNORECASE):
            raise DeckUrlError(
                _("{site} does not let other sites read its decks. Export the list there as text, copy it and "
                  'paste it in the "Paste list" tab.').format(site=site)
            )
    if TAPPEDOUT_RE.match(url):
        raise DeckUrlError(
            _(
                "TappedOut does not let other sites read its decks. On TappedOut, open the deck, use "
                '"Export" → "Text", copy the list and paste it in the "Paste list" tab.'
            )
        )
    raise DeckUrlError(
        _("Link not supported. Use a deck link from Archidekt, Moxfield, MTGGoldfish, EDHREC, MTGTop8 or Pastebin, "
          "or paste the list.")
    )


def _moxfield_help() -> str:
    return _(
        "Moxfield does not let other sites read its decks. On Moxfield, open the deck, click "
        '"Export", copy the list and paste it in the "Paste list" tab.'
    )


def _json(raw: bytes):
    try:
        return json.loads(raw)
    except ValueError:
        raise DeckUrlError(_("The site sent something we could not read. Paste the list instead.")) from None


def _assemble(name: str, source: str, commanders: list[str], deck: list[str], maybe: list[str] = (),
              warnings: list[str] | None = None) -> dict:
    if not commanders and not deck:
        raise DeckUrlError(_("This deck has no cards."))
    parts = []
    if commanders:
        parts += ["Commander", *commanders, ""]
    parts += ["Deck", *deck]
    if maybe:
        parts += ["", "Maybeboard", *maybe]
    if warnings is None:
        warnings = [] if commanders else [_("The deck has no commander marked: check it in the preview.")]
    return {"name": (name or "")[:100], "decklist": "\n".join(parts), "source": source, "warnings": warnings}


def _moxfield(deck_id: str, get) -> dict:
    try:
        raw = get(f"https://api2.moxfield.com/v3/decks/all/{deck_id}", "application/json")
    except DeckUrlError as exc:
        # Moxfield às vezes recusa servidores (Cloudflare): ensina a copiar o export
        if exc.status in (401, 403, 429) or exc.status is None:
            raise DeckUrlError(_moxfield_help()) from None
        raise
    data = _json(raw)
    boards = data.get("boards") or {}

    def lines(board: str) -> list[str]:
        out = []
        for entry in ((boards.get(board) or {}).get("cards") or {}).values():
            card = entry.get("card") or {}
            name = _clean(card.get("name") or "")
            qty = int(entry.get("quantity") or 0)
            if not name or qty <= 0:
                continue
            edition, number = card.get("set") or "", card.get("cn") or ""
            out.append(f"{qty} {name}" + (f" ({edition.upper()}) {number}" if edition and number else ""))
        return out

    return _assemble(data.get("name") or "", "moxfield", lines("commanders"), lines("mainboard"), lines("maybeboard"))


def _top8(deck_id: str, get) -> dict:
    text = get(f"https://mtgtop8.com/mtgo?d={deck_id}", "text/plain").decode("utf-8", errors="replace").strip()
    if not text or text.startswith("<"):
        raise DeckUrlError(_("Deck not found. Check the link and whether the deck is public."))
    deck, side, into = [], [], None
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        if line.casefold() == "sideboard":
            into = side
            continue
        (side if into is side else deck).append(line)
    # Commander (e Duel Commander) no MTGTop8: o comandante vem no "Sideboard"
    commanders = side if 0 < len(side) <= 2 else []
    return _assemble("", "mtgtop8", commanders, deck)


def _edhrec(url: str, get, *, average: bool) -> dict:
    data = _json(get(url, "application/json"))
    deck = data.get("deck") or {}
    commanders = [f"1 {_clean(n)}" for n in deck.get("commander") or [] if isinstance(n, str) and _clean(n)]
    rows = []
    for group in (deck.get("cards") or {}).values():
        for item in group or []:
            if isinstance(item, list) and len(item) >= 2 and isinstance(item[0], str):
                qty = int(item[1] or 0) if str(item[1]).isdigit() else 1
                if _clean(item[0]) and qty > 0:
                    rows.append(f"{qty} {_clean(item[0])}")
    name = data.get("header") or ""
    if average and commanders:
        name = _("Average deck: {commander}").format(commander=commanders[0][2:])
    return _assemble(name, "edhrec", commanders, rows)


def _pastebin(paste_id: str, get) -> dict:
    text = get(f"https://pastebin.com/raw/{paste_id}", "text/plain").decode("utf-8", errors="replace").strip()
    if not text or text.lstrip().startswith("<"):
        raise DeckUrlError(_("Deck not found. Check the link and whether the deck is public."))
    return {"name": "", "decklist": text[:20000], "source": "pastebin",
            "warnings": [_("A plain list does not always mark the commander: check it in the preview.")]}


def _clean(text: str) -> str:
    """Sem colchetes nem quebras: o texto vai para dentro de "[Categoria]" numa linha só."""
    return re.sub(r"[\[\]\r\n]", "", text or "").strip()


def _archidekt(deck_id: str, get) -> dict:
    try:
        data = json.loads(get(f"https://archidekt.com/api/decks/{deck_id}/", "application/json"))
    except ValueError:
        raise DeckUrlError(_("The site sent something we could not read. Paste the list instead.")) from None
    # Categorias fora do deck (marcadas "não incluir no deck" no Archidekt)
    outside = {
        (c.get("name") or "").casefold() for c in data.get("categories") or [] if c.get("includedInDeck") is False
    }
    commanders, deck, maybe = [], [], []
    for entry in data.get("cards") or []:
        if entry.get("deletedAt"):
            continue
        card = entry.get("card") or {}
        name = ((card.get("oracleCard") or {}).get("name") or "").strip()
        qty = int(entry.get("quantity") or 0)
        if not name or qty <= 0:
            continue
        edition = (card.get("edition") or {}).get("editioncode") or ""
        number = card.get("collectorNumber") or ""
        line = f"{qty} {name}" + (f" ({edition.upper()}) {number}" if edition and number else "")
        cats = [_clean(c) for c in entry.get("categories") or [] if _clean(c)]
        folded = {c.casefold() for c in cats}
        if folded & COMMANDER_CATEGORIES:
            commanders.append(line)
        elif folded & MAYBE_CATEGORIES:
            maybe.append(line)
        elif folded & SKIP_CATEGORIES or (folded and folded <= outside):
            continue
        else:
            # A primeira categoria vira a função da carta no deckbuilder ("[Ramp]")
            deck.append(line + (f" [{cats[0]}]" if cats else ""))
    if not commanders and not deck:
        raise DeckUrlError(_("This deck has no cards."))
    parts = []
    if commanders:
        parts += ["Commander", *commanders, ""]
    parts += ["Deck", *deck]
    if maybe:
        parts += ["", "Maybeboard", *maybe]
    warnings = [] if commanders else [_("The deck has no \"Commander\" category: check the commander.")]
    return {"name": (data.get("name") or "")[:100], "decklist": "\n".join(parts), "source": "archidekt", "warnings": warnings}


def _goldfish(deck_id: str, get) -> dict:
    raw = get(f"https://www.mtggoldfish.com/deck/download/{deck_id}", "text/plain")
    text = raw.decode("utf-8", errors="replace").strip()
    if not text or text.lstrip().startswith("<"):
        raise DeckUrlError(_("Deck not found. Check the link and whether the deck is public."))
    return {
        "name": "",
        "decklist": text,
        "source": "mtggoldfish",
        "warnings": [_("MTGGoldfish does not mark the commander: check it in the preview.")],
    }
