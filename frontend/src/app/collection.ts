/* Coleção no app: o que muda junto quando ela muda, e o ✓ de "você tem" */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { api } from '../lib/api'

/** A coleção mudou: a lista e os nomes (para o ✓) precisam ser buscados de novo */
export function useRefreshCollection() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['me', 'collection'] })
    void qc.invalidateQueries({ queryKey: ['me', 'collection-names'] })
  }
}

/** Nomes das cartas da coleção (minúsculos) */
export function useOwnedNames() {
  const names = useQuery({ queryKey: ['me', 'collection-names'], queryFn: api.collectionNames, staleTime: 60_000 })
  const list = names.data?.names
  return useMemo(() => new Set((list ?? []).map((n) => n.toLowerCase())), [list])
}

/** Você tem a carta? (pelo nome; nas de duas faces vale também só o da frente) */
export const owns = (owned: Set<string>, name: string) => owned.has(name.toLowerCase()) || owned.has(name.split(' // ')[0].toLowerCase())
