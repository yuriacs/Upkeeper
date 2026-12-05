import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../../lib/i18n'

/** Painel que sobe de baixo (celular), com fundo escurecido; fecha no X, no fundo ou no Esc */
export default function Sheet({
  title,
  onClose,
  children,
  footer,
  tall = false,
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** Ocupa quase a tela toda (listas longas) */
  tall?: boolean
}) {
  const t = useT()
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    panel.current?.focus()
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <button type="button" aria-label={t('Close')} onClick={onClose} className="absolute inset-0 bg-black/60 backdrop-blur-[2px] animate-[fade-in_0.15s_ease-out]" />
      <div
        ref={panel}
        role="dialog"
        aria-modal
        tabIndex={-1}
        className={`app-sheet relative flex w-full max-w-lg flex-col rounded-t-2xl border-x border-t border-line bg-surface shadow-2xl outline-none ${
          tall ? 'h-[88dvh]' : 'max-h-[85dvh]'
        }`}
      >
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0 flex-1 font-display text-xl text-parchment">{title}</div>
          <button type="button" onClick={onClose} aria-label={t('Close')} className="-mr-1 grid h-9 w-9 place-items-center rounded-full text-parchment/60 hover:bg-parchment/10 hover:text-parchment">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        {footer && <div className="border-t border-line px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
        {!footer && <div className="pb-[env(safe-area-inset-bottom)]" />}
      </div>
    </div>,
    document.body,
  )
}
