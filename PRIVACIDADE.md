# Privacidade dos jogadores

Regra do projeto: **nenhum dado pessoal de jogador fica legível no servidor**, nem para quem
administra o site, nem para quem tem acesso ao banco, aos backups ou aos logs. Isso vale para o que
existe hoje e para tudo que for adicionado ao perfil no futuro.

## O que acontece com cada dado

| Dado | Onde fica | Quem consegue ler |
| --- | --- | --- |
| Senha | Nunca sai do navegador. Vai uma chave derivada dela (`auth_key`); o servidor guarda só o hash dessa chave. | Ninguém |
| E-mail | Servidor: impressão digital HMAC-SHA256 com a chave `EMAIL_PEPPER` (`PrivateProfile.email_digest`). Cópia legível: dentro do cofre. | Só o jogador (no navegador dele) |
| Perfil privado (cofre) | `PrivateProfile.vault`: JSON cifrado com AES-256-GCM no navegador | Só o jogador |
| Nome de usuário, decks, sorteios, partidas, nome nas salas/mesas | Texto normal no banco | Todo mundo que precisa ver (é público por natureza) |
| Foto de perfil (opcional) | `accounts.Avatar`: imagem já tratada (quadrado de 256 px em WebP, sem EXIF/metadados), endereço com chave aleatória | Todo mundo (mesa e perfil público); o jogador remove quando quiser e ela some ao excluir a conta |
| Padrões de exposição (12/12) | `PrivateProfile.social_opt_in` (nome nos posts do Upkeeper) e `Supporter.on_wall` (mural de apoiadores) vêm ligados; a migração `accounts/0022` ligou nas contas que já existiam. A pessoa desliga em Minha conta | — |
| Banner do perfil (apoiador) | `accounts.ProfileBanner`: a imagem já tratada (4:1, WebP, sem metadados), com chave nova a cada envio; aparece no perfil público só enquanto o apoio está ativo e é moderada por denúncia (`ImageReport.Kind.BANNER`) | Todo mundo (perfil público) |
| Enquete dos apoiadores | `accounts.SupporterPoll` (pergunta e opções escritas pelo admin) e `accounts.SupporterPollVote` (conta e opção escolhida, sem texto). As contagens aparecem para quem votou; o resultado no #novidades tem só os totais, sem nomes | Votos de cada um: ninguém além do admin no banco; totais: todos |
| Apoiador (opcional) | `accounts.Supporter`: até quando vale, quantas ativações, cor do sleeve, se aparece no mural e nos créditos, se é Fundador e o **total doado** (só a soma, digitada pelo admin, para o selo de Fundador). Nada de cada doação, nome no banco ou e-mail do Ko-fi | Selo, Fundador, sleeve, mural e créditos: todo mundo; a data e o total: o jogador e o admin |
| Pix de doação (opcional) | `accounts.PixCharge`: conta, presenteado, valor, id do pagamento no Mercado Pago e validade. O pagador vai ao Mercado Pago com um e-mail do site (`apoio-<n>@upkeeper.online`), nunca o dele. Apagado ao ser pago (o apoio é ativado na hora, `accounts/mercadopago.py`), recusado ou um dia depois de vencer | O jogador e o admin |
| Aviso de doação (opcional) | `accounts.DonationClaim`: os centavos reservados para a conta, quando reservou, quando avisou "Já doei" e, se for presente, para qual conta. Nada do pagamento. Apagado ao ativar, ao recusar ou em 7 dias | O jogador e o admin |
| Sleeve com imagem (Fundador, opcional) | `accounts.SleeveArt`: imagem já tratada (formato de carta em WebP, sem metadados), endereço com chave aleatória, moderada como a foto. Título, foil e moldura ficam em `accounts.Supporter` (listas fixas, sem texto livre) | Todo mundo na mesa e no perfil; some ao remover ou excluir a conta |
| Fundo do campo (apoiador, opcional) | `accounts.Playmat`: imagem já tratada (1920 × 640 em WebP, sem metadados), endereço com chave aleatória, moderada como a foto | Todo mundo na mesa; some ao remover ou excluir a conta |
| Fundo do campo por deck (Fundador, opcional) | `accounts.DeckPlaymat`: uma imagem por deck montado, tratada como o fundo do perfil (1920 × 640 em WebP, sem metadados), endereço com chave aleatória, moderada como a foto | Todo mundo na mesa quando o dono joga com aquele deck; some ao remover, ao apagar o deck ou excluir a conta |
| Denúncia de imagem (foto ou arte de outro jogador) | `accounts.ImageReport`: qual imagem, de quem, quem denunciou e a decisão. Sem texto livre | Só o admin (o dono da imagem não sabe quem denunciou) |
| Frase do "Descreva seu deck" e lista do guia de jogo (gerador de decks, opcional) | Não fica: o servidor repassa ao Gemini (`pools/generator.py`) e devolve a resposta; nada vai para o banco nem para o log | O Google, que processa o texto para responder (sem nada da conta) |
| Mesa jogada pela IA do Upkeeper (opcional, apoiadores) | Não fica: a cada vez que ela joga, o servidor manda ao Gemini a mesa como um oponente a vê (cartas, vida, registro), os nomes de usuário dos jogadores sentados e o chat da mesa (`pilot/server.py`); nada da conta. Fica só `pilot.UpkeeperAIDay`: por conta e por dia, partidas, pedidos e tokens (limite diário e custo no painel) | O Google, que processa a mesa para jogar; o admin vê só as somas |
| Histórico do gerador de decks | Só no navegador (`localStorage`, `precon-draft:generated`) | Quem usa aquele navegador |
| Imagens da câmera (scanner de cartas, `/app`) | Não ficam: cada quadro é lido no navegador (OCR com tesseract.js, `frontend/src/lib/scan`) e descartado. Só o texto lido (nome, edição, número) sai, do navegador direto para a busca do Scryfall | Ninguém |
| Lista escaneada e ajustes do scanner | Só no navegador (`localStorage`, `upkeeper-app:*`) até a pessoa salvar as cartas na coleção ou num deck | Quem usa aquele navegador |
| Fotos da câmera no app Android (`mobile/`) | Não ficam: cada foto é lida no celular pelo ML Kit (modelo embutido no app) e apagada logo depois da leitura (`mobile/src/app/(tabs)/index.tsx`). Só o texto lido vai para a busca do Scryfall. O ML Kit manda ao Google métricas de uso e desempenho da API, sem imagem nem texto | Ninguém |
| Token da conta no app Android | No armazenamento seguro do Android (`expo-secure-store`). O login deriva a `auth_key` da senha no celular, como o site (`mobile/src/lib/keys.ts`). Login com Google/Discord pelo mesmo fluxo do site (`mode: "app"`, volta por `upkeeper://oauth`). O cadastro pelo app monta o cofre no celular igual ao site (`mobile/src/lib/account.ts`: email criptografado antes de sair, código de recuperação mostrado só ali); fora isso o app não abre o cofre | Só o app no celular |
| Lista escaneada, rascunhos de deck e ajustes no app Android | Só no celular (SQLite do app, chaves `upkeeper-mobile:*` e `precon-draft:*`) até a pessoa salvar | Quem usa o celular |
| Grupos de jogo e partidas presenciais | `playgroups.Playgroup` (nome, código de convite), `PlaygroupMember` e `PlaygroupGame`/`PlaygroupGamePlayer`: partida presencial registrada no contador de vida do app (quem jogou, pelo nome de usuário, quem ganhou, turnos e quem registrou). Conta só no ranking do grupo; sai do grupo, as partidas dele deixam de aparecer. Entram na exportação | Os membros do grupo |
| Notificações no app Android (opcional) | `accounts.PushDevice`: o token do serviço de push da Expo (aleatório, sem dado pessoal) e o idioma do app. Os avisos (`accounts/push.py`) vão para a Expo, que entrega pelo Firebase Cloud Messaging do Google, com título curto, nome de usuário de quem causou o aviso e a tela do app. Sai ao desligar, ao sair da conta no app ou quando a Expo diz que o app foi desinstalado; fora da exportação (só a data e o idioma entram) | Só o servidor |
| Servidor do Upkeeper no Discord | Nada novo guardado: o bot usa o id do Discord que já fica em `accounts.SocialAccount` para dar os cargos Apoiador, Fundador e Campeão (`accounts/discord_roles.py`). `accounts.DiscordPost` guarda só a chave do que já foi postado (item de novidades, evento de torneio). Posts de torneio levam o nome do campeão só com `social_opt_in`; "Chamar no Discord" e "Postar no Discord" levam o nome de quem clicou; a imagem vai direto para o Discord, sem ficar no servidor (`accounts/discord_posts.py`). `PrivateProfile.discord_dm` (sim/não): avisos por mensagem direta. Impulso no servidor: o bot lê só se o membro está impulsionando (`premium_since`) e estende `Supporter.until` (`supporter.boost`), sem dado de pagamento. Sala de voz e post ao vivo (`accounts/discord_tables.py`): `DiscordPost` guarda só "voice:<mesa>:<canal>" e "lfg:<mesa>:<canal>:<mensagem>", apagados quando a mesa fecha; o vencedor aparece no post só com `social_opt_in` ou se foi quem chamou. Resumo da semana: nomes só com `social_opt_in`. Linked Roles (`accounts/discord_linked.py`): `accounts.DiscordRoleLink` guarda o refresh token do Discord criptografado com uma chave derivada da SECRET_KEY, para mandar partidas, vitórias e rating ao Discord; some quando o Discord recusa o token | Quem está no servidor do Discord vê os cargos e os posts |
| Cubos e drafts de cubo | `cubes.Cube` (nome, formato e as cartas, por id) e `cubes.Draft` (o estado do draft: jogadores pelo nome de usuário, pacotes, escolhas e decks), apagado 14 dias depois da última mudança. Na importação do CubeCobra, o servidor manda **só o id do cubo** para `cubecobra.com` (`cubes/services.py`, `fetch_cubecobra`), sem nada da conta | O cubo: só o dono. O draft: quem tem o link (as escolhas de cada um, só ele) |
| Números da retrospectiva do ano | `tables.PlayerGameStats`: de cada partida da mesa virtual, os números de cada jogador com conta (cartas jogadas pelo nome, sem terrenos; quantas vezes o comandante saiu da zona de comando; fichas; dados, d20, 20 e 1 naturais, moedas e caras; a menor vida; a duração; o deck e se ganhou), em JSON comprimido, tirados do rever quando a partida é salva (`tables/recap_stats.py`). Ficam depois que o rever expira (`REPLAY_DAYS`) e saem com a conta. `tables.PlayYear`: segundos e partidas na mesa por ano. Entram na exportação | Só o jogador (`/api/recap/<ano>/me/`, que mostra a ele o nome de quem mais jogou com ele, como o histórico). As imagens de compartilhar só põem nome e foto de outra pessoa com `PrivateProfile.social_opt_in`; a página do site (`/api/recap/<ano>/`) tem só somas e contagens, sem nome |
| Uso do gerador de decks | `pools.GeneratorDay`: só somas por dia (decks gerados, tempo, pedidos, tokens da IA), sem conta nem cartas | O admin (painel) |

