"""
Comandos do bot no Discord (/carta, /perfil, /ranking, /mesa, /desafiar), sem bot online: o Discord chama
POST /api/discord/interactions/ (a "Interactions Endpoint URL" do app no Developer Portal), com a
mensagem assinada pela chave pública do app (DISCORD_PUBLIC_KEY).

O Discord espera resposta em 3 segundos; o banco (Neon) e o Scryfall podem demorar mais. Por isso a
resposta é "pensando..." na hora e o texto chega depois pelo webhook da interação, numa thread.
Os comandos são registrados no servidor pelo script discord-server/setup_server.py.
"""

import json
import logging
import urllib.error
import urllib.parse
import urllib.request

from django.conf import settings
from django.contrib.auth import get_user_model

from . import discord_api

log = logging.getLogger(__name__)

PING, COMMAND, AUTOCOMPLETE = 1, 2, 4
PONG, DEFERRED, CHOICES = 1, 5, 8
GOLD = 0xECB93F
SCRYFALL = "https://api.scryfall.com"


def verify(signature: str, timestamp: str, body: bytes) -> bool:
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

    if not settings.DISCORD_PUBLIC_KEY or not signature or not timestamp:
        return False
    try:
        key = Ed25519PublicKey.from_public_bytes(bytes.fromhex(settings.DISCORD_PUBLIC_KEY))
        key.verify(bytes.fromhex(signature), timestamp.encode() + body)
        return True
    except (InvalidSignature, ValueError):
        return False


def _site() -> str:
    from .discord_posts import site

    return site()


def _scryfall(path: str, params: dict, timeout: float = 8) -> tuple[int, dict]:
    from decks.services.http import USER_AGENT

    url = f"{SCRYFALL}{path}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status, json.loads(res.read())
    except urllib.error.HTTPError as err:
        return err.code, {}


def _option(data: dict, name: str):
    for opt in data.get("options") or []:
        if opt.get("name") == name:
            return opt.get("value")
    return None


# ---- respostas -------------------------------------------------------------------------------


def card(name: str) -> dict:
    status, c = _scryfall("/cards/named", {"fuzzy": name})
    if status != 200:
        return {"content": f"Não achei nenhuma carta chamada **{name[:80]}**. Tente o nome em inglês."}
    faces = c.get("card_faces") or [c]
    image = (c.get("image_uris") or faces[0].get("image_uris") or {}).get("normal")
    lines = []
    for face in faces:
        head = f"**{face.get('name')}** {face.get('mana_cost') or ''}".strip()
        lines.append(f"{head}\n*{face.get('type_line', '')}*\n{face.get('oracle_text', '')}".strip())
        if face.get("power") is not None:
            lines.append(f"{face['power']}/{face['toughness']}")
        if face.get("loyalty"):
            lines.append(f"Lealdade {face['loyalty']}")
    legal = (c.get("legalities") or {}).get("commander")
    footer = "Legal no Commander" if legal == "legal" else ("Banida no Commander" if legal == "banned" else "")
    embed = {"title": c.get("name"), "url": c.get("scryfall_uri"), "color": GOLD,
             "description": "\n\n".join(lines)[:4000]}
    if image:
        embed["image"] = {"url": image}
    if footer:
        embed["footer"] = {"text": footer}
    return {"embeds": [embed]}


def card_choices(text: str) -> list[dict]:
    if len(text or "") < 2:
        return []
    status, data = _scryfall("/cards/autocomplete", {"q": text}, timeout=2)
    names = data.get("data", []) if status == 200 else []
    return [{"name": n[:100], "value": n[:100]} for n in names[:25]]


