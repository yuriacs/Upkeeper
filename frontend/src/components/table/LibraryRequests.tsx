/*
 * Pedir uma carta do grimório de um oponente (efeitos que roubam do grimório): quem pede escolhe o
 * oponente, se olha só as N do topo ou o grimório todo, e para onde a carta vai (virada para cima no
 * exílio do dono, para você jogar; virada para baixo do seu lado; ou direto no seu campo, sob o seu
 * controle). O dono aceita ou recusa; aceito, quem pediu vê as cartas e escolhe uma.
 */
import { useEffect, useState } from 'react'
import { BookOpen, Eye, EyeOff, Send } from 'lucide-react'
import type { LibraryDest, LibraryRequest, TableCard } from '../../hooks/useTableSocket'
import { useT } from '../../lib/i18n'
import { CardImg } from './CardImg'
import { Modal } from './Modal'

const PLAY = ['play_up', 'play_down', 'play_mine'] as const
const isPlay = (dest: LibraryDest) => dest.startsWith('play_')

const libraryDestLabel = (t: (s: string) => string, dest: LibraryDest) =>
  dest === 'play_up'
    ? t('face up on their battlefield')
    : dest === 'play_down'
      ? t('face down on their battlefield (nobody sees it)')
      : dest === 'play_mine'
        ? t('face down on your battlefield, under your control (only you see it)')
        : dest === 'up'
    ? t('face up (in their exile, you can play it)')
    : dest === 'down'
      ? t('face down on your side')
      : t('onto your battlefield, under your control')

/** O mesmo destino, dito para o dono do grimório */
const ownerDestLabel = (t: (s: string) => string, dest: LibraryDest) =>
  dest === 'play_up'
    ? t('face up on your battlefield')
    : dest === 'play_down'
      ? t('face down on your battlefield (nobody sees it)')
      : dest === 'play_mine'
        ? t('face down on their battlefield, under their control (only they see it)')
        : dest === 'up'
    ? t('face up in your exile (they can play it)')
    : dest === 'down'
      ? t('face down on their side')
      : t('onto their battlefield, under their control')

