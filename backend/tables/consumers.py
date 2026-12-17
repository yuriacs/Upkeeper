"""
WebSocket da mesa virtual. Protocolo (JSON):

cliente → servidor
  {"type": "auth", "token": "<token da conta>", "delta": true}   primeira mensagem, obrigatória
      (com "delta", depois da primeira mesa inteira chegam só as mudanças: tables/delta.py)
      "setup": {"title", "style", "players": 2|4|5, "friends_only", "allow_watch", "hide_decks", "rated", "max_bracket": 2|3|4,
      "max_tutors": 0|1|3, "max_price": 150|300} (sem a chave = livre) só vale para quem
      abre a mesa (ela ainda não existe); depois as opções não mudam
  {"type": "resync"}   pede a mesa inteira de novo
  {"type": "load_deck", "kind": "precon"|"user", "ref": "<slug ou id>"}
  {"type": "draw", "n": 1}
  {"type": "move", "card": "c12", "to": "battlefield", "x": 0.4, "y": 0.6, "position": "top"|"bottom"}
      ("down": true: entra no campo já virada para baixo)
  {"type": "tap", "card": "c12"}       {"type": "untap_all"}     {"type": "shuffle"}
  {"type": "arrange", "grid"?: {"size", "cols", "rows", "left", "top"}}  (organiza o seu campo em fileiras)
  {"type": "mulligan"}                  {"type": "restart"}       {"type": "life", "delta": -1}
  {"type": "stat", "card", "which": "p"|"t", "delta": 1}   {"type": "toggle_stats", "card"}
  {"type": "counter", "card", "kind": "+1/+1", "delta": 1}   {"type": "tax", "card", "delta": 1}
  {"type": "cmd_damage", "from": <user_id>, "delta": 1}      {"type": "poison", "delta": 1}
  {"type": "mana", "color": "W"|"U"|"B"|"R"|"G"|"C"|"A", "delta": -1}   {"type": "mana", "clear": true}
      mana em aberto, por cor (sobe e desce sozinha ao virar/desvirar fontes de mana; "A" = qualquer cor)
  {"type": "peek", "n": 3 | null}  (null = buscar no grimório; resposta só para quem pediu)
  {"type": "reveal", "card"}   {"type": "token", "name", "image", "x", "y"}   {"type": "clone", "card"}
  {"type": "roll", "sides": 2|4|6|8|10|12|20}   {"type": "chat", "text"}   {"type": "pass_turn"}
  {"type": "signal", "what": "alert"|"ok"}
  {"type": "roll_start", "seats": false}  (antes do 1º turno: d20 para cada um; quem tirar mais começa;
      "seats": true também sorteia os lugares)   {"type": "phase", "phase": "upkeep"|"draw"|"main1"|"combat"|"main2"|"end"}
  {"type": "sound", "sound": "<id>"}  (soundboard: toca para todos; os sons vêm de /api/sounds/)
  {"type": "land", "played": true|false}  (marca à mão o terreno do turno; terreno da mão para o campo já conta sozinho)
  Quem está assistindo só manda {"type": "chat", "text"} (vai para o log como "spectator_chat")  (aviso rápido: "tenho uma resposta" ou "sem resposta")
  {"type": "end_game", "winner": <user_id> | null}  (pede o fim; outro jogador confirma)
      mesa de torneio: vencedor obrigatório; na liga, "placings": [<user_id>, ...] (ordem de chegada)
  {"type": "end_vote", "approve": true|false}  (confirmar/recusar; quem pediu, com false, desiste)
  {"type": "new_game"}
  {"type": "shake", "card"}  (qualquer carta do campo, sua ou de outro jogador: treme para todos)
  Várias cartas: {"type": "tap_many", "cards": [...], "tapped": true}   {"type": "move_many", "cards", "to", "position"}
  ("random": true: no grimório, em ordem aleatória)
  {"type": "place_many", "places": [{"card", "x", "y"}, ...]}
  Grimório: {"type": "draw_to", "n", "to": "graveyard"|"exile"|"facedown"|"hand"|"battlefield"|"battlefield_down",
  "from": "top"|"bottom"}   {"type": "reveal_top", "n"}   {"type": "top_revealed"}   {"type": "reveal_last_draw"}
  {"type": "scoop"}   {"type": "reorder_top", "order": ["<carta>", ...]}  (nova ordem do topo, vidência)
  Cartas do campo (de qualquer jogador): {"type": "invert"|"highlight"|"lock"|"face_down"|"flip", "card"}
  {"type": "note", "card", "text"}   {"type": "symbol", "card", "symbol": "attack"|...|null}
  {"type": "control", "card", "to": <user_id>}   {"type": "attach", "card", "to": "<carta>"|null}
  {"type": "target", "card", "to_card": "<carta>"} ou {"type": "target", "card", "to_player": <user_id>}
      ("cards": [...] no lugar de "card": várias cartas no mesmo alvo)
  Cemitério e exílio (só o dono): {"type": "zone_counter", "card", "kind": "Time", "delta": 1}
  {"type": "zone_note", "card", "text"}  (somem quando a carta sai da pilha)
  {"type": "random_hand", "to": "reveal"|"graveyard"|"exile"}  (o servidor sorteia uma carta da sua mão)
  Atrações: {"type": "attractions", "cards": [{"name", "image", "lights": [2, 6]}, ...]}  (lista vazia tira)
  {"type": "open_attraction"}   {"type": "visit"}  (d6: visita as Atrações com aquele número aceso)
  Planechase: {"type": "planes", "cards": [{"name", "image", "phenomenon"}]}  (deck da mesa; vazia tira)
  {"type": "planeswalk"}   {"type": "planar_roll"}  (dado planar; cada rolagem a mais no turno custa 1)
  Archenemy: {"type": "schemes", "cards": [{"name", "image", "ongoing"}]}   {"type": "scheme"}
  {"type": "abandon_scheme", "index": n}  (contínuo em andamento volta ao fundo do deck)
  Pilha: {"type": "cast", "card": id}  {"type": "ability", "card": id | null, "text": "..."}
  {"type": "resolve", "sid": id | null}  (null: o topo)   {"type": "unstack", "sid": id, "to": "graveyard"|"hand"|"exile"|"library"}
  {"type": "undo"}  (desfaz a sua última ação; com outros conectados, abre um pedido que todos aprovam)
  {"type": "rewind", "to": <id do registro no log>}  (volta a mesa para aquele momento; todos aprovam)
  {"type": "undo_vote", "approve": true|false}  (quem pediu, com false, cancela o pedido)
  {"type": "keep_alive"}  (conta como alteração: adia o fechamento por inatividade)
  {"type": "request_control", "card"}   {"type": "answer_control", "card", "accept": true}
  {"type": "show_hand", "to": 7 | null | "spectators", "show": true}
      (mostra a mão a um jogador, a todos os jogadores ou a quem está assistindo)
  {"type": "set_afk", "player": 7, "afk": true}  (ausente: o turno pula; volta ao fazer qualquer coisa)
  {"type": "close_table"} (pede para fechar a mesa: outro jogador confirma; sozinho, fecha na hora)
  {"type": "close_vote", "approve": true|false}  (quem pediu, com false, desiste)
  {"type": "card_action", "card", "index": 0, "pick": [...], "n": 3, "image": "<url>", "back": "<url>", "target": "<carta>", "player": 2}
      (atalho da carta, tables/card_actions.py; busca e cemitério sem "pick" respondem {"type": "action_pick", ...};
      "target": a carta do campo escolhida como alvo; "player": o jogador que leva o dano; "back": verso
      da carta de ajuda, no monarca e na iniciativa)
  {"type": "pilot", "on": true|false}  (treino: o outro lugar passa a ser jogado pela sua IA, ver pilot/, ou volta;
  mesa casual: quem abriu põe a IA num lugar vazio, ou tira. O deck dela: load_deck com "for_ai": true)
  {"type": "practice_switch"}  (mesa de treino: passa a jogar com o outro lugar; a visão desta conexão
      vira a dele, com o campo dele embaixo. Passar o turno já troca para quem joga em seguida)
  {"type": "concede"}  (desistir / fui eliminado: o seu lado sai da partida com a colocação; sobrou um
      lado só, a partida acaba com ele vencendo, sem pedir confirmação)
  {"type": "team", "team": 1|2}  (Two-Headed Giant, antes do 1º turno: trocar de dupla)
  {"type": "ink", "board": <user_id do campo>, "id": "<traço>", "pts": [[x, y], ...], "done": false}
      (caneta: pedaços do traço enquanto ele é desenhado, em coordenadas do campo de 0 a 1; não fica
      na mesa, só vai para quem está conectado, como {"type": "ink", "by": <user_id>, "seat": n, ...})
  {"type": "react", "sticker": "<nome>" | "emoji": "<emoji>", "card": "<carta>" | null}
      (reação: sticker do Upkeeper ou emoji para a mesa toda, ou em cima de uma carta do campo; não fica
      na mesa, vai para quem está conectado como {"type": "react", "by", "seat", "sticker"|"emoji", "card"})
  {"type": "whisper", "to": <user_id>, "text"}  (cochicho: só quem mandou e quem recebeu veem; fica só na
      memória, em "whispers" da visão de cada um)
  {"type": "typing", "to": <user_id> | null}  (está digitando no chat, ou cochichando com alguém: vai para
      quem está conectado como {"type": "typing", "by", "seat", "to"}, e o cochicho só para os dois)
  {"type": "cursors", "on": true|false}  (quer receber o cursor dos outros; desligado no servidor, a
      resposta é {"type": "cursors", "on": false})
  {"type": "cur", "b": <user_id do campo>, "x": 0..1000, "y": 0..1000, "c": "<carta arrastada>"|"?"}
      (o mouse está neste ponto do campo; sem "b", saiu do campo; "?": carta que os outros não podem ver.
      Os outros recebem {"type": "cur", "p": [[user_id, campo, x, y, carta?], [user_id], ...]}: tables/cursors.py)
  {"type": "clone", "card", "n": 1..10}  (várias cópias de uma vez)
  {"type": "sort_hand", "by": "type"|"color"|"cost"}   {"type": "pay", "card"}  (paga o custo: mana em
      aberto e vira as fontes certas)
  {"type": "reveal_next"}  (vira a carta do topo para as reveladas, uma a uma: cascata, descobrir)
  {"type": "reveal_bottom"}  (as reveladas que sobraram vão para o fundo em ordem aleatória)
  {"type": "reveal_back"}  (para de revelar: as que sobraram voltam ao topo, na mesma ordem)
  {"type": "request_library", "player": <id>, "to": "up"|"down"|"battlefield", "n": 4 | null}
      "to": "play_up"|"play_down"|"play_mine": jogar o topo (no campo do dono, para cima ou para baixo, ou
      virada para baixo no campo de quem pediu); com o "sim" do dono, acontece na hora
  {"type": "answer_library", "from": <id de quem pediu>, "accept": true}  (quem pediu, com o próprio id, desiste)
  {"type": "library_cards"}  (depois do "sim": as cartas que dá para escolher, só para quem pediu,
      como {"type": "library_cards", "owner", "cards"})   {"type": "take_library", "card"}
  {"type": "box_add", "x", "y", "w", "h", "label"}   {"type": "box_set", "box", "x"?, "y"?, "w"?, "h"?, "label"?, "n"?}
  {"type": "box_remove", "box"}  (caixas no seu campo, em frações do campo, com nome e marcador)
  Montes no campo: {"type": "pile_new", "label", "open": false, "shared": false, "top": 0, "cards"?: [...], "x"?, "y"?}
      ("top": quantas do topo do seu grimório já entram; "open": todos veem as cartas; "shared": todos compram)
  {"type": "pile_set", "pile", "x"?, "y"?, "label"?, "open"?, "shared"?}
  {"type": "pile_put", "owner": <id do dono> | null, "pile", "cards": [...], "position": "top"|"bottom"}
  {"type": "pile_draw", "owner", "pile", "n": 1}  (para a sua mão; "card": uma escolhida, de um monte aberto)
  {"type": "pile_shuffle", "owner", "pile"}   {"type": "pile_remove", "pile", "to": "library"|"hand"|"graveyard"|"exile"}
  {"type": "pile_look", "pile"}  (o dono olha o próprio monte fechado: {"type": "pile_cards", "pile", "cards"} só para ele)
  {"type": "abandon"} (sai de vez: o lugar fica livre; a resposta é {"type": "abandoned"} e a conexão fecha)
  Qualquer ação pode levar "cid" (número crescente do cliente); o estado volta com "ack".
servidor → cliente
  {"type": "state", "code", "max_seats", "players": [...], "log": [...], "you": <id>}
  {"type": "peek", "mode": "top"|"search", "cards": [...]}
  {"type": "action_pick", "card", "index", "cards": [...]}  (cartas do grimório, ou do cemitério, que servem)
  {"type": "error", "code": "..."}
  {"type": "closed", "reason": "idle"|"closed"|"finished", "by": "<nome>"|null}   e em seguida fecha com 4410
      ("finished": partida confirmada; "by" = vencedor, null sem vencedor)
  {"type": "abandoned"}   você saiu da mesa de vez; em seguida fecha com 4000

Cada jogador recebe a própria visão: a mão, o grimório e a pilha virada dos outros chegam só
como quantidade. O token vai numa mensagem, e não na URL, para não aparecer nos logs de acesso.
Códigos de fechamento: 4401 sem login válido, 4403 mesa cheia, 4404 código inválido,
4407 a mesa não aceita espectadores, 4408 mesa só para amigos de quem abriu, 4409 a partida já
começou (passou o primeiro turno: só dá para assistir),
4410 mesa encerrada (10 minutos sem alteração ou fechada por um jogador; ver tables/closer.py),
4413 mensagem grande demais, 4429 ações demais / abas demais na mesma mesa / espectadores demais,
4430 a conta já tem o máximo de mesas abertas, 4503 servidor cheio (mesas demais abertas).
"""

