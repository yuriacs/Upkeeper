"""Leitura e gravação das mesas no banco, e as listas de cartas dos decks."""

import asyncio
import json
import time
from datetime import timedelta

from asgiref.sync import sync_to_async
from channels.db import database_sync_to_async
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import Exists, OuterRef
from django.utils import timezone

from decks.models import Card, Deck, Draw
from pools.models import UserDeck

from .models import TableGame, TableReplayTurn, TableSeat
from .state import IDLE_CLOSE, ActionError, _mana_of, replay_moment


def _alive(row: TableGame) -> dict | None:
    """Dados da mesa salva, ou None se ela foi fechada ou ficou 10 minutos sem alteração."""
    data = row.data
    if data.get("closed"):
        return None
    # Mesas salvas antes de existir "changed_at": vale a hora da última gravação
    data.setdefault("changed_at", row.updated_at.timestamp())
    return data if time.time() - data["changed_at"] < IDLE_CLOSE else None


def load_table_sync(code: str) -> dict | None:
    row = TableGame.objects.filter(code=code).first()
    if row is None:
        return None
    data = _alive(row)
    if data is None:
        row.delete()  # expirou enquanto o servidor estava parado: o código vira uma mesa nova
        return None
    _fill_mana(data)
    turns = list(row.turns.order_by("index").values_list("data", flat=True))
    if turns:  # turnos já gravados à parte (state.Table não grava de novo)
        data["replay"], data["replay_stored"] = turns, True
    return data


load_table = database_sync_to_async(load_table_sync)


def _fill_mana(data: dict) -> None:
    """
    Mesa com deck carregado antes do contador de mana (ou da mana por cor): completa a mana de
    cada carta pelo texto dela no banco. Sem isso, só os terrenos gerariam mana.
    """
    missing = [
        c for seat in data.get("seats", {}).values() for c in seat.get("cards", {}).values()
        if not c.get("token") and not isinstance(c.get("mana"), str)
    ]  # fmt: skip
    if not missing:
        return
    rows = {}
    for name, type_line, text in Card.objects.filter(name__in={c["name"] for c in missing}).values_list(
        "name", "type_line", "oracle_text"
    ):
        rows.setdefault(name, (type_line, text))
    for card in missing:
        if card["name"] in rows:
            card.pop("mana_back", None)
            card.update(_mana_of(*rows[card["name"]], card["name"]))


def delete_expired() -> None:
    """Apaga do banco as mesas paradas (a gravação é sempre depois da última alteração)."""
    TableGame.objects.filter(updated_at__lt=timezone.now() - timedelta(seconds=IDLE_CLOSE)).delete()


def _open_rows(skip):
    # As mesas que estão na memória (skip) ficam de fora já na consulta: o estado delas é o mais
    # novo e baixá-lo do banco a cada atualização do lobby era a maior parte do tráfego com o Neon
    rows = TableGame.objects.filter(updated_at__gte=timezone.now() - timedelta(seconds=IDLE_CLOSE))
    return rows.exclude(code__in=skip) if skip else rows


def active_rows_for(user_id: int, skip=()) -> list[dict]:
    """Mesas salvas (ainda abertas) em que a conta tem lugar, sem as de `skip` (códigos)."""
    delete_expired()
    # Quem está sentado vem de TableSeat: só o estado das mesas da conta sai do banco
    rows = _open_rows(skip).filter(seated__user_id=user_id)
    found = []
    for row in rows.only("code", "data", "updated_at"):
        if (data := _alive(row)) is not None:
            found.append(data)
    return found


def recent_rows(limit: int = 30, skip=()) -> list[dict]:
    """Mesas salvas ainda abertas (as alteradas mais recentemente primeiro), para a lista pública."""
    delete_expired()
    rows = _open_rows(skip).filter(Exists(TableSeat.objects.filter(table=OuterRef("pk"))))  # sem ninguém: não aparece
    found = []
    for row in rows.order_by("-updated_at").only("code", "data", "updated_at")[:limit]:
        if (data := _alive(row)) is not None:
            found.append(data)
    return found


@database_sync_to_async
def delete_table(code: str) -> None:
    TableGame.objects.filter(code=code).delete()


def cancel_save(code: str) -> None:
    task = _pending.pop(code, None)
    if task:
        task.cancel()
    _seated.pop(code, None)


