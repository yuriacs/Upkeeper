import { account } from './pt/account'
import { content } from './pt/content'
import { cube } from './pt/cube'
import { deck } from './pt/deck'
import { packs } from './pt/packs'
import { prerelease } from './pt/prerelease'
import { room } from './pt/room'
import { shell } from './pt/shell'
import { tableShared } from './pt/tableShared'
import { playgroup } from './pt/playgroup'
import { tournament } from './pt/tournament'

/**
 * Português: texto em inglês → tradução. Dividido por área do site. O da mesa virtual (pt/table.ts,
 * o maior) não vem no pacote principal: entra com a página da mesa (i18n/ptTable.ts, via addPt).
 */
export const pt: Record<string, string> = { ...cube, ...shell, ...room, ...deck, ...account, ...content, ...tableShared, ...tournament, ...playgroup, ...packs, ...prerelease }

/** Junta as traduções de uma parte do site que carrega depois (a mesa virtual) */
export function addPt(dict: Record<string, string>) {
  Object.assign(pt, dict)
}
