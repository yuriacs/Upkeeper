"""
Estado das mesas virtuais (Fase 1 do roadmap).

Cada mesa é um dicionário simples (vira JSON para salvar no Postgres a cada ação, ver
tables/store.py). Ele fica na memória do processo: no Render gratuito roda um processo só,
então todas as conexões de uma mesa caem no mesmo lugar e não precisa de Redis.

Tudo aqui é síncrono e roda no loop de eventos sem `await` no meio: cada ação é atômica.

O servidor não conhece as regras do Magic. Ele só garante que cada jogador mexe nas próprias
cartas e que ninguém vê o que não deve (mão, grimório e pilha virada dos outros).
"""

import functools
import hashlib
import json
import math
import os
import re
import secrets
import time
import zlib

from achievements.catalog import COUNTERS_NEEDED, CREATURES_NEEDED, SNAKE_EYES_ROLLS

from . import card_actions
from .symbols import parse as parse_symbol

# Tamanhos de mesa que quem abre escolhe: 2 (um contra um), 4 ("3+": começa com quem estiver
# sentado, até 4) ou 5. Mesa salva sem tamanho fica com DEFAULT_SEATS.
SEAT_SIZES = (2, 4, 5)
DEFAULT_SEATS = 4
MAX_SEATS = max(SEAT_SIZES)
# Mesa de liga de torneio: a partida começa com todos do pod sentados, ou START_WAIT segundos
# depois que o 2º jogador sentou (aí começa com 2 ou 3, sem esperar o 4º)
START_WAIT = 300
END_TIMEOUT = 180  # segundos para alguém confirmar o fim da partida (ou o fechamento da mesa)
STARTING_LIFE = 40
# Two-Headed Giant de Commander: cada dupla divide 60 de vida (a convenção da comunidade; o 2HG
# comum é 30). A vida e o veneno ficam iguais nos dois lugares da dupla (Table.sync_teams)
TEAM_LIFE = 60
INK_MAX_POINTS = 64  # caneta na mesa: pontos por mensagem (o traço vai em pedaços enquanto é desenhado)
LIFE_LIMIT = 999
# Mesa sem nenhuma alteração por 10 minutos é fechada (tables/closer.py); a variável serve para testar
IDLE_CLOSE = int(os.environ.get("TABLE_IDLE_CLOSE", "600"))
LOG_SIZE = 150
# Rever a partida: um resumo por turno (campo de cada um, vida, contagens e os eventos do turno).
# Fica fora do registro, que guarda só os últimos LOG_SIZE. Chat e ações miúdas não entram.
REPLAY_SKIP = {
    "chat", "spectator_chat", "tap", "untap", "tap_many", "untap_many", "shake", "highlight", "note",
    "symbol", "look", "control_ask", "control_no", "show_hand", "hide_hand", "afk", "back",
    "top_revealed", "top_hidden", "arrange", "end_request", "end_cancel", "end_rejected", "close_request",
    "close_cancel", "close_rejected", "close_confirmed", "undo", "undo_request", "undo_rejected", "signal",
    "sound",
}
REPLAY_TURN_EVENTS = 60  # eventos guardados por turno
# Turnos guardados para rever (contando os de antes de restaurar). Passou disso: a partida salva
# fica marcada como cortada ("cut") e o rever avisa. 160 = 40 voltas numa mesa de 4
REPLAY_MAX_TURNS = 160
# Limites contra abuso (o servidor grátis tem 0,1 de CPU; ver backend/stress): mesas abertas ao
# mesmo tempo no servidor, mesas novas por conta, conexões da mesma conta na mesma mesa e espectadores
MAX_TABLES = int(os.environ.get("TABLE_MAX", "40"))
TABLES_PER_USER = int(os.environ.get("TABLES_PER_USER", "3"))
MAX_TABS = 4
MAX_DECK_CARDS = 500  # defesa a mais: a lista já é limitada ao salvar (pools/services/decklist.py)
MAX_SPECTATORS = 20
CODE_RE = re.compile(r"^[A-Z0-9]{4,12}$")

# "revealed": cartas viradas do topo uma a uma (cascata, descobrir), à vista de todos até o dono
# levá-las para outra zona ou devolvê-las ao fundo do grimório
ZONES = ("library", "hand", "battlefield", "graveyard", "exile", "command", "facedown", "revealed")
COUNTER_RE = re.compile(r"^[\w+\-/ ]{1,16}$")
MAX_DIE = 1000  # dados de 2 a 1000 lados (d2 é a moeda; "d?" é o dado personalizado)
# Fases do turno (só marcação: a mesa não tem regras). Começa em "upkeep" a cada turno novo.
PHASES = ("upkeep", "draw", "main1", "combat", "main2", "end")
START_ROUNDS = 10  # sorteio de quem começa: rodadas de desempate no máximo (depois, sorteio simples)
TOKEN_IMAGE_PREFIX = "https://cards.scryfall.io/"
MAX_TOKENS = 200
# Cartas de ajuda (Monarca, Iniciativa, Dia/Noite...): entram como fichas sem o selo "Ficha".
# Estas só existem uma na mesa: quem cria pega para si (a de outro jogador sai do campo).
UNIQUE_HELPERS = {"The Monarch", "The Initiative", "Day // Night"}
CHAT_MAX = 300
WHISPER_KEEP = 60  # cochichos guardados por mesa (só na memória)
PILOT_ONLINE = 25  # segundos: a IA do treino conta como conectada se chamou o servidor há menos que isso
SHAKE_COOLDOWN = 0.5  # segundos entre duas sacudidas (ou setas de alvo) do mesmo jogador
SOUND_COOLDOWN = 2.0  # segundos entre dois sons do soundboard do mesmo jogador
NOTE_MAX = 120
# Marcadores e notas também nas cartas do cemitério e do exílio (suspender, prata, Myra...)
MARK_ZONES = ("graveyard", "exile")
# Carta aleatória da mão: revelar, descartar (cemitério) ou exilar
RANDOM_HAND_TO = ("reveal", "graveyard", "exile")
# Mini-grimório de Atrações (Unfinity: Myra the Magnificent...): até 30 cartas, luzes de 1 a 6
MAX_ATTRACTIONS = 30
# Planechase (deck de planos da mesa, com o dado planar) e Archenemy (deck de esquemas do arqui-inimigo)
MAX_PLANES = 80
MAX_SCHEMES = 40
# Dado planar: 6 faces, uma de planeswalk, uma de caos e quatro em branco
PLANAR_DIE = ("walk", "chaos", "blank", "blank", "blank", "blank")
# Pilha (stack) da mesa: mágicas lançadas e habilidades esperando resolver, de todos os jogadores
MAX_STACK = 40
STACK_TEXT_MAX = 200
PERMANENT_TYPES = {"creature", "artifact", "enchantment", "planeswalker", "land", "battle"}
STACK_FROM = ("hand", "command", "graveyard", "exile", "library")
STACK_TO = ("hand", "graveyard", "exile", "library")
# Desfazer: cada jogador desfaz as próprias ações (as últimas 20), com o "ok" dos outros conectados
UNDO_DEPTH = 20
CHECKPOINTS = 80  # momentos da partida guardados para "voltar a este momento" (comprimidos, só na memória)
UNDO_TIMEOUT = 90  # segundos para os outros responderem ao pedido de desfazer
CONTROL_TIMEOUT = 60  # segundos para quem controla a carta responder ao pedido de controle
UNDOABLE = {
    "load_deck", "draw", "move", "tap", "untap_all", "shuffle", "mulligan", "restart", "life", "counter", "stat",
    "toggle_stats", "tax", "cmd_damage", "poison", "token", "clone", "pass_turn", "invert", "highlight", "lock",
    "note", "symbol", "face_down", "flip", "control", "attach", "draw_to", "top_revealed", "scoop", "reorder_top",
    "tap_many", "move_many", "place_many", "arrange", "card_action", "each", "zone_counter", "zone_note",
    "random_hand", "attractions", "open_attraction", "planes", "planeswalk", "planar_roll", "schemes", "scheme",
    "abandon_scheme", "cast", "ability", "resolve", "unstack", "concede", "sort_hand", "reveal_next",
    "reveal_bottom", "reveal_back", "take_library", "answer_library", "box_add", "box_set", "box_remove", "pay",
    "pile_new", "pile_set", "pile_put", "pile_draw", "pile_shuffle", "pile_remove",
}  # fmt: skip
MAX_CLONES = 10  # cópias de uma vez ("clonar" com quantidade)
# Caixas no campo (zona do comandante extra, área de combate...): retângulos do dono, com um nome e
# um marcador próprio; as cartas soltas dentro se ajeitam sozinhas (o cliente arruma, place_many)
MAX_BOXES = 6
BOX_LABEL_MAX = 24
BOX_MIN = 0.08  # menor largura/altura de uma caixa (fração do campo)
# Montes no campo: cada um é uma zona a mais do dono ("pile:p1"), com o nome, o lugar, se está aberto
# (todos veem as cartas) e se é de todos (qualquer jogador compra dele e põe cartas nele)
MAX_PILES = 6
PILE_LABEL_MAX = 24
PILE_TO = ("library", "hand", "graveyard", "exile")  # para onde vão as cartas do monte desfeito
# Zonas em que a carta comprada do monte de outro jogador volta para o dono dela
HOME_ZONES = ("graveyard", "exile", "library", "command")
LIBRARY_TIMEOUT = 90  # segundos para o dono responder ao pedido de uma carta do grimório dele
LIBRARY_TO = ("up", "down", "battlefield")
# Pedir para jogar o topo (sem escolher carta): virada para cima no campo do dono, virada para baixo lá
# (ninguém vê, nem o dono) ou virada para baixo no campo de quem pediu (só ele vê)
LIBRARY_PLAY = ("play_up", "play_down", "play_mine")
HAND_SORTS = ("type", "color", "cost")
# Espaço livre e "organizar" no campo (coordenadas de 0 a 1): uma carta de 62 px num campo de
# ~1000 px ocupa uns 0,06 na largura e uns 0,2 na altura
FREE_X0, FREE_STEP_X, FREE_COLS, FREE_GAP_Y = 0.02, 0.07, 14, 0.2
# Zona do comandante: um quadro no canto de cima à esquerda do campo, uma vaga por comandante
# (parceiros lado a lado). Carta na zona tem "slot" (a vaga) e o cliente desenha dentro do quadro;
# as fileiras de cima começam depois dele.
CMD_X, ROW_X1, TOP_X0, MAX_CMD_SLOTS = 0.0, 0.98, 0.24, 4
# "Organizar" desvia das cartas travadas: uma travada atrapalha a fileira se estiver a menos de
# LOCK_GAP_Y dela na altura (a carta ocupa ~0,35 do campo na altura) e as cartas da fileira ficam a
# pelo menos FREE_STEP_X dela na largura. Sem espaço, as cartas se apertam até ARRANGE_MIN_STEP.
LOCK_GAP_Y, ARRANGE_MIN_STEP = 0.35, 0.012
# "Organizar" com a grade do jogador ligada (1 pequena, 2 média, 3 grande: 1/4, 1/2 e 1 carta por
# quadrado): quadrados da largura da carta e os passos tentados, em quadrados, do mais folgado ao mais
# apertado: (entre cartas diferentes, entre cópias da mesma carta)
GRID_CARD = {1: 4, 2: 2, 3: 1}
GRID_STEPS = {
    1: ((5, 1), (4, 1), (3, 1), (2, 1), (1, 1)),
    2: ((2, 1), (1, 1), (0.5, 0.5)),
    3: ((1, 1), (1, 0.5), (0.5, 0.5), (0.25, 0.25)),
}
BASIC_LANDS = {"Plains", "Island", "Swamp", "Mountain", "Forest", "Wastes"}
MANA_LIMIT = 999
# Fichas criadas pelo nome (sem texto de regras guardado) que viram para gerar mana
TOKEN_MANA = {"Treasure": "A", "Powerstone": "C"}
# Horas jogadas: uma partida conta no máximo isso (mesa esquecida aberta não infla o total)
MAX_GAME_SECONDS = 8 * 3600


def _token_image(image) -> bool:
    """Imagem de ficha: do Scryfall ou a arte personalizada que o jogador escolheu para ela."""
    if not isinstance(image, str) or len(image) > 300:
        return False
    if image.startswith(TOKEN_IMAGE_PREFIX):
        return True
    from pools.services.card_art import is_art_url

    return is_art_url(image)
# Cores da mana em aberto: as cinco, incolor e "A" (qualquer cor: fontes em que o jogador escolhe)
MANA_COLORS = ("W", "U", "B", "R", "G", "C", "A")
MAX_BATCH = 60  # cartas por ação em grupo (várias selecionadas)
MAX_RANDOM_BATCH = 300  # para o grimório em ordem aleatória vai tudo junto (em partes, cada parte seria sorteada à parte)
# Destinos de "comprar para" (do topo ou do fundo do grimório); "battlefield_down" = no campo virada
DRAW_TO = {"hand", "graveyard", "exile", "facedown", "battlefield", "battlefield_down"}
# Símbolos que dá para pôr numa carta do campo (o desenho de cada um fica no cliente)
SYMBOLS = {
    "attack", "block", "sick", "target", "star", "skull", "shield", "flame",
    # Habilidades (lembretes): voar, toque mortífero, vínculo com a vida...
    "flying", "deathtouch", "lifelink", "trample", "vigilance", "first_strike", "double_strike", "haste",
    "hexproof", "indestructible", "menace", "reach",
}  # fmt: skip
MAX_CUSTOM_SYMBOLS = 8  # símbolos próprios (tables/symbols.py) numa carta
MAX_SYMBOLS = len(SYMBOLS) + MAX_CUSTOM_SYMBOLS  # todos cabem (o cliente quebra em colunas)
MAX_COUNTER_KINDS = 16
PUBLIC_ZONES = {"battlefield", "graveyard", "exile", "command", "revealed"}
PRIVATE_ZONES = {"hand", "facedown"}  # o dono vê, os outros só a quantidade
HAND_SIZE = 7

_random = secrets.SystemRandom()


# Enfeites de apoiador que são sim/não (os outros são texto: cor do sleeve, endereços de imagem)
_FLAG_PERKS = ("supporter", "founder", "foil", "frame")


# Lugar com o deck escondido (Table.hides_deck): o que os outros veem no lugar do deck de verdade
_HIDDEN_DECK = {
    "deck": {"kind": "hidden", "ref": "", "name": ""},
    "playmat": None,
    "top_revealed": False,
    "top": None,
    "tax": {},
    "mana": {},
    "commanders": 1,
    "graveyard": [],
    "exile": [],
    "command": [],
    "revealed": [],
    "boxes": [],
    "piles": [],
    "attractions": 0,
    "attraction_total": 0,
}
PUBLIC_DECK_ZONES = ("battlefield", "graveyard", "exile", "command", "revealed")


def _seat_playmat(seat) -> str | None:
    """
    Fundo do campo que a mesa mostra: o do deck carregado (Fundador, só decks montados dele) ou,
    sem fundo para esse deck, o do perfil. Trocar de deck na mesa troca o fundo sozinho.
    """
    deck = seat.get("deck") or {}
    if deck.get("kind") == "user":
        url = (seat.get("deck_playmats") or {}).get(str(deck.get("ref")))
        if url:
            return url
    return seat.get("playmat") or None

def _row_spots(n: int, x0: float, blocked: list[float]) -> list[float]:
    """
    Posições (x) de n cartas numa fileira do "Organizar", de x0 até ROW_X1, centralizadas.
    `blocked` são os x das cartas travadas que estão nessa fileira: as cartas se distribuem pelos
    vãos entre elas, sem ficar por cima. Fileira cheia: as cartas se aproximam (sobrepõem um pouco
    umas às outras) em vez de passar da borda ou cair em cima de uma travada.
    """
    if n <= 0:
        return []
    width = ROW_X1 - x0
    step = min(FREE_STEP_X, width / max(1, n - 1))
    start = x0 + (width - step * (n - 1)) / 2
    spots = [start + step * k for k in range(n)]
    if not any(abs(x - lx) < FREE_STEP_X for x in spots for lx in blocked):
        return spots
    # Vãos livres para a carta (posição da esquerda): a fileira menos uma carta de cada lado das travadas
    gaps = [(x0, ROW_X1)]
    for lx in sorted(blocked):
        cut = []
        for a, b in gaps:
            if lx - FREE_STEP_X > a:
                cut.append((a, min(b, lx - FREE_STEP_X)))
            if lx + FREE_STEP_X < b:
                cut.append((max(a, lx + FREE_STEP_X), b))
        gaps = cut

    def fits(step):  # quantas cartas cabem em cada vão com esse espaçamento
        return [int((b - a) / step + 1e-9) + 1 for a, b in gaps]

    if sum(fits(ARRANGE_MIN_STEP)) < n:
        return spots  # travadas tomam a fileira inteira: organiza como se não houvesse
    step = FREE_STEP_X
    if sum(fits(step)) < n:
        lo, hi = ARRANGE_MIN_STEP, FREE_STEP_X  # maior espaçamento que ainda cabe tudo
        for _ in range(30):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if sum(fits(mid)) >= n else (lo, mid)
        step = lo
    # Enche os vãos da esquerda para a direita; as cartas de cada vão ficam centralizadas nele
    out: list[float] = []
    for (a, b), room in zip(gaps, fits(step)):
        k = min(room, n - len(out))
        if k:
            first = a + (b - a - step * (k - 1)) / 2
            out += [first + step * j for j in range(k)]
        if len(out) == n:
            break
    return out


def _arrange_grid(raw) -> dict | None:
    """Medidas da grade de quem organiza o campo (vêm da tela dele); None se não servem."""
    if not isinstance(raw, dict) or raw.get("size") not in (1, 2, 3):
        return None
    grid = {"size": int(raw["size"])}
    for key in ("cols", "rows", "left", "top"):
        v = raw.get(key)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 <= v <= 400:
            return None
        grid[key] = float(v)
    return grid if grid["cols"] >= 1 and grid["rows"] > 0 else None


