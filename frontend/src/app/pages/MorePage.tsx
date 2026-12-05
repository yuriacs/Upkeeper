/* Mais: conta, idioma, instalar o app e atalhos para o site */
import { Download, ExternalLink, Globe, LogOut, Share, SquarePlus, UserRound } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useAuth } from '../../lib/auth'
import { useI18n } from '../../lib/i18n'
import { Btn, PageHeader } from '../components/bits'
import { useInstall } from '../install'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-xs font-semibold tracking-[0.15em] text-gold/80 uppercase">{title}</h2>
      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-ink/40">{children}</div>
    </section>
  )
}

function SiteLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-parchment/5">
      <span className="min-w-0 flex-1">{children}</span>
      <ExternalLink className="h-4 w-4 shrink-0 text-parchment/35" aria-hidden />
    </a>
  )
}

export default function MorePage() {
  const { t, lang, setLang } = useI18n()
  const { user, logout } = useAuth()
  const install = useInstall()
  const [leaving, setLeaving] = useState(false)

  return (
    <>
      <PageHeader title={t('More')} />
      <div className="mx-auto max-w-lg space-y-5 px-3 py-4">
        <Section title={t('Account')}>
          <div className="flex items-center gap-3 px-4 py-3">
            {user?.avatar ? (
              <img src={user.avatar} alt="" className="h-11 w-11 rounded-full object-cover" />
            ) : (
              <span className="grid h-11 w-11 place-items-center rounded-full bg-parchment/10">
                <UserRound className="h-5 w-5 text-parchment/60" aria-hidden />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{user?.username}</p>
              <a href="/account" className="text-xs text-gold/80">
                {t('My account on the site')}
              </a>
            </div>
            <Btn
              variant="ghost"
              disabled={leaving}
              onClick={async () => {
                setLeaving(true)
                try {
                  await logout()
                } finally {
                  setLeaving(false)
                }
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden />
              {t('Sign out')}
            </Btn>
          </div>
        </Section>

        <Section title={t('Language')}>
          <div className="flex items-center gap-3 px-4 py-3">
            <Globe className="h-4 w-4 shrink-0 text-parchment/50" aria-hidden />
            <div className="flex flex-1 gap-2">
              {(
                [
                  ['pt', 'Português'],
                  ['en', 'English'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setLang(value)}
                  aria-pressed={lang === value}
                  className={`flex-1 rounded-full border px-3 py-1.5 text-sm ${lang === value ? 'border-gold bg-gold/15 text-gold' : 'border-line text-parchment/70'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </Section>

        {install.state !== 'installed' && (
          <Section title={t('Install the app')}>
            <div className="space-y-3 px-4 py-3 text-sm text-parchment/70">
              <p>{t('Put the scanner on your home screen: it opens full screen, like any app, straight into the camera.')}</p>
              {install.state === 'prompt' && (
                <Btn className="w-full" onClick={() => void install.install()}>
                  <Download className="h-4 w-4" aria-hidden />
                  {t('Install')}
                </Btn>
              )}
              {install.state === 'ios' && (
                <ol className="list-decimal space-y-1.5 pl-5">
                  <li>
                    {t('In Safari, tap Share')} <Share className="inline h-4 w-4 align-text-bottom text-sky-300" aria-hidden />
                  </li>
                  <li>
                    {t('Choose “Add to Home Screen”')} <SquarePlus className="inline h-4 w-4 align-text-bottom" aria-hidden />
                  </li>
                </ol>
              )}
              {install.state === 'unavailable' && <p className="text-xs text-parchment/50">{t('Open this page in Chrome (Android) or Safari (iPhone) and use “Add to Home Screen”.')}</p>}
            </div>
          </Section>
        )}

        <Section title={t('On the site')}>
          <SiteLink href="/my-pool">{t('My pool')}</SiteLink>
          <SiteLink href="/my-pool/collection">{t('Import collection')}</SiteLink>
          <SiteLink href="/my-pool/generate">{t('Deck generator')}</SiteLink>
          <SiteLink href="/changelog">{t('What’s new')}</SiteLink>
          <SiteLink href="/privacy">{t('Privacy')}</SiteLink>
        </Section>

        <p className="px-1 text-center text-xs text-parchment/40">{t('Cards are read on your phone: no photo leaves it. Card data and images come from Scryfall.')}</p>
      </div>
    </>
  )
}
