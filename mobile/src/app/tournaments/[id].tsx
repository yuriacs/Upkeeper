/*
 * Um torneio: inscrever-se ou sair, a sua partida (a mesa abre no navegador), a chave por rodada
 * ou a classificação da liga e o campeão. Começar e lançar resultados ficam com o organizador no site.
 */
import { Ionicons } from '@expo/vector-icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as WebBrowser from 'expo-web-browser'
import { Stack, useLocalSearchParams } from 'expo-router'
import { Alert, RefreshControl, ScrollView, View } from 'react-native'
import type { TournamentDetail, TournamentMatch } from '@site/types'
import { kindLabel, placeLabel, roundName, statusLabel, tournamentError } from '@site/tournaments'
import { Btn, ErrorBox, Loading, s, T } from '@/components/ui'
import { Section } from '@/components/social'
import { api, ApiError, SITE_URL } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function TournamentScreen() {
  const t = useT()
  const qc = useQueryClient()
  const { id = '' } = useLocalSearchParams<{ id: string }>()
  const q = useQuery({ queryKey: ['tournament', id], queryFn: () => api.tournament(id), refetchInterval: 20_000 })
  const act = useMutation({
    mutationFn: (action: 'join' | 'leave') => api.tournamentAction(Number(id), action),
    onSuccess: (data) => {
      qc.setQueryData(['tournament', id], data)
      void qc.invalidateQueries({ queryKey: ['tournaments'] })
    },
  })

  if (q.isPending) return <Loading />
  if (q.isError)
    return (
      <View style={{ padding: 16 }}>
        <ErrorBox text={t('Could not load the tournament.')} onRetry={() => void q.refetch()} />
      </View>
    )
  const tr = q.data
  const entry = (eid: number | null | undefined) => tr.entries.find((e) => e.id === eid)
  const label = (eid: number | null | undefined) => entry(eid)?.name ?? '—'
  const rounds = [...new Set(tr.matches.map((m) => m.round))].sort((a, b) => b - a)
  const open = (path: string) => void WebBrowser.openBrowserAsync(`${SITE_URL}${path}`)

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 16 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.gold} />}
    >
      <Stack.Screen options={{ title: tr.name }} />
      <View style={{ gap: 4 }}>
        <T bold size={22}>
          {tr.name}
        </T>
        <T muted size={13}>
          {kindLabel(t, tr.kind, tr.team_size, tr.format)} · {statusLabel(t, tr.status, tr.round)}
          {tr.organizer ? ` · ${t('by {name}', { name: tr.organizer })}` : ''}
        </T>
        {tr.sealed ? (
          <T muted size={13}>
            {t('Set: {name}', { name: tr.sealed.name })}
          </T>
        ) : null}
      </View>

      {tr.champion_players.length ? (
        <View style={[s.card, s.row, { borderColor: colors.gold }]}>
          <Ionicons name="trophy" size={28} color={colors.gold} />
          <View style={{ flex: 1 }}>
            <T muted size={12}>
              {t('Champion')}
            </T>
            <T bold size={18}>
              {tr.champion_players.map((c) => c.username).join(' & ')}
            </T>
          </View>
        </View>
      ) : null}

      {tr.your_match ? (
        <Btn icon="game-controller" label={t('Go to your match')} onPress={() => open(`/table/${tr.your_match}`)} />
      ) : null}
      {tr.format === 'prerelease' && tr.you !== null ? (
        <Btn kind="ghost" icon="gift-outline" label={t('Open your kit on the site')} onPress={() => open(`/tournaments/${tr.id}/kit`)} />
      ) : null}
      {tr.can_join ? <Btn icon="person-add" label={t('Sign up')} busy={act.isPending} onPress={() => act.mutate('join')} /> : null}
      {tr.you !== null && tr.status === 'open' ? (
        <Btn
          kind="danger"
          small
          icon="exit-outline"
          label={t('Leave the tournament')}
          onPress={() =>
            Alert.alert(t('Leave the tournament?'), tr.name, [
              { text: t('Cancel'), style: 'cancel' },
              { text: t('Leave'), style: 'destructive', onPress: () => act.mutate('leave') },
            ])
          }
        />
      ) : null}
      {act.isError ? <ErrorBox text={act.error instanceof ApiError ? tournamentError(t, act.error.message) : t('Something went wrong. Try again.')} /> : null}

      {tr.standings ? (
        <Section title={t('Standings')}>
          <View style={[s.card, { padding: 0 }]}>
            {tr.standings.map((st, i) => (
              <View key={st.entry} style={[s.row, { padding: 12, borderTopWidth: i ? 1 : 0, borderColor: colors.line, backgroundColor: entry(st.entry)?.you ? 'rgba(236,185,63,0.08)' : undefined }]}>
                <T bold style={{ width: 28, color: i < 3 ? colors.gold : colors.muted }}>
                  {i + 1}
                </T>
                <T style={{ flex: 1 }} numberOfLines={1}>
                  {label(st.entry)}
                </T>
                <T muted size={12}>
                  {t('{n} wins', { n: st.wins })} ·{' '}
                </T>
                <T bold style={{ color: colors.gold }}>
                  {t('{n} pts', { n: st.points })}
                </T>
              </View>
            ))}
          </View>
        </Section>
      ) : null}

      {rounds.map((r) => (
        <Section key={r} title={tr.kind === 'league' ? t('Round {n}', { n: r }) : roundName(t, r, tr.rounds)}>
          {tr.matches
            .filter((m) => m.round === r)
            .sort((a, b) => a.slot - b.slot)
            .map((m) => (
              <Match key={m.id} m={m} tr={tr} label={label} onOpen={(code, mine) => open(mine ? `/table/${code}` : `/table/${code}?watch`)} />
            ))}
        </Section>
      ))}

      <Section title={t('Players ({n})', { n: tr.entries.length })}>
        <View style={[s.card, { gap: 6 }]}>
          {tr.entries.map((e) => (
            <View key={e.id} style={s.row}>
              <T style={{ flex: 1, opacity: e.dropped ? 0.45 : 1 }} bold={e.you} numberOfLines={1}>
                {e.name}
                {e.players.length > 1 ? ` (${e.players.join(' & ')})` : ''}
              </T>
              {e.deck_ready === false ? (
                <T muted size={12}>
                  {t('building the deck')}
                </T>
              ) : null}
              {e.dropped ? (
                <T muted size={12}>
                  {t('out')}
                </T>
              ) : null}
            </View>
          ))}
        </View>
      </Section>
    </ScrollView>
  )
}

