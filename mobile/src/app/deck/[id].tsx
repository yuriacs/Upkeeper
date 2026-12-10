/*
 * Editor de deck: comandante, cartas por tipo, maybeboard e as regras de Commander (as do
 * deckbuilder do site). As mudanças ficam no rascunho do aparelho até salvar; salvar manda para o
 * mesmo deck do site. "new" = deck novo.
 */
import { Ionicons } from '@expo/vector-icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Pressable, ScrollView, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  canCommand,
  clearDraft,
  deckCount,
  deckIdentity,
  deckPrice,
  DECK_SIZE,
  GROUPS,
  groupOf,
  loadDraft,
  problems,
  saveDraft,
  toDecklist,
  withCommanders,
  type BuilderCard,
  type BuilderDeck,
  type DeckEntry,
  type Group,
  type Problem,
} from '@site/deckbuilder'
import AddCardSheet from '@/components/AddCardSheet'
import DeckStats from '@/components/DeckStats'
import { Btn, ColorPips, ErrorBox, Loading, s, Sheet, Stepper, T } from '@/components/ui'
import { api } from '@/lib/api'
import { openDeck, savedDeck } from '@/lib/decks'
import { useLang, useT } from '@/lib/i18n'
import { colors, usd } from '@/lib/theme'

const GROUP_LABEL: Record<Group, string> = {
  creature: 'Creatures',
  planeswalker: 'Planeswalkers',
  instant: 'Instants',
  sorcery: 'Sorceries',
  artifact: 'Artifacts',
  enchantment: 'Enchantments',
  battle: 'Battles',
  land: 'Lands',
  other: 'Other',
}

function useOwned() {
  const names = useQuery({ queryKey: ['collection-names'], queryFn: api.collectionNames, staleTime: 5 * 60_000 })
  const set = useMemo(() => new Set((names.data?.names ?? []).map((n) => n.toLowerCase())), [names.data])
  return useCallback((name: string) => set.has(name.toLowerCase()) || set.has(name.split(' // ')[0].toLowerCase()), [set])
}

export default function DeckScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const key = id === 'new' ? null : id
  const t = useT()
  const loaded = useQuery({ queryKey: ['deck-edit', id], queryFn: () => openDeck(key), gcTime: 0 })
  if (loaded.isPending)
    return (
      <View style={s.screen}>
        <Stack.Screen options={{ title: '' }} />
        <Loading />
      </View>
    )
  if (loaded.isError)
    return (
      <View style={[s.screen, { padding: 16 }]}>
        <Stack.Screen options={{ title: '' }} />
        <ErrorBox text={t('Could not load the deck. Check your connection.')} onRetry={() => void loaded.refetch()} />
      </View>
    )
  return <Editor key={id} id={key} initial={loaded.data.deck} startDirty={loaded.data.draft} />
}

