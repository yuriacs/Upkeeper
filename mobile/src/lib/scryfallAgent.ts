/*
 * O Scryfall recusa (400 "generic_user_agent") pedidos com o User-Agent padrão da biblioteca de
 * rede, e no Android o fetch manda o do okhttp. Todo pedido ao Scryfall (inclusive os do código do
 * site em @site/*) passa a levar um nome próprio do app. Importado primeiro em app/_layout.tsx.
 */
import Constants from 'expo-constants'

const AGENT = `UpkeeperApp/${Constants.expoConfig?.version ?? '1'} (Android; +https://www.upkeeper.online)`
const HOSTS = /^https:\/\/api\.scryfall\.com\//

const original = globalThis.fetch
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (!HOSTS.test(url)) return original(input, init)
  const headers = new Headers(init?.headers ?? (typeof input === 'object' && 'headers' in input ? input.headers : undefined))
  headers.set('User-Agent', AGENT)
  if (!headers.has('Accept')) headers.set('Accept', 'application/json')
  return original(input, { ...init, headers })
}) as typeof fetch
