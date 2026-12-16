"""
WebSocket do draft (/ws/drafts/<código>/): como a mesa, o estado fica na memória
(cubes.draft.DRAFTS) e cada conexão recebe a própria visão (o seu pacote e as suas escolhas) a cada
mudança. Grava no banco logo depois de cada ação (juntando ações seguidas).

Mensagens do cliente: {"type": "auth", "token"} primeiro; depois "join", "leave", "kick" {"user"},
"start", "pick" {"card": índice}, "auto_pick" {"user"}, "deck" {"deck": {...}}.
"""

import asyncio
import logging

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer

from tables.consumers import user_for_token

from . import draft as engine
from .models import CODE_LENGTH, Draft, DraftSeat

log = logging.getLogger(__name__)
SAVE_DELAY = 1.5
AUTH_TIMEOUT = 15
# Contra abuso, como na mesa (tables/consumers.py): ritmo de mensagens (RATE por segundo, acumulando
# até BURST), quantas recusadas seguidas desconectam e o tamanho máximo de uma
RATE, BURST, KICK_AFTER = 10.0, 30.0, 200
MAX_MESSAGE = 64 * 1024
_saving: dict[str, asyncio.Task] = {}
_loading: dict[str, asyncio.Lock] = {}


@database_sync_to_async
def _load(code: str) -> dict | None:
    row = Draft.objects.filter(code=code).first()
    return row.data if row else None


@database_sync_to_async
def _store(code: str, data: dict, seated: list[int]) -> None:
    if not Draft.objects.filter(code=code).update(data=data):
        return  # apagado por quem criou
    have = set(DraftSeat.objects.filter(draft_id=code).values_list("user_id", flat=True))
    DraftSeat.objects.bulk_create([DraftSeat(draft_id=code, user_id=u) for u in seated if u not in have], ignore_conflicts=True)
    gone = have - set(seated)
    if gone:
        DraftSeat.objects.filter(draft_id=code, user_id__in=gone).delete()


def schedule_save(code: str, state: engine.DraftState) -> None:
    if code in _saving and not _saving[code].done():
        return

    async def run():
        await asyncio.sleep(SAVE_DELAY)
        try:
            await _store(code, state.data, [p["uid"] for p in state.data["players"]])
        except Exception:  # noqa: BLE001 — a próxima ação tenta de novo
            log.exception("draft %s: falhou ao gravar", code)

    _saving[code] = asyncio.ensure_future(run())


async def get_draft(code: str) -> engine.DraftState | None:
    if code in engine.DRAFTS:
        return engine.DRAFTS[code]
    lock = _loading.setdefault(code, asyncio.Lock())
    async with lock:
        if code not in engine.DRAFTS:
            data = await _load(code)
            if data is None:
                return None
            engine.DRAFTS[code] = engine.DraftState(data)
    return engine.DRAFTS[code]


class DraftConsumer(AsyncJsonWebsocketConsumer):
    user = None
    state: engine.DraftState | None = None
    tokens, refilled, refused = BURST, 0.0, 0

    async def connect(self):
        self.code = self.scope["url_route"]["kwargs"]["code"].upper()
        self.group = f"draft-{self.code}"
        await self.accept()
        if len(self.code) != CODE_LENGTH:
            await self.bye(4404)
            return
        self.auth_timer = asyncio.get_running_loop().call_later(AUTH_TIMEOUT, lambda: self.user is None and asyncio.ensure_future(self.bye(4401)))

    async def disconnect(self, code):
        if timer := getattr(self, "auth_timer", None):
            timer.cancel()
        if self.state and self.user:
            uid = self.user.id
            self.state.online[uid] = max(0, self.state.online.get(uid, 0) - 1)
            await self.channel_layer.group_discard(self.group, self.channel_name)
            if not any(self.state.online.values()):
                # Ninguém mais conectado: grava e solta da memória (volta do banco na próxima vez)
                task = _saving.get(self.code)
                if task and not task.done():
                    await task
                await _store(self.code, self.state.data, [p["uid"] for p in self.state.data["players"]])
                engine.DRAFTS.pop(self.code, None)
            else:
                await self.broadcast()

    async def receive(self, text_data=None, bytes_data=None, **kwargs):
        if bytes_data is not None or text_data is None or len(text_data) > MAX_MESSAGE:
            await self.bye(4413)
            return
        await super().receive(text_data=text_data, **kwargs)

    async def _allow(self) -> bool:
        """Balde de fichas: True se a mensagem cabe no ritmo. Avisa uma vez por sequência recusada."""
        now = asyncio.get_running_loop().time()
        self.tokens = min(BURST, self.tokens + (now - self.refilled) * RATE)
        self.refilled = now
        if self.tokens >= 1:
            self.tokens -= 1
            if self.tokens >= BURST / 2:
                self.refused = 0
            return True
        self.refused += 1
        if self.refused == 1:
            await self.send_json({"type": "error", "code": "too_fast"})
        elif self.refused >= KICK_AFTER:
            log.warning("draft %s: %s desconectado (mensagens demais)", self.code, self.user.username)
            await self.bye(4429)
        return False

    async def receive_json(self, content, **kwargs):
        kind = content.get("type") if isinstance(content, dict) else None
        if self.user is None:
            if kind == "auth" and isinstance(content.get("token"), str):
                await self.authenticate(content["token"])
            else:
                await self.bye(4401)
            return
        if not await self._allow():
            return
        s, uid = self.state, self.user.id
        try:
            if kind == "join":
                if not s.join(uid, self.user.username):
                    raise engine.DraftError("draft_closed")
            elif kind == "leave":
                s.leave(uid)
            elif kind == "kick":
                s.kick(uid, content.get("user"))
            elif kind == "start":
                s.start(uid)
            elif kind == "pick":
                s.pick(uid, content.get("card"))
            elif kind == "auto_pick":
                s.auto_pick(uid, content.get("user"))
            elif kind == "deck":
                s.save_deck(uid, content.get("deck"))
            else:
                return
        except engine.DraftError as err:
            await self.send_json({"type": "error", "code": err.code})
            return
        schedule_save(self.code, s)
        await self.broadcast()

    async def authenticate(self, token: str):
        user = await user_for_token(token)
        if user is None:
            await self.bye(4401)
            return
        state = await get_draft(self.code)
        if state is None:
            await self.bye(4404)
            return
        self.user, self.state = user, state
        self.auth_timer.cancel()
        state.online[user.id] = state.online.get(user.id, 0) + 1
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.broadcast()

    async def broadcast(self):
        await self.channel_layer.group_send(self.group, {"type": "draft.state"})

    async def draft_state(self, event):
        if self.state and self.user:
            await self.send_json({"type": "state", **self.state.view(self.user.id)})

    async def bye(self, code: int) -> None:
        try:
            await self.send_json({"type": "bye", "code": code})
        finally:
            await self.close(code=code)
