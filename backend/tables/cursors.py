"""
Cursor dos jogadores ao vivo, com a carta que estão arrastando. Não faz parte da mesa: não grava, não
conta como alteração e não vai para o rever.

Para custar pouco, os movimentos não são repassados um a um. Cada mesa guarda só a última posição de cada
jogador e, a cada TICK, manda uma mensagem com todos os que se mexeram: 4 jogadores mexendo o mouse dão 4
mensagens por batida em vez de 12. Com muitas mesas a batida fica mais lenta (pace). Ninguém se mexendo, nada roda. O texto é montado uma vez para todos, e
quem está com a conexão lenta pula batidas em vez de acumular fila. Só recebe quem pediu ("cursors").

Usa direto as conexões deste processo, sem o channel layer: as mesas já vivem num processo só.
"""

import asyncio
import json
import logging

from . import livecost

log = logging.getLogger(__name__)

TICK = 0.2
FULL_PACE = 10  # com mais mesas que isso, a batida fica mais lenta: o total por segundo no servidor não cresce
MAX_TICK = 1.0
EDGE = 50  # posições vão em milésimos do campo; um pouco para fora é aceito

ROOMS: dict[str, "Room"] = {}


def pace() -> float:
    """Segundos entre as batidas de uma mesa, agora."""
    return min(MAX_TICK, TICK * max(1.0, len(ROOMS) / FULL_PACE))


class Room:
    def __init__(self, code: str):
        self.code = code
        self.listeners: set = set()  # conexões (TableConsumer) que querem ver
        self.moved: dict[int, list] = {}  # user_id → [user_id, campo, x, y, carta?] ou [user_id] (saiu)
        self.timer: asyncio.TimerHandle | None = None

    def move(self, entry: list) -> None:
        self.moved[entry[0]] = entry
        if self.timer is None:
            self.timer = asyncio.get_running_loop().call_later(pace(), self.tick)

    def tick(self) -> None:
        start = livecost.clock()
        self.timer = None
        moved, self.moved = self.moved, {}
        text = json.dumps({"type": "cur", "p": list(moved.values())}, separators=(",", ":"))
        only = next(iter(moved)) if len(moved) == 1 else None
        for conn in self.listeners:
            if conn.user.id == only or (conn.cursor_task is not None and not conn.cursor_task.done()):
                continue  # só ele se mexeu, ou ainda não recebeu a batida anterior
            conn.cursor_task = asyncio.ensure_future(_deliver(conn, text))
        livecost.totals["cursor_seconds"] += pace()
        livecost.totals["cursor_cpu"] += livecost.clock() - start


async def _deliver(conn, text: str) -> None:
    start = livecost.clock()
    try:
        await conn.send_cursor(text)
    except Exception:  # noqa: BLE001 — a conexão fechou no meio: o disconnect dela cuida do resto
        log.debug("cursor: conexão fechada", exc_info=True)
        return
    livecost.add("cursor", "out", len(text))
    livecost.totals["cursor_cpu"] += livecost.clock() - start


def listen(code: str, conn, on: bool) -> None:
    room = ROOMS.get(code)
    if on:
        if room is None:
            room = ROOMS[code] = Room(code)
        room.listeners.add(conn)
    elif room is not None:
        room.listeners.discard(conn)
        if not room.listeners:
            if room.timer is not None:
                room.timer.cancel()
            del ROOMS[code]


def moved(code: str, table, uid: int, msg: dict) -> None:
    """{"b": campo, "x", "y", "c"?} ou sem "b" (o mouse saiu do campo). Ninguém olhando: nem confere."""
    room = ROOMS.get(code)
    if room is None or table.seat_of(uid) is None:
        return
    board, x, y, card = msg.get("b"), msg.get("x"), msg.get("y"), msg.get("c")
    if board is None:
        room.move([uid])
        return
    if type(board) is not int or type(x) is not int or type(y) is not int or table.seat_of(board) is None:
        return
    entry = [uid, board, max(-EDGE, min(1000 + EDGE, x)), max(-EDGE, min(1000 + EDGE, y))]
    if isinstance(card, str) and 0 < len(card) <= 24:
        entry.append(card)
    room.move(entry)
