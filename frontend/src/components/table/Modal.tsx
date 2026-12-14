/* Janela das escolhas da mesa (busca, grimório de outro jogador...): título, conteúdo e rodapé. */
import { useEffect, type ReactNode } from 'react'
import { useT } from '../../lib/i18n'

export function Modal({
  title,
  onClose,
  children,
  footer,
  narrow = false,
  cardKeys = false,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** Janela estreita (escolhas curtas) */
  narrow?: boolean
  /** Os atalhos de mover carta valem para a carta sob o mouse aqui dentro (grimório) */
  cardKeys?: boolean
}) {
  const t = useT()
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <div
        role="dialog"
        data-card-keys={cardKeys || undefined}
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[85dvh] w-full flex-col rounded-xl border border-line bg-ink ${narrow ? 'max-w-lg' : 'max-w-4xl'}`}
      >
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <h2 className="font-display text-2xl">{title}</h2>
          <button
            onClick={onClose}
            className="ml-auto rounded-md px-2 py-1 text-parchment/60 hover:text-gold"
            aria-label={t('Close')}
          >
            ✕
          </button>
        </div>
        {children}
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
      </div>
    </div>
  )
}
