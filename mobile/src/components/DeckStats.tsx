/*
 * Números do deck no editor: curva de mana (calculada no aparelho) e, ao tocar em "Analisar",
 * o bracket e o nível de poder do servidor (o mesmo /api/deck-estimate/ do deckbuilder do site),
 * com as funções das cartas (ramp, compra, remoção...). Exportar manda a lista como texto.
 */
import { Ionicons } from '@expo/vector-icons'
import { useMutation } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Pressable, Share, View } from 'react-native'
import { CATEGORIES } from '@site/analysis'
import { BRACKET_NAMES } from '@site/brackets'
import { toDecklist, type BuilderCard, type BuilderDeck } from '@site/deckbuilder'
import { Btn, ErrorBox, s, T } from '@/components/ui'
import { api } from '@/lib/api'
import { useLang, useT } from '@/lib/i18n'
import { colors } from '@/lib/theme'

const isLand = (c: BuilderCard) => /\bLand\b/.test(c.typeLine.split(' // ')[0])

export default function DeckStats({ deck }: { deck: BuilderDeck }) {
  const t = useT()
  const lang = useLang()
  const [open, setOpen] = useState(false)
  const entries = useMemo(
    () => [...deck.commanders.map((c) => ({ c, qty: 1, commander: true })), ...deck.cards.map((e) => ({ c: e.card, qty: e.qty, commander: false }))],
    [deck.commanders, deck.cards],
  )
  const spells = entries.filter((e) => !isLand(e.c) && !e.commander)
  const lands = entries.filter((e) => isLand(e.c)).reduce((n, e) => n + e.qty, 0)
  const curve = Array.from({ length: 8 }, (_, i) => spells.filter((e) => Math.min(Math.floor(e.c.cmc), 7) === i).reduce((n, e) => n + e.qty, 0))
  const spellCount = spells.reduce((n, e) => n + e.qty, 0)
  const avg = spellCount ? spells.reduce((n, e) => n + e.c.cmc * e.qty, 0) / spellCount : 0
  const peak = Math.max(1, ...curve)

  const estimate = useMutation({
    mutationFn: () =>
      api.deckEstimate(
        entries.map(({ c, qty, commander }) => ({ name: c.name, oracle_id: c.oracleId || null, qty, cmc: c.cmc, land: isLand(c), commander })),
      ),
  })
  const share = () =>
    void Share.share({ message: `${deck.name.trim() || deck.commanders.map((c) => c.name).join(' & ')}\n\n${toDecklist(deck)}` })

  if (!entries.length) return null
  const data = estimate.data
  return (
    <View style={[s.card, { gap: 12 }]}>
      <Pressable onPress={() => setOpen(!open)} style={[s.row, { justifyContent: 'space-between' }]}>
        <T bold>{t('Deck numbers')}</T>
        <View style={[s.row, { gap: 6 }]}>
          <T muted size={13}>
            {t('{n} lands · average {cmc}', { n: lands, cmc: avg.toFixed(2).replace('.', lang === 'pt' ? ',' : '.') })}
          </T>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
        </View>
      </Pressable>
      {open ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 110 }}>
            {curve.map((n, i) => (
              <View key={i} style={{ flex: 1, alignItems: 'center', gap: 3 }}>
                <T muted size={11}>
                  {n || ''}
                </T>
                <View style={{ width: '100%', height: Math.max(2, (n / peak) * 70), borderRadius: 4, backgroundColor: colors.gold, opacity: n ? 1 : 0.25 }} />
                <T muted size={11}>
                  {i === 7 ? '7+' : i}
                </T>
              </View>
            ))}
          </View>
          <T muted size={12} style={{ textAlign: 'center' }}>
            {t('Mana curve (spells, without the commander)')}
          </T>

          {data ? (
            <View style={{ gap: 10 }}>
              <View style={[s.row, { justifyContent: 'space-around' }]}>
                <View style={{ alignItems: 'center' }}>
                  <T bold size={22} style={{ color: colors.gold }}>
                    {data.bracket ?? '—'}
                  </T>
                  <T muted size={12}>
                    {data.bracket ? t(BRACKET_NAMES[data.bracket] ?? '') : t('Bracket')}
                  </T>
                </View>
                <View style={{ alignItems: 'center' }}>
                  <T bold size={22} style={{ color: colors.gold }}>
                    {data.analysis.power.toFixed(1).replace('.', lang === 'pt' ? ',' : '.')}
                  </T>
                  <T muted size={12}>
                    {t('Power (1 to 10)')}
                  </T>
                </View>
              </View>
              {data.bracket_details.game_changers?.length ? (
                <T size={13}>
                  <T bold size={13}>
                    {t('Game Changers')}:
                  </T>{' '}
                  {data.bracket_details.game_changers.join(', ')}
                </T>
              ) : null}
              {data.bracket_details.two_card_combos?.length ? (
                <T size={13}>
                  <T bold size={13}>
                    {t('Two-card combos')}:
                  </T>{' '}
                  {data.bracket_details.two_card_combos.map((c) => c.join(' + ')).join('; ')}
                </T>
              ) : null}
              <View style={{ gap: 4 }}>
                {CATEGORIES.map((c) => {
                  const n = data.analysis.categories[c.key]?.count ?? 0
                  const low = c.typical && n < c.typical[0]
                  return (
                    <View key={c.key} style={s.row}>
                      <T style={{ flex: 1 }} size={14}>
                        {t(c.label)}
                      </T>
                      <T bold style={{ color: low ? colors.ember : colors.parchment }}>
                        {n}
                      </T>
                      <T muted size={11} style={{ width: 54, textAlign: 'right' }}>
                        {c.typical ? (c.typical[1] ? `${c.typical[0]}–${c.typical[1]}` : `${c.typical[0]}+`) : ''}
                      </T>
                    </View>
                  )
                })}
              </View>
            </View>
          ) : null}
          {estimate.isError ? <ErrorBox text={estimate.error.message} /> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn small style={{ flex: 1 }} icon="analytics-outline" label={data ? t('Analyze again') : t('Analyze bracket and power')} busy={estimate.isPending} onPress={() => estimate.mutate()} />
            <Btn small kind="ghost" style={{ flex: 1 }} icon="share-outline" label={t('Export list')} onPress={share} />
          </View>
        </>
      ) : null}
    </View>
  )
}
