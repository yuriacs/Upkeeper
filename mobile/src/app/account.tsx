/*
 * Minha conta no app: foto de perfil, nome de usuário e a lista de conquistas com o progresso.
 * Email, senha, cofre e excluir a conta continuam no site (precisam abrir o perfil privado).
 */
import { Ionicons } from '@expo/vector-icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { File } from 'expo-file-system'
import * as WebBrowser from 'expo-web-browser'
import { Stack } from 'expo-router'
import { useState } from 'react'
import { ScrollView, Switch, TextInput, View } from 'react-native'
import { ACHIEVEMENT_TEXT } from '@site/achievementText'
import type { AchievementKey } from '@site/types'
import { Avatar, Section, shortDate } from '@/components/social'
import { disablePush, enablePush, pushSaved, type PushResult } from '@/lib/push'
import { Btn, ErrorBox, Loading, s, T } from '@/components/ui'
import { api, SITE_URL } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useLang, useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

const MAX_BYTES = 6 * 1024 * 1024

export default function AccountScreen() {
  const t = useT()
  const lang = useLang()
  const qc = useQueryClient()
  const { user, updateUser } = useAuth()
  const profile = useQuery({ queryKey: ['profile', user?.username], queryFn: () => api.profile(user!.username), enabled: !!user })
  const [name, setName] = useState(user?.username ?? '')
  const [photoError, setPhotoError] = useState('')

  const refresh = async () => {
    updateUser(await api.me())
    void qc.invalidateQueries({ queryKey: ['profile'] })
  }
  const photo = useMutation({
    mutationFn: async (remove: boolean) => {
      if (remove) return api.removeAvatar()
      const res = await File.pickFileAsync({ mimeTypes: ['image/jpeg', 'image/png', 'image/webp'] })
      if (res.canceled) return null
      const file = res.result
      if ((file.size ?? 0) > MAX_BYTES) throw new Error(t('The image is too big (6 MB at most).'))
      return api.uploadAvatar({ uri: file.uri, name: file.name || 'avatar.jpg', type: file.type || 'image/jpeg' })
    },
    onMutate: () => setPhotoError(''),
    onSuccess: (res) => res && void refresh(),
    onError: (e) => {
      const code = e instanceof Error ? e.message : ''
      setPhotoError(
        code === 'too_big'
          ? t('The image is too big (6 MB at most).')
          : code === 'uploads_blocked'
            ? t('Your uploads are blocked. Talk to support.')
            : code === 'not_image'
              ? t('Could not read this image. Try a JPG or PNG.')
              : code || t('Something went wrong. Try again.'),
      )
    },
  })
  const [pushOn, setPushOn] = useState(() => !!pushSaved().token)
  const [pushNote, setPushNote] = useState<PushResult | null>(null)
  const togglePush = useMutation({
    mutationFn: async (on: boolean) => {
      if (!on) {
        await disablePush()
        return 'off' as const
      }
      return enablePush(lang)
    },
    onSuccess: (res) => {
      setPushOn(res === 'ok')
      setPushNote(res === 'off' ? null : res)
    },
  })
  const rename = useMutation({
    mutationFn: () => api.setUsername(name.trim()),
    onSuccess: (me) => {
      updateUser(me)
      void qc.invalidateQueries({ queryKey: ['profile'] })
    },
  })

  if (!user) return null
  const next = user.username_next_change ? new Date(user.username_next_change) : null
  const locked = !!next && next > new Date()
  const achievements = profile.data?.achievements ?? []
  const earned = achievements.filter((a) => a.earned)

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: t('My account') }} />
      <View style={[s.card, s.row, { gap: 14 }]}>
        <Avatar uri={user.avatar} size={72} />
        <View style={{ flex: 1, gap: 8 }}>
          <Btn small icon="image-outline" label={user.avatar ? t('Change photo') : t('Add a photo')} busy={photo.isPending} onPress={() => photo.mutate(false)} />
          {user.avatar ? <Btn small kind="ghost" label={t('Remove photo')} disabled={photo.isPending} onPress={() => photo.mutate(true)} /> : null}
        </View>
      </View>
      {photoError ? <ErrorBox text={photoError} /> : null}

      <Section title={t('Username')}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            style={[s.input, { flex: 1 }]}
            value={name}
            onChangeText={setName}
            editable={!locked}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={30}
            placeholderTextColor={colors.faint}
          />
          <Btn label={t('Save')} busy={rename.isPending} disabled={locked || !name.trim() || name.trim() === user.username} onPress={() => rename.mutate()} />
        </View>
        <T muted size={12}>
          {locked && next ? t('You can change it again on {date}.', { date: shortDate(next.toISOString(), lang) }) : t('You can change your username once a week.')}
        </T>
        {rename.isError ? <ErrorBox text={rename.error.message} /> : null}
      </Section>

      <Section title={t('Notifications')}>
        <View style={[s.card, s.row, { gap: 12 }]}>
          <View style={{ flex: 1 }}>
            <T bold>{t('Notify me on this phone')}</T>
            <T muted size={12}>
              {t('Friend requests, table invites, new members in your playgroups and tournament matches ready to play.')}
            </T>
          </View>
          <Switch
            value={pushOn}
            disabled={togglePush.isPending}
            onValueChange={(v) => togglePush.mutate(v)}
            trackColor={{ true: colors.gold, false: colors.raised }}
            thumbColor={colors.parchment}
          />
        </View>
        {pushNote === 'denied' ? (
          <ErrorBox text={t('Notifications are blocked for the app. Allow them in the phone settings and try again.')} />
        ) : pushNote === 'unavailable' || pushNote === 'unsupported' ? (
          <ErrorBox text={t('This version of the app cannot receive notifications yet.')} />
        ) : null}
        {togglePush.isError ? <ErrorBox text={togglePush.error.message} /> : null}
      </Section>

      <Section title={t('Achievements ({n} of {total})', { n: earned.length, total: achievements.length })}>
        {profile.isPending ? (
          <Loading />
        ) : (
          <View style={{ gap: 8 }}>
            {[...achievements]
              .sort((a, b) => Number(b.earned) - Number(a.earned) || b.progress / b.goal - a.progress / a.goal)
              .map((a) => {
                const info = ACHIEVEMENT_TEXT[a.key as AchievementKey]
                const pct = a.goal ? Math.min(1, a.progress / a.goal) : a.earned ? 1 : 0
                return (
                  <View key={a.key} style={[s.card, { gap: 6, opacity: a.earned ? 1 : 0.8, borderColor: a.earned ? 'rgba(236,185,63,0.5)' : colors.line }]}>
                    <View style={s.row}>
                      <Ionicons name={a.earned ? 'ribbon' : 'ribbon-outline'} size={22} color={a.earned ? colors.gold : colors.muted} />
                      <View style={{ flex: 1 }}>
                        <T bold>{info ? info.name(t) : a.key}</T>
                        <T muted size={12}>
                          {info ? info.how(t, a.goal) : ''}
                        </T>
                      </View>
                      {a.earned && a.earned_at ? (
                        <T muted size={11}>
                          {shortDate(a.earned_at, lang)}
                        </T>
                      ) : a.goal > 1 ? (
                        <T muted size={12}>
                          {a.progress}/{a.goal}
                        </T>
                      ) : null}
                    </View>
                    {!a.earned && a.goal > 1 ? (
                      <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.raised, overflow: 'hidden' }}>
                        <View style={{ height: 5, width: `${pct * 100}%`, backgroundColor: colors.gold }} />
                      </View>
                    ) : null}
                  </View>
                )
              })}
          </View>
        )}
      </Section>

      <Section title={t('On the site')}>
        <T muted size={13}>
          {t('Email, password, linked Google or Discord, your private profile and deleting the account are on the site.')}
        </T>
        <Btn kind="ghost" small icon="open-outline" label={t('Open my account on the site')} onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}/account`)} />
      </Section>
    </ScrollView>
  )
}