def profile(username: str | None, discord_id: str | None) -> dict:
    from .models import SocialAccount
    from .profile import CACHE_SECONDS, build_profile

    User = get_user_model()
    if username:
        user = User.objects.filter(username__iexact=username.strip()[:150], is_active=True).first()
        if user is None:
            return {"content": f"Não achei ninguém chamado **{username[:40]}** no Upkeeper."}
    else:
        link = SocialAccount.objects.filter(provider="discord", uid=discord_id).select_related("user").first()
        if link is None or not link.user.is_active:
            return {"content": "Diga um nome de usuário (`/perfil usuario:nome`) ou ligue o Discord na sua conta "
                               f"do site em {_site()}/account para ver o seu."}
        user = link.user
    from django.core.cache import cache

    data = cache.get(f"profile:{user.pk}")
    if data is None:
        data = build_profile(user)
        cache.set(f"profile:{user.pk}", data, CACHE_SECONDS)
    s = data["stats"]
    badges = [b for b, on in (("⭐ Fundador", data.get("founder")), ("💛 Apoiador", data.get("supporter"))) if on]
    fields = [
        {"name": "Partidas", "value": str(s["games"]), "inline": True},
        {"name": "Vitórias", "value": f"{s['wins']} ({round(s['win_rate'] * 100)}%)", "inline": True},
        {"name": "Horas jogadas", "value": str(round(s["seconds_played"] / 3600)), "inline": True},
    ]
    rating = (data.get("ratings") or {}).get("tables")
    if rating:
        fields.append({"name": "Rating nas mesas", "value": str(rating), "inline": True})
    fields.append({"name": "Decks", "value": str(s["decks"]), "inline": True})
    earned = sum(1 for a in data.get("achievements", []) if a["earned"])
    fields.append({"name": "Conquistas", "value": str(earned), "inline": True})
    embed = {
        "title": data["username"],
        "url": f"{_site()}/u/{urllib.parse.quote(data['username'])}",
        "color": GOLD,
        "description": " · ".join(badges) + (f"\nNo Upkeeper desde {data['joined'][:4]}" if data.get("joined") else ""),
        "fields": fields,
    }
    avatar = data.get("avatar")
    if isinstance(avatar, str) and avatar.startswith("https://"):
        embed["thumbnail"] = {"url": avatar}
    return {"embeds": [embed]}


def ranking() -> dict:
    from decks.services.stats import global_stats

    data = global_stats("tables")
    medal = ["🥇", "🥈", "🥉", "4.", "5."]

    def name(r):
        return f"{r['username']}{' 💛' if r.get('supporter') else ''}"

    rated = "\n".join(f"{medal[i]} **{name(r)}** · {r['rating']}" for i, r in enumerate(data.get("rated", [])[:5]))
    wins = "\n".join(
        f"{medal[i]} **{name(r)}** · {r['wins']} vitórias em {r['games']}" for i, r in enumerate(data.get("players", [])[:5])
    )
    fields = []
    if rated:
        fields.append({"name": "Rating", "value": rated})
    if wins:
        fields.append({"name": "Mais vitórias", "value": wins})
    return {"embeds": [{
        "title": "📈 Ranking das mesas",
        "url": f"{_site()}/ranking",
        "color": GOLD,
        "description": f"{data.get('games', 0)} partidas contadas." if fields else "Ainda não há partidas no ranking.",
        "fields": fields,
    }]}


TABLE_LIMIT = (10 * 60, 3)  # /mesa: no máximo 3 mesas a cada 10 minutos por pessoa


def open_table(discord_id: str | None, opts: dict) -> dict:
    """
    /mesa: abre uma mesa em nome de quem ligou o Discord na conta e devolve o link. A mesa fica
    guardada como as outras (TableGame) e abre de verdade quando alguém entra pelo link; se ninguém
    entrar em 10 minutos, fecha sozinha (tables/state.IDLE_CLOSE).
    """
    import time

    from django.core.cache import cache

    from tables import state
    from tables.models import TableGame
    from tables.views import _new_code

    from .models import SocialAccount
    from .discord_posts import STYLE_PT, table_buttons

    link = SocialAccount.objects.filter(provider="discord", uid=discord_id).select_related("user").first()
    if link is None or not link.user.is_active:
        return {"content": f"Para abrir mesa pelo Discord, conecte o Discord na sua conta do site em {_site()}/account "
                           "(Formas de entrar)."}
    user = link.user
    window, most = TABLE_LIMIT
    key = f"discord:mesa:{user.pk}"
    cache.add(key, 0, window)
    if cache.incr(key) > most:
        return {"content": "Você abriu várias mesas agora há pouco. Use uma delas ou tente de novo daqui a alguns minutos."}
    try:
        state.check_new_table(user.pk)
    except state.ServerFull:
        return {"content": "O servidor está cheio de mesas agora. Tente de novo daqui a pouco."}
    except state.TooManyTables:
        return {"content": "Você já tem mesas demais abertas. Feche uma antes de abrir outra."}
    setup = {
        "players": _option(opts, "jogadores"),
        "title": _option(opts, "titulo") or "",
        "style": _option(opts, "estilo"),
        "rated": _option(opts, "rating") is not False,
    }
    code = _new_code()
    data = state.new_table(code, [], state.table_setup(setup, user.pk))
    data["created_by"] = user.pk
    data["changed_at"] = time.time()
    TableGame.objects.create(code=code, data=data)
    url = f"{_site()}/table/{code}"
    fields = [{"name": "Lugares", "value": str(data["max_seats"]), "inline": True},
              {"name": "Rating", "value": "conta" if data["rated"] else "não conta", "inline": True}]
    if data["style"] in STYLE_PT:
        fields.append({"name": "Estilo", "value": STYLE_PT[data["style"]], "inline": True})
    return {
        "embeds": [{
            "title": f"🎲 {user.username} abriu uma mesa",
            "description": (f"**{data['title']}**\n" if data["title"] else "") + f"Mesa `{code}`. "
                           "A mesa fecha se ninguém entrar em 10 minutos. Já sentado, use "
                           "**Convidar amigos > Chamar no Discord** para marcar quem procura mesa.",
            "url": url, "color": GOLD, "fields": fields,
        }],
        "components": [table_buttons(url, data.get("allow_watch", True) is not False)],
    }


