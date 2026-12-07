"""
O draft em si, na memória (como a mesa em tables/state.py): sala de espera, pacotes girando e a
montagem do deck. Sem banco aqui: o consumer grava `data` (cubes.models.Draft) depois de cada ação.

Estado (`data`):
- status: "lobby" (esperando), "drafting" (escolhendo cartas) ou "building" (montando o deck)
- cube: {"id", "name", "kind"}; options: {"packs", "size", "commanders"}
- cards: as cartas do cubo (cubes.services.snapshot); tudo o mais aponta para elas pelo índice
- players: [{"uid", "name"}] na ordem da roda
- packs: os pacotes de cada rodada, já sorteados ao começar ([rodada][jogador] = [índices])
- queues: {uid: [pacote, ...]}: os pacotes esperando o jogador escolher (o primeiro é o da vez)
- picks: {uid: [índices]}; round, picked (escolhas feitas na rodada)
- decks: {uid: {"name", "main", "commanders", "basics"}}
Pacotes giram para a esquerda na 1ª e 3ª rodadas e para a direita na 2ª, como no draft de verdade.
Cada um escolhe no seu ritmo: o pacote vai para a fila do vizinho na hora.
"""

import random as _random
import time

from .services import BASICS

MAX_PLAYERS = 8
PACKS = (1, 5)  # rodadas (pacotes por jogador): mínimo e máximo
SIZE = (5, 20)  # cartas por pacote
COMMANDERS = (0, 5)  # comandantes por pacote (cubo de Commander)
MAX_BASICS = 40
DRAFTS: dict[str, "DraftState"] = {}


class DraftError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def new_draft(code: str, host: int, host_name: str, cube: dict, cards: list[dict], options) -> dict:
    """Draft novo, na sala de espera, com quem criou sentado. `options` vem do pedido (conferido aqui)."""
    commander = cube.get("kind") == "commander"
    options = options if isinstance(options, dict) else {}

    def num(key, bounds, default):
        v = options.get(key)
        return v if isinstance(v, int) and not isinstance(v, bool) and bounds[0] <= v <= bounds[1] else default

    return {
        "code": code,
        "host": host,
        "status": "lobby",
        "cube": cube,
        "options": {
            "packs": num("packs", PACKS, 3),
            "size": num("size", SIZE, 15),
            "commanders": num("commanders", COMMANDERS, 2) if commander else 0,
        },
        "cards": cards,
        "players": [{"uid": host, "name": host_name}],
        "packs": [],
        "queues": {},
        "picks": {},
        "round": 0,
        "picked": 0,
        "decks": {},
        "created_at": time.time(),
    }


