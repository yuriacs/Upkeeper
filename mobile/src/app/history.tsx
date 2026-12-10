/** Meu histórico: os números, os melhores decks e cada partida (mesas e sorteios), como no site */
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import { FlatList, View } from 'react-native'
import type { MyDraw } from '@site/types'
import { Btn, Empty, ErrorBox, Loading, s, T } from '@/components/ui'
import { DeckLine, Section, shortDate, WinRate } from '@/components/social'
import { api } from '@/lib/api'
import { useLang, useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function HistoryScreen() {
  const t = useT()
  const stats = useQuery({ queryKey: ['my-stats'], queryFn: api.myStats })
  const draws = useInfiniteQuery({
    queryKey: ['my-draws'],
    queryFn: ({ pageParam }) => api.myDraws(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (last.next ? all.length + 1 : undefined),
  })
  const items = draws.data?.pages.flatMap((p) => p.results) ?? []
  const st = stats.data

  return (
    <>
      <Stack.Screen options={{ title: t('My history') }} />
      <FlatList
        data={items}
        keyExtractor={(d) => `${d.code}-${d.position}`}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        refreshing={draws.isRefetching}
        onRefresh={() => void Promise.all([draws.refetch(), stats.refetch()])}
        onEndReached={() => draws.hasNextPage && !draws.isFetchingNextPage && void draws.fetchNextPage()}
        onEndReachedThreshold={0.4}
        ListHeaderComponent={
          <View style={{ gap: 16, marginBottom: 6 }}>
            {st ? (
              <View style={[s.card, s.row, { justifyContent: 'space-around' }]}>
                <Num value={st.games} label={t('games')} />
                <Num value={st.wins} label={t('wins')} />
                <Num value={st.games ? `${Math.round(st.win_rate * 100)}%` : '—'} label={t('win rate')} />
                <Num value={st.draws} label={t('deals')} />
              </View>
            ) : null}
            {st?.best_decks.length ? (
              <Section title={t('Your best decks')}>
                <View style={[s.card, { gap: 12 }]}>
                  {st.best_decks.map((r) => (
                    <DeckLine key={r.deck.slug} deck={r.deck} right={<WinRate wins={r.wins} games={r.games} />} />
                  ))}
                </View>
              </Section>
            ) : null}
            <T bold size={13} style={{ color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.8 }}>
              {t('Games')}
            </T>
          </View>
        }
        ListEmptyComponent={
          draws.isPending ? (
            <Loading />
          ) : draws.isError ? (
            <ErrorBox text={t('Could not load your history. Check your connection.')} onRetry={() => void draws.refetch()} />
          ) : (
            <Empty icon="time-outline" title={t('No games yet.')} text={t('Your games at the virtual table show up here.')} />
          )
        }
        ListFooterComponent={draws.isFetchingNextPage ? <Loading /> : draws.hasNextPage ? <Btn kind="ghost" small label={t('Load more')} onPress={() => void draws.fetchNextPage()} /> : undefined}
        renderItem={({ item }) => <Game d={item} />}
      />
    </>
  )
}

function Num({ value, label }: { value: number | string; label: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <T bold size={18}>
        {value}
      </T>
      <T muted size={11}>
        {label}
      </T>
    </View>
  )
}

function Game({ d }: { d: MyDraw }) {
  const t = useT()
  const lang = useLang()
  const result = d.result === 'won' ? t('Won') : d.result === 'lost' ? t('Lost') : t('No result')
  const color = d.result === 'won' ? colors.green : d.result === 'lost' ? colors.red : colors.muted
  return (
    <View style={[s.card, { gap: 10, borderLeftWidth: 3, borderLeftColor: color }]}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <T bold style={{ color }}>{result}</T>
        <T muted size={12}>
          {shortDate(d.created_at, lang)} · {d.mode === 'table' ? t('table') : t('deal')}
        </T>
      </View>
      {d.deck ? <DeckLine deck={d.deck} /> : null}
      {d.opponents.length ? (
        <T muted size={13} numberOfLines={2}>
          {t('Against: {names}', { names: d.opponents.map((o) => (o.deck ? `${o.player_name} (${o.deck.name})` : o.player_name)).join(', ') })}
        </T>
      ) : null}
      {d.result === 'lost' && d.winner ? (
        <T muted size={13}>
          {t('Winner: {name}', { name: d.winner })}
        </T>
      ) : null}
    </View>
  )
}
