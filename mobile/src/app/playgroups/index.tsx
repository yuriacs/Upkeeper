/** Grupos de jogo: os seus, criar um e entrar pelo código ou link do convite */
import { Ionicons } from '@expo/vector-icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { router, Stack } from 'expo-router'
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native'
import { Btn, Empty, ErrorBox, Loading, s, T } from '@/components/ui'
import { Section } from '@/components/social'
import { api } from '@/lib/api'
import { groupError, inviteCode } from '@/lib/groups'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function PlaygroupsScreen() {
  const t = useT()
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['playgroups'], queryFn: api.playgroups })
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const create = useMutation({
    mutationFn: () => api.createPlaygroup(name.trim()),
    onSuccess: (g) => {
      void qc.invalidateQueries({ queryKey: ['playgroups'] })
      setName('')
      router.push(`/playgroups/${g.id}`)
    },
    onError: (e) => setError(groupError(t, e)),
  })

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 18 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.gold} />}
    >
      <Stack.Screen options={{ title: t('Playgroups') }} />
      <T muted>{t('A fixed group of players with its own ranking and the history of the games among you. Every table game in which all the players are in the group counts.')}</T>

      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <ErrorBox text={t('Could not load your groups.')} onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <Empty icon="people-circle-outline" title={t('You are not in any group yet.')} text={t('Create one and send the invite to your friends.')} />
      ) : (
        <View style={[s.card, { padding: 0 }]}>
          {list.data.map((g, i) => (
            <Pressable key={g.id} onPress={() => router.push(`/playgroups/${g.id}`)} style={[s.row, { padding: 14, borderTopWidth: i ? 1 : 0, borderColor: colors.line }]}>
              <Ionicons name={g.owner ? 'star' : 'people-outline'} size={20} color={colors.gold} />
              <T bold style={{ flex: 1 }} numberOfLines={1}>
                {g.name}
              </T>
              <T muted size={13}>
                {t('{n} members', { n: g.members })}
              </T>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          ))}
        </View>
      )}

      <Section title={t('Create a group')}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            style={[s.input, { flex: 1 }]}
            value={name}
            onChangeText={setName}
            maxLength={40}
            placeholder={t('e.g. Friday night Commander')}
            placeholderTextColor={colors.faint}
          />
          <Btn icon="add" label={t('Create')} busy={create.isPending} disabled={!name.trim()} onPress={() => create.mutate()} />
        </View>
      </Section>
      <Section title={t('Join with an invite code')}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            style={[s.input, { flex: 1 }]}
            value={code}
            onChangeText={setCode}
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder={t('Code or invite link')}
            placeholderTextColor={colors.faint}
          />
          <Btn kind="ghost" icon="log-in-outline" label={t('Join')} disabled={!inviteCode(code)} onPress={() => router.push(`/playgroups/join/${inviteCode(code)}`)} />
        </View>
      </Section>
      {error ? <ErrorBox text={error} /> : null}
    </ScrollView>
  )
}
