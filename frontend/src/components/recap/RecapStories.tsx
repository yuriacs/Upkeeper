/*
 * Retrospectiva do ano em telas no estilo stories (Instagram, Spotify Wrapped): barras de progresso
 * em cima, toque à direita avança e à esquerda volta, segurar pausa, setas e Esc no teclado. Cada
 * tela com números tem a sua imagem 1080×1920 para postar (recapImage.ts). Nas imagens, quem não
 * autorizou o nome nas redes aparece como "Alguém", sem foto.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Flame,
  Handshake,
  HeartPulse,
  Hourglass,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Skull,
  Target,
  Timer,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { ACHIEVEMENTS, achievementName } from '../../lib/achievements'
import { api } from '../../lib/api'
import { COLOR_NAMES } from '../../lib/colors'
import { useI18n } from '../../lib/i18n'
import {
  COLOR_ORDER,
  MANA_HEX,
  formatDay,
  hoursOf,
  identityName,
  monthName,
  percent,
  type Recap,
  type RecapCard,
  type RecapPerson,
} from '../../lib/recap'
import { SITE_NAME } from '../../lib/site'
import { DiscordShareButton } from '../DiscordButtons'
import { ColorIdentity } from '../Mana'
import ColorShare from './ColorShare'
import { renderStory, type StoryImage } from './recapImage'

type T = (text: string, vars?: Record<string, string | number>) => string

type Slide = {
  key: string
  accent: string // brilho do fundo
  art?: string // arte de fundo
  body: ReactNode
  image?: StoryImage // a imagem para postar (sem: a tela não tem botão de compartilhar)
  preload?: string[]
  ms?: number
}

const SLIDE_MS = 8000
const GOLD_GLOW = '#7a5a14'

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Singular ou plural (as duas formas passam pelo t() de quem chama, para o check-i18n achar) */
const pl = (n: number, one: string, many: string) => (n === 1 ? one : many)

