import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useT } from '../../lib/i18n'
import { allPrintsOf, copyPrice, type ScanCard } from '../../lib/scan/scryfall'
import Sheet from './Sheet'
import { LangBadge, Usd } from './bits'

/**
 * Escolha da edição de uma carta (todas as de papel, em todos os idiomas), com a atual marcada.
 * O filtro de idioma começa no da carta atual.
 */
export default function PrintingPicker({
  name,
  current,
  foil,
  onPick,
  onClose,
}: {
  name: string
  current?: ScanCard
  foil: boolean
  onPick: (card: ScanCard) => void
  onClose: () => void
}) {
  const t = useT()
  const prints = useQuery({ queryKey: ['scan', 'prints', name], queryFn: () => allPrintsOf(name), staleTime: Infinity })
  const [lang, setLang] = useState(current?.lang ?? 'en')
  const [query, setQuery] = useState('')
  const langs = useMemo(() => [...new Set((prints.data ?? []).map((p) => p.lang))], [prints.data])
  const shown = (prints.data ?? []).filter(
    (p) =>
      (langs.length < 2 || p.lang === lang) &&
      (!query || `${p.setName ?? ''} ${p.set} ${p.number}`.toLowerCase().includes(query.trim().toLowerCase())),
  )
  return (
    <Sheet title={t('Choose the printing')} onClose={onClose} tall>
      <div className="sticky top-0 z-10 space-y-2 border-b border-line bg-surface/95 px-4 py-3 backdrop-blur">
        <p className="truncate text-sm text-parchment/70">{name}</p>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('Set name, code or number')}
          className="w-full rounded-lg border border-line bg-ink px-3 py-2 text-sm text-parchment placeholder:text-parchment/35"
        />
        {langs.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {langs.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase ${
                  l === lang ? 'border-gold bg-gold/15 text-gold' : 'border-line text-parchment/60'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        )}
      </div>
      {prints.isPending && <p className="p-6 text-center text-sm text-parchment/50">{t('Loading…')}</p>}
      {prints.isError && <p className="p-6 text-center text-sm text-red-300">{t('Could not load the printings. Check your connection.')}</p>}
      <ul className="grid grid-cols-3 gap-3 p-4">
        {shown.map((p) => {
          const active = p.id === current?.id
          return (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p)} className="group w-full text-left">
                <div className={`relative overflow-hidden rounded-[6%] ring-2 ${active ? 'ring-gold' : 'ring-transparent'}`}>
                  <img src={p.small} alt="" loading="lazy" className="aspect-[63/88] w-full bg-ink object-cover" />
                  {active && (
                    <span className="absolute top-1 right-1 grid h-6 w-6 place-items-center rounded-full bg-gold text-ink">
                      <Check className="h-4 w-4" aria-hidden />
                    </span>
                  )}
                </div>
                <p className="mt-1 truncate text-[0.7rem] text-parchment/80">{p.setName}</p>
                <p className="flex items-center gap-1 text-[0.7rem] text-parchment/50">
                  <span className="uppercase">{p.set}</span>·<span>{p.number}</span>
                  <LangBadge lang={p.lang} />
                </p>
                <Usd value={copyPrice(p, foil)} className="text-[0.7rem]" />
              </button>
            </li>
          )
        })}
      </ul>
      {!prints.isPending && !shown.length && <p className="p-6 text-center text-sm text-parchment/50">{t('Nothing found.')}</p>}
    </Sheet>
  )
}
