/*
 * App do celular (upkeeper.online/app): scanner de cartas, coleção e decks. É uma segunda página
 * do mesmo site (app.html), instalável na tela inicial; usa a mesma conta, a mesma API e o mesmo
 * idioma do site, mas sem a mesa virtual.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import LanguageProvider from '../components/LanguageProvider'
import { addPt } from '../i18n/pt'
import { app as appPt } from '../i18n/pt/app'
import { ApiError, isTransient } from '../lib/api'
import { AuthProvider } from '../lib/auth'
import { guardDomMutations } from '../lib/domGuard'
import { applyTheme } from '../lib/theme'
import 'mana-font/css/mana.min.css'
import '../index.css'
import './app.css'
import App from './App'
import { watchInstall } from './install'

addPt(appPt)
guardDomMutations()
applyTheme()
watchInstall()
// Chegou ao app: o "recarregar para abrir o app" do site (OpenApp em src/App.tsx) cumpriu o papel
try {
  sessionStorage.removeItem('upkeeper:open-app')
} catch {
  /* sem armazenamento */
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => isTransient(err) && count < 7,
      retryDelay: (count) => Math.min(1500 * 2 ** count, 15000),
      staleTime: 30_000,
    },
    mutations: {
      retry: (count, err) => isTransient(err) && !(err instanceof ApiError && err.status === 429) && count < 3,
      retryDelay: (count) => Math.min(3000 * 2 ** count, 15000),
    },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <AuthProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </AuthProvider>
      </LanguageProvider>
    </QueryClientProvider>
  </StrictMode>,
)
