/** A lista escaneada: conferir, trocar edição ou foil, e mandar para a coleção ou para um deck */
import { Ionicons } from '@expo/vector-icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { router } from 'expo-router'
import { useState } from 'react'
import { FlatList, Pressable, View } from 'react-native'
import { copyPrice } from '@site/scan/scryfall'
import PrintingList from '@/components/PrintingList'
import { Btn, ColorPips, ErrorBox, Loading, s, Sheet, Stepper, T } from '@/components/ui'
import { api } from '@/lib/api'
import { addToDeckDraft } from '@/lib/decks'
import { useLang, useT } from '@/lib/i18n'
import { copies, saveToCollection, scanList, useScanList, type ScanItem } from '@/lib/scanList'
import { colors, usd } from '@/lib/theme'

export default function ScanListSheet({ open, onClose, deck }: { open: boolean; onClose: () => void; deck?: string }) {
  const t = useT()
  const lang = useLang()
  const qc = useQueryClient()
  const list = useScanList()
  const [editing, setEditing] = useState<ScanItem | null>(null)
  const [choosingDeck, setChoosingDeck] = useState(false)
  const [message, setMessage] = useState('')
  const [undo, setUndo] = useState<ScanItem[] | null>(null)
  const total = list.reduce((n, i) => n + (copyPrice(i.card, i.foil) ?? 0) * i.qty, 0)

  const save = useMutation({
    mutationFn: () => saveToCollection(list),
    onSuccess: (res) => {
      scanList.clear()
      void qc.invalidateQueries({ queryKey: ['collection'] })
      void qc.invalidateQueries({ queryKey: ['collection-names'] })
      setMessage(
        t('{n} copies saved to your collection.', { n: res.added }) + (res.missing.length ? ' ' + t('Not found: {names}', { names: res.missing.join(', ') }) : ''),
      )
    },
  })

  const toDeck = useMutation({
    mutationFn: async (id: string) => {
      await addToDeckDraft(id, list)
      return id
    },
    onSuccess: (id) => {
      scanList.clear()
      close()
      router.push(`/deck/${id}`)
    },
  })

  const decks = useQuery({ queryKey: ['decks'], queryFn: api.myDecks, enabled: choosingDeck })

  const close = () => {
    setEditing(null)
    setChoosingDeck(false)
    setMessage('')
    setUndo(null)
    onClose()
  }

  if (editing)
    return (
      <Sheet open={open} onClose={() => setEditing(null)} title={t('Choose the printing')} full>
        <PrintingList
          name={editing.card.name}
          current={editing.card.id}
          onPick={(card) => {
            scanList.change(editing.key, card, editing.foil)
            setEditing(null)
          }}
        />
      </Sheet>
    )

  if (choosingDeck)
    return (
      <Sheet open={open} onClose={() => setChoosingDeck(false)} title={t('Add to which deck?')} full>
        <FlatList
          data={decks.data ?? []}
          keyExtractor={(d) => d.slug}
          ListHeaderComponent={
            <View style={{ gap: 10, paddingBottom: 10 }}>
              {toDeck.isError ? <ErrorBox text={t('Could not open this deck. Try again.')} /> : null}
              <Btn icon="add" label={t('Start a new deck with them')} onPress={() => toDeck.mutate('new')} busy={toDeck.isPending && toDeck.variables === 'new'} />
              {decks.isPending ? <Loading /> : null}
              {decks.isError ? <ErrorBox text={t('Could not load your decks. Check your connection.')} onRetry={() => void decks.refetch()} /> : null}
            </View>
          }
          renderItem={({ item: d }) => (
            <Pressable onPress={() => toDeck.mutate(d.slug)} style={({ pressed }) => [s.row, { paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.line, opacity: pressed ? 0.6 : 1 }]}>
              <ColorPips colors={d.color_identity} />
              <T style={{ flex: 1 }} numberOfLines={1}>
                {d.name}
              </T>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          )}
        />
      </Sheet>
    )

  return (
    <Sheet open={open} onClose={close} title={`${t('Scanned')} · ${copies(list)}`} full>
      {message ? (
        <View style={[s.card, { gap: 10, marginBottom: 10 }]}>
          <T>{message}</T>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn
              small
              kind="ghost"
              label={t('See collection')}
              onPress={() => {
                close()
                router.navigate('/collection')
              }}
            />
            <Btn small label={t('Scan more')} onPress={close} />
          </View>
        </View>
      ) : null}
      {undo ? (
        <View style={[s.row, s.card, { marginBottom: 10, padding: 10 }]}>
          <T style={{ flex: 1 }}>{t('List cleared.')}</T>
          <Pressable
            onPress={() => {
              scanList.restore(undo)
              setUndo(null)
            }}
          >
            <T bold style={{ color: colors.gold }}>
              {t('Undo')}
            </T>
          </Pressable>
        </View>
      ) : null}
      <FlatList
        data={list}
        keyExtractor={(i) => i.key}
        style={{ flexGrow: 0, flexShrink: 1 }}
        ListEmptyComponent={message || undo ? undefined : <T muted style={{ paddingVertical: 24, textAlign: 'center' }}>{t('No cards yet. Point the camera at a card to start.')}</T>}
        renderItem={({ item }) => {
          const canFoil = item.card.finishes.includes('nonfoil') && item.card.finishes.some((f) => f !== 'nonfoil')
          return (
            <View style={[s.row, { paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.line }]}>
              <Pressable onPress={() => setEditing(item)} accessibilityLabel={t('Choose the printing')}>
                <Image source={{ uri: item.card.small }} style={s.thumb} contentFit="cover" />
              </Pressable>
              <Pressable style={{ flex: 1 }} onPress={() => setEditing(item)}>
                <T bold numberOfLines={1}>
                  {item.card.printedName ?? item.card.name}
                </T>
                <T muted size={12} numberOfLines={1}>
                  {item.card.set.toUpperCase()} · {item.card.number}
                  {item.card.lang !== 'en' ? ` · ${item.card.lang.toUpperCase()}` : ''}
                </T>
                <T size={13} style={{ color: colors.gold }}>
                  {usd(copyPrice(item.card, item.foil), lang)}
                </T>
              </Pressable>
              {canFoil || item.foil ? (
                <Pressable
                  accessibilityLabel={t('Make foil')}
                  accessibilityState={{ selected: item.foil }}
                  disabled={!canFoil}
                  onPress={() => scanList.change(item.key, item.card, !item.foil)}
                  style={{ padding: 6 }}
                >
                  <Ionicons name="sparkles" size={18} color={item.foil ? colors.gold : colors.faint} />
                </Pressable>
              ) : null}
              <Stepper value={item.qty} onChange={(n) => scanList.setQty(item.key, n)} />
            </View>
          )
        }}
      />
      {list.length ? (
        <View style={{ gap: 8, paddingTop: 12 }}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <T muted>{t('{n} copies', { n: copies(list) })}</T>
            <T bold style={{ color: colors.gold }}>
              {usd(total, lang)}
            </T>
          </View>
          {save.isError ? <ErrorBox text={save.error instanceof Error ? save.error.message : t('Could not save. Check your connection and try again.')} /> : null}
          <Btn icon="albums-outline" label={t('Save to collection')} onPress={() => save.mutate()} busy={save.isPending} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn
              kind="ghost"
              icon="layers-outline"
              style={{ flex: 1 }}
              label={deck ? t('Add to the deck') : t('To a deck')}
              busy={toDeck.isPending}
              onPress={() => (deck ? toDeck.mutate(deck) : setChoosingDeck(true))}
            />
            <Btn
              kind="ghost"
              icon="trash-outline"
              label={t('Clear')}
              onPress={() => {
                setUndo(list)
                setMessage('')
                scanList.clear()
              }}
            />
          </View>
        </View>
      ) : null}
    </Sheet>
  )
}
