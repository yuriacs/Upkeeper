/*
 * Consulta rápida de uma carta (pela busca ou pela câmera): imagem, texto, legalidade no Commander,
 * preço, as regras oficiais (rulings) e quantas cópias a pessoa tem na coleção.
 * Os dados vêm do Scryfall direto no aparelho; a coleção, do servidor do Upkeeper.
 */
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import * as WebBrowser from 'expo-web-browser'
import { Stack, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { fetchRulings } from '@site/rulings'
import { Btn, ErrorBox, Loading, s, T } from '@/components/ui'
import { Section } from '@/components/social'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useLang, useT } from '@/lib/i18n'
import { colors, usd } from '@/lib/theme'

type Face = { name: string; mana_cost?: string; type_line?: string; oracle_text?: string; power?: string; toughness?: string; loyalty?: string; image_uris?: { normal?: string } }
type ScryCard = Face & {
  id: string
  card_faces?: Face[]
  legalities?: Record<string, string>
  prices?: { usd?: string | null; usd_foil?: string | null; eur?: string | null }
  set_name?: string
  scryfall_uri?: string
  edhrec_rank?: number
  game_changer?: boolean
}

async function fetchCard(name: string): Promise<ScryCard | null> {
  const r = await fetch(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}`, { headers: { Accept: 'application/json' } })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(`Scryfall ${r.status}`)
  return r.json()
}

const LEGAL: Record<string, { label: string; color: string }> = {
  legal: { label: 'Legal in Commander', color: '#4ade80' },
  banned: { label: 'Banned in Commander', color: '#f87171' },
  not_legal: { label: 'Not legal in Commander', color: '#f87171' },
  restricted: { label: 'Restricted', color: '#fbbf24' },
}

export default function CardScreen() {
  const t = useT()
  const lang = useLang()
  const { user } = useAuth()
  const { width } = useWindowDimensions()
  const { name = '' } = useLocalSearchParams<{ name: string }>()
  const [face, setFace] = useState(0)
  const card = useQuery({ queryKey: ['scry-card', name], queryFn: () => fetchCard(name), staleTime: 60 * 60_000 })
  const rulings = useQuery({ queryKey: ['rulings', name], queryFn: () => fetchRulings(name), staleTime: 60 * 60_000 })
  const owned = useQuery({
    queryKey: ['collection', { q: name, lookup: true }],
    queryFn: () => api.myCollection({ q: name.split(' // ')[0] }),
    enabled: !!user,
  })

  if (card.isPending) return <Loading />
  if (card.isError || !card.data)
    return (
      <View style={{ padding: 16 }}>
        <Stack.Screen options={{ title: name }} />
        <ErrorBox text={card.isError ? t('No connection to Scryfall. Check your internet.') : t('Card not found.')} onRetry={card.isError ? () => void card.refetch() : undefined} />
      </View>
    )
  const c = card.data
  const faces: Face[] = c.card_faces?.length ? c.card_faces : [c]
  const images = faces.map((f) => f.image_uris?.normal).filter(Boolean) as string[]
  const image = images[face] ?? c.image_uris?.normal ?? images[0]
  const legal = LEGAL[c.legalities?.commander ?? 'not_legal'] ?? LEGAL.not_legal
  const copies = (owned.data?.results ?? [])
    .filter((e) => e.name.toLowerCase() === c.name.toLowerCase())
    .reduce((n, e) => n + e.quantity, 0)
  const w = Math.min(width - 32, 360)

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
      <Stack.Screen options={{ title: c.name }} />
      {image ? (
        <Pressable onPress={() => images.length > 1 && setFace((f) => (f + 1) % images.length)} style={{ alignSelf: 'center' }}>
          <Image source={{ uri: image }} style={{ width: w, height: w * 1.396, borderRadius: w * 0.045 }} contentFit="cover" transition={120} />
          {images.length > 1 ? (
            <View style={[s.row, { position: 'absolute', bottom: 10, right: 10, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.7)', gap: 6 }]}>
              <Ionicons name="sync" size={16} color={colors.gold} />
              <T size={13}>{t('Turn over')}</T>
            </View>
          ) : null}
        </Pressable>
      ) : null}

      <View style={[s.row, { flexWrap: 'wrap', gap: 8 }]}>
        <Badge text={t(legal.label)} color={legal.color} />
        {c.game_changer ? <Badge text={t('Game Changer')} color="#fbbf24" /> : null}
        {c.edhrec_rank ? <Badge text={t('EDHREC #{n}', { n: c.edhrec_rank })} color={colors.muted} /> : null}
      </View>

      <View style={[s.card, s.row, { justifyContent: 'space-around' }]}>
        <Price label={t('Normal')} value={c.prices?.usd ? usd(Number(c.prices.usd), lang) : '—'} />
        <Price label="Foil" value={c.prices?.usd_foil ? usd(Number(c.prices.usd_foil), lang) : '—'} />
        {user ? <Price label={t('In your collection')} value={owned.isPending ? '…' : String(copies)} /> : null}
      </View>

      {faces.map((f, i) => (
        <View key={i} style={[s.card, { gap: 6 }]}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <T bold style={{ flex: 1 }}>
              {f.name}
            </T>
            {f.mana_cost ? <T muted>{f.mana_cost.replace(/[{}]/g, '')}</T> : null}
          </View>
          {f.type_line ? (
            <T muted size={13}>
              {f.type_line}
            </T>
          ) : null}
          {f.oracle_text ? (
            <T selectable style={{ lineHeight: 21 }}>
              {f.oracle_text}
            </T>
          ) : null}
          {f.power != null ? <T bold>{`${f.power}/${f.toughness}`}</T> : f.loyalty ? <T bold>{t('Loyalty {n}', { n: f.loyalty })}</T> : null}
        </View>
      ))}

      <Section title={t('Rulings')}>
        {rulings.isPending ? (
          <Loading />
        ) : rulings.isError ? (
          <ErrorBox text={t('Could not load the rulings.')} onRetry={() => void rulings.refetch()} />
        ) : rulings.data.length === 0 ? (
          <T muted>{t('No official rulings for this card.')}</T>
        ) : (
          rulings.data.map((r, i) => (
            <View key={i} style={[s.card, { gap: 4 }]}>
              <T muted size={11}>
                {r.date} · {r.source === 'wotc' ? 'Wizards of the Coast' : 'Scryfall'}
              </T>
              <T selectable size={14} style={{ lineHeight: 20 }}>
                {r.text}
              </T>
            </View>
          ))
        )}
      </Section>

      {c.scryfall_uri ? <Btn kind="ghost" small icon="open-outline" label={t('See on Scryfall')} onPress={() => void WebBrowser.openBrowserAsync(c.scryfall_uri!)} /> : null}
      <T muted size={11}>
        {t('Card data and rulings from Scryfall. The rulings are in English.')}
      </T>
    </ScrollView>
  )
}

function Badge({ text, color }: { text: string; color: string }) {
  return (
    <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: color }}>
      <T bold size={12} style={{ color }}>
        {text}
      </T>
    </View>
  )
}

function Price({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <T bold size={17} style={{ color: colors.gold }}>
        {value}
      </T>
      <T muted size={12}>
        {label}
      </T>
    </View>
  )
}
