import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { Loading } from '@/components/ui'
import { AuthProvider, useAuth } from '@/lib/auth'
import { colors } from '@/lib/theme'

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, retry: 1 } },
})

function Gate() {
  const { ready, user } = useAuth()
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
      </Stack.Protected>
      <Stack.Protected guard={!user}>
        <Stack.Screen name="login" />
        <Stack.Screen name="signup" />
        <Stack.Screen name="forgot" />
      </Stack.Protected>
      {/* Abertos com ou sem conta: abrir boosters e a volta do login social */}
      <Stack.Screen name="packs" options={{ animation: 'fade' }} />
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
