import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { looksLikeEmoji, SYMBOL_NAME_MAX, symbolKey, useMySymbols } from '../../lib/mySymbols'

const IDEAS = ['🔥', '❄️', '⚡', '💤', '☠️', '🩸', '🕸️', '🌙', '☀️', '🍀', '👑', '💰', '🔒', '🎯', '⏳', '❗']

/**
 * "Meus símbolos" no submenu de símbolos da carta: os que a pessoa criou (clique liga/desliga na
 * carta) e o editor para criar e apagar. Os outros na mesa veem o emoji e o nome.
 */
export function MySymbols({
  active,
  onPick,
  editing,
  onEditing,
}: {
  active: string[]
  onPick: (key: string) => void
  editing: boolean
  onEditing: (on: boolean) => void
}) {
  const t = useT()
  const { symbols, max, ready, failed, save } = useMySymbols(true)
  const [emoji, setEmoji] = useState('')
  const [name, setName] = useState('')
  const icon = emoji.trim()
  const label = name.trim().replace(/\s+/g, ' ')
  const full = symbols.length >= max
  const repeated = symbols.some((s) => s.emoji === icon && s.name === label)
  const valid = ready && looksLikeEmoji(icon) && !!label && !full && !repeated
  const input = 'rounded border border-line bg-ink px-2 py-1 text-xs focus:border-gold focus:outline-none'
  return (
    <div className="mb-2">
      <div className="mb-1 flex items-center justify-between">
        <p className="text-[0.65rem] tracking-wide text-parchment/40 uppercase">{t('My symbols')}</p>
        <button type="button" onClick={() => onEditing(!editing)} className="text-[0.65rem] text-gold hover:underline">
          {editing ? t('Done') : symbols.length ? t('Edit') : t('Create')}
        </button>
      </div>
      {failed && <p className="mb-1 text-[0.7rem] text-red-300">{t('Could not load or save your symbols. Try again.')}</p>}
      {!editing && symbols.length > 0 && (
        <div className="grid max-h-28 grid-cols-6 gap-1 overflow-y-auto">
          {symbols.map((s) => {
            const key = symbolKey(s)
            const on = active.includes(key)
            return (
              <button
                key={key}
                type="button"
                title={s.name}
                aria-label={s.name}
                aria-pressed={on}
                onClick={() => onPick(key)}
                className={`grid h-7 w-7 place-items-center rounded-md border text-sm leading-none transition hover:bg-parchment/10 ${
                  on ? 'border-gold bg-gold/15' : 'border-line hover:border-parchment/40'
                }`}
              >
                {s.emoji}
              </button>
            )
          })}
        </div>
      )}
      {editing && (
        <>
          {symbols.length > 0 && (
            <ul className="mb-2 max-h-40 space-y-0.5 overflow-y-auto">
              {symbols.map((s) => (
                <li key={symbolKey(s)} className="flex items-center gap-2 text-xs">
                  <span className="w-5 text-center text-sm">{s.emoji}</span>
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  <button
                    type="button"
                    onClick={() => save(symbols.filter((x) => x !== s))}
                    aria-label={t('Delete {name}', { name: s.name })}
                    className="rounded p-0.5 text-parchment/50 hover:text-red-300"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {full ? (
            <p className="text-[0.7rem] text-parchment/50">{t('You reached the limit of {n} symbols.', { n: max })}</p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!valid) return
                save([...symbols, { emoji: icon, name: label }])
                setEmoji('')
                setName('')
              }}
            >
              <div className="mb-1.5 grid grid-cols-8 gap-0.5">
                {IDEAS.map((x) => (
                  <button
                    key={x}
                    type="button"
                    onClick={() => setEmoji(x)}
                    aria-label={x}
                    aria-pressed={icon === x}
                    className={`rounded py-0.5 text-sm leading-5 hover:bg-parchment/10 ${icon === x ? 'bg-gold/20' : ''}`}
                  >
                    {x}
                  </button>
                ))}
              </div>
              <div className="flex gap-1">
                <input
                  value={emoji}
                  onChange={(e) => setEmoji(e.target.value)}
                  aria-label={t('Emoji')}
                  title={t('Any emoji (on Windows: Win + .)')}
                  placeholder="😀"
                  maxLength={20}
                  className={`${input} w-10 text-center`}
                />
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-label={t('Symbol name')}
                  placeholder={t('Name')}
                  maxLength={SYMBOL_NAME_MAX}
                  className={`${input} min-w-0 flex-1`}
                />
                <button
                  type="submit"
                  disabled={!valid}
                  aria-label={t('Add symbol')}
                  className="rounded border border-gold/50 px-1.5 text-gold enabled:hover:bg-gold/15 disabled:opacity-35"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
              {icon && !looksLikeEmoji(icon) && (
                <p className="mt-1 text-[0.7rem] text-red-300">{t('Use an emoji, not letters.')}</p>
              )}
            </form>
          )}
        </>
      )}
    </div>
  )
}
