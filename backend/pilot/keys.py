"""
Chave da IA: criar, trocar, apagar e achar a conta pela chave.

A chave (`upk_ai_...`) só existe em texto na resposta de quem a criou; o banco guarda o SHA-256.
Achar a conta pela chave passa por um cache na memória (o servidor tem um processo só): a IA chama
o servidor a cada poucos segundos e não pode manter o Neon acordado.

Só apoiadores com o apoio ativo usam a IA (criar a chave, entregar o lugar e chamar o servidor).
Quando o apoio vence, a chave fica guardada mas para de valer (em até CACHE_SECONDS) e volta a
valer se a pessoa renovar.
"""

import hashlib
import secrets
import time

from channels.db import database_sync_to_async
from django.db import transaction

from accounts import supporter

from .models import PilotKey

PREFIX = "upk_ai_"
NAME_MAX = 30
CACHE_SECONDS = 300
_cache: dict[str, tuple[float, dict | None]] = {}


def digest(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def clean_name(name) -> str | None:
    if not isinstance(name, str):
        return None
    name = " ".join(name.split())[:NAME_MAX]
    return name or None


def allowed(user) -> bool:
    """Pode usar a Minha IA: apoiador com o apoio ativo."""
    return supporter.is_active(user)


def create(user, name: str) -> tuple[PilotKey, str]:
    """Cria a chave da conta (ou troca a que havia: a antiga para de funcionar na hora)."""
    key = PREFIX + secrets.token_urlsafe(32)
    with transaction.atomic():
        PilotKey.objects.filter(user=user).delete()
        row = PilotKey.objects.create(user=user, name=name, key_hash=digest(key), prefix=key[: len(PREFIX) + 4])
    _cache.clear()
    return row, key


def rename(user, name: str) -> PilotKey | None:
    row = PilotKey.objects.filter(user=user).first()
    if row is not None:
        row.name = name
        row.save(update_fields=["name"])
        _cache.clear()
    return row


def revoke(user) -> None:
    PilotKey.objects.filter(user=user).delete()
    _cache.clear()


def _lookup(key_hash: str) -> dict | None:
    row = PilotKey.objects.select_related("user").filter(key_hash=key_hash).first()
    if row is None or not row.user.is_active:
        return None
    if not allowed(row.user):
        return {"not_supporter": True}
    return {"user_id": row.user_id, "username": row.user.username, "name": row.name}


async def owner_of(key: str) -> dict | None:
    """
    Conta dona da chave: {"user_id", "username", "name"}; None (chave errada ou apagada); ou
    {"not_supporter": True} (chave certa, mas a conta está sem apoio ativo).
    """
    if not isinstance(key, str) or not key.startswith(PREFIX) or len(key) > 100:
        return None
    h = digest(key)
    now = time.monotonic()
    hit = _cache.get(h)
    if hit and hit[0] > now:
        return hit[1]
    found = await database_sync_to_async(_lookup)(h)
    if len(_cache) > 2000:
        _cache.clear()
    _cache[h] = (now + CACHE_SECONDS, found)
    return found


class NotAllowed(Exception):
    """A conta não é apoiadora (ou o apoio venceu)."""


@database_sync_to_async
def _name_of(user_id: int) -> str | None:
    row = PilotKey.objects.select_related("user").filter(user_id=user_id).first()
    if row is not None and not allowed(row.user):
        raise NotAllowed
    return row.name if row else None


async def pilot_name(user_id: int) -> str | None:
    """Nome da IA da conta (None: a conta não criou uma; NotAllowed: não é apoiadora)."""
    return await _name_of(user_id)