## Como a criptografia funciona

Código: `frontend/src/lib/vault.ts` (navegador) e `backend/accounts/privacy.py` (servidor).

```
senha ──PBKDF2-SHA256, 600 mil rodadas, salt aleatório da conta──► chave-mestra
chave-mestra ──HKDF "upkeeper:auth"──────► auth_key  → servidor (guarda como se fosse a senha, com hash)
chave-mestra ──HKDF "upkeeper:vault-wrap"─► tranca a chave do cofre  (nunca sai do navegador)
código de recuperação (160 bits) ──HKDF───► tranca a mesma chave do cofre
chave do cofre (aleatória, 256 bits) ─────► AES-256-GCM no JSON do perfil
```

- O servidor guarda: o salt (público), a chave do cofre trancada duas vezes (pela senha e pelo
  código de recuperação) e o conteúdo cifrado. Sem a senha ou o código, nada disso abre.
- Antes do login, o navegador pede o salt (`POST /api/auth/prelogin/`). Para um login que não
  existe, o servidor devolve um salt falso, sempre o mesmo: a etapa não revela quem tem conta.
- A chave do cofre fica guardada no navegador (IndexedDB) como chave **não exportável** e é
  apagada ao sair da conta.
- Conta só do Google/Discord não tem senha: o cofre ganha uma "senha do cofre", que também nunca
  sai do navegador.

