/*
 * Página de um torneio (/tournaments/:id): inscrição, a chave (eliminatória) ou a classificação e
 * as rodadas da liga, e o link para a mesa de cada partida. O organizador começa o torneio, tira
 * inscritos (W.O. na chave) e marca ou corrige resultados.
 */
import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Check, Hourglass, Package } from 'lucide-react'
import { useAuthDialog } from '../components/auth/AuthDialog'
import ChampionCard from '../components/ChampionCard'
import LoadError from '../components/LoadError'
import TournamentBracket from '../components/TournamentBracket'
import { useTitle } from '../hooks/useTitle'
import { api, ApiError } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useI18n, useT } from '../lib/i18n'
import { ruleChips } from '../lib/tableRules'
import { kindLabel, placeLabel, roundName, statusLabel, tournamentError } from '../lib/tournaments'
import type { TournamentDetail, TournamentEntry, TournamentMatch } from '../lib/types'
import { whileActive } from '../lib/idle'

const btn = 'rounded-md border border-line px-3 py-1.5 text-sm hover:border-parchment/40 disabled:opacity-40'
const primary = 'rounded-md btn-ember px-4 py-1.5 text-sm font-semibold text-ink hover:brightness-110 disabled:opacity-40'

export default function TournamentPage() {
  const { id = '' } = useParams()
  const t = useT()
  const { locale } = useI18n()
  const { user } = useAuth()
  const { openAuth } = useAuthDialog()
  const navigate = useNavigate()
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['tournament', id], queryFn: () => api.tournament(id), refetchInterval: whileActive(15_000) })
  const tr = query.data
  useTitle(tr?.name ?? t('Tournaments'))
  const [editing, setEditing] = useState<TournamentMatch | null>(null)
  // Liga: rodadas escolhidas ao começar (entre as que igualam as partidas de todos)
  const [rounds, setRounds] = useState<number | null>(null)
  const act = useMutation({
    mutationFn: (run: () => Promise<TournamentDetail>) => run(),
    onSuccess: (data, run) => {
      client.setQueryData(['tournament', id], data)
      client.invalidateQueries({ queryKey: ['tournaments'] })
      // Pré-release: inscreveu, vai direto abrir os pacotes
      if (data.format === 'prerelease' && run === joinRun.current && data.you != null) navigate(`/tournaments/${id}/kit`)
    },
  })
  const joinRun = useRef<(() => Promise<TournamentDetail>) | null>(null)
  const remove = useMutation({
    mutationFn: (pk: number) => api.deleteTournament(pk),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['tournaments'] })
      navigate('/tournaments')
    },
  })

  if (query.isPending) return <p className="text-center text-parchment/60">{t('Loading the tournament…')}</p>
  if (query.error instanceof ApiError && query.error.status === 403)
    return (
      <section className="mx-auto max-w-md space-y-3 text-center">
        <p className="text-parchment/70">{t('Only friends of the organizer can see this tournament.')}</p>
        {user ? (
          <Link to="/tournaments" className="text-gold underline">
            {t('Tournaments')}
          </Link>
        ) : (
          <button onClick={() => openAuth('login')} className="text-gold underline">
            {t('Sign in')}
          </button>
        )}
      </section>
    )
  if (query.isError || !tr) return <LoadError error={query.error} onRetry={() => query.refetch()} retrying={query.isFetching} />

  const byId = new Map(tr.entries.map((e) => [e.id, e]))
  const champion = tr.champion != null ? byId.get(tr.champion) : undefined
  const chips = [
    kindLabel(t, tr.kind, tr.team_size, tr.format),
    tr.sealed?.name ?? '',
    tr.kind === 'league' && tr.rounds > 0 ? (tr.rounds === 1 ? t('1 round') : t('{n} rounds', { n: tr.rounds })) : '',
    tr.friends_only ? t('Friends only') : '',
    ...ruleChips(t, tr.rules, locale),
  ].filter(Boolean)
  const run = (fn: () => Promise<TournamentDetail>) => act.mutate(fn)
  const leagueRounds = rounds != null && tr.round_options.includes(rounds) ? rounds : (tr.round_options[0] ?? null)
  const error = act.error ?? remove.error

  return (
    <div className="space-y-8">
      <div className="space-y-3 text-center">
        <Link to="/tournaments" className="text-sm text-parchment/50 hover:text-gold">
          ← {t('Tournaments')}
        </Link>
        <h1 className="font-epic font-semibold text-3xl text-parchment sm:text-4xl">{tr.name}</h1>
        <p className="flex flex-wrap justify-center gap-2">
          {chips.map((c) => (
            <span key={c} className="rounded-full border border-line px-2.5 py-0.5 text-xs text-parchment/70">
              {c}
            </span>
          ))}
        </p>
        <p className="text-sm text-parchment/60">
          {tr.status === 'running' && tr.kind === 'bracket'
            ? roundName(t, tr.round, tr.rounds)
            : tr.status === 'running' && tr.kind === 'league'
              ? t('{done} of {total} games played', {
                  done: tr.matches.filter((m) => m.done).length,
                  total: tr.matches.length,
                })
              : statusLabel(t, tr.status, tr.round)}
          {tr.organizer && ` · ${t('organized by {name}', { name: tr.organizer })}`}
        </p>
      </div>

      {champion && (
        <ChampionCard name={champion.name} players={tr.champion_players} kind={tr.kind} teamSize={tr.team_size} />
      )}

      <div className="flex flex-wrap items-center justify-center gap-2">
        {tr.your_match && (
          <Link to={`/table/${tr.your_match}`} className="rounded-md btn-ember font-display text-xl tracking-wide px-5 py-2.5 text-ink hover:brightness-110">
            {t('Play your match')}
          </Link>
        )}
        {tr.status === 'open' && !tr.you && (
          <button
            className={primary}
            disabled={act.isPending || (!!user && !tr.can_join)}
            onClick={() => {
              if (!user) return openAuth('login')
              joinRun.current = () => api.tournamentAction(tr.id, 'join')
              run(joinRun.current)
            }}
          >
            {act.isPending && tr.format === 'prerelease' ? t('Getting your kit…') : t('Sign up')}
          </button>
        )}
        {tr.you != null && tr.status !== 'finished' && !byId.get(tr.you)?.dropped && (
          <button
            className={btn}
            disabled={act.isPending}
            onClick={() =>
              (tr.status === 'open' || confirm(t('Leave the tournament? Your open match counts as a loss.'))) &&
              run(() => api.tournamentAction(tr.id, 'leave'))
            }
          >
            {tr.status === 'open' ? t('Cancel sign-up') : t('Leave the tournament')}
          </button>
        )}
        {tr.can_manage && tr.status === 'open' && (
          <button
            className={primary}
            disabled={act.isPending || (tr.kind === 'league' && !leagueRounds)}
            onClick={() => run(() => api.startTournament(tr.id, tr.kind === 'league' ? (leagueRounds ?? undefined) : undefined))}
          >
            {t('Start the tournament')}
          </button>
        )}
        {tr.can_manage && (
          <button
            className={`${btn} hover:border-red-400/60 hover:text-red-300`}
            disabled={remove.isPending}
            onClick={() => confirm(t('Delete this tournament for everyone?')) && remove.mutate(tr.id)}
          >
            {t('Delete')}
          </button>
        )}
      </div>
      {tr.can_manage && tr.status === 'open' && tr.kind === 'league' && (
        <LeagueRounds tr={tr} value={leagueRounds} onChange={setRounds} />
      )}
      {tr.status === 'open' && user && !tr.you && !tr.can_join && (
        <p className="text-center text-sm text-parchment/60">{t('Only friends of the organizer can sign up.')}</p>
      )}
      {error && (
        <p role="alert" className="text-center text-sm text-red-300">
          {error instanceof ApiError ? tournamentError(t, error.message) : t('Something went wrong. Try again.')}
        </p>
      )}

      {tr.format === 'prerelease' && tr.you != null && !byId.get(tr.you)?.dropped && tr.status !== 'finished' && (
        <KitPanel tr={tr} ready={!!byId.get(tr.you)?.deck_ready} />
      )}
      {tr.format === 'prerelease' && tr.can_manage && tr.status === 'open' && (
        <p className="text-center text-sm text-parchment/60">
          {t('{n} of {total} players saved a deck. The bracket starts when everyone is ready (remove whoever didn’t build one).', {
            n: tr.entries.filter((e) => e.deck_ready).length,
            total: tr.entries.length,
          })}
        </p>
      )}

      {tr.status === 'open' ? (
        <Entries tr={tr} onDrop={(e) => run(() => api.dropEntry(tr.id, e.id))} />
      ) : tr.kind === 'bracket' ? (
        <TournamentBracket tr={tr} byId={byId} onEdit={setEditing} />
      ) : (
        <League tr={tr} byId={byId} onEdit={setEditing} />
      )}
      {tr.status !== 'open' && (
        <Entries tr={tr} onDrop={(e) => confirm(t('Remove {name} from the tournament?', { name: e.name })) && run(() => api.dropEntry(tr.id, e.id))} />
      )}

      {editing && (
        <ResultDialog
          tr={tr}
          match={editing}
          byId={byId}
          onClose={() => setEditing(null)}
          onSave={(order) => {
            run(() => api.matchResult(tr.id, editing.id, order))
            setEditing(null)
          }}
        />
      )}
    </div>
  )
}

