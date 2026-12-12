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
  no servidor depois de ligar a conta e quem venceu (e posta as novidades do site, discord_posts.py). Ela só roda com o banco já acordado, para não
  gastar compute do Neon à toa (config/dbawake.py).

Sem DISCORD_BOT_TOKEN e DISCORD_GUILD_ID nada disso roda.
"""

import logging
import threading
import time

from django.conf import settings
from django.core.cache import cache
from django.db import close_old_connections, transaction

from .discord_api import DiscordError, call as _api, enabled  # noqa: F401 (DiscordError: para quem importa daqui)

log = logging.getLogger(__name__)

ROLES = {"supporter": "Apoiador", "founder": "Fundador"}  # nomes dos cargos no servidor
ROLES_CACHE = "discord:role-ids"
SWEEP_KEY = "discord:last-sweep"
SWEEP_EVERY = 3600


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


def _member(discord_id: str) -> dict | None:
    status, member = _api("GET", f"/guilds/{settings.DISCORD_GUILD_ID}/members/{discord_id}")
    if status == 404:
        return None
    if status != 200:
        raise DiscordError(f"member: HTTP {status}")
    return member


def sync_member(discord_id: str, want: dict[str, bool], member: dict | None = None) -> str:
    """
    Acerta os cargos de uma pessoa no servidor. Devolve "absent" (não está no servidor),
    "ok" (já estava certo) ou "changed". `member`: já buscado (evita buscar de novo).
    """
    guild = settings.DISCORD_GUILD_ID
    member = member or _member(discord_id)
    if member is None:
        return "absent"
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
    member = _member(uid)
    if member is None:
        return "absent"
    if member.get("premium_since"):
        from . import supporter

        supporter.boost(user_id)  # impulsionou o servidor: apoiador no site enquanto durar
    return sync_member(uid, wanted(user_id), member)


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


def hourly() -> None:
    """O que roda de hora em hora: os cargos de apoio e as novidades do site no #novidades."""
    from . import discord_posts, discord_tables

    for job in (sweep, sync_boosts, discord_posts.sync_changelog, discord_posts.check_neon, discord_tables.sweep,
                discord_posts.weekly_summary, discord_posts.poll_results):
        try:
            job()
        except Exception:
            log.warning("discord: falha em %s", job.__name__, exc_info=True)


def give_role(user_ids, name: str) -> int:
    """Dá o cargo `name` a quem destas contas ligou o Discord e está no servidor. Devolve quantos."""
    from . import discord_api
    from .discord_api import discord_ids, role_id

    role = role_id(name)
    if role is None:
        return 0
    given = 0
    for uid in discord_ids(user_ids).values():
        status, _ = discord_api.call("PUT", f"/guilds/{settings.DISCORD_GUILD_ID}/members/{uid}/roles/{role}")
        given += status in (200, 204)
    return given


def guild_members() -> list[dict]:
    """Todos os membros do servidor (precisa do "Server Members Intent" ligado no Developer Portal)."""
    out, after = [], "0"
    while True:
        status, page = _api("GET", f"/guilds/{settings.DISCORD_GUILD_ID}/members?limit=1000&after={after}")
        if status != 200:
            raise DiscordError(f"members: HTTP {status} (ligue o Server Members Intent no Developer Portal)")
        out += page
        if len(page) < 1000:
            return out
        after = page[-1]["user"]["id"]


BOOST_ROLE_KEY = "boost-role:"  # DiscordPost: quem ganhou o cargo Apoiador só pelo impulso (sem conta ligada)


def sync_boosts() -> dict[str, int]:
    """
    Quem impulsiona o servidor: com a conta do site ligada, vira apoiador no site (e o cargo vem
    pela sincronização normal); sem conta ligada, ganha o cargo Apoiador só no Discord, que sai
    quando o impulso acaba. Quem começa a impulsionar recebe um obrigado por mensagem direta.
    """
    from . import discord_posts, supporter
    from .models import DiscordPost, SocialAccount

    members = guild_members()
    boosters = {m["user"]["id"]: m for m in members if m.get("premium_since")}
    linked = dict(
        SocialAccount.objects.filter(provider=SocialAccount.Provider.DISCORD, uid__in=list(boosters))
        .values_list("uid", "user_id")
    )
    counts = {"site": 0, "role_only": 0, "removed": 0, "thanked": 0}
    role = role_ids().get("supporter")
    for did, member in boosters.items():
        if did in linked:
            counts["site"] += supporter.boost(linked[did])
        elif role and role not in member.get("roles", []):
            status, _ = _api("PUT", f"/guilds/{settings.DISCORD_GUILD_ID}/members/{did}/roles/{role}")
            if status in (200, 204):
                discord_posts._claim(BOOST_ROLE_KEY + did)
                counts["role_only"] += 1
        if discord_posts._claim(f"boost:{did}:{member['premium_since'][:19]}"):
            counts["thanked"] += discord_posts.send_dm(did, discord_posts.boost_thanks(did in linked))
    # Cargo dado só pelo impulso: sai quando o impulso acaba (quem ligou a conta segue a regra do site)
    given = DiscordPost.objects.filter(key__startswith=BOOST_ROLE_KEY).values_list("key", flat=True)
    by_id = {m["user"]["id"]: m for m in members}
    for key in list(given):
        did = key.removeprefix(BOOST_ROLE_KEY)
        if did in boosters:
            continue
        if role and did in by_id and did not in linked:
            _api("DELETE", f"/guilds/{settings.DISCORD_GUILD_ID}/members/{did}/roles/{role}")
            counts["removed"] += 1
        DiscordPost.objects.filter(key=key).delete()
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
    _in_background(hourly)
