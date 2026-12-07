/*
 * API do Upkeeper (o mesmo backend do site). O app nativo não tem CORS nem cookie: manda o token da
 * conta no cabeçalho, como o site.
 */
import type { CollectionRow } from '@site/collectionImport'
import type {
  AuthResponse,
  CollectionEntry,
  CollectionImportResult,
  CollectionPage,
  DeckDetail,
  DeckSummary,
  Prelogin,
  User,
  UserDeckSaved,
} from '@site/types'
import { getLang, translate } from './i18n'

export const API_URL = 'https://choose-at-random.onrender.com'
export const SITE_URL = 'https://www.upkeeper.online'

let token: string | null = null
let onUnauthorized: (() => void) | null = null

export function setToken(value: string | null, onExpired?: () => void) {
  token = value
  onUnauthorized = onExpired ?? null
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'Accept-Language': getLang() === 'pt' ? 'pt-BR' : 'en',
        ...(token ? { Authorization: `Token ${token}` } : {}),
        ...init?.headers,
      },
    })
  } catch {
    throw new ApiError(0, translate("Couldn't reach the server. Check your connection and try again."))
  }
  if (res.status === 401 && token) onUnauthorized?.()
  if (!res.ok) {
    let message =
      res.status >= 500 ? translate('The server is unavailable right now. Try again in a moment.') : translate('Error {status}', { status: res.status })
    try {
      const body = await res.json()
      if (body?.detail) message = body.detail
      else if (body && typeof body === 'object') {
        const first = Object.values(body).flat()[0]
        if (typeof first === 'string') message = first
      }
    } catch {
      /* resposta sem JSON */
    }
    throw new ApiError(res.status, message)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
})

export const api = {
  prelogin: (login: string) => request<Prelogin>('/api/auth/prelogin/', json('POST', { login })),
  login: (login: string, authKey: string) => request<AuthResponse>('/api/auth/login/', json('POST', { login, auth_key: authKey })),
  me: () => request<User>('/api/auth/me/'),

  myCollection: (params: Record<string, string>) => request<CollectionPage>(`/api/me/collection/?${new URLSearchParams(params)}`),
  importCollection: (rows: CollectionRow[]) =>
    request<CollectionImportResult>('/api/me/collection/import/', json('POST', { rows, replace: false })),
  editCollectionCard: (id: number, quantity: number) =>
    request<CollectionEntry | undefined>(`/api/me/collection/${id}/`, json('PATCH', { quantity })),
  removeCollectionCard: (id: number) => request<void>(`/api/me/collection/${id}/`, { method: 'DELETE' }),
  collectionNames: () => request<{ names: string[] }>('/api/me/collection/names/'),

  myDecks: () => request<DeckSummary[]>('/api/me/decks/'),
  myDeck: (id: string) => request<DeckDetail>(`/api/me/decks/${encodeURIComponent(id)}/`),
  saveMyDeck: (data: { name: string; decklist: string; commanders: string[] }, id?: string) =>
    request<UserDeckSaved>(id ? `/api/me/decks/${encodeURIComponent(id)}/` : '/api/me/decks/', json(id ? 'PUT' : 'POST', data)),
  deleteMyDeck: (id: string) => request<void>(`/api/me/decks/${encodeURIComponent(id)}/`, json('DELETE')),
}
