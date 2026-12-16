import type { ArrangeGrid } from '../lib/arrangeGrid'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getAuthToken, wsUrl } from '../lib/api'
import { applyLocal, isOptimistic } from '../lib/tableOptimistic'
import { receiveInk, type InkPiece } from '../lib/tableInk'
import { clearCursors, receiveCursors, type CursorMove } from '../lib/tableCursors'
import { receiveReaction } from '../lib/tableReactions'
import { receivePileCards } from '../lib/tablePiles'
import { clearTyping, receiveTyping } from '../lib/tableTyping'
import type { CardAct } from '../components/table/cardActs'
import type { Trigger } from '../components/table/TriggerReminders'
import type { TableOptions } from '../lib/types'

/** Cores da mana em aberto: as cinco, incolor e "A" (qualquer cor) */
export const MANA_COLORS = ['W', 'U', 'B', 'R', 'G', 'C', 'A'] as const
export type ManaColor = (typeof MANA_COLORS)[number]

export type ZoneName = 'library' | 'hand' | 'battlefield' | 'graveyard' | 'exile' | 'command' | 'facedown' | 'revealed'
export type TableCard = {
  id: string
  name: string
  image: string
  back: string
  /** Equipamento ou aura: ao entrar no campo, pede a carta onde prender */
  attach?: 'equipment' | 'aura' | null
  /** Tipos da carta (cemitério, exílio...): creature, artifact, enchantment... Mesas antigas não têm */
  types?: string[]
  /** Atalhos que o texto da carta permite (só nas suas cartas da mão e do campo) */
  acts?: CardAct[]
  /** Cemitério e exílio: marcadores e nota que o dono pôs na carta (somem quando ela sai da pilha) */
  counters?: Record<string, number>
  note?: string | null
  /** Custo de mana impresso, da frente ("{1}{G}"); cartas de mesas antigas não têm */
  cost?: string
  /** Só na sua mão: a sua mana (em aberto e desvirada) paga o custo agora */
  payable?: boolean
  /** Turno em que a carta chegou à zona em que está (campo, cemitério, exílio, reveladas) */
  since?: number
  /** No exílio de outro jogador: você pegou do grimório dele e pode jogá-la (id de quem pode) */
  lent?: number
}
export type FieldCard = TableCard & {
  x: number
  y: number
  tapped: boolean
  counters: Record<string, number>
  token: boolean
  /** Carta de ajuda (Monarca, Iniciativa, O Anel, Radiação...): ficha sem o selo "Ficha" */
  helper: boolean
  commander: boolean
  /** Força/resistência atuais (sem contar marcadores +1/+1); null = carta sem contador de força */
  stats: { p: number; t: number } | null
  /** Força/resistência impressas na carta */
  base: { p: number; t: number } | null
  /** Quanto de `stats` é "até o fim do turno" (atalho +N/+N): volta quando o próximo turno começa */
  eot?: { p: number; t: number }
  /** Dono (id da conta) e quem controla, se for outro jogador */
  owner: number
  controller: number | null
  /** Presa em outra carta do campo (equipamento, aura) */
  attached_to: string | null
  inverted: boolean
  highlight: boolean
  locked: boolean
  /** Virada para baixo: para quem não pode ver, nome e imagem vêm vazios */
  face_down: boolean
  flipped: boolean
  note: string | null
  /** Símbolos (marcações e habilidades), vários ao mesmo tempo */
  symbols: string[]
  /** Vaga na zona do comandante (o quadro no canto do campo); null = solta no campo */
  slot?: number | null
  /** Gatilhos de manutenção, combate e etapa final (lembretes da mesa) */
  trig?: Trigger[]
  /** Atração (Unfinity): os números acesos (rolar para visitar) */
  lights?: number[]
}
/** Destinos de "comprar para" (do topo ou do fundo do grimório) */
export type DrawTarget = 'hand' | 'graveyard' | 'exile' | 'facedown' | 'battlefield' | 'battlefield_down'
export type UndoRequest = {
  /** Desfazer a última ação, ou voltar a mesa inteira para um momento do histórico */
  kind: 'undo' | 'rewind'
  by: number
  name: string
  entry: LogItem
  needed: { id: number; name: string; approved: boolean }[]
  /** Segundos até o pedido expirar */
  left: number
}
export type TableUndo = {
  count: number
  last: LogItem | null
  /** Registros do log para onde a mesa pode voltar */
  checkpoints: number[]
  request: UndoRequest | null
}
/** Fases do turno (barra de fases; só marcação, a mesa não tem regras) */
export type TurnPhase = 'upkeep' | 'draw' | 'main1' | 'combat' | 'main2' | 'end'
export const TURN_PHASES: TurnPhase[] = ['upkeep', 'draw', 'main1', 'combat', 'main2', 'end']
/** Resumo da partida (fim de partida; imagem para compartilhar) */
export type GameSummary = {
  players: {
    name: string
    seat: number
    life: number
    deck: string
    commanders: { name: string; image: string }[]
    /** Colocação (1 = venceu; quem desistiu, a posição em que saiu); null = não se sabe */
    place?: number | null
    team?: number | null
  }[]
  turns: number
  seconds: number | null
  decisive: { card: string | null; image: string; damage: number } | null
}
export type TableDeck = { kind: 'precon' | 'user'; ref: string; name: string }
/** Deck de outro jogador numa mesa com os decks escondidos até o primeiro turno (sem nome nem ref) */
export type HiddenDeck = { kind: 'hidden'; ref: ''; name: '' }
export type TablePlayer = {
  id: number
  name: string
  /** Foto de perfil (no lugar do ícone da cadeira) */
  avatar?: string | null
  /** Apoiador do site: selo e nome dourado */
  supporter?: boolean
  /** Fundador (selo permanente) */
  founder?: boolean
  /** Cor do verso das cartas dele (apoiador; lib/sleeves.ts) */
  sleeve?: string | null
  /** Fundo do campo dele (apoiador; endereço da imagem) */
  playmat?: string | null
  /** Fundador com apoio ativo: imagem do verso das cartas, brilho foil e moldura animada na foto */
  sleeve_image?: string | null
  foil?: boolean
  frame?: boolean
  /** Lugar da IA numa mesa casual: o nome de quem a pôs ("IA de fulano") */
  ai_of?: string | null
  seat: number
  life: number
  online: boolean
  /** Ausente (AFK): o turno pula; volta sozinho ao fazer qualquer coisa */
  afk: boolean
  /** Desistiu (ou foi eliminado): a colocação em que saiu; null = ainda jogando. Os turnos dele são pulados */
  out?: number | null
  /** Two-Headed Giant: a dupla (1 ou 2); null fora das mesas em duplas */
  team?: number | null
  /** Para quem este jogador está mostrando a mão (ids). Quem está na lista recebe a mão em `hand` */
  hand_shown: number[]
  /** Mostrando a mão para quem está assistindo (eles recebem a mão em `hand`) */
  hand_spectators: boolean
  deck: TableDeck | HiddenDeck | null
  poison: number
  /**
   * Mana em aberto, por cor (só as que têm algo): sobe ao virar fontes de mana, desce ao desvirar e
   * quando o jogador gasta; zera ao passar o turno. "A" = qualquer cor (fontes em que se escolhe a cor)
   */
  mana: Partial<Record<ManaColor, number>>
  /** Começo da partida: mão inicial e mulligan, até o jogador passar o primeiro turno */
  opening: boolean
  /** Topo do grimório sempre revelado (e a carta de cima, que todos veem) */
  top_revealed: boolean
  top: TableCard | null
  /** Dano de comandante recebido, por id (conta) de quem causou */
  cmd_damage: Record<string, number>
  /** Imposto de comandante: vezes que cada comandante (id da carta) foi conjurado */
  tax: Record<string, number>
  /** Quantos comandantes o deck tem (vagas da zona do comandante) */
  commanders?: number
  counts: Record<ZoneName, number>
  /** Mini-grimório de Atrações: quantas ainda estão nele e quantas o jogador carregou (0 = sem) */
  attractions?: number
  attraction_total?: number
  /** Arqui-inimigo: esquemas no deck (0 = sem deck de esquemas) e os contínuos em andamento */
  schemes?: number
  ongoing?: ExtraCard[]
  battlefield: FieldCard[]
  graveyard: TableCard[]
  exile: TableCard[]
  command: TableCard[]
  /** Cartas viradas do topo uma a uma (cascata, descobrir), que todos veem até irem para outra zona */
  revealed: TableCard[]
  /** Caixas no campo (frações do campo do dono), com um nome e um marcador próprio */
  boxes: FieldBox[]
  /** Montes no campo */
  piles?: FieldPile[]
  /** Só para o próprio jogador; para os outros vem null (só a quantidade em counts) */
  hand: TableCard[] | null
  facedown: TableCard[] | null
}
export type LogItem = {
  id?: number
  kind: string
  text?: string
  image?: string
  sides?: number
  counter?: string
  source?: string
  next?: string
  /** Passar o turno: quanto durou o turno de quem passou (segundos) */
  took?: number
  winner?: string | null
  /** Alvo com várias cartas de uma vez */
  refs?: string[]
  /** Monte novo que é de todos */
  shared?: boolean
  /** Carta que entrou no campo já virada para baixo (soltar com Alt) */
  down?: boolean
  /** Carta da ação (sacudir, alvo) e dono, quando a carta é de outro jogador */
  ref?: string
  owner?: string
  /** Desfazer: a ação desfeita (como saiu no log) */
  undone?: LogItem
  /** Cartas reveladas de uma vez (topo do grimório); Atrações visitadas (midway: Myra copia a exilada) */
  cards?: { name: string; image: string; midway?: boolean }[]
  /** Alvo: carta (id e dono) ou jogador (cadeira) */
  to_ref?: string
  to_owner?: string
  to_seat?: number
  p?: number
  t?: number
  who: string
  seat: number
  /** Ausente/de volta: o jogador marcado (null = quem fez se marcou) */
  target?: string | null
  /** Mostrar/esconder a mão: para quem está assistindo */
  spectators?: boolean
  /** Atalho de carta usado (card_action): qual modelo e, num alvo, o que fez (destroy, exile...) */
  act?: string
  do?: string
  /** Conquista ganha na mesa (lib/achievements.ts) */
  key?: string
  /** Aviso rápido: "alert" (tenho uma resposta) ou "ok" (sem resposta) */
  what?: string
  card?: string | null
  frm?: string | number
  to?: string | number
  n?: number
  deck?: string
  position?: 'top' | 'bottom' | null
  /** Várias cartas para o grimório em ordem aleatória (move_many) */
  random?: boolean
  /** Sorteio de quem começa: o d20 de cada um (com os desempates), na ordem final; e se os lugares mudaram */
  rolls?: { name: string; seat: number; n: number[] }[]
  seats?: boolean
  /** Soundboard: id do som tocado (o nome vem em card e o emoji em what) */
  sound?: string
}
/** Item da pilha: carta lançada (com dono) ou habilidade (ability: nome e imagem da carta de origem, se houver) */
export type StackItem = {
  sid: string
  owner: number
  seat: number
  name: string
  image: string
  text: string | null
  ability: boolean
}

