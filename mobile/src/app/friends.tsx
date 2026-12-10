/** Amigos: pedidos recebidos, quem está online (e em que mesa), adicionar e remover */
import { Ionicons } from '@expo/vector-icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as WebBrowser from 'expo-web-browser'
import { router, Stack } from 'expo-router'
import { useState } from 'react'
import { Alert, Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native'
import type { FriendItem, Friends } from '@site/types'
import { Btn, Empty, ErrorBox, IconBtn, Loading, s, T } from '@/components/ui'
import { Section } from '@/components/social'
import { api, SITE_URL } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function FriendsScreen() {
  const t = useT()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['friends'], queryFn: api.friends, refetchInterval: 30_000 })
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const set = (data: Friends) => qc.setQueryData(['friends'], data)
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : t('Something went wrong. Try again.'))
  const add = useMutation({
    mutationFn: () => api.addFriend(name.trim()),
    onSuccess: (d) => {
      set(d)
      setName('')
      setError('')
    },
    onError: fail,
  })
  const accept = useMutation({ mutationFn: api.acceptFriend, onSuccess: set, onError: fail })
  const remove = useMutation({ mutationFn: api.removeFriend, onSuccess: set, onError: fail })
  const dismiss = useMutation({ mutationFn: api.dismissInvite, onSuccess: set, onError: fail })
  const confirmRemove = (f: FriendItem, text: string) =>
    Alert.alert(text, f.username, [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Remove'), style: 'destructive', onPress: () => remove.mutate(f.id) },
    ])

  const d = q.data
  const friends = [...(d?.friends ?? [])].sort((a, b) => Number(!!b.online) - Number(!!a.online) || a.username.localeCompare(b.username))

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 18 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.gold} />}
    >
      <Stack.Screen options={{ title: t('Friends') }} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput
          style={[s.input, { flex: 1 }]}
          value={name}
          onChangeText={setName}
          placeholder={t('Username of a friend')}
          placeholderTextColor={colors.faint}
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={() => name.trim() && add.mutate()}
        />
        <Btn icon="person-add" label={t('Add')} busy={add.isPending} disabled={!name.trim()} onPress={() => add.mutate()} />
      </View>
      {error ? <ErrorBox text={error} /> : null}

      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox text={t('Could not load your friends.')} onRetry={() => void q.refetch()} />
      ) : (
        <>
          {d?.invites?.length ? (
            <Section title={t('Table invites')}>
              {d.invites.map((i) => (
                <View key={i.id} style={[s.card, s.row, { borderColor: colors.gold }]}>
                  <Ionicons name="game-controller-outline" size={22} color={colors.gold} />
                  <T style={{ flex: 1 }}>{t('{name} invited you to a table', { name: i.from })}</T>
                  <Btn small label={t('Open')} onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}/table/${i.code}`)} />
                  <IconBtn icon="close" label={t('Dismiss')} onPress={() => dismiss.mutate(i.id)} />
                </View>
              ))}
            </Section>
          ) : null}

          {d?.incoming.length ? (
            <Section title={t('Requests ({n})', { n: d.incoming.length })}>
              {d.incoming.map((f) => (
                <View key={f.id} style={[s.card, s.row]}>
                  <T bold style={{ flex: 1 }} numberOfLines={1}>
                    {f.username}
                  </T>
                  <Btn small label={t('Accept')} onPress={() => accept.mutate(f.id)} />
                  <IconBtn icon="close" label={t('Decline')} onPress={() => remove.mutate(f.id)} />
                </View>
              ))}
            </Section>
          ) : null}

          <Section title={t('Friends ({n})', { n: friends.length })}>
            {friends.length === 0 ? (
              <Empty icon="people-outline" title={t('No friends yet.')} text={t('Add someone by their username. When they accept, you see when they are online.')} />
            ) : (
              <View style={[s.card, { padding: 0 }]}>
                {friends.map((f, i) => (
                  <Pressable
                    key={f.id}
                    onPress={() => router.push(`/profile/${encodeURIComponent(f.username)}`)}
                    onLongPress={() => confirmRemove(f, t('Remove this friend?'))}
                    style={[s.row, { padding: 12, borderTopWidth: i ? 1 : 0, borderColor: colors.line }]}
                  >
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: f.online ? colors.green : colors.line }} />
                    <View style={{ flex: 1 }}>
                      <T numberOfLines={1}>{f.username}</T>
                      {f.table ? (
                        <T size={12} style={{ color: colors.gold }}>
                          {t('At a table now')}
                        </T>
                      ) : null}
                    </View>
                    {f.table ? (
                      <Btn small kind="ghost" label={t('Watch')} onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}/table/${f.table}`)} />
                    ) : (
                      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                    )}
                  </Pressable>
                ))}
              </View>
            )}
            {friends.length ? (
              <T muted size={12}>
                {t('Hold a friend to remove them.')}
              </T>
            ) : null}
          </Section>

          {d?.outgoing.length ? (
            <Section title={t('Waiting for an answer')}>
              {d.outgoing.map((f) => (
                <View key={f.id} style={[s.card, s.row]}>
                  <T style={{ flex: 1 }} numberOfLines={1}>
                    {f.username}
                  </T>
                  <Btn small kind="ghost" label={t('Cancel')} onPress={() => remove.mutate(f.id)} />
                </View>
              ))}
            </Section>
          ) : null}
        </>
      )}
    </ScrollView>
  )
}
