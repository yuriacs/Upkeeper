/*
 * Convite de um grupo: abre pelo código digitado ou pelo link do site
 * (https://www.upkeeper.online/playgroups/join/CODIGO), que o Android oferece abrir no app.
 */
import { Ionicons } from '@expo/vector-icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { Btn, ErrorBox, Loading, T } from '@/components/ui'
import { ApiError, api } from '@/lib/api'
import { groupError } from '@/lib/groups'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export default function JoinScreen() {
  const t = useT()
  const qc = useQueryClient()
  const { code = '' } = useLocalSearchParams<{ code: string }>()
  const invite = useQuery({ queryKey: ['playgroup-invite', code], queryFn: () => api.playgroupInvite(code), retry: false })
  const join = useMutation({
    mutationFn: () => api.joinPlaygroup(code),
    onSuccess: ({ id }) => {
      void qc.invalidateQueries({ queryKey: ['playgroups'] })
      router.replace(`/playgroups/${id}`)
    },
  })

  return (
    <View style={{ padding: 24, gap: 16, alignItems: 'center' }}>
      <Stack.Screen options={{ title: t('Playgroup invite') }} />
      <Ionicons name="people-circle-outline" size={56} color={colors.gold} />
      {invite.isPending ? (
        <Loading />
      ) : invite.isError ? (
        <ErrorBox
          text={invite.error instanceof ApiError && invite.error.status === 404 ? t('Group not found. The invite may have changed.') : groupError(t, invite.error)}
        />
      ) : (
        <>
          <T muted>{t('You were invited to the playgroup')}</T>
          <T bold size={26} style={{ textAlign: 'center' }}>
            {invite.data.name}
          </T>
          <T muted>{t('{n} members', { n: invite.data.members })}</T>
          {invite.data.joined ? (
            <Btn label={t('You are already in this group: open it')} onPress={() => router.replace(`/playgroups/${invite.data.id}`)} />
          ) : (
            <Btn icon="log-in-outline" label={t('Join the group')} busy={join.isPending} onPress={() => join.mutate()} style={{ alignSelf: 'stretch' }} />
          )}
          {join.isError ? <ErrorBox text={groupError(t, join.error)} /> : null}
        </>
      )}
    </View>
  )
}