function Editor({ id, initial, startDirty }: { id: string | null; initial: BuilderDeck; startDirty: boolean }) {
  const t = useT()
  const lang = useLang()
  const qc = useQueryClient()
  const insets = useSafeAreaInsets()
  const owned = useOwned()
  const [deck, setDeckState] = useState(initial)
  const [dirty, setDirty] = useState(startDirty)
  const [adding, setAdding] = useState<null | 'card' | 'commander'>(null)
  const [picked, setPicked] = useState<{ entry: DeckEntry; where: 'cards' | 'maybe' | 'commander' } | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [showMaybe, setShowMaybe] = useState(false)

  const setDeck = (next: BuilderDeck) => {
    setDeckState(next)
    setDirty(true)
    saveDraft(next, id ?? undefined)
  }

  // Voltando do scanner com cartas novas no rascunho
  useFocusEffect(
    useCallback(() => {
      const draft = loadDraft(id ?? undefined)
      if (draft) {
        setDeckState((cur) => (JSON.stringify(cur) === JSON.stringify(draft) ? cur : draft))
        setDirty(true)
      }
    }, [id]),
  )

  const identity = deckIdentity(deck)
  const count = deckCount(deck)
  const issues = deck.commanders.length || deck.cards.length ? problems(deck) : []
  const all = [...deck.commanders, ...deck.cards.map((e) => e.card)]
  const mine = all.filter((c) => owned(c.name)).length
  const title = deck.name.trim() || deck.commanders.map((c) => c.name.split(' // ')[0]).join(' & ') || t('New deck')

  const groups = useMemo(() => {
    const map = new Map<Group, DeckEntry[]>()
    for (const e of deck.cards) {
      const g = groupOf(e.card)
      map.set(g, [...(map.get(g) ?? []), e])
    }
    return GROUPS.filter((g) => map.has(g)).map((g) => ({
      group: g,
      entries: map.get(g)!.sort((a, b) => a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name)),
    }))
  }, [deck.cards])

  const save = useMutation({
    mutationFn: () =>
      api.saveMyDeck(
        { name: deck.name.trim() || deck.commanders.map((c) => c.name.split(' // ')[0]).join(' & '), decklist: toDecklist(deck), commanders: deck.commanders.map((c) => c.name) },
        id ?? undefined,
      ),
    onSuccess: (res) => {
      clearDraft(id ?? undefined)
      setDirty(false)
      setWarnings(res.warnings ?? [])
      void qc.invalidateQueries({ queryKey: ['decks'] })
      if (!id) router.replace(`/deck/${res.slug}`)
    },
  })

  const discard = () =>
    Alert.alert(t('Discard changes?'), t('The deck goes back to how it was last saved.'), [
      { text: t('Cancel'), style: 'cancel' },
      {
        text: t('Discard'),
        style: 'destructive',
        onPress: async () => {
          clearDraft(id ?? undefined)
          setDirty(false)
          if (!id) return router.back()
          try {
            setDeckState(await savedDeck(id))
          } catch {
            /* fica como está */
          }
        },
      },
    ])

  const addCard = (card: BuilderCard) => {
    if (adding === 'commander') {
      const without = { ...deck, cards: deck.cards.filter((e) => e.card.name !== card.name) }
      setDeck({ ...without, commanders: [...deck.commanders.slice(0, 1), card].slice(-2) })
      return
    }
    const i = deck.cards.findIndex((e) => e.card.name === card.name)
    if (i >= 0) setDeck({ ...deck, cards: deck.cards.map((e, j) => (j === i ? { ...e, qty: e.qty + 1 } : e)) })
    else setDeck({ ...deck, cards: [...deck.cards, { card, qty: 1 }] })
  }

  const setQty = (where: 'cards' | 'maybe', name: string, qty: number) =>
    setDeck({
      ...deck,
      [where]: qty <= 0 ? deck[where].filter((e) => e.card.name !== name) : deck[where].map((e) => (e.card.name === name ? { ...e, qty } : e)),
    })

  const problemText = (p: Problem): string => {
    switch (p.kind) {
      case 'size':
        return t('{n} of {total} cards.', { n: p.n, total: DECK_SIZE })
      case 'no_commander':
        return t('Choose a commander.')
      case 'bad_commander':
        return t('{name} can’t be a commander.', { name: p.name })
      case 'bad_pair':
        return t('These two commanders can’t be together.')
      case 'identity':
        return t('Outside the commander’s colors: {names}', { names: p.names.join(', ') })
      case 'copies':
        return t('Too many copies: {names}', { names: p.names.join(', ') })
      case 'illegal':
        return t('Not legal in Commander: {names}', { names: p.names.join(', ') })
    }
  }

  const CardRow = ({ entry, where }: { entry: DeckEntry; where: 'cards' | 'maybe' }) => (
    <View style={[s.row, { paddingVertical: 6 }]}>
      <Pressable style={[s.row, { flex: 1 }]} onPress={() => setPicked({ entry, where })}>
        <Image source={{ uri: entry.card.small }} style={{ width: 34, height: 47, borderRadius: 3 }} contentFit="cover" />
        <View style={{ flex: 1 }}>
          <T numberOfLines={1}>{entry.card.name}</T>
          <T muted size={12}>
            {entry.card.manaCost.split(' // ')[0].replace(/[{}]/g, '') || '—'}
            {owned(entry.card.name) ? <T size={12} style={{ color: colors.green }}>  ✓</T> : null}
          </T>
        </View>
      </Pressable>
      <Stepper value={entry.qty} onChange={(n) => setQty(where, entry.card.name, n)} />
    </View>
  )

  useEffect(() => {
    if (!save.isSuccess) return
    const id_ = setTimeout(() => save.reset(), 2500)
    return () => clearTimeout(id_)
  }, [save])

  const showBar = dirty || !id

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title }} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: showBar ? 120 + insets.bottom : 32 }}>
        <TextInput
          style={s.input}
          value={deck.name}
          onChangeText={(name) => setDeck({ ...deck, name })}
          placeholder={deck.commanders[0]?.name ?? t('Deck name')}
          placeholderTextColor={colors.faint}
        />

        <View style={[s.row, { flexWrap: 'wrap', gap: 14 }]}>
          <T bold style={{ color: count === DECK_SIZE ? colors.green : colors.parchment }}>
            {count}/{DECK_SIZE}
          </T>
          <ColorPips colors={identity} />
          <T style={{ color: colors.gold }}>{usd(deckPrice(deck), lang)}</T>
          {all.length ? <T muted size={13}>{t('{n} of {total} in your collection', { n: mine, total: all.length })}</T> : null}
        </View>

        {warnings.length ? (
          <View style={[s.card, { gap: 4, borderColor: 'rgba(236,185,63,0.5)' }]}>
            <T bold>{t('Saved, with notes:')}</T>
            {warnings.map((w) => (
              <T key={w} muted size={13}>
                • {w}
              </T>
            ))}
          </View>
        ) : null}

        <View style={[s.card, { gap: 10 }]}>
          <T bold>{deck.commanders.length > 1 ? t('Commanders') : t('Commander')}</T>
          {deck.commanders.map((c) => (
            <Pressable key={c.id} style={s.row} onPress={() => setPicked({ entry: { card: c, qty: 1 }, where: 'commander' })}>
              <Image source={{ uri: c.small }} style={{ width: 52, height: 72, borderRadius: 4 }} contentFit="cover" />
              <View style={{ flex: 1 }}>
                <T bold>{c.name}</T>
                <T muted size={12}>
                  {c.typeLine}
                </T>
              </View>
            </Pressable>
          ))}
          {deck.commanders.length < 2 ? (
            <Btn
              small
              kind={deck.commanders.length ? 'ghost' : 'primary'}
              icon="person-add-outline"
              label={deck.commanders.length ? t('Second commander') : t('Choose a commander')}
              onPress={() => setAdding('commander')}
            />
          ) : null}
          {!deck.commanders.length ? (
            <T muted size={13}>
              {t('A legendary creature: it sets the colors of the deck.')}
            </T>
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn icon="add" label={t('Add cards')} style={{ flex: 1 }} onPress={() => setAdding('card')} />
          <Btn kind="ghost" icon="scan" label={t('Scan cards')} style={{ flex: 1 }} onPress={() => router.navigate({ pathname: '/', params: { deck: id ?? 'new' } })} />
        </View>

        <DeckStats deck={deck} />

        {issues.length ? (
          <View style={[s.card, { gap: 4, borderColor: 'rgba(228,87,46,0.5)' }]}>
            {issues.map((p, i) => (
              <View key={i} style={[s.row, { alignItems: 'flex-start', gap: 8 }]}>
                <Ionicons name="warning-outline" size={16} color={colors.ember} style={{ marginTop: 2 }} />
                <T size={13} style={{ flex: 1 }}>
                  {problemText(p)}
                </T>
              </View>
            ))}
          </View>
        ) : null}

        {!deck.cards.length ? (
          <T muted style={{ textAlign: 'center', paddingVertical: 12 }}>
            {t('No cards yet: add them by name or scan the ones you have.')}
          </T>
        ) : null}

        {groups.map(({ group, entries }) => (
          <View key={group}>
            <T bold style={{ color: colors.gold, marginBottom: 4 }}>
              {t(GROUP_LABEL[group])} ({entries.reduce((n, e) => n + e.qty, 0)})
            </T>
            {entries.map((e) => (
              <CardRow key={e.card.id + e.card.name} entry={e} where="cards" />
            ))}
          </View>
        ))}

        {deck.maybe.length ? (
          <View>
            <Pressable onPress={() => setShowMaybe(!showMaybe)} style={[s.row, { paddingVertical: 6 }]}>
              <Ionicons name={showMaybe ? 'chevron-down' : 'chevron-forward'} size={18} color={colors.muted} />
              <T bold muted>
                Maybeboard ({deck.maybe.reduce((n, e) => n + e.qty, 0)})
              </T>
            </Pressable>
            {showMaybe ? deck.maybe.map((e) => <CardRow key={e.card.id + e.card.name} entry={e} where="maybe" />) : null}
          </View>
        ) : null}
      </ScrollView>

      {showBar ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, paddingBottom: 12 + insets.bottom, backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.line, gap: 8 }}>
          {save.isError ? <ErrorBox text={save.error instanceof Error ? save.error.message : t('Could not save. Check your connection and try again.')} /> : null}
          {!deck.commanders.length ? (
            <T muted size={13} style={{ textAlign: 'center' }}>
              {t('Choose a commander to save.')}
            </T>
          ) : (
            <T muted size={12} style={{ textAlign: 'center' }}>
              {t('Changes saved on this phone until you save the deck.')}
            </T>
          )}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {dirty ? <Btn kind="ghost" label={t('Discard')} onPress={discard} /> : null}
            <Btn
              icon="save-outline"
              style={{ flex: 1 }}
              label={save.isSuccess ? t('Saved!') : t('Save deck')}
              busy={save.isPending}
              disabled={!deck.commanders.length || (!dirty && !!id)}
              onPress={() => save.mutate()}
            />
          </View>
        </View>
      ) : null}

      <AddCardSheet
        open={!!adding}
        onClose={() => setAdding(null)}
        commander={adding === 'commander'}
        identity={identity}
        owned={owned}
        onAdd={addCard}
      />

      <Sheet open={!!picked} onClose={() => setPicked(null)} title={picked?.entry.card.name ?? ''}>
        {picked ? (
          <View style={{ gap: 10, paddingBottom: 8 }}>
            <Image source={{ uri: picked.entry.card.image }} style={{ width: 200, aspectRatio: 63 / 88, borderRadius: 10, alignSelf: 'center' }} contentFit="cover" />
            {picked.where === 'cards' && canCommand(picked.entry.card) && deck.commanders.length < 2 ? (
              <Btn
                kind="ghost"
                icon="star-outline"
                label={t('Make it the commander')}
                onPress={() => {
                  setDeck(withCommanders(deck, [...deck.commanders.map((c) => c.id), picked.entry.card.id]))
                  setPicked(null)
                }}
              />
            ) : null}
            {picked.where !== 'commander' ? (
              <Btn
                kind="ghost"
                icon="swap-horizontal"
                label={picked.where === 'cards' ? t('Move to the maybeboard') : t('Move to the deck')}
                onPress={() => {
                  const from = picked.where as 'cards' | 'maybe'
                  const to = from === 'cards' ? 'maybe' : 'cards'
                  const name = picked.entry.card.name
                  setDeck({
                    ...deck,
                    [from]: deck[from].filter((e) => e.card.name !== name),
                    [to]: [...deck[to].filter((e) => e.card.name !== name), picked.entry],
                  })
                  setPicked(null)
                }}
              />
            ) : null}
            <Btn
              kind="danger"
              icon="trash-outline"
              label={picked.where === 'commander' ? t('Remove the commander') : t('Remove from the deck')}
              onPress={() => {
                const name = picked.entry.card.name
                if (picked.where === 'commander') setDeck({ ...deck, commanders: deck.commanders.filter((c) => c.name !== name) })
                else setQty(picked.where, name, 0)
                setPicked(null)
              }}
            />
          </View>
        ) : null}
      </Sheet>
    </View>
  )
}
