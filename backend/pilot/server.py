"""
IA do Upkeeper: o Gemini (a mesma GEMINI_API_KEY do gerador de decks e da curadoria) joga um lugar da
mesa, para apoiadores, sem precisar de IA própria. Usa as mesmas ferramentas e regras da Minha IA
(pilot/tools.py); só quem chama é diferente: em vez de uma IA de fora pelo MCP, uma tarefa assíncrona
no mesmo loop de eventos das mesas.

Ciclo (uma tarefa por conta que chamou a IA, em RUNNERS):
- espera um acontecimento com o mesmo wait_for da Minha IA (sem gastar nada com o Gemini enquanto espera);
- acorda o Gemini com a mesa em texto e os acontecimentos novos; ele joga com as ferramentas e termina
  com uma nota curta (sem ferramenta), que ele relê na próxima vez;
- na vez dela, se ficou parada sem passar o turno, recebe até NUDGES lembretes.

Custo: o servidor paga. Por isso só apoiadores, UPKEEPER_AI_DAILY partidas por dia por conta,
UPKEEPER_AI_RUNNING partidas ao mesmo tempo, UPKEEPER_AI_CALLS pedidos e UPKEEPER_AI_GAME_TOKENS
tokens por partida, e UPKEEPER_AI_DAY_TOKENS tokens por dia no site todo (protege o saldo do Gemini).
O que vai ao Gemini: a mesa como um oponente a vê (nomes dos jogadores, cartas, chat), nada da conta.
"""

import asyncio
import json
import logging
import time

from channels.db import database_sync_to_async
from channels.layers import get_channel_layer
from django.conf import settings
from django.db import IntegrityError
from django.db.models import F
from django.utils import timezone

from accounts import supporter
from social import clients
from tables import state

from . import board, tools
from .models import UpkeeperAIDay

log = logging.getLogger(__name__)

NAME = "Upkeeper AI"
# Custo: cada pedido reenvia a conversa inteira da vez. Por isso poucos passos, só a mesa mais nova
# na conversa (_compact) e tetos de tokens por partida e por dia (o site todo).
STEPS = 10  # pedidos ao Gemini numa mesma vez em que ela acorda
MAX_OUTPUT = 4096  # tokens de saída por pedido (com o "raciocínio")
OLD_BOARD = "(older board: see the newest one below)"
NUDGES = 2  # lembretes por turno dela, quando ela para sem passar o turno
FAILS = 3  # falhas seguidas do Gemini: ela para nesta mesa
NOTES = 6  # notas dela mesma que ela relê
PACE = 0.25  # segundos entre jogadas, para a mesa acompanhar
# Acontecimentos que acordam a IA mas não pedem nada dela fora da vez dela: a mesa mostra no log
QUIET = {"turn", "life", "poison", "cmd_damage"}
# Ferramentas que o Gemini recebe: o resto (wait_for, get_assignment) o servidor faz por ele
SKIP = {"wait_for", "get_assignment"}

RUNNERS: dict[int, asyncio.Task] = {}

SYSTEM = (
    """\
You are the Upkeeper AI, a player at an Upkeeper table (upkeeper.online): a Magic: The Gathering \
Commander game. Your owner is the person who invited you to play. Either it is a practice game against \
your owner alone, or a casual game where you fill a seat next to your owner and other people. Nothing \
is recorded.

Upkeeper is a virtual tabletop with NO rules engine. Every draw, land, spell, attack, life change and \
death is something you do with a tool, and every rule is yours to follow, like a person at a real table.

How this works:
- The server wakes you when something may concern you (your turn, chat, spells, attacks, targets) and \
gives you the new events and the board as text. You never wait yourself.
- The wake message has the current board. Act with the tools: they answer "Done." and you know \
what you changed. Call get_board only when you need to see the result of something (a spell resolved, \
before combat), never after every action.
- When you have nothing more to do for now (after pass_turn, or when nothing concerns you), reply with \
ONE short private note, without calling any tool. That ends this wake; you read your last notes at the \
next one. Nobody at the table sees notes: use chat to talk to the players.
- Be efficient: few tool calls, short chat, no chatter.

"""
    + tools.RULES.replace("- Read get_board before every decision. It shows", "- The board shows")
)
_thinking_ok = True  # o modelo aceitou thinkingConfig (senão, pede sem)


