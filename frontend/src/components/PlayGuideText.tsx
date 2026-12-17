import type { ReactNode } from 'react'
import { useI18n } from '../lib/i18n'
import type { PlayGuide } from '../lib/types'

/** O guia de jogo escrito pela IA (gerador de decks e página do deck montado) */
export default function PlayGuideText({ guide: g, onCard }: { guide: PlayGuide; onCard?: (name: string) => void }) {
  const { t } = useI18n()
  const title = 'text-xs font-semibold tracking-wide text-gold uppercase'
  const part = (label: string, text: ReactNode) =>
    text ? (
      <div className="space-y-1">
        <p className={title}>{label}</p>
        <p className="text-sm leading-relaxed text-parchment/80">{text}</p>
      </div>
    ) : null
  return (
    <>
      {g.win_cards.length > 0 && (
        <p className="text-sm text-parchment/70">
          <span className={title}>{t('How it wins')}:</span>{' '}
          {g.win_cards.map((name, i) => (
            <span key={name}>
              {i > 0 && ' · '}
              {onCard ? (
                <button type="button" onClick={() => onCard(name)} className="underline-offset-4 hover:text-gold hover:underline">
                  {name}
                </button>
              ) : (
                name
              )}
            </span>
          ))}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        {part(t('Early game'), g.early)}
        {part(t('Middle game'), g.middle)}
        {part(t('Late game'), g.late)}
      </div>
      {part(t('Cards that work together'), g.synergies)}
      {part(t('Watch out for'), g.watch_out)}
      {part(t('Mulligan'), g.mulligan)}
      <p className="text-xs text-parchment/40">{t('Written by AI from the card list: check the card text when in doubt.')}</p>
    </>
  )
}
