import { useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Pencil, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { ACHIEVEMENTS } from '../lib/achievements'
import { displayName } from '../lib/cardName'
import { useT } from '../lib/i18n'
import { deckPath } from '../lib/paths'
import type { AchievementKey, PublicProfile, ShowcaseChoice } from '../lib/types'
import { ColorIdentity } from './Mana'

const MAX_ACHIEVEMENTS = 3

/**
 * Vitrine no topo do perfil: o comandante em destaque com a arte (sem escolha, o mais jogado), o
 * deck favorito e até três conquistas. O dono edita ali mesmo.
 */
export default function ProfileShowcase({ profile, mine }: { profile: PublicProfile; mine: boolean }) {
  const t = useT()
  const [editing, setEditing] = useState(false)
  const show = profile.showcase
  if (!show) return null
  const { commander, deck } = show
  const badges = show.achievements.filter((k) => ACHIEVEMENTS[k])
  if (!commander && !deck && !badges.length && !mine) return null
  return (
    <section
      aria-label={t('Profile showcase')}
      className="relative isolate overflow-hidden rounded-xl border border-gold/40 bg-surface/60 shadow-lg shadow-black/40"
    >
      {commander && (
        <>
          {commander.image && (
            <>
              {/* Na tela larga a arte fica no meio, esfumada dos lados (esticada na largura toda, cortaria o
                  rosto); a cópia borrada atrás dá a cor do resto */}
              <img src={commander.image} alt="" className="absolute inset-0 -z-20 hidden h-full w-full scale-110 object-cover opacity-50 blur-2xl sm:block" />
              <img
                src={commander.image}
                alt=""
                className="absolute inset-0 -z-10 h-full w-full object-cover object-[50%_20%] sm:left-[24%] sm:w-[56%] sm:[mask-image:linear-gradient(to_right,transparent,black_22%,black_78%,transparent)]"
              />
            </>
          )}
          {/* Mais escuro embaixo (celular) ou à esquerda, onde fica o texto */}
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-gradient-to-t from-ink via-ink/75 to-ink/20 sm:bg-gradient-to-r sm:from-ink/90 sm:via-transparent sm:to-ink/60"
          />
        </>
      )}
      {mine && (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-md border border-gold/50 bg-ink/80 px-3 py-1.5 text-xs font-semibold text-gold hover:bg-ink"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden />
          {t('Edit showcase')}
        </button>
      )}
      <div
        className={`flex flex-col gap-5 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-6 ${
          commander ? 'min-h-64 justify-end pt-28 sm:min-h-80 sm:pt-16' : mine ? 'pt-14 sm:pt-14' : ''
        }`}
      >
        {commander ? (
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-[0.25em] text-gold uppercase">{t('Featured commander')}</p>
            <h2 className="font-display text-3xl text-parchment drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] sm:text-4xl">
              {displayName(commander.name)}
            </h2>
            {commander.games > 0 && (
              <p className="text-sm text-parchment/75">
                {t('Played {n} · Won {w}', { n: commander.games, w: commander.wins })}
              </p>
            )}
          </div>
        ) : (
          mine &&
          !deck &&
          !badges.length && (
            <p className="flex items-center gap-2 text-sm text-parchment/65">
              <Sparkles className="h-4 w-4 shrink-0 text-gold" aria-hidden />
              {t('Choose a commander, a deck and up to three achievements to show at the top of your profile.')}
            </p>
          )
        )}
        {(deck || badges.length > 0) && (
          <div className={`flex min-w-0 flex-col gap-2 sm:w-72 sm:shrink-0 ${commander ? '' : 'sm:w-full sm:flex-row sm:flex-wrap'}`}>
            {deck && (
              <Link
                to={deckPath(deck)}
                className="group flex items-center gap-3 rounded-lg border border-parchment/20 bg-ink/80 p-2.5 transition hover:border-gold/60"
              >
                {deck.face_commander?.image_art_crop && (
                  <img src={deck.face_commander.image_art_crop} alt="" className="h-12 w-16 shrink-0 rounded object-cover" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[0.65rem] tracking-wide text-parchment/55 uppercase">{t('Favorite deck')}</p>
                  <p className="truncate text-sm font-semibold group-hover:text-gold">{deck.name}</p>
                  <ColorIdentity colors={deck.color_identity} className="text-xs" />
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-parchment/40 group-hover:text-gold" aria-hidden />
              </Link>
            )}
            {badges.map((key) => {
              const info = ACHIEVEMENTS[key]
              const Icon = info.icon
              const goal = profile.achievements.find((a) => a.key === key)?.goal ?? 1
              return (
                <div
                  key={key}
                  title={info.how(t, goal)}
                  className="flex items-center gap-2.5 rounded-lg border border-gold/40 bg-ink/80 px-2.5 py-1.5"
                >
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gold text-ink">
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0 truncate text-sm font-semibold">{info.name(t)}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>
      {editing && <ShowcaseEditor profile={profile} onClose={() => setEditing(false)} />}
    </section>
  )
}

function ShowcaseEditor({ profile, onClose }: { profile: PublicProfile; onClose: () => void }) {
  const t = useT()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ['my-showcase'], queryFn: api.myShowcase, staleTime: 0, gcTime: 0 })
  // O que mudou aqui; o resto vem do que está salvo
  const [draft, setDraft] = useState<Partial<ShowcaseChoice>>({})
  const save = useMutation({
    mutationFn: api.saveShowcase,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['profile', profile.username.toLowerCase()] })
      onClose()
    },
  })
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const earned = profile.achievements.filter((a) => a.earned && ACHIEVEMENTS[a.key])
  const saved = query.data
  const choice: ShowcaseChoice = {
    commander: saved?.commander ?? '',
    deck: saved?.deck ?? null,
    achievements: saved?.achievements.filter((k) => earned.some((a) => a.key === k)) ?? [],
    ...draft,
  }
  const toggle = (key: AchievementKey) =>
    setDraft((d) => {
      const now = d.achievements ?? choice.achievements
      return { ...d, achievements: now.includes(key) ? now.filter((k) => k !== key) : [...now, key].slice(0, MAX_ACHIEVEMENTS) }
    })
  const full = choice.achievements.length >= MAX_ACHIEVEMENTS
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal
        aria-label={t('Edit showcase')}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-xl border border-gold/40 bg-surface shadow-2xl"
      >
        <h2 className="font-display border-b border-line px-5 py-3 text-2xl text-parchment">{t('Edit showcase')}</h2>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
          {query.isPending && <p className="text-sm text-parchment/60">{t('Loading…')}</p>}
          {query.isError && <p className="text-sm text-red-400">{query.error.message}</p>}
          {saved && (
            <>
              <Field title={t('Featured commander')}>
                <div role="radiogroup" aria-label={t('Featured commander')} className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-4">
                  <Option on={!choice.commander} onClick={() => setDraft((d) => ({ ...d, commander: '' }))}>
                    <span className="grid aspect-[4/3] place-items-center bg-ink">
                      <Sparkles className="h-6 w-6 text-gold" aria-hidden />
                    </span>
                    <span className="block truncate p-1.5 text-xs">{t('Most played (automatic)')}</span>
                  </Option>
                  {saved.options.commanders.map((c) => (
                    <Option key={c.name} on={choice.commander === c.name} onClick={() => setDraft((d) => ({ ...d, commander: c.name }))}>
                      <img src={c.image || undefined} alt="" loading="lazy" className="aspect-[4/3] w-full bg-ink object-cover" />
                      <span className="block truncate p-1.5 text-xs" title={c.name}>
                        {displayName(c.name)}
                      </span>
                    </Option>
                  ))}
                </div>
              </Field>
              <Field title={t('Favorite deck')}>
                {saved.options.decks.length ? (
                  <select
                    value={choice.deck ?? ''}
                    onChange={(e) => setDraft((d) => ({ ...d, deck: e.target.value || null }))}
                    aria-label={t('Favorite deck')}
                    className="w-full rounded-md border border-line bg-ink px-3 py-2 text-sm focus:border-gold focus:outline-none"
                  >
                    <option value="">{t('None')}</option>
                    {saved.options.decks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="text-sm text-parchment/50">{t('You have not built a deck yet.')}</p>
                )}
              </Field>
              <Field title={`${t('Achievements')} (${choice.achievements.length}/${MAX_ACHIEVEMENTS})`}>
                {earned.length ? (
                  <div className="flex flex-wrap gap-2">
                    {earned.map(({ key }) => {
                      const { icon: Icon, name } = ACHIEVEMENTS[key]
                      const on = choice.achievements.includes(key)
                      return (
                        <button
                          key={key}
                          type="button"
                          aria-pressed={on}
                          disabled={!on && full}
                          onClick={() => toggle(key)}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition disabled:opacity-35 ${
                            on ? 'border-gold bg-gold/15 text-gold' : 'border-line text-parchment/75 enabled:hover:border-parchment/40'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" aria-hidden />
                          {name(t)}
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-parchment/50">{t('You have no achievements yet.')}</p>
                )}
              </Field>
            </>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          {save.isError && <p className="mr-auto text-sm text-red-400">{t('Could not save. Try again.')}</p>}
          <button type="button" onClick={onClose} className="rounded-md border border-line px-4 py-2 text-sm hover:bg-parchment/5">
            {t('Cancel')}
          </button>
          <button
            type="button"
            disabled={!saved || save.isPending}
            onClick={() => save.mutate(choice)}
            className="rounded-md btn-ember px-5 py-2 text-sm font-semibold text-ink disabled:opacity-40"
          >
            {save.isPending ? t('Saving…') : t('Save')}
          </button>
        </div>
      </div>
    </div>
  )
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-parchment/80">{title}</h3>
      {children}
    </div>
  )
}

function Option({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={`overflow-hidden rounded-md border-2 text-left transition ${on ? 'border-gold text-gold' : 'border-line hover:border-parchment/40'}`}
    >
      {children}
    </button>
  )
}
