"""
Posts do site no servidor do Upkeeper no Discord (com o token do bot, accounts/discord_api.py).

- #novidades: os itens novos da página de novidades (o build do site publica /changelog.json),
  conferidos de hora em hora (discord_roles.hourly). Na primeira vez só marca o que já existe.
- #torneios: inscrições abertas, começo e campeão de cada torneio aberto a todos (os "só amigos" não
  aparecem), e o cargo Campeão para quem ganhou e ligou o Discord. Nomes de jogadores só de quem
  autorizou aparecer nos posts do Upkeeper (PrivateProfile.social_opt_in), como nas redes.
- #procurando-mesa: o botão "Chamar no Discord" da mesa (quem clica aparece com o nome de usuário).
- #resultados-e-replays: imagens que a própria pessoa escolhe compartilhar (resumo da partida,
  retrospectiva), com o nome de usuário dela.

Cada post tem uma chave em DiscordPost: o mesmo evento nunca sai duas vezes.
"""

import hashlib
import io
import json
import logging
import urllib.request
from datetime import timedelta

from django.conf import settings
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone

from . import discord_api
from .discord_api import DiscordError

log = logging.getLogger(__name__)

SITE = "https://www.upkeeper.online"
GOLD = 0xECB93F
TAG_EMOJI = {"table": "🎲", "deal": "🃏", "site": "🌐", "account": "👤", "privacy": "🔒",
             "security": "🛡️", "speed": "⚡", "fix": "🔧"}
STYLE_PT = {"beginner": "Iniciante", "janky": "Deck diferentão", "relaxed": "Tranquila",
            "optimized": "Otimizada", "competitive": "Competitiva"}
FRESH = timedelta(days=1)  # evento de torneio mais velho que isso não é postado (nada de enxurrada)


def site() -> str:
    return (settings.FRONTEND_URL if settings.FRONTEND_URL.startswith("https://") else SITE).rstrip("/")


def _claim(key: str) -> bool:
    """Marca o evento como postado; False se já tinha sido (ou outro processo pegou antes)."""
    from .models import DiscordPost

    try:
        with transaction.atomic():
            DiscordPost.objects.create(key=key[:80])
        return True
    except IntegrityError:
        return False


def _unclaim(key: str) -> None:
    from .models import DiscordPost

    DiscordPost.objects.filter(key=key[:80]).delete()


def _post_once(key: str, channel: str, body: dict) -> bool:
    if not _claim(key):
        return False
    try:
        discord_api.post(channel, body)
    except Exception:
        _unclaim(key)  # tenta de novo na próxima mudança
        raise
    return True


def _ping(role_name: str) -> tuple[str, dict]:
    """(texto da menção, allowed_mentions) para chamar quem tem o cargo."""
    rid = discord_api.role_id(role_name)
    if rid is None:
        return "", {"parse": []}
    return f"<@&{rid}>", {"parse": [], "roles": [rid]}


# ---- novidades -------------------------------------------------------------------------------


def changelog_key(item: dict) -> str:
    digest = hashlib.sha1(f"{item['date']}|{item['en']}".encode()).hexdigest()[:24]
    return f"cl:{digest}"


def fetch_changelog() -> list[dict]:
    req = urllib.request.Request(f"{site()}/changelog.json", headers={"User-Agent": "Upkeeper"})
    with urllib.request.urlopen(req, timeout=15) as res:
        data = json.loads(res.read())
    return [
        {"date": day["date"], "tag": c.get("tag", "site"), "pt": c["pt"], "en": c["en"], "by": c.get("by")}
        for day in data for c in day.get("changes", [])
    ]