@database_sync_to_async
def save_table(code: str, data: dict, turns_from: int | None = None, turns=(), seated=None) -> None:
    """
    Grava o estado da mesa. `turns_from`: os turnos fechados a partir dessa posição mudaram (os
    de lá em diante são trocados por `turns`). `seated`: quem está sentado mudou (ids das contas).
    """
    if turns_from is None and seated is None:
        _save_state(code, data)
        return
    with transaction.atomic():
        _save_state(code, data)
        if turns_from is not None:
            TableReplayTurn.objects.filter(table_id=code, index__gte=turns_from).delete()
            TableReplayTurn.objects.bulk_create(
                TableReplayTurn(table_id=code, index=turns_from + i, data=turn) for i, turn in enumerate(turns)
            )
        if seated is not None:
            TableSeat.objects.filter(table_id=code).exclude(user_id__in=seated).delete()
            have = set(TableSeat.objects.filter(table_id=code).values_list("user_id", flat=True))
            TableSeat.objects.bulk_create(TableSeat(table_id=code, user_id=uid) for uid in set(seated) - have)


def _save_state(code: str, data: dict) -> None:
    # Um UPDATE só (1 ida ao banco); o update_or_create fazia BEGIN, SELECT ... FOR UPDATE, UPDATE e
    # COMMIT, e a thread do banco (uma só para tudo) ficava presa 4x mais tempo em cada gravação
    if TableGame.objects.filter(code=code).update(data=data, updated_at=timezone.now()):
        return
    try:
        with transaction.atomic():
            TableGame.objects.create(code=code, data=data)
    except IntegrityError:  # outra gravação criou a mesa no meio do caminho
        TableGame.objects.filter(code=code).update(data=data, updated_at=timezone.now())


# Gravação em segundo plano: a ação vai para todos na hora e o banco é atualizado logo depois,
# juntando várias ações seguidas numa gravação só (o Neon leva dezenas de ms por consulta).
# 3 s: no teste de carga (backend/stress) gravar a cada 0,8 s gastava ~30% da CPU do plano grátis;
# se o servidor cair, perde-se no máximo isso das últimas ações.
SAVE_DELAY = 3.0
_pending: dict[str, asyncio.Task] = {}
# Quem estava sentado na última gravação de cada mesa: TableSeat só é regravado quando muda
_seated: dict[str, frozenset[int]] = {}


def schedule_save(code: str, table) -> None:
    if code in _pending:
        return  # a gravação já agendada vai pegar o estado mais novo

    async def run():
        await asyncio.sleep(SAVE_DELAY)
        _pending.pop(code, None)
        await _save(code, table)

    _pending[code] = asyncio.ensure_future(run())


async def flush(code: str, table) -> None:
    """Grava já (ex.: último jogador saiu da mesa)."""
    task = _pending.pop(code, None)
    if task:
        task.cancel()
    await _save(code, table)


async def _save(code: str, table) -> None:
    # Tudo lido aqui, no loop de eventos: a gravação roda em outra thread e a mesa pode mudar enquanto isso
    start, table.turns_dirty = table.turns_dirty, None
    seated = frozenset(s["user_id"] for s in table.data["seats"].values() if s["user_id"] > 0)  # treino: sem o outro lado
    changed = seated if _seated.get(code) != seated else None
    _seated[code] = seated
    try:
        # Turnos fechados não mudam mais: vão sem cópia
        turns = table.turns[start:] if start is not None else []
        await save_table(code, _snapshot(table.data), start, turns, changed)
    except BaseException:
        # Não gravou: a próxima gravação manda de novo os turnos e os lugares
        if start is not None:
            table.turns_dirty = start if table.turns_dirty is None else min(start, table.turns_dirty)
        _seated.pop(code, None)
        raise


def _snapshot(data: dict) -> dict:
    # Cópia feita no loop de eventos: a gravação roda em outra thread e a mesa pode mudar enquanto isso
    return json.loads(json.dumps(data))


@database_sync_to_async
def save_draw_result(code: str, position: int | None) -> None:
    """Vencedor da mesa vai para o sorteio de origem (ranking e histórico)."""
    from django.utils import timezone as tz

    from decks.services import stats

    draw = Draw.objects.filter(code__iexact=code).first()
    if draw is None or (position is not None and not draw.entries.filter(position=position).exists()):
        return
    draw.winner_position = position
    draw.result_at = tz.now() if position is not None else None
    draw.save(update_fields=["winner_position", "result_at"])
    stats.touch("draws", stats.refs_of("draws", [draw.pk]))


