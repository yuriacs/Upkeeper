/*
 * Um grupo de jogo (/playgroups/:id): o ranking próprio, as últimas partidas entre os membros, os
 * decks de cada um nessas partidas, os membros e o convite. Só os membros abrem.
 */
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Crown, LogOut, Pencil, RefreshCw, Trash2, Trophy, UserMinus } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import DeckRow, { WinRate } from '../components/DeckRow'
import { useTitle } from '../hooks/useTitle'
import { api } from '../lib/api'
import { useI18n, useT } from '../lib/i18n'
import type { PlaygroupDetail } from '../lib/types'
import { playgroupError } from '../lib/playgroups'

export default function PlaygroupPage() {
  const t = useT()
  const { locale } = useI18n()
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ['playgroup', id], queryFn: () => api.playgroup(id), retry: false })
  useTitle(query.data?.name ?? t('Playgroups'))
  const [tab, setTab] = useState<'ranking' | 'games' | 'decks' | 'members'>('ranking')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const set = (data: PlaygroupDetail) => queryClient.setQueryData(['playgroup', id], data)
  const fail = (err: unknown) => setError(playgroupError(t, err))
  const gone = () => {
    queryClient.invalidateQueries({ queryKey: ['playgroups'] })
    navigate('/playgroups', { replace: true })
  }
  const rename = useMutation({
    mutationFn: (name: string) => api.renamePlaygroup(Number(id), name),
    onSuccess: (d) => {
      set(d)
      setRenaming(null)
    },
    onError: fail,
  })
  const remove = useMutation({ mutationFn: (user: number) => api.removeFromPlaygroup(Number(id), user), onSuccess: set, onError: fail })
  const newCode = useMutation({ mutationFn: () => api.newPlaygroupCode(Number(id)), onSuccess: set, onError: fail })
  const leave = useMutation({ mutationFn: () => api.leavePlaygroup(Number(id)), onSuccess: gone, onError: fail })
  const destroy = useMutation({ mutationFn: () => api.deletePlaygroup(Number(id)), onSuccess: gone, onError: fail })

  if (query.isPending) return <div className="mx-auto h-64 max-w-3xl animate-pulse rounded-xl border border-line bg-surface" />
  if (query.isError)
    return (
      <section className="mx-auto max-w-md space-y-3 text-center">
        <p className="text-red-300">{playgroupError(t, query.error)}</p>
        <Link to="/playgroups" className="text-gold underline">
          {t('Your groups')}
        </Link>
      </section>
    )
  const g = query.data
  const names = new Map(g.members.map((m) => [m.id, m.username]))
  const name = (uid: number) => names.get(uid) ?? t('Former member')
  const link = `${window.location.origin}/playgroups/join/${g.code}`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError(t('Could not copy. Select the link and copy it by hand.'))
    }
  }
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  const tabs = [
    ['ranking', t('Ranking')],
    ['games', t('Games ({n})', { n: g.games_total })],
    ['decks', t('Decks')],
    ['members', t('Members ({n})', { n: g.members.length })],
  ] as const
  const small = 'inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-sm transition hover:border-gold hover:text-gold disabled:opacity-50'

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-3">
        <Link to="/playgroups" className="text-sm text-parchment/50 hover:text-gold">
          ← {t('Your groups')}
        </Link>
        {renaming !== null ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (renaming.trim()) rename.mutate(renaming.trim())
            }}
            className="flex gap-2"
          >
            <input
              autoFocus
              value={renaming}
              maxLength={40}
              onChange={(e) => setRenaming(e.target.value)}
              className="min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-2 font-display text-2xl focus:border-gold focus:outline-none"
            />
            <button className="rounded-md btn-ember px-3 font-semibold text-ink" aria-label={t('Save')}>
              <Check className="h-5 w-5" aria-hidden />
            </button>
          </form>
        ) : (
          <h1 className="flex items-center gap-3 font-epic font-semibold text-3xl sm:text-4xl">
            <span className="min-w-0 truncate">{g.name}</span>
            {g.owner && (
              <button onClick={() => setRenaming(g.name)} className="text-parchment/40 hover:text-gold" aria-label={t('Rename the group')}>
                <Pencil className="h-5 w-5" aria-hidden />
              </button>
            )}
          </h1>
        )}
        {/* Convite: link para mandar no grupo de mensagens */}
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm">
          <span className="text-parchment/60">{t('Invite:')}</span>
          <code className="min-w-0 flex-1 truncate text-gold">{link}</code>
          <button onClick={copy} className={small}>
            {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
            {copied ? t('Copied') : t('Copy link')}
          </button>
          {g.owner && (
            <button onClick={() => newCode.mutate()} disabled={newCode.isPending} className={small} title={t('The old link stops working')}>
              <RefreshCw className="h-4 w-4" aria-hidden />
              {t('New link')}
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-300">
            {error}
          </p>
        )}
      </div>

      <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm transition ${
              tab === key ? 'border-gold text-gold' : 'border-transparent text-parchment/60 hover:text-parchment'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'ranking' &&
        (g.ranking.length === 0 ? (
          <Empty text={t('No games among the group yet. Open a table, play with the group and confirm the winner at the end: the game shows up here.')} />
        ) : (
          <ol className="divide-y divide-line rounded-lg border border-line bg-surface">
            {g.ranking.map((r, i) => (
              <li key={r.user} className={`flex items-center gap-3 px-4 py-3 ${r.user === g.you ? 'bg-gold/5' : ''}`}>
                <span className={`w-6 text-center font-display text-xl ${i === 0 ? 'text-gold' : 'text-parchment/50'}`}>
                  {i === 0 ? <Trophy className="mx-auto h-5 w-5" aria-label="1" /> : i + 1}
                </span>
                <Link to={`/u/${encodeURIComponent(name(r.user))}`} className="min-w-0 flex-1 truncate font-medium hover:text-gold">
                  {name(r.user)}
                </Link>
                <WinRate rate={r.wins / r.games} games={r.games} wins={r.wins} />
              </li>
            ))}
          </ol>
        ))}

      {tab === 'games' &&
        (g.games.length === 0 ? (
          <Empty text={t('No games among the group yet.')} />
        ) : (
          <ul className="space-y-3">
            {g.games.map((game) => (
              <li key={`${game.in_person ? 'p' : 't'}${game.id}`} className="rounded-lg border border-line bg-surface p-3">
                <p className="mb-2 text-xs text-parchment/50">
                  {date(game.finished_at)}
                  {game.turns > 0 && <> · {t('{n} turns', { n: game.turns })}</>}
                  {game.in_person && <> · {t('in person (Android app)')}</>}
                </p>
                <ul className="space-y-2">
                  {game.players.map((p, i) => (
                    <li key={i} className="flex items-center gap-2">
                      <span className={`w-28 shrink-0 truncate text-sm ${p.won ? 'font-semibold text-gold' : 'text-parchment/70'}`}>
                        {p.won && <Crown className="mr-1 inline h-3.5 w-3.5" aria-label={t('Winner')} />}
                        {name(p.user)}
                      </span>
                      <div className="min-w-0 flex-1">
                        {p.deck ? (
                          <DeckRow deck={p.deck} />
                        ) : game.in_person ? null : (
                          <span className="text-sm text-parchment/40">{t('Deleted deck')}</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
            {g.games_total > g.games.length && (
              <p className="text-center text-xs text-parchment/50">
                {t('Showing the latest {n} of {total} games.', { n: g.games.length, total: g.games_total })}
              </p>
            )}
          </ul>
        ))}

      {tab === 'decks' &&
        (Object.keys(g.decks).length === 0 ? (
          <Empty text={t('The decks each one plays in the group show up here after the first games.')} />
        ) : (
          <div className="space-y-5">
            {g.members
              .filter((m) => g.decks[String(m.id)]?.length)
              .map((m) => (
                <section key={m.id} className="space-y-2">
                  <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">{m.username}</h2>
                  <ul className="space-y-2 rounded-lg border border-line bg-surface p-3">
                    {g.decks[String(m.id)].map((d) => (
                      <li key={d.deck.slug}>
                        <DeckRow deck={d.deck}>
                          <WinRate rate={d.wins / d.games} games={d.games} wins={d.wins} />
                        </DeckRow>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
          </div>
        ))}

      {tab === 'members' && (
        <div className="space-y-4">
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
            {g.members.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                <Link to={`/u/${encodeURIComponent(m.username)}`} className="min-w-0 flex-1 truncate hover:text-gold">
                  {m.username}
                </Link>
                {m.owner && (
                  <span className="inline-flex items-center gap-1 text-xs text-gold">
                    <Crown className="h-3.5 w-3.5" aria-hidden />
                    {t('Owner')}
                  </span>
                )}
                <span className="text-xs text-parchment/40">{date(m.joined_at)}</span>
                {g.owner && m.id !== g.you && (
                  <button
                    onClick={() => window.confirm(t('Remove {name} from the group?', { name: m.username })) && remove.mutate(m.id)}
                    className="text-parchment/40 hover:text-red-300"
                    aria-label={t('Remove {name} from the group?', { name: m.username })}
                  >
                    <UserMinus className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="text-xs text-parchment/50">{t('Up to {n} members.', { n: g.max_members })}</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => window.confirm(t('Leave this group?')) && leave.mutate()} className={small}>
              <LogOut className="h-4 w-4" aria-hidden />
              {t('Leave the group')}
            </button>
            {g.owner && (
              <button
                onClick={() => window.confirm(t('Delete the group for everyone? The games stay in each player’s history.')) && destroy.mutate()}
                className={`${small} hover:border-red-400 hover:text-red-300`}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
                {t('Delete the group')}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-parchment/60">{text}</p>
}
