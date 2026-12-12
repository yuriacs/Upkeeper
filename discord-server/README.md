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
   `https://discord.com/oauth2/authorize?client_id=ID_DO_APP&scope=bot&permissions=8`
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

- Dê a você mesmo o cargo **Equipe Upkeeper** (Configurações do servidor > Membros).
- **Apoiador** e **Fundador** chegam sozinhos para quem ligou o Discord na conta do site: o backend usa
  o mesmo token do bot (variáveis `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID` e `DISCORD_INVITE_URL` no
  Render; ver `backend/accounts/discord_roles.py`). Não renomeie esses dois cargos.
- **Campeão** é dado à mão.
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
| 🔒 Equipe | equipe, mod-log (só Equipe e Moderação veem) |

Cargos: Equipe Upkeeper, Moderação, Fundador, Apoiador, Campeão e três que cada um escolhe ao entrar:
Procurando mesa (qualquer um pode marcar), Torneios e Novidades.

AutoMod: golpes comuns (nitro grátis, links falsos), spam, conteúdo ofensivo e menções em massa
(bloqueia, silencia por 10 minutos e avisa no mod-log).