/**
 * Organizador, antes de começar a liga: quantas rodadas. Só aparecem os números em que todos
 * jogam a mesma quantidade de partidas (quem sobra da divisão por 4 folga em rodízio).
 */
function LeagueRounds({ tr, value, onChange }: { tr: TournamentDetail; value: number | null; onChange: (n: number) => void }) {
  const t = useT()
  const n = tr.entries.length
  if (tr.round_options.length === 0)
    return <p className="text-center text-sm text-parchment/60">{t('A league needs at least 4 players.')}</p>
  const resting = n % 4
  const games = value ? (value * (n - resting)) / n : 0
  return (
    <section className="mx-auto max-w-xl space-y-2 rounded-lg border border-line bg-surface/60 p-4">
      <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">{t('Rounds')}</h2>
      <div className="flex flex-wrap gap-2">
        {tr.round_options.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={value === r}
            onClick={() => onChange(r)}
            className={`min-w-10 rounded-md border px-3 py-1.5 text-sm font-semibold transition ${
              value === r ? 'border-gold bg-gold text-ink' : 'border-line text-parchment/70 hover:border-parchment/40'
            }`}
          >
            {r}
          </button>
        ))}
      </div>
      <p className="text-sm text-parchment/60">
        {resting === 0
          ? t('With {n} players, everyone plays every round.', { n })
          : resting === 1
            ? t('With {n} players, 1 sits out each round, taking turns.', { n })
            : t('With {n} players, {k} sit out each round, taking turns.', { n, k: resting })}{' '}
        {value != null && Number.isInteger(games) && t('{r} rounds: each player plays {g} games.', { r: value, g: games })}
      </p>
    </section>
  )
}

