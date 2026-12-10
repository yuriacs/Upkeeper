/*
 * Sorteio de precons para uma mesa presencial (o /draw do site): 2 a 4 jogadores, filtros de
 * bracket, cores e ano. Os decks aparecem um a um; quem criou marca o vencedor depois (o sorteio
 * entra no histórico e no ranking de sorteios, como no site).
 */
import { Ionicons } from '@expo/vector-icons'
import { useMutation } from '@tanstack/react-query'
import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import * as WebBrowser from 'expo-web-browser'
import { Stack } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Animated, Pressable, ScrollView, Share, TextInput, View } from 'react-native'
import type { ColorRule, Draw, DrawEntry, DrawFilters } from '@site/types'
import { readJSON, writeJSON } from '@site/storage'
import { Segments } from '@/components/social'
import { Btn, ColorPips, ErrorBox, s, T } from '@/components/ui'
import { api, SITE_URL } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

type Setup = { count: number; names: string[]; maxBracket: number | null; balance: boolean; colorRule: ColorRule; yearFrom: number | null }
const KEY = 'upkeeper-mobile:deal-setup'
const DEFAULT: Setup = { count: 4, names: [], maxBracket: null, balance: false, colorRule: 'any', yearFrom: null }

export default function DealScreen() {
  const t = useT()
  const { user } = useAuth()
  const [setup, setSetupState] = useState<Setup>(() => ({ ...DEFAULT, ...readJSON<Partial<Setup>>(KEY, {}) }))
  const [result, setResult] = useState<{ draw: Draw; token?: string } | null>(null)
  const setSetup = (patch: Partial<Setup>) => {
    const next = { ...setup, ...patch }
    setSetupState(next)
    writeJSON(KEY, next)
  }
  const nameOf = (i: number) => setup.names[i]?.trim() || (i === 0 && user ? user.username : t('Player {n}', { n: i + 1 }))

  const deal = useMutation({
    mutationFn: () => {
      const filters: DrawFilters = { color_rule: setup.colorRule, bracket_balance: setup.balance }
      if (setup.maxBracket) filters.max_bracket = setup.maxBracket
      if (setup.yearFrom) filters.year_from = setup.yearFrom
      return api.draw(Array.from({ length: setup.count }, (_, i) => nameOf(i)), filters)
    },
    onSuccess: (draw) => {
      setResult({ draw, token: draw.manage_token })
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    },
  })

  if (result) return <Result key={result.draw.code} draw={result.draw} token={result.token} onAgain={() => deal.mutate()} again={deal.isPending} onBack={() => setResult(null)} />

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: t('Deal decks') }} />
      <T muted>{t('Each player gets a different precon at random. Great for a game night with the decks of the store or of the group.')}</T>
      <Pick label={t('Players')} value={setup.count} items={[2, 3, 4].map((n) => [n, String(n)])} onChange={(count) => setSetup({ count })} />
      <View style={{ gap: 8 }}>
        {Array.from({ length: setup.count }, (_, i) => (
          <TextInput
            key={i}
            style={s.input}
            value={setup.names[i] ?? ''}
            maxLength={40}
            onChangeText={(v) => setSetup({ names: Object.assign([...setup.names], { [i]: v }) })}
            placeholder={nameOf(i)}
            placeholderTextColor={colors.faint}
          />
        ))}
      </View>
      <Pick
        label={t('Highest bracket')}
        value={setup.maxBracket ?? 0}
        items={[
          [0, t('Any')],
          [2, '2'],
          [3, '3'],
          [4, '4'],
        ]}
        onChange={(n) => setSetup({ maxBracket: n || null })}
      />
      <Pick
        label={t('Colors')}
        value={setup.colorRule}
        items={[
          ['any', t('Any')],
          ['distinct', t('Different')],
          ['no_overlap', t('No shared color')],
        ]}
        onChange={(colorRule) => setSetup({ colorRule })}
      />
      <Pick
        label={t('Released')}
        value={setup.yearFrom ?? 0}
        items={[
          [0, t('Any year')],
          [2020, '2020+'],
          [2023, '2023+'],
          [2025, '2025+'],
        ]}
        onChange={(n) => setSetup({ yearFrom: n || null })}
      />
      <Pressable onPress={() => setSetup({ balance: !setup.balance })} style={[s.row, { gap: 10 }]}>
        <Ionicons name={setup.balance ? 'checkbox' : 'square-outline'} size={22} color={colors.gold} />
        <T style={{ flex: 1 }}>{t('Balanced table (at most 1 bracket apart)')}</T>
      </Pressable>
      {deal.isError ? <ErrorBox text={deal.error.message} /> : null}
      <Btn icon="shuffle" label={t('Deal')} busy={deal.isPending} onPress={() => deal.mutate()} />
    </ScrollView>
  )
}

