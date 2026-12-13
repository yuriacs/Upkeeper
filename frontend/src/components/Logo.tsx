/** Marca do Upkeeper: a cabeça do mascote (chapéu e olhos), sem o nome (favicon). */
export function LogoMark({ className = 'h-8 w-8' }: { className?: string }) {
  return <img src="/logo-mark.webp" alt="" aria-hidden className={`object-contain ${className}`} draggable={false} />
}

/** Logotipo completo: a cabeça do mascote e o nome. */
export default function Logo({ className = 'h-11 sm:h-14' }: { className?: string }) {
  return <img src="/logo.webp" alt="Upkeeper" width={424} height={112} className={`w-auto max-w-none shrink-0 ${className}`} />
}
