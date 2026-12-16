import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { monthLabel } from '../lib/duration'
import { ordinal, useI18n } from '../lib/i18n'
import LoadError from './LoadError'
import SupporterBadge, { FounderBadge } from './SupporterBadge'
import Trophy from './Trophy'
import { WinRate } from './DeckRow'
import type { Season } from '../lib/types'

type Player = Season['players'][number]

/** Dias até a virada do mês da temporada (0 no último dia) */
const daysLeft = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return Math.max(0, Math.floor((new Date(y, m, 1).getTime() - Date.now()) / 86_400_000))
}

/** Altura do degrau e metal de cada lugar; a ordem na tela é 2º, 1º, 3º, e na leitura 1º, 2º, 3º */
const STEPS = [
  { order: 'order-2', height: 'h-28 sm:h-32', tone: 'border-gold bg-gold/15', place: 'text-gold' },
  { order: 'order-1', height: 'h-20 sm:h-24', tone: 'border-slate-300/70 bg-slate-300/10', place: 'text-slate-200' },
  { order: 'order-3', height: 'h-16 sm:h-20', tone: 'border-amber-700 bg-amber-700/15', place: 'text-amber-500' },
]

function PlayerName({ p }: { p: Player }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 font-medium">
      <Link to={`/u/${encodeURIComponent(p.username)}`} className={`truncate hover:text-gold ${p.supporter ? 'text-gold' : ''}`}>
        {p.username}
      </Link>
      {p.supporter && <SupporterBadge />}
      {p.founder && <FounderBadge />}
    </span>
  )
}

/** Pódio dos três primeiros: o número grande é o de vitórias, que é o que decide a temporada */
function Podium({ players }: { players: Player[] }) {
  const { t } = useI18n()
  return (
    <ol className="grid grid-cols-3 items-end gap-2 sm:gap-3">
      {players.map((p, i) => (
        <li key={p.username} className={`min-w-0 ${STEPS[i].order}`}>
          <div className="flex flex-col items-center gap-0.5 pb-2 text-center">
            {i === 0 && <Trophy className="size-6 text-gold" />}
            <span className="flex max-w-full justify-center text-sm sm:text-base">
              <PlayerName p={p} />
            </span>
            <span className="text-xs text-parchment/65 tabular-nums">
              {t('{pct}% of {games}', { pct: Math.round(p.win_rate * 100), games: p.games })}
            </span>
          </div>
          <div className={`flex flex-col items-center justify-center rounded-t-lg border-t-4 ${STEPS[i].height} ${STEPS[i].tone}`}>
            <span className="text-xs font-semibold text-parchment/70">{ordinal(i + 1)}</span>
            <span className={`font-epic text-2xl leading-tight font-bold tabular-nums sm:text-3xl ${STEPS[i].place}`}>{p.wins}</span>
            <span className="text-xs text-parchment/70">{p.wins === 1 ? t('win') : t('wins')}</span>
          </div>
        </li>
      ))}
    </ol>
  )
}

/**
 * Temporada do mês no Ranking: quem mais ganhou partidas no mês (sorteios e mesas, todos os
 * tamanhos) e os campeões dos meses anteriores, que também aparecem no perfil.
 */
export default function SeasonBoard() {
  const { t, locale } = useI18n()
  const season = useQuery({ queryKey: ['season'], queryFn: () => api.season() })
  if (season.isLoadingError)
    return <LoadError error={season.error} onRetry={() => season.refetch()} retrying={season.isFetching} />
  if (!season.data) return <div className="skeleton h-64 rounded-lg" aria-hidden />
  const s = season.data
  const last = s.champions[0]
  // Com menos de três jogadores o pódio ficaria com degrau vazio: só a lista
  const podium = s.players.length >= 3 ? s.players.slice(0, 3) : []
  const rest = s.players.slice(podium.length, 6)
  const left = daysLeft(s.month)
  return (
    <section className="space-y-4 rounded-lg border border-gold/30 bg-gold/[0.04] p-4 text-left">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-epic text-xl font-semibold text-parchment">
            {t('Season of {month}', { month: monthLabel(s.month, locale) })}
          </h2>
          {s.current && (
            <p className="text-sm text-gold">
              {left === 0 ? t('Last day') : t(left === 1 ? '{n} day left' : '{n} days left', { n: left })}
            </p>
          )}
          <p className="mt-1 max-w-3xl text-xs text-parchment/65">
            {t('Wins this month, adding deals and tables. At the end of the month, whoever won the most (at least {n} wins) becomes the champion, shown on their profile.', { n: s.min_wins })}
          </p>
        </div>
        {last && (
          <p className="flex items-center gap-1.5 text-sm text-parchment/70">
            <Trophy className="size-4 text-gold" />
            {t('Champion of {month}:', { month: monthLabel(last.month, locale) })}{' '}
            <Link to={`/u/${encodeURIComponent(last.username)}`} className="font-semibold text-gold hover:underline">
              {last.username}
            </Link>
            <span className="text-parchment/60">({t('{n} wins', { n: last.wins })})</span>
          </p>
        )}
      </div>
      {s.players.length === 0 ? (
        <p className="py-2 text-center text-sm text-parchment/60">{t('No wins this month yet.')}</p>
      ) : (
        <div className={`grid grid-cols-1 items-end gap-6 ${podium.length && rest.length ? 'lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : ''}`}>
          {podium.length > 0 && <Podium players={podium} />}
          {rest.length > 0 && (
            <ol start={podium.length + 1} className="space-y-3">
              {rest.map((p, i) => (
                <li key={p.username} className="flex items-center gap-3">
                  <span className="w-5 shrink-0 text-right text-sm text-parchment/60 tabular-nums">{podium.length + i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <PlayerName p={p} />
                  </span>
                  <WinRate rate={p.win_rate} games={p.games} wins={p.wins} />
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
      {s.champions.length > 1 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-parchment/60 hover:text-parchment">{t('Past champions')}</summary>
          <ul className="mt-2 space-y-1">
            {s.champions.map((c) => (
              <li key={c.month} className="flex items-center gap-2 text-parchment/70">
                <span className="w-40 shrink-0 capitalize text-parchment/60">{monthLabel(c.month, locale)}</span>
                <Link to={`/u/${encodeURIComponent(c.username)}`} className="truncate hover:text-gold">
                  {c.username}
                </Link>
                <span className="ml-auto text-xs text-parchment/60 tabular-nums">{t('{n} wins', { n: c.wins })}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