function Entries({ tr, onDrop }: { tr: TournamentDetail; onDrop: (e: TournamentEntry) => void }) {
  const t = useT()
  return (
    <section className="mx-auto max-w-3xl space-y-3 rounded-lg border border-line bg-surface/60 p-4">
      <h2 className="font-display text-xl text-parchment">
        {tr.team_size === 2 && tr.status !== 'open' ? t('Pairs') : t('Players')} ({tr.entries.length})
      </h2>
      {tr.status === 'open' && (
        <p className="text-xs text-parchment/50">
          {tr.format === 'prerelease'
            ? t('Everyone opens their packs and builds a deck when signing up. When the organizer starts, the bracket is drawn.')
            : tr.kind === 'league'
            ? t('When the organizer starts, the pods of every round are drawn. Games can be played in any order.')
            : tr.team_size === 2
              ? t('When the organizer starts, the pairs and the bracket are drawn.')
              : t('When the organizer starts, the bracket is drawn.')}
        </p>
      )}
      {tr.entries.length === 0 ? (
        <p className="py-2 text-sm text-parchment/40">{t('Nobody signed up yet.')}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {tr.entries.map((e) => (
            <li key={e.id} className="flex items-center gap-2 rounded-md border border-line px-3 py-1.5 text-sm">
              <span className={`min-w-0 flex-1 truncate ${e.dropped ? 'text-parchment/40 line-through' : ''} ${e.you ? 'text-gold' : ''}`}>
                {e.name}
              </span>
              {e.dropped && <span className="text-xs text-parchment/40">{t('left')}</span>}
              {e.deck_ready != null && !e.dropped && tr.status === 'open' && (
                <span
                  className={`inline-flex items-center gap-1 text-xs ${e.deck_ready ? 'text-emerald-300' : 'text-parchment/45'}`}
                  title={e.deck_ready ? t('Deck saved') : t('Still building the deck')}
                >
                  {e.deck_ready ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Hourglass className="h-3.5 w-3.5" aria-hidden />}
                  {e.deck_ready ? t('deck ready') : t('building')}
                </span>
              )}
              {tr.can_manage && !e.dropped && tr.status !== 'finished' && (
                <button onClick={() => onDrop(e)} className="text-xs text-parchment/50 hover:text-red-300" aria-label={t('Remove {name} from the tournament?', { name: e.name })}>
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Link para a mesa da partida: jogar (quem está nela) ou assistir */
function TableLink({ tr, match }: { tr: TournamentDetail; match: TournamentMatch }) {
  const t = useT()
  if (!match.code || match.done || tr.status !== 'running') return null
  const mine = tr.you != null && match.seats.some((s) => s.entry === tr.you)
  return (
    <Link
      to={mine ? `/table/${match.code}` : `/table/${match.code}?watch`}
      className={mine ? 'text-xs font-semibold text-gold hover:underline' : 'text-xs text-parchment/60 hover:text-gold'}
    >
      {mine ? t('Play') : t('Watch')}
    </Link>
  )
}

function League({
  tr,
  byId,
  onEdit,
}: {
  tr: TournamentDetail
  byId: Map<number, TournamentEntry>
  onEdit: (m: TournamentMatch) => void
}) {
  const t = useT()
  // Rodadas com partida em aberto primeiro (todas podem ser jogadas já), depois as encerradas
  const open = (r: number) => tr.matches.some((m) => m.round === r && !m.done)
  const rounds = [...new Set(tr.matches.map((m) => m.round))].sort((a, b) => Number(open(b)) - Number(open(a)) || a - b)
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <section className="space-y-3 rounded-lg border border-line bg-surface/60 p-4">
        <div>
          <h2 className="font-display text-xl text-parchment">{t('Standings')}</h2>
          <p className="text-xs text-parchment/50">
            {t('Points per game: 1st {a}, 2nd {b}, 3rd {c}, 4th 0. Ties: more wins, then fewer games.', {
              a: tr.points[0],
              b: tr.points[1],
              c: tr.points[2],
            })}
          </p>
        </div>
        <table className="w-full text-sm">
          <thead className="text-xs text-parchment/50">
            <tr>
              <th className="w-6 py-1 text-right font-normal">#</th>
              <th className="py-1 pl-3 text-left font-normal">{t('Player')}</th>
              <th className="py-1 text-right font-normal">{t('Pts')}</th>
              <th className="py-1 text-right font-normal">{t('Wins')}</th>
              <th className="py-1 text-right font-normal">{t('Games')}</th>
            </tr>
          </thead>
          <tbody>
            {(tr.standings ?? []).map((row, i) => {
              const e = byId.get(row.entry)
              return (
                <tr key={row.entry} className="border-t border-line/60">
                  <td className="py-1.5 text-right tabular-nums text-parchment/40">{i + 1}</td>
                  <td className={`truncate py-1.5 pl-3 ${e?.you ? 'text-gold' : ''} ${e?.dropped ? 'text-parchment/40 line-through' : ''}`}>
                    {e?.name}
                  </td>
                  <td className="py-1.5 text-right font-semibold tabular-nums text-gold">{row.points}</td>
                  <td className="py-1.5 text-right tabular-nums">{row.wins}</td>
                  <td className="py-1.5 text-right tabular-nums text-parchment/60">{row.games}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
      <section className="space-y-5">
        {rounds.map((r) => (
          <div key={r} className="space-y-2">
            <h3 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">
              {t('Round {n}', { n: r })} / {tr.rounds}
            </h3>
            {(tr.rests[String(r)] ?? []).length > 0 && (
              <p className="text-xs text-parchment/50">
                {t('Sitting out: {names}', {
                  names: (tr.rests[String(r)] ?? []).map((id) => byId.get(id)?.name ?? '—').join(', '),
                })}
              </p>
            )}
            <ul className="grid gap-3 sm:grid-cols-2">
              {tr.matches
                .filter((m) => m.round === r)
                .map((m) => {
                  const seats = [...m.seats].sort((a, b) => (a.place ?? 99) - (b.place ?? 99) || a.side - b.side)
                  return (
                    <li key={m.id} className="rounded-lg border border-line bg-surface/60">
                      <p className="px-3 pt-2 text-xs text-parchment/50">{t('Pod {n}', { n: m.slot + 1 })}</p>
                      <ol className="px-3 py-1.5">
                        {seats.map((s) => {
                          const e = byId.get(s.entry)
                          return (
                            <li key={s.entry} className={`flex items-center gap-2 py-0.5 text-sm ${s.place === 1 ? 'font-semibold text-gold' : ''}`}>
                              <span className="w-8 shrink-0 text-xs text-parchment/50">
                                {m.done ? (s.place ? placeLabel(t, s.place) : '—') : ''}
                              </span>
                              <span className={`min-w-0 flex-1 truncate ${e?.you ? 'underline decoration-gold/60' : ''}`}>{e?.name}</span>
                              {m.done && <span className="text-xs tabular-nums text-parchment/50">+{s.place ? (tr.points[s.place - 1] ?? 0) : 0}</span>}
                            </li>
                          )
                        })}
                      </ol>
                      <div className="flex items-center gap-3 border-t border-line/60 px-3 py-1">
                        <TableLink tr={tr} match={m} />
                        {m.done && !tr.can_manage && <span className="text-xs text-parchment/40">{t('Finished')}</span>}
                        {tr.can_manage && (
                          <button onClick={() => onEdit(m)} className="ml-auto text-xs text-parchment/50 hover:text-gold">
                            {m.done ? t('Change result') : t('Set result')}
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
            </ul>
          </div>
        ))}
      </section>
    </div>
  )
}

/**
 * Organizador: resultado da partida. Chave: quem venceu. Liga: clicar nos jogadores na ordem de
 * chegada (quem ficar de fora não apareceu e não pontua).
 */
function ResultDialog({
  tr,
  match,
  byId,
  onSave,
  onClose,
}: {
  tr: TournamentDetail
  match: TournamentMatch
  byId: Map<number, TournamentEntry>
  onSave: (order: number[]) => void
  onClose: () => void
}) {
  const t = useT()
  const league = tr.kind === 'league'
  const [order, setOrder] = useState<number[]>([])
  const toggle = (id: number) =>
    setOrder((o) => (o.includes(id) ? o.filter((x) => x !== id) : league ? [...o, id] : [id]))
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label={t('Set result')}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-xl border border-line bg-ink p-5"
      >
        <h2 className="font-display text-2xl">{t('Set result')}</h2>
        <p className="text-sm text-parchment/60">
          {league
            ? t('Click the players in finishing order, starting with the winner. Anyone left out didn’t show up and scores nothing.')
            : t('Who won? A player who didn’t show up loses by walkover.')}
        </p>
        <ul className="space-y-2">
          {match.seats.map((s) => {
            const at = order.indexOf(s.entry)
            return (
              <li key={s.entry}>
                <button
                  onClick={() => toggle(s.entry)}
                  className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition ${
                    at >= 0 ? 'border-gold bg-gold/10' : 'border-line hover:border-parchment/40'
                  }`}
                >
                  <span className="w-8 text-sm text-gold">{at >= 0 ? (league ? placeLabel(t, at + 1) : '🏆') : ''}</span>
                  <span className="font-semibold">{byId.get(s.entry)?.name}</span>
                </button>
              </li>
            )
          })}
        </ul>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className={btn}>
            {t('Cancel')}
          </button>
          <button disabled={order.length === 0} onClick={() => onSave(order)} className={primary}>
            {t('Save result')}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Pré-release: o seu kit (abrir os pacotes, montar ou mudar o deck) */
function KitPanel({ tr, ready }: { tr: TournamentDetail; ready: boolean }) {
  const t = useT()
  return (
    <section className="mx-auto flex max-w-3xl flex-wrap items-center gap-4 rounded-xl border border-gold/40 bg-gradient-to-r from-gold/10 to-transparent p-4">
      {tr.sealed && <img src={tr.sealed.icon} alt="" className="h-10 w-10 invert opacity-80" />}
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-xl text-parchment">{t('Your pre-release kit')}</h2>
        <p className="text-sm text-parchment/65">
          {ready
            ? t('Your deck is saved. It loads by itself at your match table; you can still change it.')
            : t('6 packs of {set} and a foil promo. Open them and build a deck of at least 40 cards.', { set: tr.sealed?.name ?? '' })}
        </p>
      </div>
      <Link to={`/tournaments/${tr.id}/kit`} className={`${primary} inline-flex items-center gap-2`}>
        <Package className="h-4 w-4" aria-hidden />
        {ready ? t('Change the deck') : t('Open your kit')}
      </Link>
    </section>
  )
}
