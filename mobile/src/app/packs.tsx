/*
 * Abrir boosters por diversão (como /pack-opening no site): escolha a edição e quantos pacotes,
 * rasgue e vire as cartas uma a uma. Nada vai ao servidor do Upkeeper nem fica salvo; as cartas
 * vêm do Scryfall e a montagem do pacote é a mesma do site (@site/packs).
 * Rara, mítica, foil e arte especial têm suspense, vibração, explosão e raios.
 */
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import { router } from 'expo-router'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, FlatList, Pressable, ScrollView, TextInput, useWindowDimensions, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { buildPack, defaultKind, fetchPool, fetchSets, hype, isHit, type PackCard, type PackKind, type PackSet } from '@site/packs'
import { Burst, Flash, FoilSheen, hitColor, Rays, RARITY_COLOR } from '@/components/PackFx'
import { Segments } from '@/components/social'
import { Btn, ErrorBox, IconBtn, Loading, s, T } from '@/components/ui'
import { useLang, useT } from '@/lib/i18n'
import { colors, usd } from '@/lib/theme'

type Session = { set: PackSet; kind: PackKind; packs: PackCard[][] }

const buzz = (style: Haptics.ImpactFeedbackStyle) => void Haptics.impactAsync(style).catch(() => {})
const H = Haptics.ImpactFeedbackStyle

function leave() {
  if (router.canGoBack()) router.back()
  else router.replace('/')
}

export default function PacksScreen() {
  const [session, setSession] = useState<Session | null>(null)
  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      {session ? <Opener key={session.packs[0]?.[0]?.uid} session={session} onAgain={setSession} onExit={() => setSession(null)} /> : <Setup onStart={setSession} />}
    </SafeAreaView>
  )
}

// ---- escolha da edição -------------------------------------------------------------------------

async function makeSession(set: PackSet, kind: PackKind, count: number): Promise<Session> {
  const pool = await fetchPool(set.code)
  const packs = Array.from({ length: count }, () => buildPack(pool, kind))
  // Baixa as imagens do primeiro pacote antes de rasgar (no máximo 5 s)
  await Promise.race([Image.prefetch(packs[0].map((c) => c.image)), new Promise((r) => setTimeout(r, 5000))])
  void Image.prefetch(packs.slice(1).flat().map((c) => c.image))
  return { set, kind, packs }
}