def enabled() -> bool:
    return settings.UPKEEPER_AI_ENABLED and bool(settings.GEMINI_API_KEY)


def model() -> str:
    return settings.GEMINI_PILOT_MODEL or settings.GEMINI_MODEL


def running() -> int:
    return sum(1 for task in RUNNERS.values() if not task.done())


def _type(schema: dict) -> dict:
    """JSON Schema das ferramentas (MCP) → o formato do Gemini (OpenAPI, tipos em maiúsculas)."""
    out = {"type": schema["type"].upper()}
    for key in ("description", "enum", "minimum", "maximum", "maxLength"):
        if key in schema:
            out[key] = schema[key]
    if schema.get("properties"):
        out["properties"] = {k: _type(v) for k, v in schema["properties"].items()}
        if schema.get("required"):
            out["required"] = schema["required"]
    return out


def functions() -> list[dict]:
    out = []
    for name, description, schema in tools.TOOLS:
        if name in SKIP:
            continue
        decl = {"name": name, "description": description}
        if schema.get("properties"):
            decl["parameters"] = _type(schema)
        out.append(decl)
    return out


# --- Limite por dia e uso (painel do admin) ---------------------------------------------------


def _today_row(user_id: int):
    day = timezone.localdate()
    try:
        UpkeeperAIDay.objects.get_or_create(user_id=user_id, day=day)
    except IntegrityError:  # outro pedido criou o dia ao mesmo tempo
        pass
    return UpkeeperAIDay.objects.filter(user_id=user_id, day=day)


def games_today(user_id: int) -> int:
    row = UpkeeperAIDay.objects.filter(user_id=user_id, day=timezone.localdate()).first()
    return row.games if row else 0


@database_sync_to_async
def _take_game(user_id: int) -> bool:
    """Conta uma partida de hoje, se ainda cabe no limite."""
    return bool(_today_row(user_id).filter(games__lt=settings.UPKEEPER_AI_DAILY).update(games=F("games") + 1))


_day = {"date": None, "tokens": 0}  # tokens gastos hoje no site todo (cache do banco; um processo só)


def _day_tokens_db() -> int:
    from django.db.models import Sum

    got = UpkeeperAIDay.objects.filter(day=timezone.localdate()).aggregate(i=Sum("tokens_in"), o=Sum("tokens_out"))
    return (got["i"] or 0) + (got["o"] or 0)


async def day_tokens() -> int:
    today = timezone.localdate()
    if _day["date"] != today:
        _day.update(date=today, tokens=await database_sync_to_async(_day_tokens_db)())
    return _day["tokens"]


async def over_budget() -> bool:
    """O site gastou hoje o teto de tokens da IA do Upkeeper (UPKEEPER_AI_DAY_TOKENS; 0 = sem teto)."""
    cap = settings.UPKEEPER_AI_DAY_TOKENS
    return bool(cap) and await day_tokens() >= cap


async def _record(user_id: int, amounts: dict) -> None:
    if _day["date"] == timezone.localdate():
        _day["tokens"] += amounts.get("tokens_in", 0) + amounts.get("tokens_out", 0)
    await _save(user_id, amounts)


@database_sync_to_async
def _save(user_id: int, amounts: dict) -> None:
    """Soma o gasto de uma vez em que ela acordou. Nunca derruba a partida: é só para o painel."""
    amounts = {k: v for k, v in amounts.items() if v}
    if not amounts:
        return
    try:
        _today_row(user_id).update(**{k: F(k) + v for k, v in amounts.items()})
    except Exception:
        log.exception("IA do Upkeeper: não gravou o uso")


@database_sync_to_async
def _supporter(user) -> bool:
    return supporter.is_active(user)