@database_sync_to_async
def save_table_result(data: dict, previous: int | None) -> int | None:
    """
    Resultado de uma mesa sem sorteio para o ranking das mesas. `previous`: o resultado já gravado
    desta partida (alguém remarcou o vencedor): é trocado, não duplicado. Sem vencedor, ou com
    menos de 2 jogadores com deck, não conta (e apaga o anterior). Devolve o id gravado ou None.
    """
    from django.db import transaction

    from decks.services import stats

    from .models import TableResult, TableResultEntry

    result = data.get("result") or {}
    winner = result.get("winner")
    seats = [s for s in data["seats"].values() if s.get("deck")]
    before = stats.refs_of("tables", [previous])
    with transaction.atomic():
        if previous:
            TableResult.objects.filter(pk=previous).delete()
        if winner is None or len(seats) < 2 or not any(s["user_id"] == winner for s in seats):
            stats.touch("tables", before)
            return None
        precons = Deck.objects.in_bulk([s["deck"]["ref"] for s in seats if s["deck"]["kind"] == "precon"], field_name="slug")
        own = UserDeck.objects.in_bulk(
            [int(s["deck"]["ref"]) for s in seats if s["deck"]["kind"] == "user" and str(s["deck"]["ref"]).isdigit()]
        )
        winners = set(result.get("winners") or [winner])
        places = result.get("places") or {}
        game = TableResult.objects.create(
            turns=result.get("turn") or 0, rated=data.get("rated", True) is not False, teams=bool(data.get("teams"))
        )
        User = get_user_model()
        users = User.objects.in_bulk([s["user_id"] for s in seats])
        TableResultEntry.objects.bulk_create(
            TableResultEntry(
                result=game,
                player=users.get(s["user_id"]),
                deck=precons.get(s["deck"]["ref"]) if s["deck"]["kind"] == "precon" else None,
                user_deck=own.get(int(s["deck"]["ref"])) if s["deck"]["kind"] == "user" and str(s["deck"]["ref"]).isdigit() else None,
                won=s["user_id"] in winners,
                place=places.get(str(s["user_id"])),
            )
            for s in seats
        )
    stats.touch("tables", before, stats.refs_of("tables", [game.id]))
    return game.id


@database_sync_to_async
def tournament_setup(code: str) -> dict | None:
    """
    Opções da mesa de uma partida de torneio (tournaments/models.py, Match.code), ou None se o
    código não é de torneio. Só senta quem está na partida; no 2x2, as duplas ("teams").
    """
    from tournaments.models import Match, Tournament

    from .state import table_setup

    match = Match.objects.select_related("tournament").filter(code=code).first()
    if match is None:
        return None
    t = match.tournament
    entries = [s.entry for s in match.seats.select_related("entry")]
    one_v_one = t.kind == Tournament.BRACKET and t.team_size == 1
    setup = table_setup({"title": t.name, "players": 2 if one_v_one else 4}, None)
    setup["rules"] = {"bracket": None, "tutors": None, "price": None, **(t.rules or {})}
    if t.kind == Tournament.LEAGUE:
        setup["max_seats"] = max(2, len(entries))
    setup["tournament"] = {
        "id": t.pk,
        "match": match.pk,
        "kind": t.kind,
        "round": match.round,
        "rounds": t.rounds,
        "players": [uid for e in entries for uid in e.user_ids()],
        "teams": [e.user_ids() for e in entries] if t.team_size == 2 else None,
        # Pré-release: cada um joga com o deck do próprio kit (tournaments/sealed.py)
        "sealed": t.format == Tournament.PRERELEASE,
        # Torneio "só amigos": a mesa também só aparece para amigos (Table.access)
        "friends_only": t.friends_only,
        "organizer": t.organizer_id,
    }
    return setup


@database_sync_to_async
def save_tournament_result(match_id: int, winner: int | None, placings: list[int] | None) -> bool:
    from tournaments.services import report_from_table

    return report_from_table(match_id, winner, placings)


def _deck(kind: str, ref: str):
    if kind == "precon":
        return Deck.objects.filter(slug=ref).first()
    if kind == "user" and str(ref).isdigit():
        return UserDeck.objects.filter(pk=int(ref)).first()
    return None


