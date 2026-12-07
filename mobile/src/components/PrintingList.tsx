/** Todas as edições de uma carta (em todos os idiomas), para escolher a que a pessoa tem */
import { useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { useMemo, useState } from 'react'
import { FlatList, Pressable, TextInput, View } from 'react-native'
import { rememberPick } from '@site/scan/identify'
import { allPrintsOf, type ScanCard } from '@site/scan/scryfall'
import { ErrorBox, Loading, s, T } from '@/components/ui'
import { useLang, useT } from '@/lib/i18n'
import { colors, usd } from '@/lib/theme'

export default function PrintingList({ name, current, onPick }: { name: string; current?: string; onPick: (card: ScanCard) => void }) {
  const t = useT()
  const lang = useLang()
  const [q, setQ] = useState('')
  const prints = useQuery({ queryKey: ['prints', name], queryFn: () => allPrintsOf(name) })
  const shown = useMemo(() => {
    const all = prints.data ?? []
    const needle = q.trim().toLowerCase()
    if (!needle) return all
    return all.filter((c) => c.set.toLowerCase() === needle || c.number === needle || (c.setName ?? '').toLowerCase().includes(needle))
  }, [prints.data, q])

  if (prints.isPending) return <Loading />
  if (prints.isError) return <ErrorBox text={t('Could not load the printings. Check your connection.')} onRetry={() => void prints.refetch()} />
  return (
    <View style={{ flex: 1, gap: 10 }}>
      {(prints.data?.length ?? 0) > 8 ? (
        <TextInput
          style={s.input}
          value={q}
          onChangeText={setQ}
          placeholder={t('Set name, code or number')}
          placeholderTextColor={colors.faint}
          autoCapitalize="none"
          autoCorrect={false}
        />
      ) : null}
      <FlatList
        data={shown}
        keyExtractor={(c) => c.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<T muted>{t('Nothing found.')}</T>}
        renderItem={({ item: c }) => (
          <Pressable
            onPress={() => {
              rememberPick(c)
              onPick(c)
            }}
            style={({ pressed }) => [s.row, { paddingVertical: 8, opacity: pressed ? 0.6 : 1 }, c.id === current && { backgroundColor: colors.raised, borderRadius: 10 }]}
          >
            <Image source={{ uri: c.small }} style={s.thumb} contentFit="cover" />
            <View style={{ flex: 1 }}>
              <T bold numberOfLines={1}>
                {c.setName ?? c.set.toUpperCase()}
              </T>
              <T muted size={13}>
                {c.set.toUpperCase()} · {c.number} · {c.lang.toUpperCase()}
                {c.printedName ? ` · ${c.printedName}` : ''}
              </T>
            </View>
            <T size={13} style={{ color: colors.gold }}>
              {usd(c.priceUsd ?? c.priceFoil, lang)}
            </T>
          </Pressable>
        )}
      />
    </View>
  )
}
