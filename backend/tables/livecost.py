"""
Quanto o cursor ao vivo da mesa (tables/cursors.py) custa para o servidor, medido enquanto ele roda:
mensagens e bytes que entram e saem, CPU gasta neles e por quanto tempo houve cursor se mexendo. Ao lado,
o resto da mesa (ações e atualizações) e a CPU do processo inteiro, para comparar.

Tudo é somado na memória e vai para o banco (LiveCostDay, um total por dia UTC, sem contas nem mesas) a
cada FLUSH_EVERY segundos, só se o banco já estiver acordado: medir não gasta compute do Neon. Um
reinício sem aviso perde no máximo esses minutos. O painel do admin lê em /api/admin/live-cost/.

A CPU é a do Python ao ler, juntar e mandar os cursores. Fica de fora o que o uvicorn gasta ao receber
cada quadro do WebSocket; para o total de verdade, ver stress/loadtest.py com --cursors.
"""

import atexit
import logging
import sys
import threading
import time
from datetime import UTC, datetime, timedelta

from django.conf import settings

log = logging.getLogger(__name__)

FLUSH_EVERY = 600
KEEP_DAYS = 90
FIELDS = (
    "cursor_in", "cursor_in_bytes", "cursor_out", "cursor_out_bytes", "cursor_cpu", "cursor_seconds",
    "game_in", "game_in_bytes", "game_out", "game_out_bytes", "process_cpu", "process_seconds",
)  # fmt: skip

# CPU desta thread (no Windows ela só anda de 15 em 15 ms: lá vale o relógio, que é próximo)
clock = time.perf_counter if sys.platform == "win32" else time.thread_time

_lock = threading.Lock()
_started = False
_cpu_mark = time.process_time()
_time_mark = time.monotonic()


def _zero() -> dict:
    return dict.fromkeys(FIELDS, 0)


totals = _zero()  # ainda não gravado


def add(kind: str, way: str, size: int) -> None:
    """Uma mensagem: kind "cursor" ou "game", way "in" (do jogador) ou "out" (para ele)."""
    name = f"{kind}_{way}"
    totals[name] += 1
    totals[f"{name}_bytes"] += size


def _mark_process() -> None:
    """CPU e tempo do processo desde a última vez."""
    global _cpu_mark, _time_mark
    cpu, now = time.process_time(), time.monotonic()
    totals["process_cpu"] += cpu - _cpu_mark
    totals["process_seconds"] += now - _time_mark
    _cpu_mark, _time_mark = cpu, now


def flush() -> None:
    """Soma o que está na memória ao dia de hoje (UTC)."""
    global totals
    from django.db.models import F

    from .models import LiveCostDay

    with _lock:
        _mark_process()
        todo, totals = totals, _zero()
        if not (todo["game_in"] or todo["cursor_in"]):  # ninguém jogou: só o tempo do processo
            for k, v in todo.items():
                totals[k] += v
            return
        day = datetime.now(UTC).date()
        try:
            LiveCostDay.objects.get_or_create(day=day)
            LiveCostDay.objects.filter(day=day).update(**{k: F(k) + v for k, v in todo.items()})
            LiveCostDay.objects.filter(day__lt=day - timedelta(days=KEEP_DAYS)).delete()
        except Exception:  # noqa: BLE001 — banco fora do ar: fica para a próxima vez
            log.warning("custo ao vivo: não gravou", exc_info=True)
            for k, v in todo.items():
                totals[k] += v


def _loop() -> None:
    from django.db import connection

    from config import dbawake

    while True:
        time.sleep(FLUSH_EVERY)
        if dbawake._last is not None and time.time() - dbawake._last < 60:
            flush()
            connection.close()  # esta thread dorme: não segura conexão com o banco


def ensure() -> None:
    """Liga a gravação (a primeira conexão numa mesa); nos testes, não."""
    global _started
    if _started or settings.TESTING:
        return
    _started = True
    threading.Thread(target=_loop, name="live-cost", daemon=True).start()
    atexit.register(flush)


def report(days: int = 30) -> dict:
    """Para o painel do admin: cada dia e o total, já com o que ainda não foi gravado."""
    from .models import LiveCostDay

    today = datetime.now(UTC).date()
    first = today - timedelta(days=days - 1)
    rows = {r.day: {k: getattr(r, k) for k in FIELDS} for r in LiveCostDay.objects.filter(day__gte=first)}
    with _lock:
        _mark_process()
        now = rows.setdefault(today, _zero())
        for k in FIELDS:
            now[k] += totals[k]
    total = {k: sum(r[k] for r in rows.values()) for k in FIELDS}
    all_bytes = sum(v for k, v in total.items() if k.endswith("_bytes"))
    cursor_bytes = total["cursor_in_bytes"] + total["cursor_out_bytes"]
    hours = total["cursor_seconds"] / 3600

    def ratio(a, b):
        return a / b if b else None

    return {
        "enabled": settings.LIVE_CURSORS,
        "days": days,
        "total": total,
        "share_cpu": ratio(total["cursor_cpu"], total["process_cpu"]),
        "share_bytes": ratio(cursor_bytes, all_bytes),
        # Por hora de mesa com cursor se mexendo
        "hour_cpu": ratio(total["cursor_cpu"], hours),
        "hour_bytes": ratio(cursor_bytes, hours),
        "by_day": [
            {"date": (first + timedelta(days=i)).isoformat(), **(rows.get(first + timedelta(days=i)) or _zero())}
            for i in range(days)
        ],
    }
