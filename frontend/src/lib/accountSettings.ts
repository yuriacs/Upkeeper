/**
 * Preferências salvas na conta: configurações da mesa, teclas trocadas, cor do site e o mudo. Cada uma
 * continua morando no navegador (a mesa abre na hora e vale sem login); aqui elas sobem para a conta
 * quando mudam e descem quando a pessoa entra ou abre o site em outro computador.
 *
 * Quem manda: a conta. A exceção é uma mudança que este navegador ainda não conseguiu enviar (`dirty`).
 */
import { api } from './api'
import { readJSON, writeJSON } from './storage'
import type { AccountSettings, User } from './types'

/** Nome na conta → chave no navegador (as mesmas em que cada preferência já era guardada) */
export const SETTING_KEYS = {
  table: 'precon-draft:table-settings',
  hotkeys: 'upkeeper:hotkeys',
  theme: 'upkeeper:theme',
  muted: 'precon-draft:table-muted',
} as const
type Name = keyof typeof SETTING_KEYS
const NAMES = Object.keys(SETTING_KEYS) as Name[]

/** De quem são as preferências deste navegador e se falta enviar alguma mudança */
const SYNC_KEY = 'upkeeper:settings-sync'
type Sync = { user: number | null; dirty: boolean }

const reloads = new Map<Name, () => void>()
let user: number | null = null
let timer: number | undefined

/** Quem guarda a preferência diz como relê-la quando ela chega da conta */
export function onAccountSettings(name: Name, reload: () => void) {
  reloads.set(name, reload)
}

function collect(): AccountSettings {
  const out: AccountSettings = {}
  for (const name of NAMES) {
    const value = readJSON<unknown>(SETTING_KEYS[name], null)
    if (value !== null) out[name] = value
  }
  return out
}

/** Chame depois de gravar uma preferência: sobe para a conta um instante depois (arrastar um controle muda muitas vezes) */
export function accountSettingsChanged() {
  if (user === null) return
  writeJSON(SYNC_KEY, { user, dirty: true })
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void push(), 1500)
}

async function push() {
  window.clearTimeout(timer)
  timer = undefined
  const owner = user
  if (owner === null) return
  const sent = collect()
  try {
    await api.saveSettings(sent)
    // Mudou de novo enquanto enviava: o próximo envio leva
    if (owner === user && timer === undefined && JSON.stringify(sent) === JSON.stringify(collect()))
      writeJSON(SYNC_KEY, { user, dirty: false })
  } catch {
    /* sem rede: fica marcado e sobe na próxima mudança ou na próxima visita */
  }
}

// Fechou ou trocou de aba antes do envio: manda já
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer !== undefined) void push()
  })

/** Sessão salva neste navegador, antes de o servidor responder: o que mudar já vale para esta conta */
export function expectAccountSettings(id: number) {
  user = id
}

/** A conta acabou de chegar do servidor (login ou abertura do site) */
export function startAccountSettings(account: User) {
  user = account.id
  const sync = readJSON<Sync>(SYNC_KEY, { user: null, dirty: false })
  const saved = account.settings
  if (sync.user === user && sync.dirty) return void push()
  if (!saved) {
    // Conta que nunca salvou: sobe o que este navegador tem, se a pessoa mudou alguma coisa nele
    if (Object.keys(collect()).length) void push()
    return
  }
  writeJSON(SYNC_KEY, { user, dirty: false })
  for (const name of NAMES) {
    const value = saved[name]
    if (value === undefined || JSON.stringify(value) === JSON.stringify(readJSON(SETTING_KEYS[name], null))) continue
    writeJSON(SETTING_KEYS[name], value)
    reloads.get(name)?.()
  }
}

/** Saiu da conta: as preferências ficam neste navegador, sem subir mais */
export function stopAccountSettings() {
  if (timer !== undefined) window.clearTimeout(timer)
  timer = undefined
  user = null
}
