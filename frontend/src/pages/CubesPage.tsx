/*
 * Draft de cubo (/cubes): os seus cubos (lista colada ou importada do CubeCobra) e os drafts de que
 * você participa. Cada cubo abre em /cubes/:id, de onde sai o draft (/cube-draft/:code).
 */
import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Boxes, Crown, Play, Plus, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTitle } from '../hooks/useTitle'
import { api } from '../lib/api'
import { useI18n, useT } from '../lib/i18n'
import { COLOR_ORDER, DRAFT_LIMITS, colorGroup, cubeError, type CubeCard, type CubeKind, type DraftStatus } from '../lib/cubes'

const input = 'w-full rounded-md border border-line bg-surface px-3 py-2 focus:border-gold focus:outline-none'
const small =
  'inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-sm transition hover:border-gold hover:text-gold disabled:opacity-50'
const primary =
  'inline-flex items-center justify-center gap-1.5 rounded-md btn-ember px-4 py-2 font-semibold text-ink transition hover:brightness-110 disabled:opacity-50'

function useStatusLabel() {
  const t = useT()
  return (s: DraftStatus) => (s === 'lobby' ? t('Waiting for players') : s === 'drafting' ? t('Picking cards') : t('Building decks'))
}

export default function CubesPage() {
  const t = useT()
  useTitle(t('Cube draft'))
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const status = useStatusLabel()
  const cubes = useQuery({ queryKey: ['cubes'], queryFn: api.cubes })
  const drafts = useQuery({ queryKey: ['drafts'], queryFn: api.drafts })
  const [name, setName] = useState('')
  const [kind, setKind] = useState<CubeKind>('classic')
  const [source, setSource] = useState<'cubecobra' | 'text'>('cubecobra')
  const [link, setLink] = useState('')
  const [text, setText] = useState('')
  const [error, setError] = useState<{ message: string; details: string[] } | null>(null)
  const create = useMutation({
    mutationFn: () =>
      api.createCube({ name: name.trim(), kind, ...(source === 'cubecobra' ? { cubecobra: link.trim() } : { text }) }),
    onSuccess: (c) => {
      queryClient.invalidateQueries({ queryKey: ['cubes'] })
      navigate(`/cubes/${c.id}`)
    },
    onError: (err) =>
      setError({ message: cubeError(t, err), details: (err as { details?: string[] }).details ?? [] }),
  })
  const removeDraft = useMutation({
    mutationFn: api.deleteDraft,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['drafts'] }),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    create.mutate()
  }
  const ready = name.trim() && (source === 'cubecobra' ? link.trim() : text.trim())

  return (
    <section className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-2">
        <h1 className="font-epic font-semibold text-3xl text-parchment sm:text-4xl">{t('Cube draft')}</h1>
        <p className="text-parchment/70">
          {t(
            'Build a cube (or import one from CubeCobra), open packs with your friends and pick cards in turns, passing the packs around. Then build a deck with your picks and play it at the table.',
          )}
        </p>
      </div>

      {drafts.data && drafts.data.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">{t('Your drafts')}</h2>
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
            {drafts.data.map((d) => (
              <li key={d.code} className="flex items-center gap-3 px-4 py-3">
                <Link to={`/cube-draft/${d.code}`} className="min-w-0 flex-1 hover:text-gold">
                  <span className="block truncate font-medium">
                    {d.host && <Crown className="mr-1 inline h-3.5 w-3.5 text-gold" aria-label={t('You opened this draft')} />}
                    {d.cube}
                  </span>
                  <span className="block truncate text-xs text-parchment/50">
                    {status(d.status)} · {d.players.join(', ')}
                  </span>
                </Link>
                <button
                  onClick={() =>
                    window.confirm(d.host ? t('Delete this draft for everyone?') : t('Remove this draft from your list?')) &&
                    removeDraft.mutate(d.code)
                  }
                  className="text-parchment/40 hover:text-red-300"
                  aria-label={t('Delete')}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-2">
        <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">{t('Your cubes')}</h2>
        {cubes.isPending ? (
          <div className="h-20 animate-pulse rounded-lg border border-line bg-surface" />
        ) : cubes.isError ? (
          <p className="text-sm text-red-300">{cubeError(t, cubes.error)}</p>
        ) : cubes.data.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-parchment/60">
            {t('No cubes yet. Create the first one below.')}
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
            {cubes.data.map((c) => (
              <li key={c.id}>
                <Link to={`/cubes/${c.id}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-parchment/5">
                  <Boxes className="h-5 w-5 shrink-0 text-gold" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                  <span className="text-xs text-parchment/50">
                    {c.kind === 'commander' ? 'Commander' : t('Classic')} · {t('{n} cards', { n: c.size })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form onSubmit={submit} className="space-y-4 rounded-xl border border-line bg-surface p-4 sm:p-5">
        <h2 className="font-display text-xl">{t('New cube')}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="text-parchment/60">{t('Name')}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={input} />
          </label>
          <KindPicker kind={kind} onChange={setKind} />
        </div>
        <div className="flex gap-1 border-b border-line" role="tablist">
          {(
            [
              ['cubecobra', t('Import from CubeCobra')],
              ['text', t('Paste a card list')],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={source === key}
              onClick={() => setSource(key)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm transition ${
                source === key ? 'border-gold text-gold' : 'border-transparent text-parchment/60 hover:text-parchment'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {source === 'cubecobra' ? (
          <label className="block space-y-1 text-sm">
            <span className="text-parchment/60">{t('Link to the cube on CubeCobra')}</span>
            <input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://cubecobra.com/cube/overview/…"
              maxLength={200}
              className={input}
            />
            <span className="block text-xs text-parchment/50">
              {t('Only the cube link goes to CubeCobra. The card list comes back and the cube is saved here, in your account.')}
            </span>
          </label>
        ) : (
          <label className="block space-y-1 text-sm">
            <span className="text-parchment/60">{t('One card per line (quantity optional, e.g. “2 Lightning Bolt”)')}</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} className={`${input} font-mono text-xs`} />
          </label>
        )}
        {error && (
          <div role="alert" className="space-y-1 text-sm text-red-300">
            <p>{error.message}</p>
            {error.details.length > 0 && (
              <ul className="list-inside list-disc text-xs text-red-300/80">
                {error.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        <button disabled={!ready || create.isPending} className={primary}>
          <Plus className="h-4 w-4" aria-hidden />
          {create.isPending ? t('Looking up the cards…') : t('Create the cube')}
        </button>
        <p className="text-xs text-parchment/50">{t('Between 45 and 1080 cards. Cards not found yet are looked up on Scryfall, which takes a while on big cubes.')}</p>
      </form>
    </section>
  )
}

function KindPicker({ kind, onChange }: { kind: CubeKind; onChange: (k: CubeKind) => void }) {
  const t = useT()
  return (
    <fieldset className="space-y-1 text-sm">
      <legend className="text-parchment/60">{t('Format')}</legend>
      <div className="flex gap-2">
        {(
          [
            ['classic', t('Classic'), t('40-card deck, 20 life')],
            ['commander', 'Commander', t('Packs with commanders, 40 life')],
          ] as const
        ).map(([key, label, hint]) => (
          <button
            key={key}
            type="button"
            aria-pressed={kind === key}
            onClick={() => onChange(key)}
            className={`flex-1 rounded-md border px-3 py-1.5 text-left transition ${
              kind === key ? 'border-gold bg-gold/10 text-gold' : 'border-line hover:border-gold/60'
            }`}
          >
            <span className="block font-medium">{label}</span>
            <span className="block text-xs text-parchment/50">{hint}</span>
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/** Um cubo (/cubes/:id): as cartas, editar e abrir um draft */
export function CubePage() {
  const t = useT()
  const { locale } = useI18n()
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ['cube', id], queryFn: () => api.cube(id), retry: false })
  useTitle(query.data?.name ?? t('Cube draft'))
  const [error, setError] = useState<string | null>(null)
  const [options, setOptions] = useState({ packs: 3, size: 15, commanders: 2 })
  const [editing, setEditing] = useState<{ name: string; kind: CubeKind; text: string } | null>(null)
  const fail = (err: unknown) => setError(cubeError(t, err))
  const start = useMutation({
    mutationFn: () => api.startDraft(Number(id), options),
    onSuccess: ({ code }) => {
      queryClient.invalidateQueries({ queryKey: ['drafts'] })
      navigate(`/cube-draft/${code}`)
    },
    onError: fail,
  })
  const save = useMutation({
    mutationFn: () =>
      api.updateCube(Number(id), {
        name: editing!.name.trim(),
        kind: editing!.kind,
        ...(editing!.text.trim() ? { text: editing!.text } : {}),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(['cube', id], data)
      queryClient.invalidateQueries({ queryKey: ['cubes'] })
      setEditing(null)
    },
    onError: fail,
  })
  const remove = useMutation({
    mutationFn: () => api.deleteCube(Number(id)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cubes'] })
      navigate('/cubes', { replace: true })
    },
    onError: fail,
  })

  if (query.isPending) return <div className="mx-auto h-64 max-w-4xl animate-pulse rounded-xl border border-line bg-surface" />
  if (query.isError)
    return (
      <section className="mx-auto max-w-md space-y-3 text-center">
        <p className="text-red-300">{cubeError(t, query.error)}</p>
        <Link to="/cubes" className="text-gold underline">
          {t('Your cubes')}
        </Link>
      </section>
    )
  const cube = query.data
  const commander = cube.kind === 'commander'
  const perPack = commander ? Math.min(options.commanders, options.size) : 0
  // Quantos jogadores o cubo aguenta com essas opções (o servidor confere de novo ao começar)
  const maxPlayers = Math.min(
    DRAFT_LIMITS.players,
    Math.floor(cube.size / (options.packs * options.size)),
    perPack ? Math.floor(cube.commanders / (options.packs * perPack)) : DRAFT_LIMITS.players,
  )
  const groups = COLOR_ORDER.map((g) => [g, cube.cards.filter((c) => colorGroup(c) === g)] as const).filter(([, cs]) => cs.length)
  const groupName: Record<string, string> = {
    W: t('White'),
    U: t('Blue'),
    B: t('Black'),
    R: t('Red'),
    G: t('Green'),
    M: t('Multicolor'),
    C: t('Colorless and lands'),
  }
  const num = (key: keyof typeof options, [lo, hi]: readonly [number, number]) => (
    <label className="space-y-1 text-sm">
      <span className="block text-parchment/60">
        {key === 'packs' ? t('Packs per player') : key === 'size' ? t('Cards per pack') : t('Commanders per pack')}
      </span>
      <select
        value={options[key]}
        onChange={(e) => setOptions((o) => ({ ...o, [key]: Number(e.target.value) }))}
        className={`${input} w-24`}
      >
        {Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <section className="mx-auto max-w-5xl space-y-6">
      <div className="space-y-2">
        <Link to="/cubes" className="text-sm text-parchment/50 hover:text-gold">
          ← {t('Your cubes')}
        </Link>
        <h1 className="font-epic font-semibold text-3xl sm:text-4xl">{cube.name}</h1>
        <p className="text-sm text-parchment/60">
          {commander ? 'Commander' : t('Classic')} · {t('{n} cards', { n: cube.size })}
          {commander && ` · ${t('{n} possible commanders', { n: cube.commanders })}`}
          {cube.source.startsWith('cubecobra:') && ` · ${t('imported from CubeCobra')}`} ·{' '}
          {new Date(cube.updated_at).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}
        </p>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setEditing({ name: cube.name, kind: cube.kind, text: '' })} className={small}>
            {t('Edit')}
          </button>
          <button onClick={() => window.confirm(t('Delete this cube?')) && remove.mutate()} className={`${small} hover:border-red-400 hover:text-red-300`}>
            <Trash2 className="h-4 w-4" aria-hidden />
            {t('Delete')}
          </button>
        </div>
      </div>

      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (editing.name.trim()) save.mutate()
          }}
          className="space-y-3 rounded-xl border border-line bg-surface p-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="text-parchment/60">{t('Name')}</span>
              <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} maxLength={60} className={input} />
            </label>
            <KindPicker kind={editing.kind} onChange={(kind) => setEditing({ ...editing, kind })} />
          </div>
          <label className="block space-y-1 text-sm">
            <span className="text-parchment/60">{t('New card list (leave empty to keep the current one)')}</span>
            <textarea
              value={editing.text}
              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
              rows={6}
              className={`${input} font-mono text-xs`}
            />
          </label>
          <div className="flex gap-2">
            <button disabled={save.isPending} className={primary}>
              {save.isPending ? t('Looking up the cards…') : t('Save')}
            </button>
            <button type="button" onClick={() => setEditing(null)} className={small}>
              {t('Cancel')}
            </button>
          </div>
        </form>
      )}

      <div className="space-y-3 rounded-xl border border-gold/30 bg-surface p-4 sm:p-5">
        <h2 className="font-display text-xl">{t('Open a draft')}</h2>
        <div className="flex flex-wrap gap-4">
          {num('packs', DRAFT_LIMITS.packs)}
          {num('size', DRAFT_LIMITS.size)}
          {commander && num('commanders', DRAFT_LIMITS.commanders)}
        </div>
        <p className="text-sm text-parchment/60">
          {maxPlayers > 1
            ? t('With these options the cube is enough for up to {n} players.', { n: maxPlayers })
            : maxPlayers === 1
              ? t('With these options the cube is enough for only 1 player: use fewer or smaller packs to draft with friends.')
            : t('The cube is too small for these options.')}{' '}
          {t('You get a link to send to your friends; the draft starts when you press Start.')}
        </p>
        {error && (
          <p role="alert" className="text-sm text-red-300">
            {error}
          </p>
        )}
        <button onClick={() => start.mutate()} disabled={start.isPending || maxPlayers < 1} className={primary}>
          <Play className="h-4 w-4" aria-hidden />
          {t('Open the draft')}
        </button>
      </div>

      <div className="space-y-5">
        {groups.map(([g, cards]) => (
          <section key={g} className="space-y-2">
            <h2 className="text-xs font-semibold tracking-wide text-parchment/60 uppercase">
              {groupName[g]} ({cards.length})
            </h2>
            <CardGrid cards={cards} />
          </section>
        ))}
      </div>
    </section>
  )
}

/** Grade de cartas pequenas (a imagem só baixa quando aparece na tela) */
export function CardGrid({ cards, onPick, picked }: { cards: CubeCard[]; onPick?: (i: number) => void; picked?: (i: number) => boolean }) {
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
      {cards.map((c, i) => (
        <li key={i}>
          {onPick ? (
            <button
              type="button"
              onClick={() => onPick(i)}
              title={c.name}
              className={`block w-full overflow-hidden rounded-[4.5%] ring-2 transition hover:-translate-y-0.5 ${
                picked?.(i) ? 'ring-gold' : 'ring-transparent hover:ring-gold/60'
              }`}
            >
              <CardPic card={c} />
            </button>
          ) : (
            <CardPic card={c} />
          )}
        </li>
      ))}
    </ul>
  )
}

export function CardPic({ card }: { card: CubeCard }) {
  return card.image ? (
    <img src={card.image} alt={card.name} title={card.name} loading="lazy" className="aspect-[63/88] w-full rounded-[4.5%] bg-ink object-cover" />
  ) : (
    <div className="flex aspect-[63/88] w-full items-center justify-center rounded-[4.5%] border border-line bg-ink p-2 text-center text-xs">
      {card.name}
    </div>
  )
}