/** Janela de pedir: oponente, quantas cartas olhar e para onde a escolhida vai */
export function LibraryRequestDialog({
  opponents,
  play = false,
  onSend,
  onClose,
}: {
  opponents: { id: number; name: string }[]
  /** Jogar a carta do topo, sem escolher (o padrão é olhar e pegar uma) */
  play?: boolean
  onSend: (player: number, to: LibraryDest, n: number | null) => void
  onClose: () => void
}) {
  const t = useT()
  const [player, setPlayer] = useState(opponents[0]?.id ?? 0)
  const [all, setAll] = useState(true)
  const [n, setN] = useState(1)
  const [dest, setDest] = useState<LibraryDest>(play ? 'play_up' : 'battlefield')
  const chip = (on: boolean) =>
    `rounded-md border px-3 py-1.5 text-sm transition ${on ? 'border-gold bg-gold/15 text-gold' : 'border-line hover:border-parchment/40'}`
  return (
    <Modal
      narrow
      title={play ? t('Play the top card of an opponent’s library') : t('Take a card from an opponent’s library')}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-parchment/40">
            {t('Cancel')}
          </button>
          <button
            disabled={!player}
            onClick={() => onSend(player, dest, play ? 1 : all ? null : n)}
            className="inline-flex items-center gap-1.5 rounded-md btn-ember px-3 py-1.5 text-sm font-semibold text-ink disabled:opacity-40"
          >
            <Send className="h-4 w-4" aria-hidden />
            {t('Ask')}
          </button>
        </>
      }
    >
      <div className="space-y-4 overflow-y-auto px-4 py-4 text-sm">
        <p className="text-parchment/60">
          {play
            ? t('They have to allow it; then their top card goes straight to the battlefield.')
            : t('For cards that take from another player’s library. They have to allow it; then you choose the card.')}
        </p>
        <fieldset>
          <legend className="mb-1.5 text-parchment/70">{t('Whose library')}</legend>
          <div className="flex flex-wrap gap-1.5">
            {opponents.map((p) => (
              <button key={p.id} type="button" onClick={() => setPlayer(p.id)} className={chip(player === p.id)}>
                {p.name}
              </button>
            ))}
          </div>
        </fieldset>
        {!play && <fieldset>
          <legend className="mb-1.5 text-parchment/70">{t('Look at')}</legend>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setAll(true)} className={chip(all)}>
              {t('The whole library')}
            </button>
            <button type="button" onClick={() => setAll(false)} className={chip(!all)}>
              {t('Only the top cards')}
            </button>
            {!all && (
              <input
                type="number"
                min={1}
                max={99}
                value={n}
                onChange={(e) => setN(Math.max(1, Math.min(99, Math.trunc(Number(e.target.value)) || 1)))}
                aria-label={t('How many from the top')}
                className="w-16 rounded border border-line bg-ink px-2 py-1 text-center focus:border-gold focus:outline-none"
              />
            )}
          </div>
        </fieldset>}
        <fieldset>
          <legend className="mb-1.5 text-parchment/70">{t('The card goes')}</legend>
          <div className="flex flex-col gap-1.5">
            {(play ? PLAY : (['battlefield', 'up', 'down'] as const)).map((d) => (
              <button key={d} type="button" onClick={() => setDest(d)} className={`${chip(dest === d)} text-left`}>
                {libraryDestLabel(t, d)}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
    </Modal>
  )
}

/** Avisos dos pedidos: o dono aceita ou recusa; quem pediu espera, cancela ou, aceito, escolhe */
export function LibraryRequestBanners({
  requests,
  you,
  onAnswer,
  onChoose,
}: {
  requests: LibraryRequest[]
  you: number
  /** from: quem pediu (o dono responde; quem pediu cancela com o próprio id) */
  onAnswer: (from: number, accept: boolean) => void
  onChoose: () => void
}) {
  const t = useT()
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), 1000)
    return () => clearInterval(id)
  }, [])
  const open = requests.filter((r) => r.until + 5 > now)
  if (!open.length) return null
  return (
    <div className="fixed bottom-4 left-4 z-50 [.chat-left_&]:lg:left-[21rem] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2">
      {open.map((r) => {
        const asking = r.to === you
        return (
          <div
            key={r.from}
            role={asking ? 'alertdialog' : 'status'}
            aria-label={t('Library request')}
            className="rounded-xl border border-gold/60 bg-ink/95 p-3 shadow-2xl shadow-black"
          >
            <p className="flex items-center gap-1.5 text-xs font-semibold text-gold">
              <BookOpen className="h-3.5 w-3.5" aria-hidden />
              {t('Library request')}
              <span className="ml-auto font-normal text-parchment/40 tabular-nums">
                {Math.max(0, Math.round(r.until - now))}s
              </span>
            </p>
            <p className="mt-1 text-sm text-parchment">
              {isPlay(r.dest)
                ? asking
                  ? t('{name} asks you to play the top card of your library, {dest}', {
                      name: r.from_name,
                      dest: ownerDestLabel(t, r.dest),
                    })
                  : t('You asked {name} to play the top card of their library', { name: r.to_name })
                : asking
                ? r.n
                  ? t('{name} wants to look at the top {n} cards of your library and take one, {dest}', {
                      name: r.from_name,
                      n: r.n,
                      dest: ownerDestLabel(t, r.dest),
                    })
                  : t('{name} wants to look at your library and take one card, {dest}', {
                      name: r.from_name,
                      dest: ownerDestLabel(t, r.dest),
                    })
                : r.granted
                  ? t('{name} allowed it: choose the card', { name: r.to_name })
                  : r.n
                    ? t('You asked {name} for a card from the top {n} of their library', { name: r.to_name, n: r.n })
                    : t('You asked {name} for a card from their library', { name: r.to_name })}
            </p>
            <div className="mt-2 flex items-center justify-end gap-2">
              {asking && !r.granted && (
                <>
                  <button
                    onClick={() => onAnswer(r.from, false)}
                    className="rounded-md border border-line px-3 py-1 text-sm text-parchment/80 hover:border-red-400/60 hover:text-red-300"
                  >
                    {t('Decline')}
                  </button>
                  <button
                    onClick={() => onAnswer(r.from, true)}
                    className="rounded-md btn-ember px-3 py-1 text-sm font-semibold text-ink hover:brightness-110"
                  >
                    {t('Allow')}
                  </button>
                </>
              )}
              {asking && r.granted && <p className="text-xs text-parchment/50">{t('They are choosing…')}</p>}
              {!asking && (
                <>
                  <button
                    onClick={() => onAnswer(you, false)}
                    className="rounded-md border border-line px-3 py-1 text-sm text-parchment/80 hover:text-red-300"
                  >
                    {t('Cancel')}
                  </button>
                  {r.granted ? (
                    <button
                      onClick={onChoose}
                      className="rounded-md btn-ember px-3 py-1 text-sm font-semibold text-ink hover:brightness-110"
                    >
                      {t('Choose the card')}
                    </button>
                  ) : (
                    <p className="text-xs text-parchment/50">{t('Waiting for an answer…')}</p>
                  )}
                </>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** As cartas do grimório do oponente (já permitido): um clique pega a carta */
export function LibraryPickDialog({
  cards,
  owner,
  dest,
  onPick,
  onClose,
}: {
  cards: TableCard[]
  owner: string
  dest: LibraryDest | null
  onPick: (card: string) => void
  onClose: () => void
}) {
  const t = useT()
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = q ? cards.filter((c) => c.name.toLowerCase().includes(q) || (c.types ?? []).some((x) => x.includes(q))) : cards
  return (
    <Modal
      title={t('{name}’s library', { name: owner })}
      onClose={onClose}
      footer={
        <button onClick={onClose} className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-parchment/40">
          {t('Cancel')}
        </button>
      }
    >
      <div className="flex items-center gap-3 border-b border-line px-4 py-2 text-sm">
        {dest && (
          <span className="inline-flex items-center gap-1.5 text-parchment/60">
            {dest === 'down' ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
            {libraryDestLabel(t, dest)}
          </span>
        )}
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('Search by name or type…')}
          aria-label={t('Search by name or type…')}
          className="ml-auto w-56 rounded border border-line bg-ink px-2 py-1 focus:border-gold focus:outline-none"
        />
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2 overflow-y-auto p-4">
        {shown.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onPick(c.id)}
            title={c.name}
            className="rounded-[6%] transition hover:-translate-y-1 hover:ring-2 hover:ring-gold"
          >
            <CardImg src={c.image} alt={c.name} className="w-full rounded-[6%]" />
          </button>
        ))}
        {!shown.length && <p className="col-span-full py-8 text-center text-parchment/50">{t('No cards')}</p>}
      </div>
    </Modal>
  )
}
