"""
Cargos do servidor do Upkeeper no Discord a partir da conta do site: Apoiador (apoio ativo) e
Fundador (selo permanente).

Quem ligou o Discord na conta (login social, accounts/oauth.py) e está no servidor recebe os cargos
sozinho, e perde o de Apoiador quando o apoio vence. Não há bot online: o backend chama a API REST
do Discord com o token do bot (o mesmo que montou o servidor, discord-server/), sem acesso nenhum à
conta do Discord da pessoa. Só usamos o id do Discord que já fica guardado para o login.

Quando roda:
- na hora em que o apoio muda (o admin ativa, muda a validade ou encerra; supporter._forget);
- quando alguém liga o Discord ou entra pela primeira vez com ele;
- numa varredura de hora em hora (`maybe_sweep`, chamada pelo /api/health/), que pega quem entrou
  no servidor depois de ligar a conta e quem venceu. Ela só roda com o banco já acordado, para não
  gastar compute do Neon à toa (config/dbawake.py).

Sem DISCORD_BOT_TOKEN e DISCORD_GUILD_ID nada disso roda.
"""

import json
import logging
import threading
import time
import urllib.error
import urllib.request

from django.conf import settings
from django.core.cache import cache
from django.db import close_old_connections, transaction

log = logging.getLogger(__name__)

API = "https://discord.com/api/v10"
ROLES = {"supporter": "Apoiador", "founder": "Fundador"}  # nomes dos cargos no servidor
ROLES_CACHE = "discord:role-ids"
SWEEP_KEY = "discord:last-sweep"
SWEEP_EVERY = 3600


def enabled() -> bool:
    return bool(settings.DISCORD_BOT_TOKEN and settings.DISCORD_GUILD_ID)


class DiscordError(Exception):
    pass


def _api(method: str, path: str) -> tuple[int, object]:
    """(status, json). 429 espera e tenta de novo; falha de rede vira DiscordError."""
    headers = {
        "Authorization": f"Bot {settings.DISCORD_BOT_TOKEN}",
        "User-Agent": "DiscordBot (https://www.upkeeper.online, 1.0)",
        "X-Audit-Log-Reason": "Upkeeper: cargos da conta do site",
    }
    for _ in range(3):
        req = urllib.request.Request(API + path, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=10) as res:
                raw = res.read()
                return res.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as err:
            raw = err.read()
            try:
                body = json.loads(raw) if raw else None
            except ValueError:
                body = None
            if err.code == 429:
                time.sleep(min(float((body or {}).get("retry_after", 1)), 10) + 0.2)
                continue
            return err.code, body
        except (urllib.error.URLError, TimeoutError, ValueError) as err:
            raise DiscordError(str(err)) from None
    raise DiscordError("rate limited")


def role_ids() -> dict[str, str]:
    """{"supporter": id, "founder": id} dos cargos que existem no servidor (guardado por 6 h)."""
    ids = cache.get(ROLES_CACHE)
    if ids is None:
        status, roles = _api("GET", f"/guilds/{settings.DISCORD_GUILD_ID}/roles")
        if status != 200:
            raise DiscordError(f"roles: HTTP {status}")
        by_name = {r["name"]: r["id"] for r in roles}
        ids = {key: by_name[name] for key, name in ROLES.items() if name in by_name}
        cache.set(ROLES_CACHE, ids, 6 * 3600)
    return ids


def wanted(user_id: int) -> dict[str, bool]:
    from . import supporter
    from .models import Supporter

    row = Supporter.objects.filter(user_id=user_id).first()
    return {"supporter": supporter._active(row), "founder": row is not None and row.founder_at is not None}


def sync_member(discord_id: str, want: dict[str, bool]) -> str:
    """
    Acerta os cargos de uma pessoa no servidor. Devolve "absent" (não está no servidor),
    "ok" (já estava certo) ou "changed".
    """
    guild = settings.DISCORD_GUILD_ID
    status, member = _api("GET", f"/guilds/{guild}/members/{discord_id}")
    if status == 404:
        return "absent"
    if status != 200:
        raise DiscordError(f"member: HTTP {status}")
    has = set(member.get("roles", []))
    changed = False
    for key, role in role_ids().items():
        if want.get(key) and role not in has:
            status, _ = _api("PUT", f"/guilds/{guild}/members/{discord_id}/roles/{role}")
        elif not want.get(key) and role in has:
            status, _ = _api("DELETE", f"/guilds/{guild}/members/{discord_id}/roles/{role}")
        else:
            continue
        if status not in (200, 204):
            raise DiscordError(f"role {key}: HTTP {status}")
        changed = True
    return "changed" if changed else "ok"


def sync_user(user_id: int) -> str | None:
    """Cargos de uma conta do site, se ela tem o Discord ligado. None: sem Discord ligado."""
    from .models import SocialAccount

    uid = (
        SocialAccount.objects.filter(user_id=user_id, provider=SocialAccount.Provider.DISCORD)
        .values_list("uid", flat=True)
        .first()
    )
    if not uid:
        return None
    return sync_member(uid, wanted(user_id))


def _in_background(fn, *args) -> None:
    def run():
        try:
            fn(*args)
        except Exception:  # Discord fora do ar não pode derrubar nada do site
            log.warning("discord: falha ao acertar cargos", exc_info=True)
        finally:
            close_old_connections()

    threading.Thread(target=run, daemon=True).start()


def schedule(user_id: int) -> None:
    """Acerta os cargos depois que a transação gravar, sem segurar a resposta."""
    if enabled() and user_id:
        transaction.on_commit(lambda: _in_background(sync_user, user_id))


def sweep() -> dict[str, int]:
    """Todas as contas com Discord ligado que já apoiaram: dá ou tira os cargos."""
    from .models import SocialAccount, Supporter

    linked = dict(
        SocialAccount.objects.filter(
            provider=SocialAccount.Provider.DISCORD,
            user_id__in=Supporter.objects.values("user_id"),
        ).values_list("user_id", "uid")
    )
    counts = {"absent": 0, "ok": 0, "changed": 0}
    for user_id, uid in linked.items():
        counts[sync_member(uid, wanted(user_id))] += 1
    return counts


def maybe_sweep() -> None:
    """De hora em hora, e só com o banco acordado (a varredura não acorda o Neon sozinha)."""
    if not enabled():
        return
    from config import dbawake

    now = time.time()
    if dbawake._last is None or now - dbawake._last > settings.NEON_SUSPEND_SECONDS / 2:
        return
    if not cache.add(SWEEP_KEY, now, SWEEP_EVERY):  # outro processo já varreu nesta hora
        return
    _in_background(sweep)