async def admit(user, t: state.Table) -> bool:
    """
    Quem abriu a mesa pode chamar a IA do Upkeeper? Levanta ActionError com o motivo. Conta a partida
    no limite do dia (uma vez por mesa: tirar e pôr de novo na mesma mesa não gasta outra). True: contou
    agora (refund, se a IA acabar não sentando).
    """
    if not enabled():
        raise state.ActionError("upk_ai_off")
    if not await _supporter(user):
        raise state.ActionError("not_supporter")
    other = tools.find_table(user.id, tools.UPKEEPER)
    if other is not None and other is not t:
        raise state.ActionError("upk_ai_elsewhere")
    if user.id not in RUNNERS and running() >= settings.UPKEEPER_AI_RUNNING:
        raise state.ActionError("upk_ai_busy")
    if await over_budget():
        raise state.ActionError("upk_ai_budget")
    counted = t.data.setdefault("upk_ai_games", [])
    if user.id not in counted:
        if not await _take_game(user.id):
            raise state.ActionError("upk_ai_limit")
        counted.append(user.id)
        return True
    return False


@database_sync_to_async
def _give_back(user_id: int) -> None:
    UpkeeperAIDay.objects.filter(user_id=user_id, day=timezone.localdate(), games__gt=0).update(games=F("games") - 1)


async def refund(user_id: int, t: state.Table) -> None:
    counted = t.data.get("upk_ai_games") or []
    if user_id in counted:
        counted.remove(user_id)
        await _give_back(user_id)


# --- A tarefa de cada mesa --------------------------------------------------------------------


def ensure(t: state.Table) -> None:
    """A mesa tem a IA do Upkeeper e ninguém a está jogando (servidor reiniciou...): começa a jogar."""
    pilot = t.pilot
    if pilot is None or tools.engine_of(pilot) != tools.UPKEEPER or pilot.get("spent") or not enabled():
        return
    owner = pilot["owner"]
    task = RUNNERS.get(owner)
    if task is not None and not task.done():
        return
    RUNNERS[owner] = asyncio.get_running_loop().create_task(_run(owner, t.code))


def stop(owner: int) -> None:
    task = RUNNERS.pop(owner, None)
    if task is not None and not task.done() and task is not asyncio.current_task():
        task.cancel()


def _mine(t: state.Table | None, owner: int) -> bool:
    return (
        t is not None and t.pilot is not None and t.pilot.get("owner") == owner
        and tools.engine_of(t.pilot) == tools.UPKEEPER and not t.pilot.get("spent")
        and not t.data.get("closed") and not t.finishing
    )  # fmt: skip


def _has_deck(t: state.Table) -> bool:
    seat = t.seat_of(t.ai_seat)
    return seat is not None and any(seat["zones"][z] for z in ("library", "hand", "battlefield", "command"))


def _opening(t: state.Table) -> bool:
    """Deck pronto, mão vazia e a partida sem começar: hora de comprar a mão inicial."""
    seat = t.seat_of(t.ai_seat)
    return (
        seat is not None and not t.data["turn"]["number"] and not seat["zones"]["hand"]
        and len(seat["zones"]["library"]) >= 7
    )  # fmt: skip


async def _spend(t: state.Table, why: str) -> None:
    """Ela para nesta mesa (limite da partida ou o Gemini falhando): a mesa mostra o motivo."""
    if t.pilot is not None:
        t.pilot["spent"] = why
        t.mark_changed()
        t.gen += 1
        await get_channel_layer().group_send(f"table-{t.code}", {"type": "table.state"})


