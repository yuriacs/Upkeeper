import { useQuery } from '@tanstack/react-query'
import { Eye, Play, Trophy } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import LoadError from '../components/LoadError'
import { useTitle } from '../hooks/useTitle'
import { api } from '../lib/api'
import { useI18n } from '../lib/i18n'

/** "Player 2" (quem não autorizou o nome) no idioma da página, também dentro de uma dupla */
const named = (name: string, t: (s: string, v?: Record<string, number>) => string) =>
  name
    .split(' & ')
    .map((part) => {
      const seat = /^Player (\d)$/.exec(part)?.[1]
      return seat ? t('Player {n}', { n: Number(seat) }) : part
    })
    .join(' & ')

/** Partidas que os jogadores puseram na lista pública (Rever → link público): mais vistas ou mais novas. */
export default function ReplaysPage() {
  const { t, locale } = useI18n()
  useTitle(t('Public replays'))
  const [params, setParams] = useSearchParams()
  const sort = params.get('sort') === 'recent' ? 'recent' : 'views'
  const replays = useQuery({ queryKey: ['public-replays', sort], queryFn: () => api.publicReplays(sort), staleTime: 60_000 })
  const rows = replays.data?.replays ?? []
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-1">
        <h1 className="font-epic font-semibold text-3xl text-parchment">{t('Public replays')}</h1>
        <p className="text-parchment/70">{t('Commander games played here that the players chose to show. Watch them play by play.')}</p>
      </div>
      <div role="tablist" className="flex w-fit gap-1 rounded-lg border border-line p-1">
        {(
          [
            ['views', t('Most watched')],
            ['recent', t('Most recent')],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={sort === key}
            onClick={() => setParams(key === 'views' ? {} : { sort: key }, { replace: true })}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition ${
              sort === key ? 'bg-gold/15 text-gold' : 'text-parchment/60 hover:text-parchment'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {replays.isPending ? (
        <p className="text-parchment/50">{t('Loading…')}</p>
      ) : replays.isError ? (
        <LoadError error={replays.error} onRetry={() => replays.refetch()} retrying={replays.isFetching} />
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-line bg-surface/60 p-6 text-center text-parchment/60">
          {t('No public replays yet. Be the first: open a game in your history, share the link and check “Show in the public replays”.')}
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.key}>
              <Link
                to={`/replay/shared/${r.key}`}
                className="group flex items-center gap-4 rounded-lg border border-line bg-surface/60 p-4 transition hover:border-gold/60"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                    {r.players.map((p, i) => (
                      <li key={i} className="min-w-0 truncate text-sm">
                        <span className="font-semibold text-parchment">{named(p.name, t)}</span>{' '}
                        <span className="text-parchment/50">{p.deck}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-parchment/50">
                    <span className="inline-flex items-center gap-1 text-gold">
                      <Trophy className="h-3.5 w-3.5" aria-hidden />
                      {r.winner ? t('{name} won', { name: named(r.winner, t) }) : t('No winner')}
                    </span>
                    <span>{new Date(r.finished_at).toLocaleDateString(locale)}</span>
                    <span>{t('{n} turns', { n: r.turns })}</span>
                    <span>{r.minutes} min</span>
                    <span className="inline-flex items-center gap-1" title={t('Views')}>
                      <Eye className="h-3.5 w-3.5" aria-label={t('Views')} />
                      <span className="tabular-nums">{r.views.toLocaleString(locale)}</span>
                    </span>
                  </p>
                </div>
                <Play className="h-6 w-6 shrink-0 text-parchment/40 transition group-hover:text-gold" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
