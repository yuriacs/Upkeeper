/*
 * Seleção de várias cartas no deckbuilder: Ctrl + clique (ou o botão "Selecionar" e cliques simples)
 * marca uma carta, Shift + clique marca até ela, e o título do grupo marca o grupo. A barra embaixo
 * age em todas de uma vez: tirar, mandar ao maybeboard ou de volta, trocar a categoria.
 */
import { ArrowLeftRight, Check, Lightbulb, Trash2, Undo2, X } from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { useT } from '../../lib/i18n'
import { ROLES, type BuilderDeck, type Role } from '../../lib/deckbuilder'
import { roleLabel } from './labels'

/** Chave de uma carta marcada: a mesma edição pode estar no deck e no maybeboard */
export const deckKey = (id: string) => `d:${id}`
export const maybeKey = (id: string) => `m:${id}`

export type Selection = {
  /** Clique simples marca (botão ligado ou já há carta marcada) */
  active: boolean
  keys: Set<string>
  /** Clique numa carta; `order`: todas as cartas na ordem da tela (para o Shift) */
  click: (e: MouseEvent, key: string, order: string[]) => void
  /** Marca o grupo inteiro (ou desmarca, se já estava todo marcado) */
  group: (keys: string[]) => void
  setActive: (on: boolean) => void
  clear: () => void
}

export function useSelection(deck: BuilderDeck): Selection {
  const [on, setOn] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const anchor = useRef<string | null>(null)
  // Carta que saiu do deck sai da seleção
  const there = new Set([...deck.cards.map((e) => deckKey(e.card.id)), ...deck.maybe.map((e) => maybeKey(e.card.id))])
  const keys = new Set([...picked].filter((k) => there.has(k)))
  const active = on || keys.size > 0
  const clear = () => {
    setPicked(new Set())
    setOn(false)
    anchor.current = null
  }
  return {
    active,
    keys,
    click: (e, key, order) => {
      if (!active && !e.ctrlKey && !e.metaKey && !e.shiftKey) return
      // Os botões e listas da própria carta continuam fazendo o deles
      if ((e.target as HTMLElement).closest('button, select, a')) return
      const next = new Set(keys)
      const from = e.shiftKey && anchor.current ? order.indexOf(anchor.current) : -1
      const to = order.indexOf(key)
      if (from >= 0 && to >= 0) for (const k of order.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(k)
      else if (!next.delete(key)) next.add(key)
      anchor.current = key
      setPicked(next)
    },
    group: (group) => {
      const next = new Set(keys)
      const all = group.every((k) => next.has(k))
      for (const k of group) {
        if (all) next.delete(k)
        else next.add(k)
      }
      setPicked(next)
    },
    setActive: (value) => (value ? setOn(true) : clear()),
    clear,
  }
}

/** Marca de carta selecionada, no canto da linha ou da imagem */
export function PickMark({ on, className = '' }: { on: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${
        on ? 'border-gold bg-gold text-ink' : 'border-parchment/40 bg-ink/80'
      } ${className}`}
    >
      {on && <Check className="h-3 w-3" strokeWidth={3} />}
    </span>
  )
}

/** Barra fixa embaixo da tela, enquanto há seleção (ou a última mudança ainda dá para desfazer) */
export function SelectionBar({
  selection,
  undo,
  onRemove,
  onMaybe,
  onDeck,
  onCategory,
  onUndo,
  onCloseUndo,
}: {
  selection: Selection
  /** O que a última ação em lote fez; null sem nada para desfazer */
  undo: string | null
  onRemove: () => void
  onMaybe: () => void
  onDeck: () => void
  onCategory: (category: Role | undefined) => void
  onUndo: () => void
  onCloseUndo: () => void
}) {
  const t = useT()
  const keys = [...selection.keys]
  const inDeck = keys.some((k) => k.startsWith('d:'))
  const inMaybe = keys.some((k) => k.startsWith('m:'))
  const latest = useRef({ selection, onRemove })
  useEffect(() => {
    latest.current = { selection, onRemove }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return
      if (document.querySelector('[role="dialog"]')) return
      const { selection: s, onRemove: remove } = latest.current
      if (e.key === 'Escape' && s.active) s.clear()
      else if (e.key === 'Delete' && s.keys.size) remove()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  if (!selection.active && !undo) return null
  const btn =
    'inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm text-parchment/85 transition hover:border-gold/60 hover:text-gold disabled:opacity-40'
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-3">
      <div
        role="toolbar"
        aria-label={t('Selected cards')}
        className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-xl border border-gold/50 bg-ink/95 px-3 py-2 shadow-2xl shadow-black"
      >
        {selection.active ? (
          <>
            <span className="px-1 text-sm font-semibold text-gold tabular-nums">
              {keys.length ? t('{n} selected', { n: keys.length }) : t('Click the cards to select them (Shift: up to there)')}
            </span>
            {inDeck && (
              <button type="button" onClick={onMaybe} className={btn}>
                <Lightbulb className="h-4 w-4" aria-hidden />
                {t('Move to the maybeboard')}
              </button>
            )}
            {inMaybe && (
              <button type="button" onClick={onDeck} className={btn}>
                <ArrowLeftRight className="h-4 w-4" aria-hidden />
                {t('Move to the deck')}
              </button>
            )}
            {inDeck && (
              <select
                value=""
                onChange={(e) => onCategory(e.target.value === 'auto' ? undefined : (e.target.value as Role))}
                aria-label={t('Change the category')}
                className="cursor-pointer rounded-md border border-line bg-ink px-2 py-1.5 text-sm text-parchment/85 hover:border-gold/60"
              >
                <option value="" disabled>
                  {t('Change the category')}
                </option>
                <option value="auto">{t('Automatic')}</option>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(t, r)}
                  </option>
                ))}
              </select>
            )}
            {keys.length > 0 && (
              <button type="button" onClick={onRemove} className={`${btn} hover:border-red-400/60 hover:text-red-400`}>
                <Trash2 className="h-4 w-4" aria-hidden />
                {t('Remove from the deck')}
              </button>
            )}
            <button
              type="button"
              onClick={selection.clear}
              aria-label={t('Clear selection')}
              title={`${t('Clear selection')} (Esc)`}
              className="rounded-md p-1.5 text-parchment/60 hover:text-gold"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </>
        ) : (
          <>
            <span className="px-1 text-sm text-parchment/85">{undo}</span>
            <button type="button" onClick={onUndo} className={btn}>
              <Undo2 className="h-4 w-4" aria-hidden />
              {t('Undo')}
            </button>
            <button type="button" onClick={onCloseUndo} aria-label={t('Close')} className="rounded-md p-1.5 text-parchment/60 hover:text-gold">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
