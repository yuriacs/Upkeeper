"""
/api/pilot/key/: a IA da conta (Minha conta → Minha IA).

- GET: {"pilot": {"name", "prefix", "created_at"} ou null, "allowed": é apoiador com apoio ativo,
  "upkeeper": {"enabled", "daily", "left"}: a IA do Upkeeper (Gemini) e as partidas que ainda cabem hoje}.
- POST {"name"}: cria a chave (ou troca a antiga). A resposta traz "key" uma única vez.
  Só apoiadores (403 "not_supporter"); trocar o nome e apagar valem para todos.
- PATCH {"name"}: só troca o nome.
- DELETE: apaga a chave (a IA para de funcionar na hora).
"""

from datetime import timedelta

from django.conf import settings
from django.db.models import Sum
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response

from . import keys, server
from .models import PilotKey, UpkeeperAIDay


def _row(row: PilotKey | None) -> dict | None:
    if row is None:
        return None
    return {"name": row.name, "prefix": row.prefix, "created_at": row.created_at}


@api_view(["GET", "POST", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def my_pilot(request):
    user = request.user
    if request.method == "GET":
        daily = settings.UPKEEPER_AI_DAILY
        return Response({
            "pilot": _row(PilotKey.objects.filter(user=user).first()),
            "allowed": keys.allowed(user),
            "upkeeper": {"enabled": server.enabled(), "daily": daily,
                         "left": max(0, daily - server.games_today(user.id))},
        })  # fmt: skip
    if request.method == "DELETE":
        keys.revoke(user)
        return Response(status=204)
    name = keys.clean_name(request.data.get("name"))
    if name is None:
        return Response({"detail": "name"}, status=400)
    if request.method == "PATCH":
        row = keys.rename(user, name)
        if row is None:
            return Response({"detail": "no_key"}, status=404)
        return Response(_row(row))
    if not keys.allowed(user):
        return Response({"detail": "not_supporter", "code": "not_supporter"}, status=403)
    row, key = keys.create(user, name)
    return Response({**_row(row), "key": key}, status=201)


USAGE_DAYS = 30
USAGE_FIELDS = ["games", "calls", "failed", "tokens_in", "tokens_out", "ms"]


def _cost(tokens_in: int, tokens_out: int) -> float | None:
    if not (settings.GEMINI_PRICE_INPUT or settings.GEMINI_PRICE_OUTPUT):
        return None
    return round(tokens_in / 1e6 * settings.GEMINI_PRICE_INPUT + tokens_out / 1e6 * settings.GEMINI_PRICE_OUTPUT, 4)


@api_view(["GET"])
@permission_classes([IsAdminUser])
def upkeeper_usage(request):
    """Painel do admin: a IA do Upkeeper nos últimos 30 dias (partidas, pedidos, tokens e custo), dia a dia."""
    today = timezone.localdate()
    start = today - timedelta(days=USAGE_DAYS - 1)
    recent = UpkeeperAIDay.objects.filter(day__gte=start)
    totals = {k: v or 0 for k, v in recent.aggregate(**{f: Sum(f) for f in USAGE_FIELDS}).items()}
    per_day = {r["day"]: r for r in recent.values("day").annotate(**{f: Sum(f) for f in USAGE_FIELDS})}
    days = []
    for i in range(USAGE_DAYS):
        day = start + timedelta(days=i)
        values = {f: (per_day.get(day) or {}).get(f) or 0 for f in USAGE_FIELDS}
        days.append({"date": day.isoformat(), **values, "cost": _cost(values["tokens_in"], values["tokens_out"])})
    cost = _cost(totals["tokens_in"], totals["tokens_out"])
    games = totals["games"]
    return Response({
        "days": USAGE_DAYS,
        "ai": {"enabled": server.enabled(), "model": server.model(), "prices_set": cost is not None,
               "daily": settings.UPKEEPER_AI_DAILY, "running": server.running(),
               "max_running": settings.UPKEEPER_AI_RUNNING, "calls_per_game": settings.UPKEEPER_AI_CALLS,
               "game_tokens": settings.UPKEEPER_AI_GAME_TOKENS, "day_tokens": settings.UPKEEPER_AI_DAY_TOKENS,
               "thinking": settings.GEMINI_PILOT_THINKING},
        "totals": {**totals, "cost": cost, "players": recent.values("user").distinct().count()},
        "per_game": {
            "calls": round(totals["calls"] / games, 1) if games else 0,
            "cost": round(cost / games, 4) if cost is not None and games else None,
            "tokens": round((totals["tokens_in"] + totals["tokens_out"]) / games) if games else 0,
        },
        "by_day": days,
    })  # fmt: skip
