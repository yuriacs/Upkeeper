"""
Os números de cada jogador numa partida, tirados da partida para rever (Table.take_replay) quando
ela é salva: cartas jogadas, vezes que o comandante entrou em jogo, fichas, dados e moedas, a menor
vida e se ganhou. Ficam em PlayerGameStats para a retrospectiva do ano (accounts/recap.py): duram
mais que a partida para rever (que some depois de REPLAY_DAYS) e a retrospectiva não precisa abrir
cada partida de novo.

player_stats e drop_lands são puras (só o dicionário da partida): servem ao salvar
(store.save_replay) e à migração que preencheu as partidas que já existiam.
"""

import logging
from collections import Counter

logger = logging.getLogger(__name__)

MAX_SECONDS = 12 * 3600  # duração acima disso é relógio errado (mesa esquecida aberta), não partida


def is_land(type_line: str) -> bool:
    """Terreno pela face da frente ("Creature // Land" é criatura: conta como carta jogada)."""
    return "Land" in (type_line or "").split("//")[0]


def _names_in(text: str, known: set[str]) -> list[str]:
    """
    Nomes de uma lista "A, B, C" do registro (draw_to). Um nome pode ter vírgula ("Atraxa,
    Praetors' Voice"): os pedaços vão se juntando até formar um nome conhecido da partida.
    """
    names, current = [], ""
    for piece in text.split(", "):
        current = f"{current}, {piece}" if current else piece
        if current in known:
            names.append(current)
            current = ""
    return names


def _snapshots(replay: dict):
    """Cada foto do campo, na ordem: as de depois de cada ação ("b" dos eventos) e a do fim do turno."""
    for turn in replay.get("turns") or []:
        for event in turn.get("events") or []:
            yield from event.get("b") or []
        yield from turn.get("boards") or []


def player_stats(replay: dict) -> dict[int, dict]:
    """
    {conta: números} de cada jogador da partida. As cartas ainda vêm com os terrenos: quem chama
    tira com drop_lands (precisa do catálogo para saber o tipo).
    """
    players = replay.get("players") or []
    by_seat = {p["seat"]: p["user"] for p in players if p.get("user")}
    by_name = {p["name"]: p["user"] for p in players if p.get("user")}
    known = {c.get("name") for c in (replay.get("cards") or {}).values() if c.get("name")}
    started, ended = replay.get("started"), replay.get("ended")
    seconds = round(ended - started) if isinstance(started, (int, float)) and isinstance(ended, (int, float)) else None
    if seconds is not None and not 0 <= seconds <= MAX_SECONDS:
        seconds = None
    stats: dict[int, dict] = {}
    for p in players:
        if not p.get("user"):
            continue
        stats[p["user"]] = {
            "won": bool(replay.get("winner")) and replay.get("winner") == p.get("name"),
            "turns": len(replay.get("turns") or []),
            "seconds": seconds,
            "deck": {k: (p.get("deck") or {}).get(k) for k in ("kind", "ref", "name")},
            "low": None,
            "cards": Counter(),
            "commander": 0,
            "tokens": 0,
            "rolls": 0,
            "d20": 0,
            "nat20": 0,
            "nat1": 0,
            "coins": 0,
            "heads": 0,
        }

    # Vida e comandante: pelas fotos do campo. O comandante "entra em jogo" quando aparece no campo
    # fora da vaga da zona do comandante (arrastar para o campo não vai para o registro, a foto pega)
    commanders: dict[int, set[str]] = {}
    out: dict[int, set[str]] = {}
    names = replay.get("cards") or {}
    for board in _snapshots(replay):
        uid = by_seat.get(board.get("seat"))
        if uid not in stats:
            continue
        s = stats[uid]
        life = board.get("life")
        if isinstance(life, int) and (s["low"] is None or life < s["low"]):
            s["low"] = life
        now = set()
        for card in board.get("field") or []:
            if not isinstance(card, dict) or not card.get("commander"):
                continue
            name = (names.get(card.get("id")) or {}).get("name")
            if name:
                commanders.setdefault(uid, set()).add(name)
            if card.get("slot") is None:
                now.add(card.get("id"))
        s["commander"] += len(now - out.get(uid, set()))
        out[uid] = now

    # Cartas, fichas e dados: pelos eventos de cada turno
    for turn in replay.get("turns") or []:
        for e in turn.get("events") or []:
            uid = by_seat.get(e.get("seat")) if "seat" in e else by_name.get(e.get("who"))
            if uid not in stats:
                continue
            s, kind = stats[uid], e.get("kind")
            if kind == "cast" and e.get("card") and e.get("frm") != "command":
                s["cards"][e["card"]] += 1
            elif (
                kind == "move" and e.get("to") == "battlefield" and e.get("card")
                and e.get("frm") not in ("battlefield", "command") and not e.get("owner")
            ):
                s["cards"][e["card"]] += 1
            elif kind == "draw_to" and e.get("to") == "battlefield" and e.get("text"):
                for name in _names_in(e["text"], known):
                    s["cards"][name] += 1
            elif kind == "token":
                s["tokens"] += 1
            elif kind == "roll" and isinstance(e.get("sides"), int) and isinstance(e.get("n"), int):
                if e["sides"] == 2:
                    s["coins"] += 1
                    s["heads"] += e["n"] == 1
                else:
                    s["rolls"] += 1
                    if e["sides"] == 20:
                        s["d20"] += 1
                        s["nat20"] += e["n"] == 20
                        s["nat1"] += e["n"] == 1

    for uid, s in stats.items():
        for name in commanders.get(uid, ()):  # o comandante conta à parte (s["commander"])
            s["cards"].pop(name, None)
        s["cards"] = dict(s["cards"])
    return stats


def drop_lands(stats: dict[int, dict], lands: set[str]) -> None:
    for s in stats.values():
        s["cards"] = {name: n for name, n in s["cards"].items() if name not in lands}


def land_names(names: set[str]) -> set[str]:
    """Quais destes nomes são terrenos, pelo catálogo (carta que não está no catálogo conta como jogada)."""
    from decks.models import Card

    if not names:
        return set()
    rows = Card.objects.filter(name__in=names).values_list("name", "type_line").distinct()
    return {name for name, type_line in rows if is_land(type_line)}


def record(replay_id: int, replay: dict, finished_at, replaces: int | None = None) -> None:
    """
    Grava os números da partida de cada jogador com conta. Partida de mesa restaurada (`replaces`):
    os números da partida de onde ela veio saem, porque a nova já traz os turnos de lá.
    """
    from django.contrib.auth import get_user_model

    from .models import PlayerGameStats

    stats = player_stats(replay)
    drop_lands(stats, land_names({name for s in stats.values() for name in s["cards"]}))
    users = set(get_user_model().objects.filter(pk__in=list(stats)).values_list("pk", flat=True))
    if replaces:
        PlayerGameStats.objects.filter(replay_id=replaces).delete()
    PlayerGameStats.objects.bulk_create(
        [PlayerGameStats(user_id=uid, replay_id=replay_id, finished_at=finished_at, data=s) for uid, s in stats.items() if uid in users],
        ignore_conflicts=True,
    )


def record_safely(replay_id: int, replay: dict, finished_at, replaces: int | None = None) -> None:
    """record sem nunca atrapalhar o salvar da partida: erro aqui só vai para o log."""
    try:
        record(replay_id, replay, finished_at, replaces)
    except Exception:  # noqa: BLE001 — a partida já foi salva; os números são extra
        logger.exception("números da partida %s para a retrospectiva", replay_id)
