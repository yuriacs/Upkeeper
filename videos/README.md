# Fábrica de vídeos do Upkeeper

Vídeos verticais (1080×1920) para Reels, TikTok e Shorts, feitos com o [Remotion](https://www.remotion.dev/).
Separado do site: roda só no computador, nada daqui vai para a Vercel ou o Render.

Cada vídeo é um **roteiro**: um arquivo em `roteiros/`. O nome do arquivo vira o nome do vídeo.

```
npm install                          # só na primeira vez
npm run instalar                     # só na primeira vez: baixa as músicas
npm run novo -- deck meu-video       # cria roteiros/meu-video.json para preencher
npm run falas -- meu-video           # mostra o texto, para gravar com a sua voz
npm run ver -- meu-video             # abre no editor, sem gerar
npm run video -- meu-video           # gera out/meu-video.mp4 (e a legenda em out/meu-video.txt)
npm run video -- todos               # gera todos os roteiros
npm run conferir -- meu-video        # quadros de cada cena e o que a voz disse, em out/conferir
npm run agenda                       # calendário de postagem
npm run postar                       # envia os aprovados ao YouTube, programados (veja ../youtube/ENVIO.md)
npm run comentar                     # põe o comentário padrão nos que já foram ao ar
```

## Formatos

| `formato` | O que mostra | Campos próprios |
| --- | --- | --- |
| `escolha` | 4 precons e "qual você pegaria?" | `decks` (4 slugs; vazio sorteia a cada vez), `pergunta`, `chamada` |
| `deck` | Um precon: números, plano de jogo, cartas mais valiosas | `deck` (slug), `plano` (frases) |
| `comandante` | Um comandante: popularidade, motivos, cartas mais usadas | `comandante` (nome em inglês), `motivos` (frases), `cartas` (4 nomes; sem o campo, usa o EDHREC) |
| `jogada` | Um turno de uma partida do Upkeeper | `replay` (link público), `turno`, `resultado`, `mostrar_nomes` |
| `duelo` | Dois precons: plano de cada um, números lado a lado e "quem ganha?" | `decks` (2 slugs), `planos` (2 frases), `pergunta`, `chamada`, `titulo_numeros` |
| `adivinhe` | Três pistas, contagem regressiva e a resposta | `comandante` (nome em inglês), `pistas` (3, da mais difícil para a mais fácil), `pergunta` |
| `site` | O Upkeeper em uso, com gravações de tela | `momentos` (veja abaixo) |

- O slug é o fim do endereço do deck no site: `/deck/vampiric-bloodlust-c17`.
- Todos aceitam `titulo` (abertura), `final` (última tela), `legenda` (texto do post) e `titulo_youtube`. `deck` e `comandante` também
  aceitam `titulo_cartas`.
- Cada frase de `plano` e `motivos` é `{ "titulo": "...", "texto": "...", "carta": "Nome em inglês" }`. Sem `carta`, mostra o
  comandante. De 2 a 4 frases fica bom; `texto` de até duas linhas.

- Cada pista do `adivinhe` é uma frase ou `{ "texto": "...", "fala": "..." }`. A carta só aparece na resposta.

## Calendário

`calendario.json` guarda o que foi gerado e publicado. Todo vídeo novo entra no próximo dia livre do seu formato, e a fábrica
**recusa repetição** antes de gastar a cota da voz: mesmo comandante em menos de 60 dias, abertura parecida em menos de 30,
dois vídeos seguidos do mesmo formato, ou o mesmo duelo, adivinhe, quarteto ou conjunto de gravações em qualquer época.

```
npm run agenda                                          # o que sai e quando, e os dias sem vídeo
npm run agenda -- aprovar meu-video outro-video         # um ou mais
npm run agenda -- publicar meu-video https://...        # o link e a data (AAAA-MM-DD) são opcionais; data futura = já programado na rede
npm run agenda -- marcar meu-video 2027-01-15           # muda o dia
npm run agenda -- numeros meu-video 1200 80 14          # visualizações, curtidas e comentários
npm run agenda -- tirar meu-video
```

O que falta publicar fica em `postar/`, uma pasta por dia (`2026-12-21 segunda`), com o vídeo e a legenda. Elas se refazem
sozinhas a cada mudança; mudou só a legenda do roteiro, `npm run pastas`.

Os dias de postagem, os formatos de cada um e os prazos ficam em `regras`. Para testar sem conferir nem guardar no
calendário: `npm run video -- meu-video --sem-agenda`.

## O site em uso

Cada item de `momentos` é `{ "titulo": "...", "video": "criar-mesa", "fala": "..." }`. O `video` é uma gravação de tela (mp4,
webm ou mov) em `public/telas/`; ela acelera ou desacelera para acompanhar a fala.

- `inicio`: segundo em que a gravação começa.
- `foco`: aproxima um ponto da tela: `{ "x": 0.5, "y": 0.6, "zoom": 1.5 }` (x e y de 0 a 1, a partir do canto de cima à esquerda).
- Janela quase quadrada (por exemplo 1080×1180) é a que fica mais legível no celular.
- As gravações que já estão lá são de uma partida inventada. Se gravar uma de verdade, não mostre nome nem conversa de
  ninguém sem permissão.

## Narração

O vídeo inteiro é narrado de uma vez e cortado nas pausas; cada cena dura o tempo da sua fala. A voz é a do
[Gemini](https://ai.google.dev/gemini-api/docs/speech-generation), no plano gratuito. Precisa de uma chave do
[AI Studio](https://aistudio.google.com/apikey) em `videos/.env` (fica fora do Git):

```
GEMINI_API_KEY=...
```

O próprio Gemini ouve o resultado e diz onde cada cena começa, para o corte cair na pausa certa (uma gravação sua não é
enviada).

O que já foi narrado fica guardado: só gasta a cota de novo quando o texto, a voz ou o estilo mudam. Campos opcionais:

| Campo | O que faz |
| --- | --- |
| `falas` | O que a voz diz em cada cena: `{ "abertura": "...", "final": "..." }`. `""` deixa a cena sem voz. Nome errado mostra a lista |
| `voz` | Uma voz da [lista do Gemini](https://ai.google.dev/gemini-api/docs/speech-generation#voices) (padrão `pt-br-podcaster-12`) ou `nenhuma` |
| `estilo` | Como falar: `"empolgado, contando fofoca"` |
| `tomada` | Um número: mude (2, 3...) para a voz ler de novo o mesmo texto |
| `pronuncia` | Como falar uma palavra neste vídeo: `{ "Hakbal": "Rákbal" }`. Para todos os vídeos, `pronuncias.json` |

Em `plano` e `motivos`, o campo `fala` diz o que a voz conta, sem mudar o texto da tela. Com fala longa, use
`"cartas": ["...", "..."]` no lugar de `carta`: elas se revezam na tela.

### Gravar com a sua voz

1. `npm run falas -- meu-video` mostra o texto.
2. Grave tudo de uma vez (o gravador do celular serve), com uma pausa de 1 segundo entre os parágrafos.
3. Salve em `gravacoes/meu-video.m4a` (ou `.mp3`, `.wav`) e gere o vídeo: a gravação ganha da voz do Gemini.

Se um corte cair no lugar errado, ponha no roteiro os segundos em que cada cena muda: `"cortes": [4.5, 15.8, 26.4]`.

## Música

Cada vídeo novo usa a faixa de `musicas/` que está há mais tempo sem aparecer; gerar de novo o mesmo vídeo mantém a dele. A
música abaixa durante a fala.

- `musica`: o nome do arquivo sem a extensão, `batida` (a trilha sintetizada) ou `nenhuma`.
- `musica_inicio`: segundo em que a faixa começa (sem o campo, pula a introdução baixa).
- Para pôr outra no rodízio, é só colocar o arquivo em `musicas/`. Use só música que permita uso comercial.

As que vêm no `npm run instalar` são de domínio público (CC0), do OpenGameArt. A página de cada uma está em `musicas.json`:
guarde como prova da licença, caso uma rede marque a música por engano.

## Stickers

O mago aparece de 3 a 4 vezes por vídeo: na abertura, no final e em mais uma ou duas cenas. As poses ficam em
`public/stickers` e se revezam: entra a que está há mais tempo sem aparecer, sem repetir no mesmo vídeo. Gerar de novo
mantém as do vídeo.

Para combinar a pose com a fala, escolha no roteiro: `"stickers": { "abertura": "panicked", "ponto2": "oops", "final": "" }`.
`""` deixa a cena sem sticker, e um nome errado mostra a lista. Lugares: os mesmos nomes de `falas`, mais `ponto1`,
`ponto2`... para as frases de `plano` e `motivos`. Não cabe na grade de cartas, na comparação do duelo, na jogada nem na
votação de 4 decks.

## Jogadas

1. No Upkeeper, abra a partida para rever e toque em **Compartilhar link** (só funciona em partida já encerrada).
2. Cole o link em `replay`.

Sem `turno`, o vídeo usa o turno que mais tirou vida dos oponentes. Os jogadores aparecem pelo nome do deck. Com
`"mostrar_nomes": true` aparecem os nomes do link público: só use com a permissão de quem jogou.

`jogada-demo` usa uma partida inventada (`roteiros/demo/partida.json`) e sai com o aviso "Partida de demonstração": é para
testar, não para postar.

## Criar um formato

Um formato é uma função em `scripts/lib/formats.mjs` que devolve a lista de cenas. As cenas (abertura, deck, números, frase,
grade, votação, jogada, comparação, pistas, tela do site e final) ficam em `src/scenes`. O som (música, efeitos dos cortes e
narração) é misturado em `scripts/lib/sound.mjs`; a fala de cada cena é o campo `say`.

O Remotion é gratuito para pessoa física e empresa de até 3 pessoas. Manter o aviso de conteúdo de fã na última tela.
