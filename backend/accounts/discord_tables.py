"""
Mesas no Discord: sala de voz por mesa e o post do "Chamar no Discord" que se atualiza sozinho.

- Sala de voz: "Criar sala de voz" na mesa abre o canal "Mesa ABC123" na categoria de voz do
  servidor; ele some quando a mesa fecha (tables/closer.close_table) e, se algo falhar, na varredura
  de hora em hora (`sweep`).
- Post ao vivo: cada post do #procurando-mesa fica registrado (DiscordPost "lfg:<mesa>:<canal>:<msg>")
  e é editado quando muda o número de vagas, quando a partida começa e quando termina.

Tudo roda numa thread: o Discord fora do ar não segura a mesa.
"""

import logging
import time

from django.conf import settings
from django.db import close_old_connections

from . import discord_api
from .discord_api import DiscordError

log = logging.getLogger(__name__)

VOICE_CATEGORY = "🔊 Voz"
VOICE_PREFIX = "voice:"
LFG_PREFIX = "lfg:"


def _background(fn, *args) -> None:
    import threading

    def run():
        try:
            fn(*args)
        except Exception:
            log.warning("discord: falha em %s", getattr(fn, "__name__", fn), exc_info=True)
        finally:
            close_old_connections()

    threading.Thread(target=run, daemon=True).start()


def _rows(prefix: str, code: str):
    from .models import DiscordPost

    return DiscordPost.objects.filter(key__startswith=f"{prefix}{code}:")


# ---- sala de voz -----------------------------------------------------------------------------


class VoiceError(Exception):
    """Código curto para a tela: not_seated, practice, not_configured."""


def voice_url(channel_id: str) -> str:
    return f"https://discord.com/channels/{settings.DISCORD_GUILD_ID}/{channel_id}"


def open_voice(table, user_id: int) -> str:
    """Sala de voz da mesa (cria na primeira vez). Devolve o link do canal no Discord."""
    from .models import DiscordPost

    if not discord_api.enabled():
        raise VoiceError("not_configured")
    if table.seat_of(user_id) is None:
        raise VoiceError("not_seated")
    if table.practice:
        raise VoiceError("practice")
    row = _rows(VOICE_PREFIX, table.code).first()
    if row:
        channel = row.key.rsplit(":", 1)[1]
        status, _ = discord_api.call("GET", f"/channels/{channel}")
        if status == 200:
            return voice_url(channel)
        row.delete()  # apagaram o canal à mão: cria outro
    body = {"name": f"Mesa {table.code}", "type": 2, "user_limit": min(99, table.max_seats + 4)}
    parent = discord_api.channel_id(VOICE_CATEGORY)
    if parent:
        body["parent_id"] = parent
    status, channel = discord_api.call("POST", f"/guilds/{settings.DISCORD_GUILD_ID}/channels", body)
    channel = discord_api.ok(status, channel, "voz")
    DiscordPost.objects.create(key=f"{VOICE_PREFIX}{table.code}:{channel['id']}")
    return voice_url(channel["id"])


def _drop_voice(code: str) -> None:
    for row in list(_rows(VOICE_PREFIX, code)):
        channel = row.key.rsplit(":", 1)[1]
        status, _ = discord_api.call("DELETE", f"/channels/{channel}")
        if status in (200, 204, 404):
            row.delete()


# ---- post ao vivo ----------------------------------------------------------------------------


LIVE_KEY = "discord:live:{}"  # mesa com post no #procurando-mesa (evita ir ao banco a cada jogada)


def remember_lfg(code: str, message: dict) -> None:
    from django.core.cache import cache

    from .models import DiscordPost

    DiscordPost.objects.get_or_create(key=f"{LFG_PREFIX}{code}:{message['channel_id']}:{message['id']}")
    cache.set(LIVE_KEY.format(code), 1, 24 * 3600)


def _snapshot(table) -> tuple:
    result = table.data.get("result") or {}
    return (len(table.data["seats"]), table.max_seats, table.started, result.get("winner_name"))


def _public_winner(table, poster_title: str) -> str | None:
    """Nome do vencedor no post: só com a autorização de nome (social_opt_in) ou se foi quem postou."""
    from .discord_posts import _public_names

    result = table.data.get("result") or {}
    uid = result.get("winner")
    name = result.get("winner_name")
    if uid is None or not name:
        return None
    if name in poster_title or uid in _public_names([uid]):
        return name
    return None


