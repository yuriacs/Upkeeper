"""
API dos grupos de jogo. Só os membros veem o grupo (membros, ranking, partidas e decks); quem tem o
código vê só o nome e quantos são, para decidir se entra.
"""

from collections import defaultdict

from django.db import transaction
from django.db.models import Count, Prefetch
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import CODE_LENGTH, Playgroup, PlaygroupMember, new_code

MAX_MEMBERS = 30
MAX_GROUPS = 10  # grupos de que uma pessoa participa
NAME_MAX = 40
GAMES_SHOWN = 30  # partidas no histórico do grupo
GAMES_COUNTED = 500  # partidas mais recentes que entram no ranking e nos decks


def _error(code: str, http=status.HTTP_400_BAD_REQUEST):
    return Response({"detail": code, "code": code}, status=http)


def _name(data) -> str | None:
    name = data.get("name") if isinstance(data, dict) else None
    name = " ".join(name.split()) if isinstance(name, str) else ""
    return name if 1 <= len(name) <= NAME_MAX else None


def _membership(request, pk) -> tuple[Playgroup, PlaygroupMember]:
    group = get_object_or_404(Playgroup, pk=pk)
    me = group.members.filter(user=request.user).first()
    if me is None:
        from django.http import Http404

        raise Http404  # quem não é do grupo nem fica sabendo que ele existe
    return group, me


def _summary(group: Playgroup, me: PlaygroupMember | None, members: int) -> dict:
    return {"id": group.pk, "name": group.name, "members": members, "owner": bool(me and me.owner)}


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def groups(request):
    """Meus grupos (GET) ou um grupo novo, com quem criou como dono (POST {"name"})."""
    mine = PlaygroupMember.objects.filter(user=request.user).select_related("group")
    if request.method == "GET":
        counts = dict(
            PlaygroupMember.objects.filter(group__in=[m.group_id for m in mine])
            .values_list("group")
            .annotate(n=Count("id"))
        )
        return Response([_summary(m.group, m, counts.get(m.group_id, 1)) for m in mine])
    name = _name(request.data)
    if name is None:
        return _error("bad_name")
    if mine.count() >= MAX_GROUPS:
        return _error("too_many_groups")
    with transaction.atomic():
        group = Playgroup.objects.create(name=name)
        me = PlaygroupMember.objects.create(group=group, user=request.user, owner=True)
    return Response(_summary(group, me, 1), status=status.HTTP_201_CREATED)


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def join(request, code):
    """Convite: o nome do grupo e quantos são (GET); entrar no grupo (POST)."""
    group = get_object_or_404(Playgroup, code=code.strip().upper()[:CODE_LENGTH])
    members = group.members.count()
    me = group.members.filter(user=request.user).first()
    if request.method == "GET":
        return Response({**_summary(group, me, members), "joined": me is not None})
    if me is None:
        if members >= MAX_MEMBERS:
            return _error("group_full")
        if PlaygroupMember.objects.filter(user=request.user).count() >= MAX_GROUPS:
            return _error("too_many_groups")
        PlaygroupMember.objects.get_or_create(group=group, user=request.user)
    return Response({"id": group.pk})


