"""
API dos grupos de jogo. Só os membros veem o grupo (membros, ranking, partidas e decks); quem tem o
código vê só o nome e quantos são, para decidir se entra.
"""

from collections import defaultdict
from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Prefetch
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import CODE_LENGTH, Playgroup, PlaygroupGame, PlaygroupGamePlayer, PlaygroupMember, new_code

MAX_MEMBERS = 30
MAX_GROUPS = 10  # grupos de que uma pessoa participa
NAME_MAX = 40
GAMES_SHOWN = 30  # partidas no histórico do grupo
GAMES_COUNTED = 500  # partidas mais recentes que entram no ranking e nos decks
GAME_PLAYERS = (2, 8)  # jogadores numa partida presencial
GAMES_PER_DAY = 30  # partidas presenciais registradas por grupo em 24 horas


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
        _, created = PlaygroupMember.objects.get_or_create(group=group, user=request.user)
        if created:
            from accounts import push

            owners = group.members.filter(owner=True).values_list("user_id", flat=True)
            push.notify(owners, "group_join", f"/playgroups/{group.pk}", name=request.user.username, group=group.name)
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


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def record_game(request, pk):
    """
    Registra uma partida presencial (contador de vida do app): {"players": [{"user", "won"}], "turns"}.
    Todos são membros, quem registra jogou e só um ganhou. Conta só no ranking do grupo.
    """
    group, me = _membership(request, pk)
    players = request.data.get("players") if isinstance(request.data, dict) else None
    if not isinstance(players, list) or not GAME_PLAYERS[0] <= len(players) <= GAME_PLAYERS[1]:
        return _error("bad_players")
    try:
        rows = [(int(p["user"]), bool(p.get("won"))) for p in players]
    except (KeyError, TypeError, ValueError):
        return _error("bad_players")
    ids = [u for u, _ in rows]
    members = set(group.members.values_list("user_id", flat=True))
    if len(set(ids)) != len(ids) or not set(ids) <= members or me.user_id not in ids:
        return _error("bad_players")
    if sum(won for _, won in rows) != 1:
        return _error("one_winner")
    since = timezone.now() - timedelta(days=1)
    if group.games.filter(finished_at__gte=since).count() >= GAMES_PER_DAY:
        return _error("too_many_games", status.HTTP_429_TOO_MANY_REQUESTS)
    try:
        turns = max(0, min(int(request.data.get("turns") or 0), 999))
    except (TypeError, ValueError):
        turns = 0
    with transaction.atomic():
        game = PlaygroupGame.objects.create(group=group, recorded_by=request.user, turns=turns)
        PlaygroupGamePlayer.objects.bulk_create(PlaygroupGamePlayer(game=game, user_id=u, won=won) for u, won in rows)
    return Response(group_detail(group, me), status=status.HTTP_201_CREATED)


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def delete_game(request, pk, game_id):
    """Apaga uma partida presencial (quem registrou ou o dono do grupo)."""
    group, me = _membership(request, pk)
    game = get_object_or_404(PlaygroupGame, pk=game_id, group=group)
    if not me.owner and game.recorded_by_id != me.user_id:
        return _error("not_owner", status.HTTP_403_FORBIDDEN)
    game.delete()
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
    table_games = group_games(ids)
    in_person = [
        g
        for g in group.games.prefetch_related("players")[:GAMES_COUNTED]
        if all(p.user_id in ids for p in g.players.all())
    ]
    deck_of = DrawEntrySerializer().get_deck
    decks_cache: dict[tuple, dict | None] = {}

    def deck(entry):
        key = (entry.deck_id, entry.user_deck_id)
        if key not in decks_cache:
            decks_cache[key] = deck_of(entry)
        return decks_cache[key]

    # As duas fontes no mesmo formato: id, data, turnos, presencial, jogadores (conta, deck, ganhou)
    games = sorted(
        [
            {
                "id": r.pk,
                "finished_at": r.finished_at,
                "turns": r.turns,
                "in_person": False,
                "can_delete": False,
                "players": [{"user": e.player_id, "deck": deck(e), "won": e.won} for e in r.entries.all()],
            }
            for r in table_games
        ]
        + [
            {
                "id": g.pk,
                "finished_at": g.finished_at,
                "turns": g.turns,
                "in_person": True,
                "can_delete": me.owner or g.recorded_by_id == me.user_id,
                "players": [{"user": p.user_id, "deck": None, "won": p.won} for p in g.players.all()],
            }
            for g in in_person
        ],
        key=lambda g: g["finished_at"],
        reverse=True,
    )
    played, won = defaultdict(int), defaultdict(int)
    by_deck: dict[int, dict] = defaultdict(dict)  # jogador → {slug: {"deck", "games", "wins"}}
    for r in games:
        for e in r["players"]:
            played[e["user"]] += 1
            won[e["user"]] += e["won"]
            d = e["deck"]
            if d:
                row = by_deck[e["user"]].setdefault(d["slug"], {"deck": d, "games": 0, "wins": 0})
                row["games"] += 1
                row["wins"] += e["won"]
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
        "games": [{**g, "finished_at": g["finished_at"].isoformat()} for g in games[:GAMES_SHOWN]],
        "decks": {
            str(uid): sorted(rows.values(), key=lambda x: (-x["games"], -x["wins"])) for uid, rows in by_deck.items()
        },
    }
