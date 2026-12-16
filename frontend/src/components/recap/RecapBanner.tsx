/*
 * Aviso da retrospectiva na página inicial (em dezembro e janeiro, featuredRecapYear): abre as telas
 * da conta (sem conta, a página pede para entrar) ou leva ao site em números.
 */
import { ArrowRight, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useT } from '../../lib/i18n'
import { SITE_NAME } from '../../lib/site'

export default function RecapBanner({ year }: { year: number }) {
  const t = useT()
  return (
    <section
      aria-labelledby="recap-banner"
      className="reveal relative isolate overflow-hidden rounded-2xl border border-gold/40 bg-[linear-gradient(115deg,rgb(var(--gold-rgb)/0.16),rgba(20,20,23,0.92)_45%)] px-6 py-7 sm:px-10"
    >
      <div aria-hidden className="absolute -top-20 -right-12 -z-10 h-64 w-64 rounded-full bg-gold/20 blur-3xl" />
      <div className="flex flex-wrap items-center gap-6">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full border border-gold/60 bg-gold/10 text-gold">
          <Sparkles className="h-7 w-7" aria-hidden />
        </span>
        <div className="min-w-[16rem] flex-1">
          <h2 id="recap-banner" className="font-epic text-2xl font-semibold text-parchment sm:text-3xl">
            {t('{year} in review', { year })}
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-parchment/70 sm:text-base">
            {t('Your year on {site} in screens to post: games, commander of the year, colors, rivals and luck with the dice.', {
              site: SITE_NAME,
            })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/recap?play"
            className="inline-flex items-center gap-2 rounded-full bg-gold px-5 py-2.5 text-sm font-semibold text-ink transition hover:brightness-110"
          >
            {t('See mine')}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          <Link
            to="/recap#site-numbers"
            className="rounded-full border border-parchment/30 px-5 py-2.5 text-sm font-semibold text-parchment transition hover:border-gold hover:text-gold"
          >
            {t('{site} in numbers', { site: SITE_NAME })}
          </Link>
        </div>
      </div>
    </section>
  )
}
