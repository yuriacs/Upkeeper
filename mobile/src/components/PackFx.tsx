/*
 * Efeitos do abrir boosters (Animated do próprio React Native, com o driver nativo): pacote que
 * respira e rasga, carta que vira, explosão de partículas, raios atrás da mítica, brilho de foil.
 */
import { useEffect, useMemo, useRef } from 'react'
import { Animated, Easing, StyleSheet, View } from 'react-native'
import type { PackCard } from '@site/packs'

export const RARITY_COLOR = { common: '#b9b6ad', uncommon: '#c9d6e3', rare: '#ecb93f', mythic: '#f0702e' } as const
export const FOIL_COLORS = ['#7dd3fc', '#c4b5fd', '#f9a8d4', '#fde68a', '#86efac']

/** Cor do efeito da carta: mítica laranja, rara dourada, foil azul, arte especial roxa */
export function hitColor(c: PackCard): string {
  if (c.rarity === 'mythic') return RARITY_COLOR.mythic
  if (c.rarity === 'rare') return RARITY_COLOR.rare
  if (c.foil) return '#7dd3fc'
  if (c.special || c.back) return '#c4b5fd'
  return RARITY_COLOR[c.rarity]
}

/** Partículas saindo do centro (uma vez, quando `fire` muda) */
export function Burst({ fire, color, count = 18, radius = 170 }: { fire: number; color: string; count?: number; radius?: number }) {
  const p = useRef(new Animated.Value(0)).current
  const dots = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4
        const dist = radius * (0.55 + Math.random() * 0.6)
        return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist, size: 5 + Math.random() * 8, tint: Math.random() < 0.35 ? '#fff7d6' : color }
      }),
    // Partículas novas a cada explosão
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fire, color, count, radius],
  )
  useEffect(() => {
    if (!fire) return
    p.setValue(0)
    Animated.timing(p, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
  }, [fire, p])
  if (!fire) return null
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={styles.center}>
        {dots.map((d, i) => (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              width: d.size,
              height: d.size,
              borderRadius: d.size / 2,
              backgroundColor: d.tint,
              opacity: p.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 0] }),
              transform: [
                { translateX: p.interpolate({ inputRange: [0, 1], outputRange: [0, d.x] }) },
                { translateY: p.interpolate({ inputRange: [0, 1], outputRange: [0, d.y + 40] }) },
                { scale: p.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.3, 1.2, 0.4] }) },
              ],
            }}
          />
        ))}
      </View>
    </View>
  )
}

/** Raios girando atrás da carta (míticas e raras) */
export function Rays({ color, size, strong }: { color: string; size: number; strong?: boolean }) {
  const spin = useRef(new Animated.Value(0)).current
  const fade = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 500, useNativeDriver: true }).start()
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: strong ? 6000 : 9000, easing: Easing.linear, useNativeDriver: true }))
    loop.start()
    return () => loop.stop()
  }, [spin, fade, strong])
  const rays = strong ? 14 : 10
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        width: size,
        height: size,
        opacity: fade.interpolate({ inputRange: [0, 1], outputRange: [0, strong ? 0.55 : 0.35] }),
        transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
      }}
    >
      {Array.from({ length: rays }, (_, i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            left: size / 2 - (strong ? 14 : 10),
            top: 0,
            width: strong ? 28 : 20,
            height: size / 2,
            backgroundColor: color,
            borderRadius: 14,
            opacity: i % 2 ? 0.5 : 1,
            transform: [{ translateY: size / 4 }, { rotate: `${(360 / rays) * i}deg` }, { translateY: -size / 4 }],
          }}
        />
      ))}
    </Animated.View>
  )
}

/** Faixas coloridas que passam por cima da carta foil, sem parar */
export function FoilSheen({ width, height }: { width: number; height: number }) {
  const x = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(x, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.delay(500),
        Animated.timing(x, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [x])
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden', borderRadius: width * 0.045 }]}>
      <Animated.View
        style={{
          position: 'absolute',
          top: -height * 0.25,
          height: height * 1.5,
          flexDirection: 'row',
          opacity: 0.32,
          transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-width * 1.2, width * 1.2] }) }, { rotate: '20deg' }],
        }}
      >
        {FOIL_COLORS.map((c) => (
          <View key={c} style={{ width: width * 0.11, backgroundColor: c }} />
        ))}
      </Animated.View>
    </View>
  )
}

/** Clarão na tela toda (mítica) */
export function Flash({ fire }: { fire: number }) {
  const o = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!fire) return
    o.setValue(0.75)
    Animated.timing(o, { toValue: 0, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true }).start()
  }, [fire, o])
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#fff6dd', opacity: o }]} />
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})
