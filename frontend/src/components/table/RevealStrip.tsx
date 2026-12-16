/*
 * Revelar do topo até achar (cascade, discover): as cartas viradas uma a uma ficam numa fileira que
 * todos veem. O dono tem a vaga de virar mais uma, manda cada carta para onde quiser (ou arrasta) e,
 * no fim, põe o resto no fundo do grimório em ordem aleatória ou só para de revelar (o resto volta
 * ao topo, na mesma ordem). Cada um pode filtrar a fileira por tipo de carta.
 */
import { ArrowDownFromLine, Ban, Hand, Plus, Send, X } from 'lucide-react'
import type { TablePlayer, ZoneName } from '../../hooks/useTableSocket'
import { useT } from '../../lib/i18n'
import { Tombstone } from '../../lib/icons'
import { CardBack, CardView, TypeChips } from './TableKit'
import { useTypeFilter } from './typeFilter'
import { useTable } from './tableUtils'

const W = 92

export function RevealStrip({ players, you }: { players: TablePlayer[]; you: number }) {
  const showing = players.filter((p) => p.revealed?.length)
  if (!showing.length) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 top-14 z-30 flex flex-col items-center gap-2 px-2">
      {showing.map((p) => (
        <Strip key={p.id} player={p} mine={p.id === you} />
      ))}
    </div>
  )
}

function Strip({ player, mine }: { player: TablePlayer; mine: boolean }) {
  const t = useT()
  const { send } = useTable()
  const cards = player.revealed
  // Filtro por tipo, igual ao do cemitério; o número de cada carta segue o da ordem em que saiu
  const types = useTypeFilter(cards)
  const libraryLeft = player.counts.library
  const move = (card: string, to: ZoneName) => send({ type: 'move', card, to })
  const btn = 'grid h-6 w-6 place-items-center rounded border border-line bg-ink/90 text-parchment/70 hover:border-gold hover:text-gold'
  const end =
    'inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-parchment/80 hover:border-gold hover:text-gold'
  return (
    <section
      aria-label={t('Revealed cards of {name}', { name: player.name })}
      className="pointer-events-auto max-w-full rounded-xl border border-gold/50 bg-ink/95 p-2 shadow-2xl shadow-black/80"
    >
      <header className="mb-1.5 flex flex-wrap items-center gap-2 px-1 text-xs">
        <span className="font-semibold text-gold">
          {mine ? t('Revealing from the top') : t('{name} is revealing from the top', { name: player.name })}
        </span>
        <span className="text-parchment/50">{t('{n} revealed', { n: cards.length })}</span>
        {mine && (
          <div className="ml-auto flex flex-wrap gap-1.5">
            <button onClick={() => send({ type: 'reveal_bottom' })} className={end}>
              <ArrowDownFromLine className="h-3.5 w-3.5" aria-hidden />
              {t('Rest to the bottom (random order)')}
            </button>
            <button
              onClick={() => send({ type: 'reveal_back' })}
              title={t('The cards go back on top of your library, in the same order')}
              className={end}
            >
              <X className="h-3.5 w-3.5" aria-hidden />
              {t('Stop revealing')}
            </button>
          </div>
        )}
      </header>
      <TypeChips f={types} className="mb-1.5 px-1" />
      <div className="flex max-w-[calc(100vw-2rem)] items-end gap-1.5 overflow-x-auto pb-1">
        {types.cards.map((c) => (
          <div key={c.id} className="group relative shrink-0 animate-[flip-in_0.35s_ease-out]">
            <CardView card={c} zone="revealed" mine={mine} width={W} />
            <span className="pointer-events-none absolute -top-1 -left-1 grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[0.6rem] font-bold text-parchment/70 ring-1 ring-line">
              {cards.indexOf(c) + 1}
            </span>
            {mine && (
              <div className="absolute inset-x-0 bottom-1 hidden justify-center gap-1 group-hover:flex">
                <button className={btn} title={t('To your battlefield')} aria-label={t('To your battlefield')} onClick={() => move(c.id, 'battlefield')}>
                  <Send className="h-3.5 w-3.5" aria-hidden />
                </button>
                <button className={btn} title={t('To your hand')} aria-label={t('To your hand')} onClick={() => move(c.id, 'hand')}>
                  <Hand className="h-3.5 w-3.5" aria-hidden />
                </button>
                <button className={btn} title={t('To the graveyard')} aria-label={t('To the graveyard')} onClick={() => move(c.id, 'graveyard')}>
                  <Tombstone className="h-3.5 w-3.5" aria-hidden />
                </button>
                <button className={btn} title={t('To exile')} aria-label={t('To exile')} onClick={() => move(c.id, 'exile')}>
                  <Ban className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            )}
          </div>
        ))}
        {mine && (
          <button
            onClick={() => send({ type: 'reveal_next' })}
            disabled={!libraryLeft}
            title={t('Reveal one more')}
            aria-label={t('Reveal one more')}
            className="relative shrink-0 rounded-[6%] opacity-80 transition hover:-translate-y-1 hover:opacity-100 disabled:opacity-30"
          >
            <CardBack width={W} />
            <span className="absolute inset-0 grid place-items-center">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-ink/90 text-gold ring-2 ring-gold">
                <Plus className="h-5 w-5" aria-hidden />
              </span>
            </span>
          </button>
        )}
      </div>
    </section>
  )
}
