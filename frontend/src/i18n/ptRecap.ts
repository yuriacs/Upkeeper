/*
 * Traduções da retrospectiva do ano (pt/recap.ts): vêm junto com a página /recap, não no pacote
 * principal que todo visitante baixa (como as da mesa virtual, em ptTable.ts).
 */
import { addPt } from './pt'
import { recap } from './pt/recap'

addPt(recap)
