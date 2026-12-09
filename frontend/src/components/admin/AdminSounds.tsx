import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, LoaderCircle, Play, Trash2, Upload, X } from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import {
  MAX_CLIP_BYTES,
  MAX_SOURCE_BYTES,
  MAX_SOURCE_SECONDS,
  MIN_CLIP_SECONDS,
  buildPeaks,
  canEncodeAac,
  decodeFile,
  estimateBytes,
  formatBytes,
  formatTime,
  isStereo,
  makeClip,
  mediaDuration,
  type ClipFormat,
  type ClipOptions,
  type Peaks,
} from '../../lib/audioClip'
import { useI18n } from '../../lib/i18n'
import { playClip } from '../../lib/soundClips'
import type { AdminSound } from '../../lib/types'
import SoundTrimmer from './SoundTrimmer'

/*
 * Painel do admin: os sons do soundboard da mesa. Só daqui se envia som: qualquer arquivo de áudio
 * ou vídeo que o navegador abra, de qualquer duração. O admin escolhe o trecho no editor de corte
 * (SoundTrimmer) e só esse trecho, já pronto, vai para o servidor. Se o navegador não abrir o
 * arquivo, dá para mandar inteiro (o servidor confere se é áudio). Renomear, trocar o emoji, mudar a
 * ordem e apagar valem na hora para todas as mesas.
 */

type Source =
  | { status: 'opening'; file: File }
  | { status: 'ready'; file: File; buffer: AudioBuffer; peaks: Peaks }
  | { status: 'failed'; file: File }

const ACCEPT = 'audio/*,video/*,.mp3,.m4a,.aac,.ogg,.oga,.opus,.wav,.flac,.webm,.mkv,.mp4,.mov'

const defaultName = (file: File) => file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 32)

function useErrors() {
  const { t, lang } = useI18n()
  return (code: string): string =>
    ({
      no_file: t('Choose an audio file.'),
      no_name: t('Give the sound a name.'),
      too_big: t('The file is over {max}.', { max: formatBytes(MAX_CLIP_BYTES, lang) }),
      too_many: t('Too many sounds: delete some first.'),
      full: t('The space for sounds is full: delete some first.'),
      not_audio: t('That file is not audio (MP3, M4A, OGG, WAV, FLAC or WEBM).'),
    })[code] ?? code
}

