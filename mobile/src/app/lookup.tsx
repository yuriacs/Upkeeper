/** Consulta rápida: digite o nome (sugestões do índice de nomes do scanner) ou aponte a câmera */
import { Ionicons } from '@expo/vector-icons'
import { router, Stack } from 'expo-router'
import { useEffect, useState } from 'react'
import { FlatList, Pressable, TextInput, View } from 'react-native'
import { suggest, type NameIndex } from '@site/scan/names'
import { Btn, s, T } from '@/components/ui'
import { useT } from '@/lib/i18n'
import { loadNames } from '@/lib/names'
import { colors } from '@/lib/theme'

export default function LookupScreen() {
  const t = useT()
  const [index, setIndex] = useState<NameIndex | null>(null)
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState('')
  useEffect(() => {
    loadNames().then(setIndex, () => setFailed(true))
  }, [])
  const open = (name: string) => router.push(`/card/${encodeURIComponent(name)}`)

  return (
    <View style={[s.screen, { padding: 16, gap: 12 }]}>
      <Stack.Screen options={{ title: t('Card lookup') }} />
      <View style={[s.input, s.row, { paddingVertical: 0 }]}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput
          style={{ flex: 1, color: colors.parchment, fontSize: 16, paddingVertical: 12 }}
          value={q}
          onChangeText={setQ}
          placeholder={t('Card name (in English)')}
          placeholderTextColor={colors.faint}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={() => q.trim() && open(index ? (suggest(index, q, 1)[0] ?? q.trim()) : q.trim())}
        />
      </View>
      <Btn kind="ghost" icon="scan" label={t('Point the camera at the card')} onPress={() => router.navigate({ pathname: '/', params: { mode: 'lookup' } })} />
      {failed ? <T style={{ color: colors.red }}>{t('Could not load the card names. Check your connection.')}</T> : null}
      <FlatList
        data={index ? suggest(index, q, 30) : []}
        keyExtractor={(n) => n}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Pressable onPress={() => open(item)} style={({ pressed }) => ({ paddingVertical: 12, opacity: pressed ? 0.6 : 1, borderBottomWidth: 1, borderColor: colors.line })}>
            <T>{item}</T>
          </Pressable>
        )}
      />
    </View>
  )
}