function Setup({ onStart }: { onStart: (s: Session) => void }) {
  const t = useT()
  const sets = useQuery({ queryKey: ['pack-sets'], queryFn: fetchSets, staleTime: Infinity })
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<PackSet | null>(null)
  const [kind, setKind] = useState<PackKind | null>(null)
  const [count, setCount] = useState(3)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const set = chosen ?? sets.data?.find((x) => x.type === 'expansion') ?? null
  const packKind = kind ?? (set ? defaultKind(set) : 'play')
  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    const all = sets.data ?? []
    return q ? all.filter((x) => x.name.toLowerCase().includes(q) || x.code === q) : all
  }, [sets.data, query])

  const start = async () => {
    if (!set) return
    setLoading(true)
    setError('')
    try {
      onStart(await makeSession(set, packKind, count))
    } catch {
      setError(t('Could not load the cards of this set from Scryfall. Try again in a moment.'))
      setLoading(false)
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: 16, gap: 12 }}>
        <View style={s.row}>
          <IconBtn icon="arrow-back" label={t('Back')} onPress={leave} />
          <T bold size={22} style={{ flex: 1 }}>
            {t('Open boosters')}
          </T>
        </View>
        <T muted size={13}>
          {t('Pick a set and how many packs, tear them open and flip the cards one by one. Just for fun: nothing is saved and nothing goes into your collection.')}
        </T>
        <View style={[s.input, s.row, { paddingVertical: 0 }]}>
          <Ionicons name="search" size={16} color={colors.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('Search a set')}
            placeholderTextColor={colors.faint}
            style={{ flex: 1, color: colors.parchment, paddingVertical: 10, fontSize: 15 }}
          />
        </View>
      </View>
      {sets.isPending ? (
        <Loading />
      ) : sets.isError ? (
        <View style={{ padding: 16 }}>
          <ErrorBox text={t('Could not load the sets from Scryfall.')} onRetry={() => void sets.refetch()} />
        </View>
      ) : (
        <FlatList
          data={list}
          keyExtractor={(x) => x.code}
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 6, paddingBottom: 12 }}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={20}
          renderItem={({ item }) => {
            const on = item.code === set?.code
            return (
              <Pressable
                onPress={() => {
                  setChosen(item)
                  setKind(null)
                }}
                style={[s.row, { padding: 10, borderRadius: 10, borderWidth: 1, borderColor: on ? colors.gold : colors.line, backgroundColor: on ? 'rgba(236,185,63,0.1)' : colors.surface }]}
              >
                <Image source={{ uri: item.icon }} style={{ width: 26, height: 26 }} tintColor={on ? colors.gold : colors.parchment} contentFit="contain" />
                <T style={{ flex: 1 }} numberOfLines={1} bold={on}>
                  {item.name}
                </T>
                <T muted size={12}>
                  {item.released.slice(0, 4)}
                </T>
              </Pressable>
            )
          }}
        />
      )}
      <View style={{ padding: 16, gap: 12, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}>
        <Segments
          small
          value={packKind}
          onChange={setKind}
          items={[
            ['play', t('Play booster')],
            ['draft', t('Draft booster')],
          ]}
        />
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <T>{t('Packs')}</T>
          <View style={[s.row, { gap: 6 }]}>
            {[1, 3, 6, 12, 24].map((n) => (
              <Pressable
                key={n}
                onPress={() => {
                  setCount(n)
                  void Haptics.selectionAsync().catch(() => {})
                }}
                style={{ minWidth: 40, paddingVertical: 7, borderRadius: 8, alignItems: 'center', backgroundColor: count === n ? colors.gold : colors.raised }}
              >
                <T bold style={{ color: count === n ? colors.ink : colors.parchment }}>
                  {n}
                </T>
              </Pressable>
            ))}
          </View>
        </View>
        {error ? <ErrorBox text={error} /> : null}
        <Btn
          icon="sparkles"
          label={set ? t('Open {n} packs of {set}', { n: count, set: set.name }) : t('Pick a set')}
          busy={loading}
          disabled={!set}
          onPress={() => void start()}
        />
      </View>
    </View>
  )
}

// ---- abrindo -----------------------------------------------------------------------------------

type Stage = 'pack' | 'cards' | 'summary' | 'final'

function Opener({ session, onAgain, onExit }: { session: Session; onAgain: (s: Session) => void; onExit: () => void }) {
  const t = useT()
  const lang = useLang()
  const { width, height } = useWindowDimensions()
  const cardW = Math.min(width * 0.74, height * 0.42, 340)
  const cardH = cardW * 1.396
  const [packIdx, setPackIdx] = useState(0)
  const [stage, setStage] = useState<Stage>('pack')
  const [again, setAgain] = useState(false)
  const pack = session.packs[packIdx]
  const opened = session.packs.slice(0, packIdx + (stage === 'pack' ? 0 : 1))
  const total = opened.flat().reduce((sum, c) => sum + (c.usd ?? 0), 0)

  const next = () => {
    if (packIdx + 1 < session.packs.length) {
      setPackIdx(packIdx + 1)
      setStage('pack')
    } else setStage('final')
  }
  const more = async () => {
    setAgain(true)
    try {
      onAgain(await makeSession(session.set, session.kind, session.packs.length))
    } catch {
      setAgain(false)
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={[s.row, { paddingHorizontal: 12, paddingVertical: 6 }]}>
        <IconBtn icon="close" label={t('Close')} onPress={onExit} />
        <Image source={{ uri: session.set.icon }} style={{ width: 20, height: 20 }} tintColor={colors.gold} contentFit="contain" />
        <T bold numberOfLines={1} style={{ flex: 1 }}>
          {session.set.name}
        </T>
        <T muted size={13}>
          {stage === 'final' ? t('{n} packs', { n: session.packs.length }) : t('Pack {i} of {n}', { i: packIdx + 1, n: session.packs.length })}
        </T>
        <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: colors.raised }}>
          <T bold size={13} style={{ color: colors.green }}>
            {usd(total, lang)}
          </T>
        </View>
      </View>

      {stage === 'pack' && <SealedPack key={packIdx} set={session.set} kind={session.kind} w={cardW} h={cardH} onOpen={() => setStage('cards')} />}
      {stage === 'cards' && <Reveal key={packIdx} cards={pack} w={cardW} h={cardH} onDone={() => setStage('summary')} />}
      {stage === 'summary' && (
        <Summary
          title={t('Pack {i}', { i: packIdx + 1 })}
          cards={pack}
          footer={
            <Btn
              icon={packIdx + 1 < session.packs.length ? 'gift' : 'trophy'}
              label={packIdx + 1 < session.packs.length ? t('Next pack ({n} left)', { n: session.packs.length - packIdx - 1 }) : t('See the best pulls')}
              onPress={next}
            />
          }
        />
      )}
      {stage === 'final' && (
        <Summary
          title={t('Best pulls')}
          cards={[...session.packs.flat()].sort((a, b) => hype(b) - hype(a) || (b.usd ?? 0) - (a.usd ?? 0)).slice(0, 15)}
          stats={session.packs.flat()}
          footer={
            <View style={{ gap: 8 }}>
              <Btn icon="refresh" label={t('Open {n} more', { n: session.packs.length })} busy={again} onPress={() => void more()} />
              <Btn kind="ghost" icon="albums-outline" label={t('Change set')} onPress={onExit} />
            </View>
          }
        />
      )}
    </View>
  )
}