def _fill_bracket(kind: str, ref: str) -> None:
    from django.db import connection

    from decks.services.brackets import ensure_bracket

    try:
        deck = _deck(kind, ref)
        if deck is not None:
            ensure_bracket(deck)
    finally:
        connection.close()  # a conexão é desta thread, que não é a do banco das mesas


# Calcula o bracket que falta (Spellbook) numa thread à parte: na do banco, que é uma só para todas
# as mesas, a espera pela resposta parava o site inteiro
fill_bracket = sync_to_async(_fill_bracket, thread_sensitive=False)


@database_sync_to_async
def deck_profile(kind: str, ref: str) -> dict | None:
    """
    Bracket (None: ainda não calculado, ver fill_bracket), tutores e valor (US$) do deck, para conferir
    as regras da mesa. Valor que falta sai dos preços das cartas que já estão no banco.
    """
    from decks.services.analysis import deck_tutors
    from decks.services.prices import update_deck_price

    deck = _deck(kind, ref)
    if deck is None:
        return None
    if deck.price_usd is None:
        update_deck_price(deck, refresh=False)
    return {"bracket": deck.bracket, "tutors": deck_tutors(deck), "price": float(deck.price_usd) if deck.price_usd is not None else None}


def _scryfall_image(name: str) -> str:
    from urllib.parse import quote

    return f"https://api.scryfall.com/cards/named?format=image&version=normal&exact={quote(name)}"


@database_sync_to_async
def deck_cards(kind: str, ref: str) -> tuple[dict, list[dict]] | None:
    """Deck (nome e referência) e as cartas, de um precon (slug) ou deck da pool (id). None se não existir."""
    return deck_cards_sync(kind, ref)


def _card_row(card, image: str | None = None, quantity: int = 1, is_commander: bool = False,
              back: str | None = None) -> dict:
    return {
        "name": card.name,
        "image": image or card.image_normal or _scryfall_image(card.name),
        "back": (back if card.image_back else None) or card.image_back,
        "quantity": quantity,
        "is_commander": is_commander,
        "power": card.power,
        "toughness": card.toughness,
        "loyalty": card.loyalty,
        "type_line": card.type_line,
        "oracle_text": card.oracle_text,
        "mana_cost": card.mana_cost,
    }


def card_rows(names) -> dict[str, dict]:
    """Linha de carta (como as de deck_cards) de cada nome, para cartas que não estão mais no deck."""
    found = {}
    for card in Card.objects.filter(name__in=set(names)):
        found.setdefault(card.name, _card_row(card))
    return found


def deck_cards_sync(kind: str, ref: str) -> tuple[dict, list[dict]] | None:
    if kind == "sealed":
        # Deck de pré-release: ref "id do torneio:id do jogador"
        from tournaments.services import sealed_deck

        tid, _, uid = str(ref).partition(":")
        return sealed_deck(int(tid), int(uid)) if tid.isdigit() and uid.isdigit() else None
    if kind == "draft":
        # Deck montado num draft de cubo: ref "CÓDIGO:id do jogador"
        from cubes.services import draft_deck

        code, _, uid = str(ref).partition(":")
        return draft_deck(code, int(uid)) if uid.isdigit() else None
    if kind == "precon":
        deck = Deck.objects.filter(slug=ref).first()
    elif kind == "user" and str(ref).isdigit():
        deck = UserDeck.objects.filter(pk=int(ref)).first()
    else:
        deck = None
    if deck is None:
        return None
    # Deck montado: cartas com arte personalizada (enviada pelo dono) aparecem com ela na mesa. Com
    # uma arte por cópia, a carta vira uma linha por arte, cada uma com as cópias dela
    from pools.services.card_art import deck_art_sets, deck_back_arts, split_copies

    sets = deck_art_sets(deck) if kind == "user" else {}
    backs = deck_back_arts(deck) if kind == "user" else {}
    rows = []
    for dc in deck.deck_cards.select_related("card"):
        oracle = str(dc.card.oracle_id)
        variants = [(a["url"], a["copies"]) for a in sets.get(oracle, [])]
        groups = split_copies(variants, dc.quantity) or [(None, dc.quantity)]
        rows.extend(_card_row(dc.card, image, n, dc.is_commander, backs.get(oracle)) for image, n in groups)
    meta = {"kind": kind, "ref": str(ref), "name": deck.name}
    return meta, rows


