import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, LoaderCircle } from 'lucide-react'
import { aiError } from '../lib/aiError'
import { api } from '../lib/api'
import { useI18n } from '../lib/i18n'
import type { DeckDetail } from '../lib/types'
import PlayGuideText from './PlayGuideText'

/** O servidor não escreve guia com menos mágicas que isso (backend pools/generator.py, MIN_GUIDE_SPELLS) */
const MIN_SPELLS = 20

/**
 * Guia de jogo de um deck montado: o dono pede, a IA escreve e o texto fica guardado no deck, visível
 * para quem abre a página. Sem guia, só o dono vê o bloco; se a IA estiver desligada ou a consulta
 * falhar, ele diz o motivo em vez de sumir.
 */
export default function DeckGuide({ deck, owner, onCard }: { deck: DeckDetail; owner: boolean; onCard: (name: string) => void }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const info = useQuery({ queryKey: ['generator-info'], queryFn: api.generatorInfo, staleTime: 60_000, retry: 1, enabled: owner })
  const show = (guide: DeckDetail['guide']) =>
    queryClient.setQueryData<DeckDetail>(['deck', 'user', deck.slug], (d) => d && { ...d, guide })
  const write = useMutation({
    mutationFn: () => api.writeDeckGuide(deck.slug),
    retry: false, // cada tentativa é um pedido pago à IA (o servidor já tenta de novo quando vale a pena)
    onSuccess: (r) => {
      show(r.guide)
      queryClient.setQueryData(['generator-info'], { ai: true, ai_left: r.ai_left })
    },
    onError: () => queryClient.invalidateQueries({ queryKey: ['generator-info'] }),
  })
  const remove = useMutation({ mutationFn: () => api.deleteDeckGuide(deck.slug), onSuccess: () => show(null) })

  const guide = deck.guide
  const ai = owner && !!info.data?.ai
  if (!guide && (!owner || info.isPending)) return null

  const left = info.data?.ai_left ?? 0
  const spells = deck.sections.filter((s) => s.key !== 'land').reduce((n, s) => n + s.cards.length, 0)
  const ready = deck.commanders.length > 0 && spells >= MIN_SPELLS
  const busy = write.isPending || remove.isPending
  const writeButton = (
    <button
      type="button"
      onClick={() => write.mutate()}
      disabled={busy || left <= 0 || !ready}
      className="inline-flex items-center gap-1.5 rounded-md border border-gold/60 px-3 py-2 text-sm font-semibold text-gold transition hover:bg-gold/10 disabled:opacity-40"
    >
      {write.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <BookOpen className="h-4 w-4" aria-hidden />}
      {write.isPending ? t('Writing…') : guide ? t('Write it again') : t('Write the play guide')}
    </button>
  )

  return (
    <section className="space-y-3 rounded-lg border border-line bg-surface/60 p-4">
      <h2 className="font-display text-xl text-parchment">{t('Play guide')}</h2>
      {guide ? (
        <>
          {guide.outdated && (
            <p className="text-sm text-amber-200">{t('The deck has changed since this guide was written.')}</p>
          )}
          <p className="text-sm leading-relaxed text-parchment/80">{guide.summary}</p>
          <PlayGuideText guide={guide} onCard={onCard} />
        </>
      ) : (
        <p className="text-sm text-parchment/70">
          {t('A short guide: the opening turns, the game plan and what to watch out for.')}{' '}
          {t('It stays on this page, for anyone who opens the deck.')}
        </p>
      )}
      {owner && (
        <div className="flex flex-wrap items-center gap-3">
          {ai && writeButton}
          {guide && (
            <button
              type="button"
              onClick={() => window.confirm(t('Remove the play guide from this deck?')) && remove.mutate()}
              disabled={busy}
              className="text-sm text-parchment/60 underline-offset-4 hover:text-red-300 hover:underline disabled:opacity-40"
            >
              {t('Remove guide')}
            </button>
          )}
          {info.isError && (
            <p className="text-sm text-amber-200">
              {t('Could not check if the AI is available.')}{' '}
              <button type="button" onClick={() => info.refetch()} className="underline underline-offset-4 hover:text-gold">
                {t('Try again')}
              </button>
            </p>
          )}
          {info.data && !ai && <p className="text-sm text-amber-200">{t('The AI is off on the site right now.')}</p>}
          {ai && (
            <p className="w-full text-xs text-parchment/40">
              {ready
                ? t('Uses the AI ({n} uses left today). Only the card list goes.', { n: left })
                : t('To write the guide, the deck needs a commander and at least {n} different nonland cards.', { n: MIN_SPELLS })}
            </p>
          )}
          {(write.error || remove.error) && (
            <p role="alert" className="w-full text-xs text-amber-200">
              {write.error ? aiError(t, write.error) : t('Something went wrong. Try again.')}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
