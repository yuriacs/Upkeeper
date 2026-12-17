"""
Valor estimado dos decks (precons e decks montados): soma dos preços das cartas no Scryfall, pela
edição MAIS BARATA de cada carta (qualquer edição serve para jogar; uma promo ou um foil no deck
não deve inflar o valor). USD vem do TCGplayer, EUR do Cardmarket, cada um pela sua edição mais
barata. É uma estimativa: o preço muda todo dia e varia por loja, idioma e estado da carta.

Os preços das cartas são atualizados no deploy (sync_prices: as mais velhas primeiro, até um
limite por deploy) e, quando alguém abre um deck com o valor calculado há mais de PRICE_TTL, só as
cartas velhas daquele deck (até 10 buscas no Scryfall num deck de 100 cartas).
"""

import logging
import threading
import time
import urllib.error
import urllib.parse
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.db.models import Q
from django.utils import timezone

from ..models import Card
from .http import fetch_json
from .scryfall import BATCH_SIZE, PRICE_FIELDS, SCRYFALL_API, _price, apply_prices

log = logging.getLogger(__name__)
PRICE_TTL = timedelta(days=7)
# Segundos buscando preços com alguém esperando a página; o que faltar fica para PRICE_RETRY depois
PAGE_PATIENCE = 12
PRICE_RETRY = timedelta(hours=1)
TOP = 5  # cartas mais caras mostradas na página do deck


def stale_cards(qs, max_age: timedelta = PRICE_TTL):
    return qs.filter(Q(price_at__isnull=True) | Q(price_at__lt=timezone.now() - max_age))


# A busca do Scryfall (/cards/search) aceita no máximo ~2 pedidos por segundo (mais apertado que o
# resto da API): entre uma busca e outra espera pelo menos isso; depois de um 429, o dobro
SEARCH_GAP = 0.55
_search = {"last": 0.0, "gap": SEARCH_GAP}
_search_lock = threading.Lock()


def _wait_search_turn(deadline: float | None = None) -> None:
    """Espera a vez na fila das buscas. Vez depois de `deadline`: TimeoutError na hora, sem entrar na fila."""
    with _search_lock:  # reserva a vez: dois pedidos ao mesmo tempo não buscam juntos
        now = time.monotonic()
        turn = max(now, _search["last"] + _search["gap"])
        if deadline is not None and turn > deadline:
            raise TimeoutError("preços: passou do tempo da página")
        _search["last"] = turn
    if turn > now:
        time.sleep(turn - now)


def _retry_after(err: urllib.error.HTTPError, tries: int) -> float:
    """Quanto esperar depois de um 429: o que o Scryfall mandar (Retry-After) ou 5 s, 10 s, 15 s..."""
    try:
        return max(1.0, float(err.headers.get("Retry-After")))
    except (TypeError, ValueError):
        return 5.0 * tries


# Cartas por busca no Scryfall ("oracleid:… or oracleid:…"): cabe na URL e vem numa página só
CHEAPEST_BATCH = 20  # mais que isso a busca fica longa demais (o Scryfall responde 400)