/** Carta de um deck à parte da mesa: plano, fenômeno ou esquema */
export type ExtraCard = { name: string; image: string; phenomenon?: boolean; ongoing?: boolean }

/** Pedido de controle de uma carta: quem pediu (from) e quem responde (to, quem controla agora) */
export type ControlRequest = {
  card: string
  name: string
  image: string
  from: number
  from_name: string
  to: number
  to_name: string
  /** Quando vence (segundos desde 1970, relógio do servidor) */
  until: number
}
/** Pedido de uma carta do grimório de outro jogador (efeitos de roubar do grimório) */
/** Cochicho: mensagem só entre dois jogadores (fica só na memória do servidor) */
export type Whisper = {
  id: number
  from: number
  from_name: string
  to: number
  to_name: string
  /** Cadeira de quem mandou (a cor do ponto) */
  seat: number
  text: string
  /** O último registro do log quando foi mandado: o chat encaixa o cochicho logo depois dele */
  after: number
}

export type LibraryRequest = {
  from: number
  from_name: string
  to: number
  to_name: string
  /** up: no exílio do dono, virada para cima (quem pediu pode jogá-la); down: no lado de quem pediu, virada para baixo; battlefield: no campo de quem pediu */
  dest: LibraryDest
  /** Só as N do topo (null: o grimório todo) */
  n: number | null
  /** O dono aceitou: quem pediu já pode escolher a carta */
  granted: boolean
  until: number
}
/** play_*: jogar a carta do topo, sem escolher (no campo do dono, para cima ou para baixo, ou no seu, para baixo) */
export type LibraryDest = 'up' | 'down' | 'battlefield' | 'play_up' | 'play_down' | 'play_mine'
export type FieldBox = { id: string; x: number; y: number; w: number; h: number; label: string; n: number }
/** Monte no campo: aberto, `cards` traz as cartas (a de cima primeiro); fechado, só quantas são (`n`) */
export type FieldPile = {
  id: string
  x: number
  y: number
  label: string
  open: boolean
  /** Qualquer jogador compra dele e põe cartas nele */
  shared: boolean
  n: number
  cards: TableCard[] | null
}
/** Reação de um jogador (sticker do Upkeeper ou emoji), para a mesa toda ou em cima de uma carta */
export type Reaction = { by: number; seat: number; sticker?: string; emoji?: string; card: string | null; at: number }
export type HandSort = 'type' | 'color' | 'cost'
export type DealtDeck = { position: number; player: string; deck: TableDeck; claimed: boolean }
export type TableState = {
  code: string
  max_seats: number
  players: TablePlayer[]
  log: LogItem[]
  dealt: DealtDeck[]
  /** Partida encerrada: vencedor (id da conta) ou null se terminou sem vencedor */
  result: {
    winner: number | null
    winner_name: string | null
    by: string
    turn: number
    summary?: GameSummary
    /** Lado vencedor (a dupla, no Two-Headed Giant) */
    winners?: number[]
    /** Colocação por id (texto) */
    places?: Record<string, number>
  } | null
  /** Desfazer: quantas ações suas dá para desfazer, a última, e o pedido aberto na mesa */
  undo: TableUndo
  /** Pedidos de controle que você fez ou precisa responder */
  control: ControlRequest[]
  /** Pedidos de carta do grimório que você fez ou precisa responder */
  library_requests: LibraryRequest[]
  /** Cochichos que você mandou ou recebeu */
  whispers: Whisper[]
  /** Quem está assistindo (mesa cheia) */
  spectators: string[]
  /** Planechase: o plano atual, quantos sobram no deck e as rolagens do dado planar neste turno */
  planechase?: { current: ExtraCard; left: number; rolls: Record<string, number> } | null
  /** Pilha (stack) da mesa: mágicas e habilidades esperando resolver, o topo no fim */
  stack?: StackItem[]
  /** De quem é o turno (id da conta) e o número do turno */
  /** started_at: quando o turno começou (segundos, relógio do servidor) */
  /** lands: terrenos jogados neste turno por jogador (id da conta em texto) */
  /** team: Two-Headed Giant, a dupla que está com a vez (as duas pessoas jogam o turno juntas) */
  turn: {
    player: number | null
    number: number
    started_at?: number
    phase?: TurnPhase
    lands?: Record<string, number>
    team?: number
  }
  /** Segundos até a mesa fechar por inatividade (quando o estado foi enviado) e o prazo total */
  idle_left: number
  idle_close: number
  you: number
  /** Opções escolhidas ao abrir a mesa (título, estilo, só amigos, espectadores) */
  options: TableOptions
  /** Passou o primeiro turno: ninguém mais senta, só assiste */
  started: boolean
  /** Fim de partida pedido por um jogador, esperando outro confirmar */
  end_request: EndRequest | null
  /** Pedido de fechar a mesa esperando outro jogador confirmar */
  close_request: CloseRequest | null
  /**
   * Mesa de liga de torneio antes do 1º turno: começa com o pod completo ou 5 minutos depois
   * que o 2º jogador sentou. left: segundos que faltam (null: ainda não há 2 sentados)
   */
  start_lock?: { seated: number; needed: number; left: number | null } | null
}
/** Pedido de fim de partida: quem pediu, o vencedor marcado (null = sem vencedor) e o tempo que falta */
export type CloseRequest = { by: number; name: string; left: number }
export type EndRequest = {
  by: number
  name: string
  winner: number | null
  winner_name: string | null
  /** Mesa de liga de torneio: a ordem de chegada (o vencedor primeiro) */
  placings?: { id: number; name: string }[] | null
  left: number
}
/** Busca de um atalho de carta: as cartas do grimório que servem, para o jogador escolher */
export type ActionPick = { card: string; index: number; cards: TableCard[] }
/** ids: as cartas da primeira resposta (no "olhar o topo", a janela só mostra essas) */
export type Peek = { mode: 'top' | 'search'; cards: TableCard[]; ids: string[] }
export type TableStatus =
  | 'connecting'
  | 'open'
  | 'reconnecting'
  | 'full'
  | 'unauthorized'
  | 'invalid'
  | 'closed'
  // Limites contra abuso (tables/consumers.py): ações ou abas demais, mesas demais na conta, servidor cheio
  | 'blocked'
  | 'limit'
  | 'busy'
  // Você abandonou a mesa (o lugar ficou livre)
  | 'left'
  // Opções da mesa: sem espectadores, só amigos de quem abriu, partida já começada (só assistir)
  | 'no_watch'
  | 'friends_only'
  | 'started'
  // Mesa de uma partida de torneio e você não está nela (pode assistir)
  | 'not_in_match'