async def _run(owner: int, code: str) -> None:
    since, nudged, notes, fails, opened = 0, {}, [], 0, False
    try:
        while True:
            t = state.TABLES.get(code)
            if not _mine(t, owner):
                return
            host = t.seat_of(owner)
            user = {"user_id": owner, "username": host["name"] if host else ""}
            before = since
            wake = await tools._wait(user, since, tools.WAIT_MAX, tools.UPKEEPER)
            t = state.TABLES.get(code)
            if not wake["at_table"] or not _mine(t, owner):
                return
            since = wake["cursor"]
            me = t.seat_of(t.ai_seat)
            kinds = {e["kind"] for e in t.data["log"] if e["id"] > before and e.get("seat") != (me or {}).get("seat")}
            if wake["blocked"] == "finished":
                return
            if wake["blocked"] or not _has_deck(t):
                continue
            reason = None
            if _opening(t) and not opened:
                reason, opened = "Your deck is ready and the game has not started: draw your opening hand.", True
            elif wake["still_waiting"]:
                turn = wake["turn"]
                if not wake["your_turn"] or nudged.get(turn, 0) >= NUDGES:
                    continue
                nudged[turn] = nudged.get(turn, 0) + 1
                reason = "It is still your turn and nothing happened for a while: go on, or pass_turn."
            elif before and not wake["your_turn"] and kinds and kinds <= QUIET:
                continue  # vida, veneno e turno dos outros: nada a responder
            if _game_over_limit(t):
                await _spend(t, "limit")
                return
            if await over_budget():
                await _spend(t, "budget")
                return
            ok = await _episode(user, t, wake, reason, notes)
            fails = 0 if ok else fails + 1
            if fails >= FAILS:
                await _spend(t, "error")
                return
    except asyncio.CancelledError:
        raise
    except Exception:
        log.exception("IA do Upkeeper: parou na mesa %s", code)
    finally:
        if RUNNERS.get(owner) is asyncio.current_task():
            RUNNERS.pop(owner, None)


def _game_over_limit(t: state.Table) -> bool:
    """A partida já gastou o que podia (pedidos ou tokens)."""
    cap = settings.UPKEEPER_AI_GAME_TOKENS
    return t.data.get("upk_ai_calls", 0) >= settings.UPKEEPER_AI_CALLS or (
        bool(cap) and t.data.get("upk_ai_tokens", 0) >= cap
    )


def _compact(contents: list[dict]) -> list[dict]:
    """
    A conversa que vai ao Gemini: só a mesa mais nova inteira. As anteriores (a do começo e as de cada
    get_board) viram um aviso curto; sem isso, cada passo reenviava todas as mesas da vez.
    """
    boards = [
        (i, j) for i, c in enumerate(contents) for j, p in enumerate(c.get("parts") or ())
        if p.get("board") or (p.get("functionResponse") or {}).get("name") == "get_board"
    ]  # fmt: skip
    out = []
    for i, c in enumerate(contents):
        parts = []
        for j, p in enumerate(c.get("parts") or ()):
            stale = (i, j) in boards[:-1]
            if p.get("board"):
                parts.append({"text": OLD_BOARD if stale else p["text"]})
            elif stale:
                fr = p["functionResponse"]
                parts.append({"functionResponse": {**fr, "response": {"result": OLD_BOARD}}})
            else:
                parts.append(p)
        out.append({**c, "parts": parts})
    return out


async def _prompt(user: dict, t: state.Table, wake: dict, reason: str | None, notes: list[str]) -> list[dict]:
    who = tools._assignment(t, user)
    lines = [
        f"Table {who['table']}: {who['game']}.",
        f"You are {who['you']['name']} (deck: {who['you']['deck'] or 'none'}). Owner: {who['owner']['name']}.",
        "Players: " + ", ".join(o["name"] for o in who["opponents"]) + ".",
        f"Turn {wake['turn'] or 0}, phase {wake['phase'] or '-'}: "
        + ("it is YOUR turn." if wake["your_turn"] else "it is not your turn."),
    ]
    if reason:
        lines.append(reason)
    if notes:
        lines += ["", "Your last notes:"] + [f"- {n}" for n in notes]
    if wake["events"]:
        lines += ["", "New events:"] + wake["events"]
    lines += ["", "Board (get_board):"]
    # A mesa vai numa parte separada, marcada, para _compact trocá-la quando chegar uma mais nova
    return [{"text": "\n".join(lines)}, {"text": await board.render(t, t.ai_seat), "board": True}]


