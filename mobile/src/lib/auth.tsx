/*
 * Conta no app: o token fica no armazenamento seguro do Android (SecureStore), e o login é o mesmo
 * do site (prelogin → auth_key derivada da senha → login). Sair só esquece o token aqui: não
 * desconecta o site, que usa o mesmo token da conta.
 */
import { useQueryClient } from '@tanstack/react-query'
import * as SecureStore from 'expo-secure-store'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { User } from '@site/types'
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
  logout: () => void
}

const AuthContext = createContext<Auth | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [ready, setReady] = useState(false)
  const [user, setUser] = useState<User | null>(null)

  const logout = useCallback(() => {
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

  const login = useCallback(
    async (login: string, password: string) => {
      const pre = await api.prelogin(login.trim())
      if (pre.scheme === 'legacy' || !pre.salt)
        // Conta antiga: o site faz a troca para a chave derivada no primeiro login de lá
        throw new ApiError(400, translate('Sign in once on the site to update your account, then come back here.'))
      const key = await deriveAuthKey(password, pre.salt, pre.iterations)
      const res = await api.login(login.trim(), key)
      setToken(res.token, logout)
      await SecureStore.setItemAsync(TOKEN, res.token)
      await SecureStore.setItemAsync(USER, JSON.stringify(res.user))
      setUser(res.user)
    },
    [logout],
  )

  const value = useMemo(() => ({ ready, user, login, logout }), [ready, user, login, logout])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): Auth {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth fora do AuthProvider')
  return ctx
}
