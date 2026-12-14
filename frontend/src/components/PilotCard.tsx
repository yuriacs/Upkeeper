import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Check, Copy, Heart, KeyRound, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, apiUrl } from '../lib/api'
import { useT } from '../lib/i18n'

type PilotState = Awaited<ReturnType<typeof api.pilotKey>>

/** Endereço do servidor MCP da IA (o backend; em desenvolvimento, o mesmo endereço do site) */
const mcpUrl = () => new URL(apiUrl('/api/mcp'), window.location.origin).href

/** Pedido para colar no assistente depois de conectar (em inglês: é o que a IA lê melhor) */
const PROMPT =
  'You are my AI opponent on Upkeeper. Use the upkeeper tools: call get_assignment, then keep calling ' +
  'wait_for. When it is your turn, or I talk to you, read get_board and play by the server instructions. ' +
  'Keep going until the game ends.'

function CopyBox({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  return (
    <div className="flex items-start gap-2 rounded-md border border-line bg-ink/60 p-2">
      <code className="min-w-0 flex-1 break-all whitespace-pre-wrap text-xs text-parchment/85">{text}</code>
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(text)
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        }}
        title={label}
        aria-label={label}
        className="shrink-0 rounded border border-line p-1 text-parchment/70 transition hover:border-gold hover:text-gold"
      >
        {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
      </button>
    </div>
  )
}

/**
 * Minha IA (beta): a chave com que o assistente da pessoa (Claude, ChatGPT...) joga o segundo lugar
 * da mesa de treino pelo servidor MCP do Upkeeper. A chave aparece uma vez só, ao criar.
 * Só apoiadores com o apoio ativo (o servidor confere): com o apoio vencido a chave fica guardada,
 * para de valer e volta a valer ao renovar.
 */
