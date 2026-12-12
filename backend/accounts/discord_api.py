"""
Cliente mínimo da API REST do Discord, com o token do bot do servidor do Upkeeper.

Não há bot online: o backend só chama a API quando precisa (dar um cargo, postar num canal). Os
canais e cargos são achados pelo nome (os do layout em discord-server/layout.py) e guardados no
cache por 6 horas. Sem DISCORD_BOT_TOKEN e DISCORD_GUILD_ID, `enabled()` é falso e nada roda.
"""

import json
import secrets
import time
import urllib.error
import urllib.request

from django.conf import settings
from django.core.cache import cache

API = "https://discord.com/api/v10"
NAMES_TTL = 6 * 3600


class DiscordError(Exception):
    pass


def enabled() -> bool:
    return bool(settings.DISCORD_BOT_TOKEN and settings.DISCORD_GUILD_ID)


def guild() -> str:
    return settings.DISCORD_GUILD_ID


def call(method: str, path: str, body=None, files: list[tuple[str, str, bytes]] | None = None,
         auth: bool = True) -> tuple[int, object]:
    """
    (status, json). `files`: [(nome, tipo, bytes)] vai como multipart, com `body` em payload_json.
    429 espera e tenta de novo; falha de rede vira DiscordError.
    """
    headers = {
        "User-Agent": "DiscordBot (https://www.upkeeper.online, 1.0)",
        "X-Audit-Log-Reason": "Upkeeper: site",
    }
    if auth:
        headers["Authorization"] = f"Bot {settings.DISCORD_BOT_TOKEN}"
    data = None
    if files:
        boundary = secrets.token_hex(16)
        parts = [
            f'--{boundary}\r\nContent-Disposition: form-data; name="payload_json"\r\n'
            f"Content-Type: application/json\r\n\r\n{json.dumps(body or {})}\r\n".encode()
        ]
        for i, (name, ctype, raw) in enumerate(files):
            parts.append(
                f'--{boundary}\r\nContent-Disposition: form-data; name="files[{i}]"; filename="{name}"\r\n'
                f"Content-Type: {ctype}\r\n\r\n".encode() + raw + b"\r\n"
            )
        parts.append(f"--{boundary}--\r\n".encode())
        data = b"".join(parts)
        headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
    elif body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    for _ in range(3):
        req = urllib.request.Request(API + path, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=15) as res:
                raw = res.read()
                return res.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as err:
            raw = err.read()
            try:
                payload = json.loads(raw) if raw else None
            except ValueError:
                payload = None
            if err.code == 429:
                time.sleep(min(float((payload or {}).get("retry_after", 1)), 10) + 0.2)
                continue
            return err.code, payload
        except (urllib.error.URLError, TimeoutError, ValueError) as err:
            raise DiscordError(str(err)) from None
    raise DiscordError("rate limited")


def ok(status: int, payload, what: str):
    if status not in (200, 201, 204):
        raise DiscordError(f"{what}: HTTP {status} {json.dumps(payload)[:200] if payload else ''}")
    return payload


def _names(kind: str) -> dict[str, str]:
    """{nome: id} dos canais ("channels") ou cargos ("roles") do servidor."""
    key = f"discord:{kind}"
    found = cache.get(key)
    if found is None:
        status, rows = call("GET", f"/guilds/{guild()}/{kind}")
        found = {r["name"]: r["id"] for r in ok(status, rows, kind)}
        cache.set(key, found, NAMES_TTL)
    return found


def channel_id(name: str) -> str | None:
    return _names("channels").get(name)


def role_id(name: str) -> str | None:
    return _names("roles").get(name)


def post(channel: str, body: dict, files=None) -> dict:
    """Posta no canal pelo nome. Menções só dos cargos citados em allowed_mentions."""
    cid = channel_id(channel)
    if cid is None:
        raise DiscordError(f"canal #{channel} não existe")
    body = {"allowed_mentions": {"parse": []}, **body}
    status, msg = call("POST", f"/channels/{cid}/messages", body, files=files)
    return ok(status, msg, f"post #{channel}")


def discord_ids(user_ids) -> dict[int, str]:
    """{conta do site: id do Discord} de quem ligou o Discord na conta."""
    from .models import SocialAccount

    return dict(
        SocialAccount.objects.filter(user_id__in=list(user_ids), provider=SocialAccount.Provider.DISCORD)
        .values_list("user_id", "uid")
    )
