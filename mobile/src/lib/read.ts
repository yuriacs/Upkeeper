/*
 * Leitura da foto pelo ML Kit (o leitor de texto do Google, no próprio aparelho: a foto não sai do
 * celular). O ML Kit devolve as linhas com a posição; aqui elas viram a mesma "leitura" do scanner
 * do site (@site/scan/identify): o nome (linhas do topo da carta) e a linha de edição do rodapé
 * ("CMM • EN", "0081"). A identificação da edição é a do site.
 */
import TextRecognition, { type TextLine } from '@react-native-ml-kit/text-recognition'
import { parseInfo, type Reading } from '@site/scan/identify'
import { confidence, matchLine, type NameMatch } from '@site/scan/names'
import { loadNames } from './names'

/** Retângulo na foto (pixels) */
export type Box = { x: number; y: number; w: number; h: number }

type Placed = { text: string; cx: number; cy: number; x: number; y: number; w: number; h: number }

const place = (l: TextLine): Placed | null =>
  l.frame && l.text.trim()
    ? {
        text: l.text,
        x: l.frame.left,
        y: l.frame.top,
        w: l.frame.width,
        h: l.frame.height,
        cx: l.frame.left + l.frame.width / 2,
        cy: l.frame.top + l.frame.height / 2,
      }
    : null

/**
 * Lê a foto. `guide` é a moldura da tela já na escala da foto: linhas fora dela (a mesa, outra
 * carta do lado) não contam. Sem texto nenhum, devolve null.
 */
export async function readPhoto(uri: string, guide: Box | null): Promise<Reading | null> {
  const [names, result] = await Promise.all([loadNames(), TextRecognition.recognize(uri)])
  let lines = result.blocks.flatMap((b) => b.lines).map(place).filter((l): l is Placed => !!l)
  if (guide) {
    // Uma folga de 8% para a carta um pouco maior que a moldura
    const mx = guide.w * 0.08
    const my = guide.h * 0.08
    const inside = lines.filter((l) => l.cx >= guide.x - mx && l.cx <= guide.x + guide.w + mx && l.cy >= guide.y - my && l.cy <= guide.y + guide.h + my)
    if (inside.length) lines = inside
  }
  if (!lines.length) return null

  // A área do texto da carta: do nome (em cima) à linha de edição (embaixo)
  const top = Math.min(...lines.map((l) => l.y))
  const bottom = Math.max(...lines.map((l) => l.y + l.h))
  const left = Math.min(...lines.map((l) => l.x))
  const right = Math.max(...lines.map((l) => l.x + l.w))
  const height = Math.max(1, bottom - top)
  const width = Math.max(1, right - left)
  const byY = [...lines].sort((a, b) => a.cy - b.cy)

  // Nome: as linhas do topo (o custo de mana à direita sai como lixo nas pontas, que a busca tolera)
  const best = (pool: Placed[]) => {
    let out: NameMatch | null = null
    for (const l of pool) {
      const m = matchLine(names, l.text)
      if (m && (!out || m.score > out.score)) out = m
    }
    return out
  }
  const titleLines = byY.filter((l) => l.cy <= top + height * 0.14)
  let name = best(titleLines)
  if (!confidence(name)) {
    const other = best(byY.filter((l) => l.cy <= top + height * 0.3))
    if (other && (!name || other.score > name.score)) name = other
  }

  // Rodapé: as linhas de baixo, do lado esquerdo (número, raridade, edição e idioma)
  const footer = byY.filter((l) => l.cy >= top + height * 0.86 && l.cx <= left + width * 0.65)
  const info = parseInfo(footer.map((l) => l.text).join('\n'))
  // Sem o código da edição, os números lidos podem ser do texto da carta ("compre 2 cartas")
  if (!info.set) info.numbers = []

  return {
    name,
    level: confidence(name),
    info,
    title: byY
      .filter((l) => l.cy <= top + height * 0.3)
      .map((l) => l.text)
      .join('\n'),
  }
}
