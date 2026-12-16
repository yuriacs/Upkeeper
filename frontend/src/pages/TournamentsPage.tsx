/*
 * Torneios (/tournaments): os abertos para inscrição, os em andamento e os últimos encerrados, e a
 * janela para criar um (chave 1v1 ou 2x2, ou liga em pods de 4 com pontos por colocação).
 */
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { useAuthDialog } from '../components/auth/AuthDialog'
import LoadError from '../components/LoadError'
import Trophy from '../components/Trophy'
import { useTitle } from '../hooks/useTitle'
import { api, ApiError, type TournamentCreate } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useI18n, useT } from '../lib/i18n'
import { money } from '../lib/money'
import { RULE_BRACKETS, RULE_PRICES, RULE_TUTORS } from '../lib/tableRules'
import { fetchSets } from '../lib/packs'
import { kindLabel, statusLabel, tournamentError } from '../lib/tournaments'
import type { TournamentSummary } from '../lib/types'
import { whileActive } from '../lib/idle'

export default function TournamentsPage() {
  const t = useT()
  useTitle(t('Tournaments'))
  const { user } = useAuth()
  const { openAuth } = useAuthDialog()
  const [creating, setCreating] = useState(false)
  const list = useQuery({ queryKey: ['tournaments'], queryFn: api.tournaments, refetchInterval: whileActive(30_000) })
  const create = () => (user ? setCreating(true) : openAuth('login', { onClose: (ok) => ok && setCreating(true) }))
  const rows = list.data?.tournaments ?? []
  const section = (title: string, items: TournamentSummary[]) =>
    items.length > 0 && (
      <section className="space-y-3">
        <h2 className="font-epic text-xl font-semibold text-parchment">
          {title} <span className="font-sans text-base font-normal text-parchment/60">{items.length}</span>
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((tr) => (
            <li key={tr.id}>
              <TournamentCard item={tr} />
            </li>
          ))}
        </ul>
      </section>
    )

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="font-epic text-3xl font-semibold text-parchment">{t('Tournaments')}</h1>
          <p className="max-w-2xl text-parchment/70">
            {t('Knockout brackets (1v1 or 2v2) or a league of 4-player pods. Sign up, and when the organizer starts, each match opens its own table with the right players.')}
          </p>
        </div>
        <button
          onClick={create}
          className="rounded-lg btn-ember px-5 py-2.5 font-semibold text-ink hover:brightness-110"
        >
          {t('Create a tournament')}
        </button>
      </div>
      {list.isPending ? (
        <div className="h-40 animate-pulse rounded-xl border border-line bg-surface" />
      ) : list.isLoadingError ? (
        <LoadError error={list.error} onRetry={() => list.refetch()} retrying={list.isFetching} />
      ) : rows.length === 0 ? (
        <div className="mx-auto max-w-md space-y-3 rounded-lg border border-dashed border-line p-8 text-center">
          <Trophy className="mx-auto size-10 text-gold/60" />
          <p className="text-parchment/70">{t('No tournaments yet. Create the first one and invite your group.')}</p>
        </div>
      ) : (
        <>
          {section(t('Open for sign-up'), rows.filter((r) => r.status === 'open'))}
          {section(t('In progress'), rows.filter((r) => r.status === 'running'))}
          {section(t('Finished'), rows.filter((r) => r.status === 'finished'))}
        </>
      )}
      {creating && <NewTournamentDialog onClose={() => setCreating(false)} />}
    </div>
  )
}

function TournamentCard({ item }: { item: TournamentSummary }) {
  const t = useT()
  return (
    <Link
      to={`/tournaments/${item.id}`}
      className="block h-full space-y-2 rounded-lg border border-line bg-surface/60 p-4 transition hover:border-gold/60"
    >
      <div className="flex items-start gap-2">
        <h3 className="font-display min-w-0 flex-1 truncate text-xl text-parchment">{item.name}</h3>
        {item.joined && (
          <span className="shrink-0 rounded-full border border-gold/60 px-2 py-0.5 text-xs text-gold">{t('Signed up')}</span>
        )}
      </div>
      <p className="flex items-center gap-1.5 text-sm text-parchment/70">
        {item.sealed && <img src={item.sealed.icon} alt="" className="h-4 w-4 invert opacity-75" />}
        {kindLabel(t, item.kind, item.team_size, item.format)}
        {item.sealed && ` · ${item.sealed.name}`}
        {item.kind === 'league' && item.rounds > 0 && ` · ${item.rounds === 1 ? t('1 round') : t('{n} rounds', { n: item.rounds })}`}
      </p>
      <p className="flex flex-wrap gap-x-3 text-xs text-parchment/60">
        <span>{statusLabel(t, item.status, item.round)}</span>
        <span>{t('{n} signed up', { n: item.entries })}</span>
        {item.organizer && <span>{t('by {name}', { name: item.organizer })}</span>}
        {item.friends_only && <span>{t('Friends only')}</span>}
      </p>
    </Link>
  )
}

