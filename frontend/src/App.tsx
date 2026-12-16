import { Suspense, useEffect, useRef, useState } from 'react'
import ThemePicker from './components/ThemePicker'
import { Award, Boxes, ChevronDown, Dices, Gamepad2, GraduationCap, Heart, History, Layers, Library, LogOut, Medal, Package, Palette, PlayCircle, Shield, Sparkles, Swords, Trophy, UserRound, Users, UsersRound } from 'lucide-react'
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Logo from './components/Logo'
import NavMenu, { type NavItem } from './components/NavMenu'
import { AuthDialogProvider, useAuthDialog } from './components/auth/AuthDialog'
import PageErrorBoundary from './components/PageErrorBoundary'
import RequireAuth from './components/RequireAuth'
import RecoveryCodeDialog from './components/RecoveryCodeDialog'
import AchievementToasts from './components/AchievementToasts'
import InviteToasts from './components/InviteToasts'
import MatchQueue from './components/MatchQueue'
import { useScrollReveal } from './hooks/useScrollReveal'
import { useAuth } from './lib/auth'
import { useI18n, useT } from './lib/i18n'
import { lazyPage } from './lib/lazyPage'
import { legacyRedirect } from './lib/paths'
import { featuredRecapYear } from './lib/recap'
import { api } from './lib/api'
import { useQuery } from '@tanstack/react-query'
import { whileActive } from './lib/idle'
import { readJSON } from './lib/storage'
import { TUTORIAL_DONE_KEY } from './lib/tutorial/progress'

// A página inicial vem no pacote principal; as outras são baixadas quando alguém abre
const AccountPage = lazyPage(() => import('./pages/AccountPage'))
const AdminPage = lazyPage(() => import('./pages/AdminPage'))
const AdminGamesPage = lazyPage(() => import('./pages/AdminGamesPage'))
const CatalogPage = lazyPage(() => import('./pages/CatalogPage'))
const ChangelogPage = lazyPage(() => import('./pages/ChangelogPage'))
const CreditsPage = lazyPage(() => import('./pages/CreditsPage'))
const DeckEditorPage = lazyPage(() => import('./pages/DeckEditorPage'))
const DeckBuilderPage = lazyPage(() => import('./pages/DeckBuilderPage'))
const DeckPage = lazyPage(() => import('./pages/DeckPage'))
const DrawPage = lazyPage(() => import('./pages/DrawPage'))
const FriendsPage = lazyPage(() => import('./pages/FriendsPage'))
const GeneratorPage = lazyPage(() => import('./pages/GeneratorPage'))
const ForgotPasswordPage = lazyPage(() => import('./pages/ForgotPasswordPage'))
const LoginPage = lazyPage(() => import('./pages/LoginPage'))
const OAuthCallbackPage = lazyPage(() => import('./pages/OAuthCallbackPage'))
const MyDrawsPage = lazyPage(() => import('./pages/MyDrawsPage'))
const ReplaysPage = lazyPage(() => import('./pages/ReplaysPage'))
const ReplayPage = lazyPage(() => import('./pages/ReplayPage'))
const NotFoundPage = lazyPage(() => import('./pages/NotFoundPage'))
const PoolPage = lazyPage(() => import('./pages/PoolPage'))
const CollectionPage = lazyPage(() => import('./pages/CollectionPage'))
const PrivacyPage = lazyPage(() => import('./pages/PrivacyPage'))
const ProfilePage = lazyPage(() => import('./pages/ProfilePage'))
const RecapPage = lazyPage(() => import('./pages/RecapPage'))
const PlaygroupsPage = lazyPage(() => import('./pages/PlaygroupsPage'))
const PlaygroupJoin = lazyPage(() => import('./pages/PlaygroupsPage').then((m) => ({ default: m.PlaygroupJoin })))
const PlaygroupPage = lazyPage(() => import('./pages/PlaygroupPage'))
const CubesPage = lazyPage(() => import('./pages/CubesPage'))
const CubePage = lazyPage(() => import('./pages/CubesPage').then((m) => ({ default: m.CubePage })))
const DraftPage = lazyPage(() => import('./pages/DraftPage'))
// Abrir boosters por diversão: aberta a todos, sem servidor
const PackOpeningPage = lazyPage(() => import('./pages/PackOpeningPage'))
const SocialPage = lazyPage(() => import('./pages/SocialPage'))
const RankingPage = lazyPage(() => import('./pages/RankingPage'))
const RankingHelpPage = lazyPage(() => import('./pages/RankingHelpPage'))
const GeneratorHelpPage = lazyPage(() => import('./pages/GeneratorHelpPage'))
const ResetPasswordPage = lazyPage(() => import('./pages/ResetPasswordPage'))
const RoomPage = lazyPage(() => import('./pages/RoomPage'))
const SupportPage = lazyPage(() => import('./pages/SupportPage'))
const TablePage = lazyPage(() => import('./pages/TablePage'))
// Página inicial: só a tela das mesas (a mesa em si carrega ao entrar numa)
const TableLobby = lazyPage(() => import('./pages/TableLobby'))
// Partida tutorial contra o Upkeeper: aberta a todos, sem servidor
const TutorialPage = lazyPage(() => import('./pages/TutorialPage'))
const TournamentsPage = lazyPage(() => import('./pages/TournamentsPage'))
const TournamentPage = lazyPage(() => import('./pages/TournamentPage'))
// Pré-release: abrir o kit e montar o deck
const SealedKitPage = lazyPage(() => import('./pages/SealedKitPage'))
const HomePage = lazyPage(() => import('./pages/HomePage'))