def sync_changelog(items: list[dict] | None = None) -> int:
    """Posta no #novidades os itens que ainda não saíram. Devolve quantos."""
    from .models import DiscordPost

    if not discord_api.enabled():
        return 0
    items = fetch_changelog() if items is None else items
    keys = {changelog_key(i): i for i in items}
    seen = set(DiscordPost.objects.filter(key__startswith="cl:").values_list("key", flat=True))
    if not seen:  # primeira vez: o que já existe fica como postado
        DiscordPost.objects.bulk_create([DiscordPost(key=k) for k in keys], ignore_conflicts=True)
        return 0
    new = [i for k, i in keys.items() if k not in seen and _claim(k)]  # _claim: outro processo não repete
    if not new:
        return 0
    new.sort(key=lambda i: i["date"])
    lines = [f"{TAG_EMOJI.get(i['tag'], '✨')} {i['pt']}" + (f" *(ideia de **{i['by']}**)*" if i.get("by") else "")
             for i in new]
    chunks, cur = [], ""
    for line in lines:  # embeds de até 4096 caracteres
        if cur and len(cur) + len(line) + 2 > 4000:
            chunks.append(cur)
            cur = ""
        cur = f"{cur}\n\n{line}" if cur else line
    chunks.append(cur)
    mention, allowed = _ping("Novidades")
    i = 0
    try:
        for i, text in enumerate(chunks):
            embed = {"description": text, "color": GOLD,
                     "footer": {"text": "Lista completa em upkeeper.online/changelog"}}
            body = {"embeds": [embed]}
            if i == 0:
                embed.update(title="✨ Novidades no Upkeeper", url=f"{site()}/changelog")
                body.update(content=mention, allowed_mentions=allowed)
            _crosspost(discord_api.post("novidades", body))
    except Exception:
        if i == 0:  # nada saiu: tenta de novo na próxima hora
            for item in new:
                _unclaim(changelog_key(item))
        raise
    return len(new)


def _crosspost(msg: dict) -> None:
    """Canal de anúncios: publica para quem segue o canal em outros servidores (se der)."""
    try:
        discord_api.call("POST", f"/channels/{msg['channel_id']}/messages/{msg['id']}/crosspost")
    except DiscordError:
        pass


# ---- torneios --------------------------------------------------------------------------------


def _public_names(user_ids) -> dict[int, str]:
    from django.contrib.auth import get_user_model

    from .models import PrivateProfile

    ok = set(PrivateProfile.objects.filter(user_id__in=user_ids, social_opt_in=True).values_list("user_id", flat=True))
    return dict(get_user_model().objects.filter(pk__in=ok).values_list("pk", "username"))


def _format(t) -> str:
    if t.format == "prerelease":
        name = (t.sealed or {}).get("name") or "selado"
        return f"Pré-release de {name} (chave 1v1)"
    if t.kind == "league":
        return "Liga em pods de até 4"
    return "Chave 2x2 (duplas sorteadas)" if t.team_size == 2 else "Chave 1v1"


def _rules(rules: dict | None) -> str:
    rules = rules or {}
    out = []
    if rules.get("bracket"):
        out.append(f"bracket até {rules['bracket']}")
    if rules.get("tutors") is not None:
        out.append(f"até {rules['tutors']} tutores")
    if rules.get("price"):
        out.append(f"deck até US$ {rules['price']}")
    return ", ".join(out) or "livres"


def tournament_events(t) -> list[tuple[str, dict]]:
    """Os posts que este torneio já deveria ter feito: [(chave, corpo)]."""
    if t.friends_only:
        return []
    now = timezone.now()
    link = f"{site()}/tournaments/{t.pk}"
    entries = t.entries.filter(dropped=False).count()
    events = []
    mention, allowed = _ping("Torneios")
    if now - t.created_at < FRESH:
        fields = [{"name": "Formato", "value": _format(t), "inline": True},
                  {"name": "Inscritos", "value": str(entries), "inline": True}]
        if t.format != "prerelease":
            fields.append({"name": "Decks", "value": _rules(t.rules), "inline": True})
        events.append((f"t:{t.pk}:open", {
            "content": mention, "allowed_mentions": allowed,
            "embeds": [{"title": f"🏆 Inscrições abertas: {t.name}", "url": link, "color": GOLD,
                        "description": f"Inscreva-se em **[upkeeper.online/tournaments]({link})**.",
                        "fields": fields}],
        }))
    if t.started_at and now - t.started_at < FRESH:
        what = f"{t.rounds} rodadas" if t.rounds else "chave montada"
        events.append((f"t:{t.pk}:start", {
            "embeds": [{"title": f"⚔️ Começou: {t.name}", "url": link, "color": GOLD,
                        "description": f"{entries} {'duplas' if t.team_size == 2 else 'jogadores'}, {what}. "
                                       f"Acompanhe a chave e as mesas na [página do torneio]({link})."}],
        }))
    if t.status == "finished" and t.finished_at and now - t.finished_at < FRESH:
        champion = t.champion
        ids = champion.user_ids() if champion else []
        names = _public_names(ids)
        shown = [names[i] for i in ids if i in names]
        if not champion:
            text = "O torneio terminou sem campeão."
        elif shown:
            text = f"🥇 Campeão: **{' e '.join(shown)}**! Parabéns!"
        else:
            text = "🥇 Parabéns ao campeão!"
        events.append((f"t:{t.pk}:finish", {
            "embeds": [{"title": f"🏁 {t.name} terminou", "url": link, "color": GOLD,
                        "description": f"{text}\nVeja a chave completa na [página do torneio]({link})."}],
        }))
    return events


