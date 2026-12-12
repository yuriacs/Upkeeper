import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Gift, UserRound, X } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import { formatReais } from '../lib/pix'
import type { PixCharge } from '../lib/types'
import { useAuthDialog } from './auth/AuthDialog'

const AMOUNTS = [5, 10, 20, 50]

/**
 * Doação por Pix gerado pelo Mercado Pago (backend/accounts/mercadopago.py): cada doação tem o seu
 * QR Code, ligado à conta. Quando o Pix é pago, o apoio é ativado sozinho e esta tela avisa.
 */
export function AutoPixBox() {
  const { t, locale } = useI18n()
  const { user } = useAuth()
  const { openAuth } = useAuthDialog()
  const [amount, setAmount] = useState<number | null>(10)
  const [other, setOther] = useState('')
  const [giving, setGiving] = useState(false)
  const [gift, setGift] = useState<string | null>(null)
  const create = useMutation({
    mutationFn: (cents: number) => api.createPix(cents, giving && gift ? gift : ''),
  })
  const cents = amount !== null ? amount * 100 : Math.round(Number(other.replace(',', '.')) * 100)
  const valid = Number.isFinite(cents) && cents >= 500 && cents <= 100_000

  const chip = (on: boolean) =>
    `rounded-full border px-4 py-1.5 text-sm font-semibold transition ${
      on ? 'border-gold bg-gold text-ink' : 'border-line text-parchment/80 hover:border-gold/60 hover:text-gold'
    }`

  if (create.data) return <PixPayment charge={create.data} onBack={() => create.reset()} />

  const code = create.error instanceof ApiError ? create.error.message : null
  const errorText =
    code === 'gift_not_found'
      ? t('No account with that username.')
      : code === 'too_many'
        ? t('You already have several Pix waiting. Pay one of them or wait an hour.')
        : code === 'amount'
          ? t('Choose an amount from R$ 5 to R$ 1,000.')
          : t('Could not generate the Pix right now. Try again in a moment.')

  return (
    <div className="space-y-5 rounded-xl border border-gold/30 bg-surface/60 p-5 text-left sm:p-6">
      <div className="space-y-1 text-center">
        <p className="font-display text-2xl text-parchment">{t('Donate with Pix')}</p>
        <p className="text-sm text-parchment/60">
          {t('Pay the Pix and the perks are activated on their own, in seconds.')}
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2" role="group" aria-label={t('Amount')}>
        {AMOUNTS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={amount === value}
            onClick={() => setAmount(value)}
            className={chip(amount === value)}
          >
            R$ {value}
          </button>
        ))}
        <button type="button" aria-pressed={amount === null} onClick={() => setAmount(null)} className={chip(amount === null)}>
          {t('Other')}
        </button>
      </div>
      {amount === null && (
        <label className="mx-auto flex max-w-48 items-center gap-2 rounded-lg border border-line bg-ink px-3 py-2 focus-within:border-gold">
          <span className="text-parchment/60">R$</span>
          <input
            inputMode="decimal"
            value={other}
            onChange={(e) => setOther(e.target.value.replace(/[^\d,.]/g, ''))}
            placeholder="15,00"
            aria-label={t('Amount')}
            className="w-full bg-transparent focus:outline-none"
          />
        </label>
      )}
      {user ? (
        <>
          <label className="flex items-center gap-2 text-sm text-parchment/75">
            <input type="checkbox" checked={giving} onChange={(e) => setGiving(e.target.checked)} className="accent-gold" />
            <Gift className="h-4 w-4 text-gold" aria-hidden />
            {t("It's a gift: the 30 days go to a friend")}
          </label>
          {giving && <GiftPicker selected={gift} onSelect={setGift} />}
          {create.isError && <p className="text-sm text-red-400">{errorText}</p>}
          <button
            type="button"
            onClick={() => create.mutate(cents)}
            disabled={!valid || create.isPending || (giving && !gift)}
            className="w-full rounded-lg btn-ember px-4 py-3 font-display text-lg font-bold text-ink transition hover:brightness-110 disabled:opacity-40"
          >
            {!valid
              ? t('Choose an amount from R$ 5 to R$ 1,000.')
              : giving && !gift
                ? t('Choose the friend who gets the gift')
                : giving && gift
                  ? t('Generate Pix of {amount} for {name}', { amount: formatReais(cents, locale), name: gift })
                  : t('Generate Pix of {amount}', { amount: formatReais(cents, locale) })}
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => openAuth('login')}
          className="w-full rounded-lg btn-ember px-4 py-3 font-display text-lg font-bold text-ink transition hover:brightness-110"
        >
          {t('Sign in to donate')}
        </button>
      )}
    </div>
  )
}

