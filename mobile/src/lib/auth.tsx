/*
 * Conta no app: o token fica no armazenamento seguro do Android (SecureStore), e o login é o mesmo
 * do site (prelogin → auth_key derivada da senha → login). Sair só esquece o token aqui: não
 * desconecta o site, que usa o mesmo token da conta.
 */
import { useQueryClient } from '@tanstack/react-query'
import * as Linking from 'expo-linking'
import * as SecureStore from 'expo-secure-store'
import { disablePush } from './push'
import * as WebBrowser from 'expo-web-browser'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AuthResponse, SocialProvider, User } from '@site/types'
import { prepareRegistration } from './account'
import { api, ApiError, setToken } from './api'
import { translate } from './i18n'
import { deriveAuthKey } from './keys'

const TOKEN = 'upkeeper.token'
const USER = 'upkeeper.user'

type Auth = {
  /** null = ainda lendo o token guardado */
  ready: boolean
  user: User | null
  login: (login: string, password: string) => Promise<void>
  /** Cria a conta; a sessão só começa com startSession, depois de mostrar o código de recuperação */
  register: (username: string, email: string, password: string) => Promise<{ res: AuthResponse; recoveryCode: string }>
  startSession: (res: AuthResponse) => Promise<void>
  /** Login pelo Google/Discord. false = a pessoa fechou a página sem entrar */
  social: (provider: SocialProvider) => Promise<boolean>
  logout: () => void
  /** Troca os dados guardados da conta (depois de mudar a foto ou o nome) */
  updateUser: (user: User) => void
}

const AuthContext = createContext<Auth | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [ready, setReady] = useState(false)
  const [user, setUser] = useState<User | null>(null)

  const logout = useCallback(() => {
    void disablePush(true) // sai do servidor antes de esquecer o token da sessão
    setToken(null)
    setUser(null)
    qc.clear()
    void SecureStore.deleteItemAsync(TOKEN)
    void SecureStore.deleteItemAsync(USER)
  }, [qc])

  useEffect(() => {
    let alive = true
    ;(async () => {
      const [token, saved] = await Promise.all([SecureStore.getItemAsync(TOKEN), SecureStore.getItemAsync(USER)])
      if (!alive) return
      if (token && saved) {
        setToken(token, logout)
        setUser(JSON.parse(saved) as User)
        // Atualiza o nome e a foto por trás; token vencido cai no logout pelo 401
        api
          .me()
          .then((me) => {
            if (!alive) return
            setUser(me)
            void SecureStore.setItemAsync(USER, JSON.stringify(me))
          })
          .catch(() => undefined)
      }
      setReady(true)
    })()
    return () => {
      alive = false
    }
  }, [logout])

  const startSession = useCallback(
    async (res: AuthResponse) => {
      setToken(res.token, logout)
      await SecureStore.setItemAsync(TOKEN, res.token)
      await SecureStore.setItemAsync(USER, JSON.stringify(res.user))
      setUser(res.user)
    },
    [logout],
  )

  const login = useCallback(
    async (login: string, password: string) => {
      const pre = await api.prelogin(login.trim())
      if (pre.scheme === 'legacy' || !pre.salt)
        // Conta antiga: o site faz a troca para a chave derivada no primeiro login de lá
        throw new ApiError(400, translate('Sign in once on the site to update your account, then come back here.'))
      const key = await deriveAuthKey(password, pre.salt, pre.iterations)
      await startSession(await api.login(login.trim(), key))
    },
    [startSession],
  )

  const register = useCallback(async (username: string, email: string, password: string) => {
    const { body, recoveryCode } = await prepareRegistration(username, email, password)
    return { res: await api.register(body), recoveryCode }
  }, [])

  const social = useCallback(
    async (provider: SocialProvider) => {
      const { url, nonce } = await api.oauthStart(provider)
      // A volta passa pela página do site, que devolve o code ao app (upkeeper://oauth?...)
      const result = await WebBrowser.openAuthSessionAsync(url, 'upkeeper://oauth')
      if (result.type !== 'success') return false
      const q = Linking.parse(result.url).queryParams ?? {}
      const code = typeof q.code === 'string' ? q.code : ''
      const state = typeof q.state === 'string' ? q.state : ''
      if (q.error || !code || !state) throw new ApiError(400, 'denied')
      await startSession(await api.oauthComplete(provider, { code, state, nonce }))
      return true
    },
    [startSession],
  )

  const updateUser = useCallback((next: User) => {
    setUser(next)
    void SecureStore.setItemAsync(USER, JSON.stringify(next))
  }, [])

  const value = useMemo(
    () => ({ ready, user, login, register, startSession, social, logout, updateUser }),
    [ready, user, login, register, startSession, social, logout, updateUser],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): Auth {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth fora do AuthProvider')
  return ctx
}
