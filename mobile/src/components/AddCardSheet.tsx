/**
 * Adicionar cartas ao deck: busca em todas as cartas (Scryfall, só nas cores do comandante) ou só
 * nas que você tem na coleção. No modo comandante, só as que podem comandar.
 */
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import { FlatList, Pressable, TextInput, View } from 'react-native'
import { buildQuery, canCommand, fetchLines, searchCards, type BuilderCard } from '@site/deckbuilder'
import type { CollectionEntry } from '@site/types'
import { ErrorBox, Loading, s, Sheet, T } from '@/components/ui'
import { api } from '@/lib/api'
import { useLang, useT } from '@/lib/i18n'
import { colors, usd } from '@/lib/theme'

type Source = 'all' | 'mine'

export default function AddCardSheet({
  open,
  onClose,
  commander,
  identity,
  owned,
  onAdd,
}: {
  open: boolean
  onClose: () => void
  /** Escolhendo o comandante */
  commander: boolean
  identity: string[]
  owned: (name: string) => boolean
  onAdd: (card: BuilderCard) => void
}) {
  const t = useT()
  const lang = useLang()
  const [source, setSource] = useState<Source>('all')
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [added, setAdded] = useState<string | null>(null)
  const [opening, setOpening] = useState<number | null>(null)
  const [openError, setOpenError] = useState(false)

  useEffect(() => {
    const id = setTimeout(() => setQ(text.trim()), 350)
    return () => clearTimeout(id)
  }, [text])
  useEffect(() => {
    if (!added) return
    const id = setTimeout(() => setAdded(null), 1600)
    return () => clearTimeout(id)
  }, [added])

  const scry = buildQuery({ text: q, field: 'name', type: '', cmc: '', inIdentity: true, commander, colors: [] }, commander ? [] : identity)
  const all = useInfiniteQuery({
    queryKey: ['card-search', scry],
    queryFn: ({ pageParam }) => searchCards(scry, undefined, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: open && source === 'all' && (q.length >= 2 || commander),
  })

  const mineParams: Record<string, string> = {
    sort: 'name',
    ...(q ? { q } : {}),
    ...(commander ? { category: 'creature' } : identity.length ? { colors: identity.join('') } : {}),
  }
  const mine = useQuery({
    queryKey: ['collection', 'pick', mineParams],
    queryFn: () => api.myCollection(mineParams),
    enabled: open && source === 'mine',
  })
  const mineRows = (() => {
    const seen = new Set<string>()
    const rows: CollectionEntry[] = []
    for (const e of mine.data?.results ?? []) {
      if (seen.has(e.name)) continue
      if (commander && !/Legendary/.test(e.type_line)) continue
      seen.add(e.name)
      rows.push(e)
    }
    return rows
  })()

  const add = (card: BuilderCard) => {
    onAdd(card)
    setAdded(card.name)
    if (commander) onClose()
  }

  const fromCollection = async (e: CollectionEntry) => {
    setOpening(e.id)
    setOpenError(false)
    try {
      const { found } = await fetchLines([{ qty: 1, name: e.name, set: e.set, number: e.number, category: '' }])
      const card = found[0]?.card
      if (!card || (commander && !canCommand(card))) throw new Error('missing')
      add(card)
    } catch {
      setOpenError(true)
    } finally {
      setOpening(null)
    }
  }

  const Row = ({ image, name, sub, price, mineFlag, onPress, busy }: { image: string; name: string; sub: string; price: number | null; mineFlag: boolean; onPress: () => void; busy?: boolean }) => (
    <Pressable onPress={onPress} disabled={busy} style={({ pressed }) => [s.row, { paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.line, opacity: pressed || busy ? 0.5 : 1 }]}>
      <Image source={{ uri: image }} style={s.thumb} contentFit="cover" />
      <View style={{ flex: 1 }}>
        <T bold numberOfLines={1}>
          {name}
        </T>
        <T muted size={12} numberOfLines={1}>
          {sub}
        </T>
        {mineFlag ? (
          <T size={12} style={{ color: colors.green }}>
            ✓ {t('in your collection')}
          </T>
        ) : null}
      </View>
      <T size={13} style={{ color: colors.gold }}>
        {usd(price, lang)}
      </T>
    </Pressable>
  )

  const cards = all.data?.pages.flatMap((p) => p.cards) ?? []

  return (
    <Sheet open={open} onClose={onClose} title={commander ? t('Choose a commander') : t('Add cards')} full>
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
        {(['all', 'mine'] as const).map((src) => (
          <Pressable
            key={src}
            onPress={() => setSource(src)}
            style={{ flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: source === src ? colors.gold : colors.line }}
          >
            <T style={source === src ? { color: colors.gold } : undefined}>{src === 'all' ? t('All cards') : t('My collection')}</T>
          </Pressable>
        ))}
      </View>
      <TextInput
        style={[s.input, { marginBottom: 8 }]}
        value={text}
        onChangeText={setText}
        placeholder={commander ? t('Commander name') : t('Card name')}
        placeholderTextColor={colors.faint}
        autoCorrect={false}
        autoCapitalize="none"
      />
      {!commander && identity.length ? (
        <T muted size={12} style={{ marginBottom: 6 }}>
          {t('Only cards in your commander’s colors.')}
        </T>
      ) : null}
      {added ? (
        <T style={{ color: colors.green, marginBottom: 6 }}>
          {t('Added')}: {added}
        </T>
      ) : null}
      {openError ? <ErrorBox text={t('Could not open this card. Try again.')} /> : null}

      {source === 'all' ? (
        all.isError ? (
          <ErrorBox text={t('Could not search. Check your connection.')} onRetry={() => void all.refetch()} />
        ) : (
          <FlatList
            data={cards}
            keyExtractor={(c) => c.id}
            keyboardShouldPersistTaps="handled"
            onEndReached={() => all.hasNextPage && !all.isFetchingNextPage && void all.fetchNextPage()}
            ListFooterComponent={all.isFetching ? <Loading /> : undefined}
            ListEmptyComponent={all.isFetching || q.length < 2 ? undefined : <T muted>{t('Nothing found.')}</T>}
            renderItem={({ item: c }) => (
              <Row image={c.small} name={c.name} sub={c.typeLine} price={c.priceUsd} mineFlag={owned(c.name)} onPress={() => add(c)} />
            )}
          />
        )
      ) : mine.isPending ? (
        <Loading />
      ) : mine.isError ? (
        <ErrorBox text={t('Could not load your collection. Check your connection.')} onRetry={() => void mine.refetch()} />
      ) : (
        <FlatList
          data={mineRows}
          keyExtractor={(e) => String(e.id)}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<T muted>{t('No card of your collection fits here.')}</T>}
          renderItem={({ item: e }) => (
            <Row
              image={e.image_small}
              name={e.name}
              sub={e.type_line}
              price={e.price_usd ? Number(e.price_usd) : null}
              mineFlag={false}
              busy={opening === e.id}
              onPress={() => void fromCollection(e)}
            />
          )}
        />
      )}
    </Sheet>
  )
}
