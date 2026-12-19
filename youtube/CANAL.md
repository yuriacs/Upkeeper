# Canal do Upkeeper no YouTube

Tudo para copiar e colar.

## 1. Criar o canal

Em [youtube.com/account](https://www.youtube.com/account), use **Adicionar ou gerenciar seus canais > Criar um canal**. Assim ele
nasce como canal de marca, separado do seu nome e do seu canal pessoal.

**Nome**

```
Upkeeper
```

**Nome de usuário (@)**: `@upkeeper` já é de outro canal. Em 19/12/2026 estes não tinham canal; tente nesta ordem:

```
upkeeperonline
```

```
jogueupkeeper
```

```
upkeepermtg
```

O primeiro é igual ao endereço do site, então é o mais fácil de lembrar.

## 2. Imagens

No [YouTube Studio](https://studio.youtube.com), em **Personalização**:

| Campo | Arquivo | Tamanho |
| --- | --- | --- |
| Imagem do banner | `artes/banner.png` | 2560×1440 |
| Foto do perfil | `artes/foto-de-perfil.png` | 800×800 |
| Marca-d'água do vídeo | `artes/marca-dagua.png` | 150×150, exibir no **vídeo inteiro** |

No banner, deixe o recorte que o YouTube sugerir: o nome e a frase ficam dentro da área que aparece em todas as telas.

As redes do banner ficam em `SOCIAL`, no `gerar.mjs`. Se o convite do Discord mudar, troque ali e gere de novo.

## 3. Descrição

```
Seus amigos moram longe e aquela mesa de Commander nunca acontece? O Upkeeper resolve: é uma mesa virtual de Magic pra jogar Commander de graça, direto no navegador, de 2 a 4 jogadores.

Escolha um dos quase 200 precons oficiais ou monte o seu deck, mande o link pra galera e joguem. Não precisa instalar nada.

Aqui no canal, vídeo novo todo dia:
• Duelos de precons: quem ganha?
• Adivinhe o comandante em três pistas
• Comandantes que todo mundo ama (ou odeia)
• Precons que valem a pena conhecer
• O Upkeeper em ação

Nunca jogou? O site tem um tutorial que ensina o básico numa partida.

Jogue agora: https://www.upkeeper.online

Upkeeper é conteúdo de fã não oficial, permitido pela Fan Content Policy. Não é aprovado nem endossado pela Wizards of the Coast.
```

## 4. Links

| Título | Endereço |
| --- | --- |
| Jogar no Upkeeper | `https://www.upkeeper.online` |
| Aprender a jogar | `https://www.upkeeper.online/tutorial` |
| Discord | `https://discord.gg/tcKzY3cdtM` |
| Instagram | `https://www.instagram.com/upkeeperonline` |
| X | `https://x.com/upkeeperonline` |

O primeiro link é o que aparece em destaque no topo do canal: deixe o site nele.

**E-mail para contato:** use um que possa ser público, porque qualquer pessoa vê. Não use o pessoal.

## 5. Configurações do canal

Em **Configurações > Canal**:

- **País:** Brasil
- **Público-alvo:** "Não, este canal não é para crianças"
- **Palavras-chave:**

```
upkeeper, magic the gathering, magic commander, commander, edh, mtg, mtg brasil, magic online, jogar magic online, commander online, precon, precons commander, deck commander, comandante magic, mesa virtual de magic, jogar commander de graça, duelo de precons
```

Em **Configurações > Padrões de envio**:

- **Categoria:** Jogos
- **Idioma do vídeo:** Português (Brasil)
- **Descrição:**

```
Jogue Commander de graça, direto no navegador: https://www.upkeeper.online

Vídeo novo todo dia. Inscreva-se pra não perder.

#commander #mtg #magicthegathering

Conteúdo de fã não oficial, permitido pela Fan Content Policy. Não aprovado nem endossado pela Wizards of the Coast.
```

- **Tags:**

```
magic the gathering, commander, edh, mtg, mtg brasil, precon, magic online, upkeeper
```

## 6. Playlists

Crie cada uma quando tiver o primeiro vídeo dela.

| Nome | Descrição | Formato da fábrica |
| --- | --- | --- |
| Duelo de precons | Dois decks prontos, uma mesa. Quem sai vivo? | `duelo` |
| Adivinhe o comandante | Três pistas, da mais difícil pra mais fácil. Em qual você acerta? | `adivinhe` |
| Qual você pegaria? | Quatro precons e uma escolha só. | `escolha` |
| Comandantes famosos | Por que todo mundo joga com eles, e por que todo mundo reclama. | `comandante` |
| Precons por dentro | O plano de jogo e as cartas mais valiosas de cada deck. | `deck` |
| O Upkeeper em ação | Como jogar Commander online com os amigos, de graça. | `site`, `jogada` |

## 7. Primeiros vídeos

Os que já estão aprovados no calendário. Os arquivos estão em `videos/out`. Eles são verticais e têm menos de 1 minuto, então
entram como Shorts. Cole a descrição padrão embaixo do texto de cada um.

| Dia | Arquivo | Título | Começo da descrição |
| --- | --- | --- | --- |
| 21/12 | `qual-precon.mp4` | Qual desses 4 precons você levaria pra mesa? | Você só pode levar um. 1, 2, 3 ou 4? |
| 23/12 | `adivinhe-krenko.mp4` | Adivinhe o comandante em 3 pistas | Em qual pista você acertou? Sem mentir! |
| 25/12 | `upkeeper-amigos-longe.mp4` | Como jogar Commander com amigos que moram longe | Marca o amigo que vive falando "vamos marcar um Commander". |
| 28/12 | `duelo-vampiros-dragoes.mp4` | Vampiros ou dragões: qual precon ganha? | Comenta 1 ou 2! |
| 01/01 | `deck-explorers-of-the-deep.mp4` | Esse precon de tritões é mais forte do que parece | Já jogou contra ele? Conta como foi. |
| 03/03 | `comandante-edgar-markov.mp4` | Por que todo mundo odeia o Edgar Markov? | Ama ou odeia? Conta a pior derrota que você já tomou pra ele. |

**Comentário para fixar** em cada vídeo:

```
Quer testar na mesa? É de graça e roda no navegador: https://www.upkeeper.online
```

Depois de postar: `npm run agenda -- publicar nome link` (na pasta `videos`).

## 8. Página inicial do canal

Em **Personalização > Página inicial**:

1. Vídeo em destaque para quem não é inscrito: `upkeeper-amigos-longe`, que explica o site. Se o YouTube não aceitar um Short
   ali, deixe vazio até ter um vídeo horizontal.
2. Seções, nesta ordem: Shorts, O Upkeeper em ação, Duelo de precons, Adivinhe o comandante.

## 9. Versão em inglês

O site também é em inglês. Se o Studio oferecer **Adicionar idioma** na personalização do canal, use:

```
Friends live far away and Commander night never happens? Upkeeper is a virtual tabletop to play Magic Commander for free, right in your browser, with 2 to 4 players.

Pick one of almost 200 official precons or build your own deck, send the link to your friends and play. Nothing to install.

Videos in Portuguese every Monday, Wednesday and Friday.

Play now: https://www.upkeeper.online

Upkeeper is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards of the Coast.
```

## Identidade

- **Cores:** dourado `#ecb93f`, preto `#09090b`, texto `#f2f2f0`, roxo do mascote `#57408a`.
- **Lugares da mesa:** verde `#10d08c`, azul `#1fb0f5`, roxo `#a684ff`, dourado `#ecb93f`.
- **Letras:** Barlow Condensed em maiúsculas nos títulos e Barlow no resto (as do site e dos vídeos).
- **Mascote:** sempre com o contorno dourado sobre fundo escuro; sem contorno só na foto, que tem fundo dourado.

## Capas de vídeos horizontais

Para quando o canal tiver vídeos longos. O trecho entre asteriscos sai dourado:

```
node youtube/gerar.mjs capa "Commander *de graça*" trofeu
node youtube/gerar.mjs capa "Como jogar com amigos *longe*" apontando frontend/public/img/board.webp
```

Poses: `apontando`, `trofeu`, `ampulheta`, `carta-errada`, `comemorando`. Títulos de 2 a 5 palavras ficam melhores. Sem
`capa`, o comando refaz a foto, o banner e a marca-d'água.
