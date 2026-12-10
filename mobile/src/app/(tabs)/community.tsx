/** Comunidade: o seu perfil e os atalhos para ranking, histórico, amigos, grupos e boosters */
import { useQuery } from '@tanstack/react-query'
import { router } from 'expo-router'
import { Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { s, T } from '@/components/ui'
import { Avatar, NavRow, Section } from '@/components/social'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function CommunityScreen() {
  const t = useT()
  const { user } = useAuth()
  const stats = useQuery({ queryKey: ['my-stats'], queryFn: api.myStats })
  const profile = useQuery({ queryKey: ['profile', user?.username], queryFn: () => api.profile(user!.username), enabled: !!user })
  const friends = useQuery({ queryKey: ['friends'], queryFn: api.friends })
  const season = useQuery({ queryKey: ['season'], queryFn: api.season })
  const refresh = () => Promise.all([stats.refetch(), profile.refetch(), friends.refetch(), season.refetch()])
  const online = friends.data?.friends.filter((f) => f.online).length ?? 0
  const rating = profile.data?.ratings?.tables ?? profile.data?.ratings?.draws
  const top = season.data?.players.slice(0, 3) ?? []

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 18 }}
        refreshControl={<RefreshControl refreshing={stats.isRefetching} onRefresh={() => void refresh()} tintColor={colors.gold} />}
      >
        <T bold size={24}>
          {t('Community')}
        </T>

        <Pressable onPress={() => user && router.push(`/profile/${encodeURIComponent(user.username)}`)} style={({ pressed }) => [s.card, { gap: 12, opacity: pressed ? 0.8 : 1 }]}>
          <View style={s.row}>
            <Avatar uri={profile.data?.avatar ?? user?.avatar} size={54} />
            <View style={{ flex: 1 }}>
              <T bold size={19}>
                {user?.username}
              </T>
              <T muted size={13}>
                {t('See your profile')}
              </T>
            </View>
            {rating ? (
              <View style={{ alignItems: 'center' }}>
                <T bold size={22} style={{ color: colors.gold }}>
                  {Math.round(rating)}
                </T>
                <T muted size={11}>
                  {t('rating')}
                </T>
              </View>
            ) : null}
          </View>
          {stats.data ? (
            <View style={[s.row, { justifyContent: 'space-around' }]}>
              <Stat value={stats.data.games} label={t('games')} />
              <Stat value={stats.data.wins} label={t('wins')} />
              <Stat value={`${Math.round(stats.data.win_rate * 100)}%`} label={t('win rate')} />
            </View>
          ) : null}
        </Pressable>

        <View style={{ gap: 10 }}>
          <NavRow icon="ribbon-outline" label={t('My account and achievements')} hint={t('Photo, username and the progress of each achievement')} onPress={() => router.push('/account')} />
          <NavRow icon="heart-outline" label={t('Life counter')} hint={t('For games in person: life, commander damage, poison and dice')} onPress={() => router.push('/life')} />
          <NavRow icon="shuffle-outline" label={t('Deal decks')} hint={t('A random precon for each player at the table')} onPress={() => router.push('/deal')} />
          <NavRow icon="book-outline" label={t('Card lookup')} hint={t('Text, rulings, price and your copies')} onPress={() => router.push('/lookup')} />
          <NavRow icon="git-network-outline" label={t('Tournaments')} hint={t('Sign up and follow your matches')} onPress={() => router.push('/tournaments')} />
          <NavRow icon="trophy-outline" label={t('Ranking')} hint={t('Rating, most wins and the season of the month')} onPress={() => router.push('/ranking')} />
          <NavRow icon="time-outline" label={t('My history')} hint={t('Your games and the decks you played')} onPress={() => router.push('/history')} />
          <NavRow
            icon="people-outline"
            label={t('Friends')}
            hint={online ? t('{n} online now', { n: online }) : t('Requests and who is online')}
            badge={friends.data?.incoming.length}
            onPress={() => router.push('/friends')}
          />
          <NavRow icon="people-circle-outline" label={t('Playgroups')} hint={t('Your group’s ranking and games')} onPress={() => router.push('/playgroups')} />
          <NavRow icon="gift-outline" label={t('Open booster packs')} hint={t('Just for fun: nothing is saved')} onPress={() => router.push('/packs')} />
        </View>

        {top.length ? (
          <Section title={t('Season of the month')}>
            <View style={[s.card, { gap: 10 }]}>
              {top.map((p, i) => (
                <Pressable key={p.username} onPress={() => router.push(`/profile/${encodeURIComponent(p.username)}`)} style={s.row}>
                  <T bold style={{ width: 22, color: i === 0 ? colors.gold : colors.muted }}>
                    {i + 1}
                  </T>
                  <T style={{ flex: 1 }} numberOfLines={1}>
                    {p.username}
                  </T>
                  <T muted size={13}>
                    {t('{n} wins', { n: p.wins })}
                  </T>
                </Pressable>
              ))}
            </View>
          </Section>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  )
}

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <T bold size={20}>
        {value}
      </T>
      <T muted size={12}>
        {label}
      </T>
    </View>
  )
}
