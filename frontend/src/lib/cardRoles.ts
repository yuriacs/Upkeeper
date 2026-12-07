/*
 * Função das cartas (ramp, compra, remoção...) vinda do backend, guardada por carta nesta aba. O
 * deckbuilder pedia a lista inteira (até 300 cartas) a cada carta adicionada, e cada pedido
 * consultava o banco; agora só as cartas que ainda não foram consultadas vão ao servidor.
 */
import { api } from './api'

export type RoleCard = { oracle_id: string; name: string }

/** Máximo de cartas por pedido (o mesmo limite do backend) */
const BATCH = 300

const known = new Map<string, string[]>()
const inflight = new Map<string, Promise<void>>()

/** Busca as funções das cartas que faltam e devolve as de todas as pedidas */
export async function cardRoles(cards: RoleCard[]): Promise<Record<string, string[]>> {
  const missing = cards.filter((c) => !known.has(c.oracle_id) && !inflight.has(c.oracle_id))
  for (let i = 0; i < missing.length; i += BATCH) {
    const batch = missing.slice(i, i + BATCH)
    const done = api
      .cardRoles(batch)
      .then((r) => {
        for (const c of batch) known.set(c.oracle_id, r.roles[c.oracle_id] ?? [])
      })
      .finally(() => {
        for (const c of batch) inflight.delete(c.oracle_id)
      })
    for (const c of batch) inflight.set(c.oracle_id, done)
  }
  await Promise.all(new Set(cards.map((c) => inflight.get(c.oracle_id)).filter(Boolean)))
  return Object.fromEntries(cards.map((c) => [c.oracle_id, known.get(c.oracle_id) ?? []]))
}
