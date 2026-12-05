/* Lista das cartas escaneadas: conferir (edição, foil, quantidade) e mandar para a coleção ou um deck */
import { useMutation, useQuery } from '@tanstack/react-query'
import { Check, Layers, Library, Plus, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, ApiError } from '../../lib/api'
import { useT } from '../../lib/i18n'
import { rememberPick } from '../../lib/scan/recognize'
import { copies, saveToCollection, scanList, useScanList, type ScanItem } from '../../lib/scan/scanList'
import { copyPrice } from '../../lib/scan/scryfall'
import PrintingPicker from '../components/PrintingPicker'
import Sheet from '../components/Sheet'
import { Btn, FoilBadge, LangBadge, QtyStepper, Usd } from '../components/bits'
import { useRefreshCollection } from '../collection'
import { addToDeckDraft } from '../deckDraft'

export default function ScanListSheet({ deckId, deckName, onClose }: { deckId: string | null; deckName?: string; onClose: () => void }) {
  const t = useT()
  const navigate = useNavigate()
  const refresh = useRefreshCollection()
  const list = useScanList()
  const [editing, setEditing] = useState<ScanItem | null>(null)
  const [pickDeck, setPickDeck] = useState(false)
  const [cleared, setCleared] = useState<ScanItem[] | null>(null)
  const total = list.reduce((n, i) => n + (copyPrice(i.card, i.foil) ?? 0) * i.qty, 0)

  const save = useMutation({
    mutationFn: () => saveToCollection(list),
    onSuccess: () => {
      scanList.clear()
      refresh()
    },
  })
  const toDeck = useMutation({
    mutationFn: (id: string | null) => addToDeckDraft(id, list),
    onSuccess: (path) => {
      scanList.clear()
      onClose()
      navigate(path)
    },
  })
  const error = save.error ?? toDeck.error
  const errorText = error instanceof ApiError ? error.message : error ? t('Could not save. Check your connection and try again.') : null

  if (save.isSuccess && !list.length)
    return (
      <Sheet title={t('Saved!')} onClose={onClose}>
        <div className="space-y-4 p-6 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-500/20 text-emerald-300">
            <Check className="h-7 w-7" aria-hidden />
          </span>
          <p className="text-parchment/90">{t('{n} copies added to your collection.', { n: save.data.added })}</p>
          {save.data.missing.length > 0 && (
            <p className="text-sm text-amber-200/80">{t('Not found: {names}', { names: save.data.missing.join(', ') })}</p>
          )}
          <div className="flex justify-center gap-2">
            <Link to="/app/collection" onClick={onClose} className="rounded-full border border-gold/60 px-4 py-2 text-sm font-semibold text-gold">
              {t('See collection')}
            </Link>
            <Btn onClick={onClose}>{t('Scan more')}</Btn>
          </div>
        </div>
      </Sheet>
    )

  return (
    <>
      <Sheet
        tall
        onClose={onClose}
        title={
          <span className="flex items-baseline gap-2">
            {t('Scanned')}
            <span className="text-base text-parchment/50 tabular-nums">{copies(list)}</span>
            {total > 0 && <Usd value={total} className="text-sm" />}
          </span>
        }
        footer={
          list.length > 0 && (
            <div className="space-y-2">
              {errorText && <p className="text-sm text-red-300">{errorText}</p>}
              {deckId ? (
                <Btn className="w-full" disabled={toDeck.isPending} onClick={() => toDeck.mutate(deckId === 'new' ? null : deckId)}>
                  <Layers className="h-4 w-4" aria-hidden />
                  {deckId === 'new' ? t('Start a new deck with them') : deckName ? t('Add to {deck}', { deck: deckName }) : t('Add to the deck')}
                </Btn>
              ) : (
                <div className="flex gap-2">
                  <Btn className="flex-1" disabled={save.isPending} onClick={() => save.mutate()}>
                    <Library className="h-4 w-4" aria-hidden />
                    {save.isPending ? t('Saving…') : t('Save to collection')}
                  </Btn>
                  <Btn variant="outline" disabled={toDeck.isPending} onClick={() => setPickDeck(true)}>
                    <Layers className="h-4 w-4" aria-hidden />
                    {t('To a deck')}
                  </Btn>
                </div>
              )}
            </div>
          )
        }
      >
        {!list.length ? (
          <div className="space-y-3 p-8 text-center text-sm text-parchment/55">
            <p>{cleared ? t('List cleared.') : t('No cards yet. Point the camera at a card to start.')}</p>
            {cleared && (
              <Btn
                variant="ghost"
                onClick={() => {
                  scanList.restore(cleared)
                  setCleared(null)
                }}
              >
                {t('Undo')}
              </Btn>
            )}
          </div>
        ) : (
          <>
            <ul className="divide-y divide-line">
              {list.map((item) => (
                <li key={item.key} className="flex items-center gap-3 px-4 py-2.5">
                  <button type="button" onClick={() => setEditing(item)} className="shrink-0" aria-label={t('Change the printing')}>
                    <img src={item.card.small} alt="" loading="lazy" className="h-[4.2rem] w-12 rounded-[6%] bg-ink object-cover" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{item.card.printedName ?? item.card.name}</p>
                    <button type="button" onClick={() => setEditing(item)} className="flex max-w-full items-center gap-1 text-xs text-parchment/55">
                      <span className="uppercase">{item.card.set}</span>
                      <span>· {item.card.number}</span>
                      <LangBadge lang={item.card.lang} />
                      {item.foil && <FoilBadge />}
                    </button>
                    <div className="flex items-center gap-2">
                      <Usd value={copyPrice(item.card, item.foil)} className="text-xs" />
                      {item.card.finishes.includes('nonfoil') && item.card.finishes.length > 1 && (
                        <button
                          type="button"
                          onClick={() => scanList.change(item.key, item.card, !item.foil)}
                          className={`flex items-center gap-0.5 text-[0.7rem] ${item.foil ? 'text-amber-200' : 'text-parchment/45'}`}
                        >
                          <Sparkles className="h-3 w-3" aria-hidden />
                          {item.foil ? t('Foil') : t('Make foil')}
                        </button>
                      )}
                    </div>
                  </div>
                  <QtyStepper value={item.qty} onChange={(n) => scanList.setQty(item.key, n)} />
                </li>
              ))}
            </ul>
            <div className="flex justify-center p-4">
              <Btn
                variant="ghost"
                className="text-xs"
                onClick={() => {
                  setCleared(list)
                  scanList.clear()
                }}
              >
                {t('Clear the list')}
              </Btn>
            </div>
          </>
        )}
      </Sheet>
      {editing && (
        <PrintingPicker
          name={editing.card.name}
          current={editing.card}
          foil={editing.foil}
          onPick={(card) => {
            rememberPick(card)
            scanList.change(editing.key, card, editing.foil)
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {pickDeck && <DeckPicker busy={toDeck.isPending} onPick={(id) => toDeck.mutate(id)} onClose={() => setPickDeck(false)} />}
    </>
  )
}

/** Para qual deck vão as cartas (ou um deck novo) */
function DeckPicker({ busy, onPick, onClose }: { busy: boolean; onPick: (id: string | null) => void; onClose: () => void }) {
  const t = useT()
  const decks = useQuery({ queryKey: ['me', 'decks'], queryFn: api.myDecks, staleTime: 60_000 })
  return (
    <Sheet title={t('Add to which deck?')} onClose={onClose} tall>
      <div className="p-4">
        <button
          type="button"
          disabled={busy}
          onClick={() => onPick(null)}
          className="mb-3 flex w-full items-center gap-3 rounded-xl border border-dashed border-gold/50 p-3 text-left text-gold"
        >
          <Plus className="h-5 w-5" aria-hidden />
          {t('New deck')}
        </button>
        {decks.isPending && <p className="text-sm text-parchment/50">{t('Loading…')}</p>}
        <ul className="space-y-2">
          {(decks.data ?? []).map((d) => (
            <li key={d.slug}>
              <button
                type="button"
                disabled={busy}
                onClick={() => onPick(d.slug)}
                className="flex w-full items-center gap-3 rounded-xl border border-line bg-ink/40 p-2 text-left hover:border-gold/50"
              >
                {d.face_commander?.image_art_crop ? (
                  <img src={d.face_commander.image_art_crop} alt="" className="h-12 w-16 shrink-0 rounded-md object-cover" />
                ) : (
                  <span className="h-12 w-16 shrink-0 rounded-md bg-parchment/10" />
                )}
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{d.name}</span>
                  <span className="block truncate text-xs text-parchment/50">{d.face_commander?.name}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  )
}
