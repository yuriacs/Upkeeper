"""
Retrospectiva do ano (/recap): os números de cada conta no ano e os do site inteiro.

- Partidas: as mesmas do perfil (accounts/profile.py), sorteios com resultado e mesas sem sorteio.
  Sorteio antigo, sem a hora do resultado, conta no dia DATES_SINCE, como no perfil.
- Horas: PlayYear (tables/models.py), a duração das partidas na mesa virtual somada por ano.
- Cartas, comandante, fichas, dados e a menor vida: PlayerGameStats, tirados das partidas para rever
  (tables/recap_stats.py); só existem para partidas jogadas na mesa virtual.

A da conta traz o nome de quem jogou com ela (o mesmo que ela já vê no histórico). Quem não autorizou
o nome nas redes (PrivateProfile.social_opt_in) vem com "public": false, e a imagem de compartilhar
não mostra nome nem foto dessa pessoa. A do site é só números: nenhum nome de jogador.
"""

from collections import Counter
from dataclasses import dataclass
from datetime import datetime

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db.models import Max, Min, Q, Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

User = get_user_model()

FIRST_YEAR = 2026  # o ano em que o site abriu
CACHE_SECONDS = 600
SITE_CACHE_SECONDS = 1800
TOP = 3  # comandantes e cartas na retrospectiva da conta
SITE_TOP = 5  # no site inteiro
MIN_PEOPLE = 2  # partidas para alguém ser "parceiro de mesa", "nêmesis" ou "freguês"
COMEBACK_LIFE = 10  # ganhou depois de chegar a essa vida (ou menos): virada
COLORS = "WUBRG"
NUMBERS = ("commander", "tokens", "rolls", "d20", "nat20", "nat1", "coins", "heads")


def years() -> range:
    return range(FIRST_YEAR, timezone.localdate().year + 1)


def _bounds(year: int) -> tuple[datetime, datetime]:
    """Começo do ano e do seguinte, no fuso do site."""
    tz = timezone.get_current_timezone()
    return datetime(year, 1, 1, tzinfo=tz), datetime(year + 1, 1, 1, tzinfo=tz)


def _until(year: int) -> str | None:
    """Ano em andamento: os números vão até hoje (e mudam até o fim do ano)."""
    today = timezone.localdate()
    return today.isoformat() if year == today.year else None


def _day(when: datetime) -> str:
    return timezone.localtime(when).date().isoformat()


def _identity(deck) -> str:
    """Identidade de cor do deck na ordem WUBRG; "C" para incolor."""
    raw = (deck.color_identity or "").upper()
    return "".join(c for c in COLORS if c in raw) or "C"


def _card(card, **extra) -> dict:
    return {"name": card.name, "art": card.image_art_crop or card.image_normal, "image": card.image_normal or card.image_art_crop, **extra}


def _draws_when(start: datetime, end: datetime) -> Q:
    from .profile import DATES_SINCE

    when = Q(draw__result_at__gte=start, draw__result_at__lt=end)
    if start <= DATES_SINCE < end:
        when |= Q(draw__result_at__isnull=True)
    return when


@dataclass
class _Game:
    at: datetime
    won: bool
    deck: object | None  # Deck (precon) ou UserDeck
    turns: int | None  # só as da mesa virtual
    others: list[int]  # as outras contas da partida
    winner: int | None  # a conta que ganhou (None: nome avulso de sorteio)


def _games(user, start: datetime, end: datetime) -> list[_Game]:
    """As partidas terminadas da conta no período, da mais antiga para a mais nova."""
    from decks.models import DrawEntry
    from decks.services.stats import finished_entries
    from tables.models import TableResultEntry

    from .profile import DATES_SINCE

    related = ("deck__face_commander", "user_deck__face_commander")
    tables = list(
        TableResultEntry.objects.filter(player=user, result__finished_at__gte=start, result__finished_at__lt=end)
        .select_related("result", *related)
    )
    draws = list(finished_entries().filter(player=user).filter(_draws_when(start, end)).select_related("draw", *related))
    seats: dict[int, list] = {}
    for result_id, player_id, won in TableResultEntry.objects.filter(
        result_id__in={e.result_id for e in tables}
    ).values_list("result_id", "player_id", "won"):
        seats.setdefault(result_id, []).append((player_id, won))
    places: dict[int, list] = {}
    for draw_id, player_id, position in DrawEntry.objects.filter(
        draw_id__in={e.draw_id for e in draws}
    ).values_list("draw_id", "player_id", "position"):
        places.setdefault(draw_id, []).append((player_id, position))

    games = []
    for e in tables:
        rows = seats.get(e.result_id, [])
        games.append(_Game(
            at=e.result.finished_at, won=e.won, deck=e.deck or e.user_deck, turns=e.result.turns or None,
            others=[p for p, _ in rows if p and p != user.pk], winner=next((p for p, w in rows if w), None),
        ))
    for e in draws:
        rows, win = places.get(e.draw_id, []), e.draw.winner_position
        games.append(_Game(
            at=e.draw.result_at or DATES_SINCE, won=e.position == win, deck=e.deck or e.user_deck, turns=None,
            others=[p for p, _ in rows if p and p != user.pk], winner=next((p for p, pos in rows if pos == win), None),
        ))
    games.sort(key=lambda g: g.at)
    return games