def challenge(discord_id: str | None, opts: dict, resolved: dict) -> dict:
    """
    /desafiar @pessoa: abre uma mesa 1v1 e marca a pessoa no canal. Se ela ligou o Discord no site e
    ativou os avisos por mensagem direta, o convite chega também por DM.
    """
    from . import discord_posts

    target = str(_option(opts, "usuario") or "")
    target_user = ((resolved.get("users") or {}).get(target)) or {}
    if not target or target == discord_id:
        return {"content": "Escolha outra pessoa para desafiar."}
    if target_user.get("bot"):
        return {"content": "Bots não jogam Commander (ainda)."}
    options = [o for o in opts.get("options") or [] if o.get("name") in ("titulo", "rating")]
    reply = open_table(discord_id, {"options": options + [{"name": "jogadores", "value": 2}]})
    if "embeds" not in reply:
        return reply  # conta não ligada, limite de mesas...
    embed = reply["embeds"][0]
    challenger = embed["title"].removeprefix("🎲 ").removesuffix(" abriu uma mesa")
    embed["title"] = f"⚔️ {challenger} desafiou para um 1v1"
    reply["content"] = f"<@{target}>, você foi desafiado! Clique em **Entrar na mesa**."
    reply["allowed_mentions"] = {"users": [target]}
    from .models import SocialAccount

    linked = SocialAccount.objects.filter(provider="discord", uid=target).values_list("user_id", flat=True).first()
    if linked and discord_posts.dm_targets([linked]):
        discord_posts.send_dm(target, {
            "embeds": [{**embed, "description": f"{challenger} te desafiou para um 1v1 no Upkeeper."}],
            "components": reply["components"],
        })
    return reply


def answer(data: dict) -> dict:
    name = data.get("data", {}).get("name")
    opts = data.get("data", {})
    if name == "carta":
        return card(str(_option(opts, "nome") or ""))
    if name == "perfil":
        user = (data.get("member") or {}).get("user") or data.get("user") or {}
        return profile(_option(opts, "usuario"), user.get("id"))
    if name == "ranking":
        return ranking()
    if name == "mesa":
        user = (data.get("member") or {}).get("user") or data.get("user") or {}
        return open_table(user.get("id"), opts)
    if name == "desafiar":
        user = (data.get("member") or {}).get("user") or data.get("user") or {}
        return challenge(user.get("id"), opts, (data.get("data") or {}).get("resolved") or {})
    return {"content": "Comando desconhecido."}


def follow_up(data: dict) -> None:
    """Calcula a resposta e troca o "pensando..." por ela."""
    try:
        reply = answer(data)
    except Exception:
        log.warning("discord: falha no comando", exc_info=True)
        reply = {"content": "Algo deu errado. Tente de novo daqui a pouco."}
    reply.pop("flags", None)  # a resposta adiada já foi pública ou não; aqui não muda
    reply.setdefault("allowed_mentions", {"parse": []})
    path = f"/webhooks/{data['application_id']}/{data['token']}/messages/@original"
    discord_api.call("PATCH", path, reply, auth=False)