/** Por que a mesa fechou: 10 minutos sem alteração ("idle") ou um jogador encerrou ("closed") */
export type TableClosed = { reason: 'idle' | 'closed' | 'finished'; by: string | null }
/** Ações que valem para várias cartas de uma vez ("each"): as de uma carta, sem o id dela */
export type EachAction =
  | { type: 'counter'; kind: string; delta: number }
  | { type: 'stat'; which: 'p' | 't'; delta: number }
  | { type: 'toggle_stats' | 'clone' | 'shake' | 'invert' | 'highlight' | 'lock' | 'face_down' | 'flip' }
  | { type: 'clone'; n: number }
  | { type: 'note'; text: string }
  | { type: 'symbol'; symbol: string | null }
  | { type: 'control'; to: number }
export type TableAction =
  | { type: 'load_deck'; kind: 'precon' | 'user'; ref: string; for_ai?: boolean }
  | { type: 'draw'; n?: number }
  | { type: 'move'; card: string; to: ZoneName; x?: number; y?: number; position?: 'top' | 'bottom'; slot?: boolean; down?: boolean }
  | { type: 'tap'; card: string }
  | { type: 'untap_all' | 'shuffle' | 'mulligan' | 'restart' }
  | { type: 'arrange'; grid?: ArrangeGrid }
  | { type: 'life'; delta: number }
  | { type: 'counter'; card: string; kind: string; delta: number }
  | { type: 'tax'; card: string; delta: number }
  | { type: 'cmd_damage'; from: number; delta: number }
  | { type: 'poison'; delta: number }
  | { type: 'mana'; color: ManaColor; delta: number }
  | { type: 'mana'; clear: true }
  | { type: 'peek'; n: number | null; quiet?: boolean }
  | { type: 'reveal'; card: string }
  | {
      type: 'token'
      name: string
      image: string
      x?: number
      y?: number
      power?: string
      toughness?: string
      back?: string
      helper?: boolean
    }
  | { type: 'stat'; card: string; which: 'p' | 't'; delta: number }
  | { type: 'toggle_stats'; card: string }
  | { type: 'clone'; card: string; n?: number }
  | { type: 'sort_hand'; by: HandSort }
  | { type: 'pay'; card: string }
  | { type: 'reveal_next' | 'reveal_bottom' | 'reveal_back' | 'library_cards' }
  | { type: 'request_library'; player: number; to: LibraryDest; n: number | null }
  | { type: 'answer_library'; from: number; accept: boolean }
  | { type: 'take_library'; card: string }
  | { type: 'box_add'; x: number; y: number; w: number; h: number; label: string }
  | { type: 'box_set'; box: string; x?: number; y?: number; w?: number; h?: number; label?: string; n?: number }
  | { type: 'box_remove'; box: string }
  | { type: 'pile_new'; label: string; open: boolean; shared: boolean; top: number; cards?: string[]; x: number; y: number }
  | { type: 'pile_set'; pile: string; x?: number; y?: number; label?: string; open?: boolean; shared?: boolean }
  | { type: 'pile_put'; owner: number; pile: string; cards: string[]; position?: 'top' | 'bottom' }
  | { type: 'pile_draw'; owner: number; pile: string; n?: number; card?: string }
  | { type: 'pile_shuffle'; owner: number; pile: string }
  | { type: 'pile_look'; pile: string }
  | { type: 'pile_remove'; pile: string; to: 'library' | 'hand' | 'graveyard' | 'exile' }
  | { type: 'shake' | 'invert' | 'highlight' | 'lock' | 'face_down' | 'flip'; card: string }
  | { type: 'note'; card: string; text: string }
  | { type: 'draw_to'; n: number; to: DrawTarget; from?: 'top' | 'bottom' }
  | { type: 'tap_many'; cards: string[]; tapped: boolean }
  /** A mesma ação em várias cartas selecionadas (um desfazer só) */
  | { type: 'each'; cards: string[]; action: EachAction }
  /** random: no grimório, em ordem aleatória (sorteada no servidor; até 300 cartas de uma vez) */
  | { type: 'move_many'; cards: string[]; to: ZoneName; position?: 'top' | 'bottom'; random?: boolean }
  | { type: 'place_many'; places: { card: string; x: number; y: number }[] }
  | { type: 'reveal_top'; n: number }
  | { type: 'reorder_top'; order: string[] }
  | { type: 'top_revealed' | 'reveal_last_draw' | 'scoop' }
  | { type: 'symbol'; card: string; symbol: string | null }
  | { type: 'control'; card: string; to: number }
  | { type: 'request_control'; card: string }
  | { type: 'answer_control'; card: string; accept: boolean }
  | { type: 'set_afk'; player: number; afk: boolean }
  | { type: 'show_hand'; to: number | null | 'spectators'; show: boolean }
  | { type: 'attach'; card: string; to: string | null }
  | { type: 'target'; card?: string; cards?: string[]; to_card?: string; to_player?: number }
  | { type: 'roll'; sides: number }
  | { type: 'roll_start'; seats: boolean }
  | { type: 'phase'; phase: TurnPhase }
  | { type: 'land'; played: boolean }
  | { type: 'sound'; sound: string }
  | { type: 'chat'; text: string }
  | { type: 'whisper'; to: number; text: string }
  | { type: 'pass_turn' | 'new_game' | 'keep_alive' | 'close_table' | 'undo' | 'abandon' | 'practice_switch' }
  | { type: 'pilot'; on: boolean }
  | { type: 'undo_vote'; approve: boolean }
  | { type: 'rewind'; to: number }
  | { type: 'end_game'; winner: number | null; placings?: number[] }
  | { type: 'end_vote'; approve: boolean }
  /** Desistir / fui eliminado (o seu lado sai da partida com a colocação) */
  | { type: 'concede' }
  /** Two-Headed Giant, antes do 1º turno: trocar de dupla */
  | { type: 'team'; team: 1 | 2 }
  | { type: 'close_vote'; approve: boolean }
  | {
      type: 'card_action'
      card: string
      index: number
      pick?: string[]
      n?: number
      image?: string
      /** Verso da carta de ajuda (monarca, iniciativa) */
      back?: string
      target?: string
      player?: number
    }
  | { type: 'signal'; what: 'alert' | 'ok' }
  | { type: 'zone_counter'; card: string; kind: string; delta: number }
  | { type: 'zone_note'; card: string; text: string }
  | { type: 'random_hand'; to: 'reveal' | 'graveyard' | 'exile' }
  | { type: 'attractions'; cards: { name: string; image: string; lights: number[] }[] }
  | { type: 'open_attraction' | 'visit' }
  | { type: 'planes'; cards: ExtraCard[] }
  | { type: 'schemes'; cards: ExtraCard[] }
  | { type: 'planeswalk' | 'planar_roll' | 'scheme' }
  | { type: 'abandon_scheme'; index: number }
  | { type: 'cast'; card: string }
  | { type: 'ability'; card: string | null; text: string }
  | { type: 'resolve'; sid?: string }
  | { type: 'unstack'; sid: string; to: 'hand' | 'graveyard' | 'exile' | 'library' }

