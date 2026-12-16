import { useTitle } from '../hooks/useTitle'
import { Link } from 'react-router-dom'
import { useT } from '../lib/i18n'

export default function NotFoundPage() {
  const t = useT()
  useTitle(t('Page not found'))
  return (
    <div className="space-y-4 py-12 text-center">
      <img
        src="/img/upkeeper/error-card.webp"
        alt=""
        className="mx-auto h-48 w-48 object-contain animate-[fade-in_0.5s_ease-out] sm:h-56 sm:w-56"
      />
      <h1 className="font-epic font-semibold text-3xl text-parchment">{t('Page not found')}</h1>
      <p className="text-parchment/60">{t('The Upkeeper looked everywhere, but this page is not on the table.')}</p>
      <Link to="/" className="inline-block text-parchment/70 hover:text-gold">
        {t('Back to the dealer')}
      </Link>
    </div>
  )
}
