/* Seletor de reação: stickers do Upkeeper e emojis (usado no menu da carta e na barra). */
import { EyeOff } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { REACT_EMOJI, STICKERS, stickerLabel, stickerUrl } from '../../lib/tableReactions'
import { updateTableSettings } from '../../lib/tableSettings'

/** Stickers e emojis num quadro; escolher manda a reação (e fecha) */
export function ReactionPicker({ onPick }: { onPick: (r: { sticker?: string; emoji?: string }) => void }) {
  const t = useT()
  return (
    <div className="w-[17.5rem] p-2">
      <div className="grid grid-cols-6 gap-1">
        {STICKERS.map((name) => (
          <button
            key={name}
            type="button"
            title={stickerLabel(t, name)}
            aria-label={stickerLabel(t, name)}
            onClick={() => onPick({ sticker: name })}
            className="grid aspect-square place-items-center rounded-md transition hover:scale-110 hover:bg-parchment/10"
          >
            <img src={stickerUrl(name)} alt="" className="h-10 w-10 object-contain" draggable={false} />
          </button>
        ))}
      </div>
      <div className="mt-1.5 grid grid-cols-8 gap-0.5 border-t border-line pt-1.5">
        {REACT_EMOJI.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => onPick({ emoji: e })}
            className="grid aspect-square place-items-center rounded-md text-xl transition hover:scale-110 hover:bg-parchment/10"
          >
            {e}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => updateTableSettings({ showReactions: false })}
        className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-md border-t border-line pt-2 pb-1 text-xs text-parchment/60 transition hover:text-gold"
      >
        <EyeOff className="h-3.5 w-3.5" aria-hidden />
        {t('Turn reactions off (only on your screen)')}
      </button>
    </div>
  )
}

