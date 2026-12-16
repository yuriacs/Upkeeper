import { Check } from 'lucide-react'
import { useT } from '../lib/i18n'
import { setTheme, THEME_COLOR, themeName, THEMES, useTheme } from '../lib/theme'

/** Bolinhas com as cores do site: um clique troca na hora (só neste navegador) */
export default function ThemePicker({ className = '' }: { className?: string }) {
  const t = useT()
  const theme = useTheme()
  return (
    <div role="radiogroup" aria-label={t('Site colors')} className={`flex flex-wrap gap-2 ${className}`}>
      {THEMES.map((key) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={theme === key}
          aria-label={themeName(t, key)}
          title={themeName(t, key)}
          onClick={() => setTheme(key)}
          style={{ backgroundColor: THEME_COLOR[key] }}
          className={`grid h-7 w-7 place-items-center rounded-full text-black transition hover:scale-110 ${
            theme === key ? 'ring-2 ring-parchment ring-offset-2 ring-offset-ink' : ''
          }`}
        >
          {theme === key && <Check className="h-4 w-4" strokeWidth={3} aria-hidden />}
        </button>
      ))}
    </div>
  )
}