import asyncio
import json
import logging

from channels.consumer import get_handler_name
from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.conf import settings
from rest_framework.authtoken.models import Token

from accounts.friends import friend_ids
from achievements import services as achievements

from accounts import discord_tables

from . import closer, cursors, delta, livecost, sounds, state, store, watchdog

log = logging.getLogger(__name__)

AUTH_TIMEOUT = 10  # segundos para mandar o token depois de conectar
# Contra abuso: tamanho máximo de uma mensagem e ritmo de ações por conexão (balde de fichas:
# RATE por segundo, acumulando até BURST). Gente jogando faz poucas por segundo; arrastar um grupo
# de cartas manda uma só (place_many). Quem passa muito do limite é desconectado.
MAX_MESSAGE = 64 * 1024
RATE, BURST = 15.0, 45.0
INK_RATE, INK_BURST = 25.0, 50.0
CURSOR_RATE, CURSOR_BURST = 8.0, 15.0  # o cliente manda no máximo 5 por segundo
REACT_RATE, REACT_BURST = 0.6, 4.0  # reações: umas poucas seguidas, depois uma a cada ~2 s
# Reações: os stickers do Upkeeper (frontend/public/img/stickers) e os emojis da lista
STICKERS = {
    "happy", "celebrate", "trophy", "smug", "thinking", "wait", "surprised", "oops", "you", "sad", "angry", "sleepy",
    "laughing", "love", "nervous", "panicked", "deadpan", "suspicious", "scheming", "shy",
}  # fmt: skip
REACT_EMOJI = {"👍", "👏", "😂", "😮", "😱", "😭", "😡", "🤔", "🔥", "💀", "❤️", "🎉", "👀", "🙏", "🤝", "⚔️"}
# Ação em várias cartas de uma vez ("each"): as que valem para cada carta e o máximo de cartas
EACH_KINDS = {
    "counter", "stat", "toggle_stats", "clone", "shake", "invert", "highlight", "lock", "face_down", "flip", "note", "symbol",
    "control",
}  # fmt: skip
EACH_MAX = 60
KICK_AFTER = 150  # ações recusadas por excesso em 10 s numa conexão: desconecta
MAX_DELTA = 100
DRAFT_CODE = 7  # tamanho do código do draft de cubo (cubes.models.CODE_LENGTH); a mesa dele tem +1 dígito
_loading: dict[str, asyncio.Lock] = {}


