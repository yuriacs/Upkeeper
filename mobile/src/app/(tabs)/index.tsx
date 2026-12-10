/*
 * Scanner: a câmera tira fotos seguidas (sem som), o ML Kit lê o texto no aparelho e a carta entra
 * na lista. Leitura firme entra na hora; duvidosa só se a próxima foto confirmar. Depois de uma
 * carta entrar, a mesma não entra de novo até aparecer outra (ou o botão +1).
 * Modos: coleção (a lista que vai para a coleção ou um deck), consulta (abre a carta) e valor
 * (soma o preço de uma pilha sem guardar nada).
 */
import { Ionicons } from '@expo/vector-icons'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { File } from 'expo-file-system'
import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Linking, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { identify, type Identified } from '@site/scan/identify'
import { copyPrice, type ScanCard } from '@site/scan/scryfall'
import ManualSearch from '@/components/ManualSearch'
import ScanListSheet from '@/components/ScanListSheet'
import ScanSettings from '@/components/ScanSettings'
import { Segments } from '@/components/social'
import { Btn, IconBtn, Sheet, T } from '@/components/ui'
import { useLang, useT } from '@/lib/i18n'
import { loadNames } from '@/lib/names'
import { setPrefs, usePrefs } from '@/lib/prefs'
import { readPhoto, type Box } from '@/lib/read'
import { copies, scanList, useScanList, type ScanItem } from '@/lib/scanList'
import { colors, usd } from '@/lib/theme'

type Status = 'fit' | 'reading' | 'almost' | 'got' | 'next' | 'fail' | 'offline'
type Mode = 'collect' | 'lookup' | 'value'
/** Carta do modo valor: só na memória, some ao limpar ou fechar o app */
type ValueItem = { key: string; card: ScanCard; foil: boolean; qty: number }

const CARD = 88 / 63

/** Tamanho de foto 4:3 entre ~1600 e ~2600 px no lado maior: nítido para o rodapé e rápido de ler */
function pickSize(sizes: string[]): string | undefined {
  const parsed = sizes
    .map((s) => {
      const [a, b] = s.split('x').map(Number)
      return { s, long: Math.max(a, b), ratio: Math.max(a, b) / Math.min(a, b) }
    })
    .filter((p) => p.long > 0)
  const fourThree = parsed.filter((p) => Math.abs(p.ratio - 4 / 3) < 0.02)
  const pool = fourThree.length ? fourThree : parsed
  const good = pool.filter((p) => p.long >= 1600 && p.long <= 2600).sort((a, b) => a.long - b.long)
  return (good[0] ?? pool.sort((a, b) => Math.abs(a.long - 2000) - Math.abs(b.long - 2000))[0])?.s
}

