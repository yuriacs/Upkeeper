/* Entrada do app para quem ainda não entrou na conta: o mesmo formulário do site */
import { useState } from 'react'
import AuthForm, { type AuthMode } from '../components/auth/AuthForm'
import { LogoMark } from '../components/Logo'
import { useT } from '../lib/i18n'

export default function LoginScreen() {
  const t = useT()
  const [mode, setMode] = useState<AuthMode>('login')
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-[calc(env(safe-area-inset-bottom)+2rem)]">
      <div className="mb-8 space-y-3 text-center">
        <LogoMark className="mx-auto h-16 w-16 drop-shadow-[0_0_18px_rgb(255_120_30/0.45)]" />
        <h1 className="font-display text-4xl text-parchment">{t('Upkeeper Scanner')}</h1>
        <p className="text-sm text-parchment/60">{t('Scan your cards, check your collection and build decks.')}</p>
      </div>
      <AuthForm mode={mode} onModeChange={setMode} onSuccess={() => {}} next="/app/scan" />
    </div>
  )
}
