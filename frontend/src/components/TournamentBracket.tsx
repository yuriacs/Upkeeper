/*
 * Chave eliminatória do torneio: as partidas de cada rodada em colunas, cada uma no meio das duas
 * que a alimentam, ligadas por linhas (douradas por onde o vencedor passou). Mostra a foto de quem
 * joga, o seu caminho em destaque, as partidas acontecendo agora e, no fim, o troféu do campeão.
 */
import { Link } from 'react-router-dom'
import { Crown, Eye, Pencil, Swords } from 'lucide-react'
import Trophy from './Trophy'
import { useT } from '../lib/i18n'
import { roundName } from '../lib/tournaments'
import type { TournamentDetail, TournamentEntry, TournamentMatch } from '../lib/types'

const COL = 232 // largura da coluna de uma rodada
const GAP = 52 // espaço entre colunas (onde passam as linhas)
const ROW = 36 // altura de cada lado da partida
const FOOT = 26 // faixa de baixo (jogar, assistir, resultado)
const CARD = ROW * 2 + FOOT + 3
const SPACE = 20 // espaço vertical entre partidas da 1ª rodada
const UNIT = CARD + SPACE
const HEAD = 34 // altura do título das colunas
const CHAMP = 200 // coluna do campeão

export default function TournamentBracket({
  tr,
  byId,
  onEdit,
}: {
  tr: TournamentDetail
  byId: Map<number, TournamentEntry>
  onEdit: (m: TournamentMatch) => void
}) {
  const t = useT()
  const rounds = Array.from({ length: tr.rounds }, (_, i) =>
    tr.matches.filter((m) => m.round === i + 1).sort((a, b) => a.slot - b.slot),
  )
  const first = Math.max(1, rounds[0]?.length ?? 1)
  const height = first * UNIT
  const width = tr.rounds * (COL + GAP) + CHAMP
  const top = (r: number, slot: number) => (slot + 0.5) * 2 ** r * UNIT - CARD / 2
  const center = (r: number, slot: number) => top(r, slot) + CARD / 2
  const x = (r: number) => r * (COL + GAP)
  // Partidas em que você jogou ou vai jogar: o seu caminho na chave
  const yours = (m: TournamentMatch) => tr.you != null && m.seats.some((s) => s.entry === tr.you)
  const champion = tr.champion != null ? byId.get(tr.champion) : undefined
  const final = rounds[tr.rounds - 1]?.[0]

  return (
    <section className="space-y-2">
      <div className="overflow-x-auto overscroll-x-contain pb-3 [scrollbar-width:thin]">
        <div className="relative mx-auto" style={{ width, height: height + HEAD }}>
          {/* Títulos das rodadas */}
          {rounds.map((_, r) => {
            const current = tr.status === 'running' && tr.round === r + 1
            return (
              <div
                key={r}
                className={`absolute top-0 flex h-7 items-center justify-center rounded-full text-xs font-semibold tracking-wide uppercase ${
                  current ? 'bg-gold/15 text-gold' : 'text-parchment/55'
                }`}
                style={{ left: x(r), width: COL }}
              >
                {current && <span className="mr-1.5 h-1.5 w-1.5 animate-pulse rounded-full bg-gold" aria-hidden />}
                {roundName(t, r + 1, tr.rounds)}
              </div>
            )
          })}
          <div
            className="absolute top-0 flex h-7 items-center justify-center text-xs font-semibold tracking-wide text-gold/80 uppercase"
            style={{ left: x(tr.rounds), width: CHAMP }}
          >
            {t('Champion')}
          </div>

          {/* Linhas entre as partidas */}
          <svg className="pointer-events-none absolute left-0" style={{ top: HEAD }} width={width} height={height} aria-hidden>
            {rounds.map((matches, r) =>
              matches.map((m) => {
                const y1 = center(r, m.slot)
                const x1 = x(r) + COL
                const last = r === tr.rounds - 1
                const x2 = last ? x(tr.rounds) : x(r + 1)
                const y2 = last ? height / 2 : center(r + 1, Math.floor(m.slot / 2))
                const xm = x1 + GAP / 2
                const won = m.done && m.winner != null
                const mine = won && m.winner === tr.you
                return (
                  <path
                    key={m.id}
                    d={`M${x1} ${y1} H${xm} V${y2} H${x2}`}
                    fill="none"
                    strokeWidth={won ? 2.5 : 1.5}
                    strokeLinejoin="round"
                    className={mine ? 'stroke-gold' : won ? 'stroke-gold/55' : 'stroke-line'}
                  />
                )
              }),
            )}
          </svg>

          {/* Partidas */}
          {rounds.map((matches, r) =>
            matches.map((m) => (
              <div key={m.id} className="absolute" style={{ left: x(r), top: HEAD + top(r, m.slot), width: COL, height: CARD }}>
                <MatchCard tr={tr} match={m} byId={byId} yours={yours(m)} onEdit={onEdit} />
              </div>
            )),
          )}

          {/* Campeão */}
          <div
            className="absolute flex flex-col items-center justify-center gap-2 text-center"
            style={{ left: x(tr.rounds), top: HEAD + height / 2 - 80, width: CHAMP, height: 160 }}
          >
            {champion ? (
              <div className="flex w-full flex-col items-center gap-2 rounded-xl border border-gold/60 bg-gradient-to-b from-gold/20 to-gold/5 px-3 py-4">
                <Trophy className="size-9 text-gold drop-shadow-[0_0_10px_rgb(var(--gold-rgb)/0.6)]" />
                <Avatar entry={champion} size={44} ring />
                <span className={`max-w-full truncate font-display text-xl text-gold ${champion.you ? 'underline decoration-gold/60' : ''}`}>
                  {champion.name}
                </span>
              </div>
            ) : (
              <div className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-line px-3 py-5 text-parchment/40">
                <Trophy className="size-9 opacity-40" />
                <span className="text-xs">
                  {final && final.seats.length === 2 && !final.done ? t('Decided in the final') : t('To be decided')}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
      <p className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-parchment/45">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" aria-hidden /> {t('Playing now')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-gold/60" aria-hidden /> {t('Winner’s path')}
        </span>
        {tr.you != null && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm ring-2 ring-gold/70" aria-hidden /> {t('Your matches')}
          </span>
        )}
      </p>
    </section>
  )
}

function MatchCard({
  tr,
  match: m,
  byId,
  yours,
  onEdit,
}: {
  tr: TournamentDetail
  match: TournamentMatch
  byId: Map<number, TournamentEntry>
  yours: boolean
  onEdit: (m: TournamentMatch) => void
}) {
  const t = useT()
  const live = tr.status === 'running' && !m.done && !!m.code && m.seats.length === 2
  const row = (side: number) => {
    const seat = m.seats.find((s) => s.side === side)
    const entry = seat ? byId.get(seat.entry) : undefined
    const won = m.done && !!seat && m.winner === seat.entry
    const lost = m.done && !!seat && !won
    return (
      <div className={`flex items-center gap-2 px-2.5 ${won ? 'bg-gold/10' : ''}`} style={{ height: ROW }}>
        {entry ? <Avatar entry={entry} size={22} /> : <span className="h-[22px] w-[22px] shrink-0 rounded-full border border-dashed border-line" />}
        <span
          className={`min-w-0 flex-1 truncate text-sm ${won ? 'font-semibold text-gold' : lost ? 'text-parchment/40' : entry ? 'text-parchment' : 'text-parchment/35'} ${
            entry?.you ? 'underline decoration-gold/60 underline-offset-2' : ''
          } ${entry?.dropped ? 'line-through' : ''}`}
        >
          {entry ? entry.name : m.bye ? t('bye') : t('To be decided')}
        </span>
        {won && <Crown className="h-3.5 w-3.5 shrink-0 text-gold" aria-label={t('Winner')} />}
      </div>
    )
  }
  const mine = live && yours
  return (
    <div
      className={`flex h-full flex-col overflow-hidden rounded-lg border bg-surface/90 shadow-lg shadow-black/30 transition ${
        yours ? 'border-gold/70 ring-1 ring-gold/40' : live ? 'border-emerald-400/50' : 'border-line'
      } ${m.bye ? 'opacity-60' : ''}`}
    >
      {row(0)}
      <div className="h-px bg-line/70" />
      {row(1)}
      <div className="mt-auto flex items-center gap-2 border-t border-line/60 px-2.5 text-xs whitespace-nowrap" style={{ height: FOOT }}>
        {live ? (
          <>
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" aria-hidden />
              {t('Live')}
            </span>
            <Link
              to={mine ? `/table/${m.code}` : `/table/${m.code}?watch`}
              className={`inline-flex items-center gap-1 ${mine ? 'font-semibold text-gold' : 'text-parchment/60'} hover:underline`}
            >
              {mine ? <Swords className="h-3 w-3" aria-hidden /> : <Eye className="h-3 w-3" aria-hidden />}
              {mine ? t('Play') : t('Watch')}
            </Link>
          </>
        ) : m.done && !m.bye ? (
          <span className="text-parchment/40">{t('Finished')}</span>
        ) : m.bye ? (
          <span className="text-parchment/40">{t('Advances without playing')}</span>
        ) : (
          <span className="text-parchment/35">{t('Waiting for the previous matches')}</span>
        )}
        {tr.can_manage && m.seats.length === 2 && !m.bye && (
          <button
            onClick={() => onEdit(m)}
            className="ml-auto inline-flex items-center gap-1 text-parchment/45 hover:text-gold"
            title={m.done ? t('Change result') : t('Set result')}
            aria-label={m.done ? t('Change result') : t('Set result')}
          >
            <Pencil className="h-3 w-3" aria-hidden />
            {!live && (m.done ? t('Change result') : t('Set result'))}
          </button>
        )}
      </div>
    </div>
  )
}

/** Foto do jogador, ou a inicial num círculo */
export function Avatar({ entry, size, ring = false }: { entry: TournamentEntry; size: number; ring?: boolean }) {
  const cls = `shrink-0 rounded-full object-cover ${ring ? 'ring-2 ring-gold' : ''}`
  if (entry.avatar) return <img src={entry.avatar} alt="" width={size} height={size} className={cls} style={{ width: size, height: size }} loading="lazy" />
  return (
    <span
      className={`grid place-items-center bg-parchment/10 font-semibold text-parchment/70 uppercase ${cls}`}
      style={{ width: size, height: size, fontSize: size * 0.45 }}
      aria-hidden
    >
      {entry.name.slice(0, 1)}
    </span>
  )
}
