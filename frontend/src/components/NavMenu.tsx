import { ChevronDown, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

export type NavItem = { to: string; label: string; note?: string; icon: LucideIcon }

/**
 * Grupo do menu do topo (Competir, Modos): um botão que abre a lista de páginas. Fecha ao clicar
 * fora, com Esc (o foco volta ao botão), ao sair com Tab e ao trocar de página.
 */
export default function NavMenu({ label, icon: Icon, items }: { label: string; icon: LucideIcon; items: NavItem[] }) {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [lastPath, setLastPath] = useState(pathname)
  const ref = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  if (pathname !== lastPath) {
    setLastPath(pathname)
    setOpen(false)
  }
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const current = items.some((it) => pathname === it.to || pathname.startsWith(`${it.to}/`))
  return (
    <div
      ref={ref}
      className="relative"
      onBlur={(e) => {
        if (e.relatedTarget && !ref.current?.contains(e.relatedTarget as Node)) setOpen(false)
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`nav-link font-display relative inline-flex items-center gap-1.5 px-3 py-2 text-[1.05rem] tracking-[0.08em] whitespace-nowrap transition-colors after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-gold hover:text-gold ${
          current ? 'text-parchment after:opacity-100' : 'text-parchment/80 after:opacity-0'
        }`}
      >
        <Icon className="nav-icon" aria-hidden />
        {label}
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 opacity-70 ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <ul className="absolute top-full left-0 z-40 mt-2 w-72 overflow-hidden rounded-lg border border-line bg-ink py-1 shadow-xl shadow-black/60">
          {items.map((it) => (
            <li key={it.to}>
              <NavLink
                to={it.to}
                className={({ isActive }) =>
                  `flex items-start gap-3 px-4 py-2.5 transition-colors focus-visible:-outline-offset-2 ${
                    isActive ? 'text-gold' : 'text-parchment hover:bg-parchment/5 hover:text-gold'
                  }`
                }
              >
                <it.icon className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
                <span>
                  <span className="block text-sm font-semibold">{it.label}</span>
                  {it.note && <span className="block text-xs text-parchment/60">{it.note}</span>}
                </span>
              </NavLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