export default function ScanScreen() {
  const t = useT()
  const lang = useLang()
  const insets = useSafeAreaInsets()
  const params = useLocalSearchParams<{ deck?: string; mode?: Mode }>()
  const deck = params.deck
  const [modeState, setMode] = useState<Mode>(params.mode ?? 'collect')
  const mode: Mode = deck ? 'collect' : modeState
  const [values, setValues] = useState<ValueItem[]>([])
  const prefs = usePrefs()
  const list = useScanList()
  const [permission, requestPermission] = useCameraPermissions()
  const camera = useRef<CameraView>(null)
  const [ready, setReady] = useState(false)
  const [namesReady, setNamesReady] = useState<'loading' | 'ready' | 'error'>('loading')
  const [namesTry, setNamesTry] = useState(0)
  const [size, setSize] = useState<string>()
  const [view, setView] = useState<{ w: number; h: number } | null>(null)
  const [focused, setFocused] = useState(true)
  const [foreground, setForeground] = useState(AppState.currentState === 'active')
  const [paused, setPaused] = useState(false)
  const [torch, setTorch] = useState(false)
  const [sheet, setSheet] = useState<null | 'list' | 'manual' | 'settings' | 'value'>(null)
  const [status, setStatus] = useState<Status>('fit')
  const [lastKey, setLastKey] = useState<string | null>(null)

  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, []),
  )
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => setForeground(st === 'active'))
    return () => sub.remove()
  }, [])
  useEffect(() => {
    if (deck) setSheet(null)
  }, [deck])
  useEffect(() => {
    if (params.mode) setMode(params.mode)
  }, [params.mode])
  // Voltando da carta consultada: a câmera continua
  useFocusEffect(
    useCallback(() => {
      if (mode === 'lookup') setPaused(false)
    }, [mode]),
  )

  const addValue = useCallback((card: ScanCard, foil: boolean) => {
    const key = `${card.id}:${foil ? 'f' : ''}`
    setValues((cur) => {
      const found = cur.find((v) => v.key === key)
      return found ? cur.map((v) => (v.key === key ? { ...v, qty: v.qty + 1 } : v)) : [...cur, { key, card, foil, qty: 1 }]
    })
    setLastKey(key)
  }, [])

  useEffect(() => {
    let alive = true
    loadNames().then(
      () => alive && setNamesReady('ready'),
      () => alive && setNamesReady('error'),
    )
    return () => {
      alive = false
    }
  }, [namesTry])

  // Moldura da carta na tela (o painel de baixo ocupa ~170 px)
  const guide = view
    ? (() => {
        const w = Math.min(view.w * 0.84, (view.h - 260) / CARD)
        const h = w * CARD
        return { x: (view.w - w) / 2, y: Math.max(insets.top + 56, (view.h - 170 - h) / 2 + 20), w, h }
      })()
    : null

  const live = useRef({ prefs, guide, view, mode, addValue })
  useEffect(() => {
    live.current = { prefs, guide, view, mode, addValue }
  })

  const active = focused && foreground && !paused && !sheet && ready && namesReady === 'ready' && !!permission?.granted

  useEffect(() => {
    if (!active) return
    let stopped = false
    let candidate: string | null = null
    let lastName: string | null = null
    let armed = true
    let fails = 0
    let empty = 0

    const accept = (found: Identified) => {
      const { mode: m, prefs: p } = live.current
      if (m === 'lookup') {
        setPaused(true)
        router.push(`/card/${encodeURIComponent(found.name)}`)
      } else if (m === 'value') live.current.addValue(found.card, p.foil)
      else setLastKey(scanList.add(found.card, p.foil).key)
      setStatus('got')
      lastName = found.name
      armed = false
      candidate = null
      if (live.current.prefs.vibrate) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    }

    const tick = async () => {
      const cam = camera.current
      const { guide: g, view: v, prefs: p } = live.current
      if (!cam || !g || !v) return
      let uri: string | null = null
      try {
        const photo = await cam.takePictureAsync({ quality: 0.7, shutterSound: false })
        if (stopped || !photo) return
        uri = photo.uri
        // Foto de pé (o ML Kit devolve as posições já giradas); a prévia cobre a tela como a foto
        const W = Math.min(photo.width, photo.height)
        const H = Math.max(photo.width, photo.height)
        const scale = Math.max(v.w / W, v.h / H)
        const offX = (W * scale - v.w) / 2
        const offY = (H * scale - v.h) / 2
        const box: Box = { x: (g.x + offX) / scale, y: (g.y + offY) / scale, w: g.w / scale, h: g.h / scale }
        setStatus((s) => (s === 'got' || s === 'next' ? s : 'reading'))
        const reading = await readPhoto(uri, box)
        if (stopped) return
        if (!reading || (!reading.name && !reading.info.set)) {
          empty++
          if (empty >= 2) {
            armed = true
            setStatus('fit')
          }
          return
        }
        empty = 0
        const found = await identify(reading, { lang: p.lang, setLock: p.setLock })
        if (stopped) return
        if (!found) {
          fails++
          if (fails >= 3) setStatus('fail')
          return
        }
        fails = 0
        if (!armed && found.name === lastName) {
          setStatus('next')
          return
        }
        armed = true
        if (found.sure || candidate === found.card.id) accept(found)
        else {
          candidate = found.card.id
          setStatus('almost')
        }
      } catch (e) {
        if (String(e).includes('Scryfall') || String(e).includes('Network')) setStatus('offline')
      } finally {
        if (uri)
          try {
            // A foto só serve para a leitura: apaga na hora
            new File(uri).delete()
          } catch {
            /* já foi */
          }
      }
    }

    void (async () => {
      while (!stopped) {
        await tick()
        await new Promise((r) => setTimeout(r, 250))
      }
    })()
    return () => {
      stopped = true
    }
  }, [active])

  const onReady = async () => {
    setReady(true)
    try {
      const sizes = (await camera.current?.getAvailablePictureSizesAsync()) ?? []
      setSize(pickSize(sizes))
    } catch {
      /* fica o tamanho padrão */
    }
  }

  const shown: (ScanItem | ValueItem)[] = mode === 'value' ? values : list
  const last = mode === 'lookup' ? null : (shown.find((i) => i.key === lastKey) ?? null)
  const total = shown.reduce((n, i) => n + (copyPrice(i.card, i.foil) ?? 0) * i.qty, 0)
  const setQty = (key: string, qty: number) =>
    mode === 'value'
      ? setValues((cur) => (qty <= 0 ? cur.filter((v) => v.key !== key) : cur.map((v) => (v.key === key ? { ...v, qty } : v))))
      : scanList.setQty(key, qty)
  const statusText: Record<Status, string> = {
    fit: t('Fit a card inside the frame'),
    reading: t('Reading…'),
    almost: t('Almost there… hold it a moment'),
    got: t('Got it! Show the next card'),
    next: t('Got it! Show the next card'),
    fail: t('Can’t read it. More light, no glare, the name sharp. Or search by name.'),
    offline: t('No connection to Scryfall. Check your internet.'),
  }

  if (!permission) return <View style={st.fill} />
  if (!permission.granted)
    return (
      <View style={[st.fill, { justifyContent: 'center', padding: 24, gap: 14 }]}>
        <Ionicons name="camera-outline" size={44} color={colors.gold} style={{ alignSelf: 'center' }} />
        <T bold size={18} style={{ textAlign: 'center' }}>
          {t('The scanner needs the camera')}
        </T>
        <T muted style={{ textAlign: 'center' }}>
          {t('Photos are read on your phone and deleted right away: nothing is stored or sent.')}
        </T>
        {permission.canAskAgain ? (
          <Btn label={t('Allow the camera')} icon="camera" onPress={() => void requestPermission()} />
        ) : (
          <Btn label={t('Open settings')} icon="settings-outline" onPress={() => void Linking.openSettings()} />
        )}
        <Btn kind="ghost" label={t('Search by name')} icon="search" onPress={() => setSheet('manual')} />
        <ManualSearch open={sheet === 'manual'} onClose={() => setSheet(null)} />
      </View>
    )

  return (
    <View style={st.fill} onLayout={(e: LayoutChangeEvent) => setView({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <CameraView
        ref={camera}
        style={StyleSheet.absoluteFill}
        facing="back"
        autofocus="on"
        enableTorch={torch}
        animateShutter={false}
        mute
        active={focused && foreground}
        pictureSize={size}
        onCameraReady={onReady}
      />

      {guide ? (
        <View pointerEvents="none" style={[st.guide, { left: guide.x, top: guide.y, width: guide.w, height: guide.h }, status === 'got' && { borderColor: colors.green }]}>
          <View style={[st.nameBox, { height: guide.h * 0.12 }]} />
        </View>
      ) : null}

      <View style={[st.top, { paddingTop: insets.top + 8 }]}>
        {deck ? (
          <T bold size={18} style={{ flex: 1 }}>
            {t('Scanning for a deck')}
          </T>
        ) : (
          <View style={{ flex: 1 }}>
            <Segments
              small
              value={mode}
              onChange={(m) => {
                setMode(m)
                setLastKey(null)
                setPaused(false)
              }}
              items={[
                ['collect', t('Collection')],
                ['lookup', t('Look up')],
                ['value', t('Value')],
              ]}
            />
          </View>
        )}
        <IconBtn icon="sparkles" label="Foil" active={prefs.foil} onPress={() => setPrefs({ foil: !prefs.foil })} />
        <IconBtn icon={torch ? 'flashlight' : 'flashlight-outline'} label={torch ? t('Turn off the flashlight') : t('Turn on the flashlight')} active={torch} onPress={() => setTorch(!torch)} />
        <IconBtn icon="settings-outline" label={t('Scanner settings')} onPress={() => setSheet('settings')} />
      </View>

      <View style={st.bottom}>
        {namesReady !== 'ready' ? (
          <View style={st.pill}>
            <Text style={st.pillText}>{namesReady === 'loading' ? t('Preparing the card reader…') : t('Could not load the card names. Check your connection.')}</Text>
            {namesReady === 'error' ? (
              <Pressable
                onPress={() => {
                  setNamesReady('loading')
                  setNamesTry((n) => n + 1)
                }}
              >
                <Text style={[st.pillText, { color: colors.gold, fontWeight: '700' }]}>{t('Try again')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={[st.pill, status === 'got' && { borderColor: colors.green }]}>
            <Text style={st.pillText}>{paused ? t('Paused') : statusText[status]}</Text>
          </View>
        )}

        {last ? (
          <View style={st.last}>
            {last.card.small ? <Image source={{ uri: last.card.small }} style={st.lastImg} contentFit="cover" /> : null}
            <View style={{ flex: 1 }}>
              <T bold numberOfLines={1}>
                {last.card.printedName ?? last.card.name}
              </T>
              <T muted size={13}>
                {(last.card.setName ?? last.card.set.toUpperCase()) + ' · ' + last.card.number + (last.card.lang !== 'en' ? ` · ${last.card.lang.toUpperCase()}` : '') + (last.foil ? ' · foil' : '')}
              </T>
              <T size={13} style={{ color: colors.gold }}>
                {usd(copyPrice(last.card, last.foil), lang)}
              </T>
            </View>
            <Pressable accessibilityLabel={t('One less')} onPress={() => setQty(last.key, last.qty - 1)} style={st.round}>
              <Ionicons name={last.qty <= 1 ? 'trash-outline' : 'remove'} size={18} color={colors.parchment} />
            </Pressable>
            <Text style={st.qty}>{last.qty}</Text>
            <Pressable accessibilityLabel={t('One more')} onPress={() => setQty(last.key, last.qty + 1)} style={st.round}>
              <Ionicons name="add" size={18} color={colors.parchment} />
            </Pressable>
          </View>
        ) : null}

        <View style={st.actions}>
          <Btn small kind="ghost" icon="search" label={t('Search')} onPress={() => (mode === 'lookup' ? router.push('/lookup') : setSheet('manual'))} />
          <IconBtn icon={paused ? 'play' : 'pause'} label={paused ? t('Resume') : t('Pause')} onPress={() => setPaused(!paused)} />
          {mode === 'lookup' ? (
            <T muted size={13} style={{ flex: 1 }}>
              {t('Point at a card to see its text, rulings and price.')}
            </T>
          ) : (
            <Btn
              small
              icon={mode === 'value' ? 'calculator-outline' : 'list'}
              label={`${mode === 'value' ? t('Value') : t('List')} ${copies(shown as ScanItem[])} · ${usd(total, lang)}`}
              style={{ flex: 1 }}
              onPress={() => setSheet(mode === 'value' ? 'value' : 'list')}
            />
          )}
        </View>
      </View>

      <ManualSearch
        open={sheet === 'manual'}
        onClose={() => setSheet(null)}
        onAdded={(item) => {
          setLastKey(item.key)
          setStatus('got')
        }}
        onPick={mode === 'value' ? (card) => (addValue(card, prefs.foil), setStatus('got'), setSheet(null)) : undefined}
      />
      <Sheet open={sheet === 'value'} onClose={() => setSheet(null)} title={t('Value: {total}', { total: usd(total, lang) })} full>
        <View style={{ flex: 1, gap: 10 }}>
          <T muted size={13}>
            {t('Just adds up the prices (Scryfall, in dollars): nothing goes to your collection.')}
          </T>
          <ScrollView style={{ flex: 1 }}>
            {[...values].reverse().map((v) => (
              <View key={v.key} style={[st.last, { marginBottom: 8 }]}>
                {v.card.small ? <Image source={{ uri: v.card.small }} style={st.lastImg} contentFit="cover" /> : null}
                <View style={{ flex: 1 }}>
                  <T bold numberOfLines={1}>
                    {v.card.printedName ?? v.card.name}
                  </T>
                  <T muted size={12}>
                    {(v.card.setName ?? v.card.set.toUpperCase()) + (v.foil ? ' · foil' : '')}
                  </T>
                  <T size={13} style={{ color: colors.gold }}>
                    {v.qty > 1 ? `${v.qty} × ` : ''}
                    {usd(copyPrice(v.card, v.foil), lang)}
                  </T>
                </View>
                <Pressable accessibilityLabel={t('One less')} onPress={() => setQty(v.key, v.qty - 1)} style={st.round}>
                  <Ionicons name={v.qty <= 1 ? 'trash-outline' : 'remove'} size={18} color={colors.parchment} />
                </Pressable>
                <Pressable accessibilityLabel={t('One more')} onPress={() => setQty(v.key, v.qty + 1)} style={st.round}>
                  <Ionicons name="add" size={18} color={colors.parchment} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
          <Btn kind="danger" icon="trash-outline" label={t('Clear')} disabled={!values.length} onPress={() => (setValues([]), setLastKey(null))} />
        </View>
      </Sheet>
      <ScanListSheet open={sheet === 'list'} onClose={() => setSheet(null)} deck={deck} />
      <ScanSettings open={sheet === 'settings'} onClose={() => setSheet(null)} />
    </View>
  )
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  guide: { position: 'absolute', borderWidth: 3, borderColor: colors.gold, borderRadius: 18 },
  nameBox: { marginTop: '3%', marginHorizontal: '4%', borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(236,185,63,0.7)', borderRadius: 8 },
  top: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingBottom: 8 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, gap: 10 },
  pill: {
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderWidth: 1,
    borderColor: 'rgba(242,242,240,0.2)',
    maxWidth: '100%',
  },
  pillText: { color: colors.parchment, fontSize: 14, textAlign: 'center', flexShrink: 1 },
  last: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(20,20,23,0.94)',
    borderWidth: 1,
    borderColor: colors.line,
  },
  lastImg: { width: 44, height: 62, borderRadius: 4 },
  round: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line },
  qty: { color: colors.parchment, fontSize: 16, fontWeight: '700', minWidth: 18, textAlign: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
})