/** Cor do pacote a partir do código da edição */
function packTint(code: string) {
  const palette = ['#7c2d12', '#1e3a8a', '#14532d', '#581c87', '#7f1d1d', '#134e4a', '#713f12', '#312e81']
  let h = 0
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return palette[h % palette.length]
}

/** O pacote fechado: respira; um toque treme e rasga a ponta */
function SealedPack({ set, kind, w, h, onOpen }: { set: PackSet; kind: PackKind; w: number; h: number; onOpen: () => void }) {
  const t = useT()
  const breathe = useRef(new Animated.Value(0)).current
  const shake = useRef(new Animated.Value(0)).current
  const tear = useRef(new Animated.Value(0)).current
  const enter = useRef(new Animated.Value(0)).current
  const [busy, setBusy] = useState(false)
  const tint = packTint(set.code)
  const pw = w * 0.92
  const ph = h * 1.04
  const strip = ph * 0.13

  useEffect(() => {
    Animated.spring(enter, { toValue: 1, friction: 6, tension: 60, useNativeDriver: true }).start()
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [breathe, enter])

  const open = () => {
    if (busy) return
    setBusy(true)
    buzz(H.Light)
    setTimeout(() => buzz(H.Medium), 180)
    setTimeout(() => buzz(H.Heavy), 360)
    Animated.sequence([
      Animated.timing(shake, { toValue: 1, duration: 480, easing: Easing.linear, useNativeDriver: true }),
      Animated.timing(tear, { toValue: 1, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start(() => onOpen())
    setTimeout(() => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}), 520)
  }

  const shakeX = shake.interpolate({ inputRange: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1], outputRange: [0, -6, 6, -8, 8, -10, 10, -6, 6, -2, 0] })
  return (
    <Pressable onPress={open} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={{
          width: pw,
          height: ph,
          opacity: enter,
          transform: [
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) },
            { translateX: shakeX },
            { scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.025] }) },
          ],
        }}
      >
        {/* Corpo do pacote */}
        <Animated.View
          style={{
            position: 'absolute',
            top: strip,
            left: 0,
            right: 0,
            bottom: 0,
            borderBottomLeftRadius: 14,
            borderBottomRightRadius: 14,
            backgroundColor: tint,
            borderWidth: 2,
            borderTopWidth: 0,
            borderColor: 'rgba(255,255,255,0.18)',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
            padding: 18,
            opacity: tear.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] }),
            transform: [{ translateY: tear.interpolate({ inputRange: [0, 1], outputRange: [0, 60] }) }],
          }}
        >
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '45%', backgroundColor: 'rgba(255,255,255,0.07)' }} />
          <Image source={{ uri: set.icon }} style={{ width: pw * 0.42, height: pw * 0.42 }} tintColor="#fff3d1" contentFit="contain" />
          <T bold size={20} style={{ textAlign: 'center', color: '#fff3d1' }} numberOfLines={2}>
            {set.name}
          </T>
          <View style={{ paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.35)' }}>
            <T bold size={12} style={{ color: colors.gold, letterSpacing: 1.5, textTransform: 'uppercase' }}>
              {kind === 'play' ? t('Play booster') : t('Draft booster')}
            </T>
          </View>
        </Animated.View>
        {/* Ponta que rasga */}
        <Animated.View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: strip,
            borderTopLeftRadius: 14,
            borderTopRightRadius: 14,
            backgroundColor: tint,
            borderWidth: 2,
            borderBottomWidth: 0,
            borderColor: 'rgba(255,255,255,0.18)',
            justifyContent: 'flex-end',
            opacity: tear.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 1, 0] }),
            transform: [
              { translateY: tear.interpolate({ inputRange: [0, 1], outputRange: [0, -h * 0.5] }) },
              { translateX: tear.interpolate({ inputRange: [0, 1], outputRange: [0, w * 0.35] }) },
              { rotate: tear.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '28deg'] }) },
            ],
          }}
        >
          <View style={{ borderBottomWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.45)', marginHorizontal: 6 }} />
        </Animated.View>
      </Animated.View>
      <T muted style={{ marginTop: 26 }}>
        {busy ? ' ' : t('Tap to tear it open')}
      </T>
    </Pressable>
  )
}

