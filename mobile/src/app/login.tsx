import * as WebBrowser from 'expo-web-browser'
import { useState } from 'react'
import { Image, KeyboardAvoidingView, ScrollView, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Btn, ErrorBox, s, T } from '@/components/ui'
import { SITE_URL } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function LoginScreen() {
  const t = useT()
  const { login } = useAuth()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async () => {
    if (!name.trim() || !password) return
    setBusy(true)
    setError('')
    try {
      await login(name, password)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Could not sign in.'))
      setBusy(false)
    }
  }

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <Image source={require('../../assets/icon.png')} style={{ width: 84, height: 84, borderRadius: 20 }} />
            <T bold size={26}>
              Upkeeper Scanner
            </T>
            <T muted style={{ textAlign: 'center' }}>
              {t('Scan your cards, check your collection and build decks.')}
            </T>
          </View>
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
          <Btn label={busy ? t('Signing in…') : t('Sign in')} onPress={submit} busy={busy} disabled={!name.trim() || !password} />
          <T muted size={13} style={{ textAlign: 'center' }}>
            {t('Use your Upkeeper account. Signed up with Google or Discord? Create a password with “Forgot password” on the site, then sign in here.')}
          </T>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn small kind="ghost" label={t('Create account')} style={{ flex: 1 }} onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}/login?signup`)} />
            <Btn small kind="ghost" label={t('Forgot password')} style={{ flex: 1 }} onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}/forgot-password`)} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
