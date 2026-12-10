/** Conta, idioma, atalhos para o site e o aviso de privacidade */
import { Ionicons } from '@expo/vector-icons'
import Constants from 'expo-constants'
import { router } from 'expo-router'
import { Image } from 'expo-image'
import * as WebBrowser from 'expo-web-browser'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { s, T, type IconName } from '@/components/ui'
import { SITE_URL } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { setLang, useLang, useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

function Link({ icon, label, path }: { icon: IconName; label: string; path: string }) {
  return (
    <Pressable
      onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}${path}`)}
      style={({ pressed }) => [s.row, { paddingVertical: 13, borderBottomWidth: 1, borderColor: colors.line, opacity: pressed ? 0.6 : 1 }]}
    >
      <Ionicons name={icon} size={20} color={colors.gold} />
      <T style={{ flex: 1 }}>{label}</T>
      <Ionicons name="open-outline" size={16} color={colors.muted} />
    </Pressable>
  )
}

function AppLink({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, { paddingVertical: 13, borderBottomWidth: 1, borderColor: colors.line, opacity: pressed ? 0.6 : 1 }]}>
      <Ionicons name={icon} size={20} color={colors.gold} />
      <T style={{ flex: 1 }}>{label}</T>
      <Ionicons name="chevron-forward" size={16} color={colors.muted} />
    </Pressable>
  )
}

export default function MoreScreen() {
  const t = useT()
  const lang = useLang()
  const { user, logout } = useAuth()

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }}>
        <T bold size={24}>
          {t('More')}
        </T>

        <View style={[s.card, s.row]}>
          {user?.avatar ? (
            <Image source={{ uri: user.avatar }} style={{ width: 46, height: 46, borderRadius: 23 }} />
          ) : (
            <Ionicons name="person-circle-outline" size={46} color={colors.gold} />
          )}
          <View style={{ flex: 1 }}>
            <T bold size={17}>
              {user?.username}
            </T>
            <Pressable
              onPress={() =>
                Alert.alert(t('Sign out?'), t('Your scanned list stays on this phone.'), [
                  { text: t('Cancel'), style: 'cancel' },
                  { text: t('Sign out'), style: 'destructive', onPress: logout },
                ])
              }
            >
              <T style={{ color: colors.gold }}>{t('Sign out')}</T>
            </Pressable>
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <T bold>{t('Language')}</T>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(['pt', 'en'] as const).map((l) => (
              <Pressable
                key={l}
                onPress={() => setLang(l)}
                style={{ flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: lang === l ? colors.gold : colors.line }}
              >
                <T style={lang === l ? { color: colors.gold } : undefined}>{l === 'pt' ? 'Português' : 'English'}</T>
              </Pressable>
            ))}
          </View>
        </View>

        <View>
          <T bold>{t('In the app')}</T>
          <AppLink icon="cloud-upload-outline" label={t('Import collection')} onPress={() => router.push('/import')} />
          <AppLink icon="person-outline" label={t('My account')} onPress={() => router.push('/account')} />
          <AppLink icon="heart-outline" label={t('Life counter')} onPress={() => router.push('/life')} />
          <AppLink icon="book-outline" label={t('Card lookup')} onPress={() => router.push('/lookup')} />
          <AppLink icon="gift-outline" label={t('Open booster packs')} onPress={() => router.push('/packs')} />
        </View>

        <View>
          <T bold>{t('On the site')}</T>
          <Link icon="person-outline" label={t('My account on the site')} path="/account" />
          <Link icon="sparkles-outline" label={t('Deck generator')} path="/my-pool/generate" />
          <Link icon="game-controller-outline" label={t('Play on the virtual table')} path="/" />
          <Link icon="newspaper-outline" label={t('What’s new')} path="/changelog" />
          <Link icon="shield-checkmark-outline" label={t('Privacy')} path="/privacy" />
        </View>

        <T muted size={13}>
          {t('Cards are read on your phone: photos are deleted right away and never leave it. Card data and images come from Scryfall.')}
        </T>
        <T muted size={12}>
          Upkeeper {Constants.expoConfig?.version ?? ''}
        </T>
      </ScrollView>
    </SafeAreaView>
  )
}
