import { Layers, Library, Menu, ScanLine } from 'lucide-react'
import { Suspense, useEffect } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import PageErrorBoundary from '../components/PageErrorBoundary'
import RecoveryCodeDialog from '../components/RecoveryCodeDialog'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { lazyPage } from '../lib/lazyPage'
import { copies, useScanList } from '../lib/scan/scanList'
import LoginScreen from './LoginScreen'

const ScanPage = lazyPage(() => import('./scan/ScanPage'))
const CollectionPage = lazyPage(() => import('./pages/CollectionPage'))
const DecksPage = lazyPage(() => import('./pages/DecksPage'))
const DeckEditPage = lazyPage(() => import('./pages/DeckEditPage'))
const MorePage = lazyPage(() => import('./pages/MorePage'))

/** Barra de abas embaixo (como num app): Escanear, Coleção, Decks e Mais */
function TabBar() {
  const t = useT()
  const pending = copies(useScanList())
  const tab = ({ isActive }: { isActive: boolean }) =>
    `relative flex flex-1 flex-col items-center gap-0.5 pt-2 pb-1 text-[0.68rem] font-semibold tracking-wide transition ${
      isActive ? 'text-gold' : 'text-parchment/55 hover:text-parchment'
    }`
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-lg">
        <NavLink to="/app/scan" className={tab}>
          <ScanLine className="h-6 w-6" aria-hidden />
          {t('Scan')}
          {pending > 0 && (
            <span className="absolute top-1 left-1/2 ml-2 rounded-full bg-gold px-1.5 text-[0.6rem] font-bold text-ink tabular-nums">{pending}</span>
          )}
        </NavLink>
        <NavLink to="/app/collection" className={tab}>
          <Library className="h-6 w-6" aria-hidden />
          {t('Collection')}
        </NavLink>
        <NavLink to="/app/decks" className={tab}>
          <Layers className="h-6 w-6" aria-hidden />
          {t('Decks')}
        </NavLink>
        <NavLink to="/app/more" className={tab}>
          <Menu className="h-6 w-6" aria-hidden />
          {t('More')}
        </NavLink>
      </div>
    </nav>
  )
}

/**
 * Endereço do site (fora de /app), vindo de um link do formulário de login, por exemplo
 * "Esqueci a senha": abre a página do site de verdade, que este app não tem.
 */
function ToSite() {
  const { pathname, search, hash } = useLocation()
  useEffect(() => window.location.replace(pathname + search + hash), [pathname, search, hash])
  return null
}

export default function App() {
  const t = useT()
  const { user } = useAuth()
  const { pathname } = useLocation()
  if (!/^\/app(\/|$)/.test(pathname)) return <ToSite />
  return (
    <>
      <RecoveryCodeDialog />
      {!user ? (
        <LoginScreen />
      ) : (
        <>
          <main className="min-h-dvh pb-[calc(4rem+env(safe-area-inset-bottom))]">
            <PageErrorBoundary resetKey={pathname}>
              <Suspense fallback={<p className="pt-24 text-center text-parchment/50">{t('Loading…')}</p>}>
                <Routes>
                  <Route path="/app/scan" element={<ScanPage />} />
                  <Route path="/app/collection" element={<CollectionPage />} />
                  <Route path="/app/decks" element={<DecksPage />} />
                  <Route path="/app/decks/new" element={<DeckEditPage />} />
                  <Route path="/app/decks/:id" element={<DeckEditPage />} />
                  <Route path="/app/more" element={<MorePage />} />
                  <Route path="*" element={<Navigate to="/app/scan" replace />} />
                </Routes>
              </Suspense>
            </PageErrorBoundary>
          </main>
          <TabBar />
        </>
      )}
    </>
  )
}
