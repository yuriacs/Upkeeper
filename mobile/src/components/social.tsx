/** Peças das telas de comunidade: foto, taxa de vitória, linha de deck, título de seção */
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import type { DeckSummary } from '@site/types'
import { ColorPips, s, T } from '@/components/ui'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export function Avatar({ uri, size = 40 }: { uri?: string | null; size?: number }) {
  return uri ? (
    <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.raised }} />
  ) : (
    <Ionicons name="person-circle-outline" size={size} color={colors.gold} />
  )
}

/** "60% · 6/10" */
export function WinRate({ wins, games }: { wins: number; games: number }) {
  const t = useT()
  const rate = games ? Math.round((wins / games) * 100) : 0
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <T bold style={{ color: rate >= 50 ? colors.green : colors.parchment }}>{rate}%</T>
      <T muted size={12}>
        {t('{wins} of {games}', { wins, games })}
      </T>
    </View>
  )
}

export function DeckLine({ deck, right }: { deck: DeckSummary; right?: ReactNode }) {
  const art = deck.face_commander?.image_art_crop || deck.face_commander?.image_normal
  return (
    <View style={[s.row, { gap: 10 }]}>
      {art ? (
        <Image source={{ uri: art }} style={{ width: 52, height: 38, borderRadius: 6 }} contentFit="cover" />
      ) : (
        <View style={{ width: 52, height: 38, borderRadius: 6, backgroundColor: colors.raised }} />
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <T numberOfLines={1} bold size={14}>
          {deck.name}
        </T>
        <ColorPips colors={deck.color_identity} />
      </View>
      {right}
    </View>
  )
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <T bold size={13} style={{ color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.8 }}>
          {title}
        </T>
        {action}
      </View>
      {children}
    </View>
  )
}

/** Linha que abre outra tela (ícone, texto, seta) */
export function NavRow({ icon, label, hint, onPress, badge }: { icon: keyof typeof Ionicons.glyphMap; label: string; hint?: string; onPress: () => void; badge?: number }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, s.row, { opacity: pressed ? 0.75 : 1 }]}>
      <Ionicons name={icon} size={24} color={colors.gold} />
      <View style={{ flex: 1 }}>
        <T bold>{label}</T>
        {hint ? (
          <T muted size={13}>
            {hint}
          </T>
        ) : null}
      </View>
      {badge ? (
        <View style={{ minWidth: 22, paddingHorizontal: 6, height: 22, borderRadius: 11, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' }}>
          <T bold size={12} style={{ color: colors.ink }}>
            {badge}
          </T>
        </View>
      ) : null}
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  )
}

/** Data curta no idioma do app */
export const shortDate = (iso: string, lang: string) =>
  new Date(iso).toLocaleDateString(lang === 'pt' ? 'pt-BR' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })

/** Abas em pílula (uma escolhida) */
export function Segments<K extends string>({ value, onChange, items, small }: { value: K; onChange: (k: K) => void; items: [K, string][]; small?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6, backgroundColor: colors.surface, borderRadius: 12, padding: 4, borderWidth: 1, borderColor: colors.line }}>
      {items.map(([k, label]) => (
        <Pressable
          key={k}
          onPress={() => onChange(k)}
          style={{ flex: 1, alignItems: 'center', paddingVertical: small ? 6 : 9, borderRadius: 9, backgroundColor: value === k ? colors.gold : 'transparent' }}
        >
          <T bold size={small ? 13 : 14} style={{ color: value === k ? colors.ink : colors.parchment }}>
            {label}
          </T>
        </Pressable>
      ))}
    </View>
  )
}