def _grid_rows(grid: dict) -> tuple[float, float, float]:
    """
    Alturas (0 a 1) das três fileiras nas linhas da grade. A de baixo é a última linha, ou a borda do
    campo quando a carta não cabe inteira nela (como ao soltar a carta). Campo baixo demais para três
    linhas: em cima, no meio e embaixo.
    """
    last = round(grid["rows"])
    if last < 2:
        return 0.0, 0.5, 1.0
    return 0.0, (last // 2) / grid["rows"], min(1.0, last / grid["rows"])


def _grid_spots(keys: list, grid: dict, x0: float, blocked: list[float]) -> list[float] | None:
    """
    Posições (x, 0 a 1) das cartas de uma fileira nos quadrados da grade, centralizadas, a partir do
    quadrado x0 e desviando das travadas (`blocked`, em x). `keys`: cartas seguidas com a mesma chave
    são cópias e ficam mais juntas. None: não cabe nem no passo mais apertado.
    """
    if not keys:
        return []
    cols, card = grid["cols"], GRID_CARD[grid["size"]]
    last = int(cols + 1e-6)
    pins = [x * cols for x in blocked]

    def pack(start: float, gap: float, copy: float) -> list[float] | None:
        out: list[float] = []
        x, unit = start, min(1, copy)
        for i, key in enumerate(keys):
            if i:
                x += copy if key == keys[i - 1] else gap
            while any(abs(x - p) < card - 1e-6 for p in pins):
                x += unit
            if x > last:
                return None
            out.append(x)
        return out

    first = math.ceil(x0 - 1e-6)
    for gap, copy in GRID_STEPS[grid["size"]]:
        tight = pack(first, gap, copy)
        if tight is None:
            continue
        for shift in range(int(last - tight[-1]) // 2, -1, -1):
            spots = pack(first + shift, gap, copy)
            if spots:
                return [x / cols for x in spots]
    return None


class TableFull(Exception):
    pass


class GameStarted(Exception):
    """A partida já começou (passou o primeiro turno): quem chega agora só assiste."""


# Opções da mesa nova (janela "Nova mesa"): estilo de jogo, quantos jogadores, só amigos, espectadores
PLAYSTYLES = ("beginner", "janky", "relaxed", "optimized", "competitive")
TITLE_MAX = 60
# Regras para os decks da mesa (None = livre): bracket máximo, tutores no máximo, valor máximo em US$
RULE_BRACKETS = (2, 3, 4)
RULE_TUTORS = (0, 1, 3)
RULE_PRICES = (150, 300)


def deck_rules(setup) -> dict:
    """Regras escolhidas ao abrir a mesa, conferidas: só os valores das opções da janela."""
    setup = setup if isinstance(setup, dict) else {}

    def pick(key, allowed):
        value = setup.get(key)
        return value if isinstance(value, int) and not isinstance(value, bool) and value in allowed else None

    return {
        "bracket": pick("max_bracket", RULE_BRACKETS),
        "tutors": pick("max_tutors", RULE_TUTORS),
        "price": pick("max_price", RULE_PRICES),
    }


def rule_problems(rules: dict, profile: dict) -> list[str]:
    """
    O que impede o deck de entrar na mesa (códigos de erro, vazio = serve). `profile`: bracket,
    tutores e valor do deck (tables/store.py, deck_profile). Bracket desconhecido não passa numa
    mesa com limite de bracket (não dá para conferir).
    """
    problems = []
    if rules.get("bracket") is not None:
        if profile.get("bracket") is None:
            problems.append("rule_bracket_unknown")
        elif profile["bracket"] > rules["bracket"]:
            problems.append("rule_bracket")
    if rules.get("tutors") is not None and profile.get("tutors", 0) > rules["tutors"]:
        problems.append("rule_tutors")
    if rules.get("price") is not None and (profile.get("price") or 0) > rules["price"]:
        problems.append("rule_price")
    return problems


def table_setup(setup, host_id: int | None) -> dict:
    """
    Opções escolhidas por quem abre a mesa, conferidas (o que vier errado fica no padrão).
    `players`: 2 (um contra um), 4 ("3+": a partida começa com quem estiver sentado) ou 5 (como o
    "3+", mas cabem 5).
    `practice`: treino, um contra um contra você mesmo (quem abre controla os dois lugares; ver
    Table.add_practice_seat). Não conta para nada: ranking, horas jogadas, conquistas, rever.
    `hide_decks`: ninguém vê o deck dos outros (nome, comandante, fundo do campo) até alguém
    começar a partida ("Eu vou primeiro"); ver Table.hides_deck.
    `rated`: a partida mexe no rating dos jogadores (padrão). Desligado, ela ainda conta para o
    ranking de vitórias (store.save_table_result, TableResult.rated).
    `teams`: Two-Headed Giant, duas duplas numa mesa de 4 (vida dividida, turno da dupla; ver
    Table.units). Só com "3+" (4 lugares) e fora do treino.
    """
    setup = setup if isinstance(setup, dict) else {}
    practice = setup.get("practice") is True and host_id is not None
    players = setup.get("players")
    if practice:
        seats = 2
    elif players in SEAT_SIZES and not isinstance(players, bool):
        seats = players
    else:
        seats = DEFAULT_SEATS
    teams = setup.get("teams") is True and not practice
    if teams:
        seats = 4
    title = setup.get("title")
    title = " ".join(title.split())[:TITLE_MAX] if isinstance(title, str) else ""
    style = setup.get("style") if setup.get("style") in PLAYSTYLES else None
    return {
        "title": title,
        "style": style,
        "max_seats": seats,
        "friends_only": setup.get("friends_only") is True and host_id is not None and not practice,
        "practice": practice,
        "allow_watch": setup.get("allow_watch") is not False,
        "hide_decks": setup.get("hide_decks") is True and not practice,
        "rated": setup.get("rated") is not False,
        "teams": teams,
        "host": host_id,
        "rules": deck_rules(setup),
    }


class ActionError(Exception):
    """Ação inválida: o consumer devolve o código ao cliente e nada muda."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def valid_code(code: str) -> bool:
    return bool(CODE_RE.match(code))


def new_table(code: str, dealt: list | None = None, setup: dict | None = None) -> dict:
    """`dealt`: decks de um sorteio ("Jogar agora"), para cada jogador pegar o seu. `setup`: table_setup()."""
    return {
        **(setup or table_setup(None, None)),
        "code": code,
        "next_id": 1,
        "seq": 0,
        "seats": {},
        "log": [],
        "dealt": dealt or [],
        "turn": {"player": None, "number": 0},  # de quem é o turno (user_id) e o número do turno
        "result": None,  # partida encerrada: {"winner": user_id | None, "winner_name", "by", "turn"}
        "planechase": None,  # deck de planos da mesa: {"deck": [...], "current": carta, "rolls": {...}}
        "stack": [],  # pilha: [{"sid", "uid", "card" | None, "name", "image", "text"}], o topo no fim
    }


def new_seat(user_id: int, name: str, number: int) -> dict:
    return {
        "user_id": user_id,
        "name": name,
        "seat": number,
        "life": STARTING_LIFE,
        "poison": 0,
        "cmd_damage": {},  # dano de comandante recebido, por user_id de quem causou
        "tax": {},  # imposto de comandante: vezes que cada comandante foi conjurado
        # Mana em aberto: sobe ao virar um terreno (ou outra fonte de mana) e desce ao desvirar;
        # o jogador tira à mão o que gasta. Esvazia quando o turno passa.
        "mana": {},  # por cor (MANA_COLORS): {"G": 2, "C": 1}
        "deck": None,
        "cards": {},
        "zones": empty_zones(),
        # Começo da partida (mão inicial e mulligan) até o jogador passar o primeiro turno
        "opening": True,
        "ach": new_ach(),
    }


def new_ach() -> dict:
    """
    O que a partida precisa lembrar para as conquistas (achievements/catalog.py): se deu mulligan,
    a menor vida, quantos turnos jogou, em quantos comprou carta no próprio turno (Upkeeper) e a
    sequência de 1 no d20 (Snake Eyes). Volta ao zero com deck novo, recomeço ou partida nova.
    """
    return {"mulligan": False, "low": None, "turns": 0, "upkeeps": 0, "upkeep_turn": 0, "ones": 0}


def _ach(seat: dict) -> dict:
    if not isinstance(seat.get("ach"), dict):
        seat["ach"] = new_ach()  # mesa salva antes das conquistas
    return seat["ach"]


def empty_zones() -> dict:
    return {z: [] for z in ZONES}


class Table:
    """Envolve o dicionário da mesa com as ações. `online` (conexões abertas) não é salvo."""

    def __init__(self, data: dict):
        self.data = data
        self.online: dict[int, int] = {}
        # Conexões abertas de cada jogador, da mais antiga para a mais nova (canal do Channels)
        self.conns: dict[int, list[str]] = {}
        self._shaken: dict[int, float] = {}  # última sacudida de cada jogador (não é salvo)
        self._sounded: dict[int, float] = {}  # último som do soundboard de cada jogador (não é salvo)
        # Desfazer (só na memória): pilha de cada jogador e o pedido aberto, se houver
        self._undo: dict[int, list[dict]] = {}
        self.undo_request: dict | None = None
        # Pedidos de controle abertos (só na memória): id da carta → quem pediu, quem responde, quando
        self.control_requests: dict[str, dict] = {}
        # Pedidos de carta do grimório de outro jogador (só na memória): quem pediu → o pedido
        self.library_requests: dict[int, dict] = {}
        # Cochichos (mensagem privada entre dois jogadores): só na memória, não vão para o registro, o
        # rever nem o banco; cada um vê os que mandou e os que recebeu
        self.whispers: list[dict] = []
        self.whisper_seq = 0
        # Espectadores conectados (só na memória): id → [nome, conexões]
        self.spectators: dict[int, list] = {}
        # Parte comum da visão, montada uma vez por atualização enviada (ver view)
        self.gen = 0
        self._share: dict | None = None
        self._share_gen: int | None = None
        # Histórico da partida: (id do registro no log, o registro, a mesa comprimida logo depois dele)
        self._checkpoints: list[tuple[int, dict, bytes]] = []
        # Conquistas (só na memória): as que cada conta já tem (carregadas ao sentar) e desde quando
        # cada espectador está assistindo. As feitas na partida ficam em data["ach_pending"]
        self.earned: dict[int, set[str]] = {}
        # Partida confirmada, gravando o resultado no banco antes de fechar (só na memória): a mesa
        # já mostrou o resultado para todos e não aceita mais ações
        self.finishing = False
        self._watch_since: dict[int, float] = {}
        # Treino com a IA: quando ela chamou o servidor pela última vez (online na mesa; não é salvo)
        self.pilot_seen = 0.0
        # Turnos já fechados (para rever): fora do estado, que é regravado a cada poucos segundos;
        # vão para o banco à parte, uma vez cada (TableReplayTurn). `turns_dirty`: o primeiro que
        # ainda não foi gravado (None: todos gravados). Mesa de versão anterior: "replay" no estado
        self.turns: list[dict] = data.pop("replay", None) or []
        self.turns_dirty: int | None = None if data.pop("replay_stored", False) or not self.turns else 0
        # Mesas salvas por versões anteriores: completa os campos novos
        data.setdefault("dealt", [])
        data.setdefault("turn", {"player": None, "number": 0})
        data.setdefault("result", None)
        data.setdefault("planechase", None)
        data.setdefault("stack", [])
        data.setdefault("seq", len(data["log"]))
        for seat in data["seats"].values():
            for key, default in (("poison", 0), ("cmd_damage", {}), ("tax", {}), ("mana", {})):
                seat.setdefault(key, default)
            for z in ZONES:  # zonas novas (as cartas reveladas do topo)
                seat["zones"].setdefault(z, [])
            if isinstance(seat["mana"], int):  # versão que só contava o total
                seat["mana"] = {"A": seat["mana"]} if seat["mana"] else {}
            seat.setdefault("opening", data["turn"]["number"] == 0)
            if seat["zones"]["command"]:
                seat["zones"]["battlefield"].extend(_commanders_on_field(seat["zones"]["command"], seat["cards"]))
                seat["zones"]["command"] = []
            for item in seat["zones"]["battlefield"]:
                item.setdefault("counters", {})
                item.setdefault("stats", None)
            if not seat.get("cmd_zone"):
                # Antes da zona do comandante: comandantes que ainda estão no canto de cima vão para ela
                seat["cmd_zone"] = True
                for item in seat["zones"]["battlefield"]:
                    card = seat["cards"].get(item["id"]) or {}
                    if card.get("commander") and item["y"] == 0.0 and (item["x"] >= 0.8 or item["x"] == 0.0):
                        item["slot"] = self._cmd_slot(seat)
                        item["x"] = CMD_X
        data.setdefault("changed_at", time.time())

    # ---- inatividade ---------------------------------------------------------------------

    def mark_changed(self) -> None:
        """Alguém mexeu na mesa: o prazo de 10 minutos recomeça (relógio de parede, sobrevive a reinícios)."""
        self.data["changed_at"] = time.time()

    def idle_left(self, now: float | None = None) -> int:
        """Segundos até a mesa ser fechada por inatividade."""
        now = now if now is not None else time.time()
        return max(0, int(IDLE_CLOSE - (now - self.data["changed_at"])))

    def expired(self, now: float | None = None) -> bool:
        return self.data.get("closed", False) or self.idle_left(now) <= 0

    # ---- consulta ------------------------------------------------------------------------

    @property
    def code(self) -> str:
        return self.data["code"]

    def seat_of(self, user_id: int) -> dict | None:
        return self.data["seats"].get(str(user_id))

    def is_online(self) -> bool:
        return any(self.online.values())

    # ---- treino (um contra um contra você mesmo) ---------------------------------------------

    @property
    def practice(self) -> bool:
        return bool(self.data.get("practice"))

    @property
    def practice_ghost(self) -> int | None:
        """Id do segundo lugar do treino (o negativo do id de quem abriu: não é uma conta)."""
        host = self.data.get("host")
        return -host if self.practice and isinstance(host, int) else None

    @property
    def pilot(self) -> dict | None:
        """
        IA de quem abriu a mesa (pilot/), jogando pela chave dela: `{"owner", "name", "hold"}`.
        No treino, ela joga o segundo lugar (quem abriu deixa de ver e de mexer nele, como um
        oponente de verdade); numa mesa casual, ela ocupa um lugar vazio (add_ai). O lugar dela é
        sempre o negativo do id do dono (ai_seat). `hold`: id de quem apertou Alerta (ou None).
        """
        pilot = self.data.get("pilot")
        return pilot if isinstance(pilot, dict) else None

    @property
    def ai_seat(self) -> int | None:
        """Id do lugar da IA (o negativo do id do dono), ou None sem IA."""
        pilot = self.pilot
        return -pilot["owner"] if pilot is not None else None

    @property
    def unrecorded(self) -> bool:
        """
        A partida não conta para nada (ranking, rating, conquistas, horas jogadas, rever, torneio):
        treino, ou mesa em que uma IA já sentou (`ai_game`, fica marcado mesmo se ela sair).
        """
        return self.practice or bool(self.data.get("ai_game"))

    def humans(self) -> list[dict]:
        """Lugares de pessoas (sem o segundo lugar do treino e sem a IA)."""
        return [s for s in self.data["seats"].values() if s["user_id"] > 0]

    def add_ai(self, user_id: int, name: str) -> dict:
        """
        Mesa casual: quem abriu põe a própria IA num lugar vazio, antes do primeiro turno. A mesa
        deixa de contar para tudo (unrecorded). Fora: treino (lá é set_pilot), torneio, sala
        online, draft, pré-release e Two-Headed Giant.
        """
        seat = self._require(user_id)
        if self.practice or self.data.get("host") != user_id:
            raise ActionError("ai_host_only")
        if self.data.get("tournament") or self.data.get("dealt") or self.teams:
            raise ActionError("ai_not_here")
        if self.pilot is not None:
            raise ActionError("ai_already")
        if self.started or self.data["turn"]["number"]:
            raise ActionError("already_started")
        taken = {s["seat"] for s in self.data["seats"].values()}
        free = [n for n in range(1, self.max_seats + 1) if n not in taken]
        if not free:
            raise ActionError("table_full")
        bot = self.data["seats"][str(-user_id)] = new_seat(-user_id, name[:30], free[0])
        bot["ai_of"] = seat["name"]
        self.data["pilot"] = {"owner": user_id, "name": name, "hold": None}
        self.data["ai_game"] = True
        self.pilot_seen = 0.0
        self._log(bot, "joined")
        self.mark_changed()
        return bot

    def remove_ai(self, user_id: int) -> None:
        """Mesa casual: o dono tira a IA (o lugar dela fica livre, como quem sai da mesa)."""
        pilot = self.pilot
        if self.practice or pilot is None or pilot["owner"] != user_id:
            raise ActionError("ai_host_only")
        if self.seat_of(-user_id) is not None:
            self.abandon(-user_id)
        self.data.pop("pilot", None)
        self.mark_changed()

    def mates(self, user_id: int) -> set[int]:
        """Lugares que esta conta controla: no treino, os dois (com a IA, só o seu); senão, só o dela."""
        ghost = self.practice_ghost
        if ghost is not None and user_id in (ghost, -ghost) and self.pilot is None:
            return {ghost, -ghost}
        return {user_id}

    def set_pilot(self, user_id: int, name: str | None) -> None:
        """
        Treino: entrega o segundo lugar à IA de quem abriu (`name`, o nome dela) ou pega de volta
        (None). Só quem abriu a mesa, com o segundo lugar já sentado.
        """
        ghost = self.practice_ghost
        if ghost is None or user_id != -ghost:
            raise ActionError("not_practice")
        seat, host = self.seat_of(ghost), self.seat_of(user_id)
        if seat is None or host is None:
            raise ActionError("not_practice")
        if name:
            self.data["pilot"] = {"owner": user_id, "name": name, "hold": None}
            seat["name"] = name[:30]
        else:
            self.data.pop("pilot", None)
            seat["name"] = f"{host['name']} (2)"
        self.pilot_seen = 0.0

    def pilot_online(self, now: float | None = None) -> bool:
        """A IA chamou o servidor há pouco (ela espera em ciclos de poucos segundos)."""
        return (now if now is not None else time.time()) - self.pilot_seen < PILOT_ONLINE

    def add_practice_seat(self, host_id: int) -> None:
        """Quem abriu o treino sentou: o segundo lugar, controlado por ele, aparece ao lado."""
        ghost = self.practice_ghost
        host = self.seat_of(host_id)
        if ghost is None or ghost != -host_id or host is None or self.seat_of(ghost) is not None:
            return
        taken = {s["seat"] for s in self.data["seats"].values()}
        number = next(n for n in range(1, MAX_SEATS + 1) if n not in taken)
        seat = self.data["seats"][str(ghost)] = new_seat(ghost, f"{host['name']} (2)", number)
        for field in ("avatar", "supporter", "founder", "sleeve", "playmat", "sleeve_image", "foil", "frame", "deck_playmats"):
            if host.get(field):
                seat[field] = host[field]
        self.mark_changed()

    # ---- duplas (Two-Headed Giant) e quem saiu da partida ----------------------------------

    @property
    def teams(self) -> bool:
        return bool(self.data.get("teams"))

    def units(self) -> list[list[dict]]:
        """
        Os lados da partida, na ordem das cadeiras: no Two-Headed Giant, as duplas; na mesa de um
        torneio 2x2, as duplas do torneio; senão, cada jogador sozinho. Quem desiste sai com o lado
        inteiro, e o turno anda de lado em lado.
        """
        seats = sorted(self.data["seats"].values(), key=lambda s: s["seat"])
        groups: dict = {}
        tour_teams = (self.data.get("tournament") or {}).get("teams") or ()
        for s in seats:
            if self.teams:
                key = ("team", s.get("team") or 1)
            else:
                key = next((("tour", i) for i, team in enumerate(tour_teams) if s["user_id"] in team), ("solo", s["user_id"]))
            groups.setdefault(key, []).append(s)
        return list(groups.values())

    def unit_of(self, seat: dict) -> list[dict]:
        return next((u for u in self.units() if seat in u), [seat])

    def set_team(self, user_id: int, team) -> None:
        """Two-Headed Giant: troca de dupla antes do primeiro turno (cabem dois em cada)."""
        seat = self._require(user_id)
        if not self.teams or team not in (1, 2) or isinstance(team, bool):
            raise ActionError("bad_team")
        if self.data["turn"]["number"]:
            raise ActionError("already_started")
        if seat.get("team") == team:
            return
        if sum(1 for s in self.data["seats"].values() if s.get("team") == team) >= 2:
            raise ActionError("team_full")
        seat["team"] = team
        self._log(seat, "team", n=team)

    def lives(self) -> dict[int, tuple[int, int]]:
        """Vida e veneno de cada lugar (antes de uma ação, para sync_teams)."""
        return {s["user_id"]: (s["life"], s["poison"]) for s in self.data["seats"].values()}

    def sync_teams(self, before: dict[int, tuple[int, int]], adopt: int | None = None) -> None:
        """
        Two-Headed Giant: a dupla divide a vida e o veneno. Depois de cada ação, o que mudou num dos
        lugares vai para o outro (mudou nos dois e ficou igual, como numa partida nova: fica). `adopt`:
        o lugar que acabou de carregar um deck ou recomeçar no meio da partida pega a vida da dupla.
        """
        if not self.teams:
            return
        for unit in self.units():
            if len(unit) < 2:
                continue
            for idx, key in ((0, "life"), (1, "poison")):
                if adopt is not None:
                    other = next((s for s in unit if s["user_id"] != adopt and s.get("deck")), None)
                    mine = next((s for s in unit if s["user_id"] == adopt), None)
                    if other and mine and self.data["turn"]["number"]:
                        mine[key] = other[key]
                    continue
                if len({s[key] for s in unit}) == 1:
                    continue
                old = [before.get(s["user_id"], (s["life"], s["poison"]))[idx] for s in unit]
                base = old[0] if len(set(old)) == 1 else min(old)
                value = base + sum(s[key] - o for s, o in zip(unit, old))
                limit = (-LIFE_LIMIT, LIFE_LIMIT) if key == "life" else (0, 99)
                for s in unit:
                    s[key] = max(limit[0], min(limit[1], value))

    def players_left(self) -> list[list[dict]]:
        """Lados ainda na partida (com deck e sem ter desistido)."""
        return [u for u in self.units() if any(s.get("deck") for s in u) and not all(s.get("out") for s in u)]

    def concede(self, user_id: int) -> int | None:
        """
        Desistir (ou "fui eliminado"): o lado do jogador sai da partida e fica com a colocação de
        quantos lados ainda estavam jogando (numa mesa de 4, o primeiro a sair é o 4º). Os turnos
        dele são pulados; se a vez era dele, passa ao próximo. Sobrou um lado só: a partida acabou,
        e devolve o id do vencedor (alguém desse lado) para encerrar sem pedir confirmação, já que
        quem perdeu é que avisou. Senão, None.
        """
        seat = self._require(user_id)
        if not self.data["turn"]["number"] or self.data["result"] is not None:
            raise ActionError("not_started")
        if seat.get("out") or not seat.get("deck"):
            raise ActionError("already_out")
        left = self.players_left()
        unit = self.unit_of(seat)
        place = len(left)
        for s in unit:
            s["out"] = {"place": place, "turn": self.data["turn"]["number"]}
            s.pop("afk", None)
        self._log(seat, "concede", n=place, target=", ".join(s["name"] for s in unit if s is not seat) or None)
        rest = self.players_left()
        active = self.data["turn"]["player"]
        if len(rest) == 1:
            return rest[0][0]["user_id"]
        if active is not None and any(s["user_id"] == active for s in unit) and rest:
            self._start_turn(seat, self._next_in_ring(self.seat_of(active)), active)
        return None

    def _next_in_ring(self, current: dict) -> dict:
        """Quem joga depois de `current`: o próximo lado na roda das cadeiras, pulando ausentes e quem saiu."""
        units = self.units()
        unit = self.unit_of(current)
        idx = units.index(unit) if unit in units else 0
        ring = units[idx + 1 :] + units[: idx + 1]
        playing = [u for u in ring if not all(s.get("out") for s in u)] or ring

        def first(u):
            return next((s for s in u if not s.get("out") and not s.get("afk")), None)

        for u in playing:
            if (s := first(u)) is not None:
                return s
        u = playing[0]
        return next((s for s in u if not s.get("out")), u[0])

    def placings(self, winner_id: int | None) -> dict[int, int]:
        """Colocação de cada um no fim: o lado vencedor em 1º, quem desistiu na posição em que saiu."""
        places: dict[int, int] = {}
        winner = self.seat_of(winner_id) if winner_id is not None else None
        for s in self.data["seats"].values():
            if s.get("out"):
                places[s["user_id"]] = s["out"]["place"]
        if winner is not None:
            for s in self.unit_of(winner):
                places[s["user_id"]] = 1
        return places

    def online_count(self, user_id: int) -> int:
        """
        Conexões abertas do lugar (o segundo lugar do treino está online com quem o controla; o da
        IA, se ela chamou o servidor há pouco).
        """
        if self.pilot is not None and user_id == self.ai_seat:
            return 1 if self.pilot_online() else 0
        ghost = self.practice_ghost
        if ghost is not None and user_id == ghost:
            user_id = -ghost
        return self.online.get(user_id, 0)

    def _require(self, user_id: int) -> dict:
        seat = self.seat_of(user_id)
        if seat is None:
            raise ActionError("not_seated")
        return seat

    def _find(self, seat: dict, card_id: str) -> tuple[str, int]:
        """Zona e posição de uma carta do jogador. Levanta ActionError se não for dele."""
        if card_id not in seat["cards"]:
            raise ActionError("not_your_card")
        for zone, items in seat["zones"].items():
            for i, item in enumerate(items):
                if (item["id"] if zone == "battlefield" else item) == card_id:
                    return zone, i
        raise ActionError("card_missing")

    def _owner_of(self, card_id: str) -> dict | None:
        return next((s for s in self.data["seats"].values() if card_id in s["cards"]), None)

    def _on_field(self, card_id: str) -> tuple[dict, dict]:
        """
        Carta no campo de qualquer jogador: (dono, item). Ações no campo valem para qualquer
        carta, sua ou de um oponente, como numa mesa de verdade; o log diz quem fez.
        """
        owner = self._owner_of(card_id) if isinstance(card_id, str) else None
        if owner is not None:
            for item in owner["zones"]["battlefield"]:
                if item["id"] == card_id:
                    return owner, item
        raise ActionError("not_on_battlefield")

    def _controlled(self, user_id: int, card_id: str) -> tuple[dict, dict]:
        """
        Carta no campo que esta conta controla: (dono, item). Força/resistência e marcadores
        só mudam pela mão de quem controla a carta (o oponente não mexe nos números da sua).
        """
        owner, item = self._on_field(card_id)
        if (item.get("controller") or owner["user_id"]) != user_id:
            raise ActionError("not_controller")
        return owner, item

    def _field_log(self, seat: dict, kind: str, owner: dict, item: dict, **extra) -> None:
        """Registro de uma ação numa carta do campo: o nome some se ela está virada para baixo."""
        name = None if item.get("face_down") else owner["cards"][item["id"]]["name"]
        mine = owner is seat
        if name:
            extra.setdefault("ref", item["id"])  # o chat liga o nome à carta (prévia e destaque na mesa)
        self._log(seat, kind, card=name, owner=None if mine else owner["name"], **extra)

    def _release_control(self, user_id: int) -> None:
        """Cartas de outros jogadores controladas por esta conta voltam ao dono."""
        for s in self.data["seats"].values():
            for item in s["zones"]["battlefield"]:
                if item.get("controller") == user_id:
                    item["controller"] = None
                    item.pop("eyes", None)

    def _detach_from(self, host: dict) -> None:
        """A carta saiu do campo: o que estava preso nela fica solto no mesmo lugar."""
        for s in self.data["seats"].values():
            for item in s["zones"]["battlefield"]:
                if item.get("attached_to") == host["id"]:
                    item["attached_to"] = None
                    item["x"], item["y"] = host["x"], host["y"]

    def _log(self, seat: dict, kind: str, **extra) -> None:
        self.data["seq"] += 1
        entry = {"id": self.data["seq"], "kind": kind, "who": seat["name"], "seat": seat["seat"], **extra}
        log = self.data["log"]
        log.append(entry)
        del log[:-LOG_SIZE]
        if kind not in REPLAY_SKIP and self.data["turn"]["number"]:
            events = self.data.setdefault("replay_events", [])
            if len(events) < REPLAY_TURN_EVENTS:
                events.append({k: v for k, v in entry.items() if k != "id"})

    def _card_name(self, seat: dict, card_id: str) -> str:
        return seat["cards"][card_id]["name"]

    # ---- jogadores -----------------------------------------------------------------------

    @property
    def max_seats(self) -> int:
        return self.data.get("max_seats") or DEFAULT_SEATS

    @property
    def started(self) -> bool:
        """Passou o primeiro turno: ninguém mais senta (só assiste) até uma partida nova."""
        return self.data["turn"]["number"] > 0 and self.data["result"] is None

    @property
    def decks_hidden(self) -> bool:
        """
        Mesa com "esconder os decks" antes do primeiro turno: cada um só vê o próprio deck. Mesa de
        sorteio não esconde (a lista do sorteio já mostra quem pegou o quê).
        """
        return bool(self.data.get("hide_decks")) and self.data["turn"]["number"] == 0 and not self.data["dealt"]

    def hides_deck(self, seat: dict, viewer_id: int | None) -> bool:
        """Este lugar está com o deck escondido para quem olha (jogador de outro lugar ou espectador)."""
        return self.decks_hidden and bool(seat.get("deck")) and seat["user_id"] not in self.mates(viewer_id)

    def join(self, user_id: int, name: str, avatar: str | None = None, cosmetics: dict | None = None) -> dict:
        seats = self.data["seats"]
        seat = seats.get(str(user_id))
        if seat is None:
            taken = {s["seat"] for s in seats.values()}
            free = [n for n in range(1, self.max_seats + 1) if n not in taken]
            if not free:
                raise TableFull
            if self.started:
                raise GameStarted
            seat = seats[str(user_id)] = new_seat(user_id, name, free[0])
            if self.teams:
                # Two-Headed Giant: entra na dupla com menos gente (empate: a 1)
                sizes = {t: sum(1 for s in seats.values() if s.get("team") == t) for t in (1, 2)}
                seat["team"] = 1 if sizes[1] <= sizes[2] else 2
            self._log(seat, "joined")
            self.mark_changed()
        elif name and seat["name"] != name:
            seat["name"] = name  # trocou o nome de usuário: a mesa mostra o novo ao voltar
            self.mark_changed()
        if (avatar or "") != (seat.get("avatar") or ""):
            seat["avatar"] = avatar or ""  # trocou (ou tirou) a foto: idem
            self.mark_changed()
        # Enfeites de apoiador (accounts/supporter.py): atualizam a cada vez que a pessoa entra
        for field in ("supporter", "founder", "sleeve", "playmat", "sleeve_image", "foil", "frame"):
            empty = False if field in _FLAG_PERKS else ""
            value = (cosmetics or {}).get(field) or empty
            if value != (seat.get(field) or empty):
                seat[field] = value
                self.mark_changed()
        # Fundador: fundo de cada deck montado (só os dele); some quando o apoio vence
        deck_mats = dict((cosmetics or {}).get("deck_playmats") or {})
        if deck_mats != (seat.get("deck_playmats") or {}):
            if deck_mats:
                seat["deck_playmats"] = deck_mats
            else:
                seat.pop("deck_playmats", None)
            self.mark_changed()
        self.online[user_id] = self.online.get(user_id, 0) + 1
        return seat

    # ---- espectadores (mesa cheia: quem chega pode assistir) ---------------------------------

    def watch(self, user_id: int, name: str) -> None:
        """Entra como espectador: vê o campo de todos, sem as mãos, e não mexe em nada."""
        names = self.spectators.setdefault(user_id, [name, 0])
        names[1] += 1
        self._watch_since.setdefault(user_id, time.time())

    def unwatch(self, user_id: int) -> float:
        """Saiu (uma conexão). Devolve quantos segundos assistiu, quando fechou a última aba (Voyeur)."""
        entry = self.spectators.get(user_id)
        if entry:
            entry[1] -= 1
            if entry[1] <= 0:
                del self.spectators[user_id]
                since = self._watch_since.pop(user_id, None)
                return max(0.0, time.time() - since) if since else 0.0
        return 0.0

    def leave(self, user_id: int) -> None:
        if user_id in self.online:
            self.online[user_id] = max(0, self.online[user_id] - 1)
        # Quem saiu não precisa mais aprovar o desfazer pendente
        req = self.undo_request
        if req and not self.online.get(user_id) and user_id in req["needed"]:
            req["needed"].remove(user_id)
            self._finish_undo_if_ready()

    def abandon(self, user_id: int) -> None:
        """
        Sai da mesa de vez: o lugar fica livre e as cartas do jogador somem. (Fechar a aba só
        desconecta; o lugar continua guardado.) Cartas de outros que ele controlava voltam ao dono,
        o que estava preso nas cartas dele fica solto e, se o turno era dele, passa ao próximo.
        """
        seat = self._require(user_id)
        seats = sorted(self.data["seats"].values(), key=lambda s: s["seat"])
        turn = self.data["turn"]
        if turn["player"] == user_id:
            ring = [s for s in seats if s["seat"] > seat["seat"]] + [s for s in seats if s["seat"] < seat["seat"]]
            nxt = next((s for s in ring if not s.get("afk")), ring[0] if ring else None)
            turn["player"] = nxt["user_id"] if nxt else None
            if nxt:
                turn["number"] += 1
        self._release_control(user_id)
        self._split_cards(seat)
        self._unstack(seat, drop=True)
        for item in seat["zones"]["battlefield"]:
            self._detach_from(item)
        key = str(user_id)
        for other in self.data["seats"].values():
            other["cmd_damage"].pop(key, None)
            if user_id in (other.get("hand_shown") or ()):
                other["hand_shown"] = [u for u in other["hand_shown"] if u != user_id]
        del self.data["seats"][key]
        self._log(seat, "abandoned")
        # Desfazer: some a pilha dele e as ações de outros que mexeram no lugar dele
        self._undo.pop(user_id, None)
        for uid, stack in self._undo.items():
            self._undo[uid] = [e for e in stack if f"seat:{key}" not in e["changed"]]
        req = self.undo_request
        if req:
            if req["by"] == user_id:
                self.undo_request = None
            elif user_id in req["needed"]:
                req["needed"].remove(user_id)
                self._finish_undo_if_ready()
        self._prune_control()
        if self.data.get("created_by") == user_id:
            self.data["created_by"] = None  # não conta mais no limite de mesas abertas dele

    # ---- ações ---------------------------------------------------------------------------

    def load_deck(self, user_id: int, deck: dict, rows: list[dict]) -> None:
        """
        Troca o deck do jogador. `rows`: [{"name", "image", "back", "quantity", "is_commander"}].
        Comandantes já entram no campo, na zona deles (à esquerda); o resto é embaralhado no grimório.
        """
        seat = self._require(user_id)
        if sum(row["quantity"] for row in rows) > MAX_DECK_CARDS:
            raise ActionError("deck_too_big")  # cada cópia ocupa memória do servidor
        self._split_cards(seat)
        self._unstack(seat, drop=True)  # as cartas dele na pilha são do deck que está saindo
        cards, zones, commanders = {}, empty_zones(), []
        for row in rows:
            for _ in range(row["quantity"]):
                cid = self._new_id()
                cards[cid] = _deck_card(row)
                (commanders if row["is_commander"] else zones["library"]).append(cid)
        _random.shuffle(zones["library"])
        zones["battlefield"] = _commanders_on_field(commanders, cards)
        # Deck de draft clássico começa com 20 de vida (e volta a 20 a cada partida nova)
        life = deck.get("life") if isinstance(deck.get("life"), int) else STARTING_LIFE
        if self.teams:
            life = TEAM_LIFE
        seat.update(
            cards=cards, zones=zones, deck=deck, life=life, start_life=life, poison=0, cmd_damage={}, tax={}, mana={}, opening=True,
            hand_shown=[], hand_spectators=False, cmd_zone=True, ach=new_ach(), attractions=[], marks={},
        )
        self._release_control(user_id)
        self._log(seat, "deck", deck=deck["name"], n=len(cards))

    def draw(self, user_id: int, n: int = 1) -> None:
        seat = self._require(user_id)
        if not 1 <= n <= 20:
            raise ActionError("bad_amount")
        library, hand = seat["zones"]["library"], seat["zones"]["hand"]
        drawn = library[:n]
        if not drawn:
            raise ActionError("library_empty")
        del library[: len(drawn)]
        hand.extend(drawn)
        seat["last_draw"] = drawn[-1]
        turn = self.data["turn"]
        ach = _ach(seat)
        if turn["player"] == user_id and turn["number"] and ach["upkeep_turn"] != turn["number"]:
            ach["upkeep_turn"] = turn["number"]  # Upkeeper: um por turno, a primeira compra do seu turno
            ach["upkeeps"] += 1
        self._log(seat, "draw", n=len(drawn))

    # ---- grimório (menu do deck) ---------------------------------------------------------

    def draw_to(self, user_id: int, n: int, to: str, bottom: bool = False) -> None:
        """
        N cartas do topo (ou do fundo) do grimório direto para outra zona: cemitério (moer), exílio,
        pilha virada, mão, ou o campo (virada para cima ou para baixo).
        """
        seat = self._require(user_id)
        if not isinstance(n, int) or not 1 <= n <= 20 or to not in DRAW_TO:
            raise ActionError("bad_amount")
        library = seat["zones"]["library"]
        if not library:
            raise ActionError("library_empty")
        taken = library[-n:][::-1] if bottom else library[:n]
        if bottom:
            del library[len(library) - len(taken) :]
        else:
            del library[: len(taken)]
        for cid in taken:
            if to.startswith("battlefield"):
                card = seat["cards"][cid]
                # Num espaço livre do campo, sem cair em cima das que já estão lá
                x, y = self._free_spot(seat["user_id"], card if to == "battlefield" else None)
                item = _field_item(cid, x, y, card)
                if to == "battlefield_down":
                    item.update(face_down=True, stats={"p": 2, "t": 2}, counters={})
                seat["zones"]["battlefield"].append(item)
            else:
                seat["zones"][to].append(cid)
        if to == "hand":
            seat["last_draw"] = taken[-1]
        public = to in ("graveyard", "exile", "battlefield")
        self._log(
            seat,
            "draw_to",
            n=len(taken),
            to=to,
            position="bottom" if bottom else "top",
            text=", ".join(seat["cards"][c]["name"] for c in taken) if public else None,
        )

    def reveal_top(self, user_id: int, n: int) -> None:
        """Mostra para todos as N cartas do topo do grimório (elas continuam lá, na mesma ordem)."""
        seat = self._require(user_id)
        if not isinstance(n, int) or not 1 <= n <= 20:
            raise ActionError("bad_amount")
        top = seat["zones"]["library"][:n]
        if not top:
            raise ActionError("library_empty")
        cards = [{"name": seat["cards"][c]["name"], "image": seat["cards"][c]["image"]} for c in top]
        self._log(seat, "reveal", cards=cards, n=len(cards), frm="library", card=cards[0]["name"], image=cards[0]["image"])

    def toggle_top_revealed(self, user_id: int) -> None:
        """Deixa a carta do topo do grimório sempre virada para cima (todos veem qual é)."""
        seat = self._require(user_id)
        seat["top_revealed"] = not seat.get("top_revealed")
        self._log(seat, "top_revealed" if seat["top_revealed"] else "top_hidden")

    def reveal_last_draw(self, user_id: int) -> None:
        """Revela a última carta comprada, se ela ainda está na mão."""
        seat = self._require(user_id)
        cid = seat.get("last_draw")
        if not cid or cid not in seat["zones"]["hand"]:
            raise ActionError("no_last_draw")
        self.reveal(user_id, cid)

    def scoop(self, user_id: int) -> None:
        """Recolher (desistir): todas as suas cartas voltam ao grimório embaralhado; fichas somem."""
        seat = self._require(user_id)
        if not seat["deck"]:
            raise ActionError("no_deck")
        self._split_cards(seat)
        self._unstack(seat)
        for item in seat["zones"]["battlefield"]:
            self._detach_from(item)
        ids = [i["id"] if isinstance(i, dict) else i for items in seat["zones"].values() for i in items]
        for cid in [c for c in ids if seat["cards"][c].get("token")]:
            del seat["cards"][cid]
        zones = empty_zones()
        zones["library"] = [c for c in ids if c in seat["cards"] and not seat["cards"][c].get("attraction")]
        _random.shuffle(zones["library"])
        seat["zones"] = zones
        _back_to_attractions(seat, [c for c in ids if c in seat["cards"] and seat["cards"][c].get("attraction")])
        self._release_control(user_id)
        self._log(seat, "scoop")

    def move(
        self,
        user_id: int,
        card_id: str,
        to: str,
        x=None,
        y=None,
        position: str = "top",
        log: bool = True,
        slot: bool = False,
        down: bool = False,
    ) -> str | None:
        """
        Move uma carta. Da mão, do grimório e das pilhas só o dono mexe; do campo qualquer jogador
        manda para as zonas do dono (destruir, exilar, devolver à mão...). Arrastar no campo é de
        quem controla a carta. `slot`: comandante solto na zona do comandante (sem ponto, ele
        também volta para lá). `down`: entra no campo já virada para baixo (soltar com Alt).
        """
        actor = self._require(user_id)
        if to not in ZONES:
            raise ActionError("bad_zone")
        seat = self._owner_of(card_id) if isinstance(card_id, str) else None
        if seat is None:
            raise ActionError("not_your_card")
        frm, idx = self._find(seat, card_id)
        lent = frm == "exile" and (seat.get("lent") or {}).get(card_id) == user_id
        if frm != "battlefield" and seat is not actor and not lent:
            raise ActionError("not_your_card")
        if lent and seat is not actor and to != "battlefield":
            raise ActionError("not_your_card")  # carta emprestada: quem pediu só pode jogá-la
        zones = seat["zones"]
        if frm == "battlefield" and to == "battlefield":
            # Só reposiciona no campo (arrastar a carta); arrastar uma carta presa solta ela
            item = zones["battlefield"][idx]
            if user_id not in (seat["user_id"], item.get("controller")):
                raise ActionError("not_your_card")
            if item.get("locked"):
                raise ActionError("locked")
            item["attached_to"] = None
            if slot and seat["cards"][card_id].get("commander") and item.get("controller") in (None, seat["user_id"]):
                item["slot"] = self._cmd_slot(seat, skip=item) if item.get("slot") is None else item["slot"]
                item["x"], item["y"] = CMD_X, 0.0
                return
            item.pop("slot", None)
            item["x"], item["y"] = _clamp01(x, item["x"]), _clamp01(y, item["y"])
            return
        left = zones[frm].pop(idx)
        if seat.get("lent"):
            seat["lent"].pop(card_id, None)
        hidden = frm == "battlefield" and left.get("face_down")
        if frm == "battlefield":
            self._detach_from(left)
        card = seat["cards"][card_id]
        other = None if seat is actor else seat["name"]
        if card.get("token"):
            # Ficha que sai do campo deixa de existir
            del seat["cards"][card_id]
            if log:
                self._log(actor, "token_gone", card=card["name"], owner=other)
            return card["name"]
        down = down and to == "battlefield"
        if to == "battlefield":
            point = _is_num(x) and _is_num(y)
            if card.get("commander") and (slot or not point):
                # Comandante volta para a zona dele
                item = _field_item(card_id, CMD_X, 0.0, card)
                item["slot"] = self._cmd_slot(seat)
                zones["battlefield"].append(item)
            else:
                if not point:  # sem ponto escolhido (atalho, menu): um espaço livre
                    x, y = self._free_spot(actor["user_id"] if lent else seat["user_id"], card)
                item = _field_item(card_id, _clamp01(x, 0.5), _clamp01(y, 0.5), card)
                if lent:  # carta de outro que te emprestaram: entra no seu campo, sob o seu controle
                    item["controller"] = user_id
                if down:
                    item.update(_FACE_DOWN, stats={"p": 2, "t": 2}, counters={})
                zones["battlefield"].append(item)
                if frm == "hand" and _kind_of(card) == "land" and not down:
                    self._count_land(seat["user_id"])
        elif to == "library" and card.get("attraction"):
            # Atração não entra no grimório: volta para o mini-grimório de Atrações
            deck = seat.setdefault("attractions", [])
            if position == "bottom":
                deck.append(card_id)
            else:
                deck.insert(0, card_id)
        elif to == "library":
            if position == "bottom":
                zones["library"].append(card_id)
            else:
                zones["library"].insert(0, card_id)
        else:
            zones[to].append(card_id)
        # O nome só vai para o log se a carta saiu ou entrou numa zona que todos veem
        shown = self._pile(seat, frm[5:])["open"] if frm.startswith("pile:") else frm in PUBLIC_ZONES
        public = (shown and not hidden) or (to in PUBLIC_ZONES and not down)
        if not log:
            return self._card_name(seat, card_id) if public else None
        self._log(
            actor,
            "move",
            card=self._card_name(seat, card_id) if public else None,
            ref=card_id if public else None,
            frm="pile" if frm.startswith("pile:") else frm,
            to=to,
            position=position if to == "library" else None,
            owner=other,
            **({"down": True} if down else {}),
        )

    # ---- várias cartas de uma vez (seleção) ---------------------------------------------

    def _batch(self, cards, limit: int = MAX_BATCH) -> list[str]:
        if not isinstance(cards, list) or not 1 <= len(cards) <= limit:
            raise ActionError("bad_selection")
        return list(dict.fromkeys(str(c) for c in cards))

    def tap_many(self, user_id: int, cards, tapped: bool) -> None:
        """Vira (ou desvira) todas as cartas selecionadas do campo, de qualquer jogador."""
        seat = self._require(user_id)
        found = [self._on_field(c) for c in self._batch(cards)]
        for owner, item in found:
            if item["tapped"] != bool(tapped):
                item["tapped"] = bool(tapped)
                self._mana_from_tap(owner, item)
        items = [item for _, item in found]
        self._log(seat, "tap_many" if tapped else "untap_many", n=len(items))

    def move_many(self, user_id: int, cards, to: str, position: str = "top", shuffled: bool = False) -> None:
        """
        Manda as cartas selecionadas para uma zona (cada uma vai para a zona do dono). `shuffled`: no
        grimório, entram em ordem aleatória (ninguém fica sabendo a ordem, nem quem mandou).
        """
        seat = self._require(user_id)
        shuffled = bool(shuffled) and to == "library"
        ids = self._batch(cards, MAX_RANDOM_BATCH if shuffled else MAX_BATCH)
        if to not in ZONES or to == "battlefield":
            raise ActionError("bad_zone")
        for cid in ids:  # confere tudo antes de mexer: ou move todas, ou nenhuma
            owner = self._owner_of(cid)
            if owner is None:
                raise ActionError("not_your_card")
            frm, _ = self._find(owner, cid)
            if frm != "battlefield" and owner is not seat:
                raise ActionError("not_your_card")
        # O registro mostra os nomes na ordem da seleção, nunca na ordem sorteada
        order = _random.sample(ids, len(ids)) if shuffled else ids
        moved = {cid: self.move(user_id, cid, to, position=position, log=False) for cid in order}
        shown = [moved[cid] for cid in ids if moved[cid]]
        self._log(
            seat,
            "move_many",
            n=len(ids),
            to=to,
            position=position if to == "library" else None,
            **({"random": True} if shuffled else {}),
            text=", ".join(shown[:8]) + ("…" if len(shown) > 8 else "") if shown else None,
        )

    def place_many(self, user_id: int, places) -> None:
        """Reposiciona várias cartas do campo (arrastar um grupo selecionado). Sem registro no log."""
        self._require(user_id)
        if not isinstance(places, list) or not 1 <= len(places) <= MAX_BATCH:
            raise ActionError("bad_selection")
        for p in places:
            if isinstance(p, dict):
                self.move(user_id, str(p.get("card")), "battlefield", p.get("x"), p.get("y"))

    def tap(self, user_id: int, card_id: str) -> None:
        seat = self._require(user_id)
        owner, item = self._on_field(card_id)
        item["tapped"] = not item["tapped"]
        self._mana_from_tap(owner, item)
        self._field_log(seat, "tap" if item["tapped"] else "untap", owner, item)

    def untap_all(self, user_id: int) -> None:
        """Desvira tudo o que você controla (inclusive cartas de outros que estão com você)."""
        seat = self._require(user_id)
        for s in self.data["seats"].values():
            for item in s["zones"]["battlefield"]:
                if (item.get("controller") or s["user_id"]) == user_id and item["tapped"]:
                    item["tapped"] = False
                    self._mana_from_tap(s, item)
        self._log(seat, "untap_all")

    def _mana_from_tap(self, owner: dict, item: dict) -> None:
        """Carta do campo que acabou de virar (ou desvirar): soma (ou tira) a mana dela de quem a controla."""
        mana = _mana_value(owner["cards"].get(item["id"]), item)
        if not mana:
            return
        seat = self.seat_of(item.get("controller") or owner["user_id"]) or owner
        for color in mana:
            _add_mana(seat, color, 1 if item["tapped"] else -1)

    def change_mana(self, user_id: int, color, delta: int) -> None:
        """Ajuste à mão da mana em aberto de uma cor (gastou, ou ganhou de um feitiço). Sem registro no log."""
        seat = self._require(user_id)
        if color not in MANA_COLORS or not -MANA_LIMIT <= delta <= MANA_LIMIT:
            raise ActionError("bad_amount")
        _add_mana(seat, color, delta)

    def clear_mana(self, user_id: int) -> None:
        self._require(user_id)["mana"] = {}

    def shuffle(self, user_id: int) -> None:
        seat = self._require(user_id)
        _random.shuffle(seat["zones"]["library"])
        self._log(seat, "shuffle")

    def mulligan(self, user_id: int) -> None:
        """Mão volta para o grimório, embaralha e compra 7 de novo (o jogador devolve as do mulligan)."""
        seat = self._require(user_id)
        zones = seat["zones"]
        zones["library"].extend(zones["hand"])
        zones["hand"].clear()
        _random.shuffle(zones["library"])
        drawn = zones["library"][:HAND_SIZE]
        del zones["library"][: len(drawn)]
        zones["hand"].extend(drawn)
        _ach(seat)["mulligan"] = True  # Mulligan Survivor
        self._log(seat, "mulligan", n=len(drawn))

    def restart(self, user_id: int) -> None:
        """Recomeça a partida do jogador: tudo volta ao grimório (comandantes ao canto do campo) e a vida a 40."""
        seat = self._require(user_id)
        if not seat["deck"]:
            raise ActionError("no_deck")
        self._split_cards(seat)
        self._unstack(seat)
        _reset_seat(seat)
        self._release_control(user_id)
        self._log(seat, "restart")

    # ---- fim da partida: um jogador marca o vencedor, outro confirma -------------------------

    def _end_request(self) -> dict | None:
        """Pedido de fim de partida aberto (some sozinho depois de END_TIMEOUT sem resposta)."""
        req = self.data.get("end_request")
        if req and time.time() - req["at"] > END_TIMEOUT:
            self.data["end_request"] = req = None
        return req

    def request_end(self, user_id: int, winner_id: int | None, placings=None) -> None:
        """
        Encerrar a partida com um vencedor (ou sem, winner_id=None): vira um pedido que pelo menos
        um outro jogador sentado precisa confirmar (vote_end). Sozinho na mesa não dá. Mesa de
        torneio: precisa de vencedor; na liga, `placings` é a ordem de chegada de todos os sentados
        (ids, o vencedor primeiro).
        """
        seat = self._require(user_id)
        winner = None
        if winner_id is not None:
            winner = self.seat_of(winner_id) if isinstance(winner_id, int) and not isinstance(winner_id, bool) else None
            if winner is None:
                raise ActionError("bad_winner")
        order = None
        tour = self.data.get("tournament")
        if tour:
            if winner is None:
                raise ActionError("tournament_winner")
            if tour["kind"] == "league":
                seated = {s["user_id"] for s in self.data["seats"].values()}
                if (
                    not isinstance(placings, list)
                    or not all(isinstance(p, int) and not isinstance(p, bool) for p in placings)
                    or len(placings) != len(seated)
                    or set(placings) != seated
                    or placings[0] != winner_id
                ):
                    raise ActionError("bad_placings")
                order = list(placings)
        if not any(s is not seat for s in self.data["seats"].values()):
            raise ActionError("end_needs_player")
        if self._end_request():
            raise ActionError("end_pending")
        self.data["end_request"] = {
            "by": user_id,
            "name": seat["name"],
            "winner": winner_id,
            "winner_name": winner["name"] if winner else None,
            "placings": order,
            "at": time.time(),
        }
        self._log(seat, "end_request", winner=winner["name"] if winner else None)

    def vote_end(self, user_id: int, approve: bool) -> dict | None:
        """
        Resposta ao pedido de fim: outro jogador confirma (devolve o pedido, para encerrar de vez) ou
        recusa; quem pediu só pode desistir (approve=False). Nada a fazer: None.
        """
        seat = self._require(user_id)
        req = self._end_request()
        if not req:
            raise ActionError("no_end_request")
        if user_id == req["by"]:
            if approve:
                raise ActionError("not_your_vote")
            self.data["end_request"] = None
            self._log(seat, "end_cancel")
            return None
        asker = self.seat_of(req["by"])
        if approve and (
            _same_team(self.data.get("tournament"), user_id, req["by"])
            or (self.teams and asker is not None and asker.get("team") == seat.get("team"))
        ):
            raise ActionError("teammate_vote")  # torneio 2x2: quem confirma é da outra dupla
        self.data["end_request"] = None
        if not approve:
            self._log(seat, "end_rejected", owner=req["name"])
            return None
        self._log(seat, "end_confirmed", winner=req["winner_name"])
        return req

    def end_request_view(self) -> dict | None:
        req = self._end_request()
        if not req:
            return None
        return {
            "by": req["by"],
            "name": req["name"],
            "winner": req["winner"],
            "winner_name": req["winner_name"],
            "placings": [
                {"id": uid, "name": (self.seat_of(uid) or {}).get("name", "")} for uid in req.get("placings") or ()
            ] or None,
            "left": max(0, int(END_TIMEOUT - (time.time() - req["at"]))),
        }

    # ---- fechar a mesa: um jogador pede, outro confirma ---------------------------------------

    def _close_request(self) -> dict | None:
        """Pedido de fechar a mesa aberto (some sozinho depois de END_TIMEOUT sem resposta)."""
        req = self.data.get("close_request")
        if req and time.time() - req["at"] > END_TIMEOUT:
            self.data["close_request"] = req = None
        return req

    def request_close(self, user_id: int) -> bool:
        """
        Fechar a mesa para todos: vira um pedido que outro jogador sentado confirma (basta um).
        Sem ninguém online para confirmar (sozinho, ou os outros caíram), fecha na hora: devolve
        True. A mesa parada continua fechando sozinha por inatividade.
        """
        seat = self._require(user_id)
        if not self._others_online(user_id):
            return True
        if self._close_request():
            raise ActionError("close_pending")
        self.data["close_request"] = {"by": user_id, "name": seat["name"], "at": time.time()}
        self._log(seat, "close_request")
        return False

    def vote_close(self, user_id: int, approve: bool) -> dict | None:
        """
        Resposta ao pedido de fechar: outro jogador confirma (devolve o pedido: a mesa fecha) ou
        recusa; quem pediu só pode desistir (approve=False). Nada a fazer: None.
        """
        seat = self._require(user_id)
        req = self._close_request()
        if not req:
            raise ActionError("no_close_request")
        if user_id == req["by"]:
            if approve:
                raise ActionError("not_your_vote")
            self.data["close_request"] = None
            self._log(seat, "close_cancel")
            return None
        self.data["close_request"] = None
        if not approve:
            self._log(seat, "close_rejected", owner=req["name"])
            return None
        self._log(seat, "close_confirmed")
        return req

    def close_request_view(self) -> dict | None:
        req = self._close_request()
        if not req:
            return None
        return {"by": req["by"], "name": req["name"], "left": max(0, int(END_TIMEOUT - (time.time() - req["at"])))}

    def end_game(self, user_id: int, winner_id: int | None, admin: str | None = None) -> int | None:
        """
        Encerra a partida com um vencedor (ou sem vencedor, winner_id=None). Devolve a posição do
        vencedor no sorteio de origem, se a mesa veio de um ("Jogar agora"), para ir ao ranking.
        `admin`: nome de quem encerrou pelo painel do admin (sem lugar na mesa).
        """
        seat = {"name": admin, "seat": 0} if admin else self._require(user_id)
        winner = None
        if winner_id is not None:
            winner = self.seat_of(winner_id)
            if winner is None:
                raise ActionError("bad_winner")
        team = self.unit_of(winner) if winner is not None and (self.teams or (self.data.get("tournament") or {}).get("teams")) else [winner] if winner else []
        self.data["result"] = {
            "winner": winner_id,
            "winner_name": " & ".join(s["name"] for s in team) if team else None,
            # Lado vencedor (a dupla, no Two-Headed Giant) e a colocação de cada um (quem desistiu)
            "winners": [s["user_id"] for s in team],
            "places": {str(uid): n for uid, n in self.placings(winner_id).items()},
            "by": seat["name"],
            "turn": self.data["turn"]["number"],
            "summary": self._summary(winner),
        }
        self._log(seat, "game_over", winner=self.data["result"]["winner_name"])
        if winner is None:
            return None
        claimed = next((e for e in self.data["dealt"] if e.get("claimed") == winner_id), None)
        return claimed["position"] if claimed else None

    def _summary(self, winner: dict | None) -> dict:
        """
        Resumo da partida para a imagem de compartilhar (fim de partida): cada jogador com o
        comandante e a vida final, turnos, duração e a jogada decisiva. Decisiva: a última carta que
        o vencedor pôs no campo (ou usou o atalho) no turno final, com o dano que os outros levaram
        nesse turno. Sem nada disso no registro, fica sem jogada decisiva.
        """
        started = self.data.get("game_started")
        players = []
        for s in sorted(self.data["seats"].values(), key=lambda s: s["seat"]):
            commanders = [
                {"name": c["name"], "image": c.get("image") or ""}
                for c in s["cards"].values()
                if c.get("commander") and not c.get("token")
            ][:MAX_CMD_SLOTS]
            deck = s.get("deck") or {}
            players.append({"name": s["name"], "seat": s["seat"], "life": s["life"], "deck": deck.get("name") or "", "commanders": commanders,
                            "place": self.placings(winner["user_id"] if winner else None).get(s["user_id"]), "team": s.get("team")})
        decisive = None
        if winner is not None:
            log = self.data["log"]
            start = max((i for i, e in enumerate(log) if e["kind"] == "turn"), default=-1)
            final = log[start + 1 :]
            damage = sum(
                e["frm"] - e["to"]
                for e in final
                if e["kind"] == "life" and e["who"] != winner["name"] and isinstance(e.get("frm"), int) and isinstance(e.get("to"), int) and e["frm"] > e["to"]
            )
            play = next(
                (
                    e
                    for e in reversed(final)
                    if e["who"] == winner["name"] and e.get("card") and ((e["kind"] == "move" and e.get("to") == "battlefield") or e["kind"] == "card_action")
                ),
                None,
            )
            if play or damage:
                card = winner["cards"].get(play.get("ref")) if play and play.get("ref") else None
                decisive = {
                    "card": play["card"] if play else None,
                    "image": (card or {}).get("image") or "",
                    "damage": damage,
                }
        return {
            "players": players,
            "turns": self.data["turn"]["number"],
            "seconds": int(min(MAX_GAME_SECONDS, time.time() - started)) if started else None,
            "decisive": decisive,
        }

    def take_play_time(self, end: float | None = None) -> dict[int, int]:
        """
        Tempo desta partida para as horas jogadas: {user_id: segundos} de quem estava sentado com
        deck, do primeiro turno até `end` (agora, por padrão). Só uma vez por partida e só com 2 ou
        mais jogadores com deck; senão, {}.
        """
        started = self.data.get("game_started")
        players = [s["user_id"] for s in self.data["seats"].values() if s.get("deck")]
        if not started or self.data.get("time_counted") or len(players) < 2:
            return {}
        seconds = int(min(MAX_GAME_SECONDS, max(0, (end or time.time()) - started)))
        self.data["time_counted"] = True
        return {uid: seconds for uid in players} if seconds else {}

    # ---- conquistas (achievements/catalog.py) -------------------------------------------------

    def achieve(self, user_id: int, key: str) -> None:
        """
        Conquista feita na mesa: fica pendente na partida ("ach_pending", salvo com a mesa) e só
        vale quando a partida termina com vencedor confirmado (record_game, no game_summary).
        Mesa fechada sem vencedor ou partida nova: as pendentes somem. Só para quem já tem a lista
        carregada (ao sentar) e ainda não a tem.
        """
        known = self.earned.get(user_id)
        if known is None or key in known:
            return
        mine = self.data.setdefault("ach_pending", {}).setdefault(str(user_id), [])
        if key not in mine:
            mine.append(key)

    def pending_achievements(self, user_id: int) -> list[str]:
        return list((self.data.get("ach_pending") or {}).get(str(user_id)) or ())

    def announce(self, pairs) -> None:
        """Conquistas gravadas no banco (fim da partida): aparecem no registro."""
        for uid, key in pairs:
            known = self.earned.setdefault(uid, set())
            seat = self.seat_of(uid)
            if key not in known and seat is not None:
                known.add(key)
                self._log(seat, "achievement", key=key)

    def track_achievements(self) -> None:
        """
        Depois de cada ação, com a partida rolando: menor vida de cada um (Comeback Kid), grimório
        vazio (Library Empty), 20 marcadores numa permanente (Counter Hoarder) e 10 criaturas no
        campo (Timmy Moment). O campo só é percorrido se alguém ainda não tem as duas últimas.
        """
        if not self.data["turn"]["number"] or self.data.get("result") is not None:
            return
        seats = self.data["seats"].values()
        for seat in seats:
            if not seat.get("deck"):
                continue
            ach = _ach(seat)
            if ach["low"] is None or seat["life"] < ach["low"]:
                ach["low"] = seat["life"]
            if not seat["zones"]["library"]:
                self.achieve(seat["user_id"], "library_empty")

        def wants(uid: int) -> bool:
            known = self.earned.get(uid)
            have = known | set(self.pending_achievements(uid)) if known is not None else set()
            return known is not None and not ("counter_hoarder" in have and "timmy" in have)

        if not any(wants(s["user_id"]) for s in seats):
            return
        creatures: dict[int, int] = {}
        for owner in seats:
            for item in owner["zones"]["battlefield"]:
                controller = item.get("controller") or owner["user_id"]
                if not wants(controller):
                    continue
                counters = item.get("counters")
                if counters and sum(counters.values()) >= COUNTERS_NEEDED:
                    self.achieve(controller, "counter_hoarder")
                # Comandante na zona do comandante ("slot") não está no campo
                if item.get("slot") is None and (
                    item.get("face_down") or _kind_of(owner["cards"].get(item["id"]), item) == "creature"
                ):
                    creatures[controller] = creatures.get(controller, 0) + 1
        for uid, n in creatures.items():
            if n >= CREATURES_NEEDED:
                self.achieve(uid, "timmy")

    def game_summary(self, end: float | None = None) -> dict | None:
        """
        Resumo da partida para as conquistas do fim (achievements/services.py, record_game): uma
        vez por partida, com as mesmas regras das horas jogadas (passou do primeiro turno, 2 ou mais
        jogadores com deck) e só numa partida encerrada com vencedor confirmado: mesa fechada sem
        vencedor não dá conquista nenhuma. Leva as conquistas feitas durante a partida (pendentes,
        ver achieve) e quem abriu a mesa (Host, uma vez por mesa) se jogou até o fim.
        """
        started = self.data.get("game_started")
        seats = [s for s in self.data["seats"].values() if s.get("deck")]
        result = self.data.get("result") or {}
        if not started or self.data.get("ach_counted") or len(seats) < 2 or result.get("winner") is None:
            return None
        self.data["ach_counted"] = True
        players = [s["user_id"] for s in seats]
        host = self.data.get("created_by")
        if host in players and not self.data.get("host_counted"):
            self.data["host_counted"] = True
        else:
            host = None
        return {
            "players": players,
            "seconds": int(min(MAX_GAME_SECONDS, max(0, (end or time.time()) - started))),
            "winner": result.get("winner"),
            "host": host,
            "pending": {uid: self.pending_achievements(uid) for uid in players if self.pending_achievements(uid)},
            "seats": {
                s["user_id"]: {
                    "deck": {"kind": s["deck"]["kind"], "ref": s["deck"]["ref"]},
                    **{k: _ach(s)[k] for k in ("mulligan", "low", "turns", "upkeeps")},
                }
                for s in seats
            },
        }

    # ---- rever a partida ----------------------------------------------------------------------

    def _replay_boards(self) -> list[dict]:
        """
        Campo de cada jogador, vida e contagens. Cada carta do campo: [id, virada, x, y, extras], com
        os extras só quando há (vaga do comandante, marcadores, força/resistência, presa em outra,
        virada para baixo, transformada, ficha com nome e imagem). Nome e imagem das outras cartas só
        no fim, em take_replay, para o estado da mesa não crescer.
        """
        boards = []
        for s in sorted(self.data["seats"].values(), key=lambda s: s["seat"]):
            field = []
            for item in s["zones"]["battlefield"]:
                card = s["cards"].get(item["id"]) or {}
                extra = {}
                if item.get("slot") is not None:
                    extra["s"] = item["slot"]
                if item.get("counters"):
                    extra["c"] = dict(item["counters"])
                if item.get("stats"):
                    extra["st"] = dict(item["stats"])
                if item.get("attached_to"):
                    extra["a"] = item["attached_to"]
                if item.get("face_down"):
                    extra["fd"] = 1  # virada para baixo: ninguém sabe o que é
                elif item.get("flipped") and card.get("back"):
                    extra["fl"] = 1
                if card.get("commander"):
                    extra["cm"] = 1
                if card.get("token") and not item.get("face_down"):
                    extra["tk"] = [card.get("name", ""), card.get("image", "")]  # ficha some ao sair do campo
                field.append([item["id"], 1 if item.get("tapped") else 0,
                              round(item.get("x", 0), 3), round(item.get("y", 0), 3), extra])
            piles = [{**p, "cards": list(s["zones"][f"pile:{p['id']}"])}
                     for p in s.get("piles") or () if f"pile:{p['id']}" in s["zones"]]
            boards.append({
                **({"pl": piles} if piles else {}),
                "seat": s["seat"],
                "user": s["user_id"],
                "life": s["life"],
                "poison": s["poison"],
                "counts": {z: len(s["zones"][z]) for z in ("hand", "library", "graveyard", "exile")},
                "field": field,
                # Cemitério e exílio (zonas abertas): as pilhas e as janelas de zona, como na mesa
                "gy": list(s["zones"]["graveyard"]),
                "ex": list(s["zones"]["exile"]),
                # A mão: ao rever a partida (já encerrada) ela aparece aberta
                "hd": list(s["zones"]["hand"]),
            })
        return boards

    def replay_frame(self) -> None:
        """
        Depois de cada ação (consumers.py): o último evento do turno que ainda não tem foto ganha
        os lugares que mudaram desde a foto anterior ("b"), para rever a partida ação a ação.
        """
        events = self.data.get("replay_events") or []
        mark = self.data.get("replay_mark", 0)
        if len(events) <= mark:
            return
        last = {str(b["seat"]): b for b in self.data.get("replay_board") or []}
        boards = self._replay_boards()
        changed = [b for b in boards if last.get(str(b["seat"])) != b]
        if changed:
            events[-1]["b"] = [{k: v for k, v in b.items() if k != "user"} for b in changed]
        self.data["replay_board"], self.data["replay_mark"] = boards, len(events)

    def _replay_turn(self, number: int, player: dict | None, took: int | None) -> None:
        """Fotografia do fim de um turno, com os eventos dele."""
        self.replay_frame()
        events, self.data["replay_events"] = self.data.get("replay_events") or [], []
        boards = self._replay_boards()
        self.data["replay_board"], self.data["replay_mark"] = boards, 0
        if len(self.turns) + (self.data.get("prefix_turns") or 0) >= REPLAY_MAX_TURNS:
            self.data["replay_cut"] = True  # o rever avisa que a partida passou do limite
            return
        if self.turns_dirty is None:
            self.turns_dirty = len(self.turns)
        self.turns.append({"turn": number, "player": player["name"] if player else None, "took": took,
                           "boards": boards, "events": events})

    def resume_data(self) -> dict | None:
        """
        Cópia da mesa para restaurar a partida depois (Rever → Restaurar mesa), tirada ao fechar uma
        partida sem vencedor, antes de take_replay. Os turnos de rever não entram (já vão na partida
        salva, que é juntada à nova ao salvar); o turno em andamento continua com os eventos dele.
        None quando a partida não vai para rever (mesmas regras de take_replay) ou teve vencedor.
        """
        seats = [s for s in self.data["seats"].values() if s.get("deck")]
        if self.data.get("replay_saved") or len(seats) < 2 or not self.data.get("game_started"):
            return None
        if (self.data.get("result") or {}).get("winner") is not None:
            return None
        snap = json.loads(json.dumps(self.data))
        done = len(self.turns) + (snap.get("prefix_turns") or 0)
        # take_replay fecha o turno em andamento como mais um turno: ao restaurar ele sai de lá e
        # continua aqui, para a partida não ficar com o mesmo turno duas vezes
        snap["open_turn"] = snap["turn"]["player"] is not None and done < REPLAY_MAX_TURNS
        if not snap["open_turn"]:
            snap["replay_events"], snap["replay_board"], snap["replay_mark"] = [], None, 0
        for key in ("replay", "prefix_turns", "restored_cut", "restored_keep", "closed", "replay_saved",
                    "time_counted", "ach_counted", "end_request", "close_request"):
            snap.pop(key, None)
        return snap

    def take_replay(self) -> dict | None:
        """
        A partida para rever, uma vez só: os turnos com as cartas já com nome e imagem (no fim e
        depois de cada ação), quem jogou (e com qual deck) e o resultado. None sem turnos ou com
        menos de 2 jogadores com deck. Mesa restaurada: a partida salva substitui a de onde ela veio
        ("replaces"), com os turnos de antes na frente (tables/store.py, save_replay).
        """
        seats = [s for s in self.data["seats"].values() if s.get("deck")]
        if self.data.get("replay_saved") or len(seats) < 2 or not self.data.get("game_started"):
            return None
        turn = self.data["turn"]
        if turn["player"] is not None:  # o turno em andamento quando a partida acabou
            started = turn.get("started_at")
            self._replay_turn(turn["number"], self.seat_of(turn["player"]),
                              round(time.time() - started) if started else None)
        if not self.turns:
            return None
        self.data["replay_saved"] = True
        cards = {}
        for s in self.data["seats"].values():
            for cid, c in s["cards"].items():
                cards[cid] = c
        # Nome e imagem de cada carta vão uma vez só, em "cards"; os passos citam só o id. Carta
        # virada para baixo ganha outro id (sem ligação com o nome dela em outro passo)
        used: set[str] = set()
        salt = secrets.token_hex(8)

        def hide(cid: str) -> str:
            return "x" + hashlib.sha1(f"{salt}{cid}".encode()).hexdigest()[:10]

        def named(b: dict) -> dict:
            hidden = {e[0] for e in b["field"] if len(e) == 5 and e[4].get("fd")}
            field = [_replay_card(entry, cards, used, hide, hidden) for entry in b["field"]]
            out = {**b, "field": field}
            for zone in ("gy", "ex", "hd"):
                if zone in b:
                    out[zone] = [cid for cid in b[zone] if cid in cards]
                    used.update(out[zone])
            if "pl" in b:
                # Monte fechado: só quantas cartas tinha (ninguém viu quais eram)
                out["pl"] = [{**{k: v for k, v in p.items() if k != "cards"}, "n": len(p["cards"]),
                              "cards": [c for c in p["cards"] if c in cards] if p["open"] else []} for p in b["pl"]]
                used.update(c for p in out["pl"] for c in p["cards"])
            return out

        turns = []
        for t in self.turns:
            events = [{**e, "b": [named(b) for b in e["b"]]} if "b" in e else e for e in t["events"]]
            turns.append({**t, "boards": [named(b) for b in t["boards"]], "events": events})
        result = self.data.get("result") or {}
        return {
            "code": self.code,
            "cards": {
                cid: {"name": cards[cid].get("name", ""), "image": cards[cid].get("image", ""),
                      **({"back": cards[cid]["back"]} if cards[cid].get("back") else {})}
                for cid in sorted(used)
            },
            "started": self.data.get("replay_started") or self.data["game_started"],
            "replaces": self.data.get("restored_from"),
            "replaces_cut": bool(self.data.get("restored_cut")),
            "replaces_keep": self.data.get("restored_keep"),
            "cut": bool(self.data.get("replay_cut")),
            "ended": time.time(),
            "winner": result.get("winner_name"),
            "players": [
                {"user": s["user_id"], "name": s["name"], "seat": s["seat"],
                 "deck": {k: s["deck"].get(k) for k in ("kind", "ref", "name")}}
                for s in sorted(seats, key=lambda s: s["seat"])
            ],
            "turns": turns,
        }

    def new_game(self, user_id: int) -> None:
        """Partida nova com os mesmos decks: todos recomeçam e o turno zera."""
        seat = self._require(user_id)
        for s in self.data["seats"].values():
            self._split_cards(s)
        for s in self.data["seats"].values():
            self._unstack(s)
            if s["deck"]:
                _reset_seat(s)
        self.data["turn"] = {"player": None, "number": 0}
        self.data["result"] = None
        for s in self.data["seats"].values():
            s.pop("out", None)  # partida nova: todo mundo volta a jogar
        self._restart_planes()
        # Partida nova: o tempo dela conta à parte (a anterior já contou ao terminar)
        self.data["game_started"] = None
        self.data["time_counted"] = False
        self.data["ach_counted"] = False
        self.data["ach_pending"] = {}  # conquistas da partida anterior, que não terminou com vencedor
        self.turns, self.turns_dirty = [], 0  # 0: os turnos gravados da partida anterior saem do banco
        self.data["replay_events"], self.data["replay_saved"] = [], False
        self.data["replay_board"], self.data["replay_mark"] = None, 0
        for key in ("prefix_turns", "restored_cut", "restored_keep", "replay_started", "restored_from",
                    "replay_cut"):  # mesa restaurada: a partida de antes acabou
            self.data.pop(key, None)
        self._undo.clear()
        self._checkpoints.clear()
        self.undo_request = None
        self._log(seat, "new_game")

    def change_life(self, user_id: int, delta: int) -> None:
        """Cada jogador mexe só na própria vida, como numa mesa física."""
        seat = self._require(user_id)
        before = seat["life"]
        seat["life"] = max(-LIFE_LIMIT, min(LIFE_LIMIT, before + delta))
        self._log(seat, "life", frm=before, to=seat["life"])

    def counter(self, user_id: int, card_id: str, kind: str, delta: int) -> None:
        """Marcadores numa carta do campo (+1/+1, -1/-1, lealdade, carga...). Só quem controla."""
        seat = self._require(user_id)
        owner, item = self._controlled(user_id, card_id)
        if not isinstance(kind, str) or not COUNTER_RE.match(kind) or not -999 <= delta <= 999 or delta == 0:
            raise ActionError("bad_counter")
        counters = item["counters"]
        if kind not in counters and len(counters) >= MAX_COUNTER_KINDS:
            raise ActionError("bad_counter")
        value = max(0, min(999, counters.get(kind, 0) + delta))
        if value:
            counters[kind] = value
        else:
            counters.pop(kind, None)
        self._field_log(seat, "counter", owner, item, counter=kind, n=value)

    def stat(self, user_id: int, card_id: str, which: str, delta: int) -> None:
        """Muda força ("p") ou resistência ("t") de uma carta no campo (clique soma, direito tira). Só quem controla."""
        seat = self._require(user_id)
        owner, item = self._controlled(user_id, card_id)
        if which not in ("p", "t") or not -99 <= delta <= 99 or delta == 0:
            raise ActionError("bad_stat")
        if not item.get("stats"):
            raise ActionError("no_stats")
        item["stats"][which] = max(-99, min(999, item["stats"][which] + delta))
        self._field_log(seat, "stat", owner, item, p=item["stats"]["p"], t=item["stats"]["t"])

    def toggle_stats(self, user_id: int, card_id: str) -> None:
        """Põe (com a força/resistência impressa, ou 0/0) ou tira o contador de força/resistência."""
        self._require(user_id)
        owner, item = self._controlled(user_id, card_id)
        item.pop("eot", None)  # o contador recomeça do impresso
        if item.get("stats"):
            item["stats"] = None
        elif item.get("face_down"):
            item["stats"] = {"p": 2, "t": 2}
        else:
            item["stats"] = _base_stats(owner["cards"][card_id]) or {"p": 0, "t": 0}

    def commander_tax(self, user_id: int, card_id: str, delta: int) -> None:
        seat = self._require(user_id)
        if card_id not in seat["cards"] or not seat["cards"][card_id].get("commander"):
            raise ActionError("not_commander")
        value = max(0, min(20, seat["tax"].get(card_id, 0) + delta))
        seat["tax"][card_id] = value
        self._log(seat, "tax", card=self._card_name(seat, card_id), n=value * 2, ref=card_id)

    def commander_damage(self, user_id: int, source_id: int, delta: int) -> None:
        """Dano de comandante recebido de outro jogador. Também mexe na vida, como no jogo."""
        seat = self._require(user_id)
        source = self.seat_of(source_id)
        if source is None or source_id == user_id or not -99 <= delta <= 99:
            raise ActionError("bad_source")
        key = str(source_id)
        before = seat["cmd_damage"].get(key, 0)
        after = max(0, min(99, before + delta))
        seat["cmd_damage"][key] = after
        seat["life"] = max(-LIFE_LIMIT, min(LIFE_LIMIT, seat["life"] - (after - before)))
        self._log(seat, "cmd_damage", source=source["name"], n=after)

    def poison(self, user_id: int, delta: int) -> None:
        seat = self._require(user_id)
        seat["poison"] = max(0, min(99, seat["poison"] + delta))
        self._log(seat, "poison", n=seat["poison"])

    def peek(self, user_id: int, n: int | None, quiet: bool = False) -> list[dict]:
        """Cartas do grimório só para o dono: as N do topo, ou todas (buscar)."""
        seat = self._require(user_id)
        library = seat["zones"]["library"]
        ids = library if n is None else library[: max(1, min(n, 30))]
        if not quiet:
            if n is None:
                self._log(seat, "search")
            else:
                self._log(seat, "look", n=len(ids))
        return [self._card_obj(seat, cid) for cid in ids]

    def reveal(self, user_id: int, card_id: str) -> None:
        seat = self._require(user_id)
        zone, _ = self._find(seat, card_id)
        card = seat["cards"][card_id]
        self._log(seat, "reveal", card=card["name"], image=card["image"], frm=zone, ref=card_id)

    def shake(self, user_id: int, card_id: str) -> None:
        """
        Sacode uma carta do campo de qualquer jogador (a sua ou a de um oponente) para chamar a
        atenção da mesa: a carta treme na tela de todos. Uma por jogador a cada meio segundo.
        """
        seat = self._require(user_id)
        owner, item = self._on_field(card_id)
        self._cooldown(user_id)
        self._field_log(seat, "shake", owner, item, ref=card_id)

    def _cooldown(self, user_id: int, wait: float = SHAKE_COOLDOWN) -> None:
        now = time.monotonic()
        if now - self._shaken.get(user_id, 0.0) < wait:
            raise ActionError("too_fast")
        self._shaken[user_id] = now

    # ---- desfazer --------------------------------------------------------------------------

    def snapshot(self) -> dict[str, str]:
        """Foto das partes que uma ação pode mudar (cada lugar, o turno, o resultado, os decks sorteados)."""
        snap = {f"seat:{k}": json.dumps(v) for k, v in self.data["seats"].items()}
        for key in ("turn", "result", "dealt", "planechase", "stack"):
            snap[key] = json.dumps(self.data[key])
        return snap

    def record_undo(self, user_id: int, kind: str, before: dict[str, str], seq_before: int) -> None:
        """Depois de uma ação: guarda o que mudou (antes e depois) para poder desfazer só isso."""
        after = self.snapshot()
        changed = {k: (before.get(k), v) for k, v in after.items() if before.get(k) != v}
        if not changed:
            return
        logged = [e for e in self.data["log"] if e["id"] > seq_before]
        entry = logged[0] if logged else {"kind": "action", "text": kind}
        if logged:
            # Momento da partida para o histórico: a mesa como ficou depois desta ação
            # (monta o JSON com os pedaços que a foto "depois" já tem, sem serializar a mesa de novo)
            seats = ",".join(f"{json.dumps(k[5:])}:{v}" for k, v in after.items() if k.startswith("seat:"))
            text = f'{{"seats":{{{seats}}},"turn":{after["turn"]},"result":{after["result"]},"dealt":{after["dealt"]},"planechase":{after["planechase"]},"stack":{after["stack"]}}}'
            self._checkpoints.append((entry["id"], entry, zlib.compress(text.encode(), 1)))
            del self._checkpoints[:-CHECKPOINTS]
        stack = self._undo.setdefault(user_id, [])
        stack.append({"changed": changed, "entry": entry})
        del stack[:-UNDO_DEPTH]

    def request_undo(self, user_id: int) -> bool:
        """
        Pede para desfazer a última ação. Sem mais ninguém conectado, desfaz na hora (True);
        senão abre o pedido e espera o "ok" de cada jogador conectado (False).
        """
        seat = self._require(user_id)
        self._expire_undo()
        if self.undo_request:
            raise ActionError("undo_pending")
        stack = self._undo.get(user_id)
        if not stack:
            raise ActionError("nothing_to_undo")
        self._check_undo(stack[-1])
        needed = self._others_online(user_id)
        if not needed:
            self._apply_undo(user_id)
            return True
        self.undo_request = {
            "kind": "undo",
            "by": user_id,
            "name": seat["name"],
            "needed": needed,
            "approved": [],
            "entry": stack[-1]["entry"],
            "at": time.time(),
        }
        return False

    def _others_online(self, user_id: int) -> list[int]:
        return [
            s["user_id"] for s in self.data["seats"].values()
            if s["user_id"] not in self.mates(user_id) and self.online.get(s["user_id"], 0) > 0
        ]  # fmt: skip

    def request_rewind(self, user_id: int, to_id) -> bool:
        """
        Voltar a mesa inteira para um momento do histórico (logo depois daquele registro do log).
        Mexe em todos, então todos os conectados aprovam (sozinho na mesa, volta na hora).
        """
        seat = self._require(user_id)
        self._expire_undo()
        if self.undo_request:
            raise ActionError("undo_pending")
        point = next((c for c in self._checkpoints if c[0] == to_id), None)
        if point is None:
            raise ActionError("no_checkpoint")
        needed = self._others_online(user_id)
        if not needed:
            self._apply_rewind(user_id, to_id)
            return True
        self.undo_request = {
            "kind": "rewind",
            "to": to_id,
            "by": user_id,
            "name": seat["name"],
            "needed": needed,
            "approved": [],
            "entry": point[1],
            "at": time.time(),
        }
        return False

    def _apply_rewind(self, user_id: int, to_id: int) -> None:
        idx = next((i for i, c in enumerate(self._checkpoints) if c[0] == to_id), None)
        if idx is None:
            raise ActionError("no_checkpoint")
        _, entry, blob = self._checkpoints[idx]
        saved = json.loads(zlib.decompress(blob))
        for key, seat in saved["seats"].items():
            # Quem sentou depois daquele momento fica como está; quem abandonou a mesa não volta
            if key in self.data["seats"]:
                self.data["seats"][key] = seat
        for key in ("turn", "result", "dealt", "planechase", "stack"):
            self.data[key] = saved.get(key)
        # O que veio depois daquele momento deixa de existir: desfazer e histórico seguem dali
        del self._checkpoints[idx + 1 :]
        self._undo.clear()
        self._log(self._require(user_id), "rewind", undone=entry)

    def checkpoint_ids(self) -> list[int]:
        return [c[0] for c in self._checkpoints]

    def vote_undo(self, user_id: int, approve: bool) -> None:
        self._require(user_id)
        self._expire_undo()
        req = self.undo_request
        if not req:
            raise ActionError("no_undo_request")
        if user_id == req["by"]:
            if not approve:  # quem pediu desistiu
                self.undo_request = None
                return
            raise ActionError("not_your_vote")
        if user_id not in req["needed"]:
            raise ActionError("not_your_vote")
        if not approve:
            self.undo_request = None
            requester = self.seat_of(req["by"])
            self._log(self._require(user_id), "undo_rejected", owner=requester["name"] if requester else None)
            return
        if user_id not in req["approved"]:
            req["approved"].append(user_id)
        self._finish_undo_if_ready()

    def _finish_undo_if_ready(self) -> None:
        req = self.undo_request
        if not req or any(uid not in req["approved"] for uid in req["needed"]):
            return
        self.undo_request = None
        try:
            if req.get("kind") == "rewind":
                self._apply_rewind(req["by"], req["to"])
            else:
                self._apply_undo(req["by"])
        except ActionError:
            seat = self.seat_of(req["by"])
            if seat:
                self._log(seat, "undo_failed", undone=req["entry"])

    def _expire_undo(self) -> None:
        if self.undo_request and time.time() - self.undo_request["at"] > UNDO_TIMEOUT:
            self.undo_request = None

    def _check_undo(self, entry: dict) -> None:
        """Só desfaz se ninguém mexeu, depois, no que aquela ação mudou."""
        now = self.snapshot()
        if any(now.get(k) != after for k, (_, after) in entry["changed"].items()):
            raise ActionError("undo_conflict")

    def _apply_undo(self, user_id: int) -> None:
        stack = self._undo.get(user_id) or []
        if not stack:
            raise ActionError("nothing_to_undo")
        entry = stack[-1]
        self._check_undo(entry)
        for key, (before, _) in entry["changed"].items():
            if before is None:
                continue
            if key.startswith("seat:"):
                if key[5:] in self.data["seats"]:  # quem abandonou a mesa não volta
                    self.data["seats"][key[5:]] = json.loads(before)
            else:
                self.data[key] = json.loads(before)
        stack.pop()
        self._log(self._require(user_id), "undo", undone=entry["entry"])

    def undo_view(self, viewer_id: int) -> dict:
        """O que o jogador pode desfazer e o pedido aberto (com quem já aprovou)."""
        self._expire_undo()
        stack = self._undo.get(viewer_id) or []
        req = self.undo_request
        names = {s["user_id"]: s["name"] for s in self.data["seats"].values()}
        return {
            "count": len(stack),
            "last": stack[-1]["entry"] if stack else None,
            # Momentos para onde a mesa pode voltar (ids de registros do log)
            "checkpoints": self.checkpoint_ids(),
            "request": {
                "kind": req.get("kind", "undo"),
                "by": req["by"],
                "name": req["name"],
                "entry": req["entry"],
                "needed": [{"id": u, "name": names.get(u, "?"), "approved": u in req["approved"]} for u in req["needed"]],
                "left": max(0, int(UNDO_TIMEOUT - (time.time() - req["at"]))),
            }
            if req
            else None,
        }

    # ---- marcações nas cartas do campo (qualquer jogador, qualquer carta) ------------------

    def invert(self, user_id: int, card_id: str) -> None:
        """Vira a carta de cabeça para baixo (lembrete: "não desvira", efeito invertido...)."""
        seat = self._require(user_id)
        owner, item = self._on_field(card_id)
        item["inverted"] = not item.get("inverted")
        self._field_log(seat, "invert" if item["inverted"] else "uninvert", owner, item)

    def highlight(self, user_id: int, card_id: str) -> None:
        seat = self._require(user_id)
        owner, item = self._on_field(card_id)
        item["highlight"] = not item.get("highlight")
        if item["highlight"]:
            self._field_log(seat, "highlight", owner, item)

    def lock(self, user_id: int, card_id: str) -> None:
        """Trava a posição da carta (não dá para arrastar sem querer)."""
        self._require(user_id)
        _, item = self._on_field(card_id)
        item["locked"] = not item.get("locked")

    def note(self, user_id: int, card_id: str, text) -> None:
        seat = self._require(user_id)
        owner, item = self._on_field(card_id)
        text = " ".join(text.split()) if isinstance(text, str) else ""
        if len(text) > NOTE_MAX:
            raise ActionError("bad_note")
        item["note"] = text or None
        self._field_log(seat, "note", owner, item, text=text or None)

    # ---- marcadores e notas no cemitério e no exílio -------------------------------------

    def _pile_card(self, user_id: int, card_id: str) -> tuple[dict, str]:
        """Carta do seu cemitério ou exílio (só o dono mexe nas pilhas dele): (lugar, zona)."""
        seat = self._require(user_id)
        zone, _ = self._find(seat, card_id)
        if zone not in MARK_ZONES:
            raise ActionError("not_in_pile")
        return seat, zone

    def _mark(self, seat: dict, card_id: str, zone: str) -> dict:
        marks = seat.setdefault("marks", {})
        mark = marks.get(card_id)
        if not mark or mark.get("zone") != zone:
            mark = marks[card_id] = {"zone": zone, "counters": {}, "note": None}
        return mark

    def _tidy_mark(self, seat: dict, card_id: str) -> None:
        """Marca vazia (sem marcador nem nota) some; sem nenhuma, some a chave do lugar."""
        marks = seat.get("marks") or {}
        mark = marks.get(card_id)
        if mark and not mark["counters"] and not mark.get("note"):
            del marks[card_id]
        if not marks:
            seat.pop("marks", None)

    def zone_counter(self, user_id: int, card_id: str, kind, delta) -> None:
        """
        Marcadores numa carta do seu cemitério ou exílio: tempo (suspender), prata, o que a carta
        pedir. Somem quando a carta sai da pilha (prune_marks).
        """
        seat, zone = self._pile_card(user_id, card_id)
        if (
            not isinstance(kind, str)
            or not COUNTER_RE.match(kind)
            or not isinstance(delta, int)
            or isinstance(delta, bool)
            or not -999 <= delta <= 999
            or delta == 0
        ):
            raise ActionError("bad_counter")
        mark = self._mark(seat, card_id, zone)
        counters = mark["counters"]
        if kind not in counters and len(counters) >= MAX_COUNTER_KINDS:
            raise ActionError("bad_counter")
        value = max(0, min(999, counters.get(kind, 0) + delta))
        if value:
            counters[kind] = value
        else:
            counters.pop(kind, None)
        self._tidy_mark(seat, card_id)
        self._log(seat, "zone_counter", card=self._card_name(seat, card_id), ref=card_id, counter=kind, n=value, frm=zone)

    def zone_note(self, user_id: int, card_id: str, text) -> None:
        """Nota numa carta do seu cemitério ou exílio ("exilada por Myra", "volta no fim do turno"...)."""
        seat, zone = self._pile_card(user_id, card_id)
        text = " ".join(text.split()) if isinstance(text, str) else ""
        if len(text) > NOTE_MAX:
            raise ActionError("bad_note")
        self._mark(seat, card_id, zone)["note"] = text or None
        self._tidy_mark(seat, card_id)
        self._log(seat, "zone_note", card=self._card_name(seat, card_id), ref=card_id, text=text or None, frm=zone)

    def prune_marks(self) -> None:
        """
        Depois de cada ação: tira as marcas das cartas que saíram da pilha onde foram marcadas (no
        jogo ela vira outro objeto; voltando para o exílio, volta sem marcador).
        """
        for seat in self.data["seats"].values():
            marks = seat.get("marks")
            if not marks:
                continue
            where = {cid: z for z in MARK_ZONES for cid in seat["zones"][z]}
            for cid in [c for c, m in marks.items() if where.get(c) != m.get("zone")]:
                del marks[cid]
            if not marks:
                seat.pop("marks", None)

    # ---- carta aleatória da mão --------------------------------------------------------------

    def random_hand(self, user_id: int, to) -> None:
        """
        Sorteia uma carta da sua mão (o servidor sorteia): revela para todos, descarta (cemitério) ou
        exila. Todos veem a animação do sorteio e a carta que saiu.
        """
        seat = self._require(user_id)
        if to not in RANDOM_HAND_TO:
            raise ActionError("bad_zone")
        hand = seat["zones"]["hand"]
        if not hand:
            raise ActionError("hand_empty")
        size = len(hand)
        cid = _random.choice(hand)
        card = seat["cards"][cid]
        if to != "reveal":
            hand.remove(cid)
            seat["zones"][to].append(cid)
        self._log(seat, "random_hand", card=card["name"], image=card["image"], ref=cid, n=size, to=to)

    # ---- mini-grimório de Atrações (Unfinity) ----------------------------------------------------

    def set_attractions(self, user_id: int, rows) -> None:
        """
        Monta (ou tira, com a lista vazia) o mini-grimório de Atrações: [{"name", "image", "lights"}].
        As Atrações antigas somem de onde estiverem; as novas entram embaralhadas.
        """
        seat = self._require(user_id)
        if not seat["deck"]:
            raise ActionError("no_deck")
        if not isinstance(rows, list) or len(rows) > MAX_ATTRACTIONS:
            raise ActionError("bad_attractions")
        new = []
        for row in rows:
            if not isinstance(row, dict):
                raise ActionError("bad_attractions")
            name, image, lights = row.get("name"), row.get("image"), row.get("lights")
            if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80 or not _token_image(image):
                raise ActionError("bad_attractions")
            if not isinstance(lights, list) or not all(
                isinstance(n, int) and not isinstance(n, bool) and 1 <= n <= 6 for n in lights
            ):
                raise ActionError("bad_attractions")
            new.append({
                "name": name.strip(),
                "image": image,
                "back": "",
                "power": "",
                "toughness": "",
                "attraction": True,
                "lights": sorted(set(lights)),
                "kind": "other",
                "types": ["Artifact"],
            })
        # Tira as Atrações antigas (do campo, das pilhas e do mini-grimório)
        old = {cid for cid, c in seat["cards"].items() if c.get("attraction")}
        for item in [i for i in seat["zones"]["battlefield"] if i["id"] in old]:
            self._detach_from(item)
        for zone, items in seat["zones"].items():
            seat["zones"][zone] = [i for i in items if (i["id"] if isinstance(i, dict) else i) not in old]
        for cid in old:
            del seat["cards"][cid]
        deck = []
        for card in new:
            cid = self._new_id()
            seat["cards"][cid] = card
            deck.append(cid)
        _random.shuffle(deck)
        seat["attractions"] = deck
        self._log(seat, "attractions", n=len(deck))

    def open_attraction(self, user_id: int) -> None:
        """Abre uma Atração: a do topo do mini-grimório vai para o seu campo."""
        seat = self._require(user_id)
        deck = seat.get("attractions") or []
        if not deck:
            raise ActionError("no_attractions")
        cid = deck.pop(0)
        card = seat["cards"][cid]
        x, y = self._free_spot(user_id, card)
        seat["zones"]["battlefield"].append(_field_item(cid, x, y, card))
        self._log(seat, "attraction_open", card=card["name"], image=card["image"], ref=cid)

    def visit_attractions(self, user_id: int) -> None:
        """
        Rola para visitar as Atrações: um d6; são visitadas as Atrações que você controla com aquele
        número aceso. A Atração com marcador "Midway" (Myra) lembra de copiar a carta exilada.
        """
        seat = self._require(user_id)
        n = _random.randint(1, 6)
        visited = []
        for owner in self.data["seats"].values():
            for item in owner["zones"]["battlefield"]:
                card = owner["cards"].get(item["id"]) or {}
                if not card.get("attraction") or item.get("face_down"):
                    continue
                if (item.get("controller") or owner["user_id"]) != user_id or n not in card.get("lights", ()):
                    continue
                midway = any(k.casefold() == "midway" for k in item.get("counters") or {})
                visited.append({"name": card["name"], "image": card["image"], "midway": midway})
        self._log(seat, "visit", sides=6, n=n, cards=visited, card=visited[0]["name"] if visited else None)

    # ---- pilha (stack) ------------------------------------------------------------------------

    def _unstack(self, seat: dict, drop: bool = False) -> None:
        """
        Tira da pilha o que é do jogador (antes de recolher, recomeçar ou trocar de deck): as cartas
        voltam para o cemitério dele (de onde o recomeço as junta), ou somem com `drop`.
        """
        stack = self.data.get("stack") or []
        mine = [e for e in stack if e["uid"] == seat["user_id"]]
        if not mine:
            return
        self.data["stack"] = [e for e in stack if e["uid"] != seat["user_id"]]
        if not drop:
            for e in mine:
                if e.get("card") and e["card"] in seat["cards"]:
                    seat["zones"]["graveyard"].append(e["card"])

    def _stack_entry(self, sid) -> tuple[int, dict]:
        stack = self.data.get("stack") or []
        if sid is None and stack:
            return len(stack) - 1, stack[-1]
        for i, e in enumerate(stack):
            if e["sid"] == sid:
                return i, e
        raise ActionError("not_on_stack")

    def cast(self, user_id: int, card_id) -> None:
        """Lança uma carta: ela sai da zona (mão, zona de comando, cemitério, exílio, grimório) e vai para o topo da pilha."""
        seat = self._require(user_id)
        if not isinstance(card_id, str) or card_id not in seat["cards"]:
            raise ActionError("not_your_card")
        if len(self.data.setdefault("stack", [])) >= MAX_STACK:
            raise ActionError("stack_full")
        frm, idx = self._find(seat, card_id)
        zone = frm
        if frm == "battlefield":  # comandante na vaga da zona do comandante (fica no campo)
            item = seat["zones"]["battlefield"][idx]
            if item.get("slot") is None or item.get("controller"):
                raise ActionError("bad_zone")
            self._detach_from(item)
            frm = "command"
        elif frm not in STACK_FROM:
            raise ActionError("bad_zone")
        seat["zones"][zone].pop(idx)
        card = seat["cards"][card_id]
        self.data["stack"].append(
            {"sid": self._new_id(), "uid": user_id, "card": card_id, "name": card["name"], "image": card["image"], "text": None}
        )
        self._log(seat, "cast", card=card["name"], image=card["image"], ref=card_id, frm=frm)

    def ability(self, user_id: int, card_id, text) -> None:
        """
        Põe uma habilidade na pilha (disparada ou ativada): da carta do campo `card_id` (de quem
        controla) ou só com o texto. Resolver só tira da pilha.
        """
        seat = self._require(user_id)
        text = text.strip()[:STACK_TEXT_MAX] if isinstance(text, str) else ""
        if len(self.data.setdefault("stack", [])) >= MAX_STACK:
            raise ActionError("stack_full")
        name, image = "", ""
        if card_id is not None:
            owner, item = self._on_field(str(card_id))
            card = owner["cards"][item["id"]]
            if item.get("face_down") and user_id not in _eyes(owner, item):
                name = ""
            else:
                name, image = card["name"], card["image"]
        if not name and not text:
            raise ActionError("bad_ability")
        self.data["stack"].append({"sid": self._new_id(), "uid": user_id, "card": None, "name": name, "image": image, "text": text or None})
        self._log(seat, "ability", card=name or None, text=text or None)

    def resolve(self, user_id: int, sid=None) -> None:
        """
        Resolve o topo da pilha (ou o item `sid`): permanente vai para o campo do dono, mágica
        instantânea/feitiço para o cemitério; habilidade só sai da pilha. Qualquer jogador resolve.
        """
        seat = self._require(user_id)
        idx, entry = self._stack_entry(sid)
        self.data["stack"].pop(idx)
        owner = self.seat_of(entry["uid"])
        cid = entry.get("card")
        to = None
        if cid and owner and cid in owner["cards"]:
            card = owner["cards"][cid]
            if card.get("token"):
                del owner["cards"][cid]
            elif set(card.get("types") or ()) & PERMANENT_TYPES or (not card.get("types") and _kind_of(card) != "other"):
                to = "battlefield"
                x, y = self._free_spot(owner["user_id"], card)
                owner["zones"]["battlefield"].append(_field_item(cid, x, y, card))
                if _kind_of(card) == "land":
                    self._count_land(owner["user_id"])
            else:
                to = "graveyard"
                owner["zones"]["graveyard"].append(cid)
        self._log(seat, "resolve", card=entry["name"] or None, text=entry.get("text"), to=to,
                  owner=owner["name"] if owner and owner is not seat else None)

    def unstack(self, user_id: int, sid, to, log: bool = True) -> None:
        """
        Tira um item da pilha sem resolver: anular (a carta vai para o cemitério do dono), devolver
        à mão, exilar ou pôr no topo do grimório. Habilidade anulada só some. Sem `log` quando quem
        anula é o atalho de uma carta (o registro do atalho já diz o que foi anulado).
        """
        seat = self._require(user_id)
        if to not in STACK_TO:
            raise ActionError("bad_zone")
        idx, entry = self._stack_entry(sid)
        self.data["stack"].pop(idx)
        owner = self.seat_of(entry["uid"])
        cid = entry.get("card")
        if cid and owner and cid in owner["cards"]:
            if owner["cards"][cid].get("token"):
                del owner["cards"][cid]
            elif to == "library":
                owner["zones"]["library"].insert(0, cid)
            else:
                owner["zones"][to].append(cid)
        if log:
            self._log(seat, "unstack", card=entry["name"] or None, text=entry.get("text"), to=to if cid else None,
                      owner=owner["name"] if owner and owner is not seat else None)

    def stack_view(self) -> list[dict]:
        seats = {s["user_id"]: s["seat"] for s in self.data["seats"].values()}
        return [
            {"sid": e["sid"], "owner": e["uid"], "seat": seats.get(e["uid"], 0), "name": e["name"], "image": e["image"],
             "text": e.get("text"), "ability": not e.get("card")}
            for e in self.data.get("stack") or []
        ]

    # ---- Planechase: deck de planos da mesa e o dado planar ----------------------------------------

    def set_planes(self, user_id: int, rows) -> None:
        """
        Monta (ou tira, com a lista vazia) o deck de planos da mesa: [{"name", "image", "phenomenon"}].
        Qualquer jogador sentado monta; o primeiro plano (fenômenos não abrem o jogo) já fica revelado.
        """
        seat = self._require(user_id)
        if not isinstance(rows, list) or len(rows) > MAX_PLANES:
            raise ActionError("bad_planes")
        deck = [_extra_card(row, "phenomenon", "bad_planes") for row in rows]
        if not deck:
            self.data["planechase"] = None
            self._log(seat, "planes", n=0)
            return
        _random.shuffle(deck)
        self.data["planechase"] = {"deck": deck, "current": None, "rolls": {}, "turn": self.data["turn"]["number"]}
        self._reveal_plane(first=True)
        current = self.data["planechase"]["current"]
        self._log(seat, "planes", n=len(rows), card=current["name"], image=current["image"])

    def _reveal_plane(self, first: bool = False) -> None:
        """O plano atual vai para o fundo e o do topo é revelado (no começo, pula os fenômenos)."""
        pc = self.data["planechase"]
        if pc["current"]:
            pc["deck"].append(pc["current"])
        pc["current"] = pc["deck"].pop(0)
        if first:
            for _ in range(len(pc["deck"])):
                if not pc["current"].get("phenomenon"):
                    break
                pc["deck"].append(pc["current"])
                pc["current"] = pc["deck"].pop(0)

    def _restart_planes(self) -> None:
        """Partida nova: o deck de planos volta inteiro, embaralhado, com um plano novo revelado."""
        pc = self.data.get("planechase")
        if not pc:
            return
        pc["deck"] += [pc["current"]] if pc["current"] else []
        pc["current"], pc["rolls"], pc["turn"] = None, {}, 0
        _random.shuffle(pc["deck"])
        self._reveal_plane(first=True)

    def planeswalk(self, user_id: int) -> None:
        """Planeswalk: o plano atual vai para o fundo do deck e o próximo é revelado."""
        seat = self._require(user_id)
        if not self.data.get("planechase"):
            raise ActionError("no_planes")
        self._reveal_plane()
        current = self.data["planechase"]["current"]
        self._log(seat, "planeswalk", card=current["name"], image=current["image"])

    def planar_roll(self, user_id: int) -> None:
        """
        Rola o dado planar. Cada rolagem a mais no mesmo turno custa 1 de mana genérica a mais (o
        registro conta quanto custou). Planeswalk no dado já troca de plano.
        """
        seat = self._require(user_id)
        pc = self.data.get("planechase")
        if not pc:
            raise ActionError("no_planes")
        if pc.get("turn") != self.data["turn"]["number"]:  # turno novo: rolar volta a ser de graça
            pc["rolls"], pc["turn"] = {}, self.data["turn"]["number"]
        key = str(user_id)
        cost = pc["rolls"].get(key, 0)
        pc["rolls"][key] = cost + 1
        face = _random.choice(PLANAR_DIE)
        if face == "walk":
            self._reveal_plane()
        current = pc["current"]
        self._log(seat, "planar_roll", what=face, n=cost, card=current["name"], image=current["image"])

    def planechase_view(self) -> dict | None:
        pc = self.data.get("planechase")
        if not pc:
            return None
        rolls = pc["rolls"] if pc.get("turn") == self.data["turn"]["number"] else {}
        return {"current": dict(pc["current"]), "left": len(pc["deck"]), "rolls": {int(k): n for k, n in rolls.items()}}

    # ---- Archenemy: deck de esquemas ------------------------------------------------------------

    def set_schemes(self, user_id: int, rows) -> None:
        """Monta (ou tira, com a lista vazia) o deck de esquemas do jogador: [{"name", "image", "ongoing"}]."""
        seat = self._require(user_id)
        if not isinstance(rows, list) or len(rows) > MAX_SCHEMES:
            raise ActionError("bad_schemes")
        deck = [_extra_card(row, "ongoing", "bad_schemes") for row in rows]
        _random.shuffle(deck)
        if deck:
            seat["schemes"] = {"deck": deck, "ongoing": []}
        else:
            seat.pop("schemes", None)
        self._log(seat, "schemes", n=len(deck))

    def scheme(self, user_id: int) -> None:
        """
        Põe em ação o esquema do topo: revelado para todos. O contínuo fica à vista até ser
        abandonado; os outros vão para o fundo do deck de esquemas.
        """
        seat = self._require(user_id)
        schemes = seat.get("schemes")
        if not schemes or not schemes["deck"]:
            raise ActionError("no_schemes")
        card = schemes["deck"].pop(0)
        if card.get("ongoing"):
            schemes["ongoing"].append(card)
        else:
            schemes["deck"].append(card)
        self._log(seat, "scheme", card=card["name"], image=card["image"], what="ongoing" if card.get("ongoing") else None)

    def abandon_scheme(self, user_id: int, index) -> None:
        """Abandona um esquema contínuo: ele vai para o fundo do deck de esquemas."""
        seat = self._require(user_id)
        schemes = seat.get("schemes")
        ongoing = schemes["ongoing"] if schemes else []
        if not isinstance(index, int) or isinstance(index, bool) or not 0 <= index < len(ongoing):
            raise ActionError("no_schemes")
        card = ongoing.pop(index)
        schemes["deck"].append(card)
        self._log(seat, "abandon_scheme", card=card["name"], image=card["image"])

    def symbol(self, user_id: int, card_id: str, symbol) -> None:
        """Liga/desliga um símbolo na carta (vários ao mesmo tempo, ex.: voar + toque mortífero); None tira todos."""
        seat = self._require(user_id)
        owner, item = self._on_field(card_id)
        if symbol is not None and (not isinstance(symbol, str) or symbol not in SYMBOLS):
            symbol = parse_symbol(symbol)  # símbolo próprio: emoji e nome de quem marcou
            if symbol is None:
                raise ActionError("bad_symbol")
        current = _symbols(item)
        custom = [s for s in current if s not in SYMBOLS]
        if symbol is None:
            current = []
        elif symbol in current:
            current.remove(symbol)
        elif len(current) >= MAX_SYMBOLS or (symbol not in SYMBOLS and len(custom) >= MAX_CUSTOM_SYMBOLS):
            raise ActionError("too_many_symbols")
        else:
            current.append(symbol)
            self._field_log(seat, "symbol", owner, item, text=symbol)
        item["symbols"] = current
        item.pop("symbol", None)

    def reorder_top(self, user_id: int, order) -> None:
        """Nova ordem para as cartas do topo do grimório (vidência: arrastar na janela)."""
        seat = self._require(user_id)
        library = seat["zones"]["library"]
        if not isinstance(order, list) or not 1 <= len(order) <= 30 or len(set(order)) != len(order):
            raise ActionError("bad_order")
        if sorted(order) != sorted(library[: len(order)]):
            raise ActionError("bad_order")
        library[: len(order)] = order

    def face_down(self, user_id: int, card_id: str) -> None:
        """
        Vira a carta para baixo no campo (metamorfo, manifestar...): só o dono e quem controla veem
        qual é; para os outros é um 2/2 sem nome. Virar para cima revela.
        """
        seat = self._require(user_id)
        owner, item = self._on_field(card_id)
        item.pop("eot", None)  # a força/resistência recomeça (2/2 virada para baixo, a impressa virada para cima)
        if item.get("face_down"):
            item["face_down"] = False
            item.pop("eyes", None)
            item["stats"] = _base_stats(owner["cards"][card_id])
            self._field_log(seat, "face_up", owner, item)
        else:
            item["face_down"] = True
            item["stats"] = {"p": 2, "t": 2}
            self._field_log(seat, "face_down", owner, item)

    def flip(self, user_id: int, card_id: str) -> None:
        """Mostra a outra face (cartas de duas faces)."""
        seat = self._require(user_id)
        owner, item = self._on_field(card_id)
        if not owner["cards"][card_id].get("back"):
            raise ActionError("no_back")
        item["flipped"] = not item.get("flipped")
        self._field_log(seat, "flip", owner, item)

    def give_control(self, user_id: int, card_id: str, to_id) -> None:
        """
        Passa o controle da carta para outro jogador: ela vai para o campo dele (e volta ao sair).
        Só quem controla a carta dá o controle; os outros pedem (request_control).
        """
        seat = self._require(user_id)
        owner, item = self._controlled(user_id, card_id)
        target = self.seat_of(to_id) if isinstance(to_id, int) and not isinstance(to_id, bool) else None
        if target is None:
            raise ActionError("bad_player")
        item["controller"] = None if target is owner else target["user_id"]
        if item.get("eyes"):  # só quem controlava via a carta: agora é quem recebeu
            item["eyes"] = [target["user_id"]]
        item["attached_to"] = None
        self.control_requests.pop(card_id, None)
        self._field_log(seat, "control", owner, item, to=target["name"])

    # ---- pedir o controle ----------------------------------------------------------------

    def _prune_control(self) -> None:
        """Tira os pedidos vencidos e os de cartas que saíram do campo ou mudaram de mãos."""
        now = time.time()
        for cid, req in list(self.control_requests.items()):
            try:
                owner, item = self._on_field(cid)
            except ActionError:
                owner = item = None
            holder = (item.get("controller") or owner["user_id"]) if item else None
            if now - req["at"] > CONTROL_TIMEOUT or holder != req["to"] or self.seat_of(req["from"]) is None:
                del self.control_requests[cid]

    def request_control(self, user_id: int, card_id: str) -> None:
        """Pede o controle de uma carta do campo a quem a controla agora (ela aceita ou recusa)."""
        seat = self._require(user_id)
        owner, item = self._on_field(card_id)
        holder = item.get("controller") or owner["user_id"]
        if holder == user_id:
            raise ActionError("already_yours")
        self._prune_control()
        if card_id in self.control_requests:
            raise ActionError("control_pending")
        self.control_requests[card_id] = {"from": user_id, "to": holder, "at": time.time()}
        self._field_log(seat, "control_ask", owner, item, to=self.seat_of(holder)["name"])

    def answer_control(self, user_id: int, card_id: str, accept: bool) -> None:
        """Quem controla a carta responde ao pedido: aceitar passa o controle para quem pediu."""
        seat = self._require(user_id)
        self._prune_control()
        req = self.control_requests.get(card_id)
        if req is None or req["to"] != user_id:
            raise ActionError("no_control_request")
        del self.control_requests[card_id]
        if accept is True:
            self.give_control(user_id, card_id, req["from"])
            return
        owner, item = self._on_field(card_id)
        self._field_log(seat, "control_no", owner, item, to=self.seat_of(req["from"])["name"])

    def control_view(self, viewer_id: int) -> list[dict]:
        """Pedidos de controle que esta conta fez ou precisa responder."""
        self._prune_control()
        out = []
        for cid, req in self.control_requests.items():
            if viewer_id not in (req["from"], req["to"]):
                continue
            owner, item = self._on_field(cid)
            card = owner["cards"][cid]
            hidden = item.get("face_down") and (viewer_id != req["to"] or viewer_id not in _eyes(owner, item))
            out.append({
                "card": cid,
                "name": "" if hidden else card["name"],
                "image": "" if hidden else card["image"],
                "from": req["from"],
                "from_name": self.seat_of(req["from"])["name"],
                "to": req["to"],
                "to_name": self.seat_of(req["to"])["name"],
                "until": round(req["at"] + CONTROL_TIMEOUT, 1),
            })
        return out

    # ---- revelar a mão -------------------------------------------------------------------

    def show_hand(self, user_id: int, to, show) -> None:
        """
        Mostra (ou para de mostrar) a sua mão para um jogador (`to` = id), para todos os jogadores
        (`to` None) ou para quem está assistindo (`to` "spectators"). Enquanto estiver mostrando,
        eles veem a mão ao vivo, inclusive as cartas que entrarem depois.
        """
        seat = self._require(user_id)
        if not isinstance(show, bool):
            raise ActionError("bad_player")
        if to == "spectators":
            if bool(seat.get("hand_spectators")) == show:
                return
            seat["hand_spectators"] = show
            self._log(seat, "show_hand" if show else "hide_hand", spectators=True, n=len(seat["zones"]["hand"]))
            return
        others = [s for s in self.data["seats"].values() if s is not seat]
        if to is None:
            targets = others
        else:
            target = self.seat_of(to) if isinstance(to, int) and not isinstance(to, bool) else None
            if target is None or target is seat:
                raise ActionError("bad_player")
            targets = [target]
        shown = set(seat.get("hand_shown") or [])
        before = set(shown)
        ids = {s["user_id"] for s in targets}
        shown = shown | ids if show else shown - ids
        if shown == before:
            return
        seat["hand_shown"] = sorted(shown)
        names = None if to is None else targets[0]["name"]
        self._log(seat, "show_hand" if show else "hide_hand", target=names, n=len(seat["zones"]["hand"]))

    # ---- ausente (AFK) -------------------------------------------------------------------

    def set_afk(self, user_id: int, player_id, afk) -> None:
        """
        Marca um jogador (você ou outro) como ausente ou de volta. Quem está ausente tem o turno
        pulado; ele volta sozinho ao fazer qualquer coisa na mesa.
        """
        seat = self._require(user_id)
        target = self.seat_of(player_id) if isinstance(player_id, int) and not isinstance(player_id, bool) else None
        if target is None or not isinstance(afk, bool):
            raise ActionError("bad_player")
        if bool(target.get("afk")) == afk:
            return
        target["afk"] = afk
        self._log(seat, "afk" if afk else "back", target=None if target is seat else target["name"])

    def back_from_afk(self, user_id: int) -> bool:
        """O jogador ausente fez alguma coisa: está de volta. True se mudou."""
        seat = self.seat_of(user_id)
        if not seat or not seat.get("afk"):
            return False
        seat["afk"] = False
        self._log(seat, "back", target=None)
        return True

    def attach(self, user_id: int, card_id: str, host_id) -> None:
        """Prende a carta (equipamento, aura) em outra do campo, ou solta (host_id None)."""
        seat = self._require(user_id)
        owner, item = self._on_field(card_id)
        if host_id is None:
            if item.get("attached_to"):
                _, host = self._on_field(item["attached_to"])
                item["x"], item["y"] = _clamp01(host["x"] + 0.05, 0.5), host["y"]
            item["attached_to"] = None
            self._field_log(seat, "detach", owner, item)
            return
        if host_id == card_id:
            raise ActionError("bad_attach")
        host_owner, host = self._on_field(str(host_id))
        # Sem correntes: prende na carta "raiz" (se o alvo já está preso em outra)
        if host.get("attached_to"):
            host_owner, host = self._on_field(host["attached_to"])
        if host is item:
            raise ActionError("bad_attach")
        item["attached_to"] = host["id"]
        for other in self._all_field():
            if other.get("attached_to") == item["id"]:
                other["attached_to"] = host["id"]  # o que estava preso nela passa para o novo alvo
        host_name = None if host.get("face_down") else host_owner["cards"][host["id"]]["name"]
        self._field_log(seat, "attach", owner, item, to=host_name)

    def target(self, user_id: int, card_id: str, to_card=None, to_player=None, cards=None) -> None:
        """
        Seta de alvo: da carta para outra carta do campo ou para um jogador (some em segundos). `cards`:
        várias cartas no mesmo alvo, um registro só.
        """
        seat = self._require(user_id)
        refs = None
        if cards is not None:
            refs = [c for c in self._batch(cards) if c != to_card]
            if not refs:
                raise ActionError("bad_target")
            for cid in refs:
                self._on_field(cid)
            card_id = refs[0]
            refs = refs if len(refs) > 1 else None
        owner, item = self._on_field(card_id)
        extra: dict = {"ref": card_id}
        if to_card is not None:
            t_owner, t_item = self._on_field(str(to_card))
            extra.update(
                to_ref=t_item["id"],
                to=None if t_item.get("face_down") else t_owner["cards"][t_item["id"]]["name"],
                to_owner=t_owner["name"],
            )
        elif isinstance(to_player, int) and not isinstance(to_player, bool) and self.seat_of(to_player):
            target = self.seat_of(to_player)
            extra.update(to_seat=target["seat"], to=target["name"])
        else:
            raise ActionError("bad_target")
        self._cooldown(user_id, 0.15)  # com Shift, vários alvos em seguida
        if refs:
            self._log(seat, "target", card=None, n=len(refs), refs=refs, **extra)
        else:
            self._field_log(seat, "target", owner, item, **extra)

    def _board_items(self, user_id: int) -> list[dict]:
        """Cartas que aparecem no campo desta conta: as suas e as que ela controla (soltas, não presas)."""
        return [
            item
            for s in self.data["seats"].values()
            for item in s["zones"]["battlefield"]
            if (item.get("controller") or s["user_id"]) == user_id and not item.get("attached_to")
        ]

    def _free_spot(self, user_id: int, card: dict | None = None) -> tuple[float, float]:
        """
        Lugar livre no campo para uma carta que entra sem ponto escolhido (atalho, "comprar para o
        campo", ficha). Procura em fileiras, da esquerda para a direita; terrenos preferem a fileira
        de baixo (perto de você), criaturas a de cima, o resto a do meio. Lotado: a casa com menos
        cartas por perto.
        """
        taken = [(i["x"], i["y"]) for i in self._board_items(user_id)]
        rows = {
            "land": (1.0, 0.75, 0.5, 0.25, 0.0),
            "creature": (0.0, 0.25, 0.5, 0.75, 1.0),
        }.get(_kind_of(card) if card else "other", (0.5, 0.25, 0.75, 0.0, 1.0))
        spots = [
            (round(x0 + FREE_STEP_X * k, 4), y)
            for y in rows
            for x0 in [TOP_X0 if y < 0.5 else FREE_X0]  # as fileiras de cima começam depois da zona do comandante
            for k in range(FREE_COLS)
            if x0 + FREE_STEP_X * k <= ROW_X1
        ]

        def crowd(spot):
            return sum(1 for x, y in taken if abs(x - spot[0]) < FREE_STEP_X * 0.9 and abs(y - spot[1]) < FREE_GAP_Y)

        free = next((spot for spot in spots if not crowd(spot)), None)
        return free or min(spots, key=crowd)

    def arrange(self, user_id: int, log: bool = True, grid=None) -> None:
        """
        Organiza o seu campo: criaturas na fileira de cima (depois da zona do comandante), outras
        permanentes no meio e terrenos embaixo (perto de você), cada fileira centralizada, iguais
        lado a lado. Comandantes na zona do comandante, cartas travadas e presas ficam onde estão.
        `grid`: a grade que o jogador usa (_arrange_grid); as cartas vão para os quadrados dela, com o
        espaçamento próprio de cada tamanho (GRID_STEPS).
        `log=False`: sem linha no registro (a IA do treino organiza o campo dela a cada jogada).
        """
        seat = self._require(user_id)
        owners = {s["user_id"]: s for s in self.data["seats"].values()}
        groups: dict[str, list[tuple[str, dict]]] = {"creature": [], "other": [], "land": []}
        for s in self.data["seats"].values():
            for item in s["zones"]["battlefield"]:
                if (item.get("controller") or s["user_id"]) != user_id or item.get("attached_to") or item.get("locked"):
                    continue
                if item.get("slot") is not None:
                    continue
                card = owners[s["user_id"]]["cards"][item["id"]]
                kind = "other" if item.get("face_down") else _kind_of(card, item)
                groups[kind].append((card["name"], item))
        if not any(groups.values()):
            return
        locked = [
            (item["x"], item["y"])
            for item in self._board_items(user_id)
            if item.get("locked") and item.get("slot") is None
        ]
        grid = _arrange_grid(grid)
        ys = _grid_rows(grid) if grid else (0.0, 0.5, 1.0)
        hosts = {item.get("attached_to") for item in self._all_field()}
        for kind, y, x0 in zip(("creature", "other", "land"), ys, (TOP_X0, FREE_X0, FREE_X0)):
            row = sorted(groups[kind], key=lambda pair: (pair[0].casefold(), pair[1]["id"]))
            blocked = [lx for lx, ly in locked if abs(ly - y) < LOCK_GAP_Y]
            spots = None
            if grid:
                # Virada para baixo, com marcadores ou com algo preso: não conta como cópia (ficaria coberta)
                keys = [
                    item["id"]
                    if item.get("face_down") or item.get("counters") or item["id"] in hosts
                    else (name, bool(item["tapped"]))
                    for name, item in row
                ]
                beside = kind != "land" and y * grid["rows"] < grid["top"]  # ao lado do quadro do comandante
                spots = _grid_spots(keys, grid, grid["left"] if beside else 0, blocked)
            for x, (_, item) in zip(spots or _row_spots(len(row), x0, blocked), row):
                item["x"], item["y"] = round(x, 4), round(y, 4)
        if grid:
            # A tela desenha na ordem da lista: com as cópias em leque, a da direita fica por cima
            order = {item["id"]: (item["y"], item["x"]) for row in groups.values() for _, item in row}
            for s in self.data["seats"].values():
                if any(i["id"] in order for i in s["zones"]["battlefield"]):
                    s["zones"]["battlefield"].sort(key=lambda i: order.get(i["id"], (-1, 0)))
        if log:
            self._log(seat, "arrange")

    def _cmd_slot(self, seat: dict, skip: dict | None = None) -> int:
        """Primeira vaga livre na zona do comandante deste jogador."""
        used = {i.get("slot") for i in seat["zones"]["battlefield"] if i is not skip}
        return next((k for k in range(MAX_CMD_SLOTS) if k not in used), MAX_CMD_SLOTS - 1)

    def _all_field(self):
        for s in self.data["seats"].values():
            yield from s["zones"]["battlefield"]

    def create_token(
        self, user_id: int, name: str, image: str, x=None, y=None, power="", toughness="", back="", helper=False,
        log: bool = True,
    ) -> dict:
        """
        Ficha (imagem do Scryfall) no seu campo. `helper`: carta de ajuda (Monarca, Iniciativa, O Anel,
        Radiação...), que pode ter verso (Dia // Noite). Monarca, Iniciativa e Dia/Noite são únicas:
        criar de novo tira a que estava com outro jogador.
        """
        seat = self._require(user_id)
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80:
            raise ActionError("bad_token")
        if not _token_image(image):
            raise ActionError("bad_token")
        if back and (not isinstance(back, str) or not back.startswith(TOKEN_IMAGE_PREFIX) or len(back) > 300):
            raise ActionError("bad_token")
        helper = helper is True
        took_from = None
        if helper and name.strip() in UNIQUE_HELPERS:
            for s in self.data["seats"].values():
                for item in list(s["zones"]["battlefield"]):
                    c = s["cards"][item["id"]]
                    if c.get("helper") and c["name"] == name.strip():
                        self._detach_from(item)
                        s["zones"]["battlefield"].remove(item)
                        del s["cards"][item["id"]]
                        took_from = None if s is seat else s["name"]
        if sum(1 for c in seat["cards"].values() if c.get("token")) >= MAX_TOKENS:
            raise ActionError("too_many_tokens")
        cid = self._new_id()
        card = {
            "name": name.strip(),
            "image": image,
            "back": back or "",
            "token": True,
            "power": _short(power),
            "toughness": _short(toughness),
        }
        if helper:
            card.update(helper=True, kind="other")
        seat["cards"][cid] = card
        if not _is_num(x) or not _is_num(y):
            x, y = self._free_spot(user_id, card)
        item = _field_item(cid, _clamp01(x, 0.5), _clamp01(y, 0.5), card)
        seat["zones"]["battlefield"].append(item)
        if not log:
            return item
        if helper:
            self._log(seat, "helper", card=name.strip(), owner=took_from)
        else:
            self._log(seat, "token", card=name.strip())
        return item

    # ---- atalhos de carta (tables/card_actions.py) ------------------------------------------

    def card_action(
        self, user_id: int, card_id: str, index, pick=None, n=None, image=None, target=None, player=None, back=None
    ) -> dict | None:
        """
        Usa o atalho `index` da carta: o que o texto dela diz (buscar terreno, criar fichas, comprar...).
        Mágicas (instantâneas e feitiços) usam da mão, do campo (arrastadas para "conjurar"), do
        exílio ou do cemitério e, no último atalho da lista, vão para o cemitério; permanentes usam
        do campo, por quem as controla (inclusive a carta de um oponente que você controla). O custo
        do texto vale junto: sacrificar, pagar vida, virar (já virada, o atalho vale do mesmo jeito:
        a mesa é manual, o jogador pode ter virado antes).

        Busca em duas etapas: sem `pick`, devolve as cartas do grimório que servem (sem mudar nada);
        com `pick` (ids escolhidos), executa. Devolver do cemitério é igual, com as cartas do
        cemitério. Atalhos num alvo recebem a carta do campo em `target`; dano, o jogador em `player`;
        anular vale para o topo da pilha. Fichas recebem a imagem (`image`) escolhida pelo cliente no
        Scryfall; monarca e iniciativa, a imagem e o verso (`back`) da carta de ajuda; quantidade
        variável (X) vem em `n`. Devolve {"pick": [...]} ou {"peek": n} (vidência: o cliente abre o
        topo do grimório) quando há algo para o cliente fazer.
        """
        seat = self._require(user_id)
        owner = self._owner_of(card_id) if isinstance(card_id, str) else None
        if owner is None:
            raise ActionError("not_your_card")
        card = owner["cards"][card_id]
        acts = card.get("acts") or []
        if not isinstance(index, int) or isinstance(index, bool) or not 0 <= index < len(acts):
            raise ActionError("bad_action")
        act = acts[index]
        zone, _ = self._find(owner, card_id)
        spell = bool({"instant", "sorcery"} & set(card.get("types") or ()))
        item = None
        if zone == "battlefield":
            _, item = self._controlled(user_id, card_id)  # de quem controla, mesmo que o dono seja outro
        elif owner is not seat:
            raise ActionError("not_your_card")
        elif not spell:
            raise ActionError("not_on_battlefield")
        elif zone not in ("hand", "exile", "graveyard"):
            raise ActionError("not_in_hand")
        kind = act["k"]
        count = act.get("n", 1) or (n if isinstance(n, int) and not isinstance(n, bool) and 1 <= n <= 20 else None)
        if count is None:
            raise ActionError("bad_amount")
        if kind == "self" and item is None:
            raise ActionError("not_on_battlefield")  # na própria carta: só com ela no campo
        if kind == "search" and pick is None:
            return {"pick": [self._card_obj(seat, c) for c in seat["zones"]["library"] if _search_fits(seat["cards"][c], act)]}
        if kind == "regrow" and pick is None:
            return {"pick": [self._card_obj(seat, c) for c in seat["zones"]["graveyard"] if _regrow_fits(seat["cards"][c], act) and c != card_id]}
        aim = self._action_target(user_id, act, target, player)
        # Primeiro o registro (o desfazer mostra o primeiro da jogada); se o efeito for recusado, ele sai
        seq, size = self.data["seq"], len(self.data["log"])
        extra = {"do": act["do"]} if kind in ("target", "self", "team") else {}
        if act.get("do") == "pump":  # +N/+N até o fim do turno: o registro diz quanto
            extra["p"], extra["t"] = act["p"] * count, act["t"] * count
        elif kind == "helper":
            extra["do"] = "initiative" if act["name"] == "The Initiative" else "monarch"
        elif kind == "untap":
            extra["do"] = "/".join(act["what"])  # "land": o registro diz o que desvirou
        if aim:
            extra["to"] = aim[2]
        self._log(seat, "card_action", card=card["name"], act=kind, n=count, ref=card_id, **extra)
        try:
            return self._apply_action(user_id, seat, card_id, card, act, index, count, item, spell, pick, image, aim, back)
        except ActionError:
            # Os efeitos conferem tudo antes de mexer: só o registro precisa sair
            del self.data["log"][size:]
            self.data["seq"] = seq
            raise

    def _action_target(self, user_id: int, act: dict, target, player) -> tuple | None:
        """
        Alvo do atalho, conferido antes de mexer em qualquer coisa: ("card", (dono, item), nome) para
        uma carta do campo que serve, ("player", lugar, nome) para dano ou perda de vida de um
        jogador, ("stack", item da pilha, nome) para anular o topo da pilha; None sem alvo.
        """
        if act["k"] == "counter":
            stack = self.data.get("stack") or []
            if not stack:
                raise ActionError("stack_empty")
            entry = stack[-1]
            owner = self.seat_of(entry["uid"])
            card = owner["cards"].get(entry["card"]) if owner and entry.get("card") else None
            if not _stack_fits(entry, card, act, user_id):
                raise ActionError("bad_target")
            return "stack", entry, entry["name"] or None
        if act["k"] == "target":
            owner, item = self._on_field(str(target)) if isinstance(target, str) else (None, None)
            if item is None:
                raise ActionError("bad_target")
            if not _target_fits(owner["cards"].get(item["id"]), item, act, owner["user_id"], user_id):
                raise ActionError("bad_target")
            name = None if item.get("face_down") else owner["cards"][item["id"]]["name"]
            return "card", (owner, item), name
        if act["k"] in ("damage", "lose"):
            seat = self.seat_of(player) if isinstance(player, int) and not isinstance(player, bool) else None
            if seat is None:
                raise ActionError("bad_target")
            return "player", seat, seat["name"]
        return None

    def _apply_action(
        self, user_id, seat, card_id, card, act, index, count, item, spell, pick, image, aim=None, back=None
    ) -> dict | None:
        kind, acts = act["k"], card["acts"]
        result = None
        if kind == "search":
            self._do_search(seat, act, pick)
        elif kind == "tokens":
            self._do_tokens(user_id, act, count, image)
        elif kind == "counters":
            for s in self.data["seats"].values():
                for it in s["zones"]["battlefield"]:
                    mine = (it.get("controller") or s["user_id"]) == user_id
                    if mine and _kind_of(s["cards"].get(it["id"]), it) == "creature" and not (act.get("other") and it is item):
                        it["counters"]["+1/+1"] = min(999, it["counters"].get("+1/+1", 0) + count)
        elif kind == "draw":
            self.draw(user_id, count)
        elif kind == "mill":
            self.draw_to(user_id, count, "graveyard")
        elif kind in ("scry", "surveil", "look"):
            result = {"peek": count}
        elif kind == "drain":
            lost = 0
            for s in self.data["seats"].values():
                if s is not seat:
                    before = s["life"]
                    s["life"] = max(-LIFE_LIMIT, s["life"] - count)
                    lost += before - s["life"]
            gain = lost if act.get("gain_lost") else count if act.get("gain_x") else act.get("gain", 0)
            seat["life"] = min(LIFE_LIMIT, seat["life"] + gain)
        elif kind == "gain":
            seat["life"] = min(LIFE_LIMIT, seat["life"] + count)
        elif kind == "wipe":
            self._do_wipe(user_id, act, card_id)
        elif kind == "target":
            self._do_target(user_id, act, count, *aim[1])
        elif kind == "self":
            self._do_target(user_id, act, count, self._owner_of(card_id), item)
        elif kind == "team":
            self._do_team(user_id, act, item)
        elif kind == "damage":
            aim[1]["life"] = max(-LIFE_LIMIT, aim[1]["life"] - count)
        elif kind == "lose":  # "target opponent loses 2 life and you gain 2 life"
            aim[1]["life"] = max(-LIFE_LIMIT, aim[1]["life"] - count)
            seat["life"] = min(LIFE_LIMIT, seat["life"] + act.get("gain", 0))
        elif kind == "regrow":
            self._do_regrow(seat, act, pick, card_id)
        elif kind == "impulse":  # exilar do topo (o registro do exílio mostra quais)
            self.draw_to(user_id, count, "exile")
        elif kind == "counter":
            self.unstack(user_id, aim[1]["sid"], act.get("to", "graveyard"), log=False)
        elif kind == "helper":  # monarca ou iniciativa: a que estava com outro jogador sai
            self.create_token(user_id, act["name"], image, back=back or "", helper=True, log=False)
        elif kind == "untap":
            self._do_untap(user_id, act, item)
        else:
            raise ActionError("bad_action")
        # Custo: vida, virar e sacrificar (a carta vai para o cemitério depois do efeito). Virar para
        # pagar uma habilidade não gera mana (só virar a carta à mão, para pagar uma mágica)
        if act.get("life"):
            seat["life"] = max(-LIFE_LIMIT, seat["life"] - act["life"])
        owner = self._owner_of(card_id)
        if item is not None and act.get("tap") and not act.get("sac") and owner is not None and not item["tapped"]:
            item["tapped"] = True
        if owner is not None:
            where, _ = self._find(owner, card_id)
            last = index == len(acts) - 1 or act.get("mode")  # um modo de "Choose one" gasta a mágica
            if (act.get("sac") and where == "battlefield") or (spell and last and where != "graveyard"):
                self.move(user_id, card_id, "graveyard", log=False)
        return result

    def _do_search(self, seat: dict, act: dict, pick) -> None:
        """Cartas escolhidas na busca: para o campo (viradas, se o texto pede), a mão ou o topo; embaralha."""
        library = seat["zones"]["library"]
        if not isinstance(pick, list) or len(pick) > act["n"]:
            raise ActionError("bad_pick")
        # Menos que o pedido só com "up to" ou quando não há cartas que sirvam (não achou: só embaralha)
        if len(pick) < act["n"] and not act.get("upto"):
            if len(pick) < min(act["n"], sum(1 for c in library if _search_fits(seat["cards"][c], act))):
                raise ActionError("bad_pick")
        ids = list(dict.fromkeys(str(c) for c in pick))
        if len(ids) != len(pick) or any(c not in library or not _search_fits(seat["cards"][c], act) for c in ids):
            raise ActionError("bad_pick")
        for c in ids:
            library.remove(c)
        if not act.get("noshuffle"):
            _random.shuffle(library)
        shown = []
        for i, cid in enumerate(ids):
            to = act["to"][min(i, len(act["to"]) - 1)]
            card = seat["cards"][cid]
            if to.startswith("field"):
                x, y = self._free_spot(seat["user_id"], card)
                item = _field_item(cid, x, y, card)
                if to == "field_tapped":
                    item["tapped"] = True
                seat["zones"]["battlefield"].append(item)
                shown.append(card["name"])
            elif to == "top":
                library.insert(0, cid)
            else:
                seat["zones"]["hand"].append(cid)
        self._log(seat, "search_put", n=len(ids), text=", ".join(shown) if shown else None)

    def _do_target(self, user_id: int, act: dict, count: int, owner: dict, item: dict) -> None:
        """
        Na carta escolhida (ou na própria, nos atalhos "self"): destruir, exilar, devolver à mão,
        virar, desvirar, pôr marcadores, +N/+N até o fim do turno, criar cópias (fichas), fazer
        sair e voltar (blink) ou mandar para o grimório do dono (topo, fundo ou embaralhada).
        """
        do = act["do"]
        if do in ("destroy", "exile", "bounce"):
            to = {"destroy": "graveyard", "exile": "exile", "bounce": "hand"}[do]
            self.move(user_id, item["id"], to, log=False)
        elif do in ("tap", "untap"):
            # Virar ou desvirar por efeito não mexe na mana: virar o terreno de outro não dá mana a
            # ele, e desvirar o seu ("untap target Forest") é para gerar de novo, não devolver a que gerou
            item["tapped"] = do == "tap"
        elif do == "tuck":
            self._tuck(user_id, act, owner, item)
        elif do == "counters":
            counters = item["counters"]
            kind = act.get("c", "+1/+1")
            if kind not in counters and len(counters) >= MAX_COUNTER_KINDS:
                raise ActionError("bad_counter")
            counters[kind] = min(999, counters.get(kind, 0) + count)
        elif do == "pump":
            _pump(item, owner["cards"].get(item["id"]), act["p"] * count, act["t"] * count)
        elif do == "copy":
            seat = self.seat_of(user_id)
            if sum(1 for c in seat["cards"].values() if c.get("token")) + count > MAX_TOKENS:
                raise ActionError("too_many_tokens")
            for _ in range(count):
                self.clone(user_id, item["id"], log=False)
        elif do == "blink":
            self._blink(user_id, act, owner, item)
        else:
            raise ActionError("bad_action")

    def _blink(self, user_id: int, act: dict, owner: dict, item: dict) -> None:
        """
        Sai e volta (Ephemerate, Conjurer's Closet): a carta volta nova, no mesmo lugar e sob o
        controle do dono, sem marcadores e sem o que estava preso nela. Ficha exilada some.
        """
        card = owner["cards"][item["id"]]
        if card.get("token"):
            self.move(user_id, item["id"], "exile", log=False)
            return
        field = owner["zones"]["battlefield"]
        field.remove(item)
        self._detach_from(item)
        back = _field_item(item["id"], item["x"], item["y"], card)
        if act.get("tapped"):
            back["tapped"] = True
        field.append(back)

    def _tuck(self, user_id: int, act: dict, owner: dict, item: dict) -> None:
        """
        Para o grimório do dono (Condemn: fundo; Chaos Warp: embaralhada nele). O comandante vai para
        a zona de comando, que é o que o dono escolhe quase sempre (e tirá-lo do grimório daria trabalho).
        """
        card = owner["cards"][item["id"]]
        if card.get("commander") and not card.get("token"):
            field = owner["zones"]["battlefield"]
            field.remove(item)
            self._detach_from(item)
            back = _field_item(item["id"], CMD_X, 0.0, card)
            back["slot"] = self._cmd_slot(owner)
            field.append(back)
            return
        self.move(user_id, item["id"], "library", position="bottom" if act["pos"] == "bottom" else "top", log=False)
        if act["pos"] == "shuffle":
            _random.shuffle(owner["zones"]["library"])

    def _do_untap(self, user_id: int, act: dict, source: dict | None) -> None:
        """
        Desvira tudo de um tipo que você controla ("untap all lands you control"; "other": menos a
        própria). Como no desvirar por efeito, a mana que as cartas já geraram fica.
        """
        for s in self.data["seats"].values():
            for it in s["zones"]["battlefield"]:
                if not it["tapped"] or it.get("slot") is not None or (act.get("other") and it is source):
                    continue
                if (it.get("controller") or s["user_id"]) == user_id and _types_fit(_field_types(s["cards"].get(it["id"]), it), act["what"]):
                    it["tapped"] = False

    def _do_team(self, user_id: int, act: dict, source: dict | None) -> None:
        """+N/+N até o fim do turno nas suas criaturas ("other": menos a própria), nas dos oponentes ou em todas."""
        who = act.get("who", "you")
        for s in self.data["seats"].values():
            for it in s["zones"]["battlefield"]:
                card = s["cards"].get(it["id"])
                if it.get("slot") is not None or not _is_creature(card, it):
                    continue
                mine = (it.get("controller") or s["user_id"]) == user_id
                if (who == "you" and not mine) or (who == "opp" and mine) or (act.get("other") and it is source):
                    continue
                _pump(it, card, act["p"], act["t"])

    def _do_regrow(self, seat: dict, act: dict, pick, source: str) -> None:
        """Cartas escolhidas no cemitério: para a mão ou para o campo (viradas, se o texto pede)."""
        graveyard = seat["zones"]["graveyard"]
        if not isinstance(pick, list) or len(pick) > act["n"]:
            raise ActionError("bad_pick")
        ids = list(dict.fromkeys(str(c) for c in pick))
        if len(ids) != len(pick) or any(
            c not in graveyard or c == source or not _regrow_fits(seat["cards"][c], act) for c in ids
        ):
            raise ActionError("bad_pick")
        shown = []
        for cid in ids:
            graveyard.remove(cid)
            card = seat["cards"][cid]
            shown.append(card["name"])
            if act["to"].startswith("field"):
                x, y = self._free_spot(seat["user_id"], card)
                item = _field_item(cid, x, y, card)
                if act["to"] == "field_tapped":
                    item["tapped"] = True
                seat["zones"]["battlefield"].append(item)
            else:
                seat["zones"]["hand"].append(cid)
        if shown:
            self._log(seat, "regrow_put", n=len(shown), to=act["to"], text=", ".join(shown))

    def _do_tokens(self, user_id: int, act: dict, count: int, image) -> None:
        if not _token_image(image):
            raise ActionError("bad_token")
        seat = self.seat_of(user_id)
        if sum(1 for c in seat["cards"].values() if c.get("token")) + count > MAX_TOKENS:
            raise ActionError("too_many_tokens")
        for _ in range(count):
            item = self.create_token(user_id, act["name"], image, power=act.get("p", ""), toughness=act.get("t", ""), log=False)
            if act.get("tapped"):
                item["tapped"] = True

    def _do_wipe(self, user_id: int, act: dict, source: str) -> None:
        """Destrói (ou exila) tudo do tipo em todos os campos; cada carta vai para a zona do dono."""
        want = set(act["what"])
        doomed = []
        for s in self.data["seats"].values():
            for it in s["zones"]["battlefield"]:
                c = s["cards"].get(it["id"]) or {}
                if it["id"] == source and act.get("other"):
                    continue
                types = set(c.get("types") or ()) or {_kind_of(c, it)}
                if ("nonland" in want and "land" not in types) or (want & types):
                    doomed.append(it["id"])
        for cid in doomed:
            if self._owner_of(cid) is not None:
                self.move(user_id, cid, act["to"], log=False)

    def clone(self, user_id: int, card_id: str, log: bool = True, n: int = 1) -> None:
        """
        Cópias (fichas) de uma carta do campo (sua ou de um oponente), de 1 a MAX_CLONES de uma vez;
        as cópias entram no seu campo, em escadinha a partir da original.
        """
        seat = self._require(user_id)
        owner, item = self._on_field(card_id)
        if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= MAX_CLONES:
            raise ActionError("bad_amount")
        tokens = sum(1 for c in seat["cards"].values() if c.get("token"))
        if tokens + n > MAX_TOKENS:
            raise ActionError("too_many_tokens")
        src = owner["cards"][card_id]
        here = owner is seat and not item.get("controller")
        for k in range(1, n + 1):
            cid = self._new_id()
            card = {**src, "token": True, "commander": False}
            seat["cards"][cid] = card
            x, y = (item["x"] + 0.04 * k, item["y"] + 0.06 * k) if here else self._free_spot(user_id, card)
            copy = _field_item(cid, min(1.0, x), min(1.0, y), card)
            copy["stats"] = dict(item["stats"]) if item.get("stats") else copy["stats"]  # copia como está agora
            if copy["stats"] and item.get("eot"):  # ... menos o "+N/+N até o fim do turno", que não se copia
                copy["stats"]["p"] -= item["eot"]["p"]
                copy["stats"]["t"] -= item["eot"]["t"]
            if item.get("face_down"):  # cópia de uma virada para baixo também é: não conta qual é a carta
                copy.update(_FACE_DOWN, eyes=sorted(u for u in _eyes(owner, item) if u))
            seat["zones"]["battlefield"].append(copy)
        if log:
            self._log(seat, "clone", card=None if item.get("face_down") else src["name"], n=n if n > 1 else None)

    def roll(self, user_id: int, sides: int) -> None:
        seat = self._require(user_id)
        if not 2 <= sides <= MAX_DIE:
            raise ActionError("bad_die")
        n = _random.randint(1, sides)
        self._log(seat, "roll", sides=sides, n=n)
        if sides == 20:  # Snake Eyes: 1 no d20 vezes seguidas (outro dado no meio não quebra)
            ach = _ach(seat)
            ach["ones"] = ach["ones"] + 1 if n == 1 else 0
            if ach["ones"] >= SNAKE_EYES_ROLLS:
                ach["ones"] = 0
                self.achieve(user_id, "snake_eyes")

    def play_sound(self, user_id: int, sound: dict) -> None:
        """
        Soundboard: toca um som para a mesa toda (`sound`: {"id", "name", "emoji"} de tables/sounds.py).
        Vai para o registro, que é por onde todos recebem; cada um muta no próprio navegador.
        """
        seat = self._require(user_id)
        now = time.monotonic()
        if now - self._sounded.get(user_id, 0.0) < SOUND_COOLDOWN:
            raise ActionError("too_fast")
        self._sounded[user_id] = now
        self._log(seat, "sound", sound=sound["id"], card=sound["name"], what=sound.get("emoji") or None)

    def signal(self, user_id: int, what) -> None:
        """
        Aviso rápido para a mesa (como no untap.in): "alert" (espera, tenho uma resposta) ou "ok"
        (sem resposta, pode seguir). Aparece para todos por um instante; vale o mesmo intervalo da
        sacudida para ninguém encher a tela.
        """
        seat = self._require(user_id)
        if what not in ("alert", "ok"):
            raise ActionError("bad_signal")
        self._cooldown(user_id)
        self._log(seat, "signal", what=what)

    def chat(self, user_id: int, text: str) -> None:
        seat = self._require(user_id)
        text = text.strip() if isinstance(text, str) else ""
        if not 1 <= len(text) <= CHAT_MAX:
            raise ActionError("bad_message")
        self._log(seat, "chat", text=text)

    def whisper(self, user_id: int, to_id, text) -> None:
        """Cochicho: mensagem só para um jogador da mesa (os outros não veem nem que houve)."""
        seat = self._require(user_id)
        target = self.seat_of(to_id) if isinstance(to_id, int) and not isinstance(to_id, bool) else None
        if target is None or target is seat:
            raise ActionError("bad_player")
        text = text.strip() if isinstance(text, str) else ""
        if not 1 <= len(text) <= CHAT_MAX:
            raise ActionError("bad_message")
        self.whisper_seq += 1
        # after: o último registro do log quando foi mandado (o chat encaixa o cochicho ali)
        self.whispers.append({"id": self.whisper_seq, "from": user_id, "to": target["user_id"], "text": text,
                              "after": self.data["seq"]})
        del self.whispers[:-WHISPER_KEEP]

    def whisper_view(self, viewer_id: int | None) -> list[dict]:
        out = []
        for w in self.whispers:
            if viewer_id not in (w["from"], w["to"]):
                continue
            a, b = self.seat_of(w["from"]), self.seat_of(w["to"])
            if a is None or b is None:
                continue  # alguém saiu da mesa
            out.append({**w, "from_name": a["name"], "to_name": b["name"], "seat": a["seat"]})
        return out

    def spectator_chat(self, user_id: int, name: str, text) -> None:
        """
        Mensagem de quem está assistindo: vai para o chat de todos marcada como de espectador
        (cadeira 0). Não conta como ação de jogo (não entra no desfazer nem no "Tudo" do log).
        """
        if user_id not in self.spectators:
            raise ActionError("not_spectating")
        text = text.strip() if isinstance(text, str) else ""
        if not 1 <= len(text) <= CHAT_MAX:
            raise ActionError("bad_message")
        self._cooldown(user_id)
        self._log({"name": name, "seat": 0}, "spectator_chat", text=text)

    def pass_turn(self, user_id: int) -> None:
        """
        Passa o turno para o próximo jogador sentado (na ordem das cadeiras), pulando quem está
        ausente. Sem turno ainda, quem aperta começa. Só quem está com o turno passa, a não ser
        que ele esteja desconectado ou ausente: aí qualquer um passa por ele.
        """
        seat = self._require(user_id)
        turn = self.data["turn"]
        active = turn["player"]
        seats = sorted(self.data["seats"].values(), key=lambda s: s["seat"])
        if active is None and self.start_lock():
            raise ActionError("start_wait")
        if active is None or self.seat_of(active) is None:
            nxt = seat
        else:
            passing = self.seat_of(active)
            team = {s["user_id"] for s in self.unit_of(passing)} if self.teams else {active}
            if (
                not team & self.mates(user_id)
                and self.online_count(active) > 0
                and not passing.get("afk")
                and not passing.get("out")
            ):
                raise ActionError("not_your_turn")
            for s in self.unit_of(passing) if self.teams else (passing,):
                s["opening"] = False  # passou o primeiro turno: acabou a fase de mão inicial
            # Próximo lado na roda, pulando os ausentes e quem desistiu (todos ausentes: o próximo mesmo)
            nxt = self._next_in_ring(passing)
        self._start_turn(seat, nxt, active)

    def _start_turn(self, seat: dict, nxt: dict, active: int | None) -> None:
        """Começa o turno de `nxt` (`seat` é quem fez a ação; `active`, de quem era o turno)."""
        turn = self.data["turn"]
        seats = sorted(self.data["seats"].values(), key=lambda s: s["seat"])
        now = time.time()
        # Quanto durou o turno que acabou (o primeiro turno não tem anterior)
        took = round(now - turn["started_at"]) if active is not None and turn.get("started_at") else None
        if not self.data.get("game_started"):
            self.data["game_started"] = now  # horas jogadas: a partida começa no primeiro turno
        # Rodada: conta uma volta na mesa cada vez que a vez passa (ou pula) pela cadeira de quem começou
        if active is None or not turn.get("first"):
            turn["first"], turn["round"] = nxt["seat"], 1
        elif nxt["user_id"] != active and (prev := self.seat_of(active)) is not None:
            ring = max(s["seat"] for s in seats) + 1
            rel = lambda n: (n - turn["first"]) % ring  # noqa: E731 - posição na volta, a partir de quem começou
            if rel(nxt["seat"]) <= rel(prev["seat"]):
                turn["round"] = turn.get("round", 1) + 1
        revealing = self.decks_hidden
        turn["player"] = nxt["user_id"]
        if self.teams:
            turn["team"] = nxt.get("team") or 1  # Two-Headed Giant: a dupla inteira está com a vez
        turn["number"] += 1
        turn["started_at"] = now
        turn["phase"] = PHASES[0]
        turn["lands"] = {}  # terrenos jogados neste turno, por jogador
        if revealing:  # decks escondidos até agora: o registro conta o deck de cada um
            for s in seats:
                if s.get("deck"):
                    self._log(s, "reveal_deck", deck=s["deck"]["name"])
        for s in self.unit_of(nxt) if self.teams else (nxt,):
            _ach(s)["turns"] += 1  # turnos próprios (Speedrun)
        for s in seats:  # a mana que sobrou se perde quando o turno acaba, e o "+N/+N até o fim do turno"
            s["mana"] = {}
            for it in s["zones"]["battlefield"]:
                if "eot" in it:
                    _end_of_turn(it)
        extra = {"took": took} if took is not None else {}
        if active is not None:
            self._replay_turn(turn["number"] - 1, self.seat_of(active), took)
        self._log(seat, "turn", next=nxt["name"], n=turn["number"], **extra)

    def roll_start(self, user_id: int, seats_too: bool = False) -> None:
        """
        Sorteio de quem começa: um d20 para cada jogador sentado; empate no maior rola de novo, só
        entre os empatados. Com `seats_too` os lugares também mudam: quem tirou mais fica no primeiro
        e a roda segue do maior para o menor (empate fora do topo: sorteio). Quem ganha começa o
        turno 1 na hora. O registro guarda todas as rolagens ("roll_start").
        """
        seat = self._require(user_id)
        turn = self.data["turn"]
        if turn["player"] is not None or turn["number"]:
            raise ActionError("already_started")
        if self.start_lock():
            raise ActionError("start_wait")
        seats = sorted(self.data["seats"].values(), key=lambda s: s["seat"])
        if len(seats) < 2:
            raise ActionError("need_players")
        self._cooldown(user_id)
        rolls = {s["user_id"]: [_random.randint(1, 20)] for s in seats}
        leaders = list(rolls)
        for _ in range(START_ROUNDS):
            best = max(rolls[u][-1] for u in leaders)
            leaders = [u for u in leaders if rolls[u][-1] == best]
            if len(leaders) == 1:
                break
            for u in leaders:
                rolls[u].append(_random.randint(1, 20))
        winner = leaders[0] if len(leaders) == 1 else _random.choice(leaders)
        tiebreak = {u: _random.random() for u in rolls}
        order = sorted(seats, key=lambda s: (s["user_id"] == winner, rolls[s["user_id"]], tiebreak[s["user_id"]]), reverse=True)
        if seats_too:
            for s, number in zip(order, sorted(s["seat"] for s in seats)):
                s["seat"] = number
        self._log(
            seat,
            "roll_start",
            rolls=[{"name": s["name"], "seat": s["seat"], "n": rolls[s["user_id"]]} for s in order],
            winner=order[0]["name"],
            seats=bool(seats_too),
        )
        self._start_turn(seat, order[0], None)

    def _count_land(self, user_id: int, played: bool | None = None) -> None:
        """
        "Já joguei um terreno neste turno?": terreno da mão para o campo soma 1 para o dono (só com
        um turno rolando); `played` marca (1) ou desmarca (0) à mão. Zera a cada turno novo.
        """
        turn = self.data["turn"]
        if turn["player"] is None:
            return
        # Dicionário novo a cada mudança: a foto enviada aos jogadores (view) copia o turno por cima,
        # e mudar este no lugar deixava a foto antiga igual à nova (a atualização não saía)
        lands = dict(turn.get("lands") or {})
        key = str(user_id)
        lands[key] = (1 if played else 0) if played is not None else lands.get(key, 0) + 1
        if not lands[key]:
            del lands[key]
        turn["lands"] = lands

    def set_land(self, user_id: int, played) -> None:
        """Marca ou desmarca à mão o terreno do turno (botão "Terreno" da mesa)."""
        seat = self._require(user_id)
        if not isinstance(played, bool):
            raise ActionError("bad_land")
        if self.data["turn"]["player"] is None:
            raise ActionError("no_turn")
        self._count_land(seat["user_id"], played)

    def set_phase(self, user_id: int, phase) -> None:
        """Marca a fase do turno (barra de fases). Só quem está com o turno muda."""
        self._require(user_id)
        turn = self.data["turn"]
        if phase not in PHASES:
            raise ActionError("bad_phase")
        if turn["player"] is None:
            raise ActionError("no_turn")
        if turn["player"] not in self.mates(user_id):
            raise ActionError("not_your_turn")
        turn["phase"] = phase

    def start_lock(self, now: float | None = None) -> dict | None:
        """
        Mesa de liga de torneio antes do primeiro turno: o que falta para poder começar (None: pode).
        Começa com todos do pod sentados, ou START_WAIT segundos depois que o 2º sentou. `left`:
        segundos que faltam (None: ainda não há 2 sentados). Guarda a hora em que ficaram 2.
        """
        tour = self.data.get("tournament")
        if not tour or tour.get("kind") != "league" or self.data["turn"]["number"] > 0:
            return None
        seated, needed = len(self.data["seats"]), len(tour.get("players") or ())
        if seated >= needed:
            return None
        if seated < 2:
            self.data.pop("two_seated_at", None)  # alguém saiu: o prazo recomeça quando houver 2 de novo
            return {"seated": seated, "needed": needed, "left": None}
        now = now if now is not None else time.time()
        since = self.data.setdefault("two_seated_at", now)
        left = START_WAIT - (now - since)
        if left <= 0:
            return None
        return {"seated": seated, "needed": needed, "left": int(left) + 1}

    def claim_dealt(self, user_id: int, deck: dict) -> None:
        """Marca o deck do sorteio como pego por este jogador (se veio da lista do sorteio)."""
        for entry in self.data["dealt"]:
            if entry["deck"]["kind"] == deck["kind"] and entry["deck"]["ref"] == deck["ref"] and not entry.get("claimed"):
                entry["claimed"] = user_id
                return

    def dealt_for(self, user_id: int) -> dict | None:
        """Deck que o sorteio deu para esta conta (salas online, onde o jogador tem conta)."""
        return next(
            (e["deck"] for e in self.data["dealt"] if e.get("user_id") == user_id and not e.get("claimed")),
            None,
        )

    def _new_id(self) -> str:
        cid = f"c{self.data['next_id']}"
        self.data["next_id"] += 1
        return cid

    def _card_obj(self, seat: dict, cid: str) -> dict:
        c = seat["cards"][cid]
        return _zone_card(cid, c)

    # ---- em que turno cada carta chegou onde está ----------------------------------------

    def stamp_zones(self) -> None:
        """
        Depois de cada ação: guarda o turno em que cada carta chegou à zona pública em que está
        (campo, cemitério, exílio, reveladas). Mexer a carta dentro do campo não conta como chegar.
        """
        n = self.data["turn"]["number"]
        for seat in self.data["seats"].values():
            old = seat.get("where") or {}
            new = {}
            for z in ("battlefield", "graveyard", "exile", "revealed"):
                for entry in seat["zones"][z]:
                    cid = entry["id"] if z == "battlefield" else entry
                    was = old.get(cid)
                    new[cid] = was if was and was[0] == z else [z, n]
            if new != old:
                seat["where"] = new

    # ---- ordenar a mão --------------------------------------------------------------------

    def sort_hand(self, user_id: int, by) -> None:
        """Ordena a sua mão por tipo, cor ou custo (terrenos sempre no fim). Sem registro no log."""
        seat = self._require(user_id)
        if by not in HAND_SORTS:
            raise ActionError("bad_sort")
        cards = seat["cards"]

        def key(cid):
            c = cards[cid]
            cost = c.get("cost") or ""
            land = c.get("kind") == "land"
            value = _cost_value(cost)
            colors = _cost_colors(cost)
            if by == "type":
                types = c.get("types") or ()
                first = (min((_TYPE_ORDER[t] for t in types if t in _TYPE_ORDER), default=len(_TYPE_ORDER)), 0)
            elif by == "color":
                # Uma cor (na ordem WUBRG), depois as de várias cores, depois as incolores
                first = (0, "WUBRG".index(colors)) if len(colors) == 1 else (1 if colors else 2, 0)
            else:
                first = (value, 0)
            return (land, first, value, c["name"].casefold(), cid)

        seat["zones"]["hand"].sort(key=key)

    # ---- revelar do topo até achar (cascata, descobrir) ------------------------------------

    def reveal_next(self, user_id: int) -> None:
        """Vira a carta do topo do grimório para as reveladas (todos veem), uma de cada vez."""
        seat = self._require(user_id)
        library = seat["zones"]["library"]
        if not library:
            raise ActionError("library_empty")
        if len(seat["zones"]["revealed"]) >= 60:
            raise ActionError("too_many_revealed")
        cid = library.pop(0)
        seat["zones"]["revealed"].append(cid)
        card = seat["cards"][cid]
        self._log(seat, "reveal_next", card=card["name"], image=card["image"], ref=cid,
                  n=len(seat["zones"]["revealed"]))

    def reveal_bottom(self, user_id: int) -> None:
        """As reveladas que sobraram vão para o fundo do grimório em ordem aleatória."""
        seat = self._require(user_id)
        left = seat["zones"]["revealed"]
        if not left:
            raise ActionError("nothing_revealed")
        _random.shuffle(left)
        seat["zones"]["library"].extend(left)
        n = len(left)
        seat["zones"]["revealed"] = []
        self._log(seat, "reveal_bottom", n=n)

    def reveal_back(self, user_id: int) -> None:
        """Para de revelar: as reveladas que sobraram voltam ao topo do grimório, na ordem em que estavam."""
        seat = self._require(user_id)
        left = seat["zones"]["revealed"]
        if not left:
            raise ActionError("nothing_revealed")
        seat["zones"]["library"][:0] = left
        seat["zones"]["revealed"] = []
        self._log(seat, "reveal_back", n=len(left))

    # ---- pedir uma carta do grimório de outro jogador ----------------------------------------

    def _prune_library(self) -> None:
        now = time.time()
        for uid, req in list(self.library_requests.items()):
            if now - req["at"] > LIBRARY_TIMEOUT or self.seat_of(req["to"]) is None or self.seat_of(uid) is None:
                del self.library_requests[uid]

    def request_library(self, user_id: int, to_id, dest, n=None) -> None:
        """
        Pede ao dono para pegar uma carta do grimório dele (efeitos de roubar do grimório): `dest`
        "up" (no exílio dele, virada para cima, e você pode jogá-la), "down" (no seu lado, virada
        para baixo) ou "battlefield" (no seu campo, sob o seu controle). `n`: só as N do topo
        (None: o grimório todo, embaralhado depois). O dono aceita ou recusa.
        """
        seat = self._require(user_id)
        target = self.seat_of(to_id) if isinstance(to_id, int) and not isinstance(to_id, bool) else None
        if target is None or target is seat or not target["deck"]:
            raise ActionError("bad_player")
        if dest in LIBRARY_PLAY:
            n = 1
        if dest not in LIBRARY_TO + LIBRARY_PLAY or (n is not None and (not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= 20)):
            raise ActionError("bad_amount")
        if not target["zones"]["library"]:
            raise ActionError("library_empty")
        self._prune_library()
        if user_id in self.library_requests:
            raise ActionError("library_pending")
        self.library_requests[user_id] = {"to": to_id, "dest": dest, "n": n, "at": time.time(), "granted": False}
        self._log(seat, "library_ask", target=target["name"], to=dest, n=n)

    def answer_library(self, user_id: int, from_id, accept) -> None:
        """O dono do grimório aceita ou recusa; quem pediu também pode desistir (from_id = ele mesmo)."""
        seat = self._require(user_id)
        self._prune_library()
        uid = from_id if isinstance(from_id, int) and not isinstance(from_id, bool) else None
        req = self.library_requests.get(uid)
        if req is None or user_id not in (req["to"], uid):
            raise ActionError("no_library_request")
        if user_id == uid or accept is not True:
            del self.library_requests[uid]
            if user_id != uid:
                self._log(seat, "library_no", target=self.seat_of(uid)["name"])
            return
        if req["granted"]:
            return
        if req["dest"] in LIBRARY_PLAY:
            del self.library_requests[uid]
            self._play_top(seat, self.seat_of(uid), req["dest"])
            return
        req["granted"], req["at"] = True, time.time()
        self._log(seat, "library_yes", target=self.seat_of(uid)["name"])

    def _play_top(self, owner: dict, asker: dict, dest: str) -> None:
        """O dono deixou: a carta do topo do grimório dele vai direto para o campo combinado."""
        library = owner["zones"]["library"]
        if not library:
            raise ActionError("library_empty")
        cid = library.pop(0)
        card = owner["cards"][cid]
        up, mine = dest == "play_up", dest == "play_mine"
        x, y = self._free_spot((asker if mine else owner)["user_id"], card if up else {"kind": "creature"})
        item = _field_item(cid, x, y, card)
        if not up:
            item.update(_FACE_DOWN, stats={"p": 2, "t": 2}, counters={}, eyes=[asker["user_id"]] if mine else [])
        if mine:
            item["controller"] = asker["user_id"]
        owner["zones"]["battlefield"].append(item)
        self._log(owner, "library_play", target=asker["name"], to=dest,
                  card=card["name"] if up else None, ref=cid if up else None)

    def library_cards(self, user_id: int) -> tuple[int, list[dict]]:
        """O grimório (ou as N do topo) que o dono deixou você ver: (dono, cartas)."""
        self._require(user_id)
        self._prune_library()
        req = self.library_requests.get(user_id)
        if req is None or not req["granted"]:
            raise ActionError("no_library_request")
        owner = self.seat_of(req["to"])
        ids = owner["zones"]["library"]
        ids = ids[: req["n"]] if req["n"] else sorted(ids, key=lambda c: (owner["cards"][c]["name"].casefold(), c))
        return req["to"], [_zone_card(cid, owner["cards"][cid]) for cid in ids]

    def take_library(self, user_id: int, card_id) -> None:
        """Pega a carta escolhida do grimório do outro jogador, para o destino combinado no pedido."""
        seat = self._require(user_id)
        self._prune_library()
        req = self.library_requests.get(user_id)
        if req is None or not req["granted"]:
            raise ActionError("no_library_request")
        owner = self.seat_of(req["to"])
        library = owner["zones"]["library"]
        allowed = library[: req["n"]] if req["n"] else library
        if not isinstance(card_id, str) or card_id not in allowed:
            raise ActionError("card_missing")
        del self.library_requests[user_id]
        library.remove(card_id)
        card = owner["cards"][card_id]
        dest = req["dest"]
        if dest == "up":
            owner["zones"]["exile"].append(card_id)
            owner.setdefault("lent", {})[card_id] = user_id
        else:
            x, y = self._free_spot(user_id, card if dest == "battlefield" else None)
            item = _field_item(card_id, x, y, card)
            item["controller"] = user_id
            if dest == "down":
                item.update(face_down=True, stats=None, counters={})
            owner["zones"]["battlefield"].append(item)
        if not req["n"]:
            _random.shuffle(library)
        self._log(seat, "library_take", target=owner["name"], to=dest,
                  card=None if dest == "down" else card["name"], ref=None if dest == "down" else card_id)

    def library_view(self, viewer_id: int) -> list[dict]:
        """Pedidos de carta do grimório que esta conta fez ou precisa responder."""
        self._prune_library()
        out = []
        for uid, req in self.library_requests.items():
            if viewer_id not in (uid, req["to"]):
                continue
            out.append({
                "from": uid,
                "from_name": self.seat_of(uid)["name"],
                "to": req["to"],
                "to_name": self.seat_of(req["to"])["name"],
                "dest": req["dest"],
                "n": req["n"],
                "granted": req["granted"],
                "until": round(req["at"] + LIBRARY_TIMEOUT, 1),
            })
        return out

    # ---- caixas no campo ------------------------------------------------------------------

    def _box(self, seat: dict, box_id) -> dict:
        box = next((b for b in seat.get("boxes") or () if b["id"] == box_id), None)
        if box is None:
            raise ActionError("no_box")
        return box

    def box_add(self, user_id: int, x, y, w, h, label) -> None:
        """Caixa nova no seu campo (fração do campo: canto de cima à esquerda, largura e altura)."""
        seat = self._require(user_id)
        boxes = seat.setdefault("boxes", [])
        if len(boxes) >= MAX_BOXES:
            raise ActionError("too_many_boxes")
        n = seat.get("next_box", 0) + 1
        seat["next_box"] = n
        box = {"id": f"b{n}", "x": 0.3, "y": 0.3, "w": 0.3, "h": 0.35, "label": "", "n": 0}
        self._fit_box(box, x, y, w, h, label)
        boxes.append(box)
        self._log(seat, "box_add", text=box["label"] or None)

    def box_set(self, user_id: int, box_id, x=None, y=None, w=None, h=None, label=None, n=None) -> None:
        """Muda a caixa: lugar, tamanho, nome ou o marcador dela (sem registro no log)."""
        seat = self._require(user_id)
        box = self._box(seat, box_id)
        self._fit_box(box, x, y, w, h, label)
        if n is not None:
            if not isinstance(n, int) or isinstance(n, bool) or not -999 <= n <= 999:
                raise ActionError("bad_amount")
            box["n"] = n

    def box_remove(self, user_id: int, box_id) -> None:
        seat = self._require(user_id)
        box = self._box(seat, box_id)
        seat["boxes"].remove(box)
        self._log(seat, "box_remove", text=box["label"] or None)

    @staticmethod
    def _fit_box(box: dict, x, y, w, h, label) -> None:
        if label is not None:
            if not isinstance(label, str):
                raise ActionError("bad_label")
            box["label"] = " ".join(label.split())[:BOX_LABEL_MAX]
        if _is_num(w):
            box["w"] = round(min(1.0, max(BOX_MIN, float(w))), 4)
        if _is_num(h):
            box["h"] = round(min(1.0, max(BOX_MIN, float(h))), 4)
        if _is_num(x):
            box["x"] = round(min(1.0 - box["w"], max(0.0, float(x))), 4)
        if _is_num(y):
            box["y"] = round(min(1.0 - box["h"], max(0.0, float(y))), 4)

    # ---- montes no campo -------------------------------------------------------------------

    def _pile(self, seat: dict, pile_id) -> dict:
        pile = next((p for p in seat.get("piles") or () if p["id"] == pile_id), None)
        if pile is None or f"pile:{pile_id}" not in seat["zones"]:
            raise ActionError("no_pile")
        return pile

    def _pile_for(self, user_id: int, owner_id, pile_id) -> tuple[dict, dict, dict]:
        """(quem mexe, dono do monte, monte): o monte de outro jogador só se ele deixou para todos."""
        seat = self._require(user_id)
        owner = seat if owner_id is None else self.seat_of(owner_id) if type(owner_id) is int else None
        if owner is None:
            raise ActionError("no_pile")
        pile = self._pile(owner, pile_id)
        if owner is not seat and (not pile["shared"] or self.hides_deck(owner, user_id)):
            raise ActionError("pile_private")
        return seat, owner, pile

    def pile_new(self, user_id: int, label, open_, shared, top=0, cards=None, x=None, y=None) -> None:
        """
        Monte novo no seu campo: vazio, com as `top` cartas do topo do seu grimório (elas saem de lá
        sem ninguém ver quais são) ou com as cartas escolhidas (`cards`).
        """
        seat = self._require(user_id)
        piles = seat.setdefault("piles", [])
        if len(piles) >= MAX_PILES:
            raise ActionError("too_many_piles")
        if type(top) is not int or not 0 <= top <= len(seat["zones"]["library"]):
            raise ActionError("bad_amount")
        if cards:
            self._pile_cards(seat, cards)  # carta que não pode entrar: o monte nem é criado
        seat["next_pile"] = seat.get("next_pile", 0) + 1
        pile = {"id": f"p{seat['next_pile']}", "x": 0.5, "y": 0.4, "label": "", "open": bool(open_), "shared": bool(shared)}
        self._fit_pile(pile, x, y, label)
        piles.append(pile)
        zone = seat["zones"][f"pile:{pile['id']}"] = []
        self._log(seat, "pile_new", text=pile["label"] or None, shared=pile["shared"])
        if top:
            library = seat["zones"]["library"]
            zone.extend(library[:top])
            del library[:top]
            self._log(seat, "pile_put", n=top, frm="library", text=pile["label"] or None)
        if cards:
            self.pile_put(user_id, user_id, pile["id"], cards)

    @staticmethod
    def _fit_pile(pile: dict, x, y, label) -> None:
        if label is not None:
            if not isinstance(label, str):
                raise ActionError("bad_label")
            pile["label"] = " ".join(label.split())[:PILE_LABEL_MAX]
        pile["x"], pile["y"] = _clamp01(x, pile["x"]), _clamp01(y, pile["y"])

    def pile_set(self, user_id: int, pile_id, x=None, y=None, label=None, open_=None, shared=None) -> None:
        """Muda o seu monte: lugar e nome (sem registro no log), aberto ou fechado, de todos ou só seu."""
        seat = self._require(user_id)
        pile = self._pile(seat, pile_id)
        self._fit_pile(pile, x, y, label)
        for key, value, yes, no in (("open", open_, "pile_open", "pile_close"), ("shared", shared, "pile_share", "pile_unshare")):
            if isinstance(value, bool) and value != pile[key]:
                pile[key] = value
                self._log(seat, yes if value else no, text=pile["label"] or None)

    def _pile_cards(self, seat: dict, cards) -> list[tuple[str, dict, str]]:
        """As cartas que este jogador pode pôr num monte: (id, com quem está, zona)."""
        found = []
        for cid in self._batch(cards, MAX_RANDOM_BATCH):
            holder = self._owner_of(cid)
            if holder is None:
                raise ActionError("not_your_card")
            frm, idx = self._find(holder, cid)
            item = holder["zones"][frm][idx]
            if holder is not seat and not (frm == "battlefield" and item.get("controller") == seat["user_id"]):
                raise ActionError("not_your_card")
            card = holder["cards"][cid]
            if card.get("token") or card.get("commander") or card.get("attraction"):
                raise ActionError("bad_pile_card")
            found.append((cid, holder, frm))
        return found

    def pile_put(self, user_id: int, owner_id, pile_id, cards, position: str = "top") -> None:
        """
        Põe cartas num monte (o seu, ou um que é de todos): as suas, de qualquer zona, e as de outros
        que você controla no campo. Comandante, ficha e Atração não entram.
        """
        seat, owner, pile = self._pile_for(user_id, owner_id, pile_id)
        found = self._pile_cards(seat, cards)  # confere tudo antes: ou entram todas, ou nenhuma
        zone, names = owner["zones"][f"pile:{pile['id']}"], []
        for cid, holder, frm in found:
            _, idx = self._find(holder, cid)
            left = holder["zones"][frm].pop(idx)
            seen = frm in PUBLIC_ZONES
            if frm == "battlefield":
                seen = not left.get("face_down")
                self._detach_from(left)
            elif frm.startswith("pile:"):
                seen = self._pile(holder, frm[5:])["open"]
            if pile["open"] or seen:
                names.append(holder["cards"][cid]["name"])
            (holder.get("lent") or {}).pop(cid, None)
            self._give(cid, holder, owner)
            if position == "bottom":
                zone.append(cid)
            else:
                zone.insert(0, cid)
        self._log(seat, "pile_put", n=len(found), position=position, text=pile["label"] or None,
                  owner=None if owner is seat else owner["name"],
                  card=", ".join(names[:8]) + ("…" if len(names) > 8 else "") if len(names) == len(found) else None)

    def pile_draw(self, user_id: int, owner_id, pile_id, n: int = 1, card_id=None) -> None:
        """
        Compra do topo do monte para a sua mão. Com `card_id`, uma carta escolhida: só de um monte
        aberto, ou do seu. A carta de outro jogador passa a ficar com você (_give) e volta ao dono
        quando vai para o cemitério, o exílio ou o grimório.
        """
        seat, owner, pile = self._pile_for(user_id, owner_id, pile_id)
        zone = owner["zones"][f"pile:{pile['id']}"]
        if card_id is not None:
            if (not pile["open"] and owner is not seat) or card_id not in zone:
                raise ActionError("card_missing")
            taken = [card_id]
        else:
            if type(n) is not int or not 1 <= n <= 20:
                raise ActionError("bad_amount")
            taken = zone[:n]
        if not taken:
            raise ActionError("pile_empty")
        names = [owner["cards"][c]["name"] for c in taken]
        for cid in taken:
            zone.remove(cid)
            self._give(cid, owner, seat)
            seat["zones"]["hand"].append(cid)
        seat["last_draw"] = taken[-1]
        self._log(seat, "pile_draw", n=len(taken), text=pile["label"] or None,
                  owner=None if owner is seat else owner["name"], card=", ".join(names) if pile["open"] else None)

    def pile_shuffle(self, user_id: int, owner_id, pile_id) -> None:
        seat, owner, pile = self._pile_for(user_id, owner_id, pile_id)
        _random.shuffle(owner["zones"][f"pile:{pile['id']}"])
        self._log(seat, "pile_shuffle", text=pile["label"] or None, owner=None if owner is seat else owner["name"])

    def pile_look(self, user_id: int, pile_id) -> list[dict]:
        """O dono olha as cartas do monte fechado dele (todos ficam sabendo que ele olhou)."""
        seat = self._require(user_id)
        pile = self._pile(seat, pile_id)
        self._log(seat, "pile_look", text=pile["label"] or None)
        return [self._card_obj(seat, cid) for cid in seat["zones"][f"pile:{pile_id}"]]

    def pile_remove(self, user_id: int, pile_id, to: str = "graveyard") -> None:
        """Desfaz o seu monte; as cartas que sobraram vão para `to` (no grimório, embaralhado depois)."""
        seat = self._require(user_id)
        pile = self._pile(seat, pile_id)
        if to not in PILE_TO:
            raise ActionError("bad_zone")
        left = seat["zones"].pop(f"pile:{pile_id}")
        seat["piles"].remove(pile)
        seat["zones"][to].extend(left)
        if to == "library" and left:
            _random.shuffle(seat["zones"]["library"])
        self._log(seat, "pile_remove", n=len(left), to=to, text=pile["label"] or None)

    @staticmethod
    def _give(card_id: str, frm: dict, to: dict) -> None:
        """
        A carta (já fora das zonas de `frm`) passa a ficar com outro jogador: ela vira uma carta dele na
        mesa, com o dono de verdade anotado em "home".
        """
        if frm is to:
            return
        card = to["cards"][card_id] = frm["cards"].pop(card_id)
        card.setdefault("home", frm["user_id"])
        if card["home"] == to["user_id"]:
            del card["home"]

    def _split_cards(self, seat: dict) -> None:
        """
        Antes de o jogador recolher, recomeçar, trocar de deck ou sair: as cartas de outros que estão
        com ele vão para o exílio dos donos, e as dele que estão com outros voltam ao grimório dele.
        """
        uid = seat["user_id"]
        for holder in self.data["seats"].values():
            for cid, card in list(holder["cards"].items()):
                home = card.get("home")
                if home is None or (holder is not seat and home != uid):
                    continue
                owner = seat if holder is not seat else self.seat_of(home)
                if owner is None:
                    card.pop("home")
                    continue
                self.data["stack"] = [e for e in self.data.get("stack") or [] if e.get("card") != cid]
                try:
                    zone, idx = self._find(holder, cid)
                except ActionError:
                    pass  # estava na pilha de mágicas, fora das zonas
                else:
                    left = holder["zones"][zone].pop(idx)
                    if zone == "battlefield":
                        self._detach_from(left)
                self._give(cid, holder, owner)
                owner["zones"]["library" if owner is seat else "exile"].append(cid)

    def settle(self) -> None:
        """
        Depois de cada ação: as cartas compradas de um monte de outro jogador que chegaram ao
        cemitério, exílio ou grimório (ou voltaram do campo para a mão) vão para a mesma zona do dono;
        somem os montes de quem recolheu ou recomeçou, as marcas de cartas que saíram da pilha, e fica
        guardado o turno em que cada carta chegou onde está.
        """
        for seat in self.data["seats"].values():
            where = seat.get("where") or {}
            for cid in [c for c, card in seat["cards"].items() if card.get("home") is not None]:
                owner = self.seat_of(seat["cards"][cid]["home"])
                if owner is None:
                    seat["cards"][cid].pop("home")
                    continue
                zone = next((z for z in HOME_ZONES if cid in seat["zones"][z]), None)
                if zone is None and cid in seat["zones"]["hand"] and (where.get(cid) or [None])[0] == "battlefield":
                    zone = "hand"
                if zone is None:
                    continue
                items = seat["zones"][zone]
                idx = items.index(cid)
                last = idx == len(items) - 1
                items.remove(cid)
                self._give(cid, seat, owner)
                home = owner["zones"][zone]
                if zone == "library" and not last:  # topo continua topo; do meio (embaralhado), num lugar qualquer
                    home.insert(0 if idx == 0 else _random.randint(0, len(home)), cid)
                else:
                    home.append(cid)
            if "piles" in seat:
                seat["piles"] = [p for p in seat["piles"] if f"pile:{p['id']}" in seat["zones"]]
                if not seat["piles"]:
                    del seat["piles"]
        self.prune_marks()
        self.stamp_zones()

    # ---- pagar o custo --------------------------------------------------------------------

    def _mana_sources(self, user_id: int) -> list[tuple[dict, str, bool]]:
        """Fontes de mana desviradas que você controla: (item, mana, é terreno). Criaturas não entram."""
        out = []
        for s in self.data["seats"].values():
            for item in s["zones"]["battlefield"]:
                if item["tapped"] or item.get("face_down") or (item.get("controller") or s["user_id"]) != user_id:
                    continue
                card = s["cards"].get(item["id"])
                kind = _kind_of(card, item)
                if kind == "creature":
                    continue
                mana = _mana_value(card, item)
                if mana:
                    out.append((item, mana, kind == "land"))
        return out

    def pay(self, user_id: int, card_id) -> None:
        """
        Paga o custo de uma carta da sua mão (ou do comandante na zona dele, com o imposto): usa a
        mana em aberto e vira as fontes certas, terrenos antes. X conta como 0.
        """
        seat = self._require(user_id)
        cid = card_id if isinstance(card_id, str) else ""
        card = seat["cards"].get(cid)
        in_hand = cid in seat["zones"]["hand"]
        in_zone = any(i["id"] == cid and i.get("slot") is not None for i in seat["zones"]["battlefield"])
        if card is None or not (in_hand or in_zone) or not card.get("cost"):
            raise ActionError("not_your_card")
        cost = card["cost"]
        tax = seat["tax"].get(cid, 0) * 2 if in_zone else 0  # imposto guardado em vezes; cada uma custa 2
        plan = _plan_payment(seat["mana"], self._mana_sources(user_id), cost, tax)
        if plan is None:
            raise ActionError("cant_pay")
        taps, pool = plan
        for item in taps:
            item["tapped"] = True
        seat["mana"] = {c: v for c, v in pool.items() if v}
        self._log(seat, "pay", text=_cost_front(cost) + (f" +{tax}" if tax else ""), n=len(taps))

    def payable(self, seat: dict) -> dict[str, bool]:
        """Para a mão do dono: quais cartas dá para pagar agora (as que têm custo)."""
        sources = self._mana_sources(seat["user_id"])
        out = {}
        for cid in seat["zones"]["hand"]:
            cost = seat["cards"][cid].get("cost")
            if cost:
                out[cid] = _plan_payment(seat["mana"], sources, cost) is not None
        return out

    # ---- o que cada jogador vê -----------------------------------------------------------

    def _shared_view(self, gen: int | None) -> dict:
        """
        Parte da visão que é igual para todos os jogadores: montada uma vez por atualização
        (`gen` muda a cada envio para a mesa) e reaproveitada na visão de cada jogador. Tudo aqui é
        cópia (nada aponta para a mesa, que muda depois): a conexão guarda a última visão enviada
        para calcular o próximo delta sem precisar copiar de novo.
        """
        if gen is not None and self._share_gen == gen and self._share is not None:
            return self._share
        found = {}  # id → (dono, item)
        for s in self.data["seats"].values():
            for item in s["zones"]["battlefield"]:
                found[item["id"]] = (s, item)

        def board(owner, item, depth=0):
            host = item.get("attached_to")
            if host in found and depth < 3:
                return board(*found[host], depth + 1)
            return item.get("controller") or owner["user_id"]

        # Cartas do campo agrupadas pelo campo onde aparecem: o de quem controla, ou o da carta em
        # que estão presas. Virada para baixo: a versão com a frente (dono e quem controla) e a
        # escondida (os outros).
        boards: dict[int, list[tuple]] = {}
        for owner, item in found.values():
            c = owner["cards"][item["id"]]
            controller = item.get("controller")
            shown = _field_card(item, c, owner, controller, found, hidden=False)
            since = (owner.get("where") or {}).get(item["id"])
            if since and since[1]:
                shown["since"] = since[1]
            hidden = _field_card(item, c, owner, controller, found, hidden=True) if item.get("face_down") else None
            boards.setdefault(board(owner, item), []).append((shown, hidden, _eyes(owner, item)))

        players = []
        for seat in sorted(self.data["seats"].values(), key=lambda s: s["seat"]):
            cards, zones = seat["cards"], seat["zones"]

            def card(cid, cards=cards):
                c = cards[cid]
                return _zone_card(cid, c)

            p = {
                "id": seat["user_id"],
                "name": seat["name"],
                "avatar": seat.get("avatar") or None,
                "supporter": bool(seat.get("supporter")),
                "founder": bool(seat.get("founder")),
                "sleeve": seat.get("sleeve") or None,
                "playmat": _seat_playmat(seat),
                "sleeve_image": seat.get("sleeve_image") or None,
                "foil": bool(seat.get("foil")),
                "frame": bool(seat.get("frame")),
                # Lugar da IA numa mesa casual: o nome de quem a pôs ("IA de fulano")
                "ai_of": seat.get("ai_of") or None,
                "seat": seat["seat"],
                "life": seat["life"],
                "online": self.online_count(seat["user_id"]) > 0,
                "afk": bool(seat.get("afk")),
                # Desistiu (ou foi eliminado): a colocação em que saiu; os turnos dele são pulados
                "out": seat["out"]["place"] if seat.get("out") else None,
                "team": seat.get("team") if self.teams else None,
                # Para quem a mão está sendo mostrada (todos sabem; só eles veem as cartas)
                "hand_shown": list(seat.get("hand_shown") or []),
                "hand_spectators": bool(seat.get("hand_spectators")),
                "deck": dict(seat["deck"]) if seat["deck"] else None,
                "counts": {z: len(zones[z]) for z in ZONES},
                "poison": seat["poison"],
                "mana": {c: n for c, n in seat["mana"].items() if n},
                "opening": seat["opening"],
                # Topo do grimório sempre revelado: todos veem a carta de cima
                "top_revealed": bool(seat.get("top_revealed")),
                "top": card(zones["library"][0]) if seat.get("top_revealed") and zones["library"] else None,
                "cmd_damage": dict(seat["cmd_damage"]),
                "tax": {cid: n for cid, n in seat["tax"].items() if n},
                # Vagas da zona do comandante (quantos comandantes o deck tem)
                "commanders": min(MAX_CMD_SLOTS, sum(1 for c in cards.values() if c.get("commander") and not c.get("token"))),
            }
            marks = seat.get("marks") or {}
            where = seat.get("where") or {}
            lent = seat.get("lent") or {}
            for z in ("graveyard", "exile", "command", "revealed"):
                p[z] = [_marked(card(cid), marks.get(cid), z) for cid in zones[z]]
                for obj in p[z]:
                    since = where.get(obj["id"])
                    if since and since[1] and since[0] == z:
                        obj["since"] = since[1]
                    if z == "exile" and obj["id"] in lent:  # pegou do grimório: quem pediu pode jogá-la
                        obj["lent"] = lent[obj["id"]]
            # Caixas do campo (zona de combate, de comando extra...): nome, marcador e onde ficam
            p["boxes"] = [dict(b) for b in seat.get("boxes") or ()]
            # Montes: aberto, todos veem as cartas (a de cima primeiro); fechado, só quantas são
            p["piles"] = [
                {**pile, "n": len(zones[f"pile:{pile['id']}"]),
                 "cards": [card(cid) for cid in zones[f"pile:{pile['id']}"]] if pile["open"] else None}
                for pile in seat.get("piles") or () if f"pile:{pile['id']}" in zones
            ]
            # Mini-grimório de Atrações: quantas ainda estão nele e quantas o jogador carregou
            p["attractions"] = len(seat.get("attractions") or ())
            p["attraction_total"] = sum(1 for c in cards.values() if c.get("attraction"))
            # Arqui-inimigo: quantos esquemas no deck e os contínuos em andamento (todos veem)
            schemes = seat.get("schemes")
            p["schemes"] = len(schemes["deck"]) if schemes else 0
            p["ongoing"] = [dict(c) for c in schemes["ongoing"]] if schemes else []
            players.append((seat, p))
        dealt = [
            {"position": e["position"], "player": e["player"], "deck": e["deck"], "claimed": bool(e.get("claimed"))}
            for e in self.data["dealt"]
        ]
        share = {
            "boards": boards,
            "players": players,
            "dealt": dealt,
            "log": list(self.data["log"][-100:]),  # registros não mudam depois de escritos
            "turn": {k: dict(v) if isinstance(v, dict) else v for k, v in self.data["turn"].items()},
            "result": dict(self.data["result"]) if self.data["result"] else None,
            "spectators": sorted((name for name, _ in self.spectators.values()), key=str.casefold),
            "planechase": self.planechase_view(),
            "stack": self.stack_view(),
        }
        self._share, self._share_gen = share, gen
        return share

    def view(self, viewer_id: int, gen: int | None = None) -> dict:
        """
        O que este jogador vê: a mão e a pilha virada só dele; cartas viradas para baixo dos outros
        sem a frente. `gen` (número da atualização) reaproveita a parte comum entre os jogadores.
        """
        sh = self._shared_view(gen)
        mates = self.mates(viewer_id)
        field = {
            b: [
                hidden if hidden is not None and not mates & eyes else shown
                for shown, hidden, eyes in items
            ]
            for b, items in sh["boards"].items()
        }
        players = []
        watching = viewer_id in self.spectators and self.seat_of(viewer_id) is None
        hidden_seats = {s["seat"] for s, _ in sh["players"] if self.hides_deck(s, viewer_id)}
        for seat, base in sh["players"]:
            mine = seat["user_id"] in mates  # no treino, os dois lugares são de quem joga
            p = {**base, "battlefield": field.get(seat["user_id"], [])}
            if seat["seat"] in hidden_seats:
                p.update(_HIDDEN_DECK, counts={**base["counts"], **{z: 0 for z in PUBLIC_DECK_ZONES}})
                p["battlefield"] = [c for c in p["battlefield"] if c.get("owner") in mates]
            # A mão também aparece para quem o dono escolheu mostrar, inclusive quem está assistindo
            # (escondida deles até o dono mostrar); a pilha virada, só para o dono
            sees_hand = (
                mine
                or viewer_id in (seat.get("hand_shown") or ())
                or (watching and bool(seat.get("hand_spectators")))
            )
            for z in PRIVATE_ZONES:
                allowed = sees_hand if z == "hand" else mine
                p[z] = [self._card_obj(seat, cid) for cid in seat["zones"][z]] if allowed else None
            if mine and p["hand"]:
                # Botão de pagar: as cartas da mão que a sua mana (em aberto e desvirada) paga agora
                can = self.payable(seat)
                for obj in p["hand"]:
                    if obj["id"] in can:
                        obj["payable"] = can[obj["id"]]
            players.append(p)
        log = sh["log"]
        if hidden_seats:  # quem carregou um deck aparece, mas sem o nome dele
            log = [
                {**e, "deck": None} if e.get("kind") == "deck" and e.get("seat") in hidden_seats else e for e in log
            ]
        return {
            "code": self.code,
            "max_seats": self.max_seats,
            "players": players,
            "log": log,
            "dealt": sh["dealt"],
            "turn": sh["turn"],
            "result": sh["result"],
            "spectators": sh["spectators"],
            "planechase": sh["planechase"],
            "stack": sh["stack"],
            "undo": self.undo_view(viewer_id),
            "control": self.control_view(viewer_id),
            "library_requests": self.library_view(viewer_id),
            "whispers": self.whisper_view(viewer_id),
            "idle_left": self.idle_left(),
            "idle_close": IDLE_CLOSE,
            "options": self.options(),
            "started": self.started,
            "end_request": self.end_request_view(),
            "close_request": self.close_request_view(),
            "start_lock": self.start_lock(),
        }

    def summary(self, user_id: int) -> dict:
        """Resumo para a lista "suas mesas ativas" (sem cartas)."""
        seats = sorted(self.data["seats"].values(), key=lambda s: s["seat"])
        return {
            "code": self.code,
            "players": [
                {
                    "name": s["name"],
                    "seat": s["seat"],
                    "deck": None if self.hides_deck(s, user_id) else (s["deck"] or {}).get("name"),
                    "online": self.online_count(s["user_id"]) > 0,
                    "you": s["user_id"] == user_id,
                    "ai_of": s.get("ai_of") or None,
                }
                for s in seats
            ],
            "max_seats": self.max_seats,
            "spectators": len(self.spectators),
            "turn": self.data["turn"]["number"],
            # Rodada (voltas na mesa) e quando a partida começou (segundos), para a lista mostrar a duração
            "round": self.data["turn"].get("round") if self.data["turn"]["number"] else None,
            "game_started": round(self.data["game_started"]) if self.data.get("game_started") else None,
            "finished": self.data["result"] is not None,
            "idle_left": self.idle_left(),
            "options": self.options(),
            "started": self.started,
        }

    def restricted(self) -> bool:
        """Só amigos veem a mesa: aberta assim, ou de um torneio "só amigos"."""
        tour = self.data.get("tournament") or {}
        return bool(tour.get("friends_only")) or (self.options()["friends_only"] and self.data.get("host") is not None)

    def access(self, user_id: int, friends: set[int]) -> tuple[bool, bool]:
        """
        Mesa "só amigos", para quem ainda não está nela: (pode sentar, pode assistir). Sentar: só
        amigos de quem abriu a mesa (ele controla quem joga). Assistir: amigo de qualquer jogador
        sentado (quem assiste vem acompanhar alguém). `friends`: ids dos amigos de quem chega.
        Se a mesa aceita espectadores é outra regra (options()["allow_watch"]).
        """
        tour = self.data.get("tournament")
        if tour and self.seat_of(user_id) is None:
            # Mesa de torneio: só senta quem está na partida. Torneio "só amigos": assiste amigo de
            # quem organiza ou de quem está sentado
            play = user_id in tour["players"]
            known = {tour.get("organizer"), *(int(uid) for uid in self.data["seats"])}
            return play, play or not tour.get("friends_only") or user_id == tour.get("organizer") or bool(known & friends)
        host = self.data.get("host")
        if self.seat_of(user_id) is not None or not self.options()["friends_only"] or host in (None, user_id):
            return True, True
        play = host in friends
        return play, play or any(int(uid) in friends for uid in self.data["seats"])

    def options(self) -> dict:
        """Opções escolhidas ao abrir a mesa (mesas antigas: o padrão de antes)."""
        d = self.data
        return {
            "title": d.get("title") or "",
            "style": d.get("style"),
            "friends_only": bool(d.get("friends_only")),
            "practice": bool(d.get("practice")),
            # IA de quem abriu (treino ou mesa casual): o nome dela, o lugar, se está conectada e se
            # está esperando (Alerta)
            "pilot": (
                {
                    "name": self.pilot["name"],
                    "seat": self.ai_seat,
                    "owner": self.pilot["owner"],
                    "online": self.pilot_online(),
                    "hold": bool(self.pilot.get("hold")),
                }
                if self.pilot is not None
                else None
            ),
            # Uma IA sentou nesta mesa: a partida não conta para nada
            "ai_game": bool(d.get("ai_game")) and not d.get("practice"),
            # Quem abriu a mesa (só ele põe a IA numa mesa casual)
            "host": d.get("host"),
            "allow_watch": d.get("allow_watch", True) is not False,
            "hide_decks": self.decks_hidden,
            "rated": d.get("rated", True) is not False and not d.get("ai_game"),
            "teams": self.teams,
            "rules": dict(d.get("rules") or deck_rules(None)),
            "tournament": _tournament_view(d.get("tournament")),
        }


def _tournament_view(tour: dict | None) -> dict | None:
    """O que a mesa mostra do torneio (sem a lista de quem pode sentar)."""
    if not tour:
        return None
    return {k: tour.get(k) for k in ("id", "kind", "round", "rounds", "teams")}


def _same_team(tour: dict | None, a: int, b: int) -> bool:
    return bool(tour) and any(a in team and b in team for team in tour.get("teams") or ())


def _reset_seat(seat: dict) -> None:
    """Tudo volta ao grimório embaralhado (fichas somem, comandantes ao canto do campo), vida a 40."""
    all_ids = [item["id"] if isinstance(item, dict) else item for items in seat["zones"].values() for item in items]
    for cid in [c for c in all_ids if seat["cards"][c].get("token")]:
        del seat["cards"][cid]
    all_ids = [c for c in all_ids if c in seat["cards"]]
    zones = empty_zones()
    commanders = [cid for cid in all_ids if seat["cards"][cid].get("commander")]
    attractions = [cid for cid in all_ids if seat["cards"][cid].get("attraction")]
    zones["library"] = [cid for cid in all_ids if cid not in set(commanders) and cid not in set(attractions)]
    zones["battlefield"] = _commanders_on_field(commanders, seat["cards"])
    _random.shuffle(zones["library"])
    seat.update(zones=zones, life=seat.get("start_life", STARTING_LIFE), poison=0, cmd_damage={}, tax={}, opening=True, ach=new_ach())
    for key in ("marks", "where", "lent"):
        seat.pop(key, None)
    _back_to_attractions(seat, attractions)
    _random.shuffle(seat["attractions"])
    schemes = seat.get("schemes")
    if schemes:  # esquemas em andamento voltam ao deck de esquemas, embaralhado
        schemes["deck"] += schemes["ongoing"]
        schemes["ongoing"] = []
        _random.shuffle(schemes["deck"])


@functools.lru_cache(maxsize=512)
def _stat_int_text(value: str) -> int | None:
    if not value.strip():
        return None
    digits = "".join(ch for ch in value.split("+")[0] if ch.isdigit() or ch == "-")
    try:
        return int(digits)
    except ValueError:
        return 0


def _stat_int(value) -> int | None:
    """"3" → 3, "*" ou "1+*" → só a parte numérica (0 se não houver); vazio → None. (Com cache: roda
    para cada carta do campo a cada atualização.)"""
    return _stat_int_text(value) if isinstance(value, str) else None


def _base_stats(card: dict) -> dict | None:
    p, t = _stat_int(card.get("power")), _stat_int(card.get("toughness"))
    return {"p": p, "t": t} if p is not None and t is not None else None


def _replay_card(entry: list, cards: dict, used: set, hide, hidden: set) -> dict:
    """
    Uma carta do campo na partida para rever (ver Table._replay_boards): o id (nome e imagem ficam no
    dicionário "cards" da partida; ficha, que some ao sair do campo, vem com os dela), posição e estado.
    """
    if len(entry) < 5:  # foto de antes das posições: [id, virada] ou [id, virada, nome, imagem]
        cid, tapped = entry[0], entry[1]
        if not cid:
            return {"id": "", "face_down": True, "tapped": bool(tapped)}
        c = cards.get(cid) or {}
        name, image = (entry[2], entry[3]) if len(entry) > 2 else (c.get("name", ""), c.get("image", ""))
        return {"id": cid, "name": name, "image": image, "tapped": bool(tapped)}
    cid, tapped, x, y, extra = entry
    out = {"id": cid, "tapped": bool(tapped), "x": x, "y": y}
    if extra.get("fd"):
        out.update(id=hide(cid), face_down=True)
    elif "tk" in extra:
        out.update(name=extra["tk"][0], image=extra["tk"][1], token=True)
    elif cid in cards:
        used.add(cid)
        if extra.get("fl") and cards[cid].get("back"):
            out["flipped"] = True
    if extra.get("cm") and not extra.get("fd"):
        out["commander"] = True
    for key, name in (("s", "slot"), ("c", "counters"), ("st", "stats"), ("a", "attached_to")):
        if key in extra:
            out[name] = extra[key]
    if out.get("attached_to") in hidden:
        out["attached_to"] = hide(out["attached_to"])
    return out


def _field_card(item: dict, c: dict, owner: dict, controller, found: dict, hidden: bool) -> dict:
    """Uma carta do campo como os jogadores veem (cópia: nada aponta para a mesa)."""
    if hidden:
        face = {"id": item["id"], "name": "", "image": "", "back": ""}
    elif item.get("flipped") and c["back"]:
        face = {"id": item["id"], "name": c["name"], "image": c["back"], "back": c["image"]}
    else:
        face = {"id": item["id"], "name": c["name"], "image": c["image"], "back": c["back"]}
    stats = item.get("stats")
    return {
        **face,
        "x": item["x"],
        "y": item["y"],
        "tapped": item["tapped"],
        "counters": dict(item["counters"]),
        "stats": dict(stats) if stats else stats,
        "base": None if hidden else _base_stats(c),
        "token": bool(c.get("token")),
        "helper": bool(c.get("helper")),
        "commander": bool(c.get("commander")) and not hidden,
        "owner": owner["user_id"],
        "controller": controller,
        "attached_to": item.get("attached_to") if item.get("attached_to") in found else None,
        "inverted": bool(item.get("inverted")),
        "highlight": bool(item.get("highlight")),
        "locked": bool(item.get("locked")),
        "face_down": bool(item.get("face_down")),
        "flipped": bool(item.get("flipped")),
        "note": item.get("note"),
        "attach": None if hidden else c.get("attach"),
        "symbols": _symbols(item),
        "slot": item.get("slot"),
        **({"cost": _cost_front(c["cost"])} if c.get("cost") and not hidden else {}),
        **({"eot": dict(item["eot"])} if item.get("eot") else {}),
        **({"acts": [dict(a) for a in c["acts"]]} if c.get("acts") and not hidden else {}),
        **({"trig": [dict(g) for g in c["trig"]]} if c.get("trig") and not hidden else {}),
        **({"lights": list(c["lights"])} if c.get("lights") and not hidden else {}),
    }


def _short(value) -> str:
    return value[:8] if isinstance(value, str) else ""


def _symbols(item: dict) -> list[str]:
    """Símbolos da carta (mesas antigas guardavam um só, em "symbol")."""
    if "symbols" in item:
        return list(item["symbols"])
    return [item["symbol"]] if item.get("symbol") else []


def _is_num(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _card_kind(type_line: str) -> str | None:
    """Terreno, criatura (inclui veículo, que costuma ir para a linha de frente) ou outra permanente."""
    if not type_line:
        return None  # sem o tipo: adivinha depois pela força/resistência
    front = type_line.split(" // ")[0]
    if "Creature" in front or "Vehicle" in front:
        return "creature"
    if "Land" in front:
        return "land"
    return "other"


CARD_TYPES = ("Creature", "Artifact", "Enchantment", "Planeswalker", "Instant", "Sorcery", "Land", "Battle")


def _card_types(type_line: str) -> list[str]:
    """Tipos da frente da carta (para filtrar o cemitério, o exílio...): ["creature", "artifact"]."""
    front = (type_line or "").split(" // ")[0].split(" — ")[0]
    return [t.lower() for t in CARD_TYPES if t in front]


_MANA_SYMBOL = re.compile(r"\{([WUBRGC]|[WUBRG2]/[WUBRGP])\}")
_MANA_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8}
BASIC_COLOR = {"Plains": "W", "Island": "U", "Swamp": "B", "Mountain": "R", "Forest": "G", "Wastes": "C"}


def _add_mana(seat: dict, color: str, delta: int) -> None:
    pool = seat["mana"]
    value = max(0, min(MANA_LIMIT, pool.get(color, 0) + delta))
    if value:
        pool[color] = value
    else:
        pool.pop(color, None)


def _clause_mana(clause: str) -> str:
    """
    Mana de um "Add ..." como texto de cores: "{C}{C}" → "CC", "{W}{U}" → "WU". Quando o jogador
    escolhe ("{R} or {G}", "one mana of any color", híbrida), vira "A" (qualquer cor), uma por mana.
    """
    options = []
    for part in re.split(r",? or |, ", clause):
        symbols = _MANA_SYMBOL.findall(part)
        if symbols:
            options.append("".join(sym if len(sym) == 1 else "A" for sym in symbols))
    if options:
        if len(set(options)) == 1:
            return options[0]
        return "A" * max(len(o) for o in options)
    word = re.match(r"(\w+) mana", clause)
    return "A" * _MANA_WORDS.get(word.group(1).lower(), 1) if word else ""


def _face_mana(type_line: str, text: str, name: str = "") -> str:
    """
    Mana que uma face gera ao virar, como texto de cores ("G", "CC", "WU", "A" = qualquer cor): a
    maior das habilidades "{T}: Add ..." (se não houver, a maior das que pedem mais algum custo,
    como "{1}, {T}: Add {W}{U}"). Terreno sem texto guardado gera 1 (da cor do básico, se for um).
    """
    best = plain = ""
    for line in (text or "").splitlines():
        line = line.strip()
        if line.startswith("(") and line.endswith(")"):
            line = line[1:-1]  # terreno básico: a habilidade inteira é o lembrete "({T}: Add {G}.)"
        # Lembretes e habilidades dadas a outras cartas ("Treasures have "{T}: Add..."") não contam
        line = re.sub(r'\([^)]*\)|"[^"]*"|“[^”]*”', "", line)
        cost, sep, effect = line.partition(":")
        if not sep or "{T}" not in cost or not effect.strip().startswith("Add "):
            continue
        mana = _clause_mana(effect.strip()[4:].split(".")[0])
        if cost.strip() == "{T}":
            plain = max(plain, mana, key=len)
        else:
            best = max(best, mana, key=len)
    # Habilidade só de virar ganha da que pede outro custo (terreno-filtro, Talismã: conta 1)
    best = plain or best
    if not best and not (text or "").strip() and "Land" in (type_line or ""):
        return BASIC_COLOR.get(name, "A")
    return best[:20]


def _mana_of(type_line: str, oracle_text: str, name: str = "") -> dict:
    """Campos de mana da carta: "mana" da frente e, se for diferente, "mana_back" do verso."""
    types = (type_line or "").split(" // ")
    texts = (oracle_text or "").split("\n//\n")
    front = _face_mana(types[0], texts[0], name)
    back = _face_mana(types[1], texts[1]) if len(types) > 1 and len(texts) > 1 else front
    out = {"mana": front}  # sempre presente: carta sem o campo é de mesa antiga (ver _mana_value)
    if back != front:
        out["mana_back"] = back
    return out


def _mana_value(card: dict | None, item: dict) -> str:
    """Mana que a carta do campo gera ao virar, como texto de cores (virada para baixo não gera)."""
    if not card or item.get("face_down"):
        return ""
    if "mana" in card:
        mana = card.get("mana_back", card["mana"]) if item.get("flipped") else card["mana"]
        return "A" * mana if isinstance(mana, int) else mana  # versão que só contava o total
    if card.get("token"):
        return TOKEN_MANA.get(card.get("name", ""), "")
    # Carta de mesa de antes do contador de mana: terreno gera 1
    return BASIC_COLOR.get(card.get("name"), "A") if _kind_of(card, item) == "land" else ""


_COST_SYMBOL = re.compile(r"\{([^}]+)\}")
_TYPE_ORDER = {k: i for i, k in enumerate(("creature", "planeswalker", "artifact", "enchantment", "battle", "instant", "sorcery"))}


def _cost_front(cost: str) -> str:
    """Custo da frente da carta ("{1}{G} // {3}" → "{1}{G}")."""
    return (cost or "").split(" // ")[0].strip()


def _cost_value(cost: str) -> int:
    """Valor de mana do custo da frente: X conta 0, {2/W} conta 2, os outros 1 cada."""
    total = 0
    for sym in _COST_SYMBOL.findall(_cost_front(cost)):
        if sym.isdigit():
            total += int(sym)
        elif sym.startswith("2/"):
            total += 2
        elif sym not in ("X", "Y", "Z"):
            total += 1
    return total


def _cost_colors(cost: str) -> str:
    """Cores do custo da frente, na ordem WUBRG ("" = incolor)."""
    found = set("".join(_COST_SYMBOL.findall(_cost_front(cost))))
    return "".join(c for c in "WUBRG" if c in found)


def _parse_cost(cost: str) -> tuple[int, list[tuple[str, int | None]]]:
    """
    Custo da frente em genérico e símbolos coloridos: (genérico, [(cores aceitas, alternativa)]).
    Híbrido "{W/U}" aceita qualquer das duas; "{2/W}" aceita W ou 2 genéricos; phyrexiano "{G/P}"
    aceita G ou nada (a vida o jogador paga à mão). X, Y e Z contam 0; neve, 1 genérico.
    """
    generic, pips = 0, []
    for sym in _COST_SYMBOL.findall(_cost_front(cost)):
        if sym.isdigit():
            generic += int(sym)
        elif sym in ("X", "Y", "Z"):
            continue
        elif sym in ("W", "U", "B", "R", "G", "C"):
            pips.append((sym, None))
        elif "/" in sym:
            a, _, b = sym.partition("/")
            if b == "P":
                pips.append((a, 0))
            elif a == "2":
                pips.append((b, 2))
            else:
                pips.append((a + b, None))
        else:
            generic += 1  # {S} (neve) e outros: paga com qualquer mana
    return generic, pips


def _plan_payment(pool: dict, sources: list, cost: str, extra: int = 0):
    """
    Como pagar o custo: (fontes a virar, mana em aberto que sobra) ou None se não dá. Usa primeiro a
    mana em aberto; depois vira fontes que dão a cor pedida (terrenos antes, as de uma cor só
    antes das de qualquer cor) e, para o genérico, as que sobram (terrenos antes, incolores primeiro).
    """
    generic, pips = _parse_cost(cost)
    generic += extra
    avail = {c: n for c, n in pool.items() if n}
    if not pips and not generic:
        return [], avail
    left = list(sources)
    taps = []

    def tap(src) -> None:
        left.remove(src)
        taps.append(src[0])
        for c in src[1]:
            avail[c] = avail.get(c, 0) + 1

    def take(colors: str) -> bool:
        for c in colors:
            if avail.get(c):
                avail[c] -= 1
                return True
        if "C" not in colors and avail.get("A"):  # "qualquer cor" não paga {C}
            avail["A"] -= 1
            return True
        return False

    def supply(colors: str) -> int:
        return sum(1 for s in left if any(c in s[1] for c in colors)) + sum(avail.get(c, 0) for c in colors)

    for colors, alt in sorted(pips, key=lambda p: supply(p[0])):
        if take(colors):
            continue
        exact = [s for s in left if any(c in s[1] for c in colors)]
        anyc = [s for s in left if "A" in s[1]] if "C" not in colors else []
        pool_src = exact or anyc
        if pool_src:
            tap(min(pool_src, key=lambda s: (not s[2], len(s[1]))))
            if take(colors):
                continue
        if alt is None:
            return None
        generic += alt
    while sum(avail.values()) < generic:
        if not left:
            return None
        tap(min(left, key=lambda s: (not s[2], set(s[1]) != {"C"}, "A" in s[1], -len(s[1]))))
    for c in ("C", "W", "U", "B", "R", "G", "A"):  # genérico: incolor primeiro, "qualquer cor" por último
        use = min(avail.get(c, 0), generic)
        if use:
            avail[c] -= use
            generic -= use
    return taps, avail


def _zone_card(cid: str, c: dict) -> dict:
    """Carta numa zona pública (cemitério, exílio, comando) ou revelada."""
    obj = {"id": cid, "name": c["name"], "image": c["image"], "back": c["back"], "attach": c.get("attach")}
    if c.get("cost"):
        obj["cost"] = _cost_front(c["cost"])
    if c.get("types"):
        obj["types"] = list(c["types"])
    if c.get("acts"):
        obj["acts"] = [dict(a) for a in c["acts"]]
    return obj


def _marked(obj: dict, mark: dict | None, zone: str) -> dict:
    """Carta de uma pilha com os marcadores e a nota que o dono pôs nela (se ainda for dessa pilha)."""
    if mark and mark.get("zone") == zone:
        if mark.get("counters"):
            obj["counters"] = dict(mark["counters"])
        if mark.get("note"):
            obj["note"] = mark["note"]
    return obj


def _extra_card(row, flag: str, error: str) -> dict:
    """Carta de um deck à parte (plano, fenômeno ou esquema): nome, imagem do Scryfall e uma marca."""
    if not isinstance(row, dict):
        raise ActionError(error)
    name, image = row.get("name"), row.get("image")
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80 or not _token_image(image):
        raise ActionError(error)
    return {"name": name.strip(), "image": image, flag: bool(row.get(flag))}


def _back_to_attractions(seat: dict, ids: list[str]) -> None:
    """Atrações que voltam ao mini-grimório (recolher, recomeçar), embaixo das que já estão lá."""
    deck = seat.setdefault("attractions", [])
    deck.extend(c for c in ids if c not in deck)


def _search_fits(card: dict, act: dict) -> bool:
    """A carta do grimório serve para a busca? ("basic land", "Forest or Plains card", "creature card"...)"""
    types = set(card.get("types") or ())
    if act.get("basic") and not card.get("basic") and card.get("name") not in BASIC_LANDS:
        return False
    if act.get("sub") and not set(act["sub"]) & set(card.get("sub") or BASIC_SUB.get(card.get("name"), ())):
        return False
    if act.get("types") and not set(act["types"]) & types:
        return False
    return True


def _types_fit(types: set[str], want: list[str]) -> bool:
    """Tipos da carta servem para o atalho? "nonland" e "permanent" valem por grupo."""
    if not want:
        return True
    if "nonland" in want and types and "land" not in types and not types & {"instant", "sorcery"}:
        return True
    if "permanent" in want and types and not types & {"instant", "sorcery"}:
        return True
    return bool(types & set(want))


def _target_fits(card: dict | None, item: dict, act: dict, owner_id: int, user_id: int) -> bool:
    """
    A carta do campo serve de alvo? (o tipo e, se o texto pede, de quem é: sua ou de um oponente;
    "populate": só fichas). O comandante na zona de comando não está no campo.
    """
    if item.get("slot") is not None:
        return False
    if not _types_fit(_field_types(card, item), act["what"]):
        return False
    if act.get("token") and not (card or {}).get("token"):
        return False
    controller = item.get("controller") or owner_id
    if act.get("ctl") == "opp" and controller == user_id:
        return False
    if act.get("ctl") == "you" and controller != user_id:
        return False
    return True


def _field_types(card: dict | None, item: dict) -> set[str]:
    """Tipos de uma carta do campo; virada para baixo é uma criatura 2/2 sem nome."""
    if item.get("face_down"):
        return {"creature"}
    return set((card or {}).get("types") or ()) or {_kind_of(card, item)}


def _stack_fits(entry: dict, card: dict | None, act: dict, user_id: int) -> bool:
    """
    O topo da pilha serve para o "anular" do atalho? Mágica ou habilidade, o tipo da mágica
    ("noncreature", "instant or sorcery") e, em "you don't control", que não seja sua.
    """
    if act.get("ctl") == "opp" and entry["uid"] == user_id:
        return False
    if act.get("any"):
        return True
    if act.get("ability"):
        return not entry.get("card")
    if not entry.get("card"):
        return False
    want = act.get("what") or []
    types = set((card or {}).get("types") or ()) or {_kind_of(card)}
    if types & {w[3:] for w in want if w.startswith("non")}:
        return False
    plain = [w for w in want if not w.startswith("non")]
    return not plain or _types_fit(types, plain)


def _regrow_fits(card: dict, act: dict) -> bool:
    return _types_fit(set(card.get("types") or ()), act.get("types") or [])


def _is_creature(card: dict | None, item: dict) -> bool:
    if item.get("face_down"):
        return True
    return "creature" in set((card or {}).get("types") or ()) or _kind_of(card, item) == "creature"


def _pump(item: dict, card: dict | None, p: int, t: int) -> None:
    """
    +N/+N (ou -N/-N) até o fim do turno: muda o contador de força/resistência e guarda quanto mudou
    em "eot", que volta quando o próximo turno começa (Table._start_turn).
    """
    stats = item.get("stats")
    if not stats:
        stats = item["stats"] = {"p": 2, "t": 2} if item.get("face_down") else (_base_stats(card or {}) or {"p": 0, "t": 0})
    before = dict(stats)
    stats["p"] = max(-99, min(999, stats["p"] + p))
    stats["t"] = max(-99, min(999, stats["t"] + t))
    eot = item.setdefault("eot", {"p": 0, "t": 0})
    eot["p"] += stats["p"] - before["p"]
    eot["t"] += stats["t"] - before["t"]
    if not eot["p"] and not eot["t"]:
        del item["eot"]


def _end_of_turn(item: dict) -> None:
    """O que valia "até o fim do turno" acaba: a força/resistência volta (sem mexer no que o jogador mudou à mão)."""
    eot = item.pop("eot", None)
    stats = item.get("stats")
    if eot and stats:
        stats["p"] = max(-99, min(999, stats["p"] - eot["p"]))
        stats["t"] = max(-99, min(999, stats["t"] - eot["t"]))


# Básicos de mesas carregadas antes dos subtipos guardados
BASIC_SUB = {name: (name,) for name in ("Plains", "Island", "Swamp", "Mountain", "Forest")}


def _action_fields(row: dict) -> dict:
    """
    Atalhos da carta (tables/card_actions.py), os gatilhos lembrados pela mesa, se entra virada e,
    nos terrenos, os subtipos e se é básico (para a busca "basic land", "Forest or Plains card" saber
    o que serve). Só os campos que existem.
    """
    type_line = row.get("type_line", "") or ""
    out = {}
    text = row.get("oracle_text", "") or ""
    acts = card_actions.parse(row["name"], type_line, text)
    if acts:
        out["acts"] = acts
    trig = card_actions.triggers(text)
    if trig:
        out["trig"] = trig
    if card_actions.enters_tapped(row["name"], text):
        out["etb_tapped"] = True
    counters = card_actions.etb_counters(row["name"], text)
    if counters:
        out["etb_counters"] = counters
    front = type_line.split(" // ")[0]
    if "Land" in front:
        sub = [s for s in card_actions.LAND_SUBTYPES if s in front.partition(" — ")[2].split()]
        if sub:
            out["sub"] = sub
        if "Basic" in front.partition(" — ")[0]:
            out["basic"] = True
    return out


def _kind_of(card: dict | None, item: dict | None = None) -> str:
    """Tipo guardado na carta; mesas antigas (sem o tipo) adivinham pela força/resistência."""
    if not card:
        return "other"
    if card.get("kind"):
        return card["kind"]
    if (item and item.get("stats")) or _base_stats(card):
        return "creature"
    if card.get("name") in BASIC_LANDS:
        return "land"
    return "other"


def _attach_kind(type_line: str) -> str | None:
    """Equipamento ou aura (pelo tipo da carta): dá para prender em outra carta do campo."""
    front = (type_line or "").split(" // ")[0]
    if "Equipment" in front:
        return "equipment"
    if "Aura" in front:
        return "aura"
    return None


_FACE_DOWN = {"face_down": True, "tapped": False}


def _eyes(owner: dict, item: dict) -> set:
    """Quem vê a frente de uma carta virada para baixo: o dono e quem controla, ou só quem está em "eyes"."""
    return set(item["eyes"]) if "eyes" in item else {owner["user_id"], item.get("controller")}


def _field_item(cid: str, x: float, y: float, card: dict | None = None) -> dict:
    """
    Carta entrando no campo. Criaturas (e veículos) já entram com o contador de força/resistência
    impresso; planeswalkers, com os marcadores de lealdade iniciais; "This land enters tapped.", virada;
    "enters with two +1/+1 counters on it", com os marcadores.
    """
    item = {"id": cid, "x": x, "y": y, "tapped": bool(card and card.get("etb_tapped")), "counters": {}, "stats": None}
    if card:
        item["stats"] = _base_stats(card)
        loyalty = _stat_int(card.get("loyalty"))
        if loyalty:
            item["counters"]["Loyalty"] = loyalty
        for kind, n in (card.get("etb_counters") or {}).items():
            if len(item["counters"]) < MAX_COUNTER_KINDS:
                item["counters"][kind] = min(999, n)
    return item


def _deck_card(row: dict) -> dict:
    """Uma carta do deck na mesa, a partir de uma linha da lista (tables/store.py, deck_cards)."""
    return {
        "name": row["name"],
        "image": row["image"],
        "back": row.get("back", ""),
        "commander": bool(row["is_commander"]),
        "power": row.get("power", ""),
        "toughness": row.get("toughness", ""),
        "loyalty": row.get("loyalty", ""),
        "attach": _attach_kind(row.get("type_line", "")),
        "kind": _card_kind(row.get("type_line", "")),
        "types": _card_types(row.get("type_line", "")),
        "cost": row.get("mana_cost") or "",
        **_mana_of(row.get("type_line", ""), row.get("oracle_text", ""), row["name"]),
        **_action_fields(row),
    }


def _commanders_on_field(ids: list[str], cards: dict | None = None) -> list[dict]:
    """Comandantes na zona do comandante (o quadro no canto do campo), parceiros lado a lado."""
    items = [_field_item(cid, CMD_X, 0.0, (cards or {}).get(cid)) for cid in ids]
    for k, item in enumerate(items):
        item["slot"] = min(k, MAX_CMD_SLOTS - 1)
    return items


def _clamp01(value, default: float) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return default
    return round(max(0.0, min(1.0, float(value))), 4)


# ---- restaurar uma partida fechada sem vencedor (Rever → Restaurar mesa; tables/views.py) ------


def _resumed(data: dict, replay: dict, replay_id: int, host_id: int, closed_at: float | None) -> dict:
    """
    Acerta a mesa restaurada para voltar a rodar: aberta de novo agora, sem resultado, contando como
    mesa de quem restaurou. As horas jogadas contam só esta volta (a anterior já contou ao fechar);
    a duração da partida para rever não conta o tempo em que ela ficou fechada; o turno em
    andamento segue de onde parou (sem o tempo parado).
    """
    now = time.time()
    for key in ("closed", "time_counted", "ach_counted", "replay_saved", "end_request", "close_request",
                "two_seated_at", "open_turn"):
        data.pop(key, None)
    data["changed_at"] = now
    data["result"] = None
    data["created_by"] = host_id
    data["restored_from"] = replay_id
    data["game_started"] = now
    ended = replay.get("ended") or now
    data["replay_started"] = (replay.get("started") or now) + max(0.0, now - ended)
    turn = data["turn"]
    if turn.get("player") is not None:
        ran = (closed_at - turn["started_at"]) if closed_at and turn.get("started_at") else 0
        turn["started_at"] = now - max(0.0, min(ran, IDLE_CLOSE))
    for seat in data["seats"].values():
        seat.pop("afk", None)
    table = Table(data)
    host = table.seat_of(host_id)
    if host is not None:
        table._log(host, "restored")
    return data


def restore_snapshot(code: str, snap: dict, replay: dict, replay_id: int, host_id: int) -> dict:
    """
    Mesa restaurada da cópia guardada ao fechar (Table.resume_data): volta exatamente como estava,
    com o grimório na mesma ordem. O turno em andamento continua (sai da partida salva ao juntar).
    """
    data = json.loads(json.dumps(snap))
    open_turn = bool(data.get("open_turn"))
    if data.get("code") != code:
        data["dealt"] = []  # o sorteio de origem ficou com o código antigo
    data["code"] = code
    data["replay"] = []
    data["restored_cut"] = open_turn
    data["prefix_turns"] = max(0, len(replay.get("turns") or []) - open_turn)
    return _resumed(data, replay, replay_id, host_id, data.get("changed_at"))


def replay_moment(replay: dict, turn: int, event: int | None) -> tuple[list[dict], list[dict]]:
    """
    Um momento da partida para rever, como o rever mostra (frontend/src/lib/replay.ts, replaySteps):
    depois da ação `event` do turno `turn` (índices), ou no fim dele (None). Devolve as fotos de cada
    lugar nesse momento e os turnos até ele: os anteriores inteiros e o próprio só até a ação, com
    as fotos do momento no lugar das do fim do turno. ActionError fora da partida.
    """
    turns = replay.get("turns") or []
    if not 0 <= turn < len(turns):
        raise ActionError("bad_moment")
    events = turns[turn].get("events") or []
    if event is not None and not 0 <= event < len(events):
        raise ActionError("bad_moment")
    now: dict[int, dict] = {}
    for t in turns[:turn]:
        for e in t.get("events") or []:
            now.update((b["seat"], b) for b in e.get("b") or [])
        now.update((b["seat"], b) for b in t.get("boards") or [])
    current = turns[turn]
    if event is None:
        return list(current.get("boards") or []), turns[:turn + 1]
    for e in events[:event + 1]:
        now.update((b["seat"], b) for b in e.get("b") or [])
    boards = [now.get(b["seat"], b) for b in current.get("boards") or []]
    return boards, [*turns[:turn], {**current, "boards": boards, "events": events[:event + 1], "took": None}]


def rebuild_from_replay(
    code: str, replay: dict, replay_id: int, host_id: int, decks: dict, extra: dict, setup: dict, dealt: list,
    moment: tuple[int, int | None] | None = None,
) -> dict:
    """
    Mesa restaurada de uma foto da partida para rever: a última (partida salva antes da cópia
    completa existir) ou a de um momento qualquer (`moment`: turno e ação, ver replay_moment).
    Campo (posição, virada, marcadores, força/resistência, presa em outra), mão, cemitério, exílio,
    vida e veneno voltam como estavam; o resto do deck vira o grimório, embaralhado. Cartas viradas
    para baixo (ninguém sabe quais eram) voltam para o grimório. Do meio da partida, o rever da mesa
    restaurada fica com os turnos até o momento ("restored_keep"), sem o resto de antes.
    `decks`: {user_id: linhas do deck} (tables/store.py, deck_cards); `extra`: {nome: linha} das
    cartas que não estão mais no deck.
    """
    turns = replay.get("turns") or []
    if not turns:
        raise ActionError("nothing_to_restore")
    if moment is not None:
        picture, turns = replay_moment(replay, *moment)
        last = {**turns[-1], "boards": picture}
    else:
        last = turns[-1]
    boards = {b["seat"]: b for b in last.get("boards") or []}
    names = replay.get("cards") or {}
    ids = set(names)
    for b in boards.values():
        ids.update(e.get("id") for e in b.get("field") or [] if isinstance(e, dict))
    top = max((int(c[1:]) for c in ids if isinstance(c, str) and c[:1] == "c" and c[1:].isdigit()), default=0)
    data = new_table(code, dealt, setup)
    data["next_id"] = top + 1
    table = Table(data)
    for p in sorted(replay.get("players") or [], key=lambda p: p["seat"]):
        seat = new_seat(p["user"], p["name"], p["seat"])
        data["seats"][str(p["user"])] = seat
        pool: dict[str, list[dict]] = {}
        for row in decks.get(p["user"]) or []:
            pool.setdefault(row["name"], []).extend([row] * min(row["quantity"], MAX_DECK_CARDS))
        board = boards.get(p["seat"]) or {}
        cards, zones = {}, empty_zones()

        def card_for(cid: str, cards=cards, pool=pool) -> dict | None:
            info = names.get(cid)
            if not info or cid in cards:
                return None
            left = pool.get(info.get("name"))
            row = left.pop() if left else extra.get(info.get("name"))
            if row is None:  # carta que não existe mais no banco: só com o nome e a imagem
                row = {"name": info.get("name", ""), "image": info.get("image", ""), "back": info.get("back", ""),
                       "is_commander": False}
            cards[cid] = _deck_card(row)
            return cards[cid]

        # Cartas do campo como a partida salva guarda (_replay_card): id, virada, posição e o estado
        for entry in board.get("field") or []:
            cid = entry.get("id") if isinstance(entry, dict) else None
            if not cid or entry.get("face_down") or "x" not in entry:
                continue
            if entry.get("token"):
                cards[cid] = card = {"name": entry.get("name", ""), "image": entry.get("image", ""), "back": "",
                                     "token": True, "power": "", "toughness": ""}
            else:
                card = card_for(cid)
                if card is None:
                    continue
            if entry.get("commander"):
                card["commander"] = True
            item = {"id": cid, "x": _clamp01(entry["x"], 0.5), "y": _clamp01(entry.get("y"), 0.5),
                    "tapped": bool(entry.get("tapped")), "counters": dict(entry.get("counters") or {}),
                    "stats": entry.get("stats")}
            if entry.get("slot") is not None:
                item["slot"] = entry["slot"]
            if entry.get("attached_to"):
                item["attached_to"] = entry["attached_to"]
            if entry.get("flipped") and card.get("back"):
                item["flipped"] = True
            zones["battlefield"].append(item)
        for zone, key in (("hand", "hd"), ("graveyard", "gy"), ("exile", "ex")):
            for cid in board.get(key) or []:
                if card_for(cid) is not None:
                    zones[zone].append(cid)
        for pile in board.get("pl") or []:  # montes abertos; dos fechados, as cartas voltam ao grimório
            if pile.get("open"):
                zones[f"pile:{pile['id']}"] = [cid for cid in pile.get("cards") or [] if card_for(cid) is not None]
                seat.setdefault("piles", []).append({k: pile[k] for k in ("id", "x", "y", "label", "open", "shared")})
                seat["next_pile"] = max(seat.get("next_pile", 0), int(str(pile["id"])[1:]))
        seat.update(cards=cards, zones=zones)
        # O que sobrou do deck: comandante que não apareceu em lugar nenhum volta à zona dele; o resto, ao grimório
        for rows in pool.values():
            for row in rows:
                cid = table._new_id()
                cards[cid] = _deck_card(row)
                if row["is_commander"]:
                    item = _field_item(cid, CMD_X, 0.0, cards[cid])
                    item["slot"] = table._cmd_slot(seat)
                    zones["battlefield"].append(item)
                else:
                    zones["library"].append(cid)
        _random.shuffle(zones["library"])
        seat.update(
            deck={k: p["deck"].get(k) for k in ("kind", "ref", "name")},
            life=board.get("life", STARTING_LIFE), poison=board.get("poison", 0), opening=False,
            hand_shown=[], hand_spectators=False, cmd_zone=True,
        )
    on_field = {item["id"] for s in data["seats"].values() for item in s["zones"]["battlefield"]}
    for s in data["seats"].values():
        for item in s["zones"]["battlefield"]:
            if item.get("attached_to") and item["attached_to"] not in on_field:
                item["attached_to"] = None
    player = next((p["user"] for p in replay.get("players") or [] if p["name"] == last.get("player")), None)
    data["turn"] = {"player": player, "number": last.get("turn") or 1}
    if player is not None:
        data["turn"]["started_at"] = time.time()
    data["prefix_turns"] = len(turns)
    if moment is not None:
        data["restored_keep"] = list(moment)
    return _resumed(data, replay, replay_id, host_id, None)


TABLES: dict[str, Table] = {}


class ServerFull(Exception):
    """Já há MAX_TABLES mesas abertas: mesa nova só quando outra fechar."""


class TooManyTables(Exception):
    """A conta já abriu TABLES_PER_USER mesas que continuam abertas."""


def check_new_table(user_id: int, own: bool = True) -> None:
    """
    Pode abrir uma mesa nova? (Entrar numa que já existe não passa por aqui.) `own=False`: mesa de
    torneio, que não conta no limite de mesas por conta.
    """
    live = [t for t in TABLES.values() if not t.expired()]
    if len(live) >= MAX_TABLES:
        raise ServerFull
    if own and sum(1 for t in live if t.data.get("created_by") == user_id) >= TABLES_PER_USER:
        raise TooManyTables