function Pick<K extends string | number>({ label, value, items, onChange }: { label: string; value: K; items: [K, string][]; onChange: (k: K) => void }) {
  return (
    <View style={{ gap: 8 }}>
      <T bold>{label}</T>
      <Segments small value={String(value)} onChange={(k) => onChange(items.find(([v]) => String(v) === k)![0])} items={items.map(([k, l]) => [String(k), l])} />
    </View>
  )
}

function Result({ draw, token, onAgain, again, onBack }: { draw: Draw; token?: string; onAgain: () => void; again: boolean; onBack: () => void }) {
  const t = useT()
  const [shown, setShown] = useState(0)
  const [winner, setWinner] = useState<number | null>(draw.winner_position)
  const [error, setError] = useState('')
  const link = `${SITE_URL}/draw/${draw.code}`

  // Revela um deck por vez
  useEffect(() => {
    if (shown >= draw.entries.length) return
    const id = setTimeout(() => {
      setShown((n) => n + 1)
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
    }, shown === 0 ? 150 : 650)
    return () => clearTimeout(id)
  }, [shown, draw.entries.length])

  const mark = async (pos: number | null) => {
    setError('')
    try {
      const res = await api.setDrawResult(draw.code, pos, token)
      setWinner(res.winner_position)
      if (pos !== null) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Stack.Screen options={{ title: t('Deal {code}', { code: draw.code.toUpperCase() }) }} />
      {draw.entries.slice(0, shown).map((e) => (
        <EntryCard key={e.position} e={e} won={winner === e.position} canMark={draw.can_set_result || !!token} onMark={() => void mark(winner === e.position ? null : e.position)} />
      ))}
      {shown >= draw.entries.length ? (
        <>
          <T muted size={13}>
            {winner === null ? t('After the game, tap the winner’s trophy: it counts in the deals ranking.') : t('Winner recorded. Tap the trophy again to undo.')}
          </T>
          {error ? <ErrorBox text={error} /> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn style={{ flex: 1 }} icon="shuffle" label={t('Deal again')} busy={again} onPress={onAgain} />
            <Btn style={{ flex: 1 }} kind="ghost" icon="share-social-outline" label={t('Share')} onPress={() => void Share.share({ message: link })} />
          </View>
          <Btn kind="ghost" small icon="options-outline" label={t('Change the options')} onPress={onBack} />
        </>
      ) : null}
    </ScrollView>
  )
}

function EntryCard({ e, won, canMark, onMark }: { e: DrawEntry; won: boolean; canMark: boolean; onMark: () => void }) {
  const t = useT()
  const enter = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.spring(enter, { toValue: 1, friction: 6, tension: 70, useNativeDriver: true }).start()
  }, [enter])
  const d = e.deck
  const art = d?.face_commander?.image_art_crop || d?.face_commander?.image_normal
  return (
    <Animated.View
      style={[
        s.card,
        {
          padding: 0,
          overflow: 'hidden',
          borderColor: won ? colors.gold : colors.line,
          opacity: enter,
          transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) }, { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) }],
        },
      ]}
    >
      {art ? <Image source={{ uri: art }} style={{ width: '100%', height: 120 }} contentFit="cover" /> : null}
      <View style={[s.row, { padding: 12, gap: 10 }]}>
        <View style={{ flex: 1, gap: 3 }}>
          <T muted size={12}>
            {e.player_name}
          </T>
          <Pressable onPress={() => d && void WebBrowser.openBrowserAsync(`${SITE_URL}/deck/${d.slug}`)}>
            <T bold size={16} numberOfLines={2}>
              {d?.name ?? t('No deck')}
            </T>
          </Pressable>
          {d ? (
            <View style={[s.row, { gap: 8 }]}>
              <ColorPips colors={d.color_identity} />
              {d.bracket ? <T muted size={12}>{t('Bracket {n}', { n: d.bracket })}</T> : null}
              {d.edition ? <T muted size={12} numberOfLines={1} style={{ flexShrink: 1 }}>{d.edition.name}</T> : null}
            </View>
          ) : null}
        </View>
        {canMark ? (
          <Pressable onPress={onMark} hitSlop={8} accessibilityLabel={t('Mark the winner')}>
            <Ionicons name={won ? 'trophy' : 'trophy-outline'} size={28} color={won ? colors.gold : colors.muted} />
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  )
}
