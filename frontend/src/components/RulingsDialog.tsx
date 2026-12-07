import { useQuery } from '@tanstack/react-query'
import { BookOpen } from 'lucide-react'
import { useEffect } from 'react'
import { ManaText } from './Mana'
import { useI18n } from '../lib/i18n'
import { closeRulings, fetchRulings, useRulingsOpen } from '../lib/rulings'

/**
 * Janela com as regras oficiais da carta (rulings do Scryfall), aberta pela tecla Q sobre uma carta
 * ou pelo menu dela. Fica uma vez só na página (mesa e deckbuilder).
 */
export default function RulingsDialog() {
  const name = useRulingsOpen()
  if (!name) return null
  return <Rulings key={name} name={name} />
}

function Rulings({ name }: { name: string }) {
  const { t, locale } = useI18n()
  const rulings = useQuery({ queryKey: ['rulings', name], queryFn: () => fetchRulings(name), staleTime: Infinity, retry: 1 })
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && closeRulings()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const date = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/70 p-4" onClick={closeRulings}>
      <div
        role="dialog"
        aria-label={t('Official rulings')}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85dvh] w-full max-w-xl flex-col rounded-xl border border-line bg-ink"
      >
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <BookOpen className="h-5 w-5 shrink-0 text-gold" aria-hidden />
          <div className="min-w-0">
            <h2 className="truncate font-display text-xl">{name.split(' // ')[0]}</h2>
            <p className="text-xs text-parchment/50">{t('Official rulings')}</p>
          </div>
          <button onClick={closeRulings} className="ml-auto rounded-md px-2 py-1 text-parchment/60 hover:text-gold" aria-label={t('Close')}>
            ✕
          </button>
        </div>
        <div className="overflow-y-auto px-4 py-3 text-sm leading-relaxed">
          {rulings.isPending ? (
            <p className="py-6 text-center text-parchment/50">{t('Loading…')}</p>
          ) : rulings.isError ? (
            <p className="py-6 text-center text-red-300">{t('Could not load the rulings. Try again in a moment.')}</p>
          ) : rulings.data.length === 0 ? (
            <p className="py-6 text-center text-parchment/60">{t('This card has no official rulings.')}</p>
          ) : (
            <ul className="space-y-3">
              {rulings.data.map((r, i) => (
                <li key={i} className="border-b border-line/60 pb-3 last:border-0 last:pb-0">
                  <ManaText text={r.text} />
                  <p className="mt-1 text-[0.7rem] text-parchment/40">
                    {date(r.date)} · {r.source === 'wotc' ? 'Wizards of the Coast' : 'Scryfall'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="border-t border-line px-4 py-2 text-[0.7rem] text-parchment/40">
          {t('Rulings from Scryfall, in English.')}
        </p>
      </div>
    </div>
  )
}
