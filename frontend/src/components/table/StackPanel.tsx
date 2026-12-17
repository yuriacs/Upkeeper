import { useState } from 'react'
import { ArrowUpFromLine, Ban, Check, Hand, Layers, Zap } from 'lucide-react'
import type { StackItem, TablePlayer } from '../../hooks/useTableSocket'
import { useT } from '../../lib/i18n'
import { Tombstone } from '../../lib/icons'
import { openRulings } from '../../lib/rulings'
import { CardImg } from './CardImg'
import { SEAT_TEXT } from './tableLook'
import { useTable } from './tableUtils'

/*
 * Pilha (stack) da mesa: o que foi lançado e as habilidades esperando resolver, de todos os
 * jogadores, com o topo em cima. Qualquer jogador resolve o topo (como numa mesa de verdade, quem
 * passa a prioridade por último resolve); cada item pode ser anulado (vai para o cemitério do dono),
 * devolvido à mão, exilado ou posto no topo do grimório. Passar o mouse amplia a carta.
 */
export function StackPanel({ stack, players, canAct }: { stack: StackItem[]; players: TablePlayer[]; canAct: boolean }) {
  const t = useT()
  const { send } = useTable()
  const [zoom, setZoom] = useState<StackItem | null>(null)
  const names = new Map(players.map((p) => [p.id, p.name]))
  const items = [...stack].reverse() // o topo primeiro
  const btn = 'grid h-6 w-6 place-items-center rounded-md border border-line bg-ink/80 text-parchment/70 transition hover:border-gold hover:text-gold'
  return (
    <div className="absolute top-2 right-2 z-30 flex max-h-[calc(100%-9rem)] w-56 flex-col rounded-lg border border-gold/50 bg-ink/95 shadow-2xl shadow-black">
      <div className="flex items-center gap-1.5 border-b border-line px-2.5 py-1.5">
        <Layers className="h-4 w-4 text-gold" aria-hidden />
        <span className="text-sm font-semibold">{t('Stack ({n})', { n: stack.length })}</span>
        {canAct && (
          <button
            onClick={() => send({ type: 'resolve' })}
            title={t('Resolve the top of the stack')}
            className="ml-auto rounded-full bg-gold px-2.5 py-0.5 text-xs font-semibold text-ink transition hover:brightness-110"
          >
            {t('Resolve')}
          </button>
        )}
      </div>
      <ol className="min-h-0 space-y-1.5 overflow-y-auto p-2">
        {items.map((e, i) => (
          <li
            key={e.sid}
            className={`relative flex gap-2 rounded-md p-1 ${i === 0 ? 'bg-gold/10 ring-1 ring-gold/60' : 'bg-surface/60'}`}
            onMouseEnter={() => e.image && setZoom(e)}
            onMouseLeave={() => setZoom(null)}
          >
            {e.image ? (
              <CardImg
                src={e.image}
                alt={e.name}
                className={`w-12 shrink-0 self-start rounded-[5%] ${e.ability ? 'opacity-60' : ''}`}
                onClick={() => openRulings(e.name)}
              />
            ) : (
              <span className="grid h-[4.2rem] w-12 shrink-0 place-items-center rounded-md border border-line text-gold">
                <Zap className="h-5 w-5" aria-hidden />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold" title={e.name || undefined}>
                {e.ability ? (e.name ? t('Ability of {card}', { card: e.name }) : t('Ability')) : e.name}
              </p>
              <p className={`truncate text-[0.65rem] ${SEAT_TEXT[e.seat - 1] ?? 'text-parchment/50'}`}>{names.get(e.owner) ?? ''}</p>
              {e.text && <p className="line-clamp-3 text-[0.65rem] leading-snug text-parchment/70">{e.text}</p>}
              {canAct && (
                <div className="mt-1 flex flex-wrap gap-1">
                  <button className={btn} title={t('Resolve')} aria-label={t('Resolve')} onClick={() => send({ type: 'resolve', sid: e.sid })}>
                    <Check className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  <button
                    className={btn}
                    title={t('Counter (to the graveyard)')}
                    aria-label={t('Counter (to the graveyard)')}
                    onClick={() => send({ type: 'unstack', sid: e.sid, to: 'graveyard' })}
                  >
                    <Tombstone className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  {!e.ability && (
                    <>
                      <button
                        className={btn}
                        title={t('Return to hand')}
                        aria-label={t('Return to hand')}
                        onClick={() => send({ type: 'unstack', sid: e.sid, to: 'hand' })}
                      >
                        <Hand className="h-3.5 w-3.5" aria-hidden />
                      </button>
                      <button
                        className={btn}
                        title={t('Exile the card')}
                        aria-label={t('Exile the card')}
                        onClick={() => send({ type: 'unstack', sid: e.sid, to: 'exile' })}
                      >
                        <Ban className="h-3.5 w-3.5" aria-hidden />
                      </button>
                      <button
                        className={btn}
                        title={t('Top of library')}
                        aria-label={t('Top of library')}
                        onClick={() => send({ type: 'unstack', sid: e.sid, to: 'library' })}
                      >
                        <ArrowUpFromLine className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      {zoom && (
        <CardImg
          src={zoom.image!}
          alt=""
          name={zoom.name}
          aria-hidden
          className="pointer-events-none absolute top-0 right-full mr-2 w-60 rounded-[4.5%] shadow-2xl shadow-black"
        />
      )}
    </div>
  )
}
