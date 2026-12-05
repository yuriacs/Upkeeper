/* Decks montados da conta (os mesmos do Meu pool no site): abrir, criar e continuar rascunhos */
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, PencilLine, Plus, ScanLine } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ColorIdentity } from '../../components/Mana'
import { api } from '../../lib/api'
import { loadDraft } from '../../lib/deckbuilder'
import { useT } from '../../lib/i18n'
import { Btn, PageHeader, Usd } from '../components/bits'

export default function DecksPage() {
  const t = useT()
  const decks = useQuery({ queryKey: ['me', 'decks'], queryFn: api.myDecks })
  const newDraft = loadDraft()
  const hasNewDraft = !!newDraft && (newDraft.cards.length > 0 || newDraft.commanders.length > 0)
  const list = decks.data ?? []

  return (
    <>
      <PageHeader
        title={t('Decks')}
        right={
          <Link to="/app/decks/new" className="flex items-center gap-1 rounded-full btn-ember px-3 py-1.5 text-sm font-semibold text-ink">
            <Plus className="h-4 w-4" aria-hidden />
            {t('New')}
          </Link>
        }
      />
      <div className="mx-auto max-w-3xl space-y-3 px-3 py-3">
        {hasNewDraft && (
          <Link to="/app/decks/new" className="flex items-center gap-3 rounded-2xl border border-dashed border-gold/50 bg-gold/5 p-3">
            <PencilLine className="h-5 w-5 shrink-0 text-gold" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-gold">{t('New deck (not saved)')}</span>
              <span className="block truncate text-xs text-parchment/55">
                {newDraft!.name || newDraft!.commanders[0]?.name || t('{n} cards', { n: newDraft!.cards.reduce((n, e) => n + e.qty, 0) })}
              </span>
            </span>
            <ChevronRight className="h-4 w-4 text-parchment/40" aria-hidden />
          </Link>
        )}

        {decks.isPending ? (
          <p className="py-10 text-center text-sm text-parchment/50">{t('Loading…')}</p>
        ) : decks.isError ? (
          <div className="space-y-3 py-10 text-center text-sm text-parchment/60">
            <p>{t('Could not load your decks. Check your connection.')}</p>
            <Btn variant="outline" onClick={() => void decks.refetch()}>
              {t('Try again')}
            </Btn>
          </div>
        ) : !list.length && !hasNewDraft ? (
          <div className="space-y-4 rounded-2xl border border-line bg-ink/40 p-6 text-center">
            <p className="text-parchment/85">{t('You have no decks yet.')}</p>
            <p className="text-sm text-parchment/55">{t('Build one here, choosing the commander and the cards, or scan the cards of a deck you already have on the table.')}</p>
            <div className="flex flex-col items-center gap-2">
              <Link to="/app/decks/new" className="inline-flex items-center gap-2 rounded-full btn-ember px-5 py-2.5 text-sm font-semibold text-ink">
                <Plus className="h-4 w-4" aria-hidden />
                {t('Build a deck')}
              </Link>
              <Link to="/app/scan?deck=new" className="inline-flex items-center gap-2 rounded-full border border-gold/60 px-5 py-2.5 text-sm font-semibold text-gold">
                <ScanLine className="h-4 w-4" aria-hidden />
                {t('Scan a deck')}
              </Link>
            </div>
          </div>
        ) : (
          <ul className="space-y-2">
            {list.map((d) => {
              const draft = !!loadDraft(d.slug)
              return (
                <li key={d.slug}>
                  <Link to={`/app/decks/${d.slug}`} className="flex items-center gap-3 rounded-2xl border border-line bg-ink/40 p-2 pr-3 hover:border-gold/50">
                    {d.face_commander?.image_art_crop ? (
                      <img src={d.face_commander.image_art_crop} alt="" loading="lazy" className="h-14 w-20 shrink-0 rounded-xl object-cover" />
                    ) : (
                      <span className="h-14 w-20 shrink-0 rounded-xl bg-parchment/10" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{d.name}</span>
                      <span className="block truncate text-xs text-parchment/55">{d.face_commander?.name}</span>
                      <span className="mt-0.5 flex items-center gap-2 text-xs">
                        <ColorIdentity colors={d.color_identity} />
                        {d.bracket ? <span className="text-parchment/50">{t('Bracket {n}', { n: d.bracket })}</span> : null}
                        {d.price_usd ? <Usd value={d.price_usd} /> : null}
                        {draft && <span className="rounded bg-gold/15 px-1.5 text-[0.65rem] font-semibold text-gold">{t('unsaved changes')}</span>}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-parchment/40" aria-hidden />
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </>
  )
}