@api_view(["GET", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def group(request, pk):
    """O grupo (GET), trocar o nome (PATCH, dono) ou apagar o grupo (DELETE, dono)."""
    group, me = _membership(request, pk)
    if request.method == "PATCH":
        if not me.owner:
            return _error("not_owner", status.HTTP_403_FORBIDDEN)
        name = _name(request.data)
        if name is None:
            return _error("bad_name")
        group.name = name
        group.save(update_fields=["name"])
    elif request.method == "DELETE":
        if not me.owner:
            return _error("not_owner", status.HTTP_403_FORBIDDEN)
        group.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    return Response(group_detail(group, me))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def leave(request, pk):
    """Sair do grupo. O dono que sai passa o grupo para o membro mais antigo; o último apaga o grupo."""
    group, me = _membership(request, pk)
    with transaction.atomic():
        me.delete()
        rest = group.members.order_by("joined_at", "id")
        if not rest.exists():
            group.delete()
        elif me.owner and not rest.filter(owner=True).exists():
            first = rest.first()
            first.owner = True
            first.save(update_fields=["owner"])
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def remove(request, pk):
    """O dono tira um membro do grupo ({"user": id})."""
    group, me = _membership(request, pk)
    if not me.owner:
        return _error("not_owner", status.HTTP_403_FORBIDDEN)
    target = group.members.filter(user_id=request.data.get("user")).exclude(pk=me.pk).first()
    if target is None:
        return _error("not_member")
    target.delete()
    return Response(group_detail(group, me))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def new_invite(request, pk):
    """O dono troca o código de convite (o antigo deixa de valer)."""
    group, me = _membership(request, pk)
    if not me.owner:
        return _error("not_owner", status.HTTP_403_FORBIDDEN)
    group.code = new_code()
    group.save(update_fields=["code"])
    return Response(group_detail(group, me))


# ---- ranking, partidas e decks ------------------------------------------------------------------


def group_games(member_ids: set[int]) -> list:
    """
    Partidas de mesa entre membros do grupo, da mais nova para a mais antiga: todos os jogadores
    eram do grupo (conta excluída não conta) e jogaram pelo menos dois.
    """
    from tables.models import TableResult, TableResultEntry

    if len(member_ids) < 2:
        return []
    candidates = (
        TableResultEntry.objects.filter(player_id__in=member_ids)
        .values("result")
        .annotate(n=Count("id"))
        .filter(n__gte=2)
        .order_by("-result")
        .values_list("result", flat=True)[:GAMES_COUNTED]
    )
    loaded = "player", "deck__edition", "deck__face_commander", "user_deck__owner", "user_deck__face_commander"
    results = (
        TableResult.objects.filter(pk__in=list(candidates))
        .prefetch_related(Prefetch("entries", queryset=TableResultEntry.objects.select_related(*loaded)))
        .order_by("-finished_at", "-pk")
    )
    return [r for r in results if all(e.player_id in member_ids for e in r.entries.all())]


def group_detail(group: Playgroup, me: PlaygroupMember) -> dict:
    from decks.serializers import DrawEntrySerializer

    members = list(group.members.select_related("user"))
    ids = {m.user_id for m in members}
    games = group_games(ids)
    deck_of = DrawEntrySerializer().get_deck
    decks_cache: dict[tuple, dict | None] = {}

    def deck(entry):
        key = (entry.deck_id, entry.user_deck_id)
        if key not in decks_cache:
            decks_cache[key] = deck_of(entry)
        return decks_cache[key]

    played, won = defaultdict(int), defaultdict(int)
    by_deck: dict[int, dict] = defaultdict(dict)  # jogador → {slug: {"deck", "games", "wins"}}
    for r in games:
        for e in r.entries.all():
            played[e.player_id] += 1
            won[e.player_id] += e.won
            d = deck(e)
            if d:
                row = by_deck[e.player_id].setdefault(d["slug"], {"deck": d, "games": 0, "wins": 0})
                row["games"] += 1
                row["wins"] += e.won
    ranking = sorted(
        (
            {"user": m.user_id, "games": played[m.user_id], "wins": won[m.user_id]}
            for m in members
            if played[m.user_id]
        ),
        key=lambda r: (-r["wins"], -(r["wins"] / r["games"]), r["games"]),
    )
    return {
        "id": group.pk,
        "name": group.name,
        "code": group.code,
        "owner": me.owner,
        "you": me.user_id,
        "max_members": MAX_MEMBERS,
        "members": [
            {"id": m.user_id, "username": m.user.username, "owner": m.owner, "joined_at": m.joined_at.isoformat()}
            for m in members
        ],
        "ranking": ranking,
        "games_total": len(games),
        "games": [
            {
                "id": r.pk,
                "finished_at": r.finished_at.isoformat(),
                "turns": r.turns,
                "players": [{"user": e.player_id, "deck": deck(e), "won": e.won} for e in r.entries.all()],
            }
            for r in games[:GAMES_SHOWN]
        ],
        "decks": {
            str(uid): sorted(rows.values(), key=lambda x: (-x["games"], -x["wins"])) for uid, rows in by_deck.items()
        },
    }