/** Endereço antigo, em português (/table/ABC, /draw...): vai para o novo; senão, página não encontrada */
/**
 * O app do celular (/app) é outra página (app.html). Quem chega a ele por dentro do site (a volta do
 * login com Google ou Discord, por exemplo) recarrega o endereço para o servidor entregar o app. Se
 * o servidor devolver o site de novo, mostra "não encontrada" em vez de recarregar sem parar.
 */
const OPEN_APP = 'upkeeper:open-app'
function OpenApp() {
  const { pathname, search, hash } = useLocation()
  const target = pathname + search + hash
  const [looped] = useState(() => {
    try {
      return sessionStorage.getItem(OPEN_APP) === target
    } catch {
      return false
    }
  })
  useEffect(() => {
    if (looped) return
    try {
      sessionStorage.setItem(OPEN_APP, target)
    } catch {
      /* sem sessionStorage: recarrega mesmo assim */
    }
    window.location.replace(target)
  }, [looped, target])
  return looped ? <NotFoundPage /> : null
}

function LegacyOrNotFound() {
  const { pathname, search, hash } = useLocation()
  const to = legacyRedirect(pathname, search, hash)
  return to ? <Navigate to={to} replace /> : <NotFoundPage />
}

// Links do menu: condensados e maiúsculos (como os títulos), com um marcador dourado no ativo
const linkClass = ({ isActive }: { isActive: boolean }) =>
  `nav-link font-display relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 text-[1.05rem] tracking-[0.08em] transition-colors hover:text-gold after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-gold after:shadow-[0_0_10px_rgb(var(--gold-rgb)/0.8)] after:transition-opacity ${
    isActive ? 'text-parchment after:opacity-100' : 'text-parchment/80 after:opacity-0'
  }`

