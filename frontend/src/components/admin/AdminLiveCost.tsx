import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { useI18n } from '../../lib/i18n'

/**
 * Quanto o cursor ao vivo da mesa custa para o servidor: CPU e tráfego, ao lado do total
 * (backend: tables/livecost.py). Junta os últimos dias e o que ainda está na memória.
 */
export default function AdminLiveCost() {
  const { t, locale } = useI18n()
  const cost = useQuery({ queryKey: ['admin', 'live-cost'], queryFn: api.liveCost, refetchInterval: 60_000 })
  if (!cost.data) return null
  const c = cost.data
  const num = (n: number, digits = 1) => n.toLocaleString(locale, { maximumFractionDigits: digits })
  const pct = (n: number | null) => (n === null ? '—' : `${num(n * 100, n < 0.1 ? 2 : 1)}%`)
  const size = (n: number) =>
    n >= 2 ** 30 ? `${num(n / 2 ** 30)} GB` : n >= 2 ** 20 ? `${num(n / 2 ** 20)} MB` : `${num(n / 1024)} KB`
  const time = (s: number) => (s >= 3600 ? `${num(s / 3600)} h` : `${num(s / 60)} min`)
  const cursorBytes = (d: typeof c.total) => d.cursor_in_bytes + d.cursor_out_bytes
  const allBytes = (d: typeof c.total) => cursorBytes(d) + d.game_in_bytes + d.game_out_bytes
  const used = c.by_day.filter((d) => d.cursor_in > 0 || d.game_in > 0).reverse()
  const tiles: [string, string, string][] = [
    [pct(c.share_cpu), t('of the server’s CPU'), t('{cursor} s of {total} s', { cursor: num(c.total.cursor_cpu), total: num(c.total.process_cpu) })],
    [pct(c.share_bytes), t('of the table traffic'), t('{cursor} of {total}', { cursor: size(cursorBytes(c.total)), total: size(allBytes(c.total)) })],
    [
      c.hour_cpu === null ? '—' : `${num(c.hour_cpu)} s`,
      t('CPU per table hour'),
      t('{n}% of one core while the cursors move', { n: c.hour_cpu === null ? '—' : num(c.hour_cpu / 36, 2) }),
    ],
    [
      c.hour_bytes === null ? '—' : size(c.hour_bytes),
      t('traffic per table hour'),
      t('{n} messages received, {m} sent', { n: num(c.total.cursor_in), m: num(c.total.cursor_out) }),
    ],
  ]
  return (
    <section className="space-y-3 rounded-lg border border-line bg-surface/60 p-4">
      <h2 className="text-xs font-semibold tracking-wider text-gold/70 uppercase">
        {t('Live cursors: server cost · {n} days', { n: c.days })}
      </h2>
      {!c.enabled && <p className="text-sm text-amber-300">{t('Live cursors are off on this server (LIVE_CURSORS).')}</p>}
      {c.total.cursor_in === 0 ? (
        <p className="text-sm text-parchment/60">
          {t('No cursor moved at a table yet. The numbers show up after the first game with two people.')}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map(([value, label, note]) => (
            <div key={label} className="rounded-lg border border-line bg-surface/60 px-4 py-3">
              <p className="font-display text-3xl text-parchment tabular-nums">{value}</p>
              <p className="text-sm text-parchment/70">{label}</p>
              <p className="mt-0.5 text-xs text-parchment/45">{note}</p>
            </div>
          ))}
        </div>
      )}
      {used.length > 0 && (
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-right text-xs tabular-nums">
            <thead className="text-parchment/50">
              <tr>
                <th className="py-1 text-left font-normal">{t('Day')}</th>
                <th className="px-2 font-normal">{t('Cursor time')}</th>
                <th className="px-2 font-normal">{t('Cursor CPU')}</th>
                <th className="px-2 font-normal">{t('Server CPU')}</th>
                <th className="px-2 font-normal">{t('Cursor traffic')}</th>
                <th className="pl-2 font-normal">{t('Table traffic')}</th>
              </tr>
            </thead>
            <tbody>
              {used.map((d) => (
                <tr key={d.date} className="border-t border-line">
                  <td className="py-1 text-left">{new Date(`${d.date}T12:00:00`).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })}</td>
                  <td className="px-2">{time(d.cursor_seconds)}</td>
                  <td className="px-2 text-gold">{num(d.cursor_cpu)} s</td>
                  <td className="px-2">{num(d.process_cpu)} s</td>
                  <td className="px-2 text-gold">{size(cursorBytes(d))}</td>
                  <td className="pl-2">{size(allBytes(d))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-parchment/45">
        {t(
          'A table hour counts only the time with some cursor moving. The CPU does not include receiving each network message, so the real cost is a bit higher. To turn it off, set LIVE_CURSORS=False on the server.',
        )}
      </p>
    </section>
  )
}