def sync_tournament(tournament_id: int) -> int:
    from tournaments.models import Tournament

    from . import discord_roles

    t = Tournament.objects.select_related("champion").filter(pk=tournament_id).first()
    if t is None:
        return 0
    posted = 0
    for key, body in tournament_events(t):
        if _post_once(key, "torneios", body):
            posted += 1
            if key.endswith(":finish") and t.champion:
                discord_roles.give_role(t.champion.user_ids(), "Campeão")
    return posted


def tournament_changed(t) -> None:
    """Chamado depois de cada mudança num torneio: posta o que faltar, sem segurar a resposta."""
    from . import discord_roles

    if discord_api.enabled() and not t.friends_only:
        pk = t.pk
        transaction.on_commit(lambda: discord_roles._in_background(sync_tournament, pk))


# ---- procurando mesa -------------------------------------------------------------------------

LFG_EVERY = 30 * 60


class LfgError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def lfg_check(table, user_id: int) -> None:
    """Pode chamar gente no Discord para esta mesa? Levanta LfgError com o motivo."""
    opts = table.options()
    if table.seat_of(user_id) is None:
        raise LfgError("not_seated")
    if opts["practice"] or opts["tournament"]:
        raise LfgError("not_public")
    if opts["friends_only"]:
        raise LfgError("friends_only")
    if table.started or table.data.get("result") is not None or table.data.get("closed"):
        raise LfgError("started")
    if len(table.data["seats"]) >= table.max_seats:
        raise LfgError("full")


def lfg_body(table, username: str) -> dict:
    opts = table.options()
    link = f"{site()}/table/{table.code}"
    seated = len(table.data["seats"])
    free = table.max_seats - seated
    fields = [
        {"name": "Vagas", "value": f"{free} de {table.max_seats}", "inline": True},
        {"name": "Rating", "value": "conta" if opts["rated"] else "não conta", "inline": True},
    ]
    if opts["style"] in STYLE_PT:
        fields.append({"name": "Estilo", "value": STYLE_PT[opts["style"]], "inline": True})
    fields.append({"name": "Decks", "value": _rules(opts["rules"]), "inline": True})
    mention, allowed = _ping("Procurando mesa")
    return {
        "content": mention,
        "allowed_mentions": allowed,
        "embeds": [{
            "title": f"🎲 {username} procura {'jogador' if free == 1 else 'jogadores'}",
            "description": (f"**{opts['title']}**\n" if opts["title"] else "") + f"Mesa `{table.code}`",
            "url": link,
            "color": GOLD,
            "fields": fields,
        }],
        "components": [table_buttons(link, opts["allow_watch"])],
    }


def table_buttons(link: str, watch: bool) -> dict:
    """Botões do post de mesa: entrar e, se a mesa aceita espectadores, só assistir (?watch=1)."""
    buttons = [{"type": 2, "style": 5, "label": "Entrar na mesa", "url": link}]
    if watch:
        buttons.append({"type": 2, "style": 5, "label": "👁 Só assistir", "url": f"{link}?watch=1"})
    return {"type": 1, "components": buttons}


