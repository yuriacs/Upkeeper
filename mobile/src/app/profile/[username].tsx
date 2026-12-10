/** Perfil público de um jogador (o mesmo de /u/:nome no site), com o confronto direto com você */
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { Stack, useLocalSearchParams } from 'expo-router'
import { ScrollView, View } from 'react-native'
import { ErrorBox, Loading, s, T } from '@/components/ui'
import { Avatar, DeckLine, Section, shortDate, WinRate } from '@/components/social'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useLang, useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function ProfileScreen() {
  const t = useT()
  const lang = useLang()
  const { user } = useAuth()
  const { username = '' } = useLocalSearchParams<{ username: string }>()
  const me = user?.username.toLowerCase() === username.toLowerCase()
  const q = useQuery({ queryKey: ['profile', username], queryFn: () => api.profile(username) })
  const versus = useQuery({ queryKey: ['versus', username], queryFn: () => api.versus(username), enabled: !me })

  if (q.isPending) return <Loading />
  if (q.isError)
    return (
      <View style={{ padding: 16 }}>
        <ErrorBox text={t('Player not found.')} onRetry={() => void q.refetch()} />
      </View>
    )
  const p = q.data
  const hours = Math.round((p.stats.seconds_played ?? 0) / 3600)
  const earned = p.achievements.filter((a) => a.earned).length
  const tiles: [string, string | number][] = [
    [t('Games'), p.stats.games],
    [t('Wins'), p.stats.wins],
    [t('Win rate'), p.stats.games ? `${Math.round(p.stats.win_rate * 100)}%` : '—'],
    [t('Hours played'), hours],
    [t('Commanders'), p.stats.commanders],
    [t('Decks'), p.stats.decks],
  ]
  if (p.ratings?.tables != null) tiles.push([t('Rating (tables)'), Math.round(p.ratings.tables)])
  if (p.ratings?.draws != null) tiles.push([t('Rating (deals)'), Math.round(p.ratings.draws)])
  const v = versus.data

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }}>
      <Stack.Screen options={{ title: p.username }} />
      <View style={[s.row, { gap: 14 }]}>
        <Avatar uri={p.avatar} size={72} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={[s.row, { gap: 6 }]}>
            <T bold size={22} numberOfLines={1} style={{ flexShrink: 1 }}>
              {p.username}
            </T>
            {p.supporter || p.founder ? <Ionicons name="heart" size={16} color={colors.gold} /> : null}
          </View>
          <T muted size={13}>
            {t('Since {date}', { date: shortDate(p.joined, lang) })}
          </T>
          {p.seasons?.length ? (
            <T size={13} style={{ color: colors.gold }}>
              {t('Season champion ×{n}', { n: p.seasons.length })}
            </T>
          ) : null}
        </View>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {tiles.map(([label, value]) => (
          <View key={label} style={[s.card, { width: '31.5%', padding: 10, alignItems: 'center' }]}>
            <T bold size={18}>
              {value}
            </T>
            <T muted size={11} style={{ textAlign: 'center' }}>
              {label}
            </T>
          </View>
        ))}
      </View>

      {v && v.games > 0 ? (
        <Section title={t('You against {name}', { name: p.username })}>
          <View style={[s.card, { gap: 8 }]}>
            <View style={[s.row, { justifyContent: 'space-around' }]}>
              <View style={{ alignItems: 'center' }}>
                <T bold size={24} style={{ color: colors.green }}>
                  {v.my_wins}
                </T>
                <T muted size={12}>
                  {t('your wins')}
                </T>
              </View>
              <T muted>{t('{n} games', { n: v.games })}</T>
              <View style={{ alignItems: 'center' }}>
                <T bold size={24} style={{ color: colors.red }}>
                  {v.their_wins}
                </T>
                <T muted size={12}>
                  {t('their wins')}
                </T>
              </View>
            </View>
          </View>
        </Section>
      ) : null}

      {p.commanders.length ? (
        <Section title={t('Most played commanders')}>
          <View style={[s.card, { gap: 10 }]}>
            {p.commanders.slice(0, 6).map((c) => (
              <View key={c.name} style={[s.row, { gap: 10 }]}>
                {c.image ? <Image source={{ uri: c.image }} style={{ width: 36, height: 50, borderRadius: 4 }} /> : null}
                <T style={{ flex: 1 }} numberOfLines={1}>
                  {c.name}
                </T>
                <WinRate wins={c.wins} games={c.games} />
              </View>
            ))}
          </View>
        </Section>
      ) : null}

      {p.decks.length ? (
        <Section title={t('Decks')}>
          <View style={[s.card, { gap: 12 }]}>
            {p.decks.slice(0, 10).map((d) => (
              <DeckLine key={d.slug} deck={d} />
            ))}
          </View>
        </Section>
      ) : null}

      <Section title={t('Achievements')}>
        <View style={[s.card, { gap: 8 }]}>
          <T>{t('{n} of {total} achievements', { n: earned, total: p.achievements.length })}</T>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.raised, overflow: 'hidden' }}>
            <View style={{ height: 8, width: `${p.achievements.length ? (earned / p.achievements.length) * 100 : 0}%`, backgroundColor: colors.gold }} />
          </View>
        </View>
      </Section>
    </ScrollView>
  )
}