function AccountNav({ compact = false }: { compact?: boolean }) {
  const { user, ready, logout } = useAuth()
  const t = useT()
  const { openAuth } = useAuthDialog()
  if (!ready) return null
  if (!user)
    return (
      <span className={`flex items-center gap-2 ${compact ? 'flex-wrap' : ''}`}>
        <button
          type="button"
          onClick={() => openAuth('register')}
          className="rounded-full border border-gold/60 bg-ink/85 px-4 py-1.5 text-center text-[0.95rem] font-semibold whitespace-nowrap text-gold backdrop-blur transition hover:border-gold hover:bg-[#1d1708]"
        >
          {t('Create account')}
        </button>
        <button
          type="button"
          onClick={() => openAuth('login')}
          className="btn-ember rounded-full px-5 py-1.5 text-center text-[0.95rem] font-semibold whitespace-nowrap transition hover:brightness-110"
        >
          {t('Sign in')}
        </button>
      </span>
    )
  if (!compact) return <UserMenu />
  return (
    <>
      <NavLink to="/history" className={linkClass} title={t('My history')}>
        <History className="nav-icon" aria-hidden />
        <span className={compact ? '' : 'hidden xl:inline'}>{t('My history')}</span>
      </NavLink>
      <FriendsLink compact={compact} />
      <NavLink to="/playgroups" className={linkClass}>
        <UsersRound className="nav-icon" aria-hidden />
        {t('Playgroups')}
      </NavLink>
      {user.is_admin && (
        <NavLink to="/admin" className={linkClass} title={t('Admin')}>
          <Shield className="nav-icon" aria-hidden />
          <span className={compact ? '' : 'hidden xl:inline'}>{t('Admin')}</span>
        </NavLink>
      )}
      <span className={`flex items-center gap-2 ${compact ? 'justify-between' : ''}`}>
        <Link
          to="/account"
          className="max-w-40 truncate rounded-full border border-parchment/30 px-2.5 py-1 text-xs font-semibold text-parchment transition hover:bg-parchment/10"
          title={t('My account')}
        >
          {user.username}
        </Link>
        <button onClick={logout} className="whitespace-nowrap text-parchment/65 transition-colors hover:text-gold">
          {t('Sign out')}
        </button>
      </span>
    </>
  )
}

/**
 * Computador: a conta num menu sob o nome (Meu histórico, Amigos, Painel, Minha conta, Sair; a
 * Minha pool e os modos de jogo ficam nos links principais). Assim a faixa do topo cabe em qualquer largura, mesmo com todos os links de quem entrou.
 */
function UserMenu() {
  const { user, logout } = useAuth()
  const t = useT()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  // A cada 30 s: também mantém você "online" para os amigos e traz convites para mesa
  const { data } = useQuery({ queryKey: ['friends'], queryFn: api.friends, refetchInterval: whileActive(30_000) })
  const pending = data?.incoming.length ?? 0
  const [lastPath, setLastPath] = useState(pathname)
  if (pathname !== lastPath) {
    setLastPath(pathname)
    setOpen(false)
  }
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  if (!user) return null
  const recapYear = featuredRecapYear() // dezembro e janeiro: a retrospectiva no topo do menu
  const item = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 px-3 py-2 text-sm transition ${
      isActive ? 'text-gold' : 'text-parchment/80 hover:bg-parchment/5 hover:text-parchment'
    }`
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex max-w-28 items-center gap-1.5 rounded-full border py-1 pr-2 pl-3 xl:max-w-48 text-xs font-semibold transition ${
          open ? 'border-gold text-gold' : 'border-parchment/35 text-parchment hover:border-gold/70 hover:text-gold'
        }`}
      >
        <span className="truncate">{user.username}</span>
        {pending > 0 && (
          <span className="rounded-full bg-gold px-1.5 text-[0.65rem] font-bold text-ink" aria-label={t('{n} friend requests', { n: pending })}>
            {pending}
          </span>
        )}
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 opacity-70 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 z-40 mt-2 min-w-52 overflow-hidden rounded-lg border border-line bg-ink/95 py-1 shadow-xl shadow-black/60 backdrop-blur-md animate-[fade-in_0.15s_ease-out]"
        >
          {recapYear && (
            <NavLink to="/recap?play" role="menuitem" className={item}>
              <Sparkles className="h-4 w-4 text-gold" aria-hidden />
              {t('{year} in review', { year: recapYear })}
            </NavLink>
          )}
          <NavLink to="/support" role="menuitem" className={item}>
            <Heart className="h-4 w-4 text-gold" fill={user.supporter?.active ? 'currentColor' : 'none'} aria-hidden />
            {user.supporter?.active ? t('My support') : t('Support the project')}
          </NavLink>
          <NavLink to="/history" role="menuitem" className={item}>
            <History className="h-4 w-4" aria-hidden />
            {t('My history')}
          </NavLink>
          <NavLink to="/friends" role="menuitem" className={item}>
            <Users className="h-4 w-4" aria-hidden />
            <span className="flex-1">{t('Friends')}</span>
            {pending > 0 && <span className="rounded-full bg-gold px-1.5 text-[0.65rem] font-bold text-ink">{pending}</span>}
          </NavLink>
          <NavLink to="/playgroups" role="menuitem" className={item}>
            <UsersRound className="h-4 w-4" aria-hidden />
            {t('Playgroups')}
          </NavLink>
          {user.is_admin && (
            <NavLink to="/admin" role="menuitem" className={item}>
              <Shield className="h-4 w-4" aria-hidden />
              {t('Admin')}
            </NavLink>
          )}
          <div className="my-1 border-t border-line" />
          <NavLink to={`/u/${encodeURIComponent(user.username)}`} role="menuitem" className={item}>
            <Award className="h-4 w-4" aria-hidden />
            {t('My profile')}
          </NavLink>
          <NavLink to="/account" role="menuitem" className={item}>
            <UserRound className="h-4 w-4" aria-hidden />
            {t('My account')}
          </NavLink>
          <button
            type="button"
            role="menuitem"
            onClick={logout}
            className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm text-parchment/80 transition hover:bg-parchment/5 hover:text-gold"
          >
            <LogOut className="h-4 w-4" aria-hidden />
            {t('Sign out')}
          </button>
        </div>
      )}
    </div>
  )
}