export default function AdminSounds() {
  const { t, lang } = useI18n()
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['admin', 'sounds'], queryFn: api.adminSounds })
  const [source, setSource] = useState<Source | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [added, setAdded] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  // Cada arquivo escolhido ganha um número: abrir outro no meio do caminho descarta o anterior
  const opening = useRef(0)
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'sounds'] })
    qc.invalidateQueries({ queryKey: ['sounds'] })
  }
  const edit = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof api.editSound>[1] }) => api.editSound(id, patch),
    onSuccess: refresh,
  })
  const remove = useMutation({ mutationFn: (id: string) => api.deleteSound(id), onSuccess: refresh })

  useEffect(() => {
    if (!added) return
    const id = setTimeout(() => setAdded(null), 5000)
    return () => clearTimeout(id)
  }, [added])

  const close = () => {
    opening.current++
    setSource(null)
    if (fileInput.current) fileInput.current.value = ''
  }

  // Abre o arquivo inteiro no navegador; o tamanho e a duração só são conferidos para não travar a aba
  const pick = async (file: File | null) => {
    setError(null)
    if (!file) return
    const id = ++opening.current
    if (file.size > MAX_SOURCE_BYTES) return setError(t('This file is too big to open here (over 1 GB).'))
    setSource({ status: 'opening', file })
    const secs = await mediaDuration(file)
    if (id !== opening.current) return
    if (secs !== null && secs > MAX_SOURCE_SECONDS) {
      setSource(null)
      return setError(
        t('This file is {n} long: the editor opens up to {max} minutes. Cut a shorter piece elsewhere first.', {
          n: formatTime(secs, 0),
          max: MAX_SOURCE_SECONDS / 60,
        }),
      )
    }
    try {
      const buffer = await decodeFile(file)
      if (id !== opening.current) return
      if (buffer.duration < MIN_CLIP_SECONDS) throw new Error('too_short')
      setSource({ status: 'ready', file, buffer, peaks: buildPeaks(buffer) })
    } catch {
      if (id === opening.current) setSource({ status: 'failed', file })
    }
  }

  const sounds = list.data?.sounds ?? []
  const used = list.data?.used_bytes ?? 0
  const maxTotal = list.data?.max_total_bytes ?? 200 * 1024 * 1024
  // Trocar a ordem com o vizinho: os dois ganham posições seguidas
  const move = (s: AdminSound, dir: -1 | 1) => {
    const i = sounds.indexOf(s)
    const other = sounds[i + dir]
    if (!other) return
    sounds.forEach((x, j) => {
      const want = j === i ? i + dir : j === i + dir ? i : j
      if (x.position !== want) edit.mutate({ id: x.id, patch: { position: want } })
    })
  }
  const input = 'rounded-md border border-line bg-ink px-2 py-1 text-sm outline-none focus:border-gold'
  return (
    <section className="space-y-3 rounded-lg border border-line bg-surface/60 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-gold/70">{t('Table soundboard')}</h2>
        {list.data && (
          <span className="text-xs text-parchment/45 tabular-nums">
            {t('{used} of {max} used', { used: formatBytes(used, lang), max: formatBytes(maxTotal, lang) })}
          </span>
        )}
      </div>
      <p className="text-xs text-parchment/50">
        {t('Only admins add sounds. Any audio or video file the browser can open: choose the part you want before sending. Players can mute or stop the sounds at the table.')}
      </p>
      <input ref={fileInput} type="file" accept={ACCEPT} onChange={(e) => void pick(e.target.files?.[0] ?? null)} className="hidden" />
      {!source ? (
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragOver(false)
            void pick(e.dataTransfer.files?.[0] ?? null)
          }}
          className={`flex flex-wrap items-center gap-3 rounded-md border border-dashed px-3 py-3 transition ${
            dragOver ? 'border-gold bg-gold/10' : 'border-line'
          }`}
        >
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md bg-gold px-3 py-1.5 text-sm font-semibold text-ink hover:brightness-110"
          >
            <Upload className="h-4 w-4" aria-hidden />
            {t('Choose a file')}
          </button>
          <span className="text-xs text-parchment/55">{t('Audio or video of any length, or drop it here.')}</span>
        </div>
      ) : source.status === 'opening' ? (
        <div className="flex items-center gap-2 rounded-md border border-line bg-ink/60 px-3 py-4 text-sm text-parchment/70">
          <LoaderCircle className="h-4 w-4 animate-spin text-gold" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{t('Opening {name}…', { name: source.file.name })}</span>
          <button type="button" onClick={close} className="text-xs text-parchment/60 hover:text-parchment">
            {t('Cancel')}
          </button>
        </div>
      ) : (
        <NewSound
          key={`${source.file.name}:${source.file.size}:${source.file.lastModified}`}
          source={source}
          used={used}
          maxTotal={maxTotal}
          onReplace={() => {
            // Limpa antes: escolher de novo o mesmo arquivo também precisa abrir
            if (!fileInput.current) return
            fileInput.current.value = ''
            fileInput.current.click()
          }}
          onClose={close}
          onAdded={(id) => {
            close()
            setAdded(id)
            refresh()
          }}
        />
      )}
      {error && <p className="text-sm text-red-300">{error}</p>}
      {list.isPending ? (
        <p className="text-sm text-parchment/50">{t('Loading…')}</p>
      ) : !sounds.length ? (
        <p className="text-sm text-parchment/50">{t('No sounds yet.')}</p>
      ) : (
        <ul className="divide-y divide-line/60">
          {sounds.map((s, i) => (
            <li
              key={s.id}
              ref={s.id === added ? (el) => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) : undefined}
              className={`flex items-center gap-2 py-1.5 transition-colors ${s.id === added ? 'bg-gold/10' : ''}`}
            >
              <span className="flex flex-col">
                <button type="button" disabled={i === 0} onClick={() => move(s, -1)} aria-label={t('Move up')} className="text-parchment/50 hover:text-gold disabled:opacity-20">
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button type="button" disabled={i === sounds.length - 1} onClick={() => move(s, 1)} aria-label={t('Move down')} className="text-parchment/50 hover:text-gold disabled:opacity-20">
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </span>
              <button type="button" onClick={() => playClip(s.url, 0.8)} aria-label={t('Listen')} className="grid h-7 w-7 place-items-center rounded-md border border-line hover:border-gold hover:text-gold">
                <Play className="h-3.5 w-3.5" />
              </button>
              <input
                defaultValue={s.emoji}
                maxLength={16}
                aria-label={t('Emoji')}
                onBlur={(e) => e.target.value.trim() !== s.emoji && edit.mutate({ id: s.id, patch: { emoji: e.target.value.trim() } })}
                className={`${input} w-12 text-center`}
              />
              <input
                defaultValue={s.name}
                maxLength={32}
                aria-label={t('Name')}
                onBlur={(e) => {
                  const v = e.target.value.trim()
                  if (!v) e.target.value = s.name
                  else if (v !== s.name) edit.mutate({ id: s.id, patch: { name: v } })
                }}
                className={`${input} min-w-0 flex-1`}
              />
              <span className="w-16 text-right text-xs tabular-nums text-parchment/45">{formatBytes(s.size, lang)}</span>
              <button
                type="button"
                onClick={() => {
                  if (confirm !== s.id) {
                    setConfirm(s.id)
                    setTimeout(() => setConfirm((c) => (c === s.id ? null : c)), 3000)
                    return
                  }
                  setConfirm(null)
                  remove.mutate(s.id)
                }}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition ${
                  confirm === s.id ? 'border-red-400 bg-red-500/20 text-red-200' : 'border-line text-parchment/60 hover:border-red-400/60 hover:text-red-300'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                {confirm === s.id ? t('Click again to delete') : t('Delete')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** O som novo: nome, emoji, o editor de corte e o envio do trecho escolhido */
function NewSound({
  source,
  used,
  maxTotal,
  onReplace,
  onClose,
  onAdded,
}: {
  source: Extract<Source, { status: 'ready' | 'failed' }>
  used: number
  maxTotal: number
  onReplace: () => void
  onClose: () => void
  onAdded: (id: string) => void
}) {
  const { t, lang } = useI18n()
  const errorText = useErrors()
  const ready = source.status === 'ready' ? source : null
  const [name, setName] = useState(() => defaultName(source.file))
  const [emoji, setEmoji] = useState('')
  const [clip, setClip] = useState<ClipOptions>(() => ({ start: 0, end: ready?.buffer.duration ?? 0, gain: 1, fadeIn: false, fadeOut: false }))
  const [format, setFormat] = useState<ClipFormat | null>(null)
  const [step, setStep] = useState<'idle' | 'encoding' | 'sending'>('idle')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void canEncodeAac().then((ok) => alive && setFormat(ok ? 'm4a' : 'wav'))
    return () => {
      alive = false
    }
  }, [])
  const stereo = useMemo(() => (ready ? isStereo(ready.buffer) : false), [ready])
  // Para ouvir o arquivo que o navegador não conseguiu abrir no editor (o endereço some junto com o player)
  const rawPlayer = useCallback(
    (el: HTMLAudioElement | null) => {
      if (!el) return
      const url = URL.createObjectURL(source.file)
      el.src = url
      return () => URL.revokeObjectURL(url)
    },
    [source.file],
  )

  const size = ready ? (format ? estimateBytes(clip.end - clip.start, stereo ? 2 : 1, format) : null) : source.file.size
  const tooBig = size !== null && size > MAX_CLIP_BYTES
  const noSpace = size !== null && !tooBig && used + size > maxTotal
  const busy = step !== 'idle'

  const submit = async () => {
    setError(null)
    if (!name.trim()) return setError(errorText('no_name'))
    try {
      let file = source.file
      if (ready) {
        setStep('encoding')
        file = await makeClip(ready.buffer, clip, name, format ?? 'wav')
      }
      if (file.size > MAX_CLIP_BYTES) {
        setStep('idle')
        return setError(errorText('too_big'))
      }
      setStep('sending')
      const sound = await api.uploadSound(file, name.trim(), emoji.trim())
      onAdded(sound.id)
    } catch (err) {
      setStep('idle')
      setError(err instanceof ApiError ? errorText(err.message) : t('Could not prepare the sound.'))
    }
  }

  const input = 'rounded-md border border-line bg-ink px-2 py-1 text-sm outline-none focus:border-gold'
  return (
    <div className="space-y-3 rounded-md border border-line bg-ink/40 p-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold" title={source.file.name}>
            {source.file.name}
          </p>
          <p className="text-xs text-parchment/50">
            {ready
              ? `${formatTime(ready.buffer.duration, 1)} · ${stereo ? t('stereo') : t('mono')} · ${formatBytes(source.file.size, lang)}`
              : formatBytes(source.file.size, lang)}
          </p>
        </div>
        <button type="button" onClick={onReplace} disabled={busy} className="rounded-md border border-line px-2 py-1 text-xs text-parchment/70 hover:border-parchment/40 disabled:opacity-40">
          {t('Another file')}
        </button>
        <button type="button" onClick={onClose} disabled={busy} aria-label={t('Close')} className="grid h-7 w-7 place-items-center rounded-md text-parchment/60 hover:bg-parchment/10 hover:text-parchment disabled:opacity-40">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="🔊" maxLength={16} aria-label={t('Emoji')} className={`${input} w-14 text-center`} />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('Name')} maxLength={32} aria-label={t('Name')} className={`${input} min-w-0 flex-1`} />
      </div>

      {ready ? (
        <SoundTrimmer buffer={ready.buffer} peaks={ready.peaks} value={clip} onChange={setClip} />
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-amber-200/90">
            {t('The browser could not open this file to cut it. You can still send it whole if it is MP3, M4A, OGG, WAV, FLAC or WEBM, up to {max}.', {
              max: formatBytes(MAX_CLIP_BYTES, lang),
            })}
          </p>
          <audio controls ref={rawPlayer} className="h-9 w-full max-w-md" />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <span className="text-xs text-parchment/55 tabular-nums">
          {ready && format && size !== null && t('About {size} as {format}', { size: formatBytes(size, lang), format: format.toUpperCase() })}
        </span>
        {tooBig && <span className="text-xs text-red-300">{t('Too long for one sound (over {max}): shorten the cut.', { max: formatBytes(MAX_CLIP_BYTES, lang) })}</span>}
        {noSpace && (
          <span className="text-xs text-red-300">
            {t('Not enough space left: {used} of {max} used. Delete some sounds first.', { used: formatBytes(used, lang), max: formatBytes(maxTotal, lang) })}
          </span>
        )}
        {error && <span className="text-xs text-red-300">{error}</span>}
        <span className="flex-1" />
        <button type="button" onClick={onClose} disabled={busy} className="rounded-md border border-line px-3 py-1 text-sm text-parchment/80 hover:border-parchment/40 disabled:opacity-40">
          {t('Cancel')}
        </button>
        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy || tooBig || noSpace || (!!ready && !format)}
          className="inline-flex items-center gap-1.5 rounded-md bg-gold px-3 py-1 text-sm font-semibold text-ink hover:brightness-110 disabled:opacity-50"
        >
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
          {step === 'encoding' ? t('Preparing…') : step === 'sending' ? t('Sending…') : t('Add sound')}
        </button>
      </div>
    </div>
  )
}