function Match({ m, tr, label, onOpen }: { m: TournamentMatch; tr: TournamentDetail; label: (id: number | null | undefined) => string; onOpen: (code: string, mine: boolean) => void }) {
  const t = useT()
  const mine = m.seats.some((x) => x.entry === tr.you)
  const seats = tr.kind === 'league' ? [...m.seats].sort((a, b) => (a.place ?? 9) - (b.place ?? 9)) : [...m.seats].sort((a, b) => a.side - b.side)
  return (
    <View style={[s.card, { gap: 6, borderColor: mine ? colors.gold : colors.line }]}>
      {m.bye ? (
        <T muted>{t('{name} advances without playing', { name: label(m.seats[0]?.entry) })}</T>
      ) : (
        seats.map((x) => {
          const won = tr.kind === 'league' ? x.place === 1 : m.winner === x.entry
          return (
            <View key={x.entry} style={s.row}>
              {won ? <Ionicons name="trophy" size={14} color={colors.gold} /> : <View style={{ width: 14 }} />}
              <T bold={won} style={{ flex: 1, color: won ? colors.gold : colors.parchment }} numberOfLines={1}>
                {label(x.entry)}
              </T>
              {tr.kind === 'league' && x.place ? (
                <T muted size={12}>
                  {placeLabel(t, x.place)}
                </T>
              ) : null}
            </View>
          )
        })
      )}
      {m.code && !m.done ? <Btn small kind={mine ? 'primary' : 'ghost'} icon={mine ? 'game-controller' : 'eye-outline'} label={mine ? t('Play') : t('Watch')} onPress={() => onOpen(m.code!, mine)} /> : null}
    </View>
  )
}