/** O QR do Pix gerado, esperando o pagamento (pergunta ao site a cada 5 segundos) */
function PixPayment({ charge, onBack }: { charge: PixCharge; onBack: () => void }) {
  const { t, locale } = useI18n()
  const { updateUser } = useAuth()
  const queryClient = useQueryClient()
  const [svg, setSvg] = useState('')
  const [copied, setCopied] = useState(false)
  const status = useQuery({
    queryKey: ['pix-status', charge.id],
    queryFn: () => api.pixStatus(charge.id),
    refetchInterval: (q) => (q.state.data && q.state.data.status !== 'pending' ? false : 5000),
    refetchIntervalInBackground: true,
  })
  const state = status.data?.status ?? 'pending'
  const paid = state === 'approved' || state === 'done'

  useEffect(() => {
    if (!paid) return
    api.me().then(updateUser).catch(() => {})
    queryClient.invalidateQueries({ queryKey: ['supporter'] })
  }, [paid, updateUser, queryClient])

  useEffect(() => {
    if (charge.qr_code_base64) return
    let alive = true
    QRCode.toString(charge.qr_code, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0d0b10', light: '#ffffff' } })
      .then((s) => alive && setSvg(s))
      .catch(() => alive && setSvg(''))
    return () => {
      alive = false
    }
  }, [charge])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(charge.qr_code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      /* sem permissão: o código continua visível para copiar à mão */
    }
  }

  if (paid) {
    return (
      <div className="space-y-3 rounded-xl border border-emerald-400/40 bg-emerald-400/5 p-6 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-300" aria-hidden />
        <p className="font-display text-2xl text-parchment">{t('Thank you! Pix received.')}</p>
        <p className="text-sm text-parchment/75">
          {charge.gift
            ? t('The perks are already active for {name}.', { name: charge.gift })
            : t('Your perks are already active. Choose them in My account.')}
        </p>
      </div>
    )
  }

  const until = new Date(charge.expires_at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  return (
    <div className="space-y-5 rounded-xl border border-gold/30 bg-surface/60 p-5 text-left sm:p-6">
      <div className="space-y-1 text-center">
        <p className="font-display text-2xl text-parchment">
          {t('Pix of {amount}', { amount: formatReais(charge.amount_cents, locale) })}
        </p>
        <p className="text-sm text-parchment/60">
          {state === 'expired'
            ? t('This Pix expired. Generate a new one.')
            : t('Valid until {time}. Keep this page open: it updates by itself when the Pix is paid.', { time: until })}
        </p>
      </div>
      {state !== 'expired' && (
        <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
          {charge.qr_code_base64 ? (
            <img
              src={`data:image/png;base64,${charge.qr_code_base64}`}
              alt={t('Pix QR code')}
              className="size-44 shrink-0 rounded-lg border-4 border-white bg-white"
            />
          ) : (
            svg && (
              <div
                className="size-44 shrink-0 overflow-hidden rounded-lg border-4 border-white [&>svg]:size-full"
                role="img"
                aria-label={t('Pix QR code')}
                // SVG gerado localmente pela biblioteca a partir do código Pix
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            )
          )}
          <div className="w-full min-w-0 space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-parchment/75">
              <li>{t('Open your bank app and go to Pix.')}</li>
              <li>{t('Scan the QR code, or use "Pix copia e cola" with the code below.')}</li>
              <li>{t('Check the name shown by the bank and confirm.')}</li>
            </ol>
            <button
              type="button"
              onClick={copy}
              className="w-full rounded-lg btn-ember px-4 py-3 font-display text-lg font-bold text-ink transition hover:brightness-110"
            >
              {copied ? t('Code copied!') : t('Copy Pix code')}
            </button>
            <p className="max-h-16 overflow-y-auto rounded-md bg-ink px-3 py-2 font-mono text-[0.65rem] break-all text-parchment/50 select-all">
              {charge.qr_code}
            </p>
            <p className="flex items-center gap-2 text-sm text-parchment/60">
              <span className="h-2 w-2 animate-pulse rounded-full bg-gold" aria-hidden />
              {t('Waiting for the payment…')}
            </p>
          </div>
        </div>
      )}
      <button type="button" onClick={onBack} className="text-sm text-parchment/50 underline hover:text-parchment">
        {state === 'expired' ? t('Generate a new Pix') : t('Change the amount')}
      </button>
    </div>
  )
}

/**
 * Amigo do presente: sugere contas enquanto digita (a partir de 2 letras) e só vale uma conta
 * escolhida da lista, para o presente nunca ir para um nome digitado errado.
 */
function GiftPicker({ selected, onSelect }: { selected: string | null; onSelect: (name: string | null) => void }) {
  const { t } = useI18n()
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  useEffect(() => {
    const id = setTimeout(() => setQuery(text.trim().replace(/^@/, '')), 200)
    return () => clearTimeout(id)
  }, [text])
  const search = useQuery({
    queryKey: ['user-search', query],
    queryFn: () => api.searchUsers(query),
    enabled: query.length >= 2 && !selected,
    staleTime: 60_000,
  })
  const results = search.data?.results ?? []

  if (selected) {
    const person = results.find((r) => r.username === selected)
    return (
      <div className="flex items-center gap-3 rounded-lg border border-emerald-400/40 bg-emerald-400/5 px-3 py-2">
        <AvatarDot url={person?.avatar ?? null} />
        <div className="min-w-0 flex-1 text-sm">
          <p className="text-parchment/60">{t('The 30 days go to')}</p>
          <p className="truncate font-semibold text-parchment">{selected}</p>
        </div>
        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-300" aria-hidden />
        <button
          type="button"
          onClick={() => {
            onSelect(null)
            setText('')
          }}
          aria-label={t('Change friend')}
          className="rounded p-1 text-parchment/50 hover:text-parchment"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    )
  }

  const pick = (name: string) => {
    onSelect(name)
    setText(name)
  }
  const open = query.length >= 2
  return (
    <div className="relative">
      <input
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setActive(0)
        }}
        onKeyDown={(e) => {
          if (!results.length) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((a) => (a + 1) % results.length)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => (a - 1 + results.length) % results.length)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(results[Math.min(active, results.length - 1)].username)
          }
        }}
        placeholder={t("Friend's username")}
        spellCheck={false}
        autoCapitalize="none"
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls="gift-results"
        className="w-full rounded-lg border border-line bg-ink px-3 py-2 text-sm focus:border-gold focus:outline-none"
      />
      {open && (
        <ul
          id="gift-results"
          role="listbox"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line bg-surface shadow-xl"
        >
          {results.map((r, i) => (
            <li key={r.username} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(r.username)}
                className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm ${
                  i === active ? 'bg-gold/10 text-gold' : 'text-parchment/85'
                }`}
              >
                <AvatarDot url={r.avatar} />
                <span className="truncate">{r.username}</span>
              </button>
            </li>
          ))}
          {!results.length && (
            <li className="px-3 py-2 text-sm text-parchment/50">
              {search.isFetching ? t('Searching…') : t('No account with that username.')}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

function AvatarDot({ url }: { url: string | null }) {
  return url ? (
    <img src={url} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
  ) : (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-parchment/40">
      <UserRound className="h-4 w-4" aria-hidden />
    </span>
  )
}