def _cheapest(oracle_ids: list[str], prefer: str, timeout: int, deadline: float | None = None) -> dict[str, dict]:
    """
    Edição mais barata de cada carta (por oracle id), em dólar ("usd-low") ou euro ("eur-low"):
    a busca do Scryfall com prefer: devolve uma edição por carta, a de menor preço. Sem as edições
    em phyrexiano (texto ilegível), que às vezes são as mais baratas. `deadline` (time.monotonic):
    depois disso desiste (TimeoutError), e não espera o Scryfall se ele pedir calma (429).
    """
    q = "(" + " or ".join(f"oracleid:{o}" for o in oracle_ids) + f") prefer:{prefer} -lang:ph"
    url = f"{SCRYFALL_API}/cards/search?{urllib.parse.urlencode({'q': q, 'unique': 'cards'})}"
    out = {}
    tries = 0
    while url:
        _wait_search_turn(deadline)
        try:
            page = fetch_json(url, timeout=timeout)
        except urllib.error.HTTPError as err:
            if err.code == 429 and tries < 4 and deadline is None:  # o Scryfall pediu calma: espera o que ele pedir e vai mais devagar
                tries += 1
                _search["gap"] = max(_search["gap"], 2 * SEARCH_GAP)
                time.sleep(_retry_after(err, tries))
                continue
            if err.code == 404:  # nenhuma encontrada
                return out
            if err.code == 400:  # busca recusada: essas cartas ficam com o preço da própria edição
                log.warning("preço mais barato: Scryfall recusou a busca (%s cartas)", len(oracle_ids))
                return out
            raise
        for data in page.get("data", []):
            oid = data.get("oracle_id") or ((data.get("card_faces") or [{}])[0].get("oracle_id"))
            if oid:
                out[oid] = data
        url = page.get("next_page") if page.get("has_more") else None
    return out


def refresh_card_prices(cards, *, timeout: int = 60, delay: float = 0.1, keep_going: bool = False,
                        deadline: float | None = None) -> int:
    """
    Preço atual das cartas no Scryfall pela edição mais barata de cada uma (todas as edições da
    mesma carta no banco recebem o mesmo preço). Carta sem oracle id ou que a busca não achou:
    preço da própria edição, como antes. Devolve quantas mudaram. `keep_going` (sincronização do
    deploy): um lote que falha fica para a próxima vez, sem parar os outros. `deadline`: ver _cheapest.
    """
    cards = list(cards)
    by_oracle: dict[str, list] = {}
    for c in cards:
        if c.oracle_id:
            by_oracle.setdefault(str(c.oracle_id), []).append(c)
    done = 0
    found: set[str] = set()
    oids = list(by_oracle)
    for start in range(0, len(oids), CHEAPEST_BATCH):
        batch = oids[start : start + CHEAPEST_BATCH]
        try:
            usd = _cheapest(batch, "usd-low", timeout, deadline)
            eur = _cheapest(batch, "eur-low", timeout, deadline)
        except Exception as err:  # noqa: BLE001
            if not keep_going:
                raise
            log.warning("preços: lote de %s cartas falhou (%s)", len(batch), err)
            found.update(batch)  # nem tenta pela edição: fica com o preço velho até a próxima vez
            continue
        changed = []
        for oid in batch:
            if oid not in usd and oid not in eur:
                continue
            found.add(oid)
            pu = (usd.get(oid) or {}).get("prices") or {}
            pe = (eur.get(oid) or {}).get("prices") or {}
            for card in by_oracle[oid]:
                # Sem preço comum em nenhuma edição (só foil): o foil mais barato
                card.price_usd = _price(pu.get("usd")) or _price(pu.get("usd_foil")) or _price(pu.get("usd_etched"))
                card.price_eur = _price(pe.get("eur")) or _price(pe.get("eur_foil"))
                card.price_at = timezone.now()
                changed.append(card)
        Card.objects.bulk_update(changed, PRICE_FIELDS)
        done += len(changed)
    rest = [c for c in cards if not c.oracle_id or str(c.oracle_id) not in found]
    try:
        return done + _refresh_by_printing(rest, timeout=timeout, delay=delay)
    except Exception as err:  # noqa: BLE001
        if not keep_going:
            raise
        log.warning("preços: cartas sem oracle id não atualizadas (%s)", err)
        return done