def post_lfg(table, user) -> None:
    lfg_check(table, user.pk)
    # Uma chamada por mesa e por pessoa a cada 30 minutos
    if not cache.add(f"discord:lfg:t:{table.code}", 1, LFG_EVERY):
        raise LfgError("too_soon")
    if not cache.add(f"discord:lfg:u:{user.pk}", 1, LFG_EVERY):
        cache.delete(f"discord:lfg:t:{table.code}")
        raise LfgError("too_soon")
    try:
        message = discord_api.post("procurando-mesa", lfg_body(table, user.username))
    except Exception:
        cache.delete_many([f"discord:lfg:t:{table.code}", f"discord:lfg:u:{user.pk}"])
        raise
    from . import discord_tables

    discord_tables.remember_lfg(table.code, message)  # o post se atualiza com a mesa


# ---- imagens compartilhadas ------------------------------------------------------------------

SHARE_MAX_BYTES = 5 * 1024 * 1024
SHARE_KINDS = {
    "summary": ("o resumo de uma partida", "upkeeper-partida.png"),
    "recap": ("a retrospectiva do ano", "upkeeper-retrospectiva.png"),
}
SHARE_LIMITS = ((10 * 60, 3), (24 * 3600, 15))  # (janela em segundos, máximo)


def check_image(raw: bytes) -> None:
    """Só PNG de tamanho razoável, que abre de verdade (o site gera as imagens em PNG)."""
    from PIL import Image

    if len(raw) > SHARE_MAX_BYTES or not raw.startswith(b"\x89PNG\r\n\x1a\n"):
        raise LfgError("bad_image")
    try:
        with Image.open(io.BytesIO(raw)) as img:
            img.verify()
            w, h = img.size
    except Exception:
        raise LfgError("bad_image") from None
    if not (200 <= w <= 3000 and 200 <= h <= 4000):
        raise LfgError("bad_image")


def _rate_ok(user_id: int) -> bool:
    for window, limit in SHARE_LIMITS:
        key = f"discord:share:{user_id}:{window}"
        cache.add(key, 0, window)
        try:
            count = cache.incr(key)
        except ValueError:
            cache.set(key, 1, window)
            count = 1
        if count > limit:
            return False
    return True


def post_image(user, kind: str, raw: bytes) -> None:
    if kind not in SHARE_KINDS:
        raise LfgError("bad_kind")
    check_image(raw)
    if not _rate_ok(user.pk):
        raise LfgError("too_soon")
    what, filename = SHARE_KINDS[kind]
    link = f"{site()}/recap" if kind == "recap" else f"{site()}/u/{user.username}"
    body = {
        "content": f"📸 **{user.username}** compartilhou {what} · <{link}>",
        "attachments": [{"id": 0, "filename": filename}],
    }
    discord_api.post("resultados-e-replays", body, files=[(filename, "image/png", raw)])


# ---- alertas para a equipe (#mod-log) --------------------------------------------------------

ALERT_EVERY = 30 * 60  # o mesmo alerta (mesa travada) no máximo uma vez a cada 30 minutos


def alert(title: str, text: str, once_key: str | None = None) -> None:
    """
    Aviso para a equipe no #mod-log, numa thread. Não toca no banco (serve até com a fila de banco
    travada). `once_key`: não repete o mesmo alerta por ALERT_EVERY.
    """
    from . import discord_roles

    if not discord_api.enabled():
        return
    if once_key and not cache.add(f"discord:alert:{once_key}", 1, ALERT_EVERY):
        return
    body = {"embeds": [{"title": title, "description": text, "color": 0xE4572E}]}
    discord_roles._in_background(discord_api.post, "mod-log", body)


def report_alert(kind_label: str) -> None:
    """Denúncia de imagem nova (accounts/views.py report_image)."""
    alert("🚩 Denúncia de imagem", f"Nova denúncia de **{kind_label}**. Veja a fila em {site()}/admin.")


def tables_stuck_alert() -> None:
    """A fila de banco da mesa parou de responder (tables/watchdog.py)."""
    alert("🧊 Mesa virtual travada", "A fila de banco da mesa parou de responder. Se não voltar em alguns "
          "minutos, o servidor reinicia sozinho.", once_key="tables-stuck")


NEON_STEPS = (80, 90, 100)


