import type { TableAction } from '../hooks/useTableSocket'

/**
 * "Organizar o campo" (tecla A) seguindo a grade escolhida nas configurações. O servidor organiza e
 * guarda frações do campo; as medidas da grade só existem na tela, então o seu campo (Board) deixa
 * aqui as dele e a ação vai com elas. Sem grade: as fileiras de sempre.
 */
export type ArrangeGrid = {
  /** 1 pequena, 2 média, 3 grande */
  size: 1 | 2 | 3
  /** Quantos quadrados a carta pode andar na largura e na altura */
  cols: number
  rows: number
  /** Quadro do comandante: até onde ele vai, em quadrados (largura e altura) */
  left: number
  top: number
}

let current: ArrangeGrid | null = null

export const setArrangeGrid = (grid: ArrangeGrid | null) => {
  current = grid
}

export const arrangeAction = (): TableAction => (current ? { type: 'arrange', grid: current } : { type: 'arrange' })
