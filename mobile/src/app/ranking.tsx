/** Ranking: rating (Elo) e mais vitórias das mesas ou dos sorteios, e a temporada do mês */
import { useQuery } from '@tanstack/react-query'
import { router, Stack } from 'expo-router'
import { useState, type ReactNode } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { ErrorBox, Loading, s, T } from '@/components/ui'
import { Section, Segments, WinRate } from '@/components/social'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useLang, useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

type Tab = 'rating' | 'wins' | 'season'

export default function RankingScreen() {
  const t = useT()
  const lang = useLang()
  const { user } = useAuth()
  const [tab, setTab] = useState<Tab>('rating')
  const [source, setSource] = useState<'tables' | 'draws'>('tables')
  const stats = useQuery({ queryKey: ['stats', source], queryFn: () => api.stats(source), enabled: tab !== 'season' })
  const season = useQuery({ queryKey: ['season'], queryFn: api.season, enabled: tab === 'season' })
  const q = tab === 'season' ? season : stats
  const open = (name: string) => router.push(`/profile/${encodeURIComponent(name)}`)
  const mine = (name: string) => name.toLowerCase() === user?.username.toLowerCase()
  const month = season.data
    ? new Date(season.data.month + 'T12:00:00').toLocaleDateString(lang === 'pt' ? 'pt-BR' : 'en-US', { month: 'long', year: 'numeric' })
    : ''

  const rows: { name: string; right: ReactNode }[] =
    tab === 'rating'
      ? (stats.data?.rated ?? []).map((r) => ({
          name: r.username,
          right: (
            <View style={{ alignItems: 'flex-end' }}>
              <T bold style={{ color: colors.gold }}>
                {Math.round(r.rating)}
              </T>
              <T muted size={12}>
                {t('{n} games', { n: r.games })}
              </T>
            </View>
          ),
        }))
      : tab === 'wins'
        ? (stats.data?.players ?? []).map((p) => ({ name: p.username, right: <WinRate wins={p.wins} games={p.games} /> }))
        : (season.data?.players ?? []).map((p) => ({ name: p.username, right: <WinRate wins={p.wins} games={p.games} /> }))

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
      <Stack.Screen options={{ title: t('Ranking') }} />
      <Segments
        value={tab}
        onChange={setTab}
        items={[
          ['rating', t('Rating')],
          ['wins', t('Most wins')],
          ['season', t('Season')],
        ]}
      />
      {tab !== 'season' ? (
        <Segments
          small
          value={source}
          onChange={setSource}
          items={[
            ['tables', t('Tables')],
            ['draws', t('Deals')],
          ]}
        />
      ) : (
        <T muted>{t('Most wins in {month} (tables and deals).', { month })}</T>
      )}
      {tab === 'rating' && stats.data?.rated_min ? (
        <T muted size={13}>
          {t('Only players with {n} games or more.', { n: stats.data.rated_min })}
        </T>
      ) : null}
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox text={t('Could not load the ranking.')} onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <T muted style={{ textAlign: 'center', padding: 20 }}>
          {t('Nobody here yet.')}
        </T>
      ) : (
        <View style={[s.card, { padding: 0 }]}>
          {rows.map((r, i) => (
            <Pressable
              key={r.name}
              onPress={() => open(r.name)}
              style={[s.row, { padding: 12, borderTopWidth: i ? 1 : 0, borderColor: colors.line, backgroundColor: mine(r.name) ? 'rgba(236,185,63,0.08)' : undefined }]}
            >
              <T bold style={{ width: 28, color: i < 3 ? colors.gold : colors.muted }}>
                {i + 1}
              </T>
              <T style={{ flex: 1 }} numberOfLines={1}>
                {r.name}
              </T>
              {r.right}
            </Pressable>
          ))}
        </View>
      )}
      {tab === 'season' && season.data?.champions.length ? (
        <Section title={t('Past champions')}>
          <View style={[s.card, { gap: 8 }]}>
            {season.data.champions.map((c) => (
              <Pressable key={c.month} onPress={() => open(c.username)} style={s.row}>
                <T muted size={13} style={{ width: 90 }}>
                  {new Date(c.month + 'T12:00:00').toLocaleDateString(lang === 'pt' ? 'pt-BR' : 'en-US', { month: 'short', year: 'numeric' })}
                </T>
                <T style={{ flex: 1 }}>{c.username}</T>
                <T muted size={13}>
                  {t('{n} wins', { n: c.wins })}
                </T>
              </Pressable>
            ))}
          </View>
        </Section>
      ) : null}
    </ScrollView>
  )
}
