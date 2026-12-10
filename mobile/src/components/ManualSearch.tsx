/** Busca pelo nome (quando a câmera não consegue ler): o nome em inglês e depois a edição */
import { useEffect, useState } from 'react'
import { FlatList, Pressable, TextInput, View } from 'react-native'
import { suggest, type NameIndex } from '@site/scan/names'
import type { ScanCard } from '@site/scan/scryfall'
import PrintingList from '@/components/PrintingList'
import { s, Sheet, T } from '@/components/ui'
import { useT } from '@/lib/i18n'
import { loadNames } from '@/lib/names'
import { usePrefs } from '@/lib/prefs'
import { scanList, type ScanItem } from '@/lib/scanList'
import { colors } from '@/lib/theme'

export default function ManualSearch({
  open,
  onClose,
  onAdded,
  onPick,
}: {
  open: boolean
  onClose: () => void
  onAdded?: (item: ScanItem) => void
  /** No lugar de pôr na lista do scanner (modo valor do scanner) */
  onPick?: (card: ScanCard) => void
}) {
  const t = useT()
  const prefs = usePrefs()
  const [index, setIndex] = useState<NameIndex | null>(null)
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState('')
  const [name, setName] = useState<string | null>(null)

  useEffect(() => {
    if (!open || index) return
    loadNames().then(setIndex, () => setFailed(true))
  }, [open, index])

  const close = () => {
    setQ('')
    setName(null)
    onClose()
  }

  return (
    <Sheet open={open} onClose={close} title={name ?? t('Search by name')} full>
      {name ? (
        <View style={{ flex: 1, gap: 10 }}>
          <T muted>{t('Tap the printing you have:')}</T>
          <PrintingList
            name={name}
            onPick={(card) => {
              if (onPick) onPick(card)
              else onAdded?.(scanList.add(card, prefs.foil))
              close()
            }}
          />
        </View>
      ) : (
        <View style={{ flex: 1, gap: 10 }}>
          <TextInput
            style={s.input}
            value={q}
            onChangeText={setQ}
            placeholder={t('Card name (in English)')}
            placeholderTextColor={colors.faint}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
          />
          {failed ? <T style={{ color: colors.red }}>{t('Could not load the card names. Check your connection.')}</T> : null}
          <FlatList
            data={index ? suggest(index, q, 30) : []}
            keyExtractor={(n) => n}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable onPress={() => setName(item)} style={({ pressed }) => ({ paddingVertical: 12, opacity: pressed ? 0.6 : 1, borderBottomWidth: 1, borderColor: colors.line })}>
                <T>{item}</T>
              </Pressable>
            )}
          />
        </View>
      )}
    </Sheet>
  )
}