def _people(ids) -> dict[int, dict]:
    """Nome, foto e se autorizou o nome nas redes, de cada conta (as excluídas ficam de fora)."""
    from .avatar import url_for
    from .models import Avatar, PrivateProfile

    ids = list(ids)
    users = dict(User.objects.filter(pk__in=ids, is_active=True).values_list("pk", "username"))
    avatars = dict(Avatar.objects.filter(user_id__in=ids, hidden_at__isnull=True).values_list("user_id", "key"))
    public = set(PrivateProfile.objects.filter(user_id__in=ids, social_opt_in=True).values_list("user_id", flat=True))
    return {
        pk: {"username": name, "avatar": url_for(avatars[pk]) if pk in avatars else None, "public": pk in public}
        for pk, name in users.items()
    }


def _top_person(counter: Counter, people: dict, key: str) -> dict | None:
    for pk, n in counter.most_common():
        if n < MIN_PEOPLE:
            return None
        if pk in people:
            return {**people[pk], key: n}
    return None


def _card_images(names) -> dict:
    """Uma impressão com imagem de cada nome (a primeira que o catálogo achar)."""
    from decks.models import Card

    found = {}
    for card in Card.objects.filter(name__in=set(names)).exclude(image_normal="").order_by("pk"):
        found.setdefault(card.name, card)
    return found


def _deck_commander(deck: dict | None):
    """O comandante de um deck guardado nos números da partida ({"kind", "ref"})."""
    from decks.models import Deck
    from pools.models import UserDeck

    deck = deck or {}
    ref = str(deck.get("ref") or "")
    found = None
    if deck.get("kind") == "precon" and ref:
        found = Deck.objects.filter(slug=ref).select_related("face_commander").first()
    elif deck.get("kind") == "user" and ref.isdigit():
        found = UserDeck.objects.filter(pk=int(ref)).select_related("face_commander").first()
    return found.face_commander if found is not None else None


def _numbers(rows) -> dict:
    """Soma os números das partidas (PlayerGameStats): cartas, comandante, dados, virada, a mais longa."""
    cards: Counter = Counter()
    totals: Counter = Counter()
    comeback = longest = None
    for finished_at, data in rows:
        data = data or {}
        cards.update({name: int(n) for name, n in (data.get("cards") or {}).items()})
        for key in NUMBERS:
            totals[key] += int(data.get(key) or 0)
        low = data.get("low")
        if data.get("won") and isinstance(low, int) and low <= COMEBACK_LIFE and (comeback is None or low < comeback["life"]):
            comeback = {"life": low, "date": _day(finished_at), "deck": data.get("deck")}
        seconds = data.get("seconds")
        if isinstance(seconds, int) and seconds > 0 and (longest is None or seconds > longest["seconds"]):
            longest = {"seconds": seconds, "date": _day(finished_at)}
    return {"cards": cards, "totals": totals, "comeback": comeback, "longest": longest}


