# Servidor do Upkeeper no Discord

O bot do Upkeeper monta o servidor inteiro de uma vez: cargos, categorias, canais, permissões, textos
fixados, fóruns com etiquetas, tela de boas-vindas, perguntas de entrada (Canais e cargos), AutoMod e um
convite permanente.

- `layout.py`: todo o conteúdo do servidor (cargos, canais, textos). Para mudar algo, edite aqui.
- `setup_server.py`: aplica o layout no servidor. Pode rodar quantas vezes quiser: o que já existe é
  atualizado (textos editados no lugar, nada duplicado).

Ele só usa a biblioteca padrão do Python e não precisa ficar ligado: roda, configura e sai. O que
acontece depois (cargo escolhido na entrada, mensagem de "fulano entrou", bloqueio de spam) o próprio
Discord faz.

## Primeira vez

1. **Crie o servidor** no Discord: botão **+** na lateral, **Criar o meu**, **Para mim e meus amigos**,
   nome `Upkeeper`.
2. **Crie o bot** no [Developer Portal](https://discord.com/developers/applications): abra o aplicativo
   que já é usado no login com Discord do site (ou crie um com **New Application**), vá em **Bot**:
   - clique em **Reset Token** e copie o token (ele só aparece uma vez);
   - desligue **Public Bot**, para só você poder adicioná-lo.
3. **Convide o bot** com permissão de Administrador, trocando `ID_DO_APP` pelo *Application ID* da aba
   **General Information**:
   `https://discord.com/oauth2/authorize?client_id=ID_DO_APP&scope=bot+applications.commands&permissions=8`
4. **Copie o ID do servidor**: no Discord, **Configurações do usuário > Avançado > Modo de desenvolvedor**;
   depois clique com o botão direito no servidor e **Copiar ID do servidor**.
5. **Crie o arquivo `.env`** nesta pasta (ele não vai para o git):
   ```
   DISCORD_BOT_TOKEN=cole-o-token-aqui
   DISCORD_GUILD_ID=cole-o-id-aqui
   ```
6. **Rode** (o `--remove-extras` apaga os canais que o Discord cria sozinho, como "Canais de texto" e o
   de voz "Geral"):
   ```
   cd discord-server
   python setup_server.py --remove-extras
   ```
   No fim ele mostra o convite permanente e qualquer coisa que não conseguiu fazer.

## Depois

- **Deixe o cargo do bot no topo** (Configurações do servidor > Cargos, arraste o cargo com o nome do
  bot para cima de todos). O Discord só deixa um bot mexer em cargos abaixo do dele, mesmo sendo
  Administrador: sem isso o script não ordena os cargos e o site não consegue dar Apoiador e Fundador.
- Dê a você mesmo o cargo **Equipe Upkeeper** (Configurações do servidor > Membros).
- **Apoiador** e **Fundador** chegam sozinhos para quem ligou o Discord na conta do site: o backend usa
  o mesmo token do bot (variáveis `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID` e `DISCORD_INVITE_URL` no
  Render; ver `backend/accounts/discord_roles.py`). Não renomeie esses dois cargos.
- **Campeão** chega sozinho para quem ganha um torneio do site e ligou o Discord.

## Integração com o site

O backend usa o mesmo bot (sem ficar online). No Render, defina:

| Variável | O que é |
| --- | --- |
| `DISCORD_BOT_TOKEN` | o token do bot (o mesmo do `.env`) |
| `DISCORD_GUILD_ID` | o ID do servidor |
| `DISCORD_INVITE_URL` | o convite permanente que o script mostra no fim |
| `DISCORD_PUBLIC_KEY` | *Public Key* do app (Developer Portal > General Information), para os comandos |

E no Developer Portal, em **General Information > Interactions Endpoint URL**, coloque
`https://choose-at-random.onrender.com/api/discord/interactions/` (o Discord testa na hora: o backend
precisa já estar com a `DISCORD_PUBLIC_KEY`).

O que o site faz no servidor:
- **#novidades**: os itens novos da página de novidades, de hora em hora (o build do site publica
  `/changelog.json`). Na primeira vez só marca o que já existe.
