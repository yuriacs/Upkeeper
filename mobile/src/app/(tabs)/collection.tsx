/** Coleção: busca, filtros simples, totais e quantidade de cada carta */
import { Ionicons } from '@expo/vector-icons'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { FlatList, Pressable, ScrollView, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { CollectionEntry } from '@site/types'
import { Btn, Empty, ErrorBox, IconBtn, Loading, s, Sheet, Stepper, T } from '@/components/ui'
import { api } from '@/lib/api'
import { useLang, useT } from '@/lib/i18n'
import { colors, usd } from '@/lib/theme'

const SORTS = [
  { value: 'name', label: 'Name' },
  { value: '-price', label: 'Price' },
  { value: '-quantity', label: 'Copies' },
  { value: '-updated', label: 'Recent' },
] as const

const COLORS = ['W', 'U', 'B', 'R', 'G', 'C'] as const
const PIP: Record<string, string> = { W: '#f8f3d8', U: '#5aa6e8', B: '#8f8a91', R: '#e8664f', G: '#4fae6a', C: '#b9b6ad' }

export default function CollectionScreen() {
  const t = useT()
  const lang = useLang()
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<string>('name')
  const [colors_, setColors] = useState<string[]>([])
  const [open, setOpen] = useState<CollectionEntry | null>(null)

  useEffect(() => {
    const id = setTimeout(() => setQ(text.trim()), 300)
    return () => clearTimeout(id)
  }, [text])

  const params = { sort, ...(q ? { q } : {}), ...(colors_.length ? { colors: colors_.join('') } : {}) }
  const query = useInfiniteQuery({
    queryKey: ['collection', params],
    queryFn: ({ pageParam }) => api.myCollection({ ...params, page: String(pageParam) }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pages ? last.page + 1 : undefined),
  })
  const entries = query.data?.pages.flatMap((p) => p.results) ?? []
  const totals = query.data?.pages[0]?.totals

  const edit = useMutation({
    mutationFn: async ({ entry, n }: { entry: CollectionEntry; n: number }) => {
      if (n > 0) await api.editCollectionCard(entry.id, n)
      else await api.removeCollectionCard(entry.id)
      return n
    },
    onSuccess: (n, { entry }) => {
      setOpen(n > 0 ? { ...entry, quantity: n } : null)
      void qc.invalidateQueries({ queryKey: ['collection'] })
      void qc.invalidateQueries({ queryKey: ['collection-names'] })
    },
  })

  const filtering = !!q || colors_.length > 0

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={{ padding: 16, paddingBottom: 8, gap: 10 }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <T bold size={24}>
            {t('Collection')}
          </T>
          <IconBtn icon="cloud-upload-outline" label={t('Import collection')} onPress={() => router.push('/import')} />
        </View>
        <View style={[s.row, s.input, { paddingVertical: 0 }]}>
          <Ionicons name="search" size={18} color={colors.muted} />
          <TextInput
            style={{ flex: 1, color: colors.parchment, fontSize: 16, paddingVertical: 12 }}
            value={text}
            onChangeText={setText}
            placeholder={t('Search your cards')}
            placeholderTextColor={colors.faint}
            autoCorrect={false}
          />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {COLORS.map((c) => {
            const on = colors_.includes(c)
            return (
              <Pressable
                key={c}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={c}
                // Incolor ("C") vale sozinho, como no site
                onPress={() =>
                  setColors(on ? colors_.filter((x) => x !== c) : c === 'C' ? ['C'] : [...colors_.filter((x) => x !== 'C'), c])
                }
                style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: on ? colors.gold : 'transparent' }}
              >
                <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: PIP[c] }} />
              </Pressable>
            )
          })}
          <View style={{ width: 1, backgroundColor: colors.line, marginHorizontal: 4 }} />
          {SORTS.map((o) => (
            <Pressable
              key={o.value}
              onPress={() => setSort(o.value)}
              style={{ paddingHorizontal: 12, justifyContent: 'center', borderRadius: 17, borderWidth: 1, borderColor: sort === o.value ? colors.gold : colors.line }}
            >
              <T size={13} style={sort === o.value ? { color: colors.gold } : undefined}>
                {t(o.label)}
              </T>
            </Pressable>
          ))}
        </ScrollView>
        {totals ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[
              [String(totals.unique), t('different cards')],
              [String(totals.copies), t('copies')],
              [usd(totals.value_usd, lang), t('value')],
            ].map(([value, label]) => (
              <View key={label} style={[s.card, { flex: 1, padding: 10 }]}>
                <T bold size={17} style={{ color: colors.gold }}>
                  {value}
                </T>
                <T muted size={12}>
                  {label}
                </T>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <View style={{ padding: 16 }}>
          <ErrorBox text={t('Could not load your collection. Check your connection.')} onRetry={() => void query.refetch()} />
        </View>
      ) : (
        <FlatList
          data={entries}
          keyExtractor={(e) => String(e.id)}
          numColumns={3}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24 }}
          columnWrapperStyle={{ gap: 8 }}
          onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && void query.fetchNextPage()}
          onEndReachedThreshold={0.6}
          refreshing={query.isRefetching && !query.isFetchingNextPage}
          onRefresh={() => void query.refetch()}
          ListFooterComponent={query.isFetchingNextPage ? <Loading /> : undefined}
          ListEmptyComponent={
            filtering ? (
              <Empty icon="search" title={t('Nothing found.')} />
            ) : (
              <Empty icon="albums-outline" title={t('Your collection is empty.')} text={t('Scan your cards with the camera, or import a list from ManaBox, Moxfield and others.')}>
                <Btn icon="scan" label={t('Scan cards')} onPress={() => router.navigate('/')} />
                <Btn kind="ghost" icon="cloud-upload-outline" label={t('Import collection')} onPress={() => router.push('/import')} />
              </Empty>
            )
          }
          renderItem={({ item }) => (
            <Pressable onPress={() => setOpen(item)} style={{ flex: 1 / 3, marginBottom: 10 }}>
              <Image source={{ uri: item.image_small || item.image }} style={{ width: '100%', aspectRatio: 63 / 88, borderRadius: 8, backgroundColor: colors.raised }} contentFit="cover" />
              <View style={{ position: 'absolute', top: 4, right: 4, backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 }}>
                <T bold size={12}>
                  ×{item.quantity}
                  {item.foil ? ' ✦' : ''}
                </T>
              </View>
              <T size={12} muted numberOfLines={1}>
                {usd(item.price_usd ? Number(item.price_usd) : null, lang)}
              </T>
            </Pressable>
          )}
        />
      )}

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''}>
        {open ? (
          <View style={{ gap: 14, paddingBottom: 8 }}>
            <View style={s.row}>
              <Image source={{ uri: open.image || open.image_small }} style={{ width: 140, aspectRatio: 63 / 88, borderRadius: 8 }} contentFit="cover" />
              <View style={{ flex: 1, gap: 6 }}>
                <T muted size={13}>
                  {open.set.toUpperCase()} · {open.number}
                  {open.foil ? ' · foil' : ''}
                </T>
                <T muted size={13}>
                  {open.type_line}
                </T>
                <T style={{ color: colors.gold }}>{usd(open.price_usd ? Number(open.price_usd) : null, lang)}</T>
                <View style={{ marginTop: 8, alignSelf: 'flex-start' }}>
                  <Stepper value={open.quantity} onChange={(n) => edit.mutate({ entry: open, n })} />
                </View>
                {edit.isError ? <T style={{ color: colors.red }}>{t('Could not save. Check your connection and try again.')}</T> : null}
              </View>
            </View>
          </View>
        ) : null}
      </Sheet>
    </SafeAreaView>
  )
}