function CountUp({ value }: { value: number }) {
  const { locale } = useI18n()
  const [shown, setShown] = useState(() => (reducedMotion() ? value : 0))
  useEffect(() => {
    if (reducedMotion() || value <= 0) return
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / 1100)
      setShown(Math.round(value * (1 - (1 - p) ** 3)))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <>{shown.toLocaleString(locale)}</>
}

/** Entra subindo, um depois do outro (--i); as="li" dentro de listas */
function Rise({ i = 0, as: Tag = 'div', className = '', children }: { i?: number; as?: 'div' | 'li'; className?: string; children: ReactNode }) {
  return (
    <Tag className={`recap-rise ${className}`} style={{ '--i': i } as CSSProperties}>
      {children}
    </Tag>
  )
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-xs font-semibold tracking-[0.3em] text-gold uppercase">{children}</p>
}

function Big({ children }: { children: ReactNode }) {
  return <p className="font-display text-[clamp(5rem,26vw,9rem)] leading-[0.9] font-bold text-gold">{children}</p>
}

function Avatar({ src, name, className = 'h-16 w-16 text-2xl', frame = false }: { src: string | null; name: string; className?: string; frame?: boolean }) {
  return (
    <span className={`inline-block shrink-0 rounded-full ${frame ? 'founder-frame' : ''}`}>
      {src ? (
        <img src={src} alt="" draggable={false} className={`${className} rounded-full object-cover ring-2 ring-gold/60`} />
      ) : (
        <span className={`${className} font-display grid place-items-center rounded-full bg-surface font-bold text-gold ring-2 ring-gold/60`}>
          {(name.trim()[0] ?? '?').toUpperCase()}
        </span>
      )}
    </span>
  )
}

function CardImage({ card, className = '' }: { card: RecapCard; className?: string }) {
  return card.image ? (
    <img
      src={card.image}
      alt={card.name}
      draggable={false}
      className={`recap-card aspect-[488/680] w-full rounded-[4.75%] object-cover shadow-2xl shadow-black/80 ${className}`}
    />
  ) : (
    <div className={`font-display grid aspect-[488/680] w-full place-items-center rounded-[4.75%] border border-gold/40 bg-surface p-4 text-center text-2xl ${className}`}>
      {card.name}
    </div>
  )
}

/** Número com rótulo embaixo (dt antes de dd, invertidos na tela) */
function Tile({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="flex flex-col-reverse items-center gap-0.5 rounded-xl border border-parchment/10 bg-black/35 px-2 py-3 text-center backdrop-blur-sm">
      <dt className="text-[0.7rem] leading-tight text-parchment/65">{label}</dt>
      <dd className="font-display text-3xl leading-none font-bold text-parchment">{value}</dd>
    </div>
  )
}

function Row({ icon: Icon, label, value, detail }: { icon: LucideIcon; label: string; value: string; detail?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-parchment/10 bg-black/35 px-3 py-2.5 text-left backdrop-blur-sm">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-gold/50 bg-gold/10 text-gold">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-[0.65rem] font-semibold tracking-[0.18em] text-gold/90 uppercase">{label}</span>
        <span className="font-display block text-2xl leading-tight text-balance font-bold text-parchment">{value}</span>
        {detail && <span className="block truncate text-xs text-parchment/60">{detail}</span>}
      </span>
    </div>
  )
}

function minutesText(t: T, minutes: number): string {
  return minutes >= 60 ? t('{h} h {m} min', { h: Math.floor(minutes / 60), m: minutes % 60 }) : t('{m} min', { m: minutes })
}

/** As telas da retrospectiva (as sem números ficam de fora) */
function buildSlides(r: Recap, t: T, locale: string, actions: { replay: () => void; siteNumbers: () => void }): Slide[] {
  const n = (v: number) => v.toLocaleString(locale)
  const kicker = t('{year} in review', { year: r.year })
  const footer = r.user.username
  const base = { kicker, footer }
  const top = r.commanders[0]
  const topCard = r.cards.top[0]
  const hours = hoursOf(r.seconds)
  const hoursLine =
    r.seconds <= 0
      ? ''
      : hours.unit === 'hours'
        ? pl(hours.value, t('1 hour on the virtual table'), t('{n} hours on the virtual table', { n: n(hours.value) }))
        : pl(hours.value, t('1 minute on the virtual table'), t('{n} minutes on the virtual table', { n: n(hours.value) }))
  const rate = Math.round(r.win_rate * 100)
  const winsLine = pl(r.wins, t('1 win ({p}%)', { p: rate }), t('{n} wins ({p}%)', { n: n(r.wins), p: rate }))
  const gamesLabel = pl(r.games, t('game finished'), t('games finished'))
  const slides: Slide[] = []

  // Abertura
  slides.push({
    key: 'intro',
    accent: GOLD_GLOW,
    art: top?.art,
    ms: 5500,
    preload: [top?.art, top?.image].filter((s): s is string => !!s),
    body: (
      <div className="my-auto flex flex-col items-center gap-5 text-center">
        <Rise>
          <Avatar src={r.user.avatar} name={r.user.username} className="h-24 w-24 text-4xl" frame={!!r.user.frame} />
        </Rise>
        <Rise i={1}>
          <Eyebrow>{kicker}</Eyebrow>
          <h2 className="font-epic mt-3 text-4xl leading-tight font-semibold text-parchment">
            {r.games ? t('Your year at the table') : t('Your year is just starting')}
          </h2>
          <p className="mt-2 text-parchment/75">{r.user.username}</p>
        </Rise>
        {r.until && (
          <Rise i={2}>
            <p className="max-w-xs text-sm text-parchment/60">
              {t('Up to {date}. The numbers keep changing until the year ends.', { date: formatDay(r.until, locale) })}
            </p>
          </Rise>
        )}
        <Rise i={3}>
          <p className="recap-hint flex items-center gap-1 text-xs tracking-[0.2em] text-parchment/55 uppercase">
            {t('Tap to continue')} <ChevronRight className="h-4 w-4" aria-hidden />
          </p>
        </Rise>
      </div>
    ),
  })

  if (!r.games) {
    slides.push({
      key: 'empty',
      accent: GOLD_GLOW,
      body: (
        <div className="my-auto flex flex-col items-center gap-5 text-center">
          <Rise>
            <Eyebrow>{kicker}</Eyebrow>
            <h2 className="font-display mt-3 text-4xl leading-tight font-bold">{t('No finished games in {year} yet', { year: r.year })}</h2>
          </Rise>
          <Rise i={1}>
            <p className="max-w-xs text-parchment/70">{t('Your recap fills in as you play. Open a table and come back later.')}</p>
          </Rise>
          <Rise i={2} className="flex flex-wrap justify-center gap-2">
            <Link to="/?nova" className="rounded-full bg-gold px-5 py-2.5 text-sm font-semibold text-ink">
              {t('Open a table')}
            </Link>
            <button onClick={actions.siteNumbers} className="rounded-full border border-parchment/30 px-5 py-2.5 text-sm">
              {t('{site} in numbers', { site: SITE_NAME })}
            </button>
          </Rise>
        </div>
      ),
    })
    return slides
  }

  // Partidas
  const tiles: [string, string][] = [
    [n(r.wins), `${pl(r.wins, t('win'), t('wins'))} · ${rate}%`],
    [n(r.days), pl(r.days, t('day at the table'), t('days at the table'))],
  ]
  if (r.seconds > 0)
    tiles.push([
      n(hours.value),
      hours.unit === 'hours'
        ? pl(hours.value, t('hour on the virtual table'), t('hours on the virtual table'))
        : pl(hours.value, t('minute on the virtual table'), t('minutes on the virtual table')),
    ])
  tiles.push([n(r.opponents), pl(r.opponents, t('different opponent'), t('different opponents'))])
  const month = r.busiest_month
  const monthLine = month
    ? pl(
        month.games,
        t('Busiest month: {month}, with 1 game', { month: monthName(month.month, locale) }),
        t('Busiest month: {month}, with {n} games', { month: monthName(month.month, locale), n: n(month.games) }),
      )
    : ''
  slides.push({
    key: 'games',
    accent: '#8a5a12',
    preload: [top?.image].filter((s): s is string => !!s),
    body: (
      <div className="my-auto flex flex-col items-center gap-5 text-center">
        <Rise>
          <Eyebrow>{t('Your year in games')}</Eyebrow>
        </Rise>
        <Rise i={1}>
          <Big>
            <CountUp value={r.games} />
          </Big>
          <p className="font-display text-2xl font-semibold text-parchment">{gamesLabel}</p>
        </Rise>
        <Rise i={2} className="w-full">
          <dl className="grid grid-cols-2 gap-2">
            {tiles.map(([value, label]) => (
              <Tile key={label} value={value} label={label} />
            ))}
          </dl>
        </Rise>
        <Rise i={3} className="space-y-1 text-sm text-parchment/65">
          {r.first_game && <p>{t('First game of the year: {date}', { date: formatDay(r.first_game, locale) })}</p>}
          {monthLine && <p>{monthLine}</p>}
        </Rise>
      </div>
    ),
    image: {
      ...base,
      accent: '#8a5a12',
      eyebrow: t('Your year in games'),
      big: n(r.games),
      bigLabel: gamesLabel,
      lines: [
        winsLine,
        hoursLine,
        pl(r.days, t('1 day at the table'), t('{n} days at the table', { n: n(r.days) })),
        pl(r.opponents, t('1 different opponent'), t('{n} different opponents', { n: n(r.opponents) })),
      ].filter(Boolean),
    },
  })

  // Comandante do ano
  if (top) {
    const accent = MANA_HEX[(top.colors || 'C')[0]] ?? GOLD_GLOW
    const record = `${pl(top.games, t('1 game'), t('{n} games', { n: n(top.games) }))} · ${pl(top.wins, t('1 win'), t('{n} wins', { n: n(top.wins) }))}`
    slides.push({
      key: 'commander',
      accent,
      art: top.art,
      preload: [topCard?.image, topCard?.art].filter((s): s is string => !!s),
      body: (
        <div className="my-auto flex flex-col items-center gap-4 text-center">
          <Rise>
            <Eyebrow>{t('Commander of the year')}</Eyebrow>
          </Rise>
          <Rise i={1} className="w-[min(14rem,58%,32dvh)]">
            <CardImage card={top} />
          </Rise>
          <Rise i={2}>
            <h2 className="font-display text-3xl leading-tight font-bold">{top.name}</h2>
            <p className="text-parchment/75">{record}</p>
          </Rise>
          {r.commanders.length > 1 && (
            <Rise i={3} className="w-full">
              <ul className="flex flex-col items-center gap-1.5">
                {r.commanders.slice(1).map((c) => (
                  <li key={c.name} className="flex max-w-full items-center gap-2 rounded-full bg-black/45 py-1 pr-3 pl-1 text-sm backdrop-blur-sm">
                    {c.art && <img src={c.art} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />}
                    <span className="truncate">{c.name}</span>
                    <span className="shrink-0 text-parchment/55">{pl(c.games, t('1 game'), t('{n} games', { n: n(c.games) }))}</span>
                  </li>
                ))}
              </ul>
            </Rise>
          )}
          <Rise i={4} className="space-y-0.5 text-xs text-parchment/60">
            {r.commander_count > 1 && <p>{t('{n} different commanders this year', { n: n(r.commander_count) })}</p>}
            {r.commander_casts > 0 && (
              <p>{pl(r.commander_casts, t('You cast your commander once'), t('You cast your commander {n} times', { n: n(r.commander_casts) }))}</p>
            )}
          </Rise>
        </div>
      ),
      image: {
        ...base,
        accent,
        eyebrow: t('Commander of the year'),
        card: top.image,
        cardName: top.name,
        title: top.name,
        lines: [record, r.commander_count > 1 ? t('{n} different commanders this year', { n: n(r.commander_count) }) : ''].filter(Boolean),
      },
    })
  }

  // Carta do ano
  if (topCard) {
    const times = pl(topCard.times, t('played once'), t('played {n} times', { n: n(topCard.times) }))
    const totals = t('{n} cards played, {d} different', { n: n(r.cards.played), d: n(r.cards.distinct) })
    const tokens = r.tokens ? pl(r.tokens, t('1 token created'), t('{n} tokens created', { n: n(r.tokens) })) : ''
    slides.push({
      key: 'card',
      accent: '#3d3a8a',
      art: topCard.art,
      body: (
        <div className="my-auto flex flex-col items-center gap-4 text-center">
          <Rise>
            <Eyebrow>{t('Card of the year')}</Eyebrow>
          </Rise>
          <Rise i={1} className="w-[min(14rem,58%,32dvh)]">
            <CardImage card={topCard} />
          </Rise>
          <Rise i={2}>
            <h2 className="font-display text-3xl leading-tight font-bold">{topCard.name}</h2>
            <p className="text-parchment/75">{times}</p>
          </Rise>
          {r.cards.top.length > 1 && (
            <Rise i={3}>
              <ol className="flex flex-col items-center gap-1 text-sm">
                {r.cards.top.slice(1).map((c, i) => (
                  <li key={c.name} className="flex max-w-full items-center gap-2">
                    <span className="font-display text-gold">{i + 2}</span>
                    <span className="truncate">{c.name}</span>
                    <span className="shrink-0 text-parchment/55">×{n(c.times)}</span>
                  </li>
                ))}
              </ol>
            </Rise>
          )}
          <Rise i={4} className="space-y-0.5 text-xs text-parchment/60">
            <p>{totals}</p>
            {tokens && <p>{tokens}</p>}
            <p className="text-parchment/45">{t('Spells and permanents you put on the virtual table, lands not included.')}</p>
          </Rise>
        </div>
      ),
      image: {
        ...base,
        accent: '#3d3a8a',
        eyebrow: t('Card of the year'),
        card: topCard.image,
        cardName: topCard.name,
        title: topCard.name,
        lines: [times, totals],
      },
    })
  }

  // Cores
  if (r.identity) {
    const name = identityName(r.identity, t)
    const accent = MANA_HEX[r.identity[0]] ?? GOLD_GLOW
    const unit = (v: number) => pl(v, t('1 game'), t('{n} games', { n: n(v) }))
    slides.push({
      key: 'colors',
      accent,
      body: (
        <div className="my-auto flex w-full flex-col items-center gap-5 text-center">
          <Rise>
            <Eyebrow>{t('Your colors')}</Eyebrow>
          </Rise>
          <Rise i={1}>
            <ColorIdentity colors={r.identity === 'C' ? '' : r.identity} className="text-3xl" />
            <h2 className="font-display mt-2 text-6xl leading-none font-bold">{name}</h2>
            <p className="mt-2 text-sm text-parchment/70">{t('The color identity you played the most')}</p>
          </Rise>
          <Rise i={2} className="w-full text-left">
            <ColorShare colors={r.colors} unit={unit} />
          </Rise>
          <Rise i={3}>
            <p className="text-xs text-parchment/50">{t('A game counts once for each color of the deck you played.')}</p>
          </Rise>
        </div>
      ),
      image: {
        ...base,
        accent,
        eyebrow: t('Your colors'),
        title: name,
        colors: COLOR_ORDER.filter((c) => r.colors[c]).map((c) => ({
          key: c,
          value: r.colors[c],
          label: t(COLOR_NAMES[c] ?? c),
          detail: unit(r.colors[c]),
        })),
      },
    })
  }

  // Pessoas
  const people: { key: string; icon: LucideIcon; label: string; person: RecapPerson; detail: string }[] = []
  if (r.partner)
    people.push({
      key: 'partner',
      icon: Handshake,
      label: t('Table partner'),
      person: r.partner,
      detail: pl(r.partner.games, t('1 game together'), t('{n} games together', { n: n(r.partner.games) })),
    })
  if (r.nemesis)
    people.push({
      key: 'nemesis',
      icon: Skull,
      label: t('Nemesis'),
      person: r.nemesis,
      detail: pl(r.nemesis.games, t('beat you once'), t('beat you {n} times', { n: n(r.nemesis.games) })),
    })
  if (r.victim)
    people.push({
      key: 'victim',
      icon: Target,
      label: t('Favorite victim'),
      person: r.victim,
      detail: pl(r.victim.games, t('you beat them once'), t('you beat them {n} times', { n: n(r.victim.games) })),
    })
  if (people.length) {
    slides.push({
      key: 'people',
      accent: '#5b3a8a',
      preload: people.map((p) => p.person.avatar).filter((s): s is string => !!s),
      body: (
        <div className="my-auto flex w-full flex-col items-center gap-4 text-center">
          <Rise>
            <Eyebrow>{t('Your people')}</Eyebrow>
            <h2 className="font-display mt-2 text-4xl leading-tight font-bold">{t('Who shared the table with you')}</h2>
          </Rise>
          <ul className="w-full space-y-2.5">
            {people.map((p, i) => (
              <Rise key={p.key} as="li" i={i + 1}>
                <Link
                  to={`/u/${encodeURIComponent(p.person.username)}`}
                  className="flex items-center gap-3 rounded-xl border border-parchment/10 bg-black/40 p-3 text-left backdrop-blur-sm transition hover:border-gold/50"
                >
                  <Avatar src={p.person.avatar} name={p.person.username} className="h-14 w-14 text-xl" />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-[0.65rem] font-semibold tracking-[0.18em] text-gold uppercase">
                      <p.icon className="h-3.5 w-3.5" aria-hidden />
                      {p.label}
                    </span>
                    <span className="font-display block truncate text-2xl leading-tight font-bold">{p.person.username}</span>
                    <span className="block text-xs text-parchment/65">{p.detail}</span>
                  </span>
                </Link>
              </Rise>
            ))}
          </ul>
          <Rise i={4}>
            <p className="max-w-xs text-xs text-parchment/50">{t('In the image to post, only people who allowed it appear by name.')}</p>
          </Rise>
        </div>
      ),
      image: {
        ...base,
        accent: '#5b3a8a',
        eyebrow: t('Your people'),
        title: t('Who shared the table with you'),
        people: people.map((p) => ({
          label: p.label,
          name: p.person.public ? p.person.username : t('Someone'),
          avatar: p.person.public ? p.person.avatar : null,
          detail: p.detail,
        })),
      },
    })
  }

  // Recordes
  const records: { key: string; icon: LucideIcon; label: string; value: string; detail?: string }[] = []
  if (r.fastest_win)
    records.push({
      key: 'fast',
      icon: Zap,
      label: t('Fastest win'),
      value: t('turn {n}', { n: r.fastest_win.turns }),
      detail: [r.fastest_win.commander?.name, formatDay(r.fastest_win.date, locale)].filter(Boolean).join(' · '),
    })
  if (r.comeback)
    records.push({
      key: 'comeback',
      icon: HeartPulse,
      label: t('Comeback of the year'),
      value: t('down to {n} life, and won', { n: r.comeback.life }),
      detail: [r.comeback.commander?.name, formatDay(r.comeback.date, locale)].filter(Boolean).join(' · '),
    })
  if (r.longest_game)
    records.push({
      key: 'long',
      icon: Hourglass,
      label: t('Longest game'),
      value: t('{n} turns', { n: r.longest_game.turns }),
      detail: formatDay(r.longest_game.date, locale),
    })
  if (r.longest_minutes)
    records.push({
      key: 'time',
      icon: Timer,
      label: t('Longest time in one game'),
      value: minutesText(t, r.longest_minutes.minutes),
      detail: formatDay(r.longest_minutes.date, locale),
    })
  if (r.streak >= 2)
    records.push({ key: 'streak', icon: Flame, label: t('Best winning streak'), value: t('{n} wins in a row', { n: r.streak }) })
  if (records.length) {
    slides.push({
      key: 'records',
      accent: '#8a2f1d',
      body: (
        <div className="my-auto flex w-full flex-col items-center gap-4 text-center">
          <Rise>
            <Eyebrow>{t('Records')}</Eyebrow>
            <h2 className="font-display mt-2 text-4xl leading-tight font-bold">{t('Your best moments')}</h2>
          </Rise>
          <ul className="w-full space-y-2">
            {records.map((x, i) => (
              <Rise key={x.key} as="li" i={i + 1}>
                <Row icon={x.icon} label={x.label} value={x.value} detail={x.detail} />
              </Rise>
            ))}
          </ul>
        </div>
      ),
      image: {
        ...base,
        accent: '#8a2f1d',
        eyebrow: t('Records'),
        title: t('Your best moments'),
        lines: records.map((x) => `${x.label}: ${x.value}`),
      },
    })
  }

  // Sorte nos dados
  const d = r.dice
  if (d.rolls + d.coins > 0) {
    const chance = d.d20 ? d.nat20 / d.d20 : 0
    const verdict =
      d.d20 < 10
        ? ''
        : chance >= 0.075
          ? t('Lucky: above the expected 5%')
          : chance <= 0.025
            ? t('The dice owe you one: below the expected 5%')
            : t('Right around the expected 5%')
    const big = d.d20 ? d.nat20 : d.rolls
    const bigLabel = d.d20 ? pl(d.nat20, t('natural 20'), t('natural 20s')) : pl(d.rolls, t('die rolled'), t('dice rolled'))
    const lines = [
      d.d20 ? pl(d.d20, t('in 1 d20 roll'), t('in {n} d20 rolls', { n: n(d.d20) })) : '',
      d.d20 && d.rolls > d.d20 ? t('{n} dice rolled in all', { n: n(d.rolls) }) : '',
      d.nat1 ? pl(d.nat1, t('Rolled a 1 on the d20 once'), t('Rolled a 1 on the d20 {n} times', { n: n(d.nat1) })) : '',
      d.coins
        ? `${pl(d.coins, t('1 coin flip'), t('{n} coin flips', { n: n(d.coins) }))} · ${t('{p}% heads', { p: percent(d.heads, d.coins) })}`
        : '',
    ].filter(Boolean)
    slides.push({
      key: 'dice',
      accent: '#1d5a8a',
      body: (
        <div className="my-auto flex flex-col items-center gap-4 text-center">
          <Rise>
            <Eyebrow>{t('Luck')}</Eyebrow>
          </Rise>
          <Rise i={1}>
            <Big>
              <CountUp value={big} />
            </Big>
            <p className="font-display text-2xl font-semibold">{bigLabel}</p>
          </Rise>
          {verdict && (
            <Rise i={2}>
              <p className="rounded-full border border-gold/50 bg-black/40 px-4 py-1.5 text-sm text-gold">{verdict}</p>
            </Rise>
          )}
          <Rise i={3} className="space-y-1 text-parchment/75">
            {lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
          </Rise>
        </div>
      ),
      image: { ...base, accent: '#1d5a8a', eyebrow: t('Luck'), big: n(big), bigLabel, lines: [verdict, ...lines].filter(Boolean) },
    })
  }

  // Também neste ano: conquistas, torneios, decks e amigos
  const earned = r.achievements.filter((k) => k in ACHIEVEMENTS) as (keyof typeof ACHIEVEMENTS)[]
  const extras: [string, string][] = []
  if (r.tournaments.played)
    extras.push([
      n(r.tournaments.played),
      `${pl(r.tournaments.played, t('tournament'), t('tournaments'))}${r.tournaments.won ? ` · ${pl(r.tournaments.won, t('1 title'), t('{n} titles', { n: n(r.tournaments.won) }))}` : ''}`,
    ])
  if (r.decks_built) extras.push([n(r.decks_built), pl(r.decks_built, t('deck built'), t('decks built'))])
  if (r.friends) extras.push([n(r.friends), pl(r.friends, t('new friend'), t('new friends'))])
  if (earned.length || extras.length) {
    const achLine = earned.length
      ? pl(earned.length, t('1 achievement unlocked'), t('{n} achievements unlocked', { n: n(earned.length) }))
      : ''
    slides.push({
      key: 'more',
      accent: '#2f6b3f',
      body: (
        <div className="my-auto flex w-full flex-col items-center gap-5 text-center">
          <Rise>
            <Eyebrow>{t('Also this year')}</Eyebrow>
            {achLine && <h2 className="font-display mt-2 text-4xl leading-tight font-bold">{achLine}</h2>}
          </Rise>
          {earned.length > 0 && (
            <Rise i={1} className="w-full">
              <ul className="grid grid-cols-3 gap-3">
                {earned.slice(0, 6).map((k) => {
                  const Icon = ACHIEVEMENTS[k].icon
                  return (
                    <li key={k} className="flex flex-col items-center gap-1.5">
                      <span className="grid h-12 w-12 place-items-center rounded-full border border-gold/60 bg-gold/10 text-gold shadow-[0_0_18px_rgb(var(--gold-rgb)/0.25)]">
                        <Icon className="h-6 w-6" aria-hidden />
                      </span>
                      <span className="text-xs leading-tight text-parchment/80">{achievementName(t, k)}</span>
                    </li>
                  )
                })}
              </ul>
              {earned.length > 6 && <p className="mt-2 text-xs text-parchment/55">{t('and {n} more', { n: earned.length - 6 })}</p>}
            </Rise>
          )}
          {extras.length > 0 && (
            <Rise i={2} className="w-full">
              <dl className={`grid gap-2 ${extras.length === 1 ? 'grid-cols-1' : extras.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                {extras.map(([value, label]) => (
                  <Tile key={label} value={value} label={label} />
                ))}
              </dl>
            </Rise>
          )}
        </div>
      ),
      image: {
        ...base,
        accent: '#2f6b3f',
        eyebrow: t('Also this year'),
        title: achLine || undefined,
        lines: [...earned.slice(0, 4).map((k) => achievementName(t, k)), ...extras.map(([v, l]) => `${v} ${l}`)],
      },
    })
  }

  // Resumo
  const summaryRows: [string, ReactNode][] = []
  if (top) summaryRows.push([t('Commander'), top.name])
  if (r.identity)
    summaryRows.push([
      t('Colors'),
      <span key="c" className="inline-flex items-center gap-2">
        <ColorIdentity colors={r.identity === 'C' ? '' : r.identity} />
        {identityName(r.identity, t)}
      </span>,
    ])
  if (topCard) summaryRows.push([t('Card of the year'), topCard.name])
  slides.push({
    key: 'summary',
    accent: GOLD_GLOW,
    art: top?.art,
    body: (
      <div className="my-auto flex w-full flex-col items-center gap-4 text-center">
        <Rise className="flex flex-col items-center gap-2">
          <Avatar src={r.user.avatar} name={r.user.username} className="h-20 w-20 text-3xl" frame={!!r.user.frame} />
          <p className="font-display text-3xl leading-none font-bold">{r.user.username}</p>
          <Eyebrow>{kicker}</Eyebrow>
        </Rise>
        <Rise i={1} className="w-full">
          <dl className="grid grid-cols-3 gap-2">
            <Tile value={n(r.games)} label={pl(r.games, t('game'), t('games'))} />
            <Tile value={`${rate}%`} label={t('wins')} />
            {r.seconds > 0 ? (
              <Tile value={n(hours.value)} label={hours.unit === 'hours' ? pl(hours.value, t('hour'), t('hours')) : t('min')} />
            ) : (
              <Tile value={n(r.days)} label={pl(r.days, t('day'), t('days'))} />
            )}
          </dl>
        </Rise>
        {summaryRows.length > 0 && (
          <Rise i={2} className="w-full">
            <dl className="divide-y divide-parchment/10 rounded-xl border border-parchment/10 bg-black/40 px-3 text-left text-sm backdrop-blur-sm">
              {summaryRows.map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 py-2">
                  <dt className="shrink-0 text-parchment/60">{label}</dt>
                  <dd className="min-w-0 truncate text-right font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          </Rise>
        )}
        <Rise i={3} className="flex flex-wrap justify-center gap-2">
          <button
            onClick={actions.replay}
            className="inline-flex items-center gap-1.5 rounded-full border border-parchment/30 bg-black/40 px-4 py-2 text-sm transition hover:border-gold hover:text-gold"
          >
            <RotateCcw className="h-4 w-4" aria-hidden />
            {t('Watch again')}
          </button>
          <button
            onClick={actions.siteNumbers}
            className="inline-flex items-center gap-1.5 rounded-full border border-parchment/30 bg-black/40 px-4 py-2 text-sm transition hover:border-gold hover:text-gold"
          >
            {t('{site} in numbers', { site: SITE_NAME })}
          </button>
        </Rise>
      </div>
    ),
    image: {
      ...base,
      art: top?.art,
      eyebrow: t('My {year} on {site}', { year: r.year, site: SITE_NAME }),
      big: n(r.games),
      bigLabel: gamesLabel,
      lines: [
        winsLine,
        hoursLine,
        top ? t('Commander: {name}', { name: top.name }) : '',
        r.identity ? t('Colors: {name}', { name: identityName(r.identity, t) }) : '',
        topCard ? t('Card of the year: {name}', { name: topCard.name }) : '',
      ].filter(Boolean),
    },
  })
  return slides
}

/** Janela com a imagem pronta da tela: baixar, copiar ou compartilhar (celular) */
function ShareSheet({ spec, file, onClose }: { spec: StoryImage; file: string; onClose: () => void }) {
  const { t } = useI18n()
  const [blob, setBlob] = useState<Blob | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let made: string | null = null
    renderStory(spec)
      .then((b) => {
        if (!alive) return
        made = URL.createObjectURL(b)
        setBlob(b)
        setUrl(made)
      })
      .catch(() => alive && setNote(t('Could not make the image.')))
    return () => {
      alive = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [spec, t])
  const asFile = () => new File([blob!], file, { type: 'image/png' })
  const canShare = !!blob && typeof navigator.canShare === 'function' && navigator.canShare({ files: [asFile()] })
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob! })])
      setNote(t('Image copied'))
    } catch {
      setNote(t('Could not copy here: download the image instead'))
    }
  }
  const share = async () => {
    try {
      await navigator.share({ files: [asFile()], text: 'upkeeper.online' })
    } catch {
      /* cancelou */
    }
  }
  const button =
    'inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm transition hover:border-gold hover:text-gold disabled:opacity-40'
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/80 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label={t('Share this screen')}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-full w-full max-w-sm flex-col rounded-2xl border border-gold/50 bg-ink p-4 shadow-2xl shadow-black"
      >
        <div className="mb-3 flex items-center">
          <p className="font-semibold text-gold">{t('Share this screen')}</p>
          <button onClick={onClose} className="ml-auto text-parchment/60 hover:text-gold" aria-label={t('Close')}>
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid min-h-0 flex-1 place-items-center overflow-hidden rounded-lg bg-black/40">
          {url ? (
            <img src={url} alt={t('Image to post')} className="max-h-[62dvh] w-auto object-contain" />
          ) : (
            <p className="py-24 text-sm text-parchment/60">{note ?? t('Making the image…')}</p>
          )}
        </div>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <a href={url ?? undefined} download={file} className={`${button} ${url ? '' : 'pointer-events-none opacity-40'}`}>
            <Download className="h-4 w-4" aria-hidden />
            {t('Download')}
          </a>
          {'ClipboardItem' in window && (
            <button onClick={copy} disabled={!blob} className={button}>
              <Copy className="h-4 w-4" aria-hidden />
              {t('Copy image')}
            </button>
          )}
          {canShare && (
            <button onClick={share} className={button}>
              <Share2 className="h-4 w-4" aria-hidden />
              {t('Share')}
            </button>
          )}
          <DiscordShareButton kind="recap" blob={blob} />
        </div>
        {url && note && <p className="mt-2 text-center text-xs text-parchment/60">{note}</p>}
      </div>
    </div>
  )
}

function Stories({ recap, onClose, onSiteNumbers }: { recap: Recap; onClose: () => void; onSiteNumbers: () => void }) {
  const { t, locale } = useI18n()
  const [index, setIndex] = useState(0)
  const [round, setRound] = useState(0) // muda a cada troca de tela: a barra e as animações recomeçam
  const [held, setHeld] = useState(false) // dedo (ou mouse) segurando a tela
  const [stopped, setStopped] = useState(false) // pausado pelo botão
  const [sharing, setSharing] = useState<Slide | null>(null)
  const go = useCallback((to: number) => {
    setIndex(to)
    setRound((r) => r + 1)
  }, [])
  const slides = useMemo(
    () => buildSlides(recap, t, locale, { replay: () => go(0), siteNumbers: onSiteNumbers }),
    [recap, t, locale, go, onSiteNumbers],
  )
  const at = Math.min(index, slides.length - 1)
  const slide = slides[at]
  const next = useCallback(() => at < slides.length - 1 && go(at + 1), [at, slides.length, go])
  const prev = useCallback(() => go(Math.max(0, at - 1)), [at, go])
  const paused = held || stopped || !!sharing

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sharing) {
        if (e.key === 'Escape') setSharing(null)
        return
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') next()
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') prev()
      else if (e.key === 'Escape') onClose()
      else if (e.key === ' ') setStopped((s) => !s)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [next, prev, onClose, sharing])

  // Já baixa as imagens da próxima tela
  useEffect(() => {
    for (const src of slides[at + 1]?.preload ?? []) new Image().src = src
  }, [at, slides])

  // Toque rápido navega (esquerda volta, o resto avança); segurar pausa
  const down = useRef<{ at: number; x: number } | null>(null)
  const onPointerDown = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest('a,button')) return
    down.current = { at: performance.now(), x: e.clientX }
    setHeld(true)
  }
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = down.current
    down.current = null
    setHeld(false)
    if (!d || performance.now() - d.at > 300) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (d.x - rect.left < rect.width * 0.3) prev()
    else next()
  }
  const cancel = () => {
    down.current = null
    setHeld(false)
  }

  const arrow =
    'hidden h-11 w-11 shrink-0 place-items-center rounded-full border border-parchment/20 bg-white/5 text-parchment/80 transition hover:border-gold hover:text-gold disabled:invisible sm:grid'
  return (
    <div className="flex h-full w-full items-center justify-center gap-5">
      <button onClick={prev} disabled={at === 0} className={arrow} aria-label={t('Previous')}>
        <ChevronLeft className="h-6 w-6" aria-hidden />
      </button>
      <div
        className="recap-frame relative h-full w-full touch-manipulation overflow-hidden bg-ink select-none sm:h-[min(100dvh-2rem,56rem)] sm:w-[calc(min(100dvh-2rem,56rem)*0.5625)] sm:rounded-2xl sm:border sm:border-gold/30 sm:shadow-2xl sm:shadow-black"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={cancel}
        onPointerLeave={cancel}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Fundo: brilho da cor da tela e a arte, que desce sumindo */}
        <div key={`bg-${slide.key}`} aria-hidden className="absolute inset-0">
          <div className="absolute inset-0" style={{ background: `radial-gradient(130% 75% at 50% 28%, ${slide.accent}80, transparent 70%)` }} />
          {slide.art && (
            <img
              src={slide.art}
              alt=""
              draggable={false}
              className="recap-art absolute inset-x-0 top-0 h-[62%] w-full object-cover opacity-75 [mask-image:linear-gradient(to_bottom,black_35%,transparent)]"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/10 to-black/40" />
        </div>

        {/* Barras de progresso: a da tela atual enche no tempo dela e passa para a próxima */}
        <div className="absolute inset-x-3 top-3 z-20 flex gap-1" aria-hidden>
          {slides.map((s, i) => (
            <div key={s.key} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/25">
              {i < at && <div className="h-full w-full bg-white" />}
              {i === at && (
                <div
                  key={round}
                  className="recap-progress h-full bg-white"
                  style={{ animationDuration: `${s.ms ?? SLIDE_MS}ms`, animationPlayState: paused ? 'paused' : 'running' }}
                  onAnimationEnd={next}
                />
              )}
            </div>
          ))}
        </div>

        {/* Topo: de quem é e os botões */}
        <div className="absolute inset-x-3 top-6 z-20 flex items-center gap-2">
          <Avatar src={recap.user.avatar} name={recap.user.username} className="h-8 w-8 text-sm" />
          <p className="min-w-0 truncate text-sm">
            <span className="font-semibold">{recap.user.username}</span>
            <span className="text-parchment/60"> · {recap.year}</span>
          </p>
          <span className="sr-only" aria-live="polite">
            {t('Screen {n} of {total}', { n: at + 1, total: slides.length })}
          </span>
          <button
            onClick={() => setStopped((s) => !s)}
            className="ml-auto grid h-9 w-9 place-items-center rounded-full text-parchment/85 hover:bg-white/10"
            aria-label={stopped ? t('Resume') : t('Pause')}
          >
            {stopped ? <Play className="h-5 w-5" aria-hidden /> : <Pause className="h-5 w-5" aria-hidden />}
          </button>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-parchment/85 hover:bg-white/10" aria-label={t('Close')}>
            <X className="h-6 w-6" aria-hidden />
          </button>
        </div>

        {/* A tela */}
        <div key={`${slide.key}-${round}`} className="relative z-10 flex h-full flex-col px-6 pt-20 pb-24">
          {slide.body}
        </div>

        {/* Compartilhar a tela como imagem */}
        {slide.image && (
          <div className="absolute inset-x-0 bottom-5 z-20 flex justify-center">
            <button
              onClick={() => setSharing(slide)}
              className="inline-flex items-center gap-2 rounded-full bg-gold px-5 py-2.5 text-sm font-semibold text-ink shadow-lg shadow-black/50 transition hover:brightness-110"
            >
              <Share2 className="h-4 w-4" aria-hidden />
              {t('Share this screen')}
            </button>
          </div>
        )}
      </div>
      <button onClick={next} disabled={at === slides.length - 1} className={arrow} aria-label={t('Next')}>
        <ChevronRight className="h-6 w-6" aria-hidden />
      </button>
      {sharing?.image && (
        <ShareSheet spec={sharing.image} file={`upkeeper-${recap.year}-${sharing.key}.png`} onClose={() => setSharing(null)} />
      )}
    </div>
  )
}

/** As telas por cima de tudo: carrega a retrospectiva da conta e mostra as telas */
export default function RecapStories({ year, onClose, onSiteNumbers }: { year: number; onClose: () => void; onSiteNumbers: () => void }) {
  const { t } = useI18n()
  const query = useQuery({ queryKey: ['recap', year, 'me'], queryFn: () => api.myRecap(year), staleTime: 5 * 60_000 })
  const root = useRef<HTMLDivElement>(null)
  // Prende a rolagem da página e o foco enquanto as telas estão abertas
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const overflow = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    root.current?.focus()
    return () => {
      document.documentElement.style.overflow = overflow
      before?.focus?.()
    }
  }, [])
  return (
    <div
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t('{year} in review', { year })}
      className="fixed inset-0 z-[70] bg-black outline-none sm:p-4"
    >
      {query.data ? (
        <Stories recap={query.data} onClose={onClose} onSiteNumbers={onSiteNumbers} />
      ) : (
        <div className="grid h-full place-items-center p-6 text-center">
          {query.isError ? (
            <div className="space-y-3">
              <p className="text-parchment/80">{t('Could not load your recap.')}</p>
              <div className="flex justify-center gap-2">
                <button onClick={() => query.refetch()} className="rounded-full bg-gold px-4 py-2 text-sm font-semibold text-ink">
                  {t('Try again')}
                </button>
                <button onClick={onClose} className="rounded-full border border-parchment/30 px-4 py-2 text-sm">
                  {t('Close')}
                </button>
              </div>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-parchment/70">
              <Loader2 className="h-5 w-5 animate-spin text-gold" aria-hidden />
              {t('Putting your year together…')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
