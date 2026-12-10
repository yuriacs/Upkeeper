/*
 * Contador de vida de Commander para jogar presencialmente: 2 a 6 jogadores em volta do celular,
 * vida, dano de comandante, veneno, energia e experiência; sorteio de quem começa, dados e moeda.
 * A partida fica guardada no aparelho até acabar. No fim, quem tem conta pode registrar o resultado
 * num grupo de jogo (conta só no ranking do grupo). Funciona sem internet e sem conta.
 */
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import * as Haptics from 'expo-haptics'
import { useKeepAwake } from 'expo-keep-awake'
import { router } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Animated, Easing, Pressable, ScrollView, StatusBar, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { PlaygroupDetail } from '@site/types'
import { readJSON, writeJSON } from '@site/storage'
import { Btn, ErrorBox, IconBtn, s, Sheet, T } from '@/components/ui'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { groupError } from '@/lib/groups'
import { useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

type Player = { name: string; life: number; poison: number; energy: number; exp: number; tax: number; cmd: number[]; color: string }
type Game = { players: Player[]; startLife: number; turn: number; first: number | null; started: number }

const KEY = 'upkeeper-mobile:life'
const SETUP_KEY = 'upkeeper-mobile:life-setup'
const PALETTE = ['#7c2d12', '#1e3a8a', '#14532d', '#581c87', '#7f1d1d', '#134e4a']
const tap = (style = Haptics.ImpactFeedbackStyle.Light) => void Haptics.impactAsync(style).catch(() => {})

const isOut = (p: Player) => p.life <= 0 || p.poison >= 10 || p.cmd.some((d) => d >= 21)

function newGame(names: string[], life: number): Game {
  return {
    players: names.map((name, i) => ({ name, life, poison: 0, energy: 0, exp: 0, tax: 0, cmd: names.map(() => 0), color: PALETTE[i % PALETTE.length] })),
    startLife: life,
    turn: 1,
    first: null,
    started: Date.now(),
  }
}

export default function LifeScreen() {
  const [game, setGameState] = useState<Game | null>(() => readJSON<Game | null>(KEY, null))
  const setGame = (g: Game | null) => {
    setGameState(g)
    writeJSON(KEY, g)
  }
  return game ? <Table game={game} setGame={setGame} /> : <Setup onStart={setGame} />
}

// ---- antes da partida --------------------------------------------------------------------------

function Setup({ onStart }: { onStart: (g: Game) => void }) {
  const t = useT()
  const { user } = useAuth()
  const saved = readJSON<{ count: number; life: number; names: string[] }>(SETUP_KEY, { count: 4, life: 40, names: [] })
  const [count, setCount] = useState(saved.count)
  const [life, setLife] = useState(saved.life)
  const [names, setNames] = useState<string[]>(saved.names)
  const nameOf = (i: number) => names[i]?.trim() || (i === 0 && user ? user.username : t('Player {n}', { n: i + 1 }))

  const start = () => {
    writeJSON(SETUP_KEY, { count, life, names })
    onStart(newGame(Array.from({ length: count }, (_, i) => nameOf(i)), life))
    tap(Haptics.ImpactFeedbackStyle.Medium)
  }

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 18 }} keyboardShouldPersistTaps="handled">
        <View style={s.row}>
          <IconBtn icon="arrow-back" label={t('Back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          <T bold size={22} style={{ flex: 1 }}>
            {t('Life counter')}
          </T>
        </View>
        <T muted>{t('Put the phone in the middle of the table. Tap the left or right side of your area to lose or gain life; hold to change 10 at a time.')}</T>
        <Choice label={t('Players')} value={count} options={[2, 3, 4, 5, 6]} onChange={setCount} />
        <Choice label={t('Starting life')} value={life} options={[20, 25, 30, 40]} onChange={setLife} />
        <View style={{ gap: 8 }}>
          <T bold>{t('Names')}</T>
          {Array.from({ length: count }, (_, i) => (
            <View key={i} style={[s.row, { gap: 10 }]}>
              <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: PALETTE[i] }} />
              <TextInput
                style={[s.input, { flex: 1 }]}
                value={names[i] ?? ''}
                maxLength={20}
                onChangeText={(v) => setNames((cur) => Object.assign([...cur], { [i]: v }))}
                placeholder={nameOf(i)}
                placeholderTextColor={colors.faint}
              />
            </View>
          ))}
        </View>
        <Btn icon="play" label={t('Start the game')} onPress={start} />
      </ScrollView>
    </SafeAreaView>
  )
}

