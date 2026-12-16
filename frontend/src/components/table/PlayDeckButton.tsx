import { Play } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { saveTableSetup } from '../../hooks/useTableSocket'
import { useAuth } from '../../lib/auth'
import { useT } from '../../lib/i18n'
import { randomTableCode, saveTableDeck } from '../../lib/newTable'
import type { DeckSummary } from '../../lib/types'
import { useAuthDialog } from '../auth/AuthDialog'
import NewTableDialog, { type TableSetup } from './NewTableDialog'

/**
 * Abre uma mesa nova já com este deck carregado: as opções são as da janela "Nova mesa".
 * `compact`: a etiqueta por cima da arte, na grade de decks (só o ícone em telas pequenas).
 */
export default function PlayDeckButton({
  deck,
  compact = false,
}: {
  deck: Pick<DeckSummary, 'kind' | 'slug' | 'name'>
  compact?: boolean
}) {
  const t = useT()
  const { user } = useAuth()
  const { openAuth } = useAuthDialog()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const start = (setup: TableSetup) => {
    const code = randomTableCode()
    saveTableSetup(code, { ...setup })
    saveTableDeck(code, { kind: deck.kind, ref: deck.slug })
    navigate(`/table/${code}`)
  }
  return (
    <>
      <button
        type="button"
        onClick={() => (user ? setOpen(true) : openAuth('login', { onClose: (ok) => ok && setOpen(true) }))}
        aria-label={compact ? t('Play with {name}', { name: deck.name }) : undefined}
        className={
          compact
            ? 'inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full bg-ink/85 px-2.5 text-xs font-semibold text-parchment ring-1 ring-white/10 transition-colors hover:bg-gold hover:text-ink'
            : 'inline-flex items-center gap-2 rounded-lg btn-ember px-4 py-2 font-semibold text-ink hover:brightness-110'
        }
      >
        <Play className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} fill="currentColor" aria-hidden />
        {compact ? <span className="hidden sm:inline">{t('Play')}</span> : t('Play with this deck')}
      </button>
      {open && createPortal(<NewTableDialog onStart={start} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}
