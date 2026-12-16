/**
 * Cor do site, no navegador e na conta. "gold" é o padrão (dourado no site, laranja na mesa); as outras valem
 * em tudo, inclusive na mesa. As cores ficam no index.css, em html[data-theme='...'].
 */
import { useSyncExternalStore } from 'react'
import { accountSettingsChanged, onAccountSettings, SETTING_KEYS } from './accountSettings'
import { readJSON, writeJSON } from './storage'

export const THEMES = ['gold', 'ember', 'blue', 'green', 'violet', 'rose', 'silver'] as const
export type Theme = (typeof THEMES)[number]

/** Cor da bolinha na escolha (a mesma do --color-gold de cada tema) */
export const THEME_COLOR: Record<Theme, string> = {
  gold: '#ecb93f',
  ember: '#e4572e',
  blue: '#5aa9f5',
  green: '#63c67f',
  violet: '#ab8cf5',
  rose: '#f07aa8',
  silver: '#c8ccd6',
}

export const themeName = (t: (s: string) => string, theme: Theme) =>
  ({
    gold: t('Gold (standard)'),
    ember: t('Ember'),
    blue: t('Island blue'),
    green: t('Forest green'),
    violet: t('Violet'),
    rose: t('Rose'),
    silver: t('Silver'),
  })[theme]

const KEY = SETTING_KEYS.theme
function load(): Theme {
  const saved = readJSON<string>(KEY, 'gold')
  return (THEMES as readonly string[]).includes(saved) ? (saved as Theme) : 'gold'
}
let current = load()
const listeners = new Set<() => void>()

/** Põe o tema no <html> (antes do primeiro desenho da página) e na barra do navegador do celular */
export function applyTheme() {
  const root = document.documentElement
  if (current === 'gold') delete root.dataset.theme
  else root.dataset.theme = current
  const ink = getComputedStyle(root).getPropertyValue('--color-ink').trim()
  if (ink) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', ink)
}

function apply(theme: Theme) {
  current = theme
  applyTheme()
  listeners.forEach((fn) => fn())
}

export function setTheme(theme: Theme) {
  writeJSON(KEY, theme)
  apply(theme)
  accountSettingsChanged()
}

onAccountSettings('theme', () => apply(load()))

export function useTheme(): Theme {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => current,
  )
}