function Choice({ label, value, options, onChange }: { label: string; value: number; options: number[]; onChange: (n: number) => void }) {
  return (
    <View style={{ gap: 8 }}>
      <T bold>{label}</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {options.map((n) => (
          <Pressable
            key={n}
            onPress={() => {
              onChange(n)
              void Haptics.selectionAsync().catch(() => {})
            }}
            style={{ flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center', backgroundColor: value === n ? colors.gold : colors.raised }}
          >
            <T bold size={17} style={{ color: value === n ? colors.ink : colors.parchment }}>
              {n}
            </T>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

// ---- a mesa ------------------------------------------------------------------------------------

type Overlay = { kind: 'd20' | 'd6' | 'coin'; value: number } | null

function Table({ game, setGame }: { game: Game; setGame: (g: Game | null) => void }) {
  useKeepAwake()
  const t = useT()
  const [menu, setMenu] = useState(false)
  const [detail, setDetail] = useState<number | null>(null)
  const [ending, setEnding] = useState(false)
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [rolling, setRolling] = useState<number | null>(null)
  const n = game.players.length

  const update = (i: number, fn: (p: Player) => Player) => setGame({ ...game, players: game.players.map((p, j) => (j === i ? fn(p) : p)) })
  const changeLife = (i: number, by: number) => {
    update(i, (p) => ({ ...p, life: p.life + by }))
    tap(Math.abs(by) >= 10 ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light)
  }

  // Sorteio de quem começa: o destaque passa pelos jogadores e para num deles
  const chooseFirst = () => {
    setMenu(false)
    const winner = Math.floor(Math.random() * n)
    const steps = n * 3 + winner
    let k = 0
    const step = () => {
      setRolling(k % n)
      tap()
      if (k++ < steps) setTimeout(step, 60 + k * 9)
      else {
        setRolling(null)
        setGame({ ...game, first: winner })
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
      }
    }
    step()
  }
  const roll = (kind: 'd20' | 'd6' | 'coin') => {
    setMenu(false)
    setOverlay({ kind, value: kind === 'coin' ? Math.floor(Math.random() * 2) : 1 + Math.floor(Math.random() * (kind === 'd20' ? 20 : 6)) })
  }

  const seats = layout(n)
  const panel = (i: number, rot: number) => (
    <Panel
      key={i}
      p={game.players[i]}
      rot={rot}
      first={game.first === i}
      highlight={rolling === i}
      onLife={(by) => changeLife(i, by)}
      onMore={() => setDetail(i)}
    />
  )

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <StatusBar hidden />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        {seats.kind === 'two' ? (
          <View style={{ flex: 1 }}>
            {panel(0, 180)}
            {panel(1, 0)}
          </View>
        ) : (
          <View style={{ flex: 1, flexDirection: 'row' }}>
            <View style={{ flex: 1 }}>{seats.left.map((i) => panel(i, 90))}</View>
            <View style={{ flex: 1 }}>{seats.right.map((i) => panel(i, -90))}</View>
          </View>
        )}
        {/* Botão do meio */}
        <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <Pressable
            onPress={() => setMenu(true)}
            accessibilityLabel={t('Menu')}
            style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: colors.ink, borderWidth: 2, borderColor: colors.gold, alignItems: 'center', justifyContent: 'center' }}
          >
            <T bold size={11} style={{ color: colors.gold }}>
              {t('T{n}', { n: game.turn })}
            </T>
            <Ionicons name="apps" size={18} color={colors.gold} />
          </Pressable>
        </View>
      </SafeAreaView>

      <Sheet open={menu} onClose={() => setMenu(false)} title={t('Turn {n}', { n: game.turn })}>
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn style={{ flex: 1 }} kind="ghost" icon="remove" label={t('Previous turn')} disabled={game.turn <= 1} onPress={() => setGame({ ...game, turn: game.turn - 1 })} />
            <Btn style={{ flex: 1 }} icon="arrow-forward" label={t('Next turn')} onPress={() => (setGame({ ...game, turn: game.turn + 1 }), tap())} />
          </View>
          <Btn kind="ghost" icon="shuffle" label={t('Who starts? (d20)')} onPress={chooseFirst} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn style={{ flex: 1 }} kind="ghost" small label={t('Roll d20')} onPress={() => roll('d20')} />
            <Btn style={{ flex: 1 }} kind="ghost" small label={t('Roll d6')} onPress={() => roll('d6')} />
            <Btn style={{ flex: 1 }} kind="ghost" small label={t('Flip a coin')} onPress={() => roll('coin')} />
          </View>
          <Btn icon="trophy" label={t('End the game')} onPress={() => (setMenu(false), setEnding(true))} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn
              style={{ flex: 1 }}
              kind="ghost"
              small
              icon="refresh"
              label={t('Restart')}
              onPress={() => (setMenu(false), setGame(newGame(game.players.map((p) => p.name), game.startLife)))}
            />
            <Btn style={{ flex: 1 }} kind="danger" small icon="exit-outline" label={t('New setup')} onPress={() => (setMenu(false), setGame(null))} />
          </View>
          <Btn kind="ghost" small icon="arrow-back" label={t('Leave (the game stays saved)')} onPress={() => (setMenu(false), router.canGoBack() ? router.back() : router.replace('/'))} />
        </View>
      </Sheet>

      {detail !== null ? <Counters game={game} i={detail} update={update} onClose={() => setDetail(null)} /> : null}
      {ending ? <EndGame game={game} onClose={() => setEnding(false)} onDone={() => setGame(null)} /> : null}
      {overlay ? <RollOverlay overlay={overlay} onClose={() => setOverlay(null)} /> : null}
    </View>
  )
}

/** Lugares: 2 jogadores frente a frente; 3 a 6 nas duas laterais (sentido horário) */
function layout(n: number): { kind: 'two' } | { kind: 'sides'; left: number[]; right: number[] } {
  if (n === 2) return { kind: 'two' }
  const leftCount = Math.ceil(n / 2)
  const left = Array.from({ length: leftCount }, (_, i) => i)
  const right = Array.from({ length: n - leftCount }, (_, i) => n - 1 - i)
  return { kind: 'sides', left, right }
}

function Panel({ p, rot, first, highlight, onLife, onMore }: { p: Player; rot: number; first: boolean; highlight: boolean; onLife: (by: number) => void; onMore: () => void }) {
  const t = useT()
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [delta, setDelta] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pulse = useRef(new Animated.Value(1)).current
  const swap = Math.abs(rot) === 90
  const iw = swap ? size.h : size.w
  const ih = swap ? size.w : size.h
  const out = isOut(p)
  const cmdTotal = p.cmd.reduce((a, b) => a + b, 0)

  const change = (by: number) => {
    onLife(by)
    setDelta((d) => d + by)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setDelta(0), 1400)
    pulse.setValue(by > 0 ? 1.08 : 0.94)
    Animated.spring(pulse, { toValue: 1, friction: 4, useNativeDriver: true }).start()
  }
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])

  const big = Math.min(iw * 0.3, ih * 0.42)
  return (
    <View
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={{
        flex: 1,
        margin: 3,
        borderRadius: 18,
        overflow: 'hidden',
        backgroundColor: p.color,
        borderWidth: highlight || first ? 3 : 0,
        borderColor: colors.gold,
        opacity: out ? 0.45 : 1,
      }}
    >
      {size.w > 0 ? (
        <View style={{ position: 'absolute', width: iw, height: ih, left: (size.w - iw) / 2, top: (size.h - ih) / 2, transform: [{ rotate: `${rot}deg` }] }}>
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row' }}>
            <Pressable style={{ flex: 1 }} onPress={() => change(-1)} onLongPress={() => change(-10)} accessibilityLabel={t('Lose life')} />
            <Pressable style={{ flex: 1 }} onPress={() => change(1)} onLongPress={() => change(10)} accessibilityLabel={t('Gain life')} />
          </View>
          <View pointerEvents="none" style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <T bold size={14} numberOfLines={1} style={{ color: 'rgba(255,255,255,0.85)', maxWidth: iw * 0.7 }}>
              {first ? '★ ' : ''}
              {p.name}
            </T>
            <Animated.Text style={{ fontSize: big, fontWeight: '800', color: '#fff', fontVariant: ['tabular-nums'], transform: [{ scale: pulse }] }}>
              {out && p.life > 0 ? '☠' : p.life}
            </Animated.Text>
            <View style={{ flexDirection: 'row', gap: 10, minHeight: 18 }}>
              {p.poison ? <Chip icon="skull-outline" n={p.poison} /> : null}
              {cmdTotal ? <Chip icon="shield-outline" n={cmdTotal} /> : null}
              {p.energy ? <Chip icon="flash-outline" n={p.energy} /> : null}
              {p.exp ? <Chip icon="star-outline" n={p.exp} /> : null}
              {p.tax ? <Chip icon="add-circle-outline" n={p.tax} /> : null}
            </View>
          </View>
          {delta ? (
            <View pointerEvents="none" style={{ position: 'absolute', top: ih * 0.12, alignSelf: 'center', paddingHorizontal: 10, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.35)' }}>
              <T bold size={18} style={{ color: delta > 0 ? '#86efac' : '#fca5a5' }}>
                {delta > 0 ? `+${delta}` : delta}
              </T>
            </View>
          ) : null}
          <Pressable onPress={onMore} hitSlop={10} accessibilityLabel={t('Counters')} style={{ position: 'absolute', bottom: 8, alignSelf: 'center', padding: 6 }}>
            <Ionicons name="ellipsis-horizontal-circle" size={26} color="rgba(255,255,255,0.75)" />
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

function Chip({ icon, n }: { icon: keyof typeof Ionicons.glyphMap; n: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      <Ionicons name={icon} size={14} color="#fff" />
      <T bold size={13} style={{ color: '#fff' }}>
        {n}
      </T>
    </View>
  )
}

function Counter({ label, value, onChange, color }: { label: string; value: number; onChange: (n: number) => void; color?: string }) {
  return (
    <View style={[s.row, { paddingVertical: 6 }]}>
      {color ? <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color }} /> : null}
      <T style={{ flex: 1 }} numberOfLines={1}>
        {label}
      </T>
      <Pressable onPress={() => (onChange(Math.max(0, value - 1)), tap())} style={counterBtn}>
        <Ionicons name="remove" size={20} color={colors.parchment} />
      </Pressable>
      <T bold size={18} style={{ width: 40, textAlign: 'center' }}>
        {value}
      </T>
      <Pressable onPress={() => (onChange(value + 1), tap())} style={counterBtn}>
        <Ionicons name="add" size={20} color={colors.parchment} />
      </Pressable>
    </View>
  )
}
const counterBtn = { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' } as const

/** Contadores de um jogador: dano de comandante por oponente (tira vida junto), veneno e os outros */
function Counters({ game, i, update, onClose }: { game: Game; i: number; update: (i: number, fn: (p: Player) => Player) => void; onClose: () => void }) {
  const t = useT()
  const p = game.players[i]
  const set = (patch: Partial<Player>) => update(i, (cur) => ({ ...cur, ...patch }))
  return (
    <Sheet open onClose={onClose} title={p.name}>
      <ScrollView style={{ maxHeight: 460 }}>
        <T bold style={{ marginBottom: 2 }}>
          {t('Commander damage taken')}
        </T>
        <T muted size={12}>
          {t('Changing it also changes the life. 21 from the same commander knocks the player out.')}
        </T>
        {game.players.map((o, j) =>
          j === i ? null : (
            <Counter
              key={j}
              color={o.color}
              label={t('From {name}', { name: o.name })}
              value={p.cmd[j]}
              onChange={(v) => update(i, (cur) => ({ ...cur, life: cur.life - (v - cur.cmd[j]), cmd: cur.cmd.map((d, k) => (k === j ? v : d)) }))}
            />
          ),
        )}
        <View style={{ height: 1, backgroundColor: colors.line, marginVertical: 8 }} />
        <Counter label={t('Poison (10 knocks out)')} value={p.poison} onChange={(v) => set({ poison: v })} />
        <Counter label={t('Commander tax')} value={p.tax} onChange={(v) => set({ tax: v })} />
        <Counter label={t('Energy')} value={p.energy} onChange={(v) => set({ energy: v })} />
        <Counter label={t('Experience')} value={p.exp} onChange={(v) => set({ exp: v })} />
        <Counter label={t('Life')} value={p.life} onChange={(v) => set({ life: v })} />
      </ScrollView>
    </Sheet>
  )
}

function RollOverlay({ overlay, onClose }: { overlay: NonNullable<Overlay>; onClose: () => void }) {
  const t = useT()
  const spin = useRef(new Animated.Value(0)).current
  const [shown, setShown] = useState(false)
  useEffect(() => {
    Animated.timing(spin, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => {
      setShown(true)
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    })
    const ticks = [0, 120, 260, 420, 600].map((ms) => setTimeout(() => tap(), ms))
    return () => ticks.forEach(clearTimeout)
  }, [spin])
  const label =
    overlay.kind === 'coin' ? (overlay.value ? t('Heads') : t('Tails')) : String(overlay.value)
  return (
    <Pressable onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.8)', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
      <Animated.View
        style={{
          width: 150,
          height: 150,
          borderRadius: overlay.kind === 'coin' ? 75 : 26,
          backgroundColor: overlay.kind === 'coin' ? colors.gold : colors.raised,
          borderWidth: 3,
          borderColor: colors.gold,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [
            { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', overlay.kind === 'coin' ? '0deg' : '1080deg'] }) },
            { scaleX: overlay.kind === 'coin' ? spin.interpolate({ inputRange: [0, 0.2, 0.4, 0.6, 0.8, 1], outputRange: [1, -1, 1, -1, 1, 1] }) : 1 },
            { scale: spin.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.6, 1.15, 1] }) },
          ],
        }}
      >
        <T bold size={overlay.kind === 'coin' ? 26 : 64} style={{ color: overlay.kind === 'coin' ? colors.ink : colors.gold }}>
          {shown ? label : overlay.kind === 'coin' ? '' : '?'}
        </T>
      </Animated.View>
      <T muted>{shown ? t('Tap to close') : ' '}</T>
    </Pressable>
  )
}

// ---- fim da partida ----------------------------------------------------------------------------

function EndGame({ game, onClose, onDone }: { game: Game; onClose: () => void; onDone: () => void }) {
  const t = useT()
  const { user } = useAuth()
  const alive = game.players.map((p, i) => (isOut(p) ? -1 : i)).filter((i) => i >= 0)
  const [winner, setWinner] = useState<number | null>(alive.length === 1 ? alive[0] : null)
  const [groupId, setGroupId] = useState<number | null>(null)
  const [seatUser, setSeatUser] = useState<(number | null)[]>(() => game.players.map(() => null))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const groups = useQuery({ queryKey: ['playgroups'], queryFn: api.playgroups, enabled: !!user })
  const detail = useQuery({ queryKey: ['playgroup', String(groupId)], queryFn: () => api.playgroup(String(groupId)), enabled: groupId !== null })

  // Liga cada lugar ao membro com o mesmo nome (o resto a pessoa escolhe)
  useEffect(() => {
    const members = detail.data?.members
    if (!members) return
    setSeatUser(game.players.map((p) => members.find((m) => m.username.toLowerCase() === p.name.trim().toLowerCase())?.id ?? null))
  }, [detail.data, game.players])

  const cycle = (seat: number, members: PlaygroupDetail['members']) => {
    const ids = [null, ...members.map((m) => m.id)]
    setSeatUser((cur) => cur.map((u, i) => (i === seat ? ids[(ids.indexOf(u) + 1) % ids.length] : u)))
    void Haptics.selectionAsync().catch(() => {})
  }
  const record = async () => {
    if (groupId === null || winner === null) return
    setBusy(true)
    setError('')
    try {
      await api.recordGame(
        groupId,
        game.players.map((_, i) => ({ user: seatUser[i] as number, won: i === winner })),
        game.turn,
      )
      setSaved(true)
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    } catch (e) {
      const code = e instanceof Error ? e.message : ''
      setError(
        code === 'bad_players'
          ? t('Each seat must be a different member of the group, and you must be one of them.')
          : code === 'too_many_games'
            ? t('This group already recorded many games today. Try again tomorrow.')
            : groupError(t, e),
      )
    } finally {
      setBusy(false)
    }
  }

  const members = detail.data?.members ?? []
  const nameOf = (id: number | null) => members.find((m) => m.id === id)?.username ?? t('Choose')
  const complete = seatUser.every((u) => u !== null) && new Set(seatUser).size === seatUser.length

  return (
    <Sheet open onClose={onClose} title={t('Who won?')} full>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 20 }}>
        <View style={{ gap: 8 }}>
          {game.players.map((p, i) => (
            <Pressable
              key={i}
              onPress={() => setWinner(i)}
              style={[s.card, s.row, { borderColor: winner === i ? colors.gold : colors.line, backgroundColor: winner === i ? 'rgba(236,185,63,0.12)' : colors.surface }]}
            >
              <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: p.color }} />
              <T bold style={{ flex: 1 }}>
                {p.name}
              </T>
              <T muted>{isOut(p) ? '☠' : p.life}</T>
              {winner === i ? <Ionicons name="trophy" size={20} color={colors.gold} /> : null}
            </Pressable>
          ))}
        </View>
        <T muted size={13}>
          {t('{n} turns', { n: game.turn })}
        </T>

        {saved ? (
          <View style={[s.card, { borderColor: colors.green, gap: 4 }]}>
            <T bold>{t('Recorded in the group!')}</T>
            <T muted size={13}>
              {t('It counts in the group’s ranking only (not in the site ranking or rating).')}
            </T>
          </View>
        ) : user && winner !== null && groups.data?.length ? (
          <View style={{ gap: 10 }}>
            <T bold>{t('Record in a playgroup (optional)')}</T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {groups.data.map((g) => (
                <Pressable
                  key={g.id}
                  onPress={() => setGroupId(g.id)}
                  style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: groupId === g.id ? colors.gold : colors.line }}
                >
                  <T style={groupId === g.id ? { color: colors.gold } : undefined}>{g.name}</T>
                </Pressable>
              ))}
            </View>
            {groupId !== null && detail.data ? (
              <View style={{ gap: 6 }}>
                <T muted size={13}>
                  {t('Who was in each seat? Tap to change.')}
                </T>
                {game.players.map((p, i) => (
                  <View key={i} style={s.row}>
                    <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: p.color }} />
                    <T style={{ flex: 1 }} numberOfLines={1}>
                      {p.name}
                    </T>
                    <Pressable onPress={() => cycle(i, members)} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.raised, minWidth: 120, alignItems: 'center' }}>
                      <T style={{ color: seatUser[i] === null ? colors.muted : colors.parchment }}>{nameOf(seatUser[i])}</T>
                    </Pressable>
                  </View>
                ))}
                {error ? <ErrorBox text={error} /> : null}
                <Btn icon="cloud-upload-outline" label={t('Record the result')} busy={busy} disabled={!complete} onPress={() => void record()} />
              </View>
            ) : null}
          </View>
        ) : null}

        <Btn kind={saved ? 'primary' : 'ghost'} icon="checkmark" label={t('Finish and start over')} disabled={winner === null && !saved} onPress={onDone} />
        <Btn kind="ghost" small label={t('Back to the game')} onPress={onClose} />
      </ScrollView>
    </Sheet>
  )
}
