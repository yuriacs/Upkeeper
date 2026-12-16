/*
 * Símbolos próprios: emoji + nome que a pessoa inventa para marcar cartas. A lista fica na conta
 * (vale em qualquer computador). Na carta o símbolo vai inteiro, como "c:🔥:Queimando", então todos na
 * mesa veem o desenho e o nome (backend/tables/symbols.py).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'

export type MySymbol = { emoji: string; name: string }

export const SYMBOL_NAME_MAX = 20

export const symbolKey = (s: MySymbol) => `c:${s.emoji}:${s.name}`

/** Símbolo próprio numa carta; null se é um dos prontos */
export function parseSymbol(key: string): MySymbol | null {
  const m = /^c:([^:]+):(.+)$/.exec(key)
  return m ? { emoji: m[1], name: m[2] } : null
}

/** Um emoji só (ou símbolo): sem letras, espaços nem dois-pontos */
export const looksLikeEmoji = (s: string) =>
  [...s].length <= 10 && !/[\p{L}\s:]/u.test(s) && (/[^\p{ASCII}\p{M}\p{P}]/u.test(s) || s.includes('\u20e3'))

const KEY = ['my-symbols']

export function useMySymbols(enabled: boolean) {
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: KEY, queryFn: api.mySymbols, staleTime: 5 * 60_000, enabled })
  const save = useMutation({
    mutationFn: (symbols: MySymbol[]) => api.saveMySymbols(symbols),
    // Na hora, sem esperar o servidor; se falhar, volta como estava
    onMutate: async (symbols) => {
      await queryClient.cancelQueries({ queryKey: KEY })
      const before = queryClient.getQueryData<{ symbols: MySymbol[]; max: number }>(KEY)
      queryClient.setQueryData(KEY, { max: before?.max ?? 24, symbols })
      return { before }
    },
    onError: (_e, _v, ctx) => queryClient.setQueryData(KEY, ctx?.before),
    onSuccess: (data) => queryClient.setQueryData(KEY, data),
  })
  return {
    symbols: query.data?.symbols ?? [],
    max: query.data?.max ?? 24,
    ready: query.isSuccess,
    failed: query.isError || save.isError,
    save: save.mutate,
  }
}
