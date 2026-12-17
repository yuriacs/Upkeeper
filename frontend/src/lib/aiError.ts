import { ApiError } from './api'

type T = (s: string, v?: Record<string, string | number>) => string

/** Mensagem dos erros da IA (o servidor manda um código; o texto é daqui) */
export function aiError(t: T, err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 429) return t('You used all of today’s AI requests. Try again tomorrow.')
    if (err.status === 503) return t('The AI is off on the site right now.')
    if (err.status === 502) return t('The AI did not answer. Try again in a moment.')
    return err.message
  }
  return t('The AI did not answer. Try again in a moment.')
}