## Esqueci a senha

1. O jogador digita o e-mail. O servidor calcula a impressão digital, acha a conta e manda o link
   **para o endereço que acabou de receber**, sem gravar (`accounts/mail.py`). A resposta é sempre
   a mesma, com ou sem conta, e o envio roda em segundo plano para o tempo de resposta também não
   revelar nada.
2. O link (válido por 1 hora, uma vez só) traz `uid` e `token` depois do `#`, que o navegador não
   envia para servidor nenhum.
3. Com o código de recuperação, o cofre é trancado de novo com a senha nova. Sem ele, o cofre
   recomeça vazio (conta, decks e histórico não mudam).

## Limites (honestos)

- **O que outros jogadores veem não é criptografado**: nome de usuário, foto de perfil, decks,
  sorteios, partidas. A foto é escolha do jogador (opcional) e o servidor nunca guarda o arquivo
  original: só a versão recortada, sem os metadados (EXIF pode ter a localização da foto).
- **O e-mail passa pelo servidor por um instante** no cadastro, no login por e-mail, na troca de
  e-mail e no "esqueci a senha", para calcular a impressão digital ou mandar a mensagem. Ele não é
  gravado nem registrado em log, mas o código que roda no servidor tem acesso naquele momento.
- **Quem tem a `EMAIL_PEPPER` consegue testar um palpite** ("fulano@x.com tem conta?"), mas não
  consegue listar nem ler os e-mails. Não guarde essa chave em lugar nenhum além do painel do host.