def check_neon() -> int:
    """Uso do banco no mês: avisa uma vez quando passa de 80%, 90% e 100% do limite (ou da projeção)."""
    from config import dbawake

    usage = dbawake.month_usage()
    limit = usage.get("limit") or 0
    if not usage.get("tracking") or not limit:
        return 0
    used = (usage.get("cu_hours") or 0) + (usage.get("before") or 0)
    sent = 0
    for step in NEON_STEPS:
        if used >= limit * step / 100 and _claim(f"neon:{usage['month']}:{step}"):
            projected = usage.get("projected")
            discord_api.post("mod-log", {"embeds": [{
                "title": f"🗄️ Banco em {step}% do limite do mês",
                "description": f"{used:.1f} de {limit} CU-horas usadas"
                               + (f", projeção de {projected:.0f} até o fim do mês" if projected else "")
                               + f". Detalhes no painel: {site()}/admin.",
                "color": 0xE4572E,
            }]})
            sent += 1
    projected = usage.get("projected")
    if projected and projected > limit and used < limit * NEON_STEPS[0] / 100 \
            and _claim(f"neon:{usage['month']}:projected"):
        discord_api.post("mod-log", {"embeds": [{
            "title": "🗄️ Banco deve passar do limite este mês",
            "description": f"Projeção de {projected:.0f} CU-horas para um limite de {limit} ({used:.1f} usadas até agora).",
            "color": 0xE4572E,
        }]})
        sent += 1
    return sent


# ---- mensagens diretas -----------------------------------------------------------------------

DM_KINDS = {"match_ready", "table_invite"}  # os avisos do celular (accounts/push.py) que também vão por DM


def dm_targets(user_ids) -> dict[int, str]:
    """{conta: id do Discord} de quem ligou o Discord e pediu os avisos por mensagem direta."""
    from .models import PrivateProfile

    wanted = set(PrivateProfile.objects.filter(user_id__in=list(user_ids), discord_dm=True).values_list("user_id", flat=True))
    return {uid: did for uid, did in discord_api.discord_ids(wanted).items()}


def send_dm(discord_id: str, body: dict) -> bool:
    """Manda a mensagem direta. False se a pessoa fechou as DMs ou saiu do servidor."""
    key = f"discord:dm-channel:{discord_id}"
    channel = cache.get(key)
    if channel is None:
        status, data = discord_api.call("POST", "/users/@me/channels", {"recipient_id": discord_id})
        if status not in (200, 201):
            return False
        channel = data["id"]
        cache.set(key, channel, 7 * 24 * 3600)
    status, _ = discord_api.call("POST", f"/channels/{channel}/messages", {"allowed_mentions": {"parse": []}, **body})
    return status in (200, 201)


def dm_notify(user_ids, kind: str, url: str, **params) -> None:
    """Chamado por push.notify: os mesmos avisos, por DM, para quem ativou na conta."""
    from . import discord_roles, push

    if kind not in DM_KINDS or not discord_api.enabled():
        return
    targets = dm_targets({u for u in user_ids if u})
    if not targets:
        return
    title, text = push.MESSAGES[kind]["pt"]
    link = f"{site()}/table/{url.removeprefix('table:')}" if url.startswith("table:") else f"{site()}{url}"
    body = {
        "embeds": [{"title": title.format(**params)[:200], "description": text.format(**params)[:1000], "color": GOLD,
                    "footer": {"text": "Para parar, desligue os avisos no Discord em Minha conta no site."}}],
        "components": [{"type": 1, "components": [{"type": 2, "style": 5, "label": "Abrir no Upkeeper", "url": link}]}],
    }

    def send_all():
        for did in targets.values():
            send_dm(did, body)

    transaction.on_commit(lambda: discord_roles._in_background(send_all))


def boost_thanks(linked: bool) -> dict:
    """Mensagem direta para quem começou a impulsionar o servidor."""
    if linked:
        text = ("Valeu demais pelo impulso no servidor do Upkeeper! 💛\n\nEnquanto o impulso durar, você é "
                "**apoiador no site** também: selo, nome dourado, sleeves e fundo do campo já estão liberados "
                f"em {site()}/account.")
    else:
        text = ("Valeu demais pelo impulso no servidor do Upkeeper! 💛\n\nVocê já ganhou o cargo **Apoiador** aqui. "
                f"Para ser apoiador **no site** também (selo, nome dourado, sleeves e fundo do campo), entre em "
                f"{site()}/account e conecte o Discord em **Formas de entrar**: em até uma hora o apoio aparece lá.")
    return {"embeds": [{"title": "Obrigado pelo impulso!", "description": text, "color": GOLD}]}


