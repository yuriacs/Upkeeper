/*
 * Idioma do app: inglês ou português (como o site). Começa pelo idioma do celular e a pessoa troca
 * em "Mais". Os textos ficam em inglês no código e a tradução em pt.ts.
 */
import { useSyncExternalStore } from 'react'
import { pt } from './pt'

export type Lang = 'en' | 'pt'

const KEY = 'upkeeper-mobile:lang'

function deviceLang(): Lang {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('pt') ? 'pt' : 'en'
  } catch {
    return 'en'
  }
}

let lang: Lang = (() => {
  try {
    const saved = localStorage.getItem(KEY)
    return saved === 'pt' || saved === 'en' ? saved : deviceLang()
  } catch {
    return deviceLang()
  }
})()
const subs = new Set<() => void>()

export const getLang = () => lang

export function setLang(next: Lang) {
  lang = next
  try {
    localStorage.setItem(KEY, next)
  } catch {
    /* sem armazenamento */
  }
  subs.forEach((fn) => fn())
}

export function translate(text: string, vars?: Record<string, string | number>, to: Lang = lang): string {
  let out = to === 'pt' ? (pt[text] ?? text) : text
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v))
  return out
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (fn) => {
      subs.add(fn)
      return () => void subs.delete(fn)
    },
    () => lang,
  )
}

/** t('texto em inglês', { variavel }) no idioma escolhido (redesenha quando o idioma muda) */
export function useT() {
  const current = useLang()
  return (text: string, vars?: Record<string, string | number>) => translate(text, vars, current)
}