export default function PilotCard() {
  const t = useT()
  const qc = useQueryClient()
  const current = useQuery({ queryKey: ['pilot-key'], queryFn: api.pilotKey })
  const [name, setName] = useState('')
  const [fresh, setFresh] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const create = useMutation({
    mutationFn: (n: string) => api.createPilotKey(n),
    onSuccess: (made) => {
      setFresh(made.key)
      qc.setQueryData(['pilot-key'], (old: PilotState | undefined) => ({
        ...old,
        allowed: old?.allowed ?? true,
        pilot: { name: made.name, prefix: made.prefix, created_at: made.created_at },
      }))
    },
  })
  const revoke = useMutation({
    mutationFn: api.revokePilotKey,
    onSuccess: () => {
      setFresh(null)
      setConfirmDelete(false)
      qc.setQueryData(['pilot-key'], (old: PilotState | undefined) => ({ ...old, allowed: old?.allowed ?? false, pilot: null }))
    },
  })
  const pilot = current.data?.pilot
  const allowed = current.data?.allowed === true
  const upkeeper = current.data?.upkeeper
  const key = fresh ?? 'upk_ai_…'
  const command = `claude mcp add --transport http upkeeper ${mcpUrl()} --header "Authorization: Bearer ${key}"`

  return (
    <div className="space-y-3 rounded-lg border border-line bg-surface/60 p-4">
      <div>
        <p className="flex items-center gap-2 font-semibold">
          <Bot className="h-4 w-4 text-gold" aria-hidden />
          {t('My AI')}
          <span className="rounded-full border border-gold/40 px-1.5 text-[10px] uppercase tracking-wide text-gold">
            beta
          </span>
        </p>
        <p className="text-sm text-parchment/60">
          {t(
            'Play practice games against your own AI: Claude, ChatGPT or any assistant that connects to MCP servers. It runs on your AI subscription; Upkeeper only gives it a seat.',
          )}
        </p>
      </div>

      {current.data && !allowed && (
        <div className="space-y-1.5 rounded-md border border-gold/30 bg-gold/5 p-3 text-sm">
          <p className="text-parchment/80">
            {pilot
              ? t('Your support has ended, so your AI is paused. Your key is kept and works again when you renew.')
              : t('My AI is for supporters: any donation unlocks it while your support lasts.')}
          </p>
          <Link
            to="/support"
            className="inline-flex items-center gap-1.5 font-semibold text-gold hover:underline"
          >
            <Heart className="h-3.5 w-3.5" aria-hidden />
            {t('Become a supporter')}
          </Link>
        </div>
      )}

      {allowed && !pilot && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) create.mutate(name.trim())
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={30}
            placeholder={t('Name your AI')}
            className="min-w-0 flex-1 rounded-lg border border-line bg-ink px-3 py-2 text-sm focus:border-gold focus:outline-none"
          />
          <button
            type="submit"
            disabled={!name.trim() || create.isPending}
            className="rounded-lg bg-gold px-4 py-2 text-sm font-semibold text-ink transition hover:brightness-110 disabled:opacity-40"
          >
            {t('Create my AI')}
          </button>
        </form>
      )}

      {pilot && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <KeyRound className="h-4 w-4 text-parchment/50" aria-hidden />
          <span className="font-semibold text-parchment">{pilot.name}</span>
          <code className="text-xs text-parchment/50">{pilot.prefix}…</code>
          <span className="ml-auto flex gap-2">
            {allowed && (
              <button
                type="button"
                onClick={() => create.mutate(pilot.name)}
                disabled={create.isPending}
                className="rounded-md border border-line px-2.5 py-1 text-xs text-parchment/80 hover:border-gold hover:text-gold"
              >
                {t('New key')}
              </button>
            )}
            {confirmDelete ? (
              <button
                type="button"
                onClick={() => revoke.mutate()}
                disabled={revoke.isPending}
                className="rounded-md border border-red-400/60 px-2.5 py-1 text-xs text-red-300 hover:bg-red-400/10"
              >
                {t('Delete for real')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                title={t('Delete')}
                aria-label={t('Delete')}
                className="rounded-md border border-line p-1.5 text-parchment/60 hover:border-red-400/60 hover:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </span>
        </div>
      )}

      {fresh && (
        <div className="space-y-1.5 rounded-md border border-amber-300/40 bg-amber-300/5 p-3">
          <p className="text-sm font-semibold text-amber-200">{t('Your key — copy it now, it is shown only once')}</p>
          <CopyBox text={fresh} label={t('Copy')} />
          <p className="text-xs text-parchment/55">
            {t('Anyone with this key can play your AI’s seat. Lost it or leaked it? Create a new key: the old one stops working.')}
          </p>
        </div>
      )}

      {upkeeper?.enabled && (
        <div className="space-y-1 rounded-md border border-sky-300/30 bg-sky-400/5 p-3 text-sm">
          <p className="font-semibold text-sky-200">{t('No AI of your own? Play against the Upkeeper AI')}</p>
          <p className="text-parchment/70">
            {t(
              'At a practice table, or at a casual table you opened, press “Play against the Upkeeper AI”. It plays with Google’s Gemini and Upkeeper pays for it, so supporters get {n} games a day.',
              { n: upkeeper.daily },
            )}
          </p>
          {allowed && (
            <p className="text-xs text-parchment/55">
              {t('{left} of {n} games left today.', { left: upkeeper.left, n: upkeeper.daily })}
            </p>
          )}
        </div>
      )}

      {(create.isError || revoke.isError) && (
        <p className="text-sm text-red-400">{(create.error ?? revoke.error)?.message}</p>
      )}

      {pilot && allowed && (
        <details className="group text-sm">
          <summary className="cursor-pointer text-gold hover:underline">{t('How to play against it')}</summary>
          <ol className="mt-2 list-decimal space-y-2.5 pl-5 text-parchment/75">
            <li>
              {t('Connect your assistant. With Claude Code, run this in a terminal:')}
              <CopyBox text={command} label={t('Copy')} />
              <span className="block text-xs text-parchment/55">
                {t(
                  'ChatGPT (developer mode), Cursor, VS Code and other MCP apps: add a server with this address and your key as a Bearer token:',
                )}
              </span>
              <CopyBox text={mcpUrl()} label={t('Copy')} />
            </li>
            <li>
              {t(
                'Open a practice table, load a deck for the second seat (Play as…), then press “Hand this seat to my AI”. Or, at a casual table you opened, press “Bring my AI to a free seat” and pick its deck.',
              )}
            </li>
            <li>
              {t('Ask your assistant to play:')}
              <CopyBox text={PROMPT} label={t('Copy')} />
            </li>
          </ol>
          <p className="mt-2 text-xs text-parchment/55">
            {t(
              'Your AI sees only what an opponent would see, cannot change your life (it tells you the damage) and waits while you press Alert. Upkeeper has no rules engine: it plays like a person, and may make mistakes. Tell it in chat.',
            )}
          </p>
        </details>
      )}
    </div>
  )
}