def build_personal(user, year: int) -> dict:
    from pools.models import UserDeck
    from tables.models import PlayerGameStats, PlayYear
    from tournaments.models import Entry, Tournament

    from .avatar import avatar_url
    from .models import Friendship
    from .profile import build_profile
    from .supporter import public

    start, end = _bounds(year)
    games = _games(user, start, end)
    wins = sum(1 for g in games if g.won)

    # Comandantes e cores
    played: Counter = Counter()
    won_with: Counter = Counter()
    commanders = {}
    colors: Counter = Counter()
    identities: Counter = Counter()
    for g in games:
        if g.deck is None:  # deck apagado depois da partida
            continue
        card = g.deck.face_commander
        if card is not None:
            played[card.pk] += 1
            won_with[card.pk] += int(g.won)
            commanders[card.pk] = card
        identity = _identity(g.deck)
        identities[identity] += 1
        colors.update(identity)

    # Pessoas: com quem mais jogou, quem mais ganhou dela, de quem ela mais ganhou
    together: Counter = Counter()
    beaten_by: Counter = Counter()
    beat: Counter = Counter()
    for g in games:
        others = set(g.others)
        together.update(others)
        if g.won:
            beat.update(others)
        elif g.winner and g.winner != user.pk:
            beaten_by[g.winner] += 1
    people = _people({pk for c in (together, beaten_by, beat) for pk, n in c.items() if n >= MIN_PEOPLE})

    # Recordes
    fastest = min((g for g in games if g.won and g.turns), key=lambda g: g.turns, default=None)
    longest = max((g for g in games if g.turns), key=lambda g: g.turns, default=None)
    streak = run = 0
    for g in games:
        run = run + 1 if g.won else 0
        streak = max(streak, run)
    months = Counter(timezone.localtime(g.at).month for g in games)

    # Números de dentro das partidas (só as da mesa virtual)
    numbers = _numbers(
        PlayerGameStats.objects.filter(user=user, finished_at__gte=start, finished_at__lt=end).values_list("finished_at", "data")
    )
    top_cards = numbers["cards"].most_common(TOP)
    images = _card_images(name for name, _ in top_cards)
    comeback = numbers["comeback"]
    if comeback:
        card = _deck_commander(comeback.pop("deck"))
        comeback["commander"] = _card(card) if card is not None else None

    profile = cache.get(f"profile:{user.pk}") or build_profile(user)
    achievements = sorted(
        (a for a in profile["achievements"] if a["earned"] and a["earned_at"]
         and start <= datetime.fromisoformat(a["earned_at"]) < end),
        key=lambda a: a["earned_at"],
    )
    mine = Entry.objects.filter(Q(user=user) | Q(partner=user)).filter(
        tournament__started_at__gte=start, tournament__started_at__lt=end
    )
    seconds = PlayYear.objects.filter(user=user, year=year).values_list("seconds", flat=True).first() or 0

    return {
        "year": year,
        "until": _until(year),
        "user": {"username": user.username, "avatar": avatar_url(user), "joined": user.date_joined.date().isoformat(), **public(user)},
        "games": len(games),
        "wins": wins,
        "win_rate": round(wins / len(games), 4) if games else 0.0,
        "seconds": seconds,
        "days": len({_day(g.at) for g in games}),
        "first_game": _day(games[0].at) if games else None,
        "opponents": len({pk for g in games for pk in g.others}),
        "busiest_month": {"month": months.most_common(1)[0][0], "games": months.most_common(1)[0][1]} if months else None,
        "commanders": [_card(commanders[pk], games=n, wins=won_with[pk], colors=commanders[pk].color_identity)
                       for pk, n in played.most_common(TOP)],
        "commander_count": len(played),
        "colors": {c: colors[c] for c in COLORS + "C" if colors[c]},
        "identity": identities.most_common(1)[0][0] if identities else None,
        "partner": _top_person(together, people, "games"),
        "nemesis": _top_person(beaten_by, people, "games"),
        "victim": _top_person(beat, people, "games"),
        "fastest_win": {
            "turns": fastest.turns, "date": _day(fastest.at),
            "commander": _card(fastest.deck.face_commander) if fastest.deck is not None and fastest.deck.face_commander else None,
        } if fastest else None,
        "longest_game": {"turns": longest.turns, "date": _day(longest.at)} if longest else None,
        "longest_minutes": (
            {"minutes": round(numbers["longest"]["seconds"] / 60), "date": numbers["longest"]["date"]} if numbers["longest"] else None
        ),
        "streak": streak,
        "cards": {
            "played": sum(numbers["cards"].values()),
            "distinct": len(numbers["cards"]),
            "top": [_card(images[name], times=n) if name in images else {"name": name, "art": "", "image": "", "times": n}
                    for name, n in top_cards],
        },
        "commander_casts": numbers["totals"]["commander"],
        "tokens": numbers["totals"]["tokens"],
        "dice": {k: numbers["totals"][k] for k in ("rolls", "d20", "nat20", "nat1", "coins", "heads")},
        "comeback": comeback,
        "achievements": [a["key"] for a in achievements],
        "tournaments": {
            "played": mine.values("tournament_id").distinct().count(),
            "won": Tournament.objects.filter(champion__in=mine).count(),
        },
        "decks_built": UserDeck.objects.filter(owner=user, created_at__gte=start, created_at__lt=end).count(),
        "friends": Friendship.objects.filter(accepted=True, accepted_at__gte=start, accepted_at__lt=end)
        .filter(Q(from_user=user) | Q(to_user=user)).count(),
    }