def live_body(table, original: dict, finished: bool | None = None) -> dict:
    """O post do #procurando-mesa no estado atual da mesa (vagas, em andamento ou resultado)."""
    from .discord_posts import GOLD, site, table_buttons

    embed = dict((original.get("embeds") or [{}])[0])
    title = embed.get("title") or f"🎲 Mesa {table.code}"
    link = f"{site()}/table/{table.code}"
    opts = table.options()
    seated = len(table.data["seats"])
    fields = [f for f in embed.get("fields", []) if f.get("name") not in ("Vagas", "Jogadores", "Resultado")]
    result = table.data.get("result")
    if finished or (finished is None and result):
        winner = _public_winner(table, title)
        minutes = None
        started = table.data.get("game_started")
        if started:
            minutes = max(1, round((time.time() - started) / 60))
        line = f"🏆 **{winner}** venceu" if winner else ("🏆 Partida encerrada com vencedor" if (result or {}).get("winner") else "Partida encerrada")
        extra = [f"{table.data['turn']['number']} turnos"] + ([f"{minutes} min"] if minutes else [])
        embed.update(color=0x2ECC71, fields=[{"name": "Resultado", "value": f"{line} · {' · '.join(extra)}", "inline": False}] + fields)
        return {"embeds": [embed], "components": []}
    if finished is False:
        embed.update(color=0x777777, fields=[{"name": "Resultado", "value": "Mesa fechada", "inline": False}] + fields)
        return {"embeds": [embed], "components": []}
    if table.started:
        embed.update(color=0xE67E22, fields=[{"name": "Jogadores", "value": f"⚔️ Partida em andamento ({seated})", "inline": True}] + fields)
        buttons = table_buttons(link, opts["allow_watch"])
        buttons["components"] = buttons["components"][1:]  # começou: só dá para assistir
        return {"embeds": [embed], "components": [buttons] if buttons["components"] else []}
    free = table.max_seats - seated
    vagas = "Lotada, esperando começar" if free <= 0 else f"{free} de {table.max_seats}"
    embed.update(color=GOLD, fields=[{"name": "Vagas", "value": vagas, "inline": True}] + fields)
    return {"embeds": [embed], "components": [table_buttons(link, opts["allow_watch"])]}


def _edit_posts(table, finished: bool | None = None) -> None:
    for row in list(_rows(LFG_PREFIX, table.code)):
        _, _, channel, message = row.key.split(":", 3)
        status, original = discord_api.call("GET", f"/channels/{channel}/messages/{message}")
        if status == 404:
            row.delete()
            continue
        if status != 200:
            continue
        discord_api.call("PATCH", f"/channels/{channel}/messages/{message}", live_body(table, original, finished))
        if finished is not None:
            row.delete()  # mesa fechada: o post fica como está, para sempre


def table_changed(table) -> None:
    """Chamado a cada atualização da mesa (consumer.broadcast): só edita se o que o post mostra mudou."""
    from django.core.cache import cache

    if not discord_api.enabled() or not cache.get(LIVE_KEY.format(table.code)):
        return
    snap = _snapshot(table)
    if getattr(table, "_discord_snap", None) == snap:
        return
    table._discord_snap = snap
    _background(_edit_posts, table)


def table_closed(table, reason: str) -> None:
    """A mesa fechou: o post mostra o resultado (ou "Mesa fechada") e a sala de voz some."""
    from django.core.cache import cache

    if not discord_api.enabled():
        return
    cache.delete(LIVE_KEY.format(table.code))

    players = [s.get("user_id") for s in table.data["seats"].values()]

    def run():
        _edit_posts(table, finished=reason == "finished")
        _drop_voice(table.code)
        if reason == "finished" and not table.unrecorded:
            from . import discord_linked

            discord_linked.after_game(players)  # Linked Roles: partidas e rating novos no perfil do Discord

    _background(run)


def sweep() -> int:
    """De hora em hora: salas de voz e posts de mesas que já não existem (servidor reiniciou no meio)."""
    from tables.models import TableGame

    from .models import DiscordPost

    rows = DiscordPost.objects.filter(key__startswith=VOICE_PREFIX) | DiscordPost.objects.filter(key__startswith=LFG_PREFIX)
    codes = {r.key.split(":")[1] for r in rows}
    alive = set(TableGame.objects.filter(code__in=codes).values_list("code", flat=True))
    dropped = 0
    for code in codes - alive:
        try:
            _drop_voice(code)
        except DiscordError:
            continue
        _rows(LFG_PREFIX, code).delete()
        dropped += 1
    return dropped
