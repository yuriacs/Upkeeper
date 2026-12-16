"""
Vitrine do perfil público: o que a pessoa escolheu destacar no topo (um comandante, um deck e até
três conquistas já ganhas). Sem comandante escolhido, aparece o mais jogado.
"""

from django.core.cache import cache
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import ProfileShowcase

MAX_ACHIEVEMENTS = 3
MAX_DECKS = 200  # decks oferecidos na escolha (os mais recentes)


def commander_tiles(rows, decks) -> dict[str, dict]:
    """Comandantes que dá para destacar, por nome: os já jogados (mais jogado primeiro) e os dos decks da pessoa."""
    from .profile import commander_of

    tiles: dict[str, dict] = {}

    def add(card):
        return tiles.setdefault(
            card.name,
            {"name": card.name, "image": card.image_art_crop or card.image_normal, "games": 0, "wins": 0},
        )

    for entry, won in rows:
        if (card := commander_of(entry)) is not None:
            tile = add(card)
            tile["games"] += 1
            tile["wins"] += int(won)
    tiles = dict(sorted(tiles.items(), key=lambda kv: -kv[1]["games"]))
    for deck in decks:
        if deck.face_commander:
            add(deck.face_commander)
    return tiles


def build(user, rows, decks, earned: set[str]) -> dict:
    """O que aparece no perfil. Escolha que deixou de valer (deck apagado, comandante sumiu) cai fora."""
    from pools.serializers import UserDeckSummarySerializer

    chosen = ProfileShowcase.objects.filter(user=user).first() or ProfileShowcase(user=user)
    tiles = commander_tiles(rows, decks)
    played = next((t for t in tiles.values() if t["games"]), None)
    deck = next((d for d in decks if d.pk == chosen.deck_id), None)
    return {
        "commander": tiles.get(chosen.commander) or played,
        "deck": public_deck(UserDeckSummarySerializer(deck).data) if deck else None,
        "achievements": [k for k in chosen.achievements if k in earned][:MAX_ACHIEVEMENTS],
    }


def public_deck(data: dict) -> dict:
    """Resumo do deck para os outros: sem a pasta e as etiquetas (organização do Meu pool, só do dono)."""
    return {k: v for k, v in data.items() if k not in ("folder", "tags")}


def _decks(user):
    from pools.models import UserDeck

    return list(UserDeck.objects.filter(owner=user).select_related("owner", "face_commander").order_by("-updated_at"))


@api_view(["GET", "PUT"])
@permission_classes([IsAuthenticated])
def me_showcase(request):
    """
    A escolha da conta e as opções para o editor. PUT {"commander": nome ou "", "deck": id ou null,
    "achievements": [chave, ...]} troca a escolha inteira.
    """
    from .profile import build_profile, games_of

    user = request.user
    decks = _decks(user)
    tiles = commander_tiles(games_of(user), decks)
    if request.method == "PUT":
        commander, deck, keys = (request.data.get(k) for k in ("commander", "deck", "achievements"))
        mine = {str(d.pk): d for d in decks}
        earned = {a["key"] for a in build_profile(user)["achievements"] if a["earned"]}
        valid = (
            isinstance(commander, str)
            and (not commander or commander in tiles)
            and (deck is None or str(deck) in mine)
            and isinstance(keys, list)
            and len(keys) <= MAX_ACHIEVEMENTS
            and all(isinstance(k, str) and k in earned for k in keys)
            and len(set(keys)) == len(keys)
        )
        if not valid:
            return Response({"detail": "bad_showcase", "code": "bad_showcase"}, status=status.HTTP_400_BAD_REQUEST)
        ProfileShowcase.objects.update_or_create(
            user=user,
            defaults={"commander": commander, "deck": mine.get(str(deck)), "achievements": keys},
        )
        cache.delete(f"profile:{user.pk}")
    chosen = ProfileShowcase.objects.filter(user=user).first() or ProfileShowcase(user=user)
    return Response({
        "commander": chosen.commander if chosen.commander in tiles else "",
        "deck": str(chosen.deck_id) if chosen.deck_id else None,
        "achievements": chosen.achievements,
        "options": {
            "commanders": [{"name": t["name"], "image": t["image"]} for t in tiles.values()],
            "decks": [{"id": str(d.pk), "name": d.name} for d in decks[:MAX_DECKS]],
        },
    })