const ZONE_COUNTS: Record<ZoneName, number> = {
  library: 0,
  hand: 0,
  battlefield: 0,
  graveyard: 0,
  exile: 0,
  command: 0,
  facedown: 0,
  revealed: 0,
}

/** Completa campos que faltarem numa carta do campo (servidor de outra versão). */
function normalizeCard(c: Partial<FieldCard> & TableCard, ownerId: number): FieldCard {
  return {
    ...c,
    x: c.x ?? 0.5,
    y: c.y ?? 0.5,
    tapped: !!c.tapped,
    counters: c.counters ?? {},
    token: !!c.token,
    helper: !!c.helper,
    commander: !!c.commander,
    stats: c.stats ?? null,
    base: c.base ?? null,
    owner: c.owner ?? ownerId,
    controller: c.controller ?? null,
    attached_to: c.attached_to ?? null,
    inverted: !!c.inverted,
    highlight: !!c.highlight,
    locked: !!c.locked,
    face_down: !!c.face_down,
    flipped: !!c.flipped,
    note: c.note ?? null,
    symbols: c.symbols ?? ((c as { symbol?: string | null }).symbol ? [(c as { symbol?: string }).symbol!] : []),
  }
}

function normalizePlayer(p: TablePlayer): TablePlayer {
  return {
    ...p,
    deck: p.deck ?? null,
    poison: p.poison ?? 0,
    mana: typeof p.mana === 'object' && p.mana ? p.mana : {},
    afk: !!p.afk,
    out: p.out ?? null,
    team: p.team ?? null,
    hand_shown: p.hand_shown ?? [],
    hand_spectators: !!p.hand_spectators,
    opening: p.opening ?? false,
    top_revealed: !!p.top_revealed,
    top: p.top ?? null,
    cmd_damage: p.cmd_damage ?? {},
    tax: p.tax ?? {},
    counts: { ...ZONE_COUNTS, ...p.counts },
    battlefield: (p.battlefield ?? []).map((c) => normalizeCard(c, p.id)),
    graveyard: p.graveyard ?? [],
    exile: p.exile ?? [],
    command: p.command ?? [],
    revealed: p.revealed ?? [],
    boxes: p.boxes ?? [],
    piles: p.piles ?? [],
    hand: p.hand ?? null,
    facedown: p.facedown ?? null,
  }
}

