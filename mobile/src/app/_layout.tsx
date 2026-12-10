import '@/lib/scryfallAgent'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import * as Notifications from 'expo-notifications'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { Loading } from '@/components/ui'
import { AuthProvider, useAuth } from '@/lib/auth'
import { getLang } from '@/lib/i18n'
import { enablePush, openFromNotification, pushSaved } from '@/lib/push'
import { colors } from '@/lib/theme'

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, retry: 1 } },
})

/** Com conta: liga as notificações (a permissão é pedida uma vez) e abre a tela do aviso tocado */
function usePush(userId: number | null) {
  const last = Notifications.useLastNotificationResponse()
  useEffect(() => {
    if (userId && pushSaved().on) void enablePush(getLang(), !pushSaved().token).catch(() => undefined)
  }, [userId])
  useEffect(() => {
    if (userId && last) openFromNotification(last.notification.request.content.data?.url)
  }, [userId, last])
}

function Gate() {
  const { ready, user } = useAuth()
  usePush(ready && user ? user.id : null)
  if (!ready)
    return (
      <View style={{ flex: 1, backgroundColor: colors.ink, justifyContent: 'center' }}>
        <Loading />
      </View>
    )
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.ink },
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.parchment,
      }}
    >
      <Stack.Protected guard={!!user}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="deck/[id]" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="profile/[username]" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="history" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="ranking" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="friends" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="playgroups/index" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="playgroups/[id]" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="playgroups/join/[code]" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="import" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="deal" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="account" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="tournaments/index" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="tournaments/[id]" options={{ headerShown: true, title: '' }} />
      </Stack.Protected>
      <Stack.Protected guard={!user}>
        <Stack.Screen name="login" />
        <Stack.Screen name="signup" />
        <Stack.Screen name="forgot" />
      </Stack.Protected>
      {/* Abertos com ou sem conta: abrir boosters e a volta do login social */}
      <Stack.Screen name="packs" options={{ animation: 'fade' }} />
      <Stack.Screen name="life" options={{ animation: 'fade' }} />
      <Stack.Screen name="lookup" options={{ headerShown: true, title: '' }} />
      <Stack.Screen name="card/[name]" options={{ headerShown: true, title: '' }} />
      <Stack.Screen name="oauth" />
    </Stack>
  )
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <StatusBar style="light" />
          <Gate />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  )
}
