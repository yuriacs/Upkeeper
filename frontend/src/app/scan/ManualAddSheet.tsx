/* Adicionar à lista pelo nome (a câmera não leu, carta antiga ou sem câmera) */
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDebounce } from '../../hooks/useDebounce'
import { useI18n } from '../../lib/i18n'
import { loadNames, suggest } from '../../lib/scan/names'
import { scanList } from '../../lib/scan/scanList'
import { copyPrice, printsOf } from '../../lib/scan/scryfall'
import Sheet from '../components/Sheet'
import { LangBadge, Usd } from '../components/bits'

export default function ManualAddSheet({
  foil,
  lang,
  onAdded,
  onClose,
}: {
  foil: boolean
  lang: 'auto' | 'en' | 'pt'
  onAdded: (key: string) => void
  onClose: () => void
}) {
  const { t, lang: uiLang } = useI18n()
  const [query, setQuery] = useState('')
  const [name, setName] = useState<string | null>(null)
  const typed = useDebounce(query, 120)
  const names = useQuery({ queryKey: ['scan', 'names'], queryFn: loadNames, staleTime: Infinity })
  const options = names.data ? suggest(names.data, typed, 20) : []
  // "Automático": quem usa o app em português vê também as edições em português
  const printLang = lang === 'auto' ? (uiLang === 'pt' ? 'pt' : undefined) : lang
  const prints = useQuery({
    queryKey: ['scan', 'prints-of', name, printLang],
    queryFn: () => printsOf(name!, { lang: printLang }),
    enabled: !!name,
    staleTime: Infinity,
  })
  useEffect(() => {
    if (!name) document.getElementById('manual-search')?.focus()
  }, [name])

  return (
    <Sheet
      title={
        name ? (
          <button type="button" onClick={() => setName(null)} className="flex min-w-0 items-center gap-1 text-left">
            <ChevronLeft className="h-5 w-5 shrink-0" aria-hidden />
            <span className="truncate">{name}</span>
          </button>
        ) : (
          t('Add by name')
        )
      }
      onClose={onClose}
      tall
    >
      {!name ? (
        <div className="space-y-2 p-4">
          <input
            id="manual-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Card name (in English)')}
            autoComplete="off"
            autoCapitalize="none"
            className="w-full rounded-lg border border-line bg-ink px-3 py-2.5 text-parchment placeholder:text-parchment/35"
          />
          {names.isPending && <p className="text-sm text-parchment/50">{t('Loading…')}</p>}
          {names.isError && <p className="text-sm text-red-300">{t('Could not load the card names. Check your connection.')}</p>}
          <ul className="divide-y divide-line">
            {options.map((n) => (
              <li key={n}>
                <button type="button" onClick={() => setName(n)} className="w-full py-2.5 text-left text-parchment/90 hover:text-gold">
                  {n}
                </button>
              </li>
            ))}
          </ul>
          {typed.length >= 2 && names.data && !options.length && <p className="text-sm text-parchment/50">{t('Nothing found.')}</p>}
        </div>
      ) : (
        <div className="p-4">
          <p className="mb-3 text-sm text-parchment/60">{t('Tap the printing you have:')}</p>
          {prints.isPending && <p className="text-sm text-parchment/50">{t('Loading…')}</p>}
          {prints.isError && <p className="text-sm text-red-300">{t('Could not load the printings. Check your connection.')}</p>}
          <ul className="grid grid-cols-3 gap-3">
            {(prints.data ?? []).map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onAdded(scanList.add(p, foil).key)}
                  className="w-full text-left"
                >
                  <img src={p.small} alt="" loading="lazy" className="aspect-[63/88] w-full rounded-[6%] bg-ink object-cover" />
                  <p className="mt-1 truncate text-[0.7rem] text-parchment/80">{p.setName}</p>
                  <p className="flex items-center gap-1 text-[0.7rem] text-parchment/50">
                    <span className="uppercase">{p.set}</span>·<span>{p.number}</span>
                    <LangBadge lang={p.lang} />
                  </p>
                  <Usd value={copyPrice(p, foil)} className="text-[0.7rem]" />
                </button>
              </li>
            ))}
          </ul>
          {prints.data && !prints.data.length && <p className="text-sm text-parchment/50">{t('Nothing found.')}</p>}
        </div>
      )}
    </Sheet>
  )
}