- **#torneios**: inscrições abertas, começo e campeão de cada torneio aberto a todos, e o cargo Campeão.
- **#procurando-mesa**: botão "Chamar no Discord" na janela de convidar amigos da mesa.
- **#resultados-e-replays**: botão "Postar no Discord" no resumo da partida e na retrospectiva.
- **/carta**, **/perfil**, **/ranking** e **/mesa**: comandos do bot (o script registra no servidor).
- **Sala de voz da mesa**: "Criar sala de voz" no Convidar amigos da mesa cria "Mesa ABC123" na
  categoria 🔊 Voz; some quando a mesa fecha (e na varredura de hora em hora).
- **Post ao vivo**: o post do "Chamar no Discord" é editado com vagas, partida em andamento e resultado.
- **/desafiar @pessoa**: abre uma mesa 1v1 e marca a pessoa (DM se ela ativou os avisos).
- **Resumo da semana**: toda segunda, a partir das 10h, no #resultados-e-replays.
- **Linked Roles**: no Developer Portal > General Information, preencha **Linked Roles Verification URL** com
  `https://choose-at-random.onrender.com/api/discord/linked-roles/` e, em OAuth2 > Redirects, adicione
  `https://choose-at-random.onrender.com/api/discord/linked-roles/callback/`. Rode o script (ele registra
  partidas, vitórias e rating). No servidor: Configurações > Cargos > um cargo > Links > Adicionar requisito >
  Upkeeper (ex.: Partidas ≥ 10).
  Esses cargos ficam fora do `layout.py`: com requisito ligado o Discord marca o cargo como gerenciado por
  conexão, o script não enxerga e criaria um repetido. Hoje: Partidas ≥ 10, Veterano, Vencedor, Elite.
- **#mod-log**: denúncia de imagem nova, mesa virtual travada e banco do Neon em 80%, 90% e 100% do mês.
- **Mensagens diretas**: quem ativa em Minha conta recebe "sua partida do torneio está pronta" e
  "fulano te convidou para a mesa".
- **Impulso (boost)**: quem impulsiona e ligou o Discord no site vira apoiador no site enquanto durar
  (até 3 dias depois da última conferência, de hora em hora); sem conta ligada, ganha só o cargo
  Apoiador no Discord, que sai quando o impulso acaba. Os dois recebem um obrigado por mensagem direta.
  **Precisa ligar o "Server Members Intent"** em Developer Portal > Bot > Privileged Gateway Intents:
  sem ele o Discord não deixa o site listar quem está impulsionando.

Não renomeie esses canais nem os cargos Apoiador, Fundador, Campeão, Novidades, Torneios e
Procurando mesa: o site procura pelo nome.
- Para mudar um texto ou um canal: edite `layout.py`, confira com `python setup_server.py --check` e
  rode `python setup_server.py` de novo.
- O bot pode continuar no servidor sem fazer nada; ele só precisa de Administrador quando você roda o
  script. Se trocar o token, atualize o `.env`.

## O que ele monta

| Categoria | Canais |
| --- | --- |
| 📌 Comece aqui | boas-vindas, regras, avisos (anúncios), novidades (anúncios), faq — só a equipe escreve |
| 💬 Comunidade | geral, apresente-se, magic-geral, off-topic, english |
| 🎲 Jogar | procurando-mesa, torneios, resultados-e-replays |
| 🃏 Decks | decks (fórum), precons, cubos-e-draft |
| 🛠️ Suporte | ajuda, bugs, sugestoes (fóruns com etiquetas e um post fixado explicando como usar) |
| 🔊 Voz | Mesa 1–4 (até 6 pessoas), Bate-papo |
| 🔒 Equipe | equipe, mod-log, entradas ("fulano entrou" e impulsos; só Equipe e Moderação veem) |

Cargos: Equipe Upkeeper, Moderação, Fundador, Apoiador, Campeão e três que cada um escolhe ao entrar:
Procurando mesa (qualquer um pode marcar), Torneios e Novidades.

AutoMod: golpes comuns (nitro grátis, links falsos), spam, conteúdo ofensivo e menções em massa
(bloqueia, silencia por 10 minutos e avisa no mod-log).