def _refresh_by_printing(cards, *, timeout: int, delay: float) -> int:
    """Preço da própria edição (cartas sem oracle id), em lotes de 75."""
    by_id = {str(c.scryfall_id): c for c in cards}
    ids = list(by_id)
    done = 0
    for start in range(0, len(ids), BATCH_SIZE):
        batch = ids[start : start + BATCH_SIZE]
        res = fetch_json(f"{SCRYFALL_API}/cards/collection", data={"identifiers": [{"id": i} for i in batch]}, timeout=timeout)
        changed = []
        for data in res.get("data", []):
            card = by_id.get(data["id"])
            if card:
                apply_prices(card, data)
                changed.append(card)
        Card.objects.bulk_update(changed, PRICE_FIELDS)
        done += len(changed)
        if start + BATCH_SIZE < len(ids):
            time.sleep(delay)
    return done


def deck_price(deck_cards) -> dict:
    """
    Valor de uma lista de cartas (objetos com .card e .quantity). `missing`: cópias sem preço no
    Scryfall (o total fica um pouco abaixo do real); `top`: as mais caras.
    """
    usd = eur = Decimal("0")
    missing = 0
    rows = []
    for dc in deck_cards:
        card, qty = dc.card, dc.quantity
        if card.price_usd is None and card.price_eur is None:
            if "Basic Land" not in card.type_line:  # básicos quase sempre vêm sem preço: não conta como falta
                missing += qty
            continue
        usd += (card.price_usd or 0) * qty
        eur += (card.price_eur or 0) * qty
        rows.append((card, qty))
    rows.sort(key=lambda r: r[0].price_usd or 0, reverse=True)
    return {
        "usd": usd.quantize(Decimal("0.01")),
        "eur": eur.quantize(Decimal("0.01")),
        "missing": missing,
        "top": [
            {"name": c.name, "quantity": q, "usd": c.price_usd, "eur": c.price_eur, "image": c.image_small or c.image_normal}
            for c, q in rows[:TOP]
            if c.price_usd or c.price_eur
        ],
    }


def update_deck_price(deck, *, refresh: bool = True, timeout: int = 8, only: set[int] | None = None) -> None:
    """
    Recalcula e guarda o valor do deck (precon ou montado). Com `refresh`, antes atualiza no
    Scryfall as cartas dele com preço velho (com `only`, só entre essas cartas: as que acabaram de
    entrar no deck); se o Scryfall falhar ou demorar, usa os preços que já tem e tenta de novo depois
    de PRICE_RETRY.
    """
    deck_cards = list(deck.deck_cards.select_related("card"))
    at = timezone.now()
    if refresh and settings.PRICES_REFRESH_ENABLED:
        old = [
            dc.card for dc in deck_cards
            if (only is None or dc.card_id in only)
            and (dc.card.price_at is None or dc.card.price_at < timezone.now() - PRICE_TTL)
        ]
        if old:
            try:
                refresh_card_prices(old, timeout=timeout, deadline=time.monotonic() + PAGE_PATIENCE)
            except Exception as err:  # noqa: BLE001 — sem o Scryfall o deck mostra o último valor conhecido
                log.warning("preços do deck %s: Scryfall falhou (%s)", deck.pk, err)
                at += PRICE_RETRY - PRICE_TTL  # vence daqui a uma hora, não daqui a uma semana
    price = deck_price(deck_cards)
    deck.price_usd, deck.price_eur, deck.price_at = price["usd"], price["eur"], at
    type(deck).objects.filter(pk=deck.pk).update(price_usd=deck.price_usd, price_eur=deck.price_eur, price_at=deck.price_at)


def price_is_stale(deck) -> bool:
    return deck.price_at is None or deck.price_at < timezone.now() - PRICE_TTL


def ensure_price(deck) -> bool:
    """Valor velho (ou nunca calculado): atualiza agora. True se mudou (recarregue as cartas do deck)."""
    if not price_is_stale(deck):
        return False
    from django.core.cache import caches

    # Uma busca por deck de cada vez: quem abre junto vê o último valor, sem ocupar outra thread
    key = f"price-refresh:{deck._meta.label_lower}:{deck.pk}"
    if not caches["limits"].add(key, 1, 60):
        return False
    try:
        update_deck_price(deck)
    finally:
        caches["limits"].delete(key)
    return True
