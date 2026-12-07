/*
 * O reconhecimento de uma carta, em duas partes:
 *  1. readCard: o OCR lê o nome (faixa do topo; se não der, uma área maior) e a linha de edição do
 *     rodapé ("CMM • EN", "0410"), e o nome lido é procurado entre todos os nomes de carta.
 *  2. identify: com o nome, acha a edição exata no Scryfall pela coleção e número lidos (ou a
 *     travada pela pessoa; sem nada disso, a mais recente). Sem nome em inglês, tenta a carta pela
 *     edição+número ou pelo nome impresso em português daquela coleção.
 * Funciona para cartas com a moldura de 2015 em diante (edição e número no rodapé); nas antigas só o
 * nome é lido, e a edição fica para escolher na lista.
 */
import { band } from './frame'
import { confidence, loadNames, matchText } from './names'
import { BLOCK, readText, SPARSE } from './ocr'
import { parseInfo, type Reading } from './identify'

export * from './identify'

/** OCR de uma carta (o recorte do guia, de pé). Não usa a internet depois do 1º carregamento. */
export async function readCard(card: HTMLCanvasElement): Promise<Reading> {
  const names = await loadNames()
  // Faixa do nome: a carta encaixada no guia tem o nome entre 2% e 14% da altura; à direita fica o custo
  let title = await readText(band(card, 0.035, 0.02, 0.82, 0.14, 150), BLOCK)
  let name = matchText(names, title)
  if (!confidence(name)) {
    // Carta menor que o guia ou deslocada: uma área maior, procurando texto solto
    const wide = await readText(band(card, 0.02, 0, 0.98, 0.2, 260), SPARSE)
    const other = matchText(names, wide)
    if (other && (!name || other.score > name.score)) name = other
    title = `${title}\n${wide}`
  }
  const info = parseInfo(await readText(band(card, 0.02, 0.905, 0.55, 0.995, 220), BLOCK))
  return { name, level: confidence(name), info, title }
}