/** Completa campos que faltarem (servidor de outra versão) para a tela nunca quebrar. */
function normalize(msg: Partial<TableState>): TableState {
  return {
    code: msg.code ?? '',
    max_seats: msg.max_seats ?? 4,
    you: msg.you ?? 0,
    log: msg.log ?? [],
    dealt: msg.dealt ?? [],
    turn: msg.turn ?? { player: null, number: 0 },
    result: msg.result ?? null,
    undo: { count: 0, last: null, request: null, ...msg.undo, checkpoints: msg.undo?.checkpoints ?? [] },
    control: msg.control ?? [],
    library_requests: msg.library_requests ?? [],
    whispers: msg.whispers ?? [],
    spectators: msg.spectators ?? [],
    idle_left: msg.idle_left ?? 600,
    idle_close: msg.idle_close ?? 600,
    options: { title: '', style: null, friends_only: false, allow_watch: true, ...msg.options },
    started: !!msg.started,
    end_request: msg.end_request ?? null,
    close_request: msg.close_request ?? null,
    start_lock: msg.start_lock ?? null,
    planechase: msg.planechase ?? null,
    stack: msg.stack ?? [],
    players: (msg.players ?? []).map(normalizePlayer),
  }
}

/** Mudanças que o servidor manda depois da primeira mesa inteira (backend: tables/delta.py). */
type PlayerDelta = Partial<TablePlayer> & {
  full?: TablePlayer
  bf_set?: FieldCard[]
  bf_del?: string[]
  bf_order?: string[]
}
type Delta = Partial<Omit<TableState, 'players' | 'log'>> & {
  log_add?: LogItem[]
  order?: number[]
  players?: Record<string, PlayerDelta>
}