@database_sync_to_async
def user_for_token(key: str):
    try:
        token = Token.objects.select_related("user").get(key=key)
    except Token.DoesNotExist:
        return None
    return token.user if token.user.is_active else None


async def get_table(code: str, user_id: int | None = None, setup=None) -> state.Table:
    """
    Mesa da memória; se não estiver (servidor reiniciou), recupera do banco ou cria. Mesa nova
    respeita os limites (state.check_new_table): levanta ServerFull / TooManyTables.
    """
    if code in state.TABLES:
        if not state.TABLES[code].expired():
            return state.TABLES[code]
        await closer.close_table(code, "idle")  # expirou e a varredura ainda não passou
    lock = _loading.setdefault(code, asyncio.Lock())
    try:
        async with lock:
            if code not in state.TABLES:
                data = await store.load_table(code)
                if data is None:
                    # Código de uma partida de torneio: a mesa abre com as opções e os jogadores dela
                    tour = await store.tournament_setup(code)
                    if user_id is not None:
                        state.check_new_table(user_id, own=tour is None)
                    if tour:
                        data = state.new_table(code, [], tour)
                    else:
                        # Mesa nova com o código de um sorteio: os decks sorteados ficam à espera dos jogadores
                        data = state.new_table(code, await store.dealt_for_code(code), state.table_setup(setup, user_id))
                    data["created_by"] = user_id
                state.TABLES[code] = state.Table(data)
    finally:
        if not lock.locked():
            _loading.pop(code, None)
    return state.TABLES[code]


def _int(value, default=None):
    return value if isinstance(value, int) and not isinstance(value, bool) else default


