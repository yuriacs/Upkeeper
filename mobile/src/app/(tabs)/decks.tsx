/** Seus decks montados (os mesmos do site) e o atalho para montar um novo */
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { FlatList, Pressable, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { loadDraft } from '@site/deckbuilder'
import { Btn, ColorPips, Empty, ErrorBox, Loading, s, T } from '@/components/ui'
import { api } from '@/lib/api'
import { useLang, useT } from '@/lib/i18n'
import { colors, usd } from '@/lib/theme'

export default function DecksScreen() {
  const t = useT()
  const lang = useLang()
  const decks = useQuery({ queryKey: ['decks'], queryFn: api.myDecks })
  // Rascunhos mudam no editor: relê ao voltar para esta aba
  const [, setTick] = useState(0)
  useFocusEffect(useCallback(() => setTick((n) => n + 1), []))
  const newDraft = loadDraft()

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={[s.row, { padding: 16, paddingBottom: 8, justifyContent: 'space-between' }]}>
        <T bold size={24}>
          {t('Decks')}
        </T>
        <Btn small icon="add" label={t('New')} onPress={() => router.push('/deck/new')} />
      </View>
      {decks.isPending ? (
        <Loading />
      ) : decks.isError ? (
        <View style={{ padding: 16 }}>
          <ErrorBox text={t('Could not load your decks. Check your connection.')} onRetry={() => void decks.refetch()} />
        </View>
      ) : (
        <FlatList
          data={decks.data}
          keyExtractor={(d) => d.slug}
          contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 10 }}
          refreshing={decks.isRefetching}
          onRefresh={() => void decks.refetch()}
          ListHeaderComponent={
            newDraft && (newDraft.commanders.length || newDraft.cards.length) ? (
              <Pressable onPress={() => router.push('/deck/new')} style={[s.card, s.row, { borderColor: colors.gold, marginBottom: 10 }]}>
                <Ionicons name="create-outline" size={22} color={colors.gold} />
                <View style={{ flex: 1 }}>
                  <T bold>{newDraft.name || newDraft.commanders.map((c) => c.name.split(' // ')[0]).join(' & ') || t('New deck')}</T>
                  <T muted size={13}>
                    {t('New deck (not saved)')}
                  </T>
                </View>
              </Pressable>
            ) : undefined
          }
          ListEmptyComponent={
            <Empty
              icon="layers-outline"
              title={t('You have no decks yet.')}
              text={t('Build one here, choosing the commander and the cards, or scan the cards of a deck you already have on the table.')}
            >
              <Btn icon="add" label={t('Build a deck')} onPress={() => router.push('/deck/new')} />
              <Btn kind="ghost" icon="scan" label={t('Scan a deck')} onPress={() => router.navigate({ pathname: '/', params: { deck: 'new' } })} />
            </Empty>
          }
          renderItem={({ item: d }) => {
            const art = d.face_commander?.image_art_crop || d.face_commander?.image_normal
            const dirty = !!loadDraft(d.slug)
            return (
              <Pressable onPress={() => router.push(`/deck/${d.slug}`)} style={({ pressed }) => [s.card, { padding: 0, overflow: 'hidden', opacity: pressed ? 0.75 : 1 }]}>
                {art ? <Image source={{ uri: art }} style={{ width: '100%', height: 90 }} contentFit="cover" /> : null}
                <View style={{ padding: 12, gap: 4 }}>
                  <View style={[s.row, { justifyContent: 'space-between' }]}>
                    <T bold numberOfLines={1} style={{ flex: 1 }}>
                      {d.name}
                    </T>
                    <ColorPips colors={d.color_identity} />
                  </View>
                  <View style={[s.row, { gap: 10 }]}>
                    {d.bracket ? (
                      <T muted size={13}>
                        Bracket {d.bracket}
                      </T>
                    ) : null}
                    {d.price_usd ? (
                      <T size={13} style={{ color: colors.gold }}>
                        {usd(Number(d.price_usd), lang)}
                      </T>
                    ) : null}
                    {dirty ? (
                      <T size={13} style={{ color: colors.ember }}>
                        {t('unsaved changes')}
                      </T>
                    ) : null}
                  </View>
                </View>
              </Pressable>
            )
          }}
        />
      )}
    </SafeAreaView>
  )
}