/**
 * Aplica o delta mantendo os mesmos objetos para o que não mudou: jogadores e cartas intactos
 * continuam iguais (===), e a tela só redesenha as cartas que mudaram de verdade.
 */
function applyDelta(prev: TableState, d: Delta): TableState {
  const next: TableState = { ...prev }
  const top = [
    'code',
    'max_seats',
    'you',
    'dealt',
    'turn',
    'result',
    'control',
    'library_requests',
    'whispers',
    'spectators',
    'idle_left',
    'idle_close',
    'options',
    'started',
    'end_request',
    'close_request',
    'start_lock',
    'planechase',
    'stack',
  ] as const
  for (const key of top) if (key in d) (next as Record<string, unknown>)[key] = d[key]
  if (d.undo) next.undo = { ...d.undo, checkpoints: d.undo.checkpoints ?? [] }
  if (d.log_add?.length) next.log = [...prev.log, ...d.log_add].slice(-100)
  if (d.players || d.order) {
    const byId = new Map(prev.players.map((p) => [p.id, p]))
    for (const [key, change] of Object.entries(d.players ?? {})) {
      const id = Number(key)
      if (change.full) {
        byId.set(id, normalizePlayer(change.full))
        continue
      }
      const old = byId.get(id)
      if (!old) continue
      const { bf_set, bf_del, bf_order, ...fields } = change
      const p: TablePlayer = { ...old, ...fields }
      if (fields.counts) p.counts = { ...ZONE_COUNTS, ...fields.counts }
      if (bf_set || bf_del || bf_order) {
        const cards = new Map(old.battlefield.map((c) => [c.id, c]))
        for (const c of bf_set ?? []) cards.set(c.id, normalizeCard(c, id))
        for (const cid of bf_del ?? []) cards.delete(cid)
        const ids = bf_order ?? old.battlefield.map((c) => c.id).filter((cid) => cards.has(cid))
        p.battlefield = ids.map((cid) => cards.get(cid)).filter((c): c is FieldCard => !!c)
      }
      byId.set(id, p)
    }
    const order = d.order ?? prev.players.map((p) => p.id)
    next.players = order.map((id) => byId.get(id)).filter((p): p is TablePlayer => !!p)
  }
  return next
}

// Códigos de fechamento definidos no backend (tables/consumers.py): estes não adianta repetir
const FINAL: Record<number, TableStatus> = {
  4401: 'unauthorized',
  4403: 'full',
  4404: 'invalid',
  4410: 'closed',
  4413: 'blocked',
  4429: 'blocked',
  4430: 'limit',
  4503: 'busy',
  4407: 'no_watch',
  4408: 'friends_only',
  4409: 'started',
  4412: 'not_in_match',
}

/** Opções da mesa nova (janela "Nova mesa"): vão na primeira conexão de quem abre a mesa */
const SETUP_KEY = (code: string) => `precon-draft:table-setup:${code}`
export function saveTableSetup(code: string, setup: Record<string, unknown>) {
  try {
    sessionStorage.setItem(SETUP_KEY(code), JSON.stringify(setup))
  } catch {
    /* sem armazenamento: a mesa abre com o padrão */
  }
}
function takeTableSetup(code: string): unknown {
  try {
    const raw = sessionStorage.getItem(SETUP_KEY(code))
    return raw ? JSON.parse(raw) : undefined
  } catch {
    return undefined
  }
}
function dropTableSetup(code: string) {
  try {
    sessionStorage.removeItem(SETUP_KEY(code))
  } catch {
    /* nada */
  }
}

/**
 * Conexão com a mesa virtual. Reconecta sozinha (o servidor gratuito pode reiniciar a qualquer
 * momento) com espera crescente de 1 s até 10 s; a partida fica salva no servidor.
 *
 * Conexão que morreu sem avisar (celular dormiu, Wi-Fi trocou): toda ação recebe alguma resposta,
 * então uma ação sem resposta em REPLY_TIMEOUT derruba a conexão e reconecta. Ao voltar para a aba
 * depois de um tempo, ou quando a internet volta, pede a mesa de novo na hora para conferir.
 */
/** Sem resposta do servidor nesse tempo depois de uma ação: a conexão morreu, reconecta */
const REPLY_TIMEOUT = 10_000
/** Aba escondida por mais que isso: ao voltar, confere a conexão */
const HIDDEN_CHECK = 20_000