type Form = Required<Omit<TournamentCreate, 'team_size'>> & { team_size: 1 | 2 }

function NewTournamentDialog({ onClose }: { onClose: () => void }) {
  const t = useT()
  const { locale } = useI18n()
  const navigate = useNavigate()
  const [form, setForm] = useState<Form>({
    name: '',
    kind: 'bracket',
    team_size: 1,
    friends_only: false,
    max_bracket: null,
    max_tutors: null,
    max_price: null,
    format: '',
    set: '',
  })
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }))
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const save = useMutation({
    mutationFn: () => api.createTournament({ ...form, name: form.name.trim() }),
    onSuccess: ({ id }) => navigate(`/tournaments/${id}`),
  })
  const seg = (active: boolean) =>
    `flex-1 px-3 py-2 text-sm font-semibold transition ${
      active ? 'bg-gold text-ink' : 'text-parchment/70 hover:bg-parchment/10 hover:text-parchment'
    }`
  const label = 'text-xs font-semibold tracking-wide text-parchment/60 uppercase'
  const choice = <K extends keyof Form>(key: K, value: Form[K], text: string) => (
    <button key={String(value)} type="button" aria-pressed={form[key] === value} onClick={() => set({ [key]: value } as Partial<Form>)} className={seg(form[key] === value)}>
      {text}
    </button>
  )
  const ruleRow = (
    title: string,
    key: 'max_bracket' | 'max_tutors' | 'max_price',
    options: readonly number[],
    text: (n: number) => string,
  ) => (
    <div className="grid items-center gap-1.5 sm:grid-cols-[7rem_minmax(0,1fr)]">
      <span className="text-sm text-parchment/80">{title}</span>
      <div className="flex overflow-hidden rounded-md border border-line">
        {[null, ...options].map((n) => choice(key, n, n === null ? t('Any') : text(n)))}
      </div>
    </div>
  )
  const mode = form.format === 'prerelease' ? 'prerelease' : form.kind === 'league' ? 'league' : form.team_size === 2 ? 'pairs' : 'duel'
  const prerelease = mode === 'prerelease'

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <form
        role="dialog"
        aria-label={t('New tournament')}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          if (form.name.trim() && (!prerelease || form.set)) save.mutate()
        }}
        className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-y-auto rounded-xl border border-line bg-ink"
      >
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <h2 className="font-display text-3xl">{t('New tournament')}</h2>
          <button type="button" onClick={onClose} className="ml-auto rounded-md px-2 py-1 text-parchment/60 hover:text-gold" aria-label={t('Close')}>
            ✕
          </button>
        </div>
        <div className="space-y-6 px-5 py-5">
          <label className="block space-y-1.5">
            <span className={label}>{t('Tournament name')}</span>
            <input
              autoFocus
              required
              value={form.name}
              onChange={(e) => set({ name: e.target.value.slice(0, 60) })}
              maxLength={60}
              placeholder={t('e.g. Saturday Cup')}
              className="w-full rounded-md border border-line bg-surface px-3 py-2 focus:border-gold focus:outline-none"
            />
          </label>
          <fieldset className="space-y-2">
            <legend className={label}>{t('Format')}</legend>
            <div className="flex flex-wrap overflow-hidden rounded-md border border-line sm:flex-nowrap">
              <button type="button" aria-pressed={mode === 'duel'} onClick={() => set({ kind: 'bracket', team_size: 1, format: '' })} className={seg(mode === 'duel')}>
                {t('Bracket 1v1')}
              </button>
              <button type="button" aria-pressed={mode === 'pairs'} onClick={() => set({ kind: 'bracket', team_size: 2, format: '' })} className={seg(mode === 'pairs')}>
                {t('Bracket 2v2')}
              </button>
              <button type="button" aria-pressed={mode === 'league'} onClick={() => set({ kind: 'league', team_size: 1, format: '' })} className={seg(mode === 'league')}>
                {t('League (pods of 4)')}
              </button>
              <button
                type="button"
                aria-pressed={prerelease}
                onClick={() => set({ kind: 'bracket', team_size: 1, format: 'prerelease' })}
                className={seg(prerelease)}
              >
                {t('Pre-release')}
              </button>
            </div>
            <p className="text-sm text-parchment/60">
              {prerelease
                ? t('Sealed, like a store pre-release: everyone gets 6 packs of the set plus a foil promo when signing up, opens them and builds a 40-card deck (with as many basic lands as they want). Then a 1v1 knockout bracket, 20 life.')
                : mode === 'duel'
                ? t('Knockout: the draw sets the bracket (byes when the number doesn’t fit) and the winner of each match moves on until there is a champion.')
                : mode === 'pairs'
                  ? t('Knockout in pairs: everyone signs up alone and the pairs are drawn at the start (even number of players).')
                  : t('Every game has 4 players. When the number of players isn’t a multiple of 4, the extra players take turns sitting out (0 points that round). The finishing order scores 3/2/1/0 points. You choose the number of rounds when you start.')}
            </p>
          </fieldset>
          {prerelease ? (
            <SetPicker value={form.set} onChange={(code) => set({ set: code })} label={label} />
          ) : (
            <fieldset className="space-y-2">
              <legend className={label}>{t('Deck rules')}</legend>
              {ruleRow(t('Bracket'), 'max_bracket', RULE_BRACKETS, (n) => t('up to {n}', { n }))}
              {ruleRow(t('Tutors'), 'max_tutors', RULE_TUTORS, (n) => (n === 0 ? t('none') : t('up to {n}', { n })))}
              {ruleRow(t('Deck value'), 'max_price', RULE_PRICES, (n) => t('up to {price}', { price: money(n, 'USD', locale, true) ?? '' }))}
            </fieldset>
          )}
          <fieldset className="space-y-2">
            <legend className={label}>{t('Sign-up')}</legend>
            <div className="flex overflow-hidden rounded-md border border-line">
              {choice('friends_only', false, t('Anyone'))}
              {choice('friends_only', true, t('Friends only'))}
            </div>
            <p className="text-sm text-parchment/60">
              {form.friends_only
                ? t('Only your friends see the tournament in the list and can sign up.')
                : t('Anyone with an account can sign up until you start the tournament.')}
            </p>
          </fieldset>
          {save.isError && (
            <p role="alert" className="text-sm text-red-300">
              {save.error instanceof ApiError ? tournamentError(t, save.error.message) : t('Could not create the tournament. Check your connection and try again.')}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-4">
          <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-parchment/40">
            {t('Cancel')}
          </button>
          <button
            type="submit"
            disabled={!form.name.trim() || (prerelease && !form.set) || save.isPending}
            className="rounded-md btn-ember px-4 py-1.5 text-sm font-semibold text-ink disabled:opacity-40"
          >
            {t('Create')}
          </button>
        </div>
      </form>
    </div>
  )
}

