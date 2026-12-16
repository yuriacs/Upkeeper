/**
 * Teclas da mesa trocadas pelo jogador (no navegador e na conta). Cada atalho tem uma tecla padrão ("KeyD",
 * "Shift+KeyH"); aqui fica qual tecla a pessoa aperta no lugar dela. Antes de agir, a mesa traduz a
 * tecla apertada para a padrão (resolveHotkey), então useTableHotkeys só conhece as padrão.
 * Trocar por uma tecla que já tem uso troca as duas de lugar: nenhum atalho fica sem tecla.
 */
import { useSyncExternalStore } from 'react'
import { accountSettingsChanged, onAccountSettings, SETTING_KEYS } from './accountSettings'
import { readJSON, writeJSON } from './storage'

/** Teclas padrão que dá para trocar (as fixas: números, Esc, ?, Tab, Ctrl+Z e Ctrl+A) */
const HOTKEYS = [
  ...[..."XACVMBWFGEDSPZTRYKUHIJLONQ"].map((l) => `Key${l}`),
  ...[..."XCMTPYUEHLOVB"].map((l) => `Shift+Key${l}`),
  'Space',
  'Shift+Space',
  'Backquote',
  'Shift+Backquote',
]
const KNOWN = new Set(HOTKEYS)

/** Tecla escolhida e o que está escrito nela neste teclado (pontuação muda entre ABNT2 e americano) */
type Binding = { combo: string; name?: string }
type Bindings = Record<string, Binding>

const KEY = SETTING_KEYS.hotkeys

function load(): Bindings {
  const saved = readJSON<Bindings>(KEY, {})
  const ok = Object.entries(saved ?? {}).filter(([k, b]) => KNOWN.has(k) && typeof b?.combo === 'string')
  const out = Object.fromEntries(ok)
  // Atalho novo no site cuja tecla padrão a pessoa já usa em outro: ele fica com a tecla que sobrou
  const owner = new Map(Object.entries(out).map(([k, b]) => [b.combo, k]))
  for (const k of HOTKEYS) {
    if (out[k] || !owner.has(k)) continue
    let free = k
    for (let i = 0; owner.has(free) && i < HOTKEYS.length; i++) free = owner.get(free)!
    out[k] = { combo: free }
    owner.set(free, k)
  }
  // Guardado estragado (duas ações na mesma tecla): volta ao padrão
  const used = HOTKEYS.map((k) => out[k]?.combo ?? k)
  return new Set(used).size === used.length ? out : {}
}

let current = load()
let byPressed = index(current)
const listeners = new Set<() => void>()

function index(b: Bindings) {
  return new Map(HOTKEYS.map((k) => [b[k]?.combo ?? k, k]))
}

function apply(next: Bindings) {
  current = next
  byPressed = index(next)
  listeners.forEach((fn) => fn())
}

function commit(next: Bindings) {
  writeJSON(KEY, next)
  apply(next)
  accountSettingsChanged()
}

onAccountSettings('hotkeys', () => apply(load()))

type Pressed = { code: string; shiftKey: boolean }
const comboOf = (e: Pressed) => (e.shiftKey ? 'Shift+' : '') + e.code
const split = (combo: string): Pressed => ({ code: combo.replace('Shift+', ''), shiftKey: combo.startsWith('Shift+') })

/** A tecla apertada, traduzida para a padrão; null = essa tecla não faz mais nada (foi trocada). */
export function resolveHotkey(e: Pressed): Pressed | null {
  const hit = byPressed.get(comboOf(e))
  if (hit) return split(hit)
  if (e.shiftKey) {
    // Shift com uma tecla sem atalho próprio: vale como a tecla sozinha (como sempre foi)
    const base = byPressed.get(e.code)
    if (base && !base.startsWith('Shift+') && !KNOWN.has(`Shift+${base}`)) return { code: base, shiftKey: true }
  }
  return KNOWN.has(comboOf(e)) || KNOWN.has(e.code) ? null : { code: e.code, shiftKey: e.shiftKey }
}

/** Tecla que pode virar atalho: letras, espaço, pontuação, setas e teclado numérico */
export const canBind = (e: KeyboardEvent) =>
  !e.ctrlKey &&
  !e.metaKey &&
  !e.altKey &&
  e.key !== '?' &&
  (/^(Key[A-Z]|Numpad.+|Arrow.+)$/.test(e.code) && e.code !== 'NumpadEnter'
    ? true
    : ['Space', 'Backquote', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', 'IntlBackslash', 'IntlRo',
        'Semicolon', 'Quote', 'Comma', 'Period', 'Slash'].includes(e.code))

/** Troca a tecla de um atalho. Devolve o atalho (padrão) que estava nela e ficou com a antiga, se havia. */
export function rebind(hotkey: string, e: KeyboardEvent): string | null {
  const combo = comboOf(e)
  const old: Binding = current[hotkey] ?? { combo: hotkey }
  if (old.combo === combo) return null
  const other = byPressed.get(combo) ?? null
  const name = /^Key|^Space/.test(e.code) || e.key === 'Dead' ? undefined : e.key
  const next: Bindings = { ...current, [hotkey]: { combo, name } }
  if (other) next[other] = old
  for (const k of Object.keys(next)) if (next[k].combo === k) delete next[k]
  commit(next)
  return other
}

export const resetHotkeys = () => commit({})

const NAMES: Record<string, string> = {
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', IntlBackslash: '\\',
  IntlRo: '/', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
}

type T = (s: string) => string

/** Como mostrar a tecla atual de um atalho ("Shift + H") */
export function hotkeyName(t: T, hotkey: string, b = current): string {
  const { combo, name } = b[hotkey] ?? { combo: hotkey }
  const { code, shiftKey } = split(combo)
  const arrow = code.startsWith('Arrow')
  const key =
    code === 'Space'
      ? t('Space')
      : code.startsWith('Numpad')
        ? `Num ${name ?? code.slice(6)}`
        : ((!arrow && name) || NAMES[code] || code.replace(/^Key/, ''))
  return (shiftKey ? 'Shift + ' : '') + key
}

/**
 * As dicas de tecla dos botões e menus são escritas com a tecla padrão ("D", "Shift+H", "⇧Y"): se ela
 * foi trocada, mostra a nova. O que não for atalho da mesa fica como está.
 */
export function hotkeyHint(t: T, hint: string, b: Bindings): string {
  const m = /^(Shift ?\+? ?|⇧)?(.+)$/.exec(hint)
  if (!m) return hint
  const key = m[2] === '`' ? 'Backquote' : m[2] === 'Space' || m[2] === t('Space') ? 'Space' : `Key${m[2]}`
  const id = (m[1] ? 'Shift+' : '') + key
  return b[id] ? hotkeyName(t, id, b) : hint
}

export function useHotkeys(): Bindings {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => current,
  )
}