export function useTableSocket(code: string, watchFirst = false) {
  const [table, setTable] = useState<TableState | null>(null)
  const [status, setStatus] = useState<TableStatus>('connecting')
  const [error, setError] = useState<{ code: string; at: number } | null>(null)
  const [outdated, setOutdated] = useState(false)
  const [cursorsOff, setCursorsOff] = useState(false)
  // Resposta de "olhar o topo" / "buscar no grimório": só chega para quem pediu
  const [peek, setPeek] = useState<Peek | null>(null)
  const [actionPick, setActionPick] = useState<ActionPick | null>(null)
  // Grimório de outro jogador que ele deixou você ver (pedido aceito): as cartas para escolher
  const [libraryPick, setLibraryPick] = useState<{ owner: number; cards: TableCard[] } | null>(null)
  // Último registro do log quando a mesa abriu: revelações anteriores não reaparecem
  const [logStart, setLogStart] = useState<number | null>(null)
  // Número do turno quando a mesa abriu: só oferece desvirar + comprar em turnos que começam depois
  const [turnStart, setTurnStart] = useState<number | null>(null)
  // Hora (relógio deste navegador) em que a mesa fecha se ninguém mexer nela
  const [closesAt, setClosesAt] = useState<number | null>(null)
  const [closed, setClosed] = useState<TableClosed | null>(null)
  const closedRef = useRef(false)
  // Mesa cheia: entrar como espectador (vê a mesa, sem as mãos, sem mexer)
  const [spectating, setSpectating] = useState(watchFirst)
  // Mesa cheia ou já começada: o servidor diz se ela aceita espectadores
  const [canWatch, setCanWatch] = useState(true)
  const ws = useRef<WebSocket | null>(null)
  // Previsão local: último estado do servidor + ações enviadas que ele ainda não confirmou
  const server = useRef<TableState | null>(null)
  const pending = useRef<{ cid: number; action: TableAction }[]>([])
  const cid = useRef(0)
  // Número da última mensagem aplicada: um delta fora de ordem pede a mesa inteira de novo
  const rev = useRef(0)
  const resyncing = useRef(false)
  // Depois de mandar algo: espera uma resposta do servidor (senão a conexão morreu)
  const expectReply = useRef<() => void>(() => {})
  const render = useCallback(() => {
    if (server.current) setTable(pending.current.reduce((st, p) => applyLocal(st, p.action), server.current))
  }, [])

  useEffect(() => {
    let stopped = false
    let attempt = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    let answered: ReturnType<typeof setTimeout> | undefined
    // Ação mandada e o servidor ainda não respondeu nada
    let silence: ReturnType<typeof setTimeout> | undefined
    let hiddenAt = document.hidden ? Date.now() : 0
    // O servidor avisou que vai fechar de vez (mesa cheia, sessão expirada...): não tenta de novo
    let finished = false
    const finish = (sock: WebSocket, status: TableStatus) => {
      finished = true
      clearTimeout(answered)
      clearTimeout(silence)
      setStatus(status)
      sock.close()
    }
    const connect = () => {
      const sock = new WebSocket(wsUrl(`/ws/tables/${code}/`))
      ws.current = sock
      // Conectou mas o servidor não mandou a mesa em 15 s (servidor travado ou reiniciando): fecha e
      // tenta de novo, em vez de ficar em "Conectando…" para sempre
      clearTimeout(answered)
      answered = setTimeout(() => sock.readyState !== WebSocket.CLOSED && sock.close(4000), 15_000)
      sock.onopen = () => {
        attempt = 0
        pending.current = [] // conexão nova: o servidor recomeça a contagem de "ack"
        cid.current = 0
        rev.current = 0
        resyncing.current = false
        server.current = null
        const setup = takeTableSetup(code)
        sock.send(
          JSON.stringify({ type: 'auth', token: getAuthToken(), delta: true, spectate: spectating, ...(setup ? { setup } : {}) }),
        )
      }
      sock.onmessage = (ev) => {
        clearTimeout(silence)
        silence = undefined
        const msg = JSON.parse(ev.data)
        if (msg.type === 'state') {
          clearTimeout(answered)
          dropTableSetup(code) // a mesa já existe: as opções valeram (ou ela já existia antes)
          // Servidor antigo (Fase 0) não manda log nem cartas: sinaliza em vez de quebrar a página
          setOutdated(!Array.isArray(msg.log))
          server.current = normalize(msg)
          rev.current = msg.rev ?? 0
          resyncing.current = false
          pending.current = pending.current.filter((p) => p.cid > (msg.ack ?? 0))
          render()
          setLogStart((prev) => prev ?? (Array.isArray(msg.log) ? (msg.log.at(-1)?.id ?? 0) : 0))
          setTurnStart((prev) => prev ?? msg.turn?.number ?? 0)
          if (typeof msg.idle_left === 'number') setClosesAt(Date.now() + msg.idle_left * 1000)
          setStatus('open')
        } else if (msg.type === 'delta') {
          // Só o que mudou desde a última mensagem
          if (resyncing.current) return // a mesa inteira já foi pedida e está a caminho
          if (!server.current || (msg.rev && msg.rev !== rev.current + 1)) {
            resyncing.current = true
            sock.send(JSON.stringify({ type: 'resync' }))
            return
          }
          rev.current = msg.rev ?? rev.current + 1
          server.current = applyDelta(server.current, msg)
          pending.current = pending.current.filter((p) => p.cid > (msg.ack ?? 0))
          render()
          if (typeof msg.idle_left === 'number') setClosesAt(Date.now() + msg.idle_left * 1000)
        } else if (msg.type === 'peek') {
          // Atualizações (quiet) mantêm o conjunto original de cartas
          // Atualização (quiet) que chega depois de fechar a janela não pode reabri-la
          setPeek((prev) =>
            msg.quiet && !prev
              ? null
              : {
                  mode: msg.mode,
                  cards: msg.cards,
                  ids: prev && prev.mode === msg.mode ? prev.ids : msg.cards.map((c: TableCard) => c.id),
                },
          )
        } else if (msg.type === 'bye') {
          // Motivo do fechamento numa mensagem (o quadro de fechamento às vezes não chega)
          const final = FINAL[msg.code as number]
          if (typeof msg.watch === 'boolean') setCanWatch(msg.watch)
          if (final) finish(sock, final)
        } else if (msg.type === 'ink') {
          receiveInk(msg) // caneta de outro jogador: não passa pela mesa (lib/tableInk.ts)
        } else if (msg.type === 'cur') {
          receiveCursors(msg, server.current?.you ?? 0) // mouse dos outros (lib/tableCursors.ts)
        } else if (msg.type === 'cursors') {
          setCursorsOff(true) // desligado no servidor
        } else if (msg.type === 'react') {
          receiveReaction(msg) // reação: sticker ou emoji, também fora da mesa (lib/tableReactions.ts)
        } else if (msg.type === 'typing') {
          receiveTyping(msg) // "fulano está digitando" (lib/tableTyping.ts)
        } else if (msg.type === 'library_cards') {
          setLibraryPick({ owner: msg.owner, cards: msg.cards ?? [] })
        } else if (msg.type === 'pile_cards') {
          receivePileCards(msg) // cartas do seu monte fechado (lib/tablePiles.ts)
        } else if (msg.type === 'action_pick') {
          setActionPick({ card: msg.card, index: msg.index, cards: msg.cards ?? [] })
        } else if (msg.type === 'abandoned') {
          finish(sock, 'left')
        } else if (msg.type === 'closed') {
          closedRef.current = true
          setClosed({
            reason: msg.reason === 'closed' || msg.reason === 'finished' ? msg.reason : 'idle',
            by: msg.by ?? null,
          })
          finish(sock, 'closed')
        } else if (msg.type === 'error') {
          // Ação recusada: tira a previsão dela (a tela volta ao estado do servidor)
          pending.current = pending.current.filter((p) => p.cid > (msg.ack ?? 0))
          render()
          setError({ code: msg.code, at: Date.now() })
        }
      }
      sock.onclose = (ev) => {
        clearTimeout(answered)
        clearTimeout(silence)
        silence = undefined
        if (stopped || finished || ws.current !== sock) return
        const final = FINAL[ev.code]
        if (final) {
          setStatus(final)
          return
        }
        setStatus('reconnecting')
        attempt += 1
        timer = setTimeout(() => {
          timer = undefined
          connect()
        }, Math.min(10_000, 1000 * attempt))
      }
    }
    expectReply.current = () => {
      const sock = ws.current
      if (silence !== undefined || !sock) return
      silence = setTimeout(() => {
        silence = undefined
        if (sock.readyState === WebSocket.OPEN) sock.close(4000)
      }, REPLY_TIMEOUT)
    }
    // Voltou a conexão ou a aba: reconecta na hora (sem esperar a próxima tentativa) ou confere
    // se a conexão aberta ainda responde
    const check = () => {
      if (stopped || finished) return
      const sock = ws.current
      if (!sock || sock.readyState === WebSocket.CLOSED || sock.readyState === WebSocket.CLOSING) {
        if (timer !== undefined) {
          clearTimeout(timer)
          timer = undefined
          attempt = 0
          connect()
        }
      } else if (sock.readyState === WebSocket.OPEN && server.current) {
        resyncing.current = true
        sock.send(JSON.stringify({ type: 'resync' }))
        expectReply.current()
      }
    }
    const visibility = () => {
      if (document.hidden) hiddenAt = Date.now()
      else if (hiddenAt && Date.now() - hiddenAt > HIDDEN_CHECK) check()
    }
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', visibility)
    connect()
    return () => {
      stopped = true
      clearTimeout(timer)
      clearTimeout(answered)
      clearTimeout(silence)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', visibility)
      expectReply.current = () => {}
      ws.current?.close()
      clearCursors()
      clearTyping() // saiu da mesa: nenhum "digitando" fica para trás
    }
  }, [code, render, spectating])

  const send = useCallback(
    (action: TableAction) => {
      if (ws.current?.readyState !== WebSocket.OPEN) {
        // Mesa encerrada (só olhando a mesa final): nada sai, sem aviso
        if (closedRef.current) return
        // Reconectando: a ação não sai (avisa, em vez de o clique não fazer nada)
        setError({ code: 'offline', at: Date.now() })
        return
      }
      cid.current += 1
      ws.current.send(JSON.stringify({ ...action, cid: cid.current }))
      expectReply.current()
      if (isOptimistic(action)) {
        pending.current.push({ cid: cid.current, action })
        render()
      }
    },
    [render],
  )

  /** Pedaço de um traço da caneta: vai direto, sem número de ação (o servidor não responde) */
  const sendInk = useCallback((piece: InkPiece) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ type: 'ink', ...piece }))
  }, [])

  /** Meu mouse no campo, e se quero ver o dos outros: vão direto, sem número de ação */
  const sendCursor = useCallback((move: CursorMove) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ type: 'cur', ...move }))
  }, [])
  const listenCursors = useCallback((on: boolean) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ type: 'cursors', on }))
    if (!on) clearCursors()
  }, [])
  const closePeek = useCallback(() => setPeek(null), [])
  const closeActionPick = useCallback(() => setActionPick(null), [])
  const closeLibraryPick = useCallback(() => setLibraryPick(null), [])
  /** Reação: vai direto, sem número de ação (o servidor não responde) */
  const sendReaction = useCallback((r: { sticker?: string; emoji?: string; card: string | null }) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ type: 'react', ...r }))
  }, [])
  /** "Estou digitando" (to: cochicho com essa pessoa): vai direto, a tela manda no máximo a cada 2,5 s */
  const sendTyping = useCallback((to: number | null) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ type: 'typing', to }))
  }, [])
  /** Assistir (mesa cheia) ou, assistindo, sentar num lugar que vagou */
  const watch = useCallback(() => {
    setStatus('connecting')
    setSpectating(true)
  }, [])
  const play = useCallback(() => {
    setStatus('connecting')
    setSpectating(false)
  }, [])
  return {
    table,
    status,
    error,
    send,
    sendCursor,
    listenCursors,
    cursorsOff,
    sendInk,
    outdated,
    peek,
    closePeek,
    actionPick,
    closeActionPick,
    libraryPick,
    closeLibraryPick,
    sendReaction,
    sendTyping,
    logStart,
    turnStart,
    closesAt,
    closed,
    spectating,
    canWatch,
    watch,
    play,
  }
}