async def _episode(user: dict, t: state.Table, wake: dict, reason: str | None, notes: list[str]) -> bool:
    """Uma vez em que ela acorda: o Gemini joga até deixar uma nota. False: o Gemini falhou."""
    owner = user["user_id"]
    contents = [{"role": "user", "parts": await _prompt(user, t, wake, reason, notes)}]
    decls = functions()
    spent = {"calls": 0, "failed": 0, "tokens_in": 0, "tokens_out": 0, "ms": 0}
    ok = True
    try:
        for _ in range(STEPS):
            if not _mine(t, owner) or _game_over_limit(t) or await over_budget():
                break
            t.data["upk_ai_calls"] = t.data.get("upk_ai_calls", 0) + 1
            t.pilot_seen = time.time()
            started = time.monotonic()
            spent["calls"] += 1  # conta o pedido feito, mesmo se a resposta não chegar (falha, IA tirada da mesa)
            try:
                res = await _ask(_compact(contents), decls)
            except clients.ServiceError as exc:
                log.warning("IA do Upkeeper: Gemini falhou na mesa %s (%s)", t.code, exc)
                spent["failed"] += 1
                ok = False
                break
            finally:
                spent["ms"] += round((time.monotonic() - started) * 1000)
            usage = res.get("usageMetadata") or {}
            used_in = int(usage.get("promptTokenCount") or 0)
            used_out = int(usage.get("candidatesTokenCount") or 0) + int(usage.get("thoughtsTokenCount") or 0)
            spent["tokens_in"] += used_in
            spent["tokens_out"] += used_out
            t.data["upk_ai_tokens"] = t.data.get("upk_ai_tokens", 0) + used_in + used_out
            candidate = (res.get("candidates") or [{}])[0]
            content = candidate.get("content") or {}
            parts = content.get("parts") or []
            if not parts:
                break  # resposta vazia (limite de tokens, filtro...): espera o próximo acontecimento
            contents.append({**content, "role": "model"})  # guarda as thoughtSignature junto
            calls = [p["functionCall"] for p in parts if isinstance(p.get("functionCall"), dict)]
            if not calls:
                note = " ".join(p["text"].strip() for p in parts if p.get("text") and not p.get("thought"))
                if note:
                    notes.append(note[:300])
                    del notes[:-NOTES]
                break
            answers, done = [], False
            for call in calls:
                answers.append(await _answer(user, t, call))
                done = done or call.get("name") in ("pass_turn", "concede")
                await asyncio.sleep(PACE)
            contents.append({"role": "user", "parts": answers})
            if done:
                notes.append("Passed the turn." if any(c.get("name") == "pass_turn" for c in calls) else "Conceded.")
                del notes[:-NOTES]
                break
    finally:
        await _record(owner, spent)
    return ok


async def _ask(contents: list[dict], decls: list[dict]) -> dict:
    """Um pedido ao Gemini, com pouco "raciocínio" (GEMINI_PILOT_THINKING) se o modelo aceitar."""
    global _thinking_ok
    level = settings.GEMINI_PILOT_THINKING if _thinking_ok else ""
    try:
        return await asyncio.to_thread(clients.gemini_turn, SYSTEM, contents, decls, model=model(),
                                       thinking=level, max_output=MAX_OUTPUT)  # fmt: skip
    except clients.ServiceError as exc:
        if not level or exc.status != 400 or "think" not in str(exc).lower():
            raise
        log.warning("IA do Upkeeper: o modelo %s não aceita thinkingLevel; seguindo sem", model())
        _thinking_ok = False
        return await asyncio.to_thread(clients.gemini_turn, SYSTEM, contents, decls, model=model(),
                                       max_output=MAX_OUTPUT)  # fmt: skip


async def _answer(user: dict, t: state.Table, call: dict) -> dict:
    name, args = call.get("name"), call.get("args") or {}
    if name in SKIP or name not in {n for n, _, _ in tools.TOOLS}:
        response = {"error": f"Unknown tool {name}."}
    else:
        try:
            out = await tools.call(user, name, args, tools.UPKEEPER)
            response = {"result": out if isinstance(out, (dict, list, str)) else json.dumps(out, default=str)}
        except tools.Refused as err:
            response = {"error": str(err)}
        except Exception:
            log.exception("IA do Upkeeper: erro na ferramenta %s", name)
            response = {"error": "Server error. Try something else."}
    answer = {"name": name, "response": response}
    if call.get("id"):
        answer["id"] = call["id"]
    return {"functionResponse": answer}