class TableConsumer(AsyncJsonWebsocketConsumer):
    user = None
    joined = False
    # Assistindo (mesa cheia): vê a mesa, sem mãos, e não manda ações
    spectator = False
    # Última ação do cliente já aplicada ("cid"): o cliente desfaz a previsão local das que voltarem
    last_cid = 0
    # Fim de partida confirmado nesta ação: nome do vencedor ("" sem vencedor); a mesa fecha depois de avisar
    finished: str | None = None
    # Fechamento confirmado (ou sem ninguém para confirmar): quem pediu, para o aviso de "mesa fechada"
    closing: str | None = None
    # Atualizações menores: a última visão enviada (para mandar só o que mudou) e o número da mensagem
    wants_delta = False
    sent: dict | None = None
    # Mesa de treino: o lugar com que esta conexão joga agora (None = o da própria conta)
    acting: int | None = None
    rev = 0
    # Ritmo de ações (balde de fichas) e quantas foram recusadas por excesso
    tokens = BURST
    refilled = 0.0
    ink_tokens = INK_BURST  # caneta: balde à parte (manda pedaços do traço várias vezes por segundo)
    ink_refilled = 0.0
    react_tokens = REACT_BURST  # reações: balde à parte, mais apertado
    react_refilled = 0.0
    cursor_tokens = CURSOR_BURST
    cursor_refilled = 0.0
    cursor_task: asyncio.Task | None = None  # entrega do cursor dos outros em andamento
    arrived, size = 0.0, 0  # a mensagem que está sendo tratada: quando chegou e o tamanho (tables/livecost.py)
    typing_at = -10.0  # último "digitando" mandado
    throttled = 0
    throttle_since = 0.0
    warned = 0.0

    @property
    def uid(self) -> int:
        """O lugar que esta conexão comanda: o da conta ou, no treino, o outro lugar que ela controla."""
        if self.acting is not None and self.acting in self.table.mates(self.user.id):
            return self.acting
        return self.user.id  # (o outro lugar do treino passou para a IA: volta ao da conta)

    async def dispatch(self, message):
        """
        Igual ao do Channels, sem o `aclose_old_connections()` antes de cada mensagem. Ele passa pela
        thread única do banco, e com o Neon longe cada ação e cada atualização da mesa esperavam na
        fila atrás das gravações (teste de carga: p95 de ~700 ms com 10 mesas, CPU quase parada).
        A mesa não usa o banco nessas mensagens; as consultas vão por `database_sync_to_async`, que
        já cuida da conexão.
        """
        handler = getattr(self, get_handler_name(message), None)
        if handler is None:
            raise ValueError(f"No handler for message type {message['type']}")
        await handler(message)

    @classmethod
    async def encode_json(cls, content):
        return json.dumps(content, separators=(",", ":"))

    async def connect(self):
        self.code = self.scope["url_route"]["kwargs"]["code"].upper()
        self.group = f"table-{self.code}"
        await self.accept()
        if not state.valid_code(self.code):
            await self.bye(4404)
            return
        self.auth_timer = asyncio.get_running_loop().call_later(AUTH_TIMEOUT, self._auth_expired)
        watchdog.ensure_watchdog()
        livecost.ensure()

    def _auth_expired(self):
        if self.user is None:
            asyncio.ensure_future(self.bye(4401))

    async def disconnect(self, code):
        if timer := getattr(self, "auth_timer", None):
            timer.cancel()
        cursors.listen(self.code, self, False)
        if self.spectator:
            watched = self.table.unwatch(self.user.id)
            await self.channel_layer.group_discard(self.group, self.channel_name)
            await self.broadcast()
            if watched:  # Voyeur: horas assistindo
                await database_sync_to_async(achievements.add_watch_time)(self.user.id, watched)
            return
        if self.joined:
            conns = self.table.conns.get(self.user.id) or []
            if self.channel_name in conns:
                conns.remove(self.channel_name)
            self.table.leave(self.user.id)
            await self.channel_layer.group_discard(self.group, self.channel_name)
            await self.broadcast()
            if not self.table.is_online() and not self.table.data.get("closed"):
                await store.flush(self.code, self.table)

    async def receive(self, text_data=None, bytes_data=None, **kwargs):
        # Mensagem grande demais (nenhuma ação legítima passa de poucos KB): desconecta
        if bytes_data is not None or text_data is None or len(text_data) > MAX_MESSAGE:
            await self.bye(4413)
            return
        self.arrived, self.size = livecost.clock(), len(text_data)
        await super().receive(text_data=text_data, **kwargs)

    async def send(self, text_data=None, bytes_data=None, close=False):
        livecost.add("game", "out", len(text_data or ""))
        await super().send(text_data=text_data, bytes_data=bytes_data, close=close)

    async def send_json(self, content, close=False):
        await self.send(text_data=await self.encode_json(content), close=close)  # (o do Channels não passa por send)

    async def send_cursor(self, text: str) -> None:
        await super().send(text_data=text)  # contado à parte (tables/cursors.py)

    def cursor(self, msg: dict) -> None:
        """O mouse de quem joga se mexeu (tables/cursors.py). Passou do ritmo: o movimento se perde."""
        now = asyncio.get_running_loop().time()
        self.cursor_tokens = min(CURSOR_BURST, self.cursor_tokens + (now - self.cursor_refilled) * CURSOR_RATE)
        self.cursor_refilled = now
        if self.cursor_tokens >= 1 and self.joined and not self.spectator and settings.LIVE_CURSORS:
            self.cursor_tokens -= 1
            cursors.moved(self.code, self.table, self.uid, msg)

    def _allow(self) -> bool:
        """Balde de fichas: True se a ação cabe no ritmo permitido."""
        now = asyncio.get_running_loop().time()
        self.tokens = min(BURST, self.tokens + (now - self.refilled) * RATE)
        self.refilled = now
        if self.tokens >= 1:
            self.tokens -= 1
            return True
        return False

    async def receive_json(self, content, **kwargs):
        kind = content.get("type") if isinstance(content, dict) else None
        livecost.add("cursor" if kind == "cur" else "game", "in", self.size)
        if self.user is None:
            if kind == "auth" and isinstance(content.get("token"), str):
                self.wants_delta = content.get("delta") is True
                await self.authenticate(
                    content["token"], spectate=content.get("spectate") is True, setup=content.get("setup")
                )
            else:
                await self.bye(4401)
            return
        if self.table.data.get("closed") or self.table.finishing:
            return  # a mesa acabou de fechar (ou está gravando o resultado para fechar)
        if kind == "cur":
            self.cursor(content)
            livecost.totals["cursor_cpu"] += livecost.clock() - self.arrived
            return
        if kind == "cursors":
            on = content.get("on") is True and settings.LIVE_CURSORS
            cursors.listen(self.code, self, on)
            if content.get("on") is True and not on:
                await self.send_json({"type": "cursors", "on": False})
            return
        if kind == "ink":
            await self.ink(content)
            return
        if kind == "react":
            await self.react(content)
            return
        if kind == "typing":
            await self.typing(content)
            return
        if not self._allow():
            now = asyncio.get_running_loop().time()
            if now - self.throttle_since > 10:
                self.throttle_since, self.throttled = now, 0
            self.throttled += 1
            if self.throttled >= KICK_AFTER:
                log.warning("mesa %s: %s desconectado (ações demais)", self.code, self.user.username)
                await self.bye(4429)
                return
            cid = content.get("cid") if isinstance(content, dict) else None
            if isinstance(cid, int) and not isinstance(cid, bool):
                self.last_cid = max(self.last_cid, cid)
            if now - self.warned >= 1:  # um aviso por segundo, não um por ação recusada
                self.warned = now
                await self.send_json({"type": "error", "code": "too_fast", "ack": self.last_cid})
            return
        if kind == "resync":
            self.sent = None  # o cliente perdeu a conta: manda a mesa inteira
            await self.table_state(None)
            return
        if self.spectator:
            # Quem assiste só conversa: a mensagem aparece no chat de todos, marcada como de espectador
            if kind == "chat":
                cid = content.get("cid")
                if isinstance(cid, int) and not isinstance(cid, bool):
                    self.last_cid = max(self.last_cid, cid)
                try:
                    self.table.spectator_chat(self.user.id, self.user.username, content.get("text"))
                except state.ActionError as err:
                    await self.send_json({"type": "error", "code": err.code, "ack": self.last_cid})
                    return
                # Sem mark_changed: conversa de quem assiste não segura aberta uma mesa parada
                await self.broadcast()
                store.schedule_save(self.code, self.table)
                return
            await self.send_json({"type": "error", "code": "spectating", "ack": self.last_cid})
            return
        if kind == "abandon":
            await self.abandon()
            return
        cid = content.get("cid")
        if isinstance(cid, int) and not isinstance(cid, bool):
            self.last_cid = max(self.last_cid, cid)
        # Quem estava ausente e fez alguma coisa voltou (marcar a si mesmo não conta)
        if kind not in ("set_afk", "keep_alive", "peek") and self.table.back_from_afk(self.uid):
            self.table.mark_changed()
        undoable = kind in state.UNDOABLE
        if undoable:
            before, seq_before = self.table.snapshot(), self.table.data["seq"]
        lives = self.table.lives() if self.table.teams else None
        try:
            quiet = await self.handle(kind, content)
            if lives is not None and not quiet:
                # Two-Headed Giant: a vida e o veneno que mudaram num lugar valem para a dupla
                self.table.sync_teams(lives, adopt=self.uid if kind in ("load_deck", "restart") else None)
            if not quiet:
                self.table.settle()  # cartas emprestadas voltam ao dono, marcas e turno de chegada
            # Conquistas antes da foto do desfazer: elas mexem no lugar (menor vida...) e, depois
            # da foto, o desfazer achava que outra ação tinha mexido nele ("undo_conflict")
            if not quiet and not (kind == "peek" and content.get("quiet")):
                self.table.track_achievements()
            if undoable:
                self.table.record_undo(self.uid, kind, before, seq_before)
            pilot = self.table.pilot
            if pilot is not None and not quiet and kind not in ("keep_alive", "peek", "pilot"):
                # Mesa com a IA: o "Alerta" de qualquer jogador a faz esperar; outra ação de quem
                # apertou a libera
                if kind == "signal" and content.get("what") == "alert":
                    pilot["hold"] = self.user.id
                elif pilot.get("hold") in (self.user.id, True):
                    pilot["hold"] = None
        except state.ActionError as err:
            await self.send_json({"type": "error", "code": err.code, "ack": self.last_cid})
            return
        if quiet or (kind == "peek" and content.get("quiet")):
            return  # só atualizou a janela de quem está olhando o grimório: nada mudou na mesa
        self.table.replay_frame()  # rever a partida ação a ação: a mesa depois desta ação
        self.table.mark_changed()
        await self.broadcast()
        if self.finished is not None:  # partida confirmada: todos veem o resultado e a mesa fecha
            name, self.finished = self.finished, None
            await closer.close_table(self.code, "finished", name or None)
            return
        if self.closing is not None:  # fechamento confirmado: a mesa fecha para todos
            name, self.closing = self.closing, None
            await closer.close_table(self.code, "closed", name)
            return
        store.schedule_save(self.code, self.table)

    async def handle(self, kind: str, msg: dict) -> bool:
        """Executa a ação. True: nada mudou na mesa (não precisa avisar os outros nem gravar)."""
        t, uid = self.table, self.uid
        if kind == "practice_switch":
            # Só muda o que esta conexão vê e comanda: a mesa fica igual para todos
            mates = sorted(t.mates(uid) - {uid})
            if not t.practice or not mates:
                raise state.ActionError("not_practice")
            self.switch_to(mates[0])
            await self._send_state()
            return True
        if kind == "pilot":
            name = None
            if msg.get("on") is True:
                from pilot.keys import NotAllowed, pilot_name

                if not t.practice and t.data.get("host") != self.user.id:
                    raise state.ActionError("ai_host_only")  # mesa casual: só quem abriu põe a IA

                try:
                    name = await pilot_name(self.user.id)
                except NotAllowed:
                    raise state.ActionError("not_supporter") from None
                if not name:
                    raise state.ActionError("no_pilot_key")
            if t.practice:
                t.set_pilot(self.user.id, name)
                self.switch_to(self.user.id)
            elif name:
                if len(self.code) == DRAFT_CODE + 1 and self.code[-1].isdigit():
                    raise state.ActionError("ai_not_here")  # mesa de draft: cada um com o deck do draft
                t.add_ai(self.user.id, name)
            else:
                t.remove_ai(self.user.id)
            return False
        if kind == "load_deck":
            if msg.get("for_ai") is True:
                # Deck da IA na mesa casual: escolhido pelo dono, antes do primeiro turno
                pilot = t.pilot
                if t.practice or pilot is None or pilot["owner"] != self.user.id or t.seat_of(t.ai_seat) is None:
                    raise state.ActionError("ai_host_only")
                if t.data["turn"]["number"]:
                    raise state.ActionError("already_started")
                await self.load_deck(msg.get("kind"), str(msg.get("ref", "")), seat_id=t.ai_seat)
                return False
            await self.load_deck(msg.get("kind"), str(msg.get("ref", "")))
        elif kind == "draw":
            t.draw(uid, _int(msg.get("n"), 1))
        elif kind == "move":
            to = msg.get("to")
            position = "bottom" if msg.get("position") == "bottom" else "top"
            t.move(uid, str(msg.get("card")), to, msg.get("x"), msg.get("y"), position,
                   slot=msg.get("slot") is True, down=msg.get("down") is True)
        elif kind == "tap":
            t.tap(uid, str(msg.get("card")))
        elif kind == "untap_all":
            t.untap_all(uid)
        elif kind == "arrange":
            t.arrange(uid, grid=msg.get("grid"))
        elif kind == "shuffle":
            t.shuffle(uid)
        elif kind == "mulligan":
            t.mulligan(uid)
        elif kind == "restart":
            t.restart(uid)
        elif kind == "life":
            delta = _int(msg.get("delta"), 0)
            if not 0 < abs(delta) <= MAX_DELTA:
                raise state.ActionError("bad_delta")
            t.change_life(uid, delta)
        elif kind == "counter":
            t.counter(uid, str(msg.get("card")), msg.get("kind"), _int(msg.get("delta"), 0))
        elif kind == "stat":
            t.stat(uid, str(msg.get("card")), msg.get("which"), _int(msg.get("delta"), 0))
        elif kind == "toggle_stats":
            t.toggle_stats(uid, str(msg.get("card")))
        elif kind == "tax":
            t.commander_tax(uid, str(msg.get("card")), _int(msg.get("delta"), 0))
        elif kind == "cmd_damage":
            t.commander_damage(uid, _int(msg.get("from"), 0), _int(msg.get("delta"), 0))
        elif kind == "poison":
            t.poison(uid, _int(msg.get("delta"), 0))
        elif kind == "mana":
            if msg.get("clear") is True:
                t.clear_mana(uid)
            else:
                t.change_mana(uid, msg.get("color"), _int(msg.get("delta"), 0))
        elif kind == "peek":
            n = msg.get("n")
            cards = t.peek(uid, _int(n) if n is not None else None, quiet=bool(msg.get("quiet")))
            mode = "search" if n is None else "top"
            await self.send_json({"type": "peek", "mode": mode, "cards": cards, "quiet": bool(msg.get("quiet"))})
        elif kind == "reveal":
            t.reveal(uid, str(msg.get("card")))
        elif kind == "token":
            t.create_token(
                uid,
                msg.get("name"),
                msg.get("image"),
                msg.get("x"),
                msg.get("y"),
                msg.get("power"),
                msg.get("toughness"),
                back=msg.get("back") or "",
                helper=msg.get("helper") is True,
            )
        elif kind == "clone":
            t.clone(uid, str(msg.get("card")), n=_int(msg.get("n"), 1))
        elif kind == "sort_hand":
            t.sort_hand(uid, msg.get("by"))
        elif kind == "pay":
            t.pay(uid, msg.get("card"))
        elif kind == "reveal_next":
            t.reveal_next(uid)
        elif kind == "reveal_bottom":
            t.reveal_bottom(uid)
        elif kind == "reveal_back":
            t.reveal_back(uid)
        elif kind == "request_library":
            n = msg.get("n")
            t.request_library(uid, _int(msg.get("player")), msg.get("to"), None if n is None else _int(n, 0))
        elif kind == "answer_library":
            t.answer_library(uid, _int(msg.get("from")), msg.get("accept") is True)
        elif kind == "library_cards":
            owner, cards = t.library_cards(uid)
            await self.send_json({"type": "library_cards", "owner": owner, "cards": cards})
            return True
        elif kind == "take_library":
            t.take_library(uid, msg.get("card"))
        elif kind == "box_add":
            t.box_add(uid, msg.get("x"), msg.get("y"), msg.get("w"), msg.get("h"), msg.get("label"))
        elif kind == "box_set":
            n = msg.get("n")
            t.box_set(uid, msg.get("box"), msg.get("x"), msg.get("y"), msg.get("w"), msg.get("h"), msg.get("label"),
                      None if n is None else _int(n, 0))
        elif kind == "box_remove":
            t.box_remove(uid, msg.get("box"))
        elif kind == "pile_new":
            t.pile_new(uid, msg.get("label"), msg.get("open") is True, msg.get("shared") is True,
                       _int(msg.get("top"), 0), msg.get("cards"), msg.get("x"), msg.get("y"))
        elif kind == "pile_set":
            t.pile_set(uid, msg.get("pile"), msg.get("x"), msg.get("y"), msg.get("label"), msg.get("open"), msg.get("shared"))
        elif kind == "pile_put":
            t.pile_put(uid, msg.get("owner"), msg.get("pile"), msg.get("cards"),
                       "bottom" if msg.get("position") == "bottom" else "top")
        elif kind == "pile_draw":
            t.pile_draw(uid, msg.get("owner"), msg.get("pile"), _int(msg.get("n"), 1), msg.get("card"))
        elif kind == "pile_shuffle":
            t.pile_shuffle(uid, msg.get("owner"), msg.get("pile"))
        elif kind == "pile_look":
            cards = t.pile_look(uid, msg.get("pile"))
            await self.send_json({"type": "pile_cards", "pile": msg.get("pile"), "cards": cards})
        elif kind == "pile_remove":
            t.pile_remove(uid, msg.get("pile"), msg.get("to") or "graveyard")
        elif kind == "roll":
            t.roll(uid, _int(msg.get("sides"), 0))
        elif kind == "chat":
            t.chat(uid, msg.get("text"))
        elif kind == "whisper":
            t.whisper(uid, msg.get("to"), msg.get("text"))
        elif kind == "signal":
            t.signal(uid, msg.get("what"))
        elif kind == "phase":
            t.set_phase(uid, msg.get("phase"))
        elif kind == "sound":
            sound = await database_sync_to_async(sounds.entry)(msg.get("sound"))
            if sound is None:
                raise state.ActionError("bad_sound")
            t.play_sound(uid, sound)
        elif kind == "land":
            t.set_land(uid, msg.get("played"))
        elif kind in ("pass_turn", "roll_start"):
            if kind == "pass_turn":
                t.pass_turn(uid)
            else:
                t.roll_start(uid, msg.get("seats") is True)
            nxt = t.data["turn"]["player"]
            if t.practice and nxt in t.mates(uid):
                self.switch_to(nxt)  # treino: a vez é do outro lugar, e você passa a jogar com ele
        elif kind == "end_game" and (t.practice or (t.unrecorded and not [s for s in t.humans() if s["user_id"] != uid])):
            # Treino (ou só você e a IA): sem ninguém para confirmar e sem contar para nada; a mesa
            # fecha com o resultado
            winner = msg.get("winner")
            t.end_game(uid, winner if winner is None else _int(winner, -1))
            self.finished = t.data["result"]["winner_name"] or ""
        elif kind == "end_game":
            # Vira um pedido: outro jogador sentado confirma (end_vote)
            winner = msg.get("winner")
            t.request_end(uid, winner if winner is None else _int(winner, -1), msg.get("placings"))
        elif kind == "end_vote":
            confirmed = t.vote_end(uid, msg.get("approve") is True)
            if confirmed:
                # Confirmado: a vitória conta (sorteio de origem ou ranking das mesas) e a mesa fecha
                self.finished = await closer.finish_game(
                    self.code, t, confirmed["by"], confirmed["winner"], confirmed.get("placings")
                )
        elif kind == "concede":
            winner = t.concede(uid)
            if winner is not None:
                # Sobrou um lado: quem perdeu é que avisou, então não precisa de confirmação
                placings = None
                tour = t.data.get("tournament")
                if tour and tour.get("kind") == "league":
                    places = t.placings(winner)
                    seated = sorted(t.data["seats"].values(), key=lambda s: (places.get(s["user_id"]) or 99, s["seat"]))
                    placings = [s["user_id"] for s in seated]
                if t.unrecorded:
                    t.end_game(uid, winner)  # treino ou mesa com IA: não conta para nada
                    self.finished = t.data["result"]["winner_name"] or ""
                else:
                    self.finished = await closer.finish_game(self.code, t, uid, winner, placings)
        elif kind == "team":
            t.set_team(uid, msg.get("team"))
        elif kind == "close_table":
            # Vira um pedido: outro jogador sentado confirma (close_vote); sozinho, fecha na hora
            if t.request_close(uid):
                self.closing = self.user.username
        elif kind == "close_vote":
            confirmed = t.vote_close(uid, msg.get("approve") is True)
            if confirmed:
                self.closing = confirmed["name"]
        elif kind == "new_game":
            t.new_game(uid)
        elif kind == "tap_many":
            t.tap_many(uid, msg.get("cards"), bool(msg.get("tapped")))
        elif kind == "move_many":
            position = "bottom" if msg.get("position") == "bottom" else "top"
            t.move_many(uid, msg.get("cards"), msg.get("to"), position, shuffled=msg.get("random") is True)
        elif kind == "place_many":
            t.place_many(uid, msg.get("places"))
        elif kind == "reorder_top":
            t.reorder_top(uid, msg.get("order"))
        elif kind == "draw_to":
            t.draw_to(uid, _int(msg.get("n"), 1), msg.get("to"), msg.get("from") == "bottom")
        elif kind == "reveal_top":
            t.reveal_top(uid, _int(msg.get("n"), 1))
        elif kind == "top_revealed":
            t.toggle_top_revealed(uid)
        elif kind == "reveal_last_draw":
            t.reveal_last_draw(uid)
        elif kind == "scoop":
            t.scoop(uid)
        elif kind == "shake":
            t.shake(uid, str(msg.get("card")))
        elif kind == "invert":
            t.invert(uid, str(msg.get("card")))
        elif kind == "highlight":
            t.highlight(uid, str(msg.get("card")))
        elif kind == "lock":
            t.lock(uid, str(msg.get("card")))
        elif kind == "note":
            t.note(uid, str(msg.get("card")), msg.get("text"))
        elif kind == "symbol":
            t.symbol(uid, str(msg.get("card")), msg.get("symbol"))
        elif kind == "face_down":
            t.face_down(uid, str(msg.get("card")))
        elif kind == "flip":
            t.flip(uid, str(msg.get("card")))
        elif kind == "control":
            t.give_control(uid, str(msg.get("card")), msg.get("to"))
        elif kind == "request_control":
            t.request_control(uid, str(msg.get("card")))
        elif kind == "answer_control":
            t.answer_control(uid, str(msg.get("card")), msg.get("accept") is True)
        elif kind == "show_hand":
            t.show_hand(uid, msg.get("to"), msg.get("show"))
        elif kind == "set_afk":
            t.set_afk(uid, msg.get("player"), msg.get("afk"))
        elif kind == "attach":
            host = msg.get("to")
            t.attach(uid, str(msg.get("card")), None if host is None else str(host))
        elif kind == "target":
            t.target(uid, str(msg.get("card")), msg.get("to_card"), msg.get("to_player"), msg.get("cards"))
        elif kind == "undo":
            t.request_undo(uid)
        elif kind == "rewind":
            t.request_rewind(uid, _int(msg.get("to")))
        elif kind == "undo_vote":
            t.vote_undo(uid, bool(msg.get("approve")))
        elif kind == "card_action":
            card, index = str(msg.get("card")), msg.get("index")
            out = t.card_action(
                uid, card, index, pick=msg.get("pick"), n=_int(msg.get("n")), image=msg.get("image"),
                target=msg.get("target"), player=_int(msg.get("player")), back=msg.get("back"),
            )
            if out and "pick" in out:
                await self.send_json({"type": "action_pick", "card": card, "index": index, "cards": out["pick"]})
                return True
            if out and "peek" in out:  # vidência: o topo do grimório só para quem usou
                cards = t.peek(uid, out["peek"], quiet=True)
                await self.send_json({"type": "peek", "mode": "top", "cards": cards, "quiet": False})
        elif kind == "each":
            await self.each(msg.get("cards"), msg.get("action"))
        elif kind == "zone_counter":
            t.zone_counter(uid, str(msg.get("card")), msg.get("kind"), msg.get("delta"))
        elif kind == "zone_note":
            t.zone_note(uid, str(msg.get("card")), msg.get("text"))
        elif kind == "random_hand":
            t.random_hand(uid, msg.get("to"))
        elif kind == "attractions":
            t.set_attractions(uid, msg.get("cards"))
        elif kind == "open_attraction":
            t.open_attraction(uid)
        elif kind == "visit":
            t.visit_attractions(uid)
        elif kind == "planes":
            t.set_planes(uid, msg.get("cards"))
        elif kind == "planeswalk":
            t.planeswalk(uid)
        elif kind == "planar_roll":
            t.planar_roll(uid)
        elif kind == "schemes":
            t.set_schemes(uid, msg.get("cards"))
        elif kind == "scheme":
            t.scheme(uid)
        elif kind == "abandon_scheme":
            t.abandon_scheme(uid, msg.get("index"))
        elif kind == "cast":
            t.cast(uid, msg.get("card"))
        elif kind == "ability":
            t.ability(uid, msg.get("card"), msg.get("text"))
        elif kind == "resolve":
            t.resolve(uid, msg.get("sid"))
        elif kind == "unstack":
            t.unstack(uid, msg.get("sid"), msg.get("to"))
        elif kind == "keep_alive":
            pass  # só renova o prazo de inatividade
        else:
            raise state.ActionError("unknown_action")

    async def each(self, cards, action) -> None:
        """
        Várias cartas selecionadas: a mesma ação em cada uma (marcadores, inverter, virar para baixo...).
        Uma mensagem só (não estoura o limite de ações) e um desfazer só. Pula as cartas em que a ação
        não vale (de outro jogador, por exemplo); erro só se não valeu em nenhuma.
        """
        if not isinstance(cards, list) or not isinstance(action, dict) or action.get("type") not in EACH_KINDS:
            raise state.ActionError("invalid")
        ids = list(dict.fromkeys(str(c) for c in cards if isinstance(c, str)))[:EACH_MAX]
        done, error = 0, None
        for cid in ids:
            try:
                await self.handle(action["type"], {**action, "card": cid})
                done += 1
            except state.ActionError as err:
                error = err
        if not done and error:
            raise error

    async def react(self, msg: dict) -> None:
        """
        Reação (sticker do Upkeeper ou emoji) para a mesa toda ou em cima de uma carta do campo: vai
        direto para quem está conectado, sem gravar nem contar como alteração. Só quem está sentado.
        """
        if self.spectator or not self.joined:
            return
        now = asyncio.get_running_loop().time()
        self.react_tokens = min(REACT_BURST, self.react_tokens + (now - self.react_refilled) * REACT_RATE)
        self.react_refilled = now
        if self.react_tokens < 1:
            return
        sticker, emoji, card = msg.get("sticker"), msg.get("emoji"), msg.get("card")
        seat = self.table.seat_of(self.uid)
        if seat is None or (sticker not in STICKERS and emoji not in REACT_EMOJI):
            return
        if card is not None:
            try:
                self.table._on_field(card)
            except state.ActionError:
                return
        self.react_tokens -= 1
        await self.channel_layer.group_send(self.group, {
            "type": "table.react",
            "by": self.uid,
            "seat": seat["seat"],
            **({"sticker": sticker} if sticker in STICKERS else {"emoji": emoji}),
            "card": card,
            "at": round(now * 1000),
        })

    async def typing(self, msg: dict) -> None:
        """
        "Fulano está digitando": vai direto para quem está conectado, no máximo a cada 1,5 s por
        conexão. Com "to" (cochicho), só o destinatário fica sabendo.
        """
        if self.spectator or not self.joined:
            return
        now = asyncio.get_running_loop().time()
        if now - self.typing_at < 1.5:
            return
        seat = self.table.seat_of(self.uid)
        to = msg.get("to")
        if seat is None:
            return
        if to is not None:
            target = self.table.seat_of(to) if isinstance(to, int) and not isinstance(to, bool) else None
            if target is None or target is seat:
                return
        self.typing_at = now
        await self.channel_layer.group_send(self.group, {"type": "table.typing", "by": self.uid, "seat": seat["seat"],
                                                         "to": to})

    async def table_typing(self, event):
        if self.user is None or self.uid == event["by"]:
            return
        if event["to"] is not None and self.uid != event["to"]:
            return  # cochicho: os outros não ficam sabendo nem que alguém está escrevendo
        await self.send_json({"type": "typing", "by": event["by"], "seat": event["seat"], "to": event["to"]})

    async def table_react(self, event):
        if self.user is None:
            return
        await self.send_json({k: v for k, v in event.items() if k != "type"} | {"type": "react"})

    async def ink(self, msg: dict) -> None:
        """
        Caneta na mesa: um pedaço do traço vai direto para quem está conectado (jogadores e quem
        assiste), sem passar pela mesa, sem gravar e sem contar como alteração. Só quem está sentado
        desenha, e num campo de alguém sentado.
        """
        if self.spectator or not self.joined:
            return
        now = asyncio.get_running_loop().time()
        self.ink_tokens = min(INK_BURST, self.ink_tokens + (now - self.ink_refilled) * INK_RATE)
        self.ink_refilled = now
        if self.ink_tokens < 1:
            return  # traço rápido demais: o pedaço se perde (a caneta não avisa erro)
        self.ink_tokens -= 1
        board, sid, pts = msg.get("board"), msg.get("id"), msg.get("pts")
        seat = self.table.seat_of(self.uid)
        if (
            seat is None
            or not isinstance(board, int)
            or isinstance(board, bool)
            or self.table.seat_of(board) is None
            or not isinstance(sid, str)
            or not 1 <= len(sid) <= 24
            or not isinstance(pts, list)
            or len(pts) > state.INK_MAX_POINTS
        ):
            return
        clean = []
        for pt in pts:
            if not (isinstance(pt, list) and len(pt) == 2 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in pt)):
                return
            clean.append([round(max(-0.1, min(1.1, float(v))), 4) for v in pt])
        await self.channel_layer.group_send(
            self.group,
            {
                "type": "table.ink",
                "from": self.channel_name,
                "ink": {"by": seat["user_id"], "seat": seat["seat"], "board": board, "id": sid, "pts": clean,
                        "done": msg.get("done") is True},
            },
        )

    async def table_ink(self, event):
        if event.get("from") != self.channel_name:  # quem desenha já vê o próprio traço
            await self.send_json({"type": "ink", **event["ink"]})

    async def abandon(self) -> None:
        """Sai da mesa de vez (o lugar fica livre). Sem ninguém sentado, a mesa fecha."""
        t = self.table
        try:
            ghost = t.practice_ghost if t.practice and t.practice_ghost == -self.user.id else None
            for mate in sorted((t.mates(self.user.id) | ({ghost} if ghost and t.seat_of(ghost) else set())) - {self.user.id}):
                t.abandon(mate)  # treino: o outro lugar sai junto (a mesa fecha), mesmo com a IA
            if not t.practice and t.pilot is not None and t.pilot["owner"] == self.user.id:
                t.remove_ai(self.user.id)  # mesa casual: a IA sai com o dono
            t.abandon(self.user.id)
        except state.ActionError as err:
            await self.send_json({"type": "error", "code": err.code, "ack": self.last_cid})
            return
        t.leave(self.user.id)
        self.joined = False  # esta conexão não conta mais como jogador
        await self.channel_layer.group_discard(self.group, self.channel_name)
        log.info("mesa %s: %s abandonou a mesa", self.code, self.user.username)
        if not t.data["seats"]:
            await closer.close_table(self.code, "closed", self.user.username)
        else:
            t.mark_changed()
            await self.broadcast()
            store.schedule_save(self.code, t)
        await self.send_json({"type": "abandoned"})
        await self.close(code=4000)

    async def load_deck(self, kind, ref: str, seat_id: int | None = None) -> None:
        """Carrega um deck no lugar desta conexão (ou em `seat_id`: o da IA, escolhido pelo dono)."""
        if seat_id is not None and kind not in ("precon", "user"):
            raise state.ActionError("deck_not_found")  # IA: deck pré-construído ou um dos seus
        if kind in ("draft", "sealed") and not str(ref).endswith(f":{self.uid}"):
            raise state.ActionError("deck_not_found")  # deck de draft ou de pré-release: só o próprio
        tour = self.table.data.get("tournament") or {}
        if tour.get("sealed") and (kind != "sealed" or str(ref) != f"{tour.get('id')}:{self.uid}"):
            raise state.ActionError("sealed_only")  # mesa de pré-release: só o deck do kit
        # Mesa com regras (bracket, tutores, valor): o deck que não serve não entra
        rules = self.table.options()["rules"]
        if any(v is not None for v in rules.values()):
            profile = await store.deck_profile(kind, ref)
            if profile and profile["bracket"] is None and rules["bracket"] is not None and settings.BRACKETS_ENABLED:
                await store.fill_bracket(kind, ref)
                profile = await store.deck_profile(kind, ref)
            if profile is None:
                raise state.ActionError("deck_not_found")
            problems = state.rule_problems(rules, profile)
            if problems:
                raise state.ActionError(problems[0])
        found = await store.deck_cards(kind, ref)
        if found is None:
            raise state.ActionError("deck_not_found")
        if seat_id is not None:
            self.table.load_deck(seat_id, *found)
            return
        self.table.load_deck(self.uid, *found)
        self.table.claim_dealt(self.uid, found[0])

    async def authenticate(self, key: str, spectate: bool = False, setup=None):
        user = await user_for_token(key)
        if user is None:
            await self.bye(4401)
            return
        try:
            table = await get_table(self.code, user.id, setup)
        except state.ServerFull:
            log.warning("mesa %s: servidor cheio (%s mesas)", self.code, state.MAX_TABLES)
            await self.bye(4503)
            return
        except state.TooManyTables:
            log.info("mesa %s: %s já tem %s mesas abertas", self.code, user.username, state.TABLES_PER_USER)
            await self.bye(4430)
            return
        # Admin do site: assiste a qualquer mesa (só amigos, sem espectadores, treino, lotada)
        staff = spectate and user.is_staff
        # A mesma conta aberta em muitas abas na mesma mesa: a conexão nova derruba a mais antiga.
        # Recusar a nova prendia quem caiu várias vezes seguidas (celular trocando de rede): as conexões
        # mortas ainda contavam até o servidor perceber, e a pessoa não conseguia voltar.
        if table.online.get(user.id, 0) >= state.MAX_TABS:
            old = table.conns.get(user.id) or []
            if old:
                oldest = old.pop(0)
                table.leave(user.id)
                await self.channel_layer.send(oldest, {"type": "table.replaced"})
            else:
                await self.bye(4429)
                return
        if spectate and not staff and len(table.spectators) >= state.MAX_SPECTATORS and user.id not in table.spectators:
            await self.bye(4429)
            return
        seated = table.seat_of(user.id) is not None
        tour = table.data.get("tournament")
        if tour and not seated and user.id not in tour["players"]:
            # A chave andou depois que a mesa abriu (o adversário acabou de ser definido): confere de novo
            fresh = await store.tournament_setup(self.code)
            if fresh:
                tour["players"], tour["teams"] = fresh["tournament"]["players"], fresh["tournament"]["teams"]
        # Só amigos: sentar só amigo de quem abriu; assistir, amigo de qualquer jogador sentado
        friends = await database_sync_to_async(friend_ids)(user.id) if table.restricted() and not seated else set()
        can_play, can_follow = table.access(user.id, friends)
        can_follow = can_follow or staff
        watchable = (table.options()["allow_watch"] and can_follow) or staff
        if not (can_play or (spectate and can_follow)):
            # 4412: mesa de torneio e a pessoa não está na partida (pode assistir)
            await self.bye(4412 if tour else 4408, watch=watchable)
            return
        if spectate and not seated and not watchable:
            await self.bye(4407)
            return
        if spectate and table.seat_of(user.id) is None:
            # Mesa cheia e a pessoa escolheu assistir (quem já tem lugar entra como jogador)
            table.watch(user.id, user.username)
            log.info("mesa %s: %s entrou para assistir", self.code, user.username)
            self.user, self.table, self.spectator = user, table, True
            self.auth_timer.cancel()
            await self.channel_layer.group_add(self.group, self.channel_name)
            await self.broadcast()
            return
        from accounts.avatar import avatar_url
        from accounts.supporter import cosmetics

        photo = await database_sync_to_async(avatar_url)(user)
        perks = await database_sync_to_async(cosmetics)(user)
        try:
            table.join(user.id, user.username, photo, perks)
        except state.TableFull:
            log.info("mesa %s cheia: %s pode assistir", self.code, user.username)
            await self.bye(4403, watch=watchable)
            return
        except state.GameStarted:
            log.info("mesa %s já começou: %s pode assistir", self.code, user.username)
            await self.bye(4409, watch=watchable)
            return
        self.user, self.table, self.joined = user, table, True
        table.conns.setdefault(user.id, []).append(self.channel_name)
        self.auth_timer.cancel()
        closer.ensure_sweeper()
        if table.practice:
            table.add_practice_seat(user.id)  # treino: nada de conquistas (nem as de sentar)
            if table.data["turn"]["player"] in table.mates(user.id):
                self.switch_to(table.data["turn"]["player"])  # voltou: joga com quem está com a vez
        else:
            await self.seated_achievements(table, user)
        # Sala online: quem tem conta e foi sorteado já recebe o próprio deck na mesa
        dealt = table.dealt_for(user.id)
        if dealt and not table.seat_of(user.id)["deck"]:
            try:
                await self.load_deck(dealt["kind"], dealt["ref"])
            except state.ActionError:
                pass
        # Mesa de pré-release: já entra com o deck montado com o kit
        elif tour and tour.get("sealed") and not table.seat_of(user.id)["deck"]:
            try:
                await self.load_deck("sealed", f"{tour['id']}:{user.id}")
            except state.ActionError:
                pass
        # Mesa de um draft de cubo (código do draft + número da mesa): já entra com o deck montado lá
        elif len(self.code) == DRAFT_CODE + 1 and self.code[-1].isdigit() and not table.seat_of(user.id)["deck"]:
            try:
                await self.load_deck("draft", f"{self.code[:DRAFT_CODE]}:{user.id}")
            except state.ActionError:
                pass
        store.schedule_save(self.code, table)
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.broadcast()

    async def seated_achievements(self, table: state.Table, user) -> None:
        """
        Sentou: carrega as conquistas da conta (uma vez por mesa). Nada é ganho aqui: as da mesa
        (First Upkeep, Host e as feitas na partida) só valem quando a partida termina com vencedor
        confirmado (closer.finish_game).
        """
        if user.id not in table.earned:
            table.earned[user.id] = await database_sync_to_async(achievements.earned_keys)(user.id)

    def switch_to(self, seat_id: int) -> None:
        """Treino: esta conexão passa a jogar com `seat_id` (um dos lugares que a conta controla)."""
        self.acting = None if seat_id == self.user.id else seat_id

    async def bye(self, code: int, **extra) -> None:
        """
        Fecha a conexão avisando o motivo também numa mensagem antes. Em produção (Render) o quadro
        de fechamento com o código às vezes não chega ao navegador, que ficava em "Conectando…";
        a mensagem chega como as outras e o navegador para de tentar de novo.
        """
        try:
            await self.send_json({"type": "bye", "code": code, **extra})
        finally:
            await self.close(code=code)

    async def broadcast(self):
        # Nova atualização: a parte comum da visão é montada uma vez e serve a todas as conexões
        self.table.gen += 1
        await self.channel_layer.group_send(self.group, {"type": "table.state"})
        try:
            discord_tables.table_changed(self.table)  # post no Discord: vagas, começou, resultado
        except Exception:
            log.warning("discord: falha ao atualizar o post da mesa %s", self.code, exc_info=True)

    async def table_closed(self, event):
        self.joined = False  # nada de gravar de novo ao sair
        await self.channel_layer.group_discard(self.group, self.channel_name)
        await self.send_json({"type": "closed", "reason": event["reason"], "by": event.get("by")})
        await self.close(code=closer.CLOSE_CODE)

    async def table_replaced(self, event):
        """Esta conta abriu a mesa de novo em outro lugar (ver authenticate): esta conexão sai."""
        if not self.joined:
            return
        self.joined = False  # a contagem já foi descontada por quem entrou
        await self.channel_layer.group_discard(self.group, self.channel_name)
        await self.bye(4429)

    async def table_state(self, event):
        try:
            await self._send_state()
        except Exception:
            log.exception("mesa %s: erro ao mandar a mesa para %s", self.code, getattr(self.user, "username", "?"))
            raise

    async def _send_state(self):
        # Cada conexão monta a visão do seu jogador (mão dos outros escondida)
        view = {**self.table.view(self.uid, self.table.gen), "you": self.uid}
        self.rev += 1
        if self.wants_delta and self.sent is not None:
            patch = delta.diff(self.sent, view)
            await self.send_json({"type": "delta", "rev": self.rev, "ack": self.last_cid, **patch})
        else:
            text = json.dumps(view, separators=(",", ":"))
            await self.send(text_data=f'{{"type":"state","rev":{self.rev},"ack":{self.last_cid},{text[1:]}')
        # A visão já é uma cópia (nada nela aponta para a mesa): guarda como base do próximo delta
        self.sent = view if self.wants_delta else None
        if self.spectator and self.rev == 1:
            log.info("mesa %s: mesa enviada para quem assiste (%s)", self.code, self.user.username)