class DraftState:
    def __init__(self, data: dict):
        self.data = data
        self.online: dict[int, int] = {}
        self.dirty = False

    # ---- quem está ----------------------------------------------------------------------------

    def seat(self, uid: int) -> int | None:
        return next((i for i, p in enumerate(self.data["players"]) if p["uid"] == uid), None)

    def join(self, uid: int, name: str) -> bool:
        """Entra na sala de espera. False: só pode olhar (draft começado ou sala cheia)."""
        if self.seat(uid) is not None:
            return True
        if self.data["status"] != "lobby" or len(self.data["players"]) >= MAX_PLAYERS:
            return False
        self.data["players"].append({"uid": uid, "name": name})
        return True

    def leave(self, uid: int) -> None:
        """Sai da sala de espera (depois de começar, ninguém sai: o pacote dele travaria a roda)."""
        if self.data["status"] != "lobby" or uid == self.data["host"]:
            raise DraftError("cannot_leave")
        self.data["players"] = [p for p in self.data["players"] if p["uid"] != uid]

    def kick(self, uid: int, target) -> None:
        self._host(uid)
        if self.data["status"] != "lobby" or target == uid:
            raise DraftError("cannot_leave")
        self.data["players"] = [p for p in self.data["players"] if p["uid"] != target]

    def _host(self, uid: int) -> None:
        if uid != self.data["host"]:
            raise DraftError("not_host")

    # ---- começar: sortear os pacotes ----------------------------------------------------------

    def start(self, uid: int) -> None:
        self._host(uid)
        if self.data["status"] != "lobby":
            raise DraftError("already_started")
        o, cards = self.data["options"], self.data["cards"]
        n = len(self.data["players"])
        total = n * o["packs"]  # pacotes
        cmd_idx = [i for i, c in enumerate(cards) if c.get("cmd")] if o["commanders"] else []
        _random.shuffle(cmd_idx)
        want_cmd = min(o["commanders"], o["size"])
        if len(cmd_idx) < total * want_cmd:
            raise DraftError("not_enough_commanders")
        used = set(cmd_idx[: total * want_cmd])
        rest = [i for i in range(len(cards)) if i not in used]
        _random.shuffle(rest)
        need = total * (o["size"] - want_cmd)
        if len(rest) < need:
            raise DraftError("cube_too_small")
        packs = []
        for p in range(total):
            pack = cmd_idx[p * want_cmd : (p + 1) * want_cmd] + rest[p * (o["size"] - want_cmd) : (p + 1) * (o["size"] - want_cmd)]
            _random.shuffle(pack)
            packs.append(pack)
        self.data["packs"] = [packs[r * n : (r + 1) * n] for r in range(o["packs"])]
        self.data["picks"] = {str(p["uid"]): [] for p in self.data["players"]}
        self.data["status"], self.data["round"], self.data["picked"] = "drafting", 0, 0
        self._open_round()

    def _open_round(self) -> None:
        r = self.data["round"]
        self.data["queues"] = {str(p["uid"]): [list(self.data["packs"][r][i])] for i, p in enumerate(self.data["players"])}
        self.data["picked"] = 0

    # ---- escolher -----------------------------------------------------------------------------

    def direction(self) -> int:
        return -1 if self.data["round"] % 2 else 1

    def pick(self, uid: int, card) -> None:
        if self.data["status"] != "drafting":
            raise DraftError("not_drafting")
        i = self.seat(uid)
        queue = self.data["queues"].get(str(uid)) if i is not None else None
        if not queue:
            raise DraftError("no_pack")
        pack = queue[0]
        if not isinstance(card, int) or isinstance(card, bool) or card not in pack:
            raise DraftError("not_in_pack")
        pack.remove(card)
        queue.pop(0)
        self.data["picks"][str(uid)].append(card)
        players = self.data["players"]
        if pack:
            nxt = players[(i + self.direction()) % len(players)]["uid"]
            self.data["queues"][str(nxt)].append(pack)
        self.data["picked"] += 1
        if self.data["picked"] >= len(players) * self.data["options"]["size"]:
            self.data["round"] += 1
            if self.data["round"] >= self.data["options"]["packs"]:
                self.data["status"], self.data["queues"] = "building", {}
            else:
                self._open_round()

    def auto_pick(self, uid: int, target) -> None:
        """Quem criou escolhe por quem sumiu (para a roda não parar): a carta do pacote da vez dele."""
        self._host(uid)
        queue = self.data["queues"].get(str(target)) if isinstance(target, int) else None
        if not queue:
            raise DraftError("no_pack")
        self.pick(target, self._best(target, queue[0]))

    def _best(self, uid: int, pack: list[int]) -> int:
        """Escolha automática: a carta das cores que o jogador mais pegou (empate: a primeira)."""
        cards = self.data["cards"]
        mine: dict[str, int] = {}
        for i in self.data["picks"].get(str(uid), []):
            for c in cards[i].get("colors") or "":
                mine[c] = mine.get(c, 0) + 1
        return max(pack, key=lambda i: sum(mine.get(c, 0) for c in cards[i].get("colors") or ""))

    # ---- montar o deck ------------------------------------------------------------------------

    def save_deck(self, uid: int, deck) -> None:
        if self.data["status"] != "building":
            raise DraftError("not_building")
        picks = self.data["picks"].get(str(uid))
        if picks is None or not isinstance(deck, dict):
            raise DraftError("bad_deck")
        main, cmds, basics = deck.get("main"), deck.get("commanders") or [], deck.get("basics") or {}
        ok_list = lambda v: isinstance(v, list) and all(isinstance(x, int) and not isinstance(x, bool) for x in v)  # noqa: E731
        if not ok_list(main) or not ok_list(cmds) or not isinstance(basics, dict):
            raise DraftError("bad_deck")
        if len(set(main)) != len(main) or not set(main) <= set(picks) or not set(cmds) <= set(main):
            raise DraftError("bad_deck")
        if self.data["cube"].get("kind") == "commander" and not 1 <= len(cmds) <= 2:
            raise DraftError("need_commander")
        clean = {}
        for color, n in basics.items():
            if color not in BASICS or not isinstance(n, int) or isinstance(n, bool) or not 0 <= n <= MAX_BASICS:
                raise DraftError("bad_deck")
            if n:
                clean[color] = n
        name = deck.get("name")
        name = " ".join(name.split())[:60] if isinstance(name, str) and name.strip() else self.data["cube"]["name"]
        if not main and not clean:
            raise DraftError("bad_deck")
        self.data["decks"][str(uid)] = {"name": name, "main": main, "commanders": cmds, "basics": clean}

    # ---- o que cada um vê ---------------------------------------------------------------------

    def view(self, uid: int) -> dict:
        d, cards = self.data, self.data["cards"]
        me = str(uid)
        queue = d["queues"].get(me) or []
        seated = self.seat(uid) is not None
        return {
            "code": d["code"],
            "status": d["status"],
            "host": d["host"],
            "you": uid,
            "seated": seated,
            "cube": d["cube"],
            "options": d["options"],
            "cube_size": len(cards),
            "round": d["round"],
            "direction": self.direction(),
            "players": [
                {
                    "uid": p["uid"],
                    "name": p["name"],
                    "online": self.online.get(p["uid"], 0) > 0,
                    "picks": len(d["picks"].get(str(p["uid"]), [])),
                    "waiting": len(d["queues"].get(str(p["uid"])) or []),
                    "deck": str(p["uid"]) in d["decks"],
                }
                for p in d["players"]
            ],
            # O pacote da vez (com o índice de cada carta, que é o que se manda ao escolher)
            "pack": [{**cards[i], "idx": i} for i in queue[0]] if queue else None,
            "queue": len(queue),
            "picks": [{**cards[i], "idx": i} for i in d["picks"].get(me, [])] if seated else [],
            "deck": d["decks"].get(me),
        }
