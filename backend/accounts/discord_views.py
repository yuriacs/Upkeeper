"""Rotas do site ligadas ao servidor do Discord (accounts/discord_posts.py e discord_commands.py)."""

import json
import logging

from django.http import HttpResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from config.throttles import AccountThrottle

from . import discord_api, discord_commands, discord_posts, discord_roles
from .discord_posts import LfgError

log = logging.getLogger(__name__)


def _error(code: str, http=status.HTTP_400_BAD_REQUEST):
    return Response({"detail": code, "code": code}, status=http)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([AccountThrottle])
def table_lfg(request, code: str):
    """Chama gente para a mesa no #procurando-mesa (quem está sentado, mesa aberta com vaga)."""
    from tables import state, store

    if not discord_api.enabled():
        return _error("not_configured", status.HTTP_404_NOT_FOUND)
    table = state.TABLES.get(code)
    if table is None:
        data = store.load_table_sync(code) if state.valid_code(code) else None
        if data is None:
            return _error("not_found", status.HTTP_404_NOT_FOUND)
        table = state.Table(data)
    try:
        discord_posts.post_lfg(table, request.user)
    except LfgError as err:
        return _error(err.code)
    except discord_api.DiscordError:
        log.warning("discord: falha ao chamar jogadores", exc_info=True)
        return _error("discord_error", status.HTTP_502_BAD_GATEWAY)
    return Response({"posted": True})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def table_voice(request, code: str):
    """Sala de voz da mesa no servidor do Discord (cria na primeira vez): {"url"}."""
    from django.core.cache import cache

    from tables import state

    from . import discord_tables

    table = state.TABLES.get(code)
    if table is None:
        return _error("not_found", status.HTTP_404_NOT_FOUND)
    if not cache.add(f"discord:voice:{request.user.pk}", 1, 5):  # clique duplo não cria duas salas
        return _error("too_soon")
    try:
        return Response({"url": discord_tables.open_voice(table, request.user.pk)})
    except discord_tables.VoiceError as err:
        return _error(str(err), status.HTTP_404_NOT_FOUND if str(err) == "not_configured" else status.HTTP_400_BAD_REQUEST)
    except discord_api.DiscordError:
        log.warning("discord: falha ao criar a sala de voz", exc_info=True)
        return _error("discord_error", status.HTTP_502_BAD_GATEWAY)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([AccountThrottle])
def share_image(request):
    """Posta no #resultados-e-replays uma imagem que o site gerou: {"kind", "image" (PNG)}."""
    if not discord_api.enabled():
        return _error("not_configured", status.HTTP_404_NOT_FOUND)
    upload = request.FILES.get("image")
    if upload is None or upload.size > discord_posts.SHARE_MAX_BYTES:
        return _error("bad_image")
    try:
        discord_posts.post_image(request.user, request.data.get("kind"), upload.read())
    except LfgError as err:
        return _error(err.code)
    except discord_api.DiscordError:
        log.warning("discord: falha ao compartilhar imagem", exc_info=True)
        return _error("discord_error", status.HTTP_502_BAD_GATEWAY)
    return Response({"posted": True})


@csrf_exempt
@require_POST
def interactions(request):
    """Comandos do bot (discord_commands.py). Só aceita o que o Discord assinou."""
    body = request.body
    if not discord_commands.verify(
        request.headers.get("X-Signature-Ed25519", ""), request.headers.get("X-Signature-Timestamp", ""), body
    ):
        return HttpResponse("invalid request signature", status=401)
    try:
        data = json.loads(body)
    except ValueError:
        return HttpResponse(status=400)
    kind = data.get("type")
    if kind == discord_commands.PING:
        return JsonResponse({"type": discord_commands.PONG})
    if kind == discord_commands.AUTOCOMPLETE:
        focused = next((o for o in data.get("data", {}).get("options", []) if o.get("focused")), {})
        try:
            choices = discord_commands.card_choices(str(focused.get("value") or ""))
        except Exception:
            choices = []
        return JsonResponse({"type": discord_commands.CHOICES, "data": {"choices": choices}})
    if kind == discord_commands.COMMAND:
        discord_roles._in_background(discord_commands.follow_up, data)
        return JsonResponse({"type": discord_commands.DEFERRED})
    return HttpResponse(status=400)


def linked_roles_start(request):
    """Linked Roles Verification URL do Developer Portal: manda para o Discord pedir a permissão."""
    from django.http import HttpResponseNotFound, HttpResponseRedirect

    from . import discord_linked

    if not discord_linked.enabled():
        return HttpResponseNotFound("Linked Roles não configurado")
    return HttpResponseRedirect(discord_linked.start_url())


def linked_roles_callback(request):
    """Volta do Discord: grava partidas, vitórias e rating e leva para Minha conta com o resultado."""
    from django.conf import settings
    from django.http import HttpResponseRedirect

    from . import discord_linked

    result = "error"
    if discord_linked.enabled() and request.GET.get("code"):
        result = discord_linked.complete(request.GET["code"], request.GET.get("state", ""))
    return HttpResponseRedirect(f"{settings.FRONTEND_URL}/account?linked_roles={result}")