def build_site(year: int) -> dict:
    """Os números do site inteiro no ano: só contagens, decks e cartas, nenhum nome de jogador."""
    from decks.models import Card, Deck
    from decks.services.stats import finished_entries
    from pools.models import UserDeck
    from tables.models import PlayerGameStats, PlayYear, TableResult, TableResultEntry
    from tournaments.models import Tournament

    start, end = _bounds(year)
    results = TableResult.objects.filter(finished_at__gte=start, finished_at__lt=end)
    table_rows = list(
        TableResultEntry.objects.filter(result__finished_at__gte=start, result__finished_at__lt=end)
        .values_list("player_id", "deck_id", "user_deck_id", "won")
    )
    draws = finished_entries().filter(_draws_when(start, end))
    draw_rows = [
        (player, deck, user_deck, position == winner)
        for player, deck, user_deck, position, winner in draws.values_list(
            "player_id", "deck_id", "user_deck_id", "position", "draw__winner_position"
        )
    ]
    rows = table_rows + draw_rows

    precons = Deck.objects.in_bulk({d for _, d, _, _ in rows if d})
    own = UserDeck.objects.in_bulk({u for _, _, u, _ in rows if u})
    played: Counter = Counter()
    won_with: Counter = Counter()
    by_precon: Counter = Counter()
    precon_wins: Counter = Counter()
    colors: Counter = Counter()
    for _, deck, user_deck, won in rows:
        found = precons.get(deck) if deck else own.get(user_deck)
        commander = found.face_commander_id if found is not None else None
        if found is None:  # deck apagado depois da partida
            continue
        if deck:
            by_precon[deck] += 1
            precon_wins[deck] += int(won)
        if commander:
            played[commander] += 1
            won_with[commander] += int(won)
        colors.update(_identity(found))
    cards = Card.objects.in_bulk([pk for pk, _ in played.most_common(SITE_TOP)])
    top_precons = Deck.objects.select_related("face_commander").in_bulk([pk for pk, _ in by_precon.most_common(SITE_TOP)])

    numbers = _numbers(
        PlayerGameStats.objects.filter(finished_at__gte=start, finished_at__lt=end).values_list("finished_at", "data")
    )
    top_cards = numbers["cards"].most_common(SITE_TOP)
    images = _card_images(name for name, _ in top_cards)
    months = Counter(timezone.localtime(at).month for at in results.values_list("finished_at", flat=True))
    months.update(
        timezone.localtime(at).month for _, at in draws.values_list("draw_id", "draw__result_at").distinct() if at is not None
    )
    records = results.aggregate(longest=Max("turns"), fastest=Min("turns", filter=Q(turns__gt=0)))

    return {
        "year": year,
        "until": _until(year),
        "games": results.count() + draws.values("draw_id").distinct().count(),
        "players": len({p for p, _, _, _ in rows if p}),
        "new_players": User.objects.filter(date_joined__gte=start, date_joined__lt=end, is_active=True).count(),
        "seconds": PlayYear.objects.filter(year=year).aggregate(total=Sum("seconds"))["total"] or 0,
        "tournaments": Tournament.objects.filter(finished_at__gte=start, finished_at__lt=end).count(),
        "decks_built": UserDeck.objects.filter(created_at__gte=start, created_at__lt=end).count(),
        "commanders": [_card(cards[pk], games=n, wins=won_with[pk]) for pk, n in played.most_common(SITE_TOP) if pk in cards],
        "precons": [
            {
                "name": top_precons[pk].name, "slug": top_precons[pk].slug, "games": n, "wins": precon_wins[pk],
                "art": (top_precons[pk].face_commander.image_art_crop or top_precons[pk].face_commander.image_normal)
                if top_precons[pk].face_commander else "",
            }
            for pk, n in by_precon.most_common(SITE_TOP) if pk in top_precons
        ],
        "colors": {c: colors[c] for c in COLORS + "C" if colors[c]},
        "longest_game": records["longest"] or None,
        "fastest_win": records["fastest"] or None,
        "cards": {
            "played": sum(numbers["cards"].values()),
            "top": [_card(images[name], times=n) if name in images else {"name": name, "art": "", "image": "", "times": n}
                    for name, n in top_cards],
        },
        "dice": {k: numbers["totals"][k] for k in ("rolls", "d20", "nat20", "nat1", "coins", "heads")},
        "busiest_month": {"month": months.most_common(1)[0][0], "games": months.most_common(1)[0][1]} if months else None,
    }


def _not_found():
    return Response({"detail": "not_found"}, status=status.HTTP_404_NOT_FOUND)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def my_recap(request, year: int):
    """A retrospectiva da conta no ano (de 2026 até o ano atual)."""
    if year not in years():
        return _not_found()
    key = f"recap:{year}:{request.user.pk}"
    data = cache.get(key)
    if data is None:
        data = build_personal(request.user, year)
        cache.set(key, data, CACHE_SECONDS)
    return Response(data)


@api_view(["GET"])
@permission_classes([AllowAny])
def site_recap(request, year: int):
    """O site inteiro no ano, em números (aberto a todos)."""
    if year not in years():
        return _not_found()
    key = f"recap:{year}:site"
    data = cache.get(key)
    if data is None:
        data = build_site(year)
        cache.set(key, data, SITE_CACHE_SECONDS)
    return Response(data)
