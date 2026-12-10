/*
 * API do Upkeeper (o mesmo backend do site). O app nativo não tem CORS nem cookie: manda o token da
 * conta no cabeçalho, como o site.
 */
import type { CollectionRow } from '@site/collectionImport'
import type {
  AuthResponse,
  BracketDetails,
  CollectionEntry,
  CollectionImportResult,
  CollectionPage,
  DeckAnalysis,
  DeckDetail,
  Draw,
  DrawFilters,
  DeckSummary,
  Friends,
  GlobalStats,
  MyDraw,
  MyStats,
  Paginated,
  PlaygroupDetail,
  PlaygroupInvite,
  PlaygroupSummary,
  Prelogin,
  PublicProfile,
  Season,
  SocialProvider,
  TournamentDetail,
  TournamentSummary,
  User,
  UserDeckSaved,
  Versus,
} from '@site/types'
import type { Registration } from './account'
import { getLang, translate } from './i18n'

/** Servidor da API; EXPO_PUBLIC_API_URL troca só em testes locais (o APK usa sempre a produção) */
export const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://choose-at-random.onrender.com'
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
        // FormData (foto): o próprio fetch põe o multipart com o boundary
        ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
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
  register: (body: Registration['body']) => request<AuthResponse>('/api/auth/register/', json('POST', body)),
  forgotPassword: (email: string) => request<{ sent: true }>('/api/auth/password/forgot/', json('POST', { email })),
  me: () => request<User>('/api/auth/me/'),
  /** Troca o nome de usuário (uma vez por semana) */
  setUsername: (username: string) => request<User>('/api/auth/me/username/', json('PUT', { username })),
  /** Foto de perfil: o arquivo escolhido no aparelho (multipart, campo "file") */
  uploadAvatar: (file: { uri: string; name: string; type: string }) => {
    const body = new FormData()
    body.append('file', file as unknown as Blob)
    return request<{ avatar: string | null }>('/api/auth/me/avatar/', { method: 'POST', body })
  },
  /** Notificações: guarda ou tira o celular (token do serviço de push da Expo) */
  registerPush: (token: string, lang: string) => request<{ ok: boolean }>('/api/auth/me/push/', json('POST', { token, lang })),
  unregisterPush: (token: string) => request<void>('/api/auth/me/push/', json('DELETE', { token })),
  removeAvatar: () => request<{ avatar: string | null }>('/api/auth/me/avatar/', json('DELETE')),
  // Login com Google e Discord pelo app (accounts/oauth.py, modo "app")
  oauthProviders: () => request<{ providers: SocialProvider[] }>('/api/auth/oauth/providers/'),
  oauthStart: (provider: SocialProvider) =>
    request<{ url: string; nonce: string }>(`/api/auth/oauth/${provider}/start/`, json('POST', { mode: 'app' })),
  oauthComplete: (provider: SocialProvider, body: { code: string; state: string; nonce: string }) =>
    request<AuthResponse>(`/api/auth/oauth/${provider}/complete/`, json('POST', body)),

  // Perfil, histórico e ranking
  profile: (username: string) => request<PublicProfile>(`/api/users/${encodeURIComponent(username)}/`),
  versus: (username: string) => request<Versus>(`/api/users/${encodeURIComponent(username)}/versus/`),
  myStats: () => request<MyStats>('/api/auth/me/stats/'),
  myDraws: (page: number) => request<Paginated<MyDraw>>(`/api/auth/me/draws/?page=${page}`),
  stats: (source: 'draws' | 'tables') => request<GlobalStats>(`/api/stats/?source=${source}`),
  season: () => request<Season>('/api/stats/season/'),

  // Amigos
  friends: () => request<Friends>('/api/auth/friends/'),
  addFriend: (username: string) => request<Friends>('/api/auth/friends/', json('POST', { username })),
  acceptFriend: (id: number) => request<Friends>(`/api/auth/friends/${id}/accept/`, json('POST')),
  removeFriend: (id: number) => request<Friends>(`/api/auth/friends/${id}/`, json('DELETE')),
  dismissInvite: (id: number) => request<Friends>(`/api/auth/friends/invites/${id}/`, json('DELETE')),

  // Grupos de jogo
  playgroups: () => request<PlaygroupSummary[]>('/api/playgroups/'),
  createPlaygroup: (name: string) => request<PlaygroupSummary>('/api/playgroups/', json('POST', { name })),
  playgroup: (id: string) => request<PlaygroupDetail>(`/api/playgroups/${encodeURIComponent(id)}/`),
  leavePlaygroup: (id: number) => request<void>(`/api/playgroups/${id}/leave/`, json('POST')),
  playgroupInvite: (code: string) => request<PlaygroupInvite>(`/api/playgroups/join/${encodeURIComponent(code)}/`),
  joinPlaygroup: (code: string) => request<{ id: number }>(`/api/playgroups/join/${encodeURIComponent(code)}/`, json('POST')),
  /** Partida presencial (contador de vida): só conta no ranking do grupo */
  recordGame: (id: number, players: { user: number; won: boolean }[], turns: number) =>
    request<PlaygroupDetail>(`/api/playgroups/${id}/games/`, json('POST', { players, turns })),
  deleteGame: (id: number, game: number) => request<PlaygroupDetail>(`/api/playgroups/${id}/games/${game}/`, json('DELETE')),

  myCollection: (params: Record<string, string>) => request<CollectionPage>(`/api/me/collection/?${new URLSearchParams(params)}`),
  importCollection: (rows: CollectionRow[]) =>
    request<CollectionImportResult>('/api/me/collection/import/', json('POST', { rows, replace: false })),
  editCollectionCard: (id: number, quantity: number) =>
    request<CollectionEntry | undefined>(`/api/me/collection/${id}/`, json('PATCH', { quantity })),
  removeCollectionCard: (id: number) => request<void>(`/api/me/collection/${id}/`, { method: 'DELETE' }),
  collectionNames: () => request<{ names: string[] }>('/api/me/collection/names/'),

  myDecks: () => request<DeckSummary[]>('/api/me/decks/'),
  /** Bracket e nível de poder de uma lista (o mesmo do deckbuilder do site) */
  deckEstimate: (cards: { name: string; oracle_id: string | null; qty: number; cmc: number; land: boolean; commander: boolean }[]) =>
    request<{ bracket: number | null; bracket_details: BracketDetails; analysis: DeckAnalysis }>('/api/deck-estimate/', json('POST', { cards })),

  // Torneios (criar, começar e lançar resultado ficam no site)
  tournaments: () => request<{ tournaments: TournamentSummary[] }>('/api/tournaments/'),
  tournament: (id: string) => request<TournamentDetail>(`/api/tournaments/${encodeURIComponent(id)}/`),
  tournamentAction: (id: number, action: 'join' | 'leave') => request<TournamentDetail>(`/api/tournaments/${id}/${action}/`, json('POST')),

  // Sorteio de precons para uma mesa presencial (o token de quem criou marca o vencedor)
  draw: (names: string[], filters: DrawFilters) => request<Draw>('/api/draw/', json('POST', { mode: 'precon', names, filters })),
  setDrawResult: (code: string, winner: number | null, token?: string) =>
    request<Draw>(`/api/draw/${encodeURIComponent(code)}/result/`, {
      ...json('POST', { winner }),
      headers: token ? { 'X-Draw-Token': token } : undefined,
    }),
  myDeck: (id: string) => request<DeckDetail>(`/api/me/decks/${encodeURIComponent(id)}/`),
  saveMyDeck: (data: { name: string; decklist: string; commanders: string[] }, id?: string) =>
    request<UserDeckSaved>(id ? `/api/me/decks/${encodeURIComponent(id)}/` : '/api/me/decks/', json(id ? 'PUT' : 'POST', data)),
  deleteMyDeck: (id: string) => request<void>(`/api/me/decks/${encodeURIComponent(id)}/`, json('DELETE')),
}
