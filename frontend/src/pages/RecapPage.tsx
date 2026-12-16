import '../i18n/ptRecap' // traduções da retrospectiva (carregam junto com esta página)
/*
 * Retrospectiva do ano (/recap e /recap/:ano): a capa com o botão das telas da conta (RecapStories,
 * só para quem entrou) e o site inteiro em números, aberto a todos e sem nome de jogador nenhum.
 * ?play abre as telas direto (vindo do aviso da página inicial, do menu ou do perfil).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, Coins, Dices, Hourglass, Play, Sparkles, Zap, type LucideIcon } from 'lucide-react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { useAuthDialog } from '../components/auth/AuthDialog'
import { PlayStats, SectionHeading } from '../components/launcher/PlayGuide'
import ColorShare from '../components/recap/ColorShare'
import RecapStories from '../components/recap/RecapStories'
import { useTitle } from '../hooks/useTitle'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import { FIRST_RECAP_YEAR, defaultRecapYear, formatDay, monthName, percent } from '../lib/recap'
import { SITE_NAME } from '../lib/site'

type TopItem = { key: string; name: string; art?: string; value: number; detail?: string; href?: string }

/** Lista dos mais jogados: posição, arte, nome, a contagem e uma barra fina proporcional ao primeiro */
function TopList({ title, items, unit }: { title: string; items: TopItem[]; unit: (n: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.value))
  if (!items.length) return null
  return (
    <div className="reveal">
      <h3 className="font-display text-xl font-semibold tracking-wide text-parchment">{title}</h3>
      <ol className="mt-4 space-y-3">
        {items.map((item, i) => {
          const body = (
            <>
              <span className="font-display w-5 shrink-0 text-center text-lg text-gold">{i + 1}</span>
              {item.art ? (
                <img src={item.art} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-md object-cover" />
              ) : (
                <span className="h-11 w-11 shrink-0 rounded-md bg-surface" />
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate font-semibold">{item.name}</span>
                  <span className="shrink-0 text-sm text-parchment/60">{unit(item.value)}</span>
                </span>
                <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-parchment/10">
                  <span className="block h-full rounded-full bg-gold" style={{ width: `${(item.value / max) * 100}%` }} />
                </span>
                {item.detail && <span className="mt-1 block text-xs text-parchment/50">{item.detail}</span>}
              </span>
            </>
          )
          return (
            <li key={item.key} title={`${item.name}: ${unit(item.value)}`}>
              {item.href ? (
                <Link to={item.href} className="flex items-center gap-3 rounded-lg transition hover:text-gold">
                  {body}
                </Link>
              ) : (
                <div className="flex items-center gap-3">{body}</div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function Fact({ icon: Icon, label, value, detail }: { icon: LucideIcon; label: string; value: ReactNode; detail?: string }) {
  return (
    <div className="reveal flex items-center gap-3 rounded-xl border border-parchment/10 bg-surface/60 p-4">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-gold/50 bg-gold/10 text-gold">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-col-reverse">
        <dt className="text-[0.7rem] font-semibold tracking-[0.18em] text-parchment/55 uppercase">
          {label}
          {detail && <span className="block font-normal tracking-normal normal-case text-parchment/45">{detail}</span>}
        </dt>
        <dd className="font-display truncate text-2xl font-bold text-parchment">{value}</dd>
      </div>
    </div>
  )
}

export default function RecapPage() {
  const { t, locale } = useI18n()
  const { user } = useAuth()
  const { openAuth } = useAuthDialog()
  const params = useParams()
  const year = params.year ? Number(params.year) : defaultRecapYear()
  const thisYear = new Date().getFullYear()
  const valid = Number.isInteger(year) && year >= FIRST_RECAP_YEAR && year <= thisYear
  useTitle(valid ? t('{year} in review', { year }) : null)

  // ?play: abre as telas (sem conta, pede para entrar e abre depois)
  const [search, setSearch] = useSearchParams()
  const [open, setOpen] = useState(() => valid && search.has('play') && !!user)
  const start = useCallback(
    () => (user ? setOpen(true) : openAuth('login', { onClose: (ok) => ok && setOpen(true) })),
    [user, openAuth],
  )
  useEffect(() => {
    if (!search.has('play')) return
    setSearch({}, { replace: true })
    if (valid && !user) start()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const siteNumbers = useCallback(() => {
    setOpen(false)
    requestAnimationFrame(() => document.getElementById('site-numbers')?.scrollIntoView({ behavior: 'smooth' }))
  }, [])

  const site = useQuery({
    queryKey: ['recap', year, 'site'],
    queryFn: () => api.siteRecap(year),
    enabled: valid,
    staleTime: 10 * 60_000,
  })
  const d = site.data
  // Vindo de /recap#site-numbers: a seção só existe depois que os números chegam
  const { hash } = useLocation()
  useEffect(() => {
    if (site.isSuccess && hash === '#site-numbers') document.getElementById('site-numbers')?.scrollIntoView({ behavior: 'smooth' })
  }, [site.isSuccess, hash])
  const n = (v: number) => v.toLocaleString(locale)
  const pl = (v: number, one: string, many: string) => (v === 1 ? one : many)
  const until = d?.until ?? (year === thisYear ? new Date().toISOString().slice(0, 10) : null)
  const years = Array.from({ length: thisYear - FIRST_RECAP_YEAR + 1 }, (_, i) => FIRST_RECAP_YEAR + i)

  if (!valid) {
    return (
      <section className="mx-auto max-w-xl space-y-4 px-5 pt-32 pb-20 text-center">
        <h1 className="font-epic text-3xl text-parchment">{t('There is no recap for this year')}</h1>
        <p className="text-parchment/65">{t('The recap starts in {year}, the year {site} opened.', { year: FIRST_RECAP_YEAR, site: SITE_NAME })}</p>
        <Link to="/recap" className="inline-block rounded-full border border-gold/60 px-5 py-2 text-sm font-semibold text-gold hover:bg-gold/10">
          {t('See the latest recap')}
        </Link>
      </section>
    )
  }

  const art = d?.commanders[0]?.art || d?.precons[0]?.art
  return (
    <div className="pb-20">
      {/* Capa */}
      <section className="relative isolate overflow-hidden border-b border-parchment/10">
        {art && (
          <img
            src={art}
            alt=""
            aria-hidden
            className="absolute inset-y-0 right-0 -z-10 h-full w-full object-cover opacity-45 [mask-image:linear-gradient(to_left,black_25%,transparent_85%)] lg:w-2/3"
          />
        )}
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(70%_90%_at_15%_40%,rgb(var(--gold-rgb)/0.18),transparent_70%)]" />
        <div className="mx-auto max-w-[1200px] px-5 pt-32 pb-16 sm:px-8 lg:px-16">
          <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.35em] text-gold uppercase">
            <Sparkles className="h-4 w-4" aria-hidden />
            {SITE_NAME}
          </p>
          <h1 className="font-epic mt-4 text-[clamp(1.6rem,8vw,2.6rem)] sm:text-[clamp(2.6rem,6vw,5rem)] leading-[1.02] font-semibold text-parchment uppercase">
            {t('{year} in review', { year })}
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-parchment/75">
            {t('Your year at the table in screens to post: games, commander, card of the year, colors, rivals and luck with the dice.')}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              onClick={start}
              className="inline-flex items-center gap-2 rounded-full bg-gold px-6 py-3 font-semibold text-ink shadow-lg shadow-gold/20 transition hover:brightness-110"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden />
              {user ? t('See my recap') : t('Sign in to see yours')}
            </button>
            <a href="#site-numbers" className="rounded-full border border-parchment/30 px-5 py-3 text-sm font-semibold text-parchment transition hover:border-gold hover:text-gold">
              {t('{site} in numbers', { site: SITE_NAME })}
            </a>
          </div>
          <p className="mt-5 max-w-xl text-xs leading-relaxed text-parchment/50">
            {t('Only you see yours. In the images to post, other players appear by name only if they allowed it.')}
          </p>
          {years.length > 1 && (
            <nav aria-label={t('Years')} className="mt-6 flex flex-wrap gap-2">
              {years.map((y) => (
                <Link
                  key={y}
                  to={`/recap/${y}`}
                  aria-current={y === year ? 'page' : undefined}
                  className={`rounded-full border px-3 py-1 text-sm transition ${
                    y === year ? 'border-gold bg-gold/15 text-gold' : 'border-parchment/20 text-parchment/70 hover:border-gold/60'
                  }`}
                >
                  {y}
                </Link>
              ))}
            </nav>
          )}
        </div>
      </section>

      {/* O site inteiro no ano */}
      <div className="mx-auto mt-16 max-w-[1200px] space-y-12 px-5 sm:px-8 lg:px-16">
        <section aria-labelledby="site-numbers" className="space-y-10">
          <SectionHeading
            id="site-numbers"
            eyebrow={t('Everyone together')}
            title={t('{site} in numbers', { site: SITE_NAME })}
            note={until ? t('Up to {date}. The numbers keep changing until the year ends.', { date: formatDay(until, locale) }) : undefined}
          />
          {site.isPending ? (
            <div className="h-48 animate-pulse rounded-xl border border-line bg-surface" />
          ) : site.isError || !d ? (
            <p className="rounded-lg border border-line bg-surface p-4 text-sm text-parchment/70">
              {t('Could not load the numbers.')}{' '}
              <button onClick={() => site.refetch()} className="text-gold underline">
                {t('Try again')}
              </button>
            </p>
          ) : d.games === 0 ? (
            <p className="rounded-xl border border-dashed border-line p-10 text-center text-sm text-parchment/60">
              {t('No finished games in {year} yet', { year })}
            </p>
          ) : (
            <>
              <div className="[&>dl+dl]:border-t-0">
                <PlayStats
                  items={[
                    [t('Games'), d.games],
                    [t('Players'), d.players],
                    [t('Hours at the table'), Math.round(d.seconds / 3600)],
                    [t('New accounts'), d.new_players],
                  ]}
                />
                <PlayStats
                  items={[
                    [t('Cards played'), d.cards.played],
                    [t('Decks built'), d.decks_built],
                    [t('Tournaments'), d.tournaments],
                    [t('Dice rolled'), d.dice.rolls],
                  ]}
                />
              </div>
              <div className="grid gap-12 lg:grid-cols-2">
                <TopList
                  title={t('Most played commanders')}
                  items={d.commanders.map((c) => ({
                    key: c.name,
                    name: c.name,
                    art: c.art,
                    value: c.games,
                    detail: t('{p}% wins', { p: percent(c.wins, c.games) }),
                  }))}
                  unit={(v) => pl(v, t('1 game'), t('{n} games', { n: n(v) }))}
                />
                <TopList
                  title={t('Most played precons')}
                  items={d.precons.map((p) => ({
                    key: p.slug,
                    name: p.name,
                    art: p.art,
                    value: p.games,
                    href: `/deck/${p.slug}`,
                    detail: t('{p}% wins', { p: percent(p.wins, p.games) }),
                  }))}
                  unit={(v) => pl(v, t('1 game'), t('{n} games', { n: n(v) }))}
                />
              </div>
              <div className="grid gap-12 lg:grid-cols-2">
                <div className="reveal">
                  <h3 className="font-display text-xl font-semibold tracking-wide text-parchment">{t('Colors at the table')}</h3>
                  <p className="mt-1 text-xs text-parchment/50">{t('Each deck played counts once for each of its colors.')}</p>
                  <ColorShare
                    className="mt-4"
                    colors={d.colors}
                    unit={(v) => pl(v, t('1 deck played'), t('{n} decks played', { n: n(v) }))}
                  />
                </div>
                <TopList
                  title={t('Most played cards')}
                  items={d.cards.top.map((c) => ({ key: c.name, name: c.name, art: c.art, value: c.times }))}
                  unit={(v) => pl(v, t('1 time'), t('{n} times', { n: n(v) }))}
                />
              </div>
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {d.longest_game != null && <Fact icon={Hourglass} label={t('Longest game')} value={t('{n} turns', { n: d.longest_game })} />}
                {d.fastest_win != null && <Fact icon={Zap} label={t('Fastest win')} value={t('turn {n}', { n: d.fastest_win })} />}
                {d.busiest_month && (
                  <Fact
                    icon={CalendarDays}
                    label={t('Busiest month')}
                    value={<span className="capitalize">{monthName(d.busiest_month.month, locale)}</span>}
                    detail={pl(d.busiest_month.games, t('1 game'), t('{n} games', { n: n(d.busiest_month.games) }))}
                  />
                )}
                {d.dice.d20 > 0 && (
                  <Fact
                    icon={Dices}
                    label={t('Natural 20s')}
                    value={n(d.dice.nat20)}
                    detail={pl(d.dice.d20, t('in 1 d20 roll'), t('in {n} d20 rolls', { n: n(d.dice.d20) }))}
                  />
                )}
                {d.dice.coins > 0 && (
                  <Fact
                    icon={Coins}
                    label={t('Coin flips')}
                    value={n(d.dice.coins)}
                    detail={t('{p}% heads', { p: percent(d.dice.heads, d.dice.coins) })}
                  />
                )}
              </dl>
              <p className="text-xs text-parchment/45">
                {t('Cards, dice and coins count the games played on the virtual table. No player names on this page.')}
              </p>
            </>
          )}
        </section>
      </div>
      {open && <RecapStories year={year} onClose={() => setOpen(false)} onSiteNumbers={siteNumbers} />}
    </div>
  )
}