- **Criptografia no navegador depende do código servido pelo site.** Uma versão maliciosa do
  frontend poderia capturar a senha. Isso vale para qualquer serviço web com criptografia de ponta a
  ponta (Bitwarden, Proton); a proteção aqui é contra vazamento do banco, backups, logs, painel de
  admin e acesso de quem opera o site.
- O site não manda e-mails por iniciativa própria (avisos, novidades): o servidor não sabe os
  endereços.
- **A frase do gerador de decks sai do site.** Com a IA ligada (`GEMINI_API_KEY`), o "Descreva seu
  deck" manda o texto digitado, e o guia de jogo manda a lista de cartas, ao Gemini, sem nome, conta
  ou e-mail. O texto é livre, então a política de privacidade pede para não pôr dados pessoais nele.
  Sem a chave, a frase é lida no próprio navegador, e só as palavras que podem ser o nome do
  comandante vão para a busca do Scryfall (`frontend/src/lib/describeDeck.ts`).

- **A mesa com a IA do Upkeeper sai do site.** Quando quem abriu a mesa chama a IA do Upkeeper
  (Gemini, `pilot/server.py`), o servidor manda ao Gemini o que ela vê como oponente: cartas, vida,
  registro da partida, nomes de usuário dos jogadores sentados e o chat da mesa (cochichos não vão).
  Nada da conta. A mesa mostra para todos que uma IA está jogando.

## Adicionando um dado novo ao perfil

1. Dado **pessoal** (nome real, cidade, aniversário, pronomes, redes sociais, bio, telefone...):
   - acrescente o campo no tipo `VaultData` em `frontend/src/lib/vault.ts`;
   - leia e grave com o `useVault()` (`data` e `save(...)`), como o e-mail em
     `frontend/src/components/PrivateProfileCard.tsx`;
   - **não** crie coluna no banco e **não** mande o valor legível para a API.
2. Dado que **outros jogadores precisam ver** (aparece em salas, mesas, ranking): pode ser coluna
   normal, mas pense duas vezes se ele é mesmo pessoal.
3. O teste `accounts/tests/test_privacy.py::SchemaGuardTests` falha quando aparece coluna de texto
   nova no banco. Se a coluna é pública ou técnica, adicione em `SNAPSHOT` com um comentário
   explicando por quê. Se é pessoal, ela vai para o cofre.
4. Busca, filtro ou ordenação pelo servidor não funcionam em dado do cofre (o servidor não lê). Se
   precisar disso, o dado não é privado; discuta antes.

## Configuração (produção)

- `EMAIL_PEPPER`: obrigatória. Gere com
  `python -c "import secrets; print(secrets.token_urlsafe(48))"`. **Nunca troque** depois que houver
  contas (o login por e-mail e o "esqueci a senha" param de reconhecer os e-mails antigos).
- `RESEND_API_KEY`: chave de API do Resend (sem ela, o link "Esqueceu a senha?" não aparece).
- `DEFAULT_FROM_EMAIL`: remetente, ex.: `Upkeeper <nao-responda@upkeeper.online>`.

## Contas antigas (criadas antes desta mudança)

- A migração `accounts/0003_private_profile` troca todos os e-mails pela impressão digital e
  apaga o texto legível no deploy. O login por e-mail continua funcionando.
- No primeiro login depois disso, a conta manda a senha uma última vez, passa para a chave
  derivada e ganha o cofre (com código de recuperação). Se entrou pelo e-mail, ele já vai para o
  cofre; senão, o jogador adiciona em "Minha conta".
- Quem continua logado desde antes vê "Saia e entre de novo para ativar seu perfil privado".
