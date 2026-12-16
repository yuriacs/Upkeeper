/*
 * Ícones próprios no mesmo estilo dos do lucide (traço de 2 px, 24×24), para o que o pacote não tem.
 */
import { createLucideIcon } from 'lucide-react'

/** Lápide: o cemitério (a lixeira dava a ideia de apagar a carta) */
export const Tombstone = createLucideIcon('tombstone', [
  ['path', { d: 'M6 20V10a6 6 0 0 1 12 0v10', key: 'stone' }],
  ['path', { d: 'M3 20h18', key: 'ground' }],
  ['path', { d: 'M12 7.5v7', key: 'cross-v' }],
  ['path', { d: 'M9.5 10h5', key: 'cross-h' }],
])

// Um dado com a linha do topo (ou do fundo): manda para o grimório em ordem aleatória
const randomIcon = (name: string, y: number, line: number) =>
  createLucideIcon(name, [
    ['rect', { x: '5', y: String(y), width: '14', height: '14', rx: '2', key: 'die' }],
    ['path', { d: `M9.5 ${y + 4.5}h.01`, key: 'dot1' }],
    ['path', { d: `M14.5 ${y + 9.5}h.01`, key: 'dot2' }],
    ['path', { d: `M4 ${line}h16`, key: 'line' }],
  ])
export const RandomTop = randomIcon('random-top', 7, 3)
export const RandomBottom = randomIcon('random-bottom', 3, 21)

/** Três cartas em leque: a mão num arco */
export const FanIcon = createLucideIcon('hand-fan', [
  ['rect', { x: '8.5', y: '4', width: '7', height: '11', rx: '1.2', key: 'mid' }],
  ['path', { d: 'M8.5 6.2 4 7.6a1 1 0 0 0-.6 1.3l3 8.6a1 1 0 0 0 1.3.6l2.3-.8', key: 'left' }],
  ['path', { d: 'm15.5 6.2 4.5 1.4a1 1 0 0 1 .6 1.3l-3 8.6a1 1 0 0 1-1.3.6l-2.3-.8', key: 'right' }],
])
