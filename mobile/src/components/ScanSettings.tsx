/** Ajustes do scanner: idioma das cartas, edição travada, vibração */
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Pressable, ScrollView, Switch, TextInput, View } from 'react-native'
import { loadSets } from '@site/scan/scryfall'
import { s, Sheet, T } from '@/components/ui'
import { useT } from '@/lib/i18n'
import { setPrefs, usePrefs, type ScanPrefs } from '@/lib/prefs'
import { colors } from '@/lib/theme'

function Choice({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={[s.row, { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: on ? colors.gold : colors.line }]}
    >
      <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: on ? colors.gold : colors.faint, alignItems: 'center', justifyContent: 'center' }}>
        {on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gold }} /> : null}
      </View>
      <T>{label}</T>
    </Pressable>
  )
}

export default function ScanSettings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const prefs = usePrefs()
  const [q, setQ] = useState('')
  const sets = useQuery({ queryKey: ['sets'], queryFn: loadSets, enabled: open, staleTime: Infinity })
  const locked = prefs.setLock ? sets.data?.get(prefs.setLock) : null
  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (needle.length < 2 || !sets.data) return []
    return [...sets.data.values()]
      .filter((x) => !x.digital && (x.code === needle || x.name.toLowerCase().includes(needle)))
      .sort((a, b) => b.released.localeCompare(a.released))
      .slice(0, 8)
  }, [q, sets.data])

  const langs: { value: ScanPrefs['lang']; label: string }[] = [
    { value: 'auto', label: t('Automatic (reads the card)') },
    { value: 'en', label: t('English') },
    { value: 'pt', label: t('Portuguese') },
  ]

  return (
    <Sheet open={open} onClose={onClose} title={t('Scanner settings')}>
      <ScrollView contentContainerStyle={{ gap: 18, paddingBottom: 12 }} keyboardShouldPersistTaps="handled">
        <View style={{ gap: 8 }}>
          <T bold>{t('Card language')}</T>
          {langs.map((l) => (
            <Choice key={l.value} label={l.label} on={prefs.lang === l.value} onPress={() => setPrefs({ lang: l.value })} />
          ))}
          <T muted size={13}>
            {t('Automatic uses the language printed in the bottom-left corner (cards from 2015 on). Pick one to always use it.')}
          </T>
        </View>

        <View style={{ gap: 8 }}>
          <T bold>{t('Lock a set')}</T>
          <T muted size={13}>
            {t('Scanning a whole set? Lock it and every card comes from it.')}
          </T>
          {prefs.setLock ? (
            <View style={[s.row, s.card, { padding: 10 }]}>
              <T style={{ flex: 1 }}>{locked ? `${locked.name} (${prefs.setLock.toUpperCase()})` : prefs.setLock.toUpperCase()}</T>
              <Pressable onPress={() => setPrefs({ setLock: '' })}>
                <T style={{ color: colors.gold }} bold>
                  {t('Unlock')}
                </T>
              </Pressable>
            </View>
          ) : (
            <>
              <TextInput
                style={s.input}
                value={q}
                onChangeText={setQ}
                placeholder={t('Set name or code')}
                placeholderTextColor={colors.faint}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {matches.map((x) => (
                <Pressable
                  key={x.code}
                  onPress={() => {
                    setPrefs({ setLock: x.code })
                    setQ('')
                  }}
                  style={{ paddingVertical: 8 }}
                >
                  <T>
                    {x.name} <T muted>({x.code.toUpperCase()})</T>
                  </T>
                </Pressable>
              ))}
            </>
          )}
        </View>

        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <T style={{ flex: 1 }}>{t('Vibrate when a card is read')}</T>
          <Switch
            value={prefs.vibrate}
            onValueChange={(v) => setPrefs({ vibrate: v })}
            trackColor={{ true: colors.gold, false: colors.line }}
            thumbColor={colors.parchment}
          />
        </View>

        <View style={{ gap: 6 }}>
          <T bold>{t('Tips for a good scan')}</T>
          {[
            t('Fill the frame with the card, upright, with the name in the dashed box.'),
            t('Good light and no glare on the name (sleeves and foils reflect: tilt a little).'),
            t('Cards from 2015 on also have the set and number read in the bottom-left corner, so the exact printing comes in.'),
            t('Older cards: the name is read and the newest printing comes in; tap the card in the list to change it.'),
            t('Everything is read on your phone: photos are deleted right away and never leave it.'),
          ].map((tip) => (
            <T key={tip} muted size={13}>
              • {tip}
            </T>
          ))}
        </View>
      </ScrollView>
    </Sheet>
  )
}
