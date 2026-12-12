"""
Linked Roles do Discord: o perfil da pessoa no servidor mostra, verificado, quantas partidas jogou,
quantas venceu e o rating das mesas no Upkeeper, e dá para criar cargos que exigem, por exemplo,
10 partidas (Configurações do servidor > Cargos > Links).

Fluxo: no Discord, a pessoa escolhe o cargo com link e é mandada para /api/discord/linked-roles/
(a "Linked Roles Verification URL" do Developer Portal). O site pede ao Discord a permissão
role_connections.write, acha a conta do site pelo Discord ligado (SocialAccount) e grava os números.
Para atualizar depois de cada partida, guarda o refresh token do Discord criptografado
(DiscordRoleLink, só o servidor abre). Desligar no Discord, ou desligar o Discord da conta, apaga.
Os tipos de número (partidas, vitórias, rating) são registrados por discord-server/setup_server.py.
"""

import base64
import hashlib
import json
import logging
import secrets
import urllib.error
import urllib.parse
import urllib.request

from django.conf import settings
from django.core.cache import cache

log = logging.getLogger(__name__)

API = "https://discord.com/api/v10"
SCOPE = "identify role_connections.write"
STATE_KEY = "discord:linked:state:{}"


class LinkedError(Exception):
    pass


def client() -> tuple[str, str]:
    cfg = settings.OAUTH_CLIENTS.get("discord") or {}
    return cfg.get("id") or "", cfg.get("secret") or ""


def enabled() -> bool:
    return all(client()) and bool(settings.PUBLIC_API_BASE)


def redirect_uri() -> str:
    return f"{settings.PUBLIC_API_BASE}/api/discord/linked-roles/callback/"


def _fernet():
    from cryptography.fernet import Fernet

    key = hashlib.sha256(b"discord-linked-roles:" + settings.SECRET_KEY.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def _http(method: str, url: str, *, form: dict | None = None, body: dict | None = None, token: str | None = None):
    headers = {"User-Agent": "Upkeeper (https://www.upkeeper.online, 1)", "Accept": "application/json"}
    data = None
    if form is not None:
        data = urllib.parse.urlencode(form).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    elif body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            return res.status, json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as exc:
        try:
            return exc.code, json.loads(exc.read() or b"{}")
        except ValueError:
            return exc.code, {}
    except (urllib.error.URLError, TimeoutError, OSError):
        raise LinkedError("network")


def start_url() -> str:
    state = secrets.token_urlsafe(24)
    cache.set(STATE_KEY.format(state), 1, 600)
    cid, _ = client()
    params = {"client_id": cid, "redirect_uri": redirect_uri(), "response_type": "code", "scope": SCOPE,
              "state": state, "prompt": "consent"}
    return f"https://discord.com/oauth2/authorize?{urllib.parse.urlencode(params)}"


def _token(form: dict) -> dict:
    cid, secret = client()
    status, data = _http("POST", f"{API}/oauth2/token", form={**form, "client_id": cid, "client_secret": secret})
    if status != 200 or "access_token" not in data:
        raise LinkedError("token")
    return data


def stats(user_id: int) -> dict[str, str]:
    """Os números que o Discord mostra (texto, como a API pede)."""
    from decks.models import PlayerRating, RankingRow
    from tables.models import TableResultEntry

    games = TableResultEntry.objects.filter(player_id=user_id)
    rating = (
        PlayerRating.objects.filter(source=RankingRow.SOURCE_TABLES, size=0, user_id=user_id)
        .values_list("rating", flat=True).first()
    )
    return {
        "partidas": str(games.count()),
        "vitorias": str(games.filter(won=True).count()),
        "rating": str(round(rating)) if rating is not None else "0",
    }


def push(user, access_token: str) -> None:
    cid, _ = client()
    data = stats(user.pk)
    body = {"platform_name": "Upkeeper", "platform_username": user.username, "metadata": data}
    status, _ = _http("PUT", f"{API}/users/@me/applications/{cid}/role-connection", body=body, token=access_token)
    if status != 200:
        raise LinkedError(f"push {status}")


def _save(user_id: int, refresh_token: str) -> None:
    from .models import DiscordRoleLink

    DiscordRoleLink.objects.update_or_create(
        user_id=user_id, defaults={"token": _fernet().encrypt(refresh_token.encode())}
    )


def complete(code: str, state: str) -> str:
    """
    Volta do Discord: grava os números e devolve "ok", "not_linked" (Discord não ligado a nenhuma
    conta do site) ou "error".
    """
    from .models import SocialAccount

    if not state or not cache.get(STATE_KEY.format(state)):
        return "error"
    cache.delete(STATE_KEY.format(state))
    try:
        tokens = _token({"grant_type": "authorization_code", "code": code, "redirect_uri": redirect_uri()})
        status, me = _http("GET", f"{API}/users/@me", token=tokens["access_token"])
        if status != 200:
            return "error"
        link = (
            SocialAccount.objects.filter(provider=SocialAccount.Provider.DISCORD, uid=str(me["id"]))
            .select_related("user").first()
        )
        if link is None or not link.user.is_active:
            return "not_linked"
        push(link.user, tokens["access_token"])
        if tokens.get("refresh_token"):
            _save(link.user_id, tokens["refresh_token"])
    except LinkedError:
        log.warning("discord: linked roles falhou", exc_info=True)
        return "error"
    return "ok"


def refresh(user_id: int) -> bool:
    """Atualiza os números de uma conta (depois de uma partida). Token recusado: esquece o vínculo."""
    from django.contrib.auth import get_user_model

    from .models import DiscordRoleLink

    row = DiscordRoleLink.objects.filter(user_id=user_id).first()
    if row is None:
        return False
    try:
        tokens = _token({"grant_type": "refresh_token", "refresh_token": _fernet().decrypt(bytes(row.token)).decode()})
    except LinkedError:
        row.delete()  # a pessoa tirou a permissão no Discord
        return False
    except Exception:
        row.delete()  # SECRET_KEY trocou: precisa ligar de novo
        return False
    _save(user_id, tokens["refresh_token"])
    push(get_user_model().objects.get(pk=user_id), tokens["access_token"])
    return True


def after_game(user_ids) -> None:
    """Fim de partida: atualiza quem tem o Linked Roles ligado, numa thread."""
    from .discord_tables import _background
    from .models import DiscordRoleLink

    ids = list(DiscordRoleLink.objects.filter(user_id__in=[u for u in user_ids if u]).values_list("user_id", flat=True))
    for uid in ids:
        _background(refresh, uid)


def forget(user_id: int) -> None:
    from .models import DiscordRoleLink

    DiscordRoleLink.objects.filter(user_id=user_id).delete()
