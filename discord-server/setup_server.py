"""Monta (ou atualiza) o servidor do Upkeeper no Discord a partir de layout.py.

Uso, dentro desta pasta:
    python setup_server.py --check            confere os textos e limites, sem falar com o Discord
    python setup_server.py                    aplica tudo no servidor
    python setup_server.py --remove-extras    aplica e apaga canais que não estão no layout

Precisa de DISCORD_BOT_TOKEN e DISCORD_GUILD_ID (no ambiente ou num arquivo .env nesta pasta).
Só usa a biblioteca padrão do Python. Pode rodar quantas vezes quiser: o que já existe é atualizado.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import layout as L

API = "https://discord.com/api/v10"
HERE = Path(__file__).resolve().parent
TYPES = {"text": 0, "voice": 2, "category": 4, "announcement": 5, "forum": 15}
TEXTUAL = {0, 5}

READONLY_DENY = L.perms("SEND_MESSAGES", "CREATE_PUBLIC_THREADS", "CREATE_PRIVATE_THREADS", "SEND_MESSAGES_IN_THREADS")
STAFF_ALLOW = L.perms("VIEW_CHANNEL", "SEND_MESSAGES", "CREATE_PUBLIC_THREADS", "SEND_MESSAGES_IN_THREADS",
                      "CONNECT", "SPEAK")

warnings: list[str] = []


def say(msg: str) -> None:
    print(msg, flush=True)


def warn(msg: str) -> None:
    warnings.append(msg)
    say(f"  ! {msg}")


# ---------------------------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------------------------

class ApiError(Exception):
    def __init__(self, status: int, body):
        self.status, self.body = status, body
        super().__init__(f"HTTP {status}: {json.dumps(body, ensure_ascii=False)[:600]}")


class Discord:
    def __init__(self, token: str):
        self.headers = {
            "Authorization": f"Bot {token}",
            "User-Agent": "DiscordBot (https://www.upkeeper.online, 1.0)",
            "Content-Type": "application/json",
        }

    def call(self, method: str, path: str, body=None, reason: str = "Configuração do servidor"):
        data = None if body is None else json.dumps(body).encode()
        headers = dict(self.headers, **{"X-Audit-Log-Reason": urllib.parse.quote(reason)})
        for _ in range(6):
            req = urllib.request.Request(API + path, data=data, method=method, headers=headers)
            try:
                with urllib.request.urlopen(req, timeout=30) as res:
                    raw = res.read()
                    if res.headers.get("X-RateLimit-Remaining") == "0":
                        time.sleep(float(res.headers.get("X-RateLimit-Reset-After", "1")))
                    return json.loads(raw) if raw else None
            except urllib.error.HTTPError as err:
                raw = err.read()
                try:
                    payload = json.loads(raw) if raw else {}
                except ValueError:
                    payload = {"raw": raw.decode(errors="replace")[:300]}
                if err.code == 429:
                    time.sleep(float(payload.get("retry_after", 1)) + 0.25)
                    continue
                raise ApiError(err.code, payload) from None
        raise ApiError(429, {"message": "muitas tentativas"})

    get = lambda self, p: self.call("GET", p)  # noqa: E731
    post = lambda self, p, b=None: self.call("POST", p, b if b is not None else {})  # noqa: E731
    patch = lambda self, p, b: self.call("PATCH", p, b)  # noqa: E731
    put = lambda self, p, b=None: self.call("PUT", p, b)  # noqa: E731
    delete = lambda self, p: self.call("DELETE", p)  # noqa: E731


# ---------------------------------------------------------------------------------------------
# Textos: {#canal} e {@Cargo}
# ---------------------------------------------------------------------------------------------

PLACEHOLDER = re.compile(r"\{([#@])([^{}]+)\}")


def render(value, channels: dict[str, str], roles: dict[str, str]):
    if isinstance(value, str):
        def sub(m: re.Match) -> str:
            kind, name = m.group(1), m.group(2)
            table = channels if kind == "#" else roles
            if name not in table:
                raise KeyError(f"{kind}{name} não existe no layout")
            return f"<#{table[name]}>" if kind == "#" else f"<@&{table[name]}>"
        return PLACEHOLDER.sub(sub, value)
    if isinstance(value, list):
        return [render(v, channels, roles) for v in value]
    if isinstance(value, dict):
        return {k: render(v, channels, roles) for k, v in value.items()}
    return value


def all_channels():
    for cat in L.CATEGORIES:
        for ch in cat["channels"]:
            yield cat, ch


def check() -> int:
    """Confere placeholders e os limites do Discord sem tocar em nada."""
    fake_ch = {ch["name"]: str(10**17 + i) for i, (_, ch) in enumerate(all_channels())}
    fake_roles = {r["name"]: str(2 * 10**17 + i) for i, r in enumerate(L.ROLES)}
    problems: list[str] = []

    def check_embeds(where: str, embeds: list[dict]) -> None:
        total = 0
        for e in render(embeds, fake_ch, fake_roles):
            size = len(e.get("title", "")) + len(e.get("description", "")) + len(e.get("footer", {}).get("text", ""))
            if len(e.get("title", "")) > 256:
                problems.append(f"{where}: título com mais de 256")
            if len(e.get("description", "")) > 4096:
                problems.append(f"{where}: descrição com mais de 4096")
            for f in e.get("fields", []):
                size += len(f["name"]) + len(f["value"])
                if len(f["name"]) > 256 or len(f["value"]) > 1024:
                    problems.append(f"{where}: campo '{f['name']}' passou do limite ({len(f['value'])}/1024)")
            if len(e.get("fields", [])) > 25:
                problems.append(f"{where}: mais de 25 campos")
            total += size
        if total > 6000:
            problems.append(f"{where}: embeds somam {total} caracteres (máx. 6000)")

    names = [ch["name"] for _, ch in all_channels()]
    if len(set(names)) != len(names):
        problems.append("há canais com o mesmo nome")
    for _, ch in all_channels():
        where = f"#{ch['name']}"
        if ch["type"] != "voice" and not re.fullmatch(r"[a-z0-9\-_]{1,100}", ch["name"]):
            problems.append(f"{where}: nome de canal de texto deve ser minúsculo, sem espaço")
        limit = 4096 if ch["type"] == "forum" else 1024
        if len(ch.get("topic", "")) > limit:
            problems.append(f"{where}: tópico com mais de {limit}")
        for i, msg in enumerate(ch.get("messages", [])):
            check_embeds(f"{where} mensagem {i + 1}", msg["embeds"])
        for post in ch.get("posts", []):
            check_embeds(f"{where} post '{post['name']}'", post["embeds"])
        if len(ch.get("tags", [])) > 20:
            problems.append(f"{where}: mais de 20 etiquetas")
        for tag in ch.get("tags", []):
            if len(tag[0]) > 20:
                problems.append(f"{where}: etiqueta '{tag[0]}' com mais de 20 letras")
    ws = L.WELCOME_SCREEN
    if len(ws["description"]) > 140:
        problems.append("tela de boas-vindas: descrição com mais de 140")
    for name, desc, _ in ws["channels"]:
        if name not in fake_ch:
            problems.append(f"tela de boas-vindas: canal {name} não existe")
        if len(desc) > 42:
            problems.append(f"tela de boas-vindas: '{desc}' com mais de 42")
    if len(L.GUILD["description"]) > 120:
        problems.append("descrição do servidor com mais de 120")
    ob = L.ONBOARDING
    textual_public = [n for _, ch in all_channels() for n in [ch["name"]]
                      if ch["access"] == "public" and ch["type"] != "voice"]
    if len(ob["default_channels"]) < 7 or len([n for n in ob["default_channels"] if n in textual_public]) < 5:
        problems.append("entrada: precisa de 7 canais padrão, 5 deles abertos para escrever")
    for prompt in ob["prompts"]:
        for opt in prompt["options"]:
            for n in opt.get("channels", []) + ob["default_channels"]:
                if n not in fake_ch:
                    problems.append(f"entrada: canal {n} não existe")
            for r in opt.get("roles", []):
                if r not in fake_roles:
                    problems.append(f"entrada: cargo {r} não existe")
            if len(opt.get("description", "")) > 100:
                problems.append(f"entrada: descrição de '{opt['title']}' com mais de 100")
    if not (HERE / L.GUILD["icon"]).exists():
        problems.append(f"ícone não encontrado: {L.GUILD['icon']}")

    for p in problems:
        say(f"  ✗ {p}")
    count = sum(1 for _ in all_channels())
    say(f"{len(L.ROLES)} cargos, {len(L.CATEGORIES)} categorias, {count} canais. "
        + ("Tudo certo." if not problems else f"{len(problems)} problema(s)."))
    return 1 if problems else 0


# ---------------------------------------------------------------------------------------------
# Aplicar
# ---------------------------------------------------------------------------------------------

def snowflake(_n=[0]) -> str:
    _n[0] += 1
    return str(((int(time.time() * 1000) - 1420070400000) << 22) | (_n[0] & 0xFFF))


def overwrites(access: str, gid: str, roles: dict[str, str]) -> list[dict]:
    if access == "public":
        return []
    out = []
    if access == "readonly":
        out.append({"id": gid, "type": 0, "allow": str(L.P["ADD_REACTIONS"]), "deny": str(READONLY_DENY)})
    elif access in ("staff", "supporters"):
        out.append({"id": gid, "type": 0, "allow": "0", "deny": str(L.P["VIEW_CHANNEL"])})
    if access == "supporters":  # canal dos apoiadores: os cargos dados pelo site (accounts/discord_roles.py)
        for name in ("Apoiador", "Fundador"):
            out.append({"id": roles[name], "type": 0, "allow": str(L.P["VIEW_CHANNEL"]), "deny": "0"})
    for name in L.STAFF:
        out.append({"id": roles[name], "type": 0, "allow": str(STAFF_ALLOW), "deny": "0"})
    return out


# Igual a backend/accounts/discord_posts.py
TAG_EMOJI = {"table": "🎲", "deal": "🃏", "site": "🌐", "account": "👤", "privacy": "🔒",
             "security": "🛡️", "speed": "⚡", "fix": "🔧"}


class Setup:
    def __init__(self, api: Discord, gid: str):
        self.api, self.gid = api, gid
        self.me = api.get("/users/@me")
        self.guild = api.get(f"/guilds/{gid}")
        self.roles: dict[str, str] = {}
        self.channels: dict[str, dict] = {}   # nome do layout -> canal do Discord
        self.categories: dict[str, dict] = {}

    # --- servidor e cargos -----------------------------------------------------------------
    def guild_basics(self) -> None:
        say("Servidor")
        body = {
            "name": L.GUILD["name"],
            "preferred_locale": L.GUILD["preferred_locale"],
            "default_message_notifications": 1,  # só menções
            "verification_level": 1,             # e-mail verificado
            "explicit_content_filter": 2,        # analisa mídia de todos
        }
        icon = HERE / L.GUILD["icon"]
        if not self.guild.get("icon") and icon.exists():
            body["icon"] = "data:image/png;base64," + base64.b64encode(icon.read_bytes()).decode()
        self.guild = self.api.patch(f"/guilds/{self.gid}", body)
        if not self.me.get("avatar") and icon.exists():
            try:
                self.api.patch("/users/@me", {"avatar": "data:image/png;base64," + base64.b64encode(icon.read_bytes()).decode()})
            except ApiError as e:
                warn(f"avatar do bot: {e}")

    def sync_roles(self) -> None:
        say("Cargos")
        self.api.patch(f"/guilds/{self.gid}/roles/{self.gid}", {"permissions": str(L.EVERYONE)})
        existing = {r["name"]: r for r in self.api.get(f"/guilds/{self.gid}/roles") if not r.get("managed")}
        for spec in L.ROLES:
            body = {"name": spec["name"], "color": spec["color"], "hoist": spec["hoist"],
                    "mentionable": spec["mentionable"], "permissions": str(spec["permissions"])}
            if spec["name"] in existing:
                role = self.api.patch(f"/guilds/{self.gid}/roles/{existing[spec['name']]['id']}", body)
                say(f"  = {spec['name']}")
            else:
                role = self.api.post(f"/guilds/{self.gid}/roles", body)
                say(f"  + {spec['name']}")
            self.roles[spec["name"]] = role["id"]
        # Ordem: o primeiro da lista fica mais alto, todos abaixo do cargo do bot. O bot só mexe
        # (e só dá a alguém) cargos abaixo do dele, mesmo sendo Administrador; e não pode subir o
        # próprio cargo: isso só o dono do servidor faz, arrastando na lista.
        all_roles = self.api.get(f"/guilds/{self.gid}/roles")
        mine = [r for r in all_roles if r.get("tags", {}).get("bot_id") == self.me["id"]]
        bot_role = max(mine, key=lambda r: (r["position"], -int(r["id"])), default=None)
        n = len(L.ROLES)
        if bot_role is None or bot_role["position"] <= n:
            name = bot_role["name"] if bot_role else self.me["username"]
            warn(f"o cargo do bot ({name}) precisa ficar no topo: em Configurações do servidor > Cargos, "
                 f"arraste \"{name}\" para cima de todos e rode o script de novo")
            return
        positions = [{"id": self.roles[s["name"]], "position": n - i} for i, s in enumerate(L.ROLES)]
        try:
            self.api.patch(f"/guilds/{self.gid}/roles", positions)
            say("  = ordem dos cargos")
        except ApiError as e:
            warn(f"ordem dos cargos: {e}")

    # --- canais ----------------------------------------------------------------------------
    def _existing(self) -> list[dict]:
        return self.api.get(f"/guilds/{self.gid}/channels")

    def sync_channels(self, final: bool, community: bool) -> None:
        """1ª passada: canais de texto e voz. 2ª (final): fóruns e, com Comunidade, canais de anúncio."""
        say("Canais" if not final else "Canais (fóruns e anúncios)")
        community = community or "COMMUNITY" in self.guild.get("features", [])
        current = self._existing()
        by_key = {}
        for c in current:
            by_key.setdefault((c["name"].lower(), c["type"] == 4), c)

        for ci, cat in enumerate(L.CATEGORIES):
            key = (cat["name"].lower(), True)
            body = {"name": cat["name"], "type": 4, "position": ci,
                    "permission_overwrites": overwrites(cat.get("access", "public"), self.gid, self.roles)}
            if key in by_key:
                c = self.api.patch(f"/channels/{by_key[key]['id']}", {k: v for k, v in body.items() if k != "type"})
            else:
                c = self.api.post(f"/guilds/{self.gid}/channels", body)
                say(f"  + {cat['name']}")
            self.categories[cat["name"]] = c

        for cat, ch in all_channels():
            want = TYPES[ch["type"]]
            if not final and ch["type"] == "forum":
                continue  # fóruns depois da comunidade ligada
            create_type = 0 if (want == 5 and not community) else want
            found = next((c for c in current if c["name"].lower() == ch["name"].lower() and c["type"] != 4
                          and (c["type"] == want or (c["type"] in TEXTUAL and want in TEXTUAL))), None)
            body: dict = {
                "name": ch["name"],
                "parent_id": self.categories[cat["name"]]["id"],
                "position": cat["channels"].index(ch),
                "permission_overwrites": overwrites(ch["access"], self.gid, self.roles),
            }
            if want in TEXTUAL or want == 15:
                body["topic"] = ch.get("topic", "")
                body["nsfw"] = False
            if want == 0:
                body["rate_limit_per_user"] = ch.get("slowmode", 0)
            if want == 2:
                body["user_limit"] = ch.get("user_limit", 0)
            if want == 15:
                old_tags = {t["name"]: t for t in (found or {}).get("available_tags", [])}
                tags = []
                for tag in ch.get("tags", []):
                    t = {"name": tag[0], "emoji_name": tag[1], "emoji_id": None,
                         "moderated": len(tag) > 2 and tag[2]}
                    if tag[0] in old_tags:
                        t["id"] = old_tags[tag[0]]["id"]
                    tags.append(t)
                body["available_tags"] = tags
                body["default_forum_layout"] = 2 if ch.get("layout") == "gallery" else 1
                body["default_sort_order"] = 0
                if ch.get("reaction"):
                    body["default_reaction_emoji"] = {"emoji_name": ch["reaction"], "emoji_id": None}
            try:
                if found:
                    if found["type"] != create_type:
                        body["type"] = create_type
                    c = self.api.patch(f"/channels/{found['id']}", body)
                else:
                    c = self.api.post(f"/guilds/{self.gid}/channels", dict(body, type=create_type))
                    say(f"  + #{ch['name']}")
            except ApiError as e:
                if want == 15 and not found:
                    warn(f"#{ch['name']}: fórum recusado ({e.status}); criado como canal de texto")
                    body.pop("available_tags", None); body.pop("default_forum_layout", None)
                    body.pop("default_sort_order", None); body.pop("default_reaction_emoji", None)
                    c = self.api.post(f"/guilds/{self.gid}/channels", dict(body, type=0))
                else:
                    raise
            self.channels[ch["name"]] = c

    def remove_extras(self, really: bool) -> None:
        wanted = {c["id"] for c in self.channels.values()} | {c["id"] for c in self.categories.values()}
        extras = [c for c in self._existing() if c["id"] not in wanted]
        if not extras:
            return
        say("Canais fora do layout" + ("" if really else " (rode com --remove-extras para apagar)"))
        for c in sorted(extras, key=lambda c: c["type"] != 4):
            if really:
                try:
                    self.api.delete(f"/channels/{c['id']}")
                    say(f"  - {c['name']}")
                except ApiError as e:
                    warn(f"não apaguei {c['name']}: {e}")
            else:
                say(f"  ? {c['name']}")

    # --- comunidade ------------------------------------------------------------------------
    def enable_community(self) -> bool:
        say("Comunidade")
        features = set(self.guild.get("features", []))
        rules = self.channels[L.COMMUNITY["rules_channel"]]["id"]
        updates = self.channels[L.COMMUNITY["updates_channel"]]["id"]
        try:
            if "COMMUNITY" not in features:
                self.guild = self.api.patch(f"/guilds/{self.gid}", {
                    "features": sorted(features | {"COMMUNITY"}),
                    "rules_channel_id": rules, "public_updates_channel_id": updates,
                    "verification_level": 1, "explicit_content_filter": 2,
                })
                say("  + servidor de comunidade ligado")
            self.guild = self.api.patch(f"/guilds/{self.gid}", {
                "rules_channel_id": rules, "public_updates_channel_id": updates,
                "safety_alerts_channel_id": updates,
                "system_channel_id": self.channels[L.COMMUNITY["system_channel"]]["id"],
                "description": L.GUILD["description"],
            })
            return True
        except ApiError as e:
            warn(f"não consegui ligar a Comunidade ({e}); ligue em Configurações do servidor > Ativar comunidade e rode de novo")
            return False

    # --- mensagens -------------------------------------------------------------------------
    def _r(self, value):
        return render(value, {n: c["id"] for n, c in self.channels.items()}, self.roles)

    def sync_messages(self) -> None:
        say("Textos")
        for _, ch in all_channels():
            if ch["name"] not in self.channels:
                continue
            channel = self.channels[ch["name"]]
            if channel["type"] == 15:
                self._sync_posts(ch, channel)
                continue
            if channel["type"] not in TEXTUAL:
                continue
            wanted = ch.get("messages", [])
            if not wanted:
                continue
            # Só mexe nos textos do layout, achados pelo título. As mensagens que o site posta sozinho
            # (#novidades, #torneios, #procurando-mesa, #mod-log...) são do mesmo bot e ficam para sempre.
            history = self.api.get(f"/channels/{channel['id']}/messages?limit=100")
            mine = sorted((m for m in history if m["author"]["id"] == self.me["id"]), key=lambda m: int(m["id"]))
            by_title = {}
            for m in mine:
                title = (m.get("embeds") or [{}])[0].get("title")
                by_title.setdefault(title, m)
            for msg in wanted:
                body = {"content": "", "embeds": self._r(msg["embeds"]), "allowed_mentions": {"parse": []}}
                found = by_title.get(body["embeds"][0].get("title"))
                if found:
                    sent = self.api.patch(f"/channels/{channel['id']}/messages/{found['id']}", body)
                else:
                    sent = self.api.post(f"/channels/{channel['id']}/messages", body)
                    say(f"  + #{ch['name']}")
                if msg.get("pin") and not sent.get("pinned"):
                    try:
                        self.api.put(f"/channels/{channel['id']}/pins/{sent['id']}")
                    except ApiError as e:
                        warn(f"fixar em #{ch['name']}: {e}")

    def repost_news(self, since: str) -> None:
        """
        Posta de novo no #novidades as novidades do site desde `since` (AAAA-MM-DD), um dia por
        mensagem, do mais antigo para o mais novo, sem marcar ninguém. Para refazer o histórico.
        """
        import urllib.request

        req = urllib.request.Request(f"{L.SITE}/changelog.json", headers={"User-Agent": "Upkeeper"})
        with urllib.request.urlopen(req, timeout=15) as res:
            days = json.loads(res.read())
        days = sorted((d for d in days if d["date"] >= since), key=lambda d: d["date"])
        channel = next((c["id"] for c in self._existing() if c["name"] == "novidades" and c["type"] != 4), None)
        if channel is None:
            warn("não achei o canal #novidades")
            return
        say(f"Novidades desde {since}: {len(days)} dia(s)")
        for day in days:
            y, m, d = day["date"].split("-")
            lines = [f"{TAG_EMOJI.get(c.get('tag'), '✨')} {c['pt']}" for c in day.get("changes", [])]
            text = "\n\n".join(lines)[:4000]
            self.api.post(f"/channels/{channel}/messages", {
                "embeds": [{"title": f"✨ Novidades de {d}/{m}/{y}", "url": f"{L.SITE}/changelog", "description": text,
                            "color": 0xECB93F, "footer": {"text": "Lista completa em upkeeper.online/changelog"}}],
                "allowed_mentions": {"parse": []},
            })
            say(f"  + {d}/{m}/{y} ({len(lines)})")

    def _sync_posts(self, ch: dict, forum: dict) -> None:
        threads = self.api.get(f"/guilds/{self.gid}/threads/active").get("threads", [])
        try:
            threads += self.api.get(f"/channels/{forum['id']}/threads/archived/public?limit=100").get("threads", [])
        except ApiError:
            pass
        for post in ch.get("posts", []):
            body = {"content": "", "embeds": self._r(post["embeds"]), "allowed_mentions": {"parse": []}}
            found = next((t for t in threads if t.get("parent_id") == forum["id"] and t["name"] == post["name"]
                          and t.get("owner_id") == self.me["id"]), None)
            if found:
                self.api.patch(f"/channels/{found['id']}", {"archived": False})
                self.api.patch(f"/channels/{found['id']}/messages/{found['id']}", body)
                thread = found
            else:
                thread = self.api.post(f"/channels/{forum['id']}/threads", {"name": post["name"], "message": body})
                say(f"  + #{ch['name']}: {post['name']}")
            try:
                self.api.patch(f"/channels/{thread['id']}", {"flags": 2, "locked": True})  # fixado no topo
            except ApiError as e:
                warn(f"fixar post em #{ch['name']}: {e}")

    # --- entrada, boas-vindas, automod, convite ----------------------------------------------
    def welcome_screen(self) -> None:
        ws = L.WELCOME_SCREEN
        try:
            self.api.patch(f"/guilds/{self.gid}/welcome-screen", {
                "enabled": True, "description": ws["description"],
                "welcome_channels": [{"channel_id": self.channels[n]["id"], "description": d,
                                      "emoji_id": None, "emoji_name": e} for n, d, e in ws["channels"]],
            })
            say("  = tela de boas-vindas")
        except ApiError as e:
            warn(f"tela de boas-vindas: {e}")

    def onboarding(self) -> None:
        ob = L.ONBOARDING
        try:
            old = self.api.get(f"/guilds/{self.gid}/onboarding")
        except ApiError:
            old = {"prompts": []}
        old_prompts = {p["title"]: p for p in old.get("prompts", [])}
        ids = lambda names: [self.channels[n]["id"] for n in names if n in self.channels]  # noqa: E731
        prompts = []
        for spec in ob["prompts"]:
            prev = old_prompts.get(spec["title"], {})
            prev_opts = {o["title"]: o for o in prev.get("options", [])}
            options = []
            for o in spec["options"]:
                options.append({
                    "id": prev_opts.get(o["title"], {}).get("id") or snowflake(),
                    "title": o["title"], "description": o.get("description", ""),
                    "emoji_name": o.get("emoji"), "emoji_id": None, "emoji_animated": False,
                    "role_ids": [self.roles[r] for r in o.get("roles", [])],
                    "channel_ids": ids(o.get("channels", [])),
                })
            prompts.append({
                "id": prev.get("id") or snowflake(), "type": 0, "title": spec["title"],
                "single_select": spec["single"], "required": spec["required"], "in_onboarding": True,
                "options": options,
            })
        try:
            self.api.put(f"/guilds/{self.gid}/onboarding", {
                "prompts": prompts, "default_channel_ids": ids(ob["default_channels"]),
                "enabled": True, "mode": 0,
            })
            say("  = entrada (Canais e cargos)")
        except ApiError as e:
            warn(f"entrada (Canais e cargos): {e}")

    def automod(self) -> None:
        log = self.channels["mod-log"]["id"]
        staff = [self.roles[n] for n in L.STAFF]
        block = lambda text: [  # noqa: E731
            {"type": 1, "metadata": {"custom_message": text}},
            {"type": 2, "metadata": {"channel_id": log}},
        ]
        rules = [
            {"name": "Golpes comuns", "trigger_type": 1, "trigger_metadata": {"keyword_filter": L.SCAM_KEYWORDS},
             "actions": block("Mensagem bloqueada: parece golpe. Se foi engano, fale com a moderação.")},
            {"name": "Spam", "trigger_type": 3, "actions": block("Mensagem bloqueada como spam.")[:1]},
            {"name": "Conteúdo ofensivo", "trigger_type": 4, "trigger_metadata": {"presets": [2, 3]},
             "actions": block("Mensagem bloqueada pelas regras do servidor.")},
            {"name": "Menções em massa", "trigger_type": 5,
             "trigger_metadata": {"mention_total_limit": 6, "mention_raid_protection_enabled": True},
             "actions": block("Menções demais numa mensagem só.") + [
                 {"type": 3, "metadata": {"duration_seconds": 600}}]},
        ]
        try:
            existing = self.api.get(f"/guilds/{self.gid}/auto-moderation/rules")
        except ApiError as e:
            warn(f"AutoMod: {e}")
            return
        for rule in rules:
            body = dict(rule, event_type=1, enabled=True, exempt_roles=staff)
            match = next((r for r in existing if r["trigger_type"] == rule["trigger_type"]
                          and (rule["trigger_type"] != 1 or r["name"] == rule["name"])), None)
            if match and match.get("creator_id") != self.me["id"]:
                # Regra criada pelo Discord (ao ligar a Comunidade) ou à mão: o bot não edita, e só
                # cabe uma de cada tipo. Fica a que já existe.
                say(f"  = AutoMod: {rule['name']} (mantida a regra \"{match['name']}\" que já existia)")
                continue
            try:
                if match:
                    self.api.patch(f"/guilds/{self.gid}/auto-moderation/rules/{match['id']}",
                                   {k: v for k, v in body.items() if k not in ("trigger_type", "event_type")})
                else:
                    self.api.post(f"/guilds/{self.gid}/auto-moderation/rules", body)
                say(f"  = AutoMod: {rule['name']}")
            except ApiError as e:
                warn(f"AutoMod '{rule['name']}': {e}")

    def commands(self) -> None:
        """Comandos do bot neste servidor (aparecem na hora). Quem responde é o backend do site."""
        try:
            app = self.api.get("/applications/@me")
            self.api.put(f"/applications/{app['id']}/guilds/{self.gid}/commands", L.COMMANDS)
            say(f"  = comandos: {', '.join('/' + c['name'] for c in L.COMMANDS)}")
            # Linked Roles: os números que o site grava no perfil (accounts/discord_linked.py)
            self.api.put(f"/applications/{app['id']}/role-connections/metadata", L.LINKED_ROLES)
            say(f"  = Linked Roles: {', '.join(m['key'] for m in L.LINKED_ROLES)}")
        except ApiError as e:
            warn(f"comandos do bot: {e}. Se for 'Missing Access', convide o bot de novo com o link do README "
                 "(ele inclui applications.commands)")

    def invite(self) -> str | None:
        channel = self.channels["boas-vindas"]["id"]
        try:
            for inv in self.api.get(f"/guilds/{self.gid}/invites"):
                if inv.get("inviter", {}).get("id") == self.me["id"] and inv.get("max_age") == 0 \
                        and inv.get("channel", {}).get("id") == channel:
                    return f"https://discord.gg/{inv['code']}"
            inv = self.api.post(f"/channels/{channel}/invites", {"max_age": 0, "max_uses": 0, "unique": True})
            return f"https://discord.gg/{inv['code']}"
        except ApiError as e:
            warn(f"convite: {e}")
            return None


def load_env() -> None:
    env = HERE / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="só confere o layout, sem falar com o Discord")
    ap.add_argument("--remove-extras", action="store_true", help="apaga canais que não estão no layout")
    ap.add_argument("--repost-news", metavar="AAAA-MM-DD",
                    help="posta de novo no #novidades as novidades do site desde essa data e para")
    args = ap.parse_args()
    if args.check:
        return check()
    if check():
        return 1

    load_env()
    token, gid = os.environ.get("DISCORD_BOT_TOKEN"), os.environ.get("DISCORD_GUILD_ID")
    if not token or not gid:
        say("Faltam DISCORD_BOT_TOKEN e DISCORD_GUILD_ID (veja o README.md desta pasta).")
        return 1

    try:
        s = Setup(Discord(token), gid)
    except ApiError as e:
        say(f"Não consegui entrar no servidor: {e}\nO bot foi convidado com permissão de Administrador?")
        return 1
    say(f"Bot {s.me['username']} no servidor {s.guild['name']}\n")
    if args.repost_news:
        s.repost_news(args.repost_news)
        return 0
    s.guild_basics()
    s.sync_roles()
    s.sync_channels(final=False, community=False)
    community = s.enable_community()
    s.sync_channels(final=True, community=community)
    s.remove_extras(args.remove_extras)
    s.sync_messages()
    if community:
        say("Entrada e moderação")
        s.welcome_screen()
        s.onboarding()
    s.automod()
    s.commands()
    link = s.invite()

    say("\nPronto." + (f" Convite permanente: {link}" if link else ""))
    if warnings:
        say(f"\n{len(warnings)} aviso(s):")
        for w in warnings:
            say(f"  - {w}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
