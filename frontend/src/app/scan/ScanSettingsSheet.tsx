/* Ajustes do scanner: idioma das cartas, travar uma coleção, câmera, som e vibração, e dicas */
import { useQuery } from '@tanstack/react-query'
import { Lock, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useT } from '../../lib/i18n'
import { loadSets } from '../../lib/scan/scryfall'
import Sheet from '../components/Sheet'
import { useScanPrefs } from '../scanPrefs'
import { listCameras } from '../useCamera'

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-2 px-4 py-3">
      <div>
        <p className="text-sm font-semibold text-parchment">{label}</p>
        {hint && <p className="text-xs text-parchment/50">{hint}</p>}
      </div>
      {children}
    </div>
  )
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <label className="flex items-center justify-between gap-3 px-4 py-3">
      <span className="text-sm font-semibold">{label}</span>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 accent-[#ecb93f]" />
    </label>
  )
}

export default function ScanSettingsSheet({ onClose }: { onClose: () => void }) {
  const t = useT()
  const [prefs, setPrefs] = useScanPrefs()
  const [setQuery, setSetQuery] = useState('')
  const sets = useQuery({ queryKey: ['scan', 'sets'], queryFn: loadSets, staleTime: Infinity })
  const cameras = useQuery({ queryKey: ['scan', 'cameras'], queryFn: listCameras, staleTime: 0 })
  const locked = prefs.setLock ? sets.data?.get(prefs.setLock) : undefined
  const matches = useMemo(() => {
    const q = setQuery.trim().toLowerCase()
    if (!sets.data || q.length < 2) return []
    return [...sets.data.values()]
      .filter((s) => !s.digital && (s.code === q || s.name.toLowerCase().includes(q)))
      .sort((a, b) => (a.code === q ? -1 : b.code === q ? 1 : b.released.localeCompare(a.released)))
      .slice(0, 8)
  }, [sets.data, setQuery])

  const langs = [
    ['auto', t('Automatic (reads the card)')],
    ['en', t('English')],
    ['pt', t('Portuguese')],
  ] as const

  return (
    <Sheet title={t('Scanner settings')} onClose={onClose} tall>
      <div className="divide-y divide-line">
        <Row label={t('Card language')} hint={t('Automatic uses the language printed in the bottom-left corner (cards from 2015 on). Pick one to always use it.')}>
          <div className="flex flex-wrap gap-2">
            {langs.map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setPrefs({ lang: value })}
                className={`rounded-full border px-3 py-1.5 text-sm ${prefs.lang === value ? 'border-gold bg-gold/15 text-gold' : 'border-line text-parchment/70'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </Row>

        <Row label={t('Lock a set')} hint={t('Scanning a whole set? Lock it and every card comes from it.')}>
          {prefs.setLock ? (
            <div className="flex items-center gap-2 rounded-lg border border-gold/50 bg-gold/10 px-3 py-2">
              <Lock className="h-4 w-4 shrink-0 text-gold" aria-hidden />
              {locked?.icon && <img src={locked.icon} alt="" className="h-5 w-5 invert" />}
              <span className="min-w-0 flex-1 truncate text-sm">
                {locked?.name ?? prefs.setLock.toUpperCase()} <span className="uppercase text-parchment/50">({prefs.setLock})</span>
              </span>
              <button type="button" onClick={() => setPrefs({ setLock: '' })} aria-label={t('Unlock')} className="text-parchment/60 hover:text-parchment">
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
          ) : (
            <>
              <input
                value={setQuery}
                onChange={(e) => setSetQuery(e.target.value)}
                placeholder={t('Set name or code')}
                className="w-full rounded-lg border border-line bg-ink px-3 py-2 text-sm text-parchment placeholder:text-parchment/35"
              />
              {matches.length > 0 && (
                <ul className="overflow-hidden rounded-lg border border-line">
                  {matches.map((s) => (
                    <li key={s.code}>
                      <button
                        type="button"
                        onClick={() => {
                          setPrefs({ setLock: s.code })
                          setSetQuery('')
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-parchment/5"
                      >
                        {s.icon && <img src={s.icon} alt="" className="h-5 w-5 invert" />}
                        <span className="min-w-0 flex-1 truncate">{s.name}</span>
                        <span className="text-xs uppercase text-parchment/45">{s.code}</span>
                        <span className="text-xs text-parchment/35">{s.released.slice(0, 4)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Row>

        {(cameras.data?.length ?? 0) > 1 && (
          <Row label={t('Camera')} hint={t('Phones with several lenses: if the image is blurry up close, try another one.')}>
            <select
              value={prefs.camera}
              onChange={(e) => setPrefs({ camera: e.target.value })}
              className="w-full rounded-lg border border-line bg-ink px-3 py-2 text-sm text-parchment"
            >
              <option value="">{t('Default back camera')}</option>
              {cameras.data!.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </Row>
        )}

        <Toggle label={t('Beep when a card is read')} on={prefs.sound} onChange={(sound) => setPrefs({ sound })} />
        <Toggle label={t('Vibrate when a card is read')} on={prefs.vibrate} onChange={(vibrate) => setPrefs({ vibrate })} />

        <Row label={t('Tips for a good scan')}>
          <ul className="list-disc space-y-1 pl-5 text-sm text-parchment/70">
            <li>{t('Fill the frame with the card, upright, with the name in the dashed box.')}</li>
            <li>{t('Good light and no glare on the name (sleeves and foils reflect: tilt a little).')}</li>
            <li>{t('Cards from 2015 on also have the set and number read in the bottom-left corner, so the exact printing comes in.')}</li>
            <li>{t('Older cards: the name is read and the newest printing comes in; tap the card in the list to change it.')}</li>
            <li>{t('Everything is read on your phone: no image leaves it.')}</li>
          </ul>
        </Row>
      </div>
    </Sheet>
  )
}
