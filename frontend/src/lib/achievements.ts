/*
 * Conquistas: nome, como ganhar e ícone de cada uma (o servidor diz quais a conta já tem e o
 * progresso). Usado no perfil público, no registro da mesa e no aviso de conquista nova.
 * As regras ficam no backend (achievements/catalog.py e accounts/profile.py).
 */
import {
  Award,
  BookX,
  Coffee,
  Crown,
  Dices,
  DoorOpen,
  Eye,
  Flame,
  Gem,
  Hammer,
  HandCoins,
  HeartPulse,
  Hourglass,
  Layers,
  Library,
  Map as MapIcon,
  Medal,
  Palette,
  Rabbit,
  Rainbow,
  RefreshCcw,
  Shuffle,
  Skull,
  Sparkles,
  Sunrise,
  Swords,
  Theater,
  Trophy,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { ACHIEVEMENT_TEXT, type AchievementText } from './achievementText'
import type { AchievementKey } from './types'

export { achievementName } from './achievementText'

export type AchievementInfo = AchievementText & { icon: LucideIcon }

const ICONS: Record<AchievementKey, LucideIcon> = {
  first_game: Swords,
  regular: Flame,
  veteran: Medal,
  first_win: Trophy,
  champion: Crown,
  legend: Award,
  deckbuilders_pride: Hammer,
  shuffle_up: Shuffle,
  architect: Gem,
  collector: Library,
  explorer: MapIcon,
  social: Users,
  first_upkeep: DoorOpen,
  mulligan_survivor: RefreshCcw,
  counter_hoarder: Layers,
  snake_eyes: Dices,
  marathon: Hourglass,
  speedrun: Zap,
  comeback_kid: HeartPulse,
  color_pie: Palette,
  wubrg: Rainbow,
  not_my_deck: HandCoins,
  stolen_thunder: Skull,
  playgroup: Coffee,
  open_table: Sparkles,
  host: Theater,
  upkeeper: Sunrise,
  timmy: Rabbit,
  library_empty: BookX,
  voyeur: Eye,
}

export const ACHIEVEMENTS = Object.fromEntries(
  (Object.keys(ACHIEVEMENT_TEXT) as AchievementKey[]).map((k) => [k, { ...ACHIEVEMENT_TEXT[k], icon: ICONS[k] }]),
) as Record<AchievementKey, AchievementInfo>
