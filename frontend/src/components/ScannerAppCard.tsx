import QRCode from 'qrcode'
import { ScanLine } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useT } from '../lib/i18n'

/** Aparelho de toque (celular, tablet): abre o scanner aqui mesmo em vez de mostrar o QR code */
const touchDevice = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches

/**
 * Convite para o scanner de cartas do celular (/app), na página da coleção. No computador, um QR
 * code com o endereço do scanner; no celular, o botão que abre o app.
 */
export default function ScannerAppCard() {
  const t = useT()
  const [touch] = useState(touchDevice)
  const [svg, setSvg] = useState('')
  const url = `${window.location.origin}/app/scan`
  useEffect(() => {
    if (touch) return
    let alive = true
    QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0d0b10', light: '#ffffff' } })
      .then((s) => alive && setSvg(s))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [touch, url])

  return (
    <div className="flex items-center gap-4 rounded-xl border border-gold/30 bg-gold/5 p-4">
      {svg ? (
        <div
          className="size-24 shrink-0 overflow-hidden rounded-md border-2 border-parchment/25 [&>svg]:size-full"
          role="img"
          aria-label={t('QR code to open the card scanner')}
          // SVG gerado localmente pela biblioteca a partir do endereço do scanner
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <ScanLine className="h-9 w-9 shrink-0 text-gold" aria-hidden />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold text-parchment">{t('Scan your cards with your phone')}</p>
        <p className="text-sm text-parchment/60">
          {touch
            ? t('Point the camera at each card and it goes into a list; then save them to your collection or to a deck.')
            : t('Point your phone camera at the code (or open upkeeper.online/app on it). Each card read by the camera goes into a list; then save them to your collection or to a deck.')}
        </p>
        {touch && (
          <a href="/app/scan" className="mt-1 inline-flex items-center gap-1.5 rounded-lg btn-ember px-4 py-2 text-sm font-semibold text-ink">
            <ScanLine className="h-4 w-4" aria-hidden />
            {t('Open the scanner')}
          </a>
        )}
      </div>
    </div>
  )
}