/** Amigos no menu, com o número de pedidos esperando resposta */
function FriendsLink({ compact = false }: { compact?: boolean }) {
  const t = useT()
  const { data } = useQuery({ queryKey: ['friends'], queryFn: api.friends, refetchInterval: whileActive(30_000) })
  const pending = data?.incoming.length ?? 0
  return (
    <NavLink to="/friends" className={linkClass} title={t('Friends')}>
      <Users className="nav-icon" aria-hidden />
      <span className={compact ? '' : 'hidden xl:inline'}>{t('Friends')}</span>
      {pending > 0 && (
        <span
          className="ml-1.5 rounded-full bg-gold px-1.5 text-[0.65rem] font-bold text-ink"
          aria-label={t('{n} friend requests', { n: pending })}
        >
          {pending}
        </span>
      )}
    </NavLink>
  )
}

function LanguageSwitch({ align = 'right' }: { align?: 'left' | 'right' }) {
  const { lang, setLang } = useI18n()
  const t = useT()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const options = [
    ['en', 'EN', 'English'],
    ['pt', 'PT', 'Português'],
  ] as const
  const current = options.find(([code]) => code === lang) ?? options[0]

  // Fecha ao clicar fora ou apertar Esc
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('Language: {name}', { name: current[2] })}
        className={`grid h-9 w-9 place-items-center rounded-full border text-xs font-bold tracking-wide transition ${
          open ? 'border-gold text-gold' : 'border-parchment/35 text-parchment/85 hover:border-gold/70 hover:text-gold'
        }`}
      >
        {current[1]}
      </button>
      {open && (
        <div
          role="menu"
          className={`absolute z-40 min-w-36 overflow-hidden rounded-lg border border-line bg-ink/95 py-1 shadow-xl shadow-black/60 backdrop-blur-md animate-[fade-in_0.15s_ease-out] ${
            align === 'right' ? 'top-full right-0 mt-2' : 'bottom-full left-0 mb-2'
          }`}
        >
          {options.map(([code, short, name]) => (
            <button
              key={code}
              type="button"
              role="menuitemradio"
              aria-checked={lang === code}
              onClick={() => {
                setLang(code)
                setOpen(false)
              }}
              className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition ${
                lang === code ? 'text-gold' : 'text-parchment/80 hover:bg-parchment/5 hover:text-parchment'
              }`}
            >
              <span className="w-6 text-xs font-bold tracking-wide">{short}</span>
              <span className="flex-1">{name}</span>
              {lang === code && <span aria-hidden>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Cores do site: botão próprio no topo (antes ficava dentro do seletor de idioma) */
function ThemeSwitch({ align = 'right' }: { align?: 'left' | 'right' }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t('Site colors')}
        title={t('Site colors')}
        className={`grid h-9 w-9 place-items-center rounded-full border transition-colors ${
          open ? 'border-gold text-gold' : 'border-parchment/35 text-parchment/85 hover:border-gold/70 hover:text-gold'
        }`}
      >
        <Palette className="h-4 w-4" aria-hidden />
      </button>
      {open && (
        <div
          className={`absolute z-40 w-40 rounded-lg border border-line bg-ink p-3 shadow-xl shadow-black/60 ${
            align === 'right' ? 'top-full right-0 mt-2' : 'bottom-full left-0 mb-2'
          }`}
        >
          <p className="mb-2 text-xs text-parchment/60">{t('Site colors')}</p>
          <ThemePicker />
        </div>
      )}
    </div>
  )
}

function Header({ overlay = false }: { overlay?: boolean }) {
  const t = useT()
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  const [lastPath, setLastPath] = useState(pathname)
  // Fecha o menu do celular ao navegar
  if (pathname !== lastPath) {
    setLastPath(pathname)
    setOpen(false)
  }

  // Relido a cada troca de página: quem termina o tutorial já volta sem o ponto
  const tutorialDone = readJSON<boolean>(TUTORIAL_DONE_KEY, false)
  const compete: NavItem[] = [
    { to: '/tournaments', label: t('Tournaments'), note: t('Brackets, leagues and pre-releases'), icon: Medal },
    { to: '/ranking', label: 'Ranking', note: t('The season, the best decks and the ratings'), icon: Trophy },
  ]
  // Quem já fez o tutorial encontra ele aqui; quem não fez tem a aba própria em destaque
  const modes: NavItem[] = [
    { to: '/cubes', label: t('Cube draft'), note: t('Draft a cube with your group'), icon: Boxes },
    { to: '/pack-opening', label: t('Open boosters'), note: t('Open packs just for fun'), icon: Package },
    { to: '/replays', label: t('Public replays'), note: t('Watch games other players shared'), icon: PlayCircle },
    ...(tutorialDone ? [{ to: '/tutorial', label: t('Tutorial'), note: t('Review the basics'), icon: GraduationCap }] : []),
  ]
  /** No celular o menu já é uma lista: os grupos aparecem abertos */
  const group = (label: string, icon: typeof Trophy, items: NavItem[], mobile: boolean) =>
    mobile ? (
      items.map((it) => (
        <NavLink key={it.to} to={it.to} className={linkClass}>
          <it.icon className="nav-icon" aria-hidden />
          {it.label}
        </NavLink>
      ))
    ) : (
      <NavMenu label={label} icon={icon} items={items} />
    )
  const links = (mobile: boolean) => (
    <>
      <NavLink to="/" end className={linkClass}>
        <Swords className="nav-icon" aria-hidden />
        {t('Play')}
      </NavLink>
      {/* Tutorial em evidência enquanto não foi feito; depois passa para Modos */}
      {!tutorialDone && (
        <NavLink to="/tutorial" className={linkClass}>
          <GraduationCap className="nav-icon" aria-hidden />
          {t('Learn')}
        </NavLink>
      )}
      <NavLink to="/draw" className={linkClass}>
        <Dices className="nav-icon" aria-hidden />
        {t('Deal')}
      </NavLink>
      <NavLink to="/catalog" className={linkClass}>
        <Library className="nav-icon" aria-hidden />
        {t('Catalog')}
      </NavLink>
      {/* Minha pool em evidência, junto dos links principais (com conta) */}
      {user && (
        <NavLink to="/my-pool" className={linkClass}>
          <Layers className="nav-icon" aria-hidden />
          {t('My pool')}
        </NavLink>
      )}
      {group(t('Compete'), Trophy, compete, mobile)}
      {group(t('Modes'), Gamepad2, modes, mobile)}
    </>
  )

  return (
    <header
      // Faixa escura e fixa: o menu fica legível ao rolar. Na página inicial ela flutua sobre a
      // capa e fica transparente no topo; a faixa escura só aparece ao rolar (ou com o menu aberto).
      className={`top-0 z-30 transition-[background-color,backdrop-filter] duration-300 ${
        overlay ? 'fixed inset-x-0' : 'sticky'
      } ${
        overlay && !scrolled && !open
          ? 'bg-gradient-to-b from-ink/80 to-transparent'
          : 'bg-ink/85 backdrop-blur-md'
      }`}
    >
      {/* Computador: logo à esquerda, navegação no centro, idioma e conta à direita */}
      <nav
        // Na capa: mais respiro no topo e nas laterais (mesma margem do conteúdo); ao rolar, a faixa encolhe
        className={`mx-auto flex items-center justify-between gap-6 transition-[padding] duration-300 lg:gap-3 xl:gap-6 ${
          overlay
            ? `max-w-[1600px] px-5 sm:px-8 lg:px-8 xl:px-16 2xl:grid 2xl:grid-cols-[1fr_auto_1fr] ${scrolled ? 'py-3' : 'py-5 sm:py-7'}`
            : 'nav-tight max-w-6xl px-4 py-3 sm:px-6'
        }`}
      >
        {/* Na capa o logo sai um pouco da margem do conteúdo, mais perto do canto */}
        <Link
          to="/"
          aria-label={t('Upkeeper — home')}
          className={`justify-self-start ${overlay ? 'xl:-ml-8' : ''}`}
        >
          {/* Entre 1024 e 1280 o logo encolhe um pouco para caber a faixa toda (ver .nav-link no index.css) */}
          <Logo className="h-11 sm:h-14 lg:h-10 xl:h-14" />
        </Link>
        <div className="hidden items-center gap-1 lg:flex">{links(false)}</div>
        <div className="hidden items-center justify-end gap-3 text-sm lg:flex">
          <SupportButton />
          <ThemeSwitch />
          <LanguageSwitch />
          <AccountNav />
        </div>
        <div className="ml-auto lg:hidden">
          <SupportButton icon />
        </div>
        <button
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="menu-celular"
          aria-label={open ? t('Close menu') : t('Open menu')}
          className="rounded-lg p-2 text-parchment/80 hover:text-gold lg:hidden"
        >
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </nav>
      {open && (
        <div
          id="menu-celular"
          className="flex flex-col items-start gap-4 border-t border-line bg-ink/95 px-4 py-4 text-base max-h-[calc(100dvh-7.25rem)] overflow-y-auto lg:hidden"
        >
          {links(true)}
          <AccountNav compact />
          <div className="flex items-center gap-3 pb-2">
            <LanguageSwitch align="left" />
            <ThemeSwitch align="left" />
          </div>
        </div>
      )}
    </header>
  )
}

/**
 * Botão "Apoie" no topo do site (antes só existia no rodapé). Quem já apoia vê um coração cheio e
 * "Apoiador"; quem ainda não, o convite em dourado. `icon`: só o coração (celular, ao lado do menu).
 */
function SupportButton({ icon = false }: { icon?: boolean }) {
  const t = useT()
  const { user } = useAuth()
  const { pathname } = useLocation()
  if (pathname === '/support') return null
  const active = !!user?.supporter?.active
  const label = active ? t('Supporter') : t('Support us')
  if (icon)
    return (
      <Link
        to="/support"
        aria-label={t('Support the project')}
        title={t('Support the project')}
        className="rounded-lg p-2 text-gold hover:brightness-125"
      >
        <Heart className="h-6 w-6" fill={active ? 'currentColor' : 'none'} aria-hidden />
      </Link>
    )
  return (
    <Link
      to="/support"
      title={t('Support the project')}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition ${
        active
          ? 'border border-gold/60 text-gold hover:bg-gold/10'
          : 'bg-gold text-ink shadow-[0_0_18px_rgb(var(--gold-rgb)/0.35)] hover:brightness-110'
      }`}
    >
      <Heart className="h-3.5 w-3.5" fill="currentColor" aria-hidden />
      {/* Entre 1024 e 1280 px a faixa do topo é apertada: só o coração */}
      <span className="sr-only xl:not-sr-only">{label}</span>
    </Link>
  )
}

// Volta ao topo ao trocar de página (o navegador não faz isso sozinho numa SPA)
function ScrollToTop() {
  const { pathname } = useLocation()
  // Corpo com chaves: no Chrome novo, scrollTo devolve uma Promise, e o React trataria isso como
  // a função de limpeza do efeito ("l is not a function" ao trocar de página → tela em branco)
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

export default function App() {
  const t = useT()
  const { pathname } = useLocation()
  useScrollReveal()
  // Páginas com arte no topo (mesa inicial e sorteio): cabeçalho transparente e largura toda
  const isHome = pathname === '/' || pathname === '/draw'
  // A mesa virtual usa a largura toda da tela
  // A mesa e o rever partida (que usa a própria mesa) ocupam a tela toda, sem o cabeçalho do site
  const isTable = pathname.startsWith('/table/') || pathname.startsWith('/replay/') || pathname === '/tutorial'
  // O deckbuilder usa a tela toda: busca, deck em colunas e estatísticas lado a lado
  const isBuilder = pathname.startsWith('/my-pool/build')
  // O gerador de decks também é mais largo (passos ao lado, deck pronto em colunas)
  const isGenerator = pathname.startsWith('/my-pool/generate')
  return (
    <AuthDialogProvider>
      <div className="flex min-h-dvh flex-col">
        <ScrollToTop />
        <RecoveryCodeDialog />
        <InviteToasts />
        <MatchQueue />
        <AchievementToasts />
        <a
          href="#conteudo"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-gold focus:px-3 focus:py-2 focus:text-ink"
        >
          {t('Skip to content')}
        </a>
        {/* Na mesa o menu do site sai: o campo dos oponentes usa a tela toda (sair fica na barra lateral) */}
        {!isTable && <Header overlay={isHome} />}

        {/* A página inicial ocupa a largura toda (arte no topo); as outras ficam num container */}
        <main
          id="conteudo"
          className={
            isHome || isTable
              ? 'w-full flex-1'
              : `mx-auto w-full flex-1 px-4 py-10 sm:px-6 ${isBuilder ? 'max-w-[110rem]' : isGenerator ? 'max-w-7xl' : 'max-w-6xl'}`
          }
        >
          <PageErrorBoundary resetKey={pathname}>
            <Suspense fallback={<p className="text-center text-parchment/50">{t('Loading…')}</p>}>
              <Routes>
                {/* A mesa virtual é a página inicial; o sorteio de decks fica em /draw */}
                <Route path="/" element={<TableLobby />} />
                <Route path="/draw" element={<HomePage />} />
                <Route path="/ranking" element={<RankingPage />} />
                <Route path="/ranking/how-it-works" element={<RankingHelpPage />} />
                {/* Explicação do gerador: aberta a todos, como a do ranking (o gerador em si pede conta) */}
                <Route path="/my-pool/generate/how-it-works" element={<GeneratorHelpPage />} />
                <Route path="/tournaments" element={<TournamentsPage />} />
                <Route path="/tournaments/:id" element={<TournamentPage />} />
                <Route
                  path="/tournaments/:id/kit"
                  element={
                    <RequireAuth>
                      <SealedKitPage />
                    </RequireAuth>
                  }
                />
                <Route path="/catalog" element={<CatalogPage />} />
                <Route path="/deck/:slug" element={<DeckPage />} />
                <Route path="/user-deck/:slug" element={<DeckPage kind="user" />} />
                <Route path="/draw/:code" element={<DrawPage />} />
                <Route path="/room/:code" element={<RoomPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/login/social/:provider" element={<OAuthCallbackPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route path="/privacy" element={<PrivacyPage />} />
                <Route path="/support" element={<SupportPage />} />
                <Route path="/credits" element={<CreditsPage />} />
                <Route path="/changelog" element={<ChangelogPage />} />
                <Route path="/recap" element={<RecapPage />} />
                <Route path="/recap/:year" element={<RecapPage />} />
                <Route path="/tutorial" element={<TutorialPage />} />
                <Route path="/pack-opening" element={<PackOpeningPage />} />
                <Route path="/u/:username" element={<ProfilePage />} />
                <Route path="/history" element={<MyDrawsPage />} />
                <Route path="/replays" element={<ReplaysPage />} />
                <Route path="/replay/:id" element={<ReplayPage />} />
                <Route path="/replay/shared/:shareKey" element={<ReplayPage />} />
                <Route path="/admin" element={<AdminPage />} />
                <Route path="/admin/social" element={<SocialPage />} />
                <Route path="/admin/games" element={<AdminGamesPage />} />
                <Route
                  path="/account"
                  element={
                    <RequireAuth>
                      <AccountPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/friends"
                  element={
                    <RequireAuth>
                      <FriendsPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/playgroups"
                  element={
                    <RequireAuth>
                      <PlaygroupsPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/playgroups/join/:code"
                  element={
                    <RequireAuth>
                      <PlaygroupJoin />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/playgroups/:id"
                  element={
                    <RequireAuth>
                      <PlaygroupPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/cubes"
                  element={
                    <RequireAuth>
                      <CubesPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/cubes/:id"
                  element={
                    <RequireAuth>
                      <CubePage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/cube-draft/:code"
                  element={
                    <RequireAuth>
                      <DraftPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/my-pool"
                  element={
                    <RequireAuth>
                      <PoolPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/my-pool/collection"
                  element={
                    <RequireAuth>
                      <CollectionPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/my-pool/new"
                  element={
                    <RequireAuth>
                      <DeckEditorPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/my-pool/build"
                  element={
                    <RequireAuth>
                      <DeckBuilderPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/my-pool/generate"
                  element={
                    <RequireAuth>
                      <GeneratorPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/my-pool/build/:id"
                  element={
                    <RequireAuth>
                      <DeckBuilderPage />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/my-pool/deck/:id"
                  element={
                    <RequireAuth>
                      <DeckEditorPage />
                    </RequireAuth>
                  }
                />
                <Route path="/table" element={<Navigate to="/" replace />} />
                <Route
                  path="/table/:code"
                  element={
                    <RequireAuth>
                      <TablePage />
                    </RequireAuth>
                  }
                />
                <Route path="/app/*" element={<OpenApp />} />
                <Route path="*" element={<LegacyOrNotFound />} />
              </Routes>
            </Suspense>
          </PageErrorBoundary>
        </main>

        {/* Na mesa virtual o rodapé sai: a mesa ocupa a tela toda */}
        <footer className={`border-t border-line ${isTable ? 'hidden' : ''}`}>
          <div className="mx-auto flex max-w-6xl flex-col items-center gap-3 px-4 py-8 text-center text-xs text-parchment/45">
            <Logo className="h-7 opacity-80" />
            <p className="max-w-2xl leading-relaxed">
              {/* Aviso exigido pela Fan Content Policy da Wizards (regra 2) */}
              {(() => {
                const [before, after] = t(
                  'Upkeeper is unofficial Fan Content permitted under the {policy}. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.',
                ).split('{policy}')
                return (
                  <>
                    {before}
                    <a
                      href="https://company.wizards.com/en/legal/fancontentpolicy"
                      target="_blank"
                      rel="noreferrer"
                      className="underline hover:text-gold"
                    >
                      Fan Content Policy
                    </a>
                    {after}
                  </>
                )
              })()}{' '}
              {t('Card data and images:')}{' '}
              <a href="https://scryfall.com" className="underline hover:text-gold">
                Scryfall
              </a>
              . {t('Brackets estimated with')}{' '}
              <a href="https://commanderspellbook.com" className="underline hover:text-gold">
                Commander Spellbook
              </a>
              .
            </p>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
              <Link
                to="/support"
                className="rounded-full border border-line px-3 py-1 text-gold/80 transition hover:border-parchment/40 hover:text-gold"
              >
                ☕ {t('Support the project')}
              </Link>
              <Link to="/replays" className="underline hover:text-gold">
                {t('Public replays')}
              </Link>
              <Link to="/pack-opening" className="underline hover:text-gold">
                {t('Open boosters')}
              </Link>
              <Link to="/changelog" className="underline hover:text-gold">
                {t("What's new")}
              </Link>
              <Link to="/privacy" className="underline hover:text-gold">
                {t('Privacy policy')}
              </Link>
            </div>
          </div>
        </footer>
      </div>
    </AuthDialogProvider>
  )
}
