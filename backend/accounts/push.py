"""
Notificações no celular (app Android) pelo serviço de push da Expo (https://docs.expo.dev/push-notifications/sending-notifications/).
O aviso leva só um título curto, o nome de usuário de quem causou o aviso e o caminho da tela do app;
nada de e-mail ou dado do cofre. Vai numa thread, depois do commit, para não segurar a resposta.
Token que a Expo diz que não existe mais (app desinstalado) é apagado.
"""

import json
import logging
import threading
import urllib.error
import urllib.request

from django.conf import settings
from django.db import transaction

log = logging.getLogger(__name__)
API_URL = "https://exp.host/--/api/v2/push/send"
MAX_DEVICES = 5  # celulares por conta
BATCH = 100  # mensagens por pedido (limite da Expo)

# Texto de cada aviso: (título, corpo) em inglês e português; {name}, {group}, {tournament}
MESSAGES = {
    "friend_request": {
        "en": ("New friend request", "{name} wants to be your friend."),
        "pt": ("Novo pedido de amizade", "{name} quer ser seu amigo."),
    },
    "friend_accepted": {
        "en": ("Friend request accepted", "{name} accepted your friend request."),
        "pt": ("Pedido de amizade aceito", "{name} aceitou o seu pedido de amizade."),
    },
    "table_invite": {
        "en": ("Table invite", "{name} invited you to a table. Join in the next few minutes."),
        "pt": ("Convite para mesa", "{name} te convidou para uma mesa. Entre nos próximos minutos."),
    },
    "group_join": {
        "en": ("New member in {group}", "{name} joined the playgroup."),
        "pt": ("Membro novo em {group}", "{name} entrou no grupo."),
    },
    "match_ready": {
        "en": ("Your match is ready", "{tournament}: your table is open. Good game!"),
        "pt": ("Sua partida está pronta", "{tournament}: a sua mesa está aberta. Bom jogo!"),
    },
}


def enabled() -> bool:
    return getattr(settings, "PUSH_ENABLED", True)


def notify(user_ids, kind: str, url: str, **vars) -> None:
    """Avisa as contas (ids) em todos os celulares delas; `url` é a tela do app que o toque abre."""
    from .models import PushDevice

    ids = {u for u in user_ids if u}
    if not ids or kind not in MESSAGES:
        return
    from . import discord_posts

    discord_posts.dm_notify(ids, kind, url, **vars)  # também por mensagem direta no Discord, a quem pediu
    if not enabled():
        return
    devices = list(PushDevice.objects.filter(user_id__in=ids).values_list("token", "lang"))
    if not devices:
        return
    messages = []
    for token, lang in devices:
        title, body = MESSAGES[kind]["pt" if lang.startswith("pt") else "en"]
        messages.append(
            {
                "to": token,
                "title": title.format(**vars)[:120],
                "body": body.format(**vars)[:300],
                "data": {"url": url},
                "sound": "default",
                "channelId": "default",
            }
        )
    transaction.on_commit(lambda: _start(messages))


def _start(messages: list[dict]) -> None:
    if getattr(settings, "PUSH_SYNC", False):
        _send(messages)
    else:
        threading.Thread(target=_send, args=(messages,), daemon=True).start()


def _post(batch: list[dict]) -> list[dict]:
    req = urllib.request.Request(
        API_URL,
        data=json.dumps(batch).encode(),
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as res:
        return json.loads(res.read().decode()).get("data") or []


def _send(messages: list[dict]) -> None:
    from django.db import close_old_connections

    from .models import PushDevice

    gone = []
    try:
        for i in range(0, len(messages), BATCH):
            batch = messages[i : i + BATCH]
            try:
                tickets = _post(batch)
            except (urllib.error.URLError, TimeoutError, ValueError) as exc:
                log.warning("push: falhou (%s)", type(exc).__name__)
                continue
            for msg, ticket in zip(batch, tickets):
                if ticket.get("status") == "error" and (ticket.get("details") or {}).get("error") == "DeviceNotRegistered":
                    gone.append(msg["to"])
        if gone:
            PushDevice.objects.filter(token__in=gone).delete()
    finally:
        if not getattr(settings, "PUSH_SYNC", False):
            close_old_connections()
