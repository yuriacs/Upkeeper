/** Peças comuns das telas, no visual do site (fundo escuro, dourado, cantos arredondados) */
import { Ionicons } from '@expo/vector-icons'
import type { ReactNode } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

export type IconName = keyof typeof Ionicons.glyphMap

export function Btn({
  label,
  onPress,
  kind = 'primary',
  icon,
  disabled,
  busy,
  style,
  small,
}: {
  label: string
  onPress: () => void
  kind?: 'primary' | 'ghost' | 'danger'
  icon?: IconName
  disabled?: boolean
  busy?: boolean
  style?: StyleProp<ViewStyle>
  small?: boolean
}) {
  const fg = kind === 'primary' ? colors.ink : kind === 'danger' ? colors.red : colors.parchment
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || busy) }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        s.btn,
        small && s.btnSmall,
        kind === 'primary' ? s.primary : s.ghost,
        (disabled || busy) && { opacity: 0.45 },
        pressed && { opacity: 0.75 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} size="small" /> : icon ? <Ionicons name={icon} size={small ? 16 : 18} color={fg} /> : null}
      <Text style={[s.btnText, small && { fontSize: 14 }, { color: fg }]}>{label}</Text>
    </Pressable>
  )
}

export function IconBtn({ icon, onPress, label, active, style }: { icon: IconName; onPress: () => void; label: string; active?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [s.iconBtn, active && { backgroundColor: colors.gold, borderColor: colors.gold }, pressed && { opacity: 0.7 }, style]}
    >
      <Ionicons name={icon} size={20} color={active ? colors.ink : colors.parchment} />
    </Pressable>
  )
}

export function T({
  children,
  style,
  muted,
  bold,
  size,
  numberOfLines,
  selectable,
}: {
  children: ReactNode
  style?: StyleProp<TextStyle>
  muted?: boolean
  bold?: boolean
  size?: number
  numberOfLines?: number
  selectable?: boolean
}) {
  return (
    <Text numberOfLines={numberOfLines} selectable={selectable} style={[{ color: muted ? colors.muted : colors.parchment, fontSize: size ?? 15 }, bold && { fontWeight: '700' }, style]}>
      {children}
    </Text>
  )
}

/** Quantidade com − e + */
export function Stepper({ value, onChange, min = 0 }: { value: number; onChange: (n: number) => void; min?: number }) {
  const t = useT()
  return (
    <View style={s.stepper}>
      <Pressable accessibilityLabel={t('One less')} hitSlop={6} onPress={() => onChange(Math.max(min, value - 1))} style={s.stepBtn}>
        <Ionicons name={value <= 1 && min === 0 ? 'trash-outline' : 'remove'} size={18} color={colors.parchment} />
      </Pressable>
      <Text style={s.stepValue}>{value}</Text>
      <Pressable accessibilityLabel={t('One more')} hitSlop={6} onPress={() => onChange(value + 1)} style={s.stepBtn}>
        <Ionicons name="add" size={18} color={colors.parchment} />
      </Pressable>
    </View>
  )
}

/** Folha que sobe de baixo (lista escaneada, busca, ajustes) */
export function Sheet({ open, onClose, title, children, full }: { open: boolean; onClose: () => void; title: string; children: ReactNode; full?: boolean }) {
  const insets = useSafeAreaInsets()
  const t = useT()
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel={t('Close')} />
        <View style={[s.sheet, full && { height: '92%' }, { paddingBottom: insets.bottom + 12 }]}>
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle} numberOfLines={1}>
              {title}
            </Text>
            <IconBtn icon="close" label={t('Close')} onPress={onClose} />
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

export function Loading() {
  return (
    <View style={{ padding: 32, alignItems: 'center' }}>
      <ActivityIndicator color={colors.gold} />
    </View>
  )
}

export function Empty({ icon, title, text, children }: { icon: IconName; title: string; text?: string; children?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', padding: 32, gap: 10 }}>
      <Ionicons name={icon} size={40} color={colors.gold} />
      <T bold size={17} style={{ textAlign: 'center' }}>
        {title}
      </T>
      {text ? (
        <T muted style={{ textAlign: 'center' }}>
          {text}
        </T>
      ) : null}
      {children}
    </View>
  )
}

export function ErrorBox({ text, onRetry }: { text: string; onRetry?: () => void }) {
  const t = useT()
  return (
    <View style={s.error}>
      <T style={{ color: colors.red }}>{text}</T>
      {onRetry ? <Btn small kind="ghost" label={t('Try again')} icon="refresh" onPress={onRetry} /> : null}
    </View>
  )
}

/** Identidade de cor ("WUG") como bolinhas */
export function ColorPips({ colors: list }: { colors: string[] | string }) {
  const fill: Record<string, string> = { W: '#f8f3d8', U: '#5aa6e8', B: '#8f8a91', R: '#e8664f', G: '#4fae6a' }
  const items = typeof list === 'string' ? list.split('') : list
  if (!items.length) return <View style={[s.pip, { backgroundColor: '#b9b6ad' }]} />
  return (
    <View style={{ flexDirection: 'row', gap: 3 }}>
      {items.map((c) => (
        <View key={c} style={[s.pip, { backgroundColor: fill[c] ?? '#b9b6ad' }]} />
      ))}
    </View>
  )
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ink },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 12,
  },
  btnSmall: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  primary: { backgroundColor: colors.gold },
  ghost: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.raised },
  btnText: { fontSize: 16, fontWeight: '700' },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(242,242,240,0.25)',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.line, borderRadius: 10 },
  stepBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 26, textAlign: 'center', color: colors.parchment, fontSize: 16, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: colors.line,
    maxHeight: '92%',
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6, gap: 12 },
  sheetTitle: { color: colors.parchment, fontSize: 18, fontWeight: '700', flex: 1 },
  input: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.parchment,
    fontSize: 16,
  },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  error: { gap: 10, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(248,113,113,0.4)', backgroundColor: 'rgba(248,113,113,0.08)' },
  pip: { width: 12, height: 12, borderRadius: 6, borderWidth: 1, borderColor: 'rgba(0,0,0,0.4)' },
  thumb: { width: 46, height: 64, borderRadius: 4, backgroundColor: colors.raised },
})
