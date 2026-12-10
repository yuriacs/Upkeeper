/** Um grupo de jogo: ranking, últimas partidas entre os membros, membros e o convite */
import { Ionicons } from '@expo/vector-icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Alert, Pressable, RefreshControl, ScrollView, Share, View } from 'react-native'
import { Btn, Empty, ErrorBox, Loading, s, T } from '@/components/ui'
import { DeckLine, Segments, shortDate, WinRate } from '@/components/social'
import { api, SITE_URL } from '@/lib/api'
import { groupError } from '@/lib/groups'
import { useLang, useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function PlaygroupScreen() {
  const t = useT()
  const lang = useLang()
  const qc = useQueryClient()
  const { id = '' } = useLocalSearchParams<{ id: string }>()
  const q = useQuery({ queryKey: ['playgroup', id], queryFn: () => api.playgroup(id), retry: false })
  const [tab, setTab] = useState<'ranking' | 'games' | 'members'>('ranking')
  const leave = useMutation({
    mutationFn: () => api.leavePlaygroup(Number(id)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['playgroups'] })
      router.back()
    },
    onError: (e) => Alert.alert(groupError(t, e)),
  })

  const remove = useMutation({
    mutationFn: (game: number) => api.deleteGame(Number(id), game),
    onSuccess: (data) => qc.setQueryData(['playgroup', id], data),
    onError: (e) => Alert.alert(groupError(t, e)),
  })

  if (q.isPending) return <Loading />
  if (q.isError)
    return (
      <View style={{ padding: 16 }}>
        <ErrorBox text={t('Group not found.')} />
      </View>
    )
  const g = q.data
  const names = new Map(g.members.map((m) => [m.id, m.username]))
  const name = (uid: number) => names.get(uid) ?? t('Former member')
  const link = `${SITE_URL}/playgroups/join/${g.code}`

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 16 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.gold} />}
    >
      <Stack.Screen options={{ title: g.name }} />
      <Pressable
        onPress={() => void Share.share({ message: t('Join my playgroup “{name}” on Upkeeper: {link}', { name: g.name, link }) })}
        style={[s.card, s.row, { borderColor: colors.gold }]}
      >
        <Ionicons name="share-social-outline" size={22} color={colors.gold} />
        <View style={{ flex: 1 }}>
          <T bold>{t('Invite to the group')}</T>
          <T muted size={12} numberOfLines={1}>
            {link}
          </T>
        </View>
      </Pressable>

      <Segments
        value={tab}
        onChange={setTab}
        items={[
          ['ranking', t('Ranking')],
          ['games', t('Games ({n})', { n: g.games_total })],
          ['members', t('Members ({n})', { n: g.members.length })],
        ]}
      />

      {tab === 'ranking' &&
        (g.ranking.length === 0 ? (
          <Empty icon="trophy-outline" title={t('No games among the group yet.')} text={t('Play a table game with the group and confirm the winner at the end, or record a game played in person with the life counter: it shows up here.')}>
            <Btn small icon="heart-outline" label={t('Life counter')} onPress={() => router.push('/life')} />
          </Empty>
        ) : (
          <View style={[s.card, { padding: 0 }]}>
            {g.ranking.map((r, i) => (
              <Pressable
                key={r.user}
                onPress={() => router.push(`/profile/${encodeURIComponent(name(r.user))}`)}
                style={[s.row, { padding: 12, borderTopWidth: i ? 1 : 0, borderColor: colors.line, backgroundColor: r.user === g.you ? 'rgba(236,185,63,0.08)' : undefined }]}
              >
                {i === 0 ? <Ionicons name="trophy" size={18} color={colors.gold} style={{ width: 28 }} /> : <T bold style={{ width: 28, color: colors.muted }}>{i + 1}</T>}
                <T style={{ flex: 1 }} numberOfLines={1}>
                  {name(r.user)}
                </T>
                <WinRate wins={r.wins} games={r.games} />
              </Pressable>
            ))}
          </View>
        ))}

      {tab === 'games' &&
        (g.games.length === 0 ? (
          <Empty icon="game-controller-outline" title={t('No games among the group yet.')} />
        ) : (
          g.games.map((game) => (
            <View key={`${game.in_person ? 'p' : 't'}${game.id}`} style={[s.card, { gap: 10 }]}>
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <T muted size={12} style={{ flex: 1 }}>
                  {shortDate(game.finished_at, lang)}
                  {game.turns ? ` · ${t('{n} turns', { n: game.turns })}` : ''}
                  {game.in_person ? ` · ${t('in person')}` : ''}
                </T>
                {game.can_delete ? (
                  <Pressable
                    hitSlop={8}
                    accessibilityLabel={t('Delete this game')}
                    onPress={() =>
                      Alert.alert(t('Delete this game?'), t('It leaves the group’s ranking.'), [
                        { text: t('Cancel'), style: 'cancel' },
                        { text: t('Delete'), style: 'destructive', onPress: () => remove.mutate(game.id) },
                      ])
                    }
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.muted} />
                  </Pressable>
                ) : null}
              </View>
              {game.players.map((p, i) => (
                <View key={i} style={{ gap: 4 }}>
                  <View style={[s.row, { gap: 6 }]}>
                    {p.won ? <Ionicons name="trophy" size={14} color={colors.gold} /> : null}
                    <T bold={p.won} size={14} style={p.won ? { color: colors.gold } : undefined}>
                      {name(p.user)}
                    </T>
                  </View>
                  {p.deck ? <DeckLine deck={p.deck} /> : null}
                </View>
              ))}
            </View>
          ))
        ))}

      {tab === 'members' && (
        <View style={{ gap: 12 }}>
          <View style={[s.card, { padding: 0 }]}>
            {g.members.map((m, i) => (
              <Pressable
                key={m.id}
                onPress={() => router.push(`/profile/${encodeURIComponent(m.username)}`)}
                style={[s.row, { padding: 12, borderTopWidth: i ? 1 : 0, borderColor: colors.line }]}
              >
                <T style={{ flex: 1 }} numberOfLines={1}>
                  {m.username}
                </T>
                {m.owner ? (
                  <T size={12} style={{ color: colors.gold }}>
                    {t('Owner')}
                  </T>
                ) : null}
                <T muted size={12}>
                  {shortDate(m.joined_at, lang)}
                </T>
              </Pressable>
            ))}
          </View>
          <Btn
            kind="danger"
            icon="exit-outline"
            label={t('Leave the group')}
            onPress={() =>
              Alert.alert(t('Leave this group?'), g.name, [
                { text: t('Cancel'), style: 'cancel' },
                { text: t('Leave'), style: 'destructive', onPress: () => leave.mutate() },
              ])
            }
          />
          <T muted size={12}>
            {t('To rename the group or remove members, use the site.')}
          </T>
        </View>
      )}
    </ScrollView>
  )
}
