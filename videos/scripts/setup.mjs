/*
 * Baixa as músicas de domínio público (CC0, lista em musicas.json) para musicas/, que não vai para o
 * Git. Rodar de novo só baixa o que falta.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { extname } from 'node:path'

const files = JSON.parse(await readFile('musicas.json', 'utf8')).map((s) => [s.arquivo, `musicas/${s.nome}${extname(s.arquivo)}`])
await mkdir('musicas', { recursive: true })

async function download([url, file]) {
  if (existsSync(file)) return
  const res = await fetch(url, { headers: { 'User-Agent': 'UpkeeperVideos/1.0' } })
  if (!res.ok) throw new Error(`${res.status} em ${url}`)
  await writeFile(`${file}.parte`, Buffer.from(await res.arrayBuffer()))
  await rename(`${file}.parte`, file)
  console.log(`Baixado: ${file}`)
}

const results = await Promise.allSettled(files.map(download))
const failed = results.filter((r) => r.status === 'rejected')
for (const f of failed) console.error(f.reason.message)
if (failed.length) process.exit(1)
console.log('Tudo pronto.')