/** As cartas, uma por vez: toque vira; outro toque joga para o lado e mostra a próxima */
function Reveal({ cards, w, h, onDone }: { cards: PackCard[]; w: number; h: number; onDone: () => void }) {
  const t = useT()
  const lang = useLang()
  const [i, setI] = useState(0)
  const [faceUp, setFaceUp] = useState(false)
  const [backSide, setBackSide] = useState(false)
  const [busy, setBusy] = useState(false)
  const [burst, setBurst] = useState(0)
  const [flash, setFlash] = useState(0)
  const enter = useRef(new Animated.Value(0)).current
  const flip = useRef(new Animated.Value(0)).current
  const charge = useRef(new Animated.Value(0)).current
  const out = useRef(new Animated.Value(0)).current
  const pop = useRef(new Animated.Value(1)).current
  const card = cards[i]
  const hit = isHit(card)
  const color = hitColor(card)
  const mythic = card.rarity === 'mythic'
  const left = cards.length - i - 1

  useEffect(() => {
    enter.setValue(0)
    flip.setValue(0)
    charge.setValue(0)
    out.setValue(0)
    pop.setValue(1)
    Animated.spring(enter, { toValue: 1, friction: 7, tension: 80, useNativeDriver: true }).start()
  }, [i, enter, flip, charge, out, pop])

  const reveal = () => {
    setBusy(true)
    const half = (to: number, ms: number) => Animated.timing(flip, { toValue: to, duration: ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    const turn = () =>
      half(0.5, 140).start(() => {
        setFaceUp(true)
        half(1, 170).start(() => setBusy(false))
        if (hit) {
          setBurst((n) => n + 1)
          if (mythic) setFlash((n) => n + 1)
          pop.setValue(1.18)
          Animated.spring(pop, { toValue: 1, friction: 4, tension: 90, useNativeDriver: true }).start()
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
          if (mythic) setTimeout(() => buzz(H.Heavy), 160)
        } else buzz(card.rarity === 'uncommon' ? H.Medium : H.Light)
      })
    if (!hit) return turn()
    // Suspense: a carta treme e brilha mais quanto melhor for
    const ms = mythic ? 1300 : card.rarity === 'rare' ? 950 : 650
    const beats = mythic ? 6 : 4
    for (let b = 0; b < beats; b++) setTimeout(() => buzz(b < beats / 2 ? H.Light : b < beats - 1 ? H.Medium : H.Heavy), (ms / beats) * b)
    Animated.timing(charge, { toValue: 1, duration: ms, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(turn)
  }

  const advance = () => {
    setBusy(true)
    Animated.timing(out, { toValue: 1, duration: 260, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => {
      setFaceUp(false)
      setBackSide(false)
      setBusy(false)
      if (i + 1 < cards.length) setI(i + 1)
      else onDone()
    })
    buzz(H.Soft)
  }

  const tap = () => {
    if (busy) return
    if (!faceUp) reveal()
    else advance()
  }

  const shakeAmp = charge.interpolate({ inputRange: [0, 1], outputRange: [0, mythic ? 7 : 4] })
  const jitter = Animated.multiply(shakeAmp, charge.interpolate({ inputRange: Array.from({ length: 21 }, (_, k) => k / 20), outputRange: Array.from({ length: 21 }, (_, k) => (k % 2 ? 1 : -1)) }))

  return (
    <View style={{ flex: 1 }}>
      <Pressable onPress={tap} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        {faceUp && hit && (card.rarity === 'rare' || mythic) ? <Rays key={i} color={color} size={Math.max(w, h) * 1.6} strong={mythic} /> : null}
        {/* Pilha que falta */}
        {left > 0 ? (
          <View style={{ position: 'absolute', width: w, height: h, transform: [{ translateY: 10 }, { scale: 0.96 }], opacity: 0.6 }}>
            <CardBack w={w} h={h} />
          </View>
        ) : null}
        <Animated.View
          style={{
            width: w,
            height: h,
            opacity: enter,
            transform: [
              { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) },
              { translateX: out.interpolate({ inputRange: [0, 1], outputRange: [0, -w * 1.4] }) },
              { rotate: out.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-18deg'] }) },
              { translateX: jitter },
              { scale: Animated.multiply(pop, charge.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] })) },
              { scaleX: flip.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0, 1] }) },
            ],
          }}
        >
          {/* Brilho por trás durante o suspense */}
          <Animated.View
            style={{
              position: 'absolute',
              top: -14,
              left: -14,
              right: -14,
              bottom: -14,
              borderRadius: w * 0.08,
              backgroundColor: color,
              opacity: faceUp ? (hit ? 0.28 : 0) : charge.interpolate({ inputRange: [0, 1], outputRange: [0, 0.75] }),
            }}
          />
          {faceUp ? <CardFace card={card} w={w} h={h} back={backSide} /> : <CardBack w={w} h={h} />}
        </Animated.View>
        <Burst fire={burst} color={color} count={mythic ? 34 : 22} radius={w * 0.85} />
      </Pressable>
      <Flash fire={flash} />

      <View style={{ minHeight: 96, paddingHorizontal: 16, paddingBottom: 8, gap: 10, alignItems: 'center' }}>
        {faceUp ? (
          <>
            <View style={[s.row, { gap: 8 }]}>
              <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: RARITY_COLOR[card.rarity] }} />
              <T bold numberOfLines={1} style={{ maxWidth: w }}>
                {card.name}
              </T>
              {card.usd != null ? (
                <T bold size={13} style={{ color: card.usd >= 1 ? colors.green : colors.muted }}>
                  {usd(card.usd, lang)}
                </T>
              ) : null}
            </View>
            <View style={[s.row, { gap: 6 }]}>
              {card.foil ? <Tag text={t('Foil')} color="#7dd3fc" /> : null}
              {card.special ? <Tag text={t(SPECIAL_LABEL[card.special])} color="#c4b5fd" /> : null}
              {mythic ? <Tag text={t('Mythic')} color={RARITY_COLOR.mythic} /> : card.rarity === 'rare' ? <Tag text={t('Rare')} color={RARITY_COLOR.rare} /> : null}
              {card.back ? <Btn small kind="ghost" icon="sync" label={t('Turn over')} onPress={() => setBackSide((b) => !b)} /> : null}
            </View>
          </>
        ) : (
          <T muted>{t('Tap the card to flip it')}</T>
        )}
        <View style={[s.row, { gap: 12 }]}>
          <T muted size={12}>
            {t('{n} of {total}', { n: i + 1, total: cards.length })}
          </T>
          <Pressable onPress={() => !busy && onDone()} hitSlop={8}>
            <T size={13} style={{ color: colors.gold }}>
              {t('Skip to the end')}
            </T>
          </Pressable>
        </View>
      </View>
    </View>
  )
}

