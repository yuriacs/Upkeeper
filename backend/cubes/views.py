"""
API dos cubos e dos drafts. Os cubos são de quem criou; o draft em si roda pelo WebSocket
(cubes/consumers.py) — aqui só se cria, lista e apaga.
"""

from datetime import timedelta

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from config.throttles import CubeThrottle
from pools.services.decklist import DecklistError

from . import draft as engine
from . import services
from .models import Cube, Draft, DraftSeat, new_draft_code

MAX_CUBES = 20
MAX_OPEN_DRAFTS = 5  # drafts que a pessoa criou e ainda existem
DRAFT_DAYS = 14  # drafts mais velhos que isso são apagados
NAME_MAX = 60


def _error(code: str, http=status.HTTP_400_BAD_REQUEST):
    return Response({"detail": code, "code": code}, status=http)


def _summary(cube: Cube) -> dict:
    return {
        "id": cube.pk,
        "name": cube.name,
        "kind": cube.kind,
        "size": len(cube.cards),
        "source": cube.source,
        "updated_at": cube.updated_at,
    }


def _clean_name(value) -> str | None:
    name = " ".join(value.split()) if isinstance(value, str) else ""
    return name[:NAME_MAX] if name else None


def _cards_from(data) -> tuple[list[int], str]:
    """As cartas do pedido: {"cubecobra": link ou id} ou {"text": lista}. Levanta DecklistError."""
    link = data.get("cubecobra")
    if isinstance(link, str) and link.strip():
        cube_id = services.cubecobra_id(link)
        if cube_id is None:
            raise DecklistError("That is not a CubeCobra link.")
        text = services.fetch_cubecobra(cube_id)
        source = f"cubecobra:{cube_id}"
    else:
        text, source = data.get("text"), ""
    return services.resolve_cube(services.parse_cube(text)), source


def _deck_error(exc: DecklistError):
    return Response({"detail": str(exc), "errors": exc.details}, status=status.HTTP_400_BAD_REQUEST)


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([CubeThrottle])
def cubes(request):
    """Meus cubos (GET) ou um cubo novo (POST {"name", "kind", "text" | "cubecobra"})."""
    mine = Cube.objects.filter(owner=request.user)
    if request.method == "GET":
        return Response([_summary(c) for c in mine])
    data = request.data if isinstance(request.data, dict) else {}
    name = _clean_name(data.get("name"))
    kind = data.get("kind")
    if name is None:
        return _error("bad_name")
    if kind not in Cube.Kind.values:
        return _error("bad_kind")
    if mine.count() >= MAX_CUBES:
        return _error("too_many_cubes")
    try:
        cards, source = _cards_from(data)
    except DecklistError as exc:
        return _deck_error(exc)
    cube = Cube.objects.create(owner=request.user, name=name, kind=kind, cards=cards, source=source)
    return Response(_summary(cube), status=status.HTTP_201_CREATED)


@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
@throttle_classes([CubeThrottle])
def cube(request, pk):
    """Um cubo meu, com as cartas (GET); renomear, trocar o formato ou a lista (PATCH); apagar."""
    cube = get_object_or_404(Cube, pk=pk, owner=request.user)
    if request.method == "DELETE":
        cube.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    if request.method == "PATCH":
        data = request.data if isinstance(request.data, dict) else {}
        if "name" in data:
            name = _clean_name(data["name"])
            if name is None:
                return _error("bad_name")
            cube.name = name
        if "kind" in data:
            if data["kind"] not in Cube.Kind.values:
                return _error("bad_kind")
            cube.kind = data["kind"]
        if data.get("text") or data.get("cubecobra"):
            try:
                cube.cards, cube.source = _cards_from(data)
            except DecklistError as exc:
                return _deck_error(exc)
        cube.save()
    cards = services.cube_snapshot(cube.cards)
    return Response({**_summary(cube), "cards": cards, "commanders": sum(1 for c in cards if c["cmd"])})


def _cleanup() -> None:
    old = Draft.objects.filter(updated_at__lt=timezone.now() - timedelta(days=DRAFT_DAYS))
    for code in old.values_list("code", flat=True):
        engine.DRAFTS.pop(code, None)
    old.delete()


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def start_draft(request, pk):
    """Abre um draft com este cubo (POST {"packs", "size", "commanders"}); quem criou já está sentado."""
    cube = get_object_or_404(Cube, pk=pk, owner=request.user)
    _cleanup()
    if Draft.objects.filter(host=request.user).count() >= MAX_OPEN_DRAFTS:
        return _error("too_many_drafts")
    cards = services.cube_snapshot(cube.cards)
    if len(cards) < services.MIN_CARDS:
        return _error("cube_too_small")
    with transaction.atomic():
        code = new_draft_code()
        while Draft.objects.filter(code=code).exists():
            code = new_draft_code()
        data = engine.new_draft(
            code,
            request.user.id,
            request.user.username,
            {"id": cube.pk, "name": cube.name, "kind": cube.kind},
            cards,
            request.data if isinstance(request.data, dict) else {},
        )
        Draft.objects.create(code=code, host=request.user, data=data)
        DraftSeat.objects.create(draft_id=code, user=request.user)
    return Response({"code": code}, status=status.HTTP_201_CREATED)


def _draft_summary(draft: Draft, uid: int) -> dict:
    state = engine.DRAFTS.get(draft.code)
    data = state.data if state else draft.data
    return {
        "code": draft.code,
        "cube": (data.get("cube") or {}).get("name", ""),
        "kind": (data.get("cube") or {}).get("kind", "classic"),
        "status": data.get("status", "lobby"),
        "players": [p["name"] for p in data.get("players", [])],
        "host": draft.host_id == uid,
        "deck": str(uid) in (data.get("decks") or {}),
        "created_at": draft.created_at,
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def drafts(request):
    """Os drafts de que participo (os mais recentes primeiro)."""
    rows = Draft.objects.filter(seats__user=request.user).order_by("-created_at")[:20]
    return Response([_draft_summary(d, request.user.id) for d in rows])


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def draft(request, code):
    """Quem criou apaga o draft; quem só entrou sai da lista dele."""
    row = get_object_or_404(Draft, code=code.upper(), seats__user=request.user)
    if row.host_id == request.user.id:
        engine.DRAFTS.pop(row.code, None)
        row.delete()
    else:
        DraftSeat.objects.filter(draft=row, user=request.user).delete()
    return Response(status=status.HTTP_204_NO_CONTENT)
