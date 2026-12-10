/*
 * Importar coleção (como no site): arquivo CSV do ManaBox, Moxfield, Archidekt, Deckbox, Dragon Shield
 * ou uma lista colada. A leitura é a mesma do site (@site/collectionImport) e vai em lotes
 * para /api/me/collection/import/, somando ao que já existe.
 */
import { useQueryClient } from '@tanstack/react-query'
import { File } from 'expo-file-system'
import { router, Stack } from 'expo-router'
import { useState } from 'react'
import { ScrollView, TextInput, View } from 'react-native'
import { IMPORT_BATCH, parseCollection, SOURCE_LABEL, type ParsedCollection } from '@site/collectionImport'
import { Btn, ErrorBox, s, T } from '@/components/ui'
import { api } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

const HOW_TO: [string, string][] = [
  ['ManaBox', 'Collection → ⋮ → Export → CSV'],
  ['Moxfield', 'Collection → More → Export → CSV'],
  ['Archidekt', 'Collection → Export → CSV'],
  ['Deckbox', 'Inventory → Export'],
  ['Dragon Shield', 'Folder → Export → CSV'],
]

const MAX_BYTES = 20 * 1024 * 1024

export default function ImportScreen() {
  const t = useT()
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [parsed, setParsed] = useState<ParsedCollection | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [result, setResult] = useState<{ added: number; missing: string[] } | null>(null)
  const [error, setError] = useState('')
  const busy = progress !== null

  const read = (value: string) => {
    setText(value)
    setResult(null)
    setError('')
    setParsed(value.trim() ? parseCollection(value) : null)
  }

  const pick = async () => {
    setError('')
    try {
      const res = await File.pickFileAsync({ mimeTypes: ['text/*', 'text/csv', 'text/comma-separated-values', 'application/csv', 'application/vnd.ms-excel', 'application/octet-stream'] })
      if (res.canceled) return
      const file = res.result
      if ((file.size ?? 0) > MAX_BYTES) return setError(t('The file is too big (20 MB at most).'))
      const content = await file.text()
      setFileName(file.name)
      // Lista grande não vai para a caixa de texto (fica lenta); só o resumo
      setText('')
      setResult(null)
      setParsed(content.trim() ? parseCollection(content) : null)
    } catch {
      setError(t('Could not read this file.'))
    }
  }

  const run = async () => {
    if (!parsed?.rows.length) return
    const rows = parsed.rows
    const batches = Math.ceil(rows.length / IMPORT_BATCH)
    setProgress({ done: 0, total: batches })
    setError('')
    let added = 0
    const missing: string[] = []
    try {
      for (let i = 0; i < batches; i++) {
        const res = await api.importCollection(rows.slice(i * IMPORT_BATCH, (i + 1) * IMPORT_BATCH))
        added += res.added
        missing.push(...res.missing)
        setProgress({ done: i + 1, total: batches })
      }
      setResult({ added, missing })
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Something went wrong. Try again.'))
    } finally {
      setProgress(null)
      void qc.invalidateQueries({ queryKey: ['collection'] })
      void qc.invalidateQueries({ queryKey: ['collection-names'] })
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: t('Import collection') }} />
      {result ? (
        <View style={{ gap: 12 }}>
          <View style={[s.card, { gap: 6, borderColor: colors.green }]}>
            <T bold size={18}>
              {t('{n} copies added to your collection.', { n: result.added })}
            </T>
            {result.missing.length ? (
              <>
                <T style={{ color: colors.gold }}>{t('{n} cards were not found on Scryfall', { n: result.missing.length })}</T>
                <T muted size={12} selectable numberOfLines={12}>
                  {result.missing.join(', ')}
                </T>
              </>
            ) : null}
          </View>
          <Btn icon="albums-outline" label={t('See my collection')} onPress={() => router.navigate('/collection')} />
          <Btn kind="ghost" label={t('Import another file')} onPress={() => (setResult(null), setParsed(null), setFileName(''), setText(''))} />
        </View>
      ) : (
        <>
          <T muted>{t('Bring the collection you keep in another app. The cards are added to what you already have here.')}</T>
          <View style={[s.card, { gap: 4 }]}>
            <T bold size={13}>
              {t('How to export from each app')}
            </T>
            {HOW_TO.map(([app, how]) => (
              <T key={app} muted size={12}>
                <T bold size={12}>
                  {app}:
                </T>{' '}
                {how}
              </T>
            ))}
            <T muted size={12}>
              {t('Save the file on the phone (or share it to Files) and choose it below.')}
            </T>
          </View>
          <Btn icon="document-text-outline" label={fileName || t('Choose file')} disabled={busy} onPress={() => void pick()} />
          <TextInput
            value={text}
            editable={!busy}
            onChangeText={(v) => {
              setFileName('')
              read(v)
            }}
            multiline
            placeholder={t('…or paste the list here: one card per line ("2 Sol Ring (CMM) 410")')}
            placeholderTextColor={colors.faint}
            style={[s.input, { minHeight: 120, textAlignVertical: 'top', fontFamily: 'monospace', fontSize: 12 }]}
          />
          {parsed ? (
            <T>
              {parsed.rows.length
                ? t('Read as {source}: {copies} copies of {rows} cards.', {
                    source: parsed.source === 'text' ? t('a list') : SOURCE_LABEL[parsed.source],
                    copies: parsed.copies,
                    rows: parsed.rows.length,
                  })
                : t('No card found in this file.')}
              {parsed.skipped > 0 ? ` ${t('{n} lines skipped.', { n: parsed.skipped })}` : ''}
            </T>
          ) : null}
          {error ? <ErrorBox text={error} /> : null}
          <Btn
            icon="cloud-upload-outline"
            busy={busy}
            disabled={!parsed?.rows.length}
            label={progress ? t('Importing… {done} of {total}', progress) : t('Import')}
            onPress={() => void run()}
          />
        </>
      )}
    </ScrollView>
  )
}
