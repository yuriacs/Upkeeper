/*
 * Esqueci a senha: o servidor manda o link para o e-mail digitado (sem gravar o endereço). A senha
 * nova é criada na página do link, no navegador, que também tranca o perfil privado de novo.
 */
import { router } from 'expo-router'
import { useState } from 'react'
import { KeyboardAvoidingView, ScrollView, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Btn, Empty, ErrorBox, IconBtn, s, T } from '@/components/ui'
import { api } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function ForgotScreen() {
  const t = useT()
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  const submit = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError(t('Type a valid email.'))
    setBusy(true)
    setError('')
    try {
      await api.forgotPassword(email.trim())
      setSent(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Something went wrong. Try again.'))
    }
    setBusy(false)
  }

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 14 }} keyboardShouldPersistTaps="handled">
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <T bold size={24}>
              {t('Forgot password')}
            </T>
            <IconBtn icon="close" label={t('Close')} onPress={() => router.back()} />
          </View>
          {sent ? (
            <Empty
              icon="mail-outline"
              title={t('Check your email')}
              text={t('If there is an account with this email, the link to create a new password is on its way. It works for 1 hour; open it on any device.')}
            >
              <Btn label={t('Back to sign in')} onPress={() => router.back()} />
            </Empty>
          ) : (
            <>
              <T muted>{t('Type the email of your account. We send a link to create a new password.')}</T>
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
                onSubmitEditing={submit}
              />
              {error ? <ErrorBox text={error} /> : null}
              <Btn label={t('Send the link')} busy={busy} disabled={!email.trim()} onPress={submit} />
              <T muted size={13}>
                {t('Signed up with Google or Discord? You can create a password this way too.')}
              </T>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
