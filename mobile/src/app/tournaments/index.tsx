/** Torneios: os abertos para inscrição, os em andamento e os encerrados (criar fica no site) */
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import * as WebBrowser from 'expo-web-browser'
import { router, Stack } from 'expo-router'
import { Pressable, RefreshControl, ScrollView, View } from 'react-native'
import type { TournamentSummary } from '@site/types'
import { kindLabel, statusLabel } from '@site/tournaments'
import { Btn, Empty, ErrorBox, Loading, s, T } from '@/components/ui'
import { Section } from '@/components/social'
import { api, SITE_URL } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function TournamentsScreen() {
  const t = useT()
  const q = useQuery({ queryKey: ['tournaments'], queryFn: api.tournaments })
  const all = q.data?.tournaments ?? []
  const mine = all.filter((x) => x.joined && x.status !== 'finished')
  const open = all.filter((x) => !x.joined && x.status === 'open')
  const running = all.filter((x) => !x.joined && x.status === 'running')
  const done = all.filter((x) => x.status === 'finished').slice(0, 10)

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 18 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.gold} />}
    >
      <Stack.Screen options={{ title: t('Tournaments') }} />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox text={t('Could not load the tournaments.')} onRetry={() => void q.refetch()} />
      ) : all.length === 0 ? (
        <Empty icon="trophy-outline" title={t('No tournaments right now.')} text={t('Tournaments are created on the site.')} />
      ) : (
        <>
          <List title={t('Yours')} items={mine} />
          <List title={t('Sign-up open')} items={open} />
          <List title={t('Running')} items={running} />
          <List title={t('Finished')} items={done} />
        </>
      )}
      <Btn kind="ghost" small icon="open-outline" label={t('Create a tournament on the site')} onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}/tournaments`)} />
    </ScrollView>
  )
}

function List({ title, items }: { title: string; items: TournamentSummary[] }) {
  const t = useT()
  if (!items.length) return null
  return (
    <Section title={title}>
      <View style={[s.card, { padding: 0 }]}>
        {items.map((x, i) => (
          <Pressable key={x.id} onPress={() => router.push(`/tournaments/${x.id}`)} style={[s.row, { padding: 12, borderTopWidth: i ? 1 : 0, borderColor: colors.line }]}>
            {x.sealed?.icon ? (
              <Image source={{ uri: x.sealed.icon }} style={{ width: 20, height: 20 }} tintColor={colors.gold} contentFit="contain" />
            ) : (
              <Ionicons name={x.kind === 'league' ? 'grid-outline' : 'git-network-outline'} size={20} color={colors.gold} />
            )}
            <View style={{ flex: 1 }}>
              <T bold numberOfLines={1}>
                {x.name}
              </T>
              <T muted size={12} numberOfLines={1}>
                {kindLabel(t, x.kind, x.team_size, x.format)} · {statusLabel(t, x.status, x.round)} · {t('{n} signed up', { n: x.entries })}
                {x.friends_only ? ` · ${t('friends only')}` : ''}
              </T>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>
        ))}
      </View>
    </Section>
  )
}