# ---- resumo da semana (#resultados-e-replays) ------------------------------------------------

WEEKLY_HOUR = 10  # segunda-feira, a partir das 10h (horário de Brasília)
MONTHS_PT = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro",
             "outubro", "novembro", "dezembro"]


def _week_bounds(now):
    """Segunda 00:00 da semana passada e desta semana (horário local)."""
    from datetime import timedelta

    from django.utils import timezone

    local = timezone.localtime(now)
    this_monday = local.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=local.weekday())
    return this_monday - timedelta(days=7), this_monday


def weekly_data(start, end) -> dict:
    """Os números da semana: partidas, top 5 em vitórias, a partida mais longa, o precon mais jogado e o líder do mês."""
    from collections import Counter
    from datetime import timedelta

    from django.db.models import Count, Q

    from tables.models import PlayerGameStats, TableResult, TableResultEntry

    entries = TableResultEntry.objects.filter(result__finished_at__gte=start, result__finished_at__lt=end,
                                              player__isnull=False)
    top = list(
        entries.values("player_id")
        .annotate(wins=Count("id", filter=Q(won=True)), games=Count("id"))
        .filter(wins__gt=0).order_by("-wins", "games")[:5]
    )
    longest, precons, seen = None, Counter(), set()
    for row in PlayerGameStats.objects.filter(finished_at__gte=start, finished_at__lt=end).only("replay_id", "data"):
        data = row.data or {}
        deck = data.get("deck") or {}
        if deck.get("kind") == "precon" and deck.get("name"):
            precons[deck["name"]] += 1
        if row.replay_id not in seen:
            seen.add(row.replay_id)
            if data.get("seconds") and (longest is None or data["seconds"] > longest["seconds"]):
                longest = {"seconds": data["seconds"], "turns": data.get("turns") or 0}
    # Líder do mês: o mês do fim da semana (na primeira semana do mês, o mês que acabou)
    month_start = (end - timedelta(days=1)).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    leader = (
        TableResultEntry.objects.filter(result__finished_at__gte=month_start, result__finished_at__lt=end,
                                        player__isnull=False, won=True)
        .values("player_id").annotate(wins=Count("id")).order_by("-wins").first()
    )
    return {
        "games": TableResult.objects.filter(finished_at__gte=start, finished_at__lt=end).count(),
        "top": top,
        "longest": longest,
        "precon": precons.most_common(1)[0] if precons else None,
        "leader": leader,
        "month": month_start.month,
    }


def weekly_body(start, end, data: dict) -> dict | None:
    from datetime import timedelta

    if not data["games"]:
        return None
    ids = [r["player_id"] for r in data["top"]] + ([data["leader"]["player_id"]] if data["leader"] else [])
    names = _public_names(ids)

    def who(uid):
        return f"**{names[uid]}**" if uid in names else "*alguém que joga no anonimato*"

    medals = ["🥇", "🥈", "🥉", "4º", "5º"]
    lines = [f"{medals[i]} {who(r['player_id'])}: {r['wins']} vitória{'s' if r['wins'] != 1 else ''} em {r['games']} partida{'s' if r['games'] != 1 else ''}"
             for i, r in enumerate(data["top"])]
    fields = [{"name": "🏆 Mais vitórias", "value": "\n".join(lines) or "Ninguém venceu esta semana.", "inline": False}]
    if data["longest"]:
        minutes = round(data["longest"]["seconds"] / 60)
        hours = f"{minutes // 60} h {minutes % 60:02d} min" if minutes >= 60 else f"{minutes} min"
        fields.append({"name": "⏳ Partida mais longa", "value": f"{hours}, {data['longest']['turns']} turnos", "inline": True})
    if data["precon"]:
        fields.append({"name": "📦 Precon mais jogado", "value": f"{data['precon'][0]} ({data['precon'][1]}x)", "inline": True})
    if data["leader"]:
        fields.append({"name": f"👑 Líder de {MONTHS_PT[data['month'] - 1]}",
                       "value": f"{who(data['leader']['player_id'])}, {data['leader']['wins']} vitórias", "inline": False})
    last = end - timedelta(days=1)
    return {
        "embeds": [{
            "title": f"📊 Resumo da semana ({start:%d/%m} a {last:%d/%m})",
            "description": f"**{data['games']}** partida{'s' if data['games'] != 1 else ''} com vencedor nas mesas do Upkeeper.",
            "url": f"{site()}/ranking", "color": GOLD, "fields": fields,
            "footer": {"text": "Nomes só de quem autorizou em Minha conta. Ranking completo em upkeeper.online/ranking"},
        }],
        "allowed_mentions": {"parse": []},
    }