@database_sync_to_async
def dealt_for_code(code: str) -> list[dict]:
    """
    Decks de um sorteio cujo código é o da mesa ("Jogar agora" leva para /table/<código do sorteio>).
    Cada item: posição, nome do jogador, conta (salas online) e o deck.
    """
    draw = Draw.objects.filter(code__iexact=code).first()
    if draw is None:
        return []
    dealt = []
    for e in draw.entries.select_related("deck", "user_deck").order_by("position"):
        if e.deck_id:
            deck = {"kind": "precon", "ref": e.deck.slug, "name": e.deck.name}
        elif e.user_deck_id:
            deck = {"kind": "user", "ref": str(e.user_deck_id), "name": e.user_deck.name}
        else:
            continue
        dealt.append({"position": e.position, "player": e.player_name, "user_id": e.player_id, "deck": deck})
    return dealt


@database_sync_to_async
def save_play_time(times: dict[int, int]) -> None:
    """
    Soma o tempo da partida nas horas jogadas de cada jogador ({user_id: segundos}): no total (perfil)
    e no ano (retrospectiva).
    """
    from django.core.cache import cache
    from django.db.models import F

    from .models import PlayTime, PlayYear

    User = get_user_model()
    year = timezone.localdate().year
    for uid in User.objects.filter(pk__in=list(times)).values_list("pk", flat=True):
        PlayTime.objects.get_or_create(user_id=uid)
        PlayTime.objects.filter(user_id=uid).update(seconds=F("seconds") + times[uid], games=F("games") + 1)
        PlayYear.objects.get_or_create(user_id=uid, year=year)
        PlayYear.objects.filter(user_id=uid, year=year).update(seconds=F("seconds") + times[uid], games=F("games") + 1)
        cache.delete(f"profile:{uid}")


REPLAY_DAYS = 180  # partidas para rever ficam guardadas esse tempo


@database_sync_to_async
def save_replay(replay: dict | None, resume: dict | None = None) -> int | None:
    """
    Guarda a partida para rever (compactada), ligada a quem jogou. Devolve o id ou None. `resume`:
    a mesa inteira (Table.resume_data), para restaurar a partida depois. Partida de uma mesa
    restaurada substitui a de onde ela veio ("replaces"): os turnos de lá vêm na frente (sem o
    último, "replaces_cut", quando o turno em andamento continuou na mesa restaurada).
    """
    import zlib

    from .models import GameReplay, GameReplayPlayer, replay_summary

    if not replay:
        return None
    replaces, cut = replay.pop("replaces", None), replay.pop("replaces_cut", False)
    keep = replay.pop("replaces_keep", None)
    old = GameReplay.objects.filter(pk=replaces).first() if replaces else None
    if old is not None:
        before = json.loads(zlib.decompress(bytes(old.data)))
        turns = before.get("turns") or []
        if keep:  # restaurada de um momento do meio: só até ele
            try:
                turns = replay_moment(before, keep[0], keep[1])[1]
            except ActionError:
                pass
        replay["turns"] = (turns[:-1] if cut and turns else turns) + replay["turns"]
        replay["cards"] = {**(before.get("cards") or {}), **replay["cards"]}
        replay["cut"] = bool(replay.get("cut") or before.get("cut"))
    User = get_user_model()
    users = set(User.objects.filter(pk__in=[p["user"] for p in replay["players"]]).values_list("pk", flat=True))
    if len(users) < 2:
        return None
    blob = zlib.compress(json.dumps(replay, separators=(",", ":")).encode(), 6)
    packed = zlib.compress(json.dumps(resume, separators=(",", ":")).encode(), 6) if resume else None
    row = GameReplay.objects.create(turns=len(replay["turns"]), data=blob, resume=packed,
                                    summary=replay_summary(replay))
    # Números de cada jogador para a retrospectiva do ano (ficam depois que a partida some)
    from .recap_stats import record_safely

    record_safely(row.pk, replay, row.finished_at, replaces=old.pk if old is not None else None)
    if old is not None:
        old.delete()
    GameReplayPlayer.objects.bulk_create(GameReplayPlayer(replay=row, user_id=uid) for uid in users)
    GameReplay.objects.filter(finished_at__lt=timezone.now() - timedelta(days=REPLAY_DAYS)).delete()
    return row.pk