/** Coleção do pré-release: a mesma lista da página de abrir boosters (Scryfall) */
function SetPicker({ value, onChange, label }: { value: string; onChange: (code: string) => void; label: string }) {
  const t = useT()
  const sets = useQuery({ queryKey: ['pack-sets'], queryFn: fetchSets, staleTime: Infinity })
  const [query, setQuery] = useState('')
  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    const all = sets.data ?? []
    return (q ? all.filter((s) => s.name.toLowerCase().includes(q) || s.code === q) : all).slice(0, 200)
  }, [sets.data, query])
  const chosen = sets.data?.find((s) => s.code === value)
  return (
    <fieldset className="space-y-2">
      <legend className={label}>{t('Set')}</legend>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('Search a set by name or code')}
        aria-label={t('Search a set by name or code')}
        className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm focus:border-gold focus:outline-none"
      />
      {sets.isError ? (
        <p className="text-sm text-red-300">{t('Could not load the sets from Scryfall. Try again in a moment.')}</p>
      ) : !sets.data ? (
        <p className="text-sm text-parchment/60">{t('Loading…')}</p>
      ) : (
        <ul role="listbox" aria-label={t('Set')} className="max-h-48 divide-y divide-line overflow-y-auto rounded-md border border-line bg-surface">
          {list.map((s) => (
            <li key={s.code} role="option" aria-selected={s.code === value}>
              <button
                type="button"
                onClick={() => onChange(s.code)}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm transition ${
                  s.code === value ? 'bg-gold/10 text-gold' : 'text-parchment/85 hover:bg-parchment/5'
                }`}
              >
                <img src={s.icon} alt="" className="h-4 w-4 shrink-0 invert opacity-80" loading="lazy" />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <span className="shrink-0 text-xs text-parchment/60 uppercase">{s.code} · {s.released.slice(0, 4)}</span>
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="px-3 py-2 text-sm text-parchment/60">{t('No set found.')}</li>}
        </ul>
      )}
      <p className="text-sm text-parchment/60">
        {chosen
          ? t('Packs of {set}: {kind}.', {
              set: chosen.name,
              kind: chosen.released >= '2024-02-09' ? t('Play booster') : t('Draft booster'),
            })
          : t('Choose the set of the packs.')}
      </p>
    </fieldset>
  )
}
