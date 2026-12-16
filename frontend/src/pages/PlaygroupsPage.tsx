/*
 * Grupos de jogo (/playgroups): os seus grupos, criar um e entrar num pelo código de convite. O
 * convite também chega por link (/playgroups/join/CODIGO), que mostra o grupo antes de entrar.
 */
import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Crown, LogIn, Plus, UsersRound } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTitle } from '../hooks/useTitle'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { playgroupError } from '../lib/playgroups'

/** Código de um convite colado como link inteiro ou só o código */
const inviteCode = (text: string) => text.trim().split('/').filter(Boolean).pop()?.toUpperCase() ?? ''

export default function PlaygroupsPage() {
  const t = useT()
  useTitle(t('Playgroups'))
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const list = useQuery({ queryKey: ['playgroups'], queryFn: api.playgroups })
  const create = useMutation({
    mutationFn: api.createPlaygroup,
    onSuccess: (g) => {
      queryClient.invalidateQueries({ queryKey: ['playgroups'] })
      navigate(`/playgroups/${g.id}`)
    },
    onError: (err) => setError(playgroupError(t, err)),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (name.trim()) create.mutate(name.trim())
  }
  const join = (e: FormEvent) => {
    e.preventDefault()
    const c = inviteCode(code)
    if (c) navigate(`/playgroups/join/${c}`)
  }
  const input =
    'min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-2 focus:border-gold focus:outline-none'
  return (
    <section className="mx-auto max-w-2xl space-y-8">
      <div className="space-y-2">
        <h1 className="font-epic font-semibold text-3xl text-parchment sm:text-4xl">{t('Playgroups')}</h1>
        <p className="text-parchment/70">
          {t(
            'A fixed group of players with its own ranking, the history of the games among you and the decks each one plays. Every table game in which all the players are in the group counts.',
          )}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <form onSubmit={submit} className="space-y-2">
          <label htmlFor="group-name" className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">
            {t('Create a group')}
          </label>
          <div className="flex gap-2">
            <input
              id="group-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              autoComplete="off"
              placeholder={t('e.g. Friday night Commander')}
              className={input}
            />
            <button
              disabled={create.isPending || !name.trim()}
              aria-label={t('Create a group')}
              className="inline-flex items-center gap-1.5 rounded-md btn-ember px-3 py-2 font-semibold text-ink transition hover:brightness-110 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </form>
        <form onSubmit={join} className="space-y-2">
          <label htmlFor="group-code" className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">
            {t('Join with an invite code')}
          </label>
          <div className="flex gap-2">
            <input
              id="group-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              maxLength={120}
              autoComplete="off"
              placeholder={t('Code or invite link')}
              className={input}
            />
            <button
              disabled={!inviteCode(code)}
              aria-label={t('Join')}
              className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-2 transition hover:border-gold hover:text-gold disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </form>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}

      {list.isPending ? (
        <div className="h-24 animate-pulse rounded-lg border border-line bg-surface" />
      ) : list.isError ? (
        <p className="text-sm text-parchment/70">
          {t('Could not load your groups.')}{' '}
          <button onClick={() => list.refetch()} className="text-gold underline">
            {t('Try again')}
          </button>
        </p>
      ) : list.data.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-parchment/60">
          {t('You are not in any group yet. Create one and send the invite to your friends.')}
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {list.data.map((g) => (
            <li key={g.id}>
              <Link to={`/playgroups/${g.id}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-parchment/5">
                <UsersRound className="h-5 w-5 shrink-0 text-gold" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium">{g.name}</span>
                {g.owner && <Crown className="h-4 w-4 text-gold" aria-label={t('You own this group')} />}
                <span className="text-xs text-parchment/50">{t('{n} members', { n: g.members })}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Convite (/playgroups/join/:code): o nome do grupo e quantos são, com o botão para entrar */
export function PlaygroupJoin() {
  const t = useT()
  useTitle(t('Playgroup invite'))
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const invite = useQuery({ queryKey: ['playgroup-invite', code], queryFn: () => api.playgroupInvite(code), retry: false })
  const join = useMutation({
    mutationFn: () => api.joinPlaygroup(code),
    onSuccess: ({ id }) => {
      queryClient.invalidateQueries({ queryKey: ['playgroups'] })
      navigate(`/playgroups/${id}`, { replace: true })
    },
  })
  return (
    <section className="mx-auto max-w-md space-y-4 rounded-xl border border-line bg-surface p-6 text-center">
      <UsersRound className="mx-auto h-10 w-10 text-gold" aria-hidden />
      {invite.isPending ? (
        <p className="text-parchment/50">{t('Loading…')}</p>
      ) : invite.isError ? (
        <>
          <p className="text-red-300">{playgroupError(t, invite.error)}</p>
          <Link to="/playgroups" className="text-gold underline">
            {t('Your groups')}
          </Link>
        </>
      ) : (
        <>
          <p className="text-sm text-parchment/60">{t('You were invited to the playgroup')}</p>
          <h1 className="font-epic font-semibold text-3xl">{invite.data.name}</h1>
          <p className="text-sm text-parchment/60">{t('{n} members', { n: invite.data.members })}</p>
          {invite.data.joined ? (
            <Link to={`/playgroups/${invite.data.id}`} className="inline-block rounded-md btn-ember px-4 py-2 font-semibold text-ink">
              {t('You are already in this group: open it')}
            </Link>
          ) : (
            <button
              onClick={() => join.mutate()}
              disabled={join.isPending}
              className="rounded-md btn-ember px-4 py-2 font-semibold text-ink transition hover:brightness-110 disabled:opacity-50"
            >
              {t('Join the group')}
            </button>
          )}
          {join.isError && <p className="text-sm text-red-300">{playgroupError(t, join.error)}</p>}
        </>
      )}
    </section>
  )
}