def weekly_summary(now=None) -> bool:
    """De hora em hora: na segunda, a partir das 10h, posta o resumo da semana passada (uma vez)."""
    from django.utils import timezone

    now = now or timezone.now()
    local = timezone.localtime(now)
    if not discord_api.enabled() or local.weekday() != 0 or local.hour < WEEKLY_HOUR:
        return False
    start, end = _week_bounds(now)
    year, week, _ = start.isocalendar()
    key = f"weekly:{year}-{week:02d}"
    if not _claim(key):
        return False
    body = weekly_body(start, end, weekly_data(start, end))
    if body is None:
        return False  # semana sem partidas: não posta nada (e não tenta de novo)
    try:
        discord_api.post("resultados-e-replays", body)
    except Exception:
        _unclaim(key)
        raise
    return True


# ---- enquete dos apoiadores (accounts/polls.py) ----------------------------------------------


def poll_announce(poll) -> None:
    """Enquete nova do mês: avisa uma vez no #apoiadores (numa thread)."""
    from django.utils import timezone

    from . import discord_roles
    from .models import SupporterPoll

    if not discord_api.enabled() or poll.announced_at:
        return
    if not SupporterPoll.objects.filter(pk=poll.pk, announced_at__isnull=True).update(announced_at=timezone.now()):
        return  # outro processo já avisou

    def send():
        lines = "\n".join(f"• {o}" for o in poll.options)
        body = {
            "embeds": [{"title": "🗳️ Enquete dos apoiadores", "url": f"{site()}/support",
                        "description": f"**{poll.question}**\n\n{lines}\n\nVote na página Apoie até o fim do mês.",
                        "color": GOLD}],
            "components": [{"type": 1, "components": [
                {"type": 2, "style": 5, "label": "Votar", "url": f"{site()}/support#poll"}]}],
        }
        try:
            discord_api.post("apoiadores", body)
        except Exception:
            SupporterPoll.objects.filter(pk=poll.pk).update(announced_at=None)
            raise

    discord_roles._in_background(send)


def poll_results() -> int:
    """De hora em hora: enquetes de meses que acabaram ganham o resultado no #novidades (uma vez)."""
    from django.utils import timezone

    from . import polls
    from .models import SupporterPoll

    if not discord_api.enabled():
        return 0
    posted = 0
    for poll in SupporterPoll.objects.filter(month__lt=polls.this_month(), posted_at__isnull=True):
        if not SupporterPoll.objects.filter(pk=poll.pk, posted_at__isnull=True).update(posted_at=timezone.now()):
            continue
        votes = polls.counts(poll)
        total = sum(votes)
        if not total:
            continue  # ninguém votou: não posta nada
        order = sorted(range(len(votes)), key=lambda i: -votes[i])
        lines = [f"{'🏆 ' if votes[i] == votes[order[0]] else '• '}{poll.options[i]}: "
                 f"{votes[i]} voto{'s' if votes[i] != 1 else ''} ({round(100 * votes[i] / total)}%)" for i in order]
        month = f"{MONTHS_PT[poll.month.month - 1]} de {poll.month.year}"
        body = {"embeds": [{
            "title": f"🗳️ Resultado da enquete dos apoiadores ({month})",
            "description": f"**{poll.question}**\n\n" + "\n".join(lines),
            "color": GOLD,
            "footer": {"text": "Quem apoia o Upkeeper vota todo mês: upkeeper.online/support"},
        }], "allowed_mentions": {"parse": []}}
        try:
            discord_api.post("novidades", body)
        except Exception:
            SupporterPoll.objects.filter(pk=poll.pk).update(posted_at=None)
            raise
        posted += 1
    return posted
