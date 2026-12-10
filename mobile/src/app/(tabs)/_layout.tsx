import { Ionicons } from '@expo/vector-icons'
import { Tabs } from 'expo-router'
import { copies, useScanList } from '@/lib/scanList'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function TabsLayout() {
  const t = useT()
  const pending = copies(useScanList())
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.line },
        tabBarActiveTintColor: colors.gold,
        tabBarInactiveTintColor: colors.muted,
        sceneStyle: { backgroundColor: colors.ink },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('Scan'),
          tabBarIcon: ({ color, size }) => <Ionicons name="scan" color={color as string} size={size} />,
          tabBarBadge: pending ? pending : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.gold, color: colors.ink },
        }}
      />
      <Tabs.Screen
        name="collection"
        options={{ title: t('Collection'), tabBarIcon: ({ color, size }) => <Ionicons name="albums-outline" color={color as string} size={size} /> }}
      />
      <Tabs.Screen
        name="decks"
        options={{ title: t('Decks'), tabBarIcon: ({ color, size }) => <Ionicons name="layers-outline" color={color as string} size={size} /> }}
      />
      <Tabs.Screen
        name="community"
        options={{ title: t('Community'), tabBarIcon: ({ color, size }) => <Ionicons name="people-outline" color={color as string} size={size} /> }}
      />
      <Tabs.Screen
        name="more"
        options={{ title: t('More'), tabBarIcon: ({ color, size }) => <Ionicons name="menu" color={color as string} size={size} /> }}
      />
    </Tabs>
  )
}