const SPECIAL_LABEL = { showcase: 'Showcase', borderless: 'Borderless', extended: 'Extended art', fullart: 'Full art' } as const

function Tag({ text, color }: { text: string; color: string }) {
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, borderWidth: 1, borderColor: color }}>
      <T bold size={11} style={{ color, textTransform: 'uppercase', letterSpacing: 0.8 }}>
        {text}
      </T>
    </View>
  )
}

/** Verso das cartas (o "sleeve" do Upkeeper) */
function CardBack({ w, h }: { w: number; h: number }) {
  return (
    <View style={{ width: w, height: h, borderRadius: w * 0.045, backgroundColor: '#1a120b', borderWidth: w * 0.035, borderColor: '#2b1d10', padding: w * 0.04 }}>
      <View style={{ flex: 1, borderRadius: w * 0.03, borderWidth: 2, borderColor: 'rgba(236,185,63,0.55)', alignItems: 'center', justifyContent: 'center', backgroundColor: '#120c07', gap: 10 }}>
        <View style={{ width: w * 0.42, height: w * 0.42, borderRadius: w * 0.21, borderWidth: 2, borderColor: 'rgba(236,185,63,0.5)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="sparkles" size={w * 0.2} color={colors.gold} />
        </View>
        <T bold size={Math.round(w * 0.06)} style={{ color: colors.gold, letterSpacing: 4 }}>
          UPKEEPER
        </T>
      </View>
    </View>
  )
}

function CardFace({ card, w, h, back }: { card: PackCard; w: number; h: number; back?: boolean }) {
  return (
    <View style={{ width: w, height: h, borderRadius: w * 0.045, overflow: 'hidden', backgroundColor: colors.raised }}>
      <Image source={{ uri: back && card.back ? card.back : card.image }} style={{ width: w, height: h }} contentFit="cover" transition={80} />
      {card.foil ? <FoilSheen width={w} height={h} /> : null}
    </View>
  )
}

/** Resumo de um pacote (ou das melhores cartas da sessão): grade com as cartas e o valor */
function Summary({ title, cards, footer, stats }: { title: string; cards: PackCard[]; footer: ReactNode; stats?: PackCard[] }) {
  const t = useT()
  const lang = useLang()
  const { width } = useWindowDimensions()
  const [zoom, setZoom] = useState<PackCard | null>(null)
  const cols = 3
  const cw = (width - 32 - (cols - 1) * 8) / cols
  const all = stats ?? cards
  const value = all.reduce((sum, c) => sum + (c.usd ?? 0), 0)
  const count = (f: (c: PackCard) => boolean) => all.filter(f).length
  const sorted = stats ? cards : [...cards].sort((a, b) => hype(b) - hype(a))

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <T bold size={20}>
            {title}
          </T>
          <T bold size={18} style={{ color: colors.green }}>
            {usd(value, lang)}
          </T>
        </View>
        <View style={[s.row, { gap: 6, flexWrap: 'wrap' }]}>
          <Tag text={t('{n} mythic', { n: count((c) => c.rarity === 'mythic') })} color={RARITY_COLOR.mythic} />
          <Tag text={t('{n} rare', { n: count((c) => c.rarity === 'rare') })} color={RARITY_COLOR.rare} />
          <Tag text={t('{n} foil', { n: count((c) => c.foil) })} color="#7dd3fc" />
          {count((c) => !!c.special) ? <Tag text={t('{n} special art', { n: count((c) => !!c.special) })} color="#c4b5fd" /> : null}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {sorted.map((c) => (
            <Pressable key={c.uid} onPress={() => setZoom(c)} style={{ width: cw }}>
              <View style={{ borderRadius: cw * 0.05, borderWidth: isHit(c) ? 2 : 0, borderColor: hitColor(c), overflow: 'hidden' }}>
                <Image source={{ uri: c.image }} style={{ width: '100%', aspectRatio: 0.716 }} contentFit="cover" />
                {c.foil ? <FoilSheen width={cw} height={cw * 1.396} /> : null}
              </View>
              {c.usd != null && c.usd >= 0.5 ? (
                <T size={11} bold style={{ color: colors.green, textAlign: 'center', marginTop: 2 }}>
                  {usd(c.usd, lang)}
                </T>
              ) : null}
            </Pressable>
          ))}
        </View>
      </ScrollView>
      <View style={{ padding: 16, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}>{footer}</View>
      {zoom ? (
        <Pressable onPress={() => setZoom(null)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.85)', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <CardFace card={zoom} w={width * 0.82} h={width * 0.82 * 1.396} />
          <T bold>{zoom.name}</T>
        </Pressable>
      ) : null}
    </View>
  )
}
