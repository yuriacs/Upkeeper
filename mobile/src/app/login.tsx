import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useState } from 'react'
import { Image, KeyboardAvoidingView, Pressable, ScrollView, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { SocialProvider } from '@site/types'
import { Btn, ErrorBox, s, T } from '@/components/ui'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

const PROVIDERS: Record<SocialProvider, { name: string; icon: 'logo-google' | 'logo-discord' }> = {
  google: { name: 'Google', icon: 'logo-google' },
  discord: { name: 'Discord', icon: 'logo-discord' },
}

/** Erros da volta do Google/Discord (os códigos de accounts/oauth.py) */
export function oauthError(t: ReturnType<typeof useT>, code: string) {
  return (
    {
      denied: t('Sign-in was cancelled.'),
      invalid_state: t('This sign-in link expired. Try again.'),
      provider_error: t('Could not talk to the service. Try again in a moment.'),
      email_in_use: t('There is already an account with this email. Sign in with your username and password.'),
      not_configured: t('This sign-in option is not available right now.'),
      inactive: t('This account is disabled.'),
    }[code] ?? code
  )
}

export default function LoginScreen() {
  const t = useT()
  const { login, social } = useAuth()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const providers = useQuery({ queryKey: ['oauth-providers'], queryFn: api.oauthProviders, staleTime: Infinity })

  const submit = async () => {
    if (!name.trim() || !password) return
    setBusy('password')
    setError('')
    try {
      await login(name, password)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Could not sign in.'))
      setBusy(null)
    }
  }

  const withService = async (provider: SocialProvider) => {
    setBusy(provider)
    setError('')
    try {
      await social(provider)
    } catch (e) {
      setError(e instanceof Error ? oauthError(t, e.message) : t('Could not sign in.'))
    }
    setBusy(null)
  }

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <Image source={require('../../assets/icon.png')} style={{ width: 84, height: 84, borderRadius: 20 }} />
            <T bold size={26}>
              Upkeeper
            </T>
            <T muted style={{ textAlign: 'center' }}>
              {t('Scan your cards, check your collection and build decks.')}
            </T>
          </View>
          {(providers.data?.providers ?? []).map((p) => (
            <Btn
              key={p}
              kind="ghost"
              icon={PROVIDERS[p].icon}
              label={t('Continue with {name}', { name: PROVIDERS[p].name })}
              busy={busy === p}
              disabled={!!busy}
              onPress={() => void withService(p)}
            />
          ))}
          {providers.data?.providers.length ? (
            <View style={[s.row, { gap: 10 }]}>
              <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
              <T muted size={13}>
                {t('or with username and password')}
              </T>
              <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
            </View>
          ) : null}
          <TextInput
            style={s.input}
            value={name}
            onChangeText={setName}
            placeholder={t('Username or email')}
            placeholderTextColor={colors.faint}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            returnKeyType="next"
          />
          <TextInput
            style={s.input}
            value={password}
            onChangeText={setPassword}
            placeholder={t('Password')}
            placeholderTextColor={colors.faint}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
          />
          {error ? <ErrorBox text={error} /> : null}
          <Btn
            label={busy === 'password' ? t('Signing in…') : t('Sign in')}
            onPress={submit}
            busy={busy === 'password'}
            disabled={!name.trim() || !password || !!busy}
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn small kind="ghost" label={t('Create account')} style={{ flex: 1 }} onPress={() => router.push('/signup')} />
            <Btn small kind="ghost" label={t('Forgot password')} style={{ flex: 1 }} onPress={() => router.push('/forgot')} />
          </View>
          <Pressable onPress={() => router.push('/packs')} style={[s.row, { justifyContent: 'center', paddingVertical: 6 }]}>
            <Ionicons name="gift-outline" size={18} color={colors.gold} />
            <T style={{ color: colors.gold }}>{t('Open some booster packs, no account needed')}</T>
          </Pressable>
          <Pressable onPress={() => router.push('/life')} style={[s.row, { justifyContent: 'center', paddingVertical: 6 }]}>
            <Ionicons name="heart-outline" size={18} color={colors.gold} />
            <T style={{ color: colors.gold }}>{t('Life counter, no account needed')}</T>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
