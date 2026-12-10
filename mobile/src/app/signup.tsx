/*
 * Criar conta no app. A senha não sai do celular (lib/account.ts). No fim aparece o código de
 * recuperação do perfil privado, como no site: só depois de a pessoa guardar o código a conta abre.
 */
import * as WebBrowser from 'expo-web-browser'
import { router } from 'expo-router'
import { useState } from 'react'
import { KeyboardAvoidingView, Pressable, ScrollView, Share, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { AuthResponse } from '@site/types'
import { Btn, ErrorBox, IconBtn, s, T } from '@/components/ui'
import { weakPassword } from '@/lib/account'
import { SITE_URL } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function SignupScreen() {
  const t = useT()
  const { register, startSession } = useAuth()
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<{ res: AuthResponse; code: string } | null>(null)
  const [saved, setSaved] = useState(false)

  const submit = async () => {
    setError('')
    if (!/^[\w.-]{3,30}$/.test(username.trim())) return setError(t('Use 3 to 30 letters, numbers, dots, hyphens or underscores.'))
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError(t('Type a valid email.'))
    const weak = weakPassword(password, username.trim(), email.trim())
    if (weak) return setError(t(weak))
    setBusy(true)
    try {
      const { res, recoveryCode } = await register(username, email, password)
      setDone({ res, code: recoveryCode })
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Could not create the account.'))
    }
    setBusy(false)
  }

  if (done)
    return (
      <SafeAreaView style={s.screen}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center' }}>
          <T bold size={24}>
            {t('Account created!')}
          </T>
          <T muted>
            {t(
              'This is the recovery code of your private profile (where your email stays, encrypted). If you forget the password, it is the only way to open the profile again. Keep it somewhere safe: we can’t see it or send it again.',
            )}
          </T>
          <View style={[s.card, { borderColor: colors.gold, alignItems: 'center', paddingVertical: 20 }]}>
            <T selectable bold size={20} style={{ color: colors.gold, letterSpacing: 1, textAlign: 'center', fontFamily: 'monospace' }}>
              {done.code}
            </T>
          </View>
          <Btn kind="ghost" icon="share-outline" label={t('Save or share the code')} onPress={() => void Share.share({ message: done.code })} />
          <Pressable onPress={() => setSaved((v) => !v)} style={[s.row, { paddingVertical: 6 }]}>
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 6,
                borderWidth: 2,
                borderColor: saved ? colors.gold : colors.line,
                backgroundColor: saved ? colors.gold : 'transparent',
              }}
            />
            <T style={{ flex: 1 }}>{t('I saved the recovery code')}</T>
          </Pressable>
          <Btn label={t('Start')} disabled={!saved} onPress={() => void startSession(done.res)} />
        </ScrollView>
      </SafeAreaView>
    )

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 14 }} keyboardShouldPersistTaps="handled">
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <T bold size={24}>
              {t('Create account')}
            </T>
            <IconBtn icon="close" label={t('Close')} onPress={() => router.back()} />
          </View>
          <TextInput
            style={s.input}
            value={username}
            onChangeText={setUsername}
            placeholder={t('Username')}
            placeholderTextColor={colors.faint}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username-new"
            maxLength={30}
          />
          <TextInput
            style={s.input}
            value={email}
            onChangeText={setEmail}
            placeholder={t('Email')}
            placeholderTextColor={colors.faint}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
          />
          <TextInput
            style={s.input}
            value={password}
            onChangeText={setPassword}
            placeholder={t('Password (at least 8 characters)')}
            placeholderTextColor={colors.faint}
            secureTextEntry
            autoComplete="new-password"
            onSubmitEditing={submit}
          />
          <T muted size={13}>
            {t('Your password never leaves the phone, and your email is kept encrypted: the server only keeps a fingerprint of it, to sign in and recover the password.')}
          </T>
          {error ? <ErrorBox text={error} /> : null}
          <Btn label={busy ? t('Creating…') : t('Create account')} busy={busy} disabled={!username || !email || !password} onPress={submit} />
          <Pressable onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}/privacy`)}>
            <T muted size={13} style={{ textAlign: 'center' }}>
              {t('By creating an account, you agree to the')} <T size={13} style={{ color: colors.gold }}>{t('privacy policy')}</T>.
            </T>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
