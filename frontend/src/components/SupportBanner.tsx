import { Heart, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import { readJSON, writeJSON } from '../lib/storage'
import { FOUNDER_UNTIL } from '../lib/supporter'

const KEY = 'support-banner-hidden-until'
const HIDE_DAYS = 14

/**
 * Convite para apoiar na página inicial, para quem ainda não apoia. Fechar esconde por 14 dias.
 * Até FOUNDER_UNTIL lembra que quem apoia vira Fundador.
 */
export default function SupportBanner() {
  const { t, locale } = useI18n()
  const { user } = useAuth()
  const [hiddenUntil, setHiddenUntil] = useState(() => readJSON<number>(KEY, 0))
  if (user?.supporter?.active || hiddenUntil > Date.now()) return null
  const founder = Date.now() < new Date(FOUNDER_UNTIL).getTime()
  const date = new Date(FOUNDER_UNTIL).toLocaleDateString(locale, { day: 'numeric', month: 'long' })
  const hide = () => {
    const until = Date.now() + HIDE_DAYS * 86_400_000
    writeJSON(KEY, until)
    setHiddenUntil(until)
  }
  return (
    <aside className="relative flex flex-col items-center gap-4 overflow-hidden rounded-2xl border border-gold/40 bg-gradient-to-r from-gold/15 via-surface/70 to-gold/10 p-5 text-center sm:flex-row sm:p-6 sm:text-left">
      <Heart className="h-10 w-10 shrink-0 text-gold" fill="currentColor" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-display text-xl text-parchment sm:text-2xl">{t('Keep the Upkeeper free and online')}</p>
        <p className="text-sm text-parchment/70">
          {founder
            ? t('No ads, no paid features. Support with any amount by Pix and get supporter perks in seconds; until {date} you also become a Founder forever.', { date })
            : t('No ads, no paid features. Support with any amount by Pix and get supporter perks in seconds.')}
        </p>
      </div>
      <Link
        to="/support"
        className="shrink-0 rounded-lg btn-ember px-5 py-2.5 font-display text-lg font-bold text-ink transition hover:brightness-110"
      >
        {t('Support the project')}
      </Link>
      <button
        type="button"
        onClick={hide}
        aria-label={t('Hide for now')}
        title={t('Hide for now')}
        className="absolute top-2 right-2 rounded p-1 text-parchment/40 hover:text-parchment"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </aside>
  )
}
