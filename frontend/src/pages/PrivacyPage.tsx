import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTitle } from '../hooks/useTitle'
import { useI18n } from '../lib/i18n'
import { CONTACT_EMAIL, PRIVACY_UPDATED_AT, SITE_NAME } from '../lib/site'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-display text-lg text-parchment">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-parchment/80">{children}</div>
    </section>
  )
}

/** Data ISO (AAAA-MM-DD) formatada no idioma atual, sem deslocamento de fuso. */
function formatIsoDate(iso: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
}

// Texto longo: um bloco por idioma, com as mesmas seções e links.

function IntroPt() {
  return (
    <p className="text-parchment/80">
      O {SITE_NAME} é um projeto de fã, gratuito, para sortear decks de Commander. Coletamos o mínimo necessário para o
      site funcionar e não vendemos nem compartilhamos seus dados para publicidade. Este texto segue a Lei Geral de
      Proteção de Dados (Lei nº 13.709/2018).
    </p>
  )
}

function IntroEn() {
  return (
    <p className="text-parchment/80">
      {SITE_NAME} is a free fan project for dealing Commander decks. We collect only what the site needs to work, and we
      don't sell or share your data for advertising. This policy follows the LGPD, Brazil's General Data Protection Law
      (Law No. 13.709/2018).
    </p>
  )
}

function BodyPt() {
  return (
    <>
      <Section title="O que guardamos">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Sem conta:</strong> os nomes digitados para os jogadores, os sorteios feitos (para o link de
            resultado funcionar), quem venceu a partida (quando alguém marca) e, nas salas online, o nome que você usa
            na sala.
          </li>
          <li>
            <strong>Com conta:</strong> nome de usuário, os precons que você marca como seus, os decks que você importa e
            o histórico de decks que você recebeu nos sorteios, com o resultado das partidas.
          </li>
          <li>
            <strong>Retrospectiva do ano:</strong> de cada partida jogada na mesa virtual, guardamos só os seus números
            (as cartas que você jogou, quantas fichas criou, os dados e moedas que rolou, a sua menor vida e quanto a
            partida durou) e o total de horas de cada ano, para montar a sua retrospectiva. Eles ficam depois que o
            rever da partida expira e são apagados junto com a conta.
          </li>
          <li>
            <strong>Foto de perfil (opcional):</strong> se você enviar uma, guardamos uma versão pequena e quadrada, sem os
            dados escondidos do arquivo (como o lugar onde a foto foi tirada). Ela aparece nas mesas e no seu perfil
            público. Você pode remover quando quiser, e ela é apagada junto com a conta.
          </li>
          <li>
            <strong>E-mail:</strong> não guardamos seu e-mail legível. O servidor guarda só uma impressão digital
            criptográfica dele (HMAC-SHA256), que serve para você entrar com o e-mail, para impedir duas contas com o
            mesmo e-mail e para a recuperação de senha. A partir dela não dá para descobrir o seu e-mail nem listar os
            e-mails das contas.
          </li>
          <li>
            <strong>Senha:</strong> nunca chega ao nosso servidor. Seu navegador tira dela uma chave (PBKDF2, 600 mil
            rodadas) e só essa chave é enviada; guardamos dela apenas um hash.
          </li>
          <li>
            <strong>Perfil privado:</strong> a cópia legível do seu e-mail e qualquer outro dado pessoal de perfil que o
            site venha a ter ficam criptografados no seu navegador (AES-256-GCM) antes de sair dele, com uma chave que
            só abre com a sua senha ou com o seu código de recuperação. Ninguém do site, nem o administrador, consegue
            ler. Por isso, se você perder a senha e o código de recuperação, nem nós conseguimos recuperar o perfil
            privado (a conta, os decks e o histórico continuam).
          </li>
          <li>
            <strong>Entrando com Google ou Discord:</strong> recebemos o identificador da sua conta no serviço, o nome
            (usado só para sugerir seu nome de usuário) e o e-mail, quando o serviço confirma que ele é seu, que vira a
            mesma impressão digital acima e não é guardado legível. Não recebemos sua senha nem acesso a mais nada da sua
            conta.
          </li>
          <li>
            <strong>Servidor do Upkeeper no Discord:</strong> se você conectou o Discord e está no servidor, o bot do
            Upkeeper usa o identificador do Discord já guardado para te dar os cargos de apoiador, de fundador e de campeão
            de torneio (e tirar o de apoiador quando o apoio vence). Quem está no servidor vê esses cargos; o seu nome de
            usuário do site não aparece lá por causa deles. O site também posta lá as novidades e os torneios abertos a
            todos (o nome do campeão só se você autorizou aparecer nos posts do Upkeeper), e o que você mesmo pedir:
            "Chamar no Discord" na mesa e "Postar no Discord" numa imagem saem com o seu nome de usuário. O comando
            /perfil do bot mostra o mesmo que o seu perfil público no site. Se você ativar os avisos por mensagem direta
            em Minha conta, o bot te avisa no Discord quando sua partida de torneio fica pronta e quando um amigo te
            convida para uma mesa. Quem impulsiona (boost) o servidor e conectou o Discord vira apoiador no site enquanto
            o impulso durar: o site só confere se o impulso está ativo, sem receber nenhum dado de pagamento. O post do
            "Chamar no Discord" se atualiza com a mesa (vagas, partida em andamento, resultado); o nome do vencedor só
            aparece se ele autorizou os posts ou foi quem chamou. O resumo da semana no servidor cita só quem autorizou.
            Se você ligar os Linked Roles no Discord, o site guarda, criptografada, a permissão que o Discord dá para
            atualizar suas partidas, vitórias e rating no seu perfil do servidor; ela some se você desligar no Discord.
          </li>
          <li>
            <strong>No seu navegador</strong> (armazenamento local, não são cookies de rastreamento): sua sessão, a
            chave do seu perfil privado (apagada quando você sai da conta), a última mesa configurada e os decks
            marcados antes do login.
          </li>
        </ul>
      </Section>

      <Section title="O que fica visível">
        <p>
          A criptografia vale para os dados pessoais. O que outros jogadores precisam ver para o site funcionar não é
          criptografado: nome de usuário, foto de perfil (se você enviar uma), decks, sorteios, partidas e o nome usado
          nas salas e mesas. Ao entrar ou pedir
          a recuperação de senha, o e-mail que você digita passa pelo servidor só durante o pedido, para calcular a
          impressão digital ou enviar a mensagem, e não é gravado.
        </p>
      </Section>

      <Section title="Para que usamos">
        <p>
          Só para o funcionamento do site: entrar na conta, montar sua deckpool, fazer os sorteios, aplicar a regra "não
          repetir deck" e mostrar os resultados compartilhados. A base legal é a execução do serviço que você pediu ao
          usar o site (art. 7º, V, da LGPD).
        </p>
      </Section>

      <Section title="Quem mais vê">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Quem tem o link de um sorteio ou de uma sala vê os nomes dos jogadores e os decks sorteados. Decks
            importados podem ser vistos por quem recebe o link, mas a lista original colada fica visível só para você.
          </li>
          <li>
            No <strong>Ranking</strong> público aparecem só o nome de usuário, o número de partidas e de vitórias de
            quem tem conta e já jogou pelo menos 3 partidas com resultado marcado. E-mail e outros dados nunca aparecem.
          </li>
          <li>
            Apoiadores podem pôr um <strong>banner</strong> no perfil público (some quando o apoio vence; outros
            jogadores podem denunciar) e votar na <strong>enquete do mês</strong>: o site guarda só a opção escolhida
            por cada conta, e o resultado publicado tem só os totais.
          </li>
          <li>
            <strong>Nome nos posts do Upkeeper</strong> (redes sociais e servidor do Discord) e <strong>mural de
            apoiadores</strong> vêm ligados: seu nome de usuário (e, no mural, sua foto) pode aparecer neles. Para não
            aparecer, desligue em Minha conta a qualquer momento. Quando aparece abaixo “quem autorizou”, vale quem
            está com a opção ligada.
          </li>
          <li>
            O <strong>rever</strong> de uma partida é só de quem jogou, até um dos jogadores ligar o link público. Quem
            tiver esse link vê a partida (cartas, vida e o que aconteceu, sem o chat); aparecem o nome de usuário de
            quem ligou e o de quem autorizou o nome nos posts do Upkeeper, e os outros ficam como “Jogador 2”,
            “Jogador 3”... Qualquer jogador da partida desliga o link.
          </li>
          <li>
            A sua <strong>retrospectiva do ano</strong> é só sua e mostra o nome de quem mais jogou com você (como no
            histórico). Nas imagens para postar, só aparecem o nome e a foto de quem autorizou o nome nos posts do
            Upkeeper; os outros ficam como “Alguém”. A página do Upkeeper em números é pública e só tem somas, sem nome
            de ninguém.
          </li>
          <li>
            As imagens das cartas vêm do Scryfall (scryfall.com): ao carregá-las, seu navegador se conecta aos
            servidores deles. Na importação de decks, nosso servidor consulta o Scryfall só com os nomes das cartas.
            Para estimar o bracket, a lista de cartas do deck (sem nome, e-mail ou qualquer dado seu) é enviada ao
            Commander Spellbook (commanderspellbook.com).
          </li>
          <li>
            No <strong>gerador de decks</strong> e nas sugestões do deckbuilder, seu navegador consulta o EDHREC
            (edhrec.com) e o Scryfall com os nomes do comandante, dos temas e das cartas. Se você usar “Descreva seu
            deck” ou “Escrever o guia de jogo”, nosso servidor envia só a frase que você digitou, ou a lista de cartas
            do deck, ao Gemini, a IA do Google, para ler o pedido ou escrever o guia, sem nome, e-mail ou qualquer
            outro dado seu (sem a IA, a frase é lida no seu navegador, e só as palavras que podem ser o nome do
            comandante vão para a busca do Scryfall). Não coloque dados pessoais na frase. O texto não fica guardado no
            nosso banco, e o histórico de decks gerados fica só no seu navegador.
          </li>
          <li>
            Quando a <strong>IA do Upkeeper</strong> joga numa mesa que você abriu, nosso servidor envia ao Gemini, a
            IA do Google, o que ela precisa para jogar: a mesa como um oponente a vê (cartas, vida, o registro da
            partida), os nomes de usuário dos jogadores sentados e as mensagens do chat da mesa. Nenhum e-mail ou
            outro dado da conta vai junto. Com ela na mesa, todos veem o aviso de que uma IA está jogando. Guardamos
            só quantas partidas cada conta jogou com ela por dia e o gasto com a IA, para o limite diário.
          </li>
          <li>
            No <strong>draft de cubo</strong>, ao importar um cubo do CubeCobra (cubecobra.com), nosso servidor manda
            só o endereço do cubo e recebe a lista de cartas, sem nome, e-mail ou qualquer dado seu. O cubo fica
            guardado na sua conta; o draft (quem entrou, pelo nome de usuário, e as cartas escolhidas) é apagado 14
            dias depois da última mudança.
          </li>
          <li>
            O <strong>scanner de cartas</strong> (upkeeper.online/app) usa a câmera do seu celular só enquanto a tela do
            scanner está aberta. As imagens são lidas no próprio aparelho e não são gravadas nem enviadas a ninguém: só o
            texto lido (o nome da carta, a edição e o número) vai, do seu navegador, para a busca do Scryfall, que
            devolve a carta. A lista escaneada fica no seu navegador até você salvar as cartas na coleção ou num deck.
          </li>
          <li>
            O <strong>app Upkeeper Scanner para Android</strong> faz o mesmo com a câmera: cada foto é lida no próprio
            celular pelo leitor de texto do Google (ML Kit) e apagada na hora, sem ser enviada a ninguém, e só o texto lido
            vai para a busca do Scryfall. O ML Kit manda ao Google estatísticas de uso e desempenho do leitor (sem as fotos
            nem o texto lido). O app entra com a sua conta do Upkeeper (a senha não sai do celular, como no site), ou pelo Google ou
            Discord do mesmo jeito que o site, e guarda o acesso no armazenamento seguro do Android; a lista escaneada fica
            no celular até você salvá-la. Criar a conta pelo app funciona como no site: o email é criptografado no próprio
            celular antes de ir para o servidor. Abrir boosters no app só busca as cartas no Scryfall e não guarda nada.
          </li>
          <li>
            O e-mail de recuperação de senha é enviado pelo Resend (resend.com), que recebe o endereço só para fazer a
            entrega.
          </li>
          <li>
            Se você ligar as notificações no app Android, o celular recebe um código aleatório do serviço de push da Expo
            (expo.dev), que entrega os avisos pelo Firebase Cloud Messaging do Google. Guardamos esse código e o idioma do
            app para mandar avisos de pedido de amizade, convite para mesa, membro novo no grupo e partida de torneio
            pronta. Cada aviso leva só um título curto, o nome de usuário de quem causou o aviso e a tela que ele abre.
            O código é apagado quando você desliga as notificações, sai da conta no app ou desinstala o app.
          </li>
          <li>
            Os dados ficam em provedores de hospedagem contratados para rodar o site, que não os usam para outros fins.
          </li>
        </ul>
      </Section>

      <Section title="Doações">
        <p>
          As doações são feitas por Pix ou no Ko-fi (ko-fi.com), que processam o pagamento e seguem a própria
          política de privacidade. Não recebemos dados de cartão. O Pix é gerado pelo Mercado Pago
          (mercadopago.com.br), só para aquela doação: o site guarda o valor, a conta (e o amigo, se for presente) e
          o número do pagamento até ele ser pago ou vencer, e então ativa os enfeites sozinho e apaga tudo isso. O
          nome e o CPF de quem paga ficam com o Mercado Pago e o banco; o site não recebe, e manda ao Mercado Pago um
          e-mail do próprio site no lugar do seu. Da doação, guardamos só o total somado, para o selo de Fundador: nada de cada doação, nome no banco
          ou e-mail. Doar libera enfeites e os oponentes de IA (a Minha IA, jogada pela sua própria IA, e a IA do Upkeeper); todo o resto de Magic no site continua grátis para todos.
        </p>
      </Section>

      <Section title="Por quanto tempo">
        <p>
          Enquanto sua conta existir. Ao excluir a conta, apagamos o perfil privado, a impressão digital do e-mail, a
          senha, os decks, os precons marcados e os números da retrospectiva; nos sorteios antigos de outras pessoas, seu nome é substituído por
          "(conta excluída)".
        </p>
      </Section>

      <Section title="Seus direitos">
        <p>
          Você pode, a qualquer momento, na página{' '}
          <Link to="/account" className="text-gold hover:underline">
            Minha conta
          </Link>
          : baixar uma cópia dos seus dados e excluir sua conta.
          {CONTACT_EMAIL && (
            <>
              {' '}
              Para qualquer outro pedido (correção, dúvidas, informações), escreva para{' '}
              <a href={`mailto:${CONTACT_EMAIL}`} className="text-gold hover:underline">
                {CONTACT_EMAIL}
              </a>
              .
            </>
          )}
        </p>
      </Section>
    </>
  )
}

function BodyEn() {
  return (
    <>
      <Section title="What we store">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Without an account:</strong> the names typed in for the players, the deals you make (so the result
            link works), who won the game (when someone marks it) and, in online rooms, the name you use in the room.
          </li>
          <li>
            <strong>With an account:</strong> username, the precons you mark as yours, the decks you import, and the
            history of decks you were dealt, with the game results.
          </li>
          <li>
            <strong>Year in review:</strong> from each game played on the virtual table we keep only your numbers (the
            cards you played, how many tokens you made, the dice and coins you rolled, your lowest life and how long the
            game lasted) and your total hours for each year, to build your recap. They stay after the game's replay
            expires and are deleted with your account.
          </li>
          <li>
            <strong>Profile photo (optional):</strong> if you upload one, we keep a small square version without the
            file's hidden data (like where the photo was taken). It shows at the tables and on your public profile. You
            can remove it at any time, and it is deleted with your account.
          </li>
          <li>
            <strong>Email:</strong> we don't keep your email in readable form. The server stores only a cryptographic
            fingerprint of it (HMAC-SHA256), used to let you sign in with your email, to prevent two accounts with the
            same email and for password recovery. It can't be turned back into your email, and the account emails can't
            be listed.
          </li>
          <li>
            <strong>Password:</strong> it never reaches our server. Your browser derives a key from it (PBKDF2, 600,000
            rounds) and only that key is sent; we store just a hash of it.
          </li>
          <li>
            <strong>Private profile:</strong> the readable copy of your email and any other personal profile data the
            site may have are encrypted in your browser (AES-256-GCM) before leaving it, with a key that only opens with
            your password or your recovery code. Nobody at the site, not even the admin, can read it. That's why, if you
            lose both your password and your recovery code, not even we can recover the private profile (your account,
            decks and history stay).
          </li>
          <li>
            <strong>Signing in with Google or Discord:</strong> we receive your account ID on that service, your name
            (only used to suggest a username) and your email, when the service confirms it is yours, which becomes the
            same fingerprint above and is not stored readable. We never receive your password or access to anything else
            in that account.
          </li>
          <li>
            <strong>Upkeeper's Discord server:</strong> if you connected Discord and are in the server, the Upkeeper bot
            uses the Discord ID already stored to give you the supporter, founder and tournament champion roles (and to
            remove the supporter role when your support ends). People in the server see these roles; they do not show
            your site username. The site also posts news and open tournaments there (the champion's name only if you
            allowed it in Upkeeper's posts), and what you ask for yourself: "Call players on Discord" at a table and
            "Post on Discord" on an image go out with your username. The bot's /perfil command shows the same as your
            public profile on the site. If you turn on Discord direct messages in My account, the bot tells you when your
            tournament match is ready and when a friend invites you to a table. Whoever boosts the server and connected
            Discord is a supporter on the site while the boost lasts: the site only checks whether the boost is active and
            never receives any payment data. The "Call players on Discord" post updates with the table (seats, game in
            progress, result); the winner's name only shows if they allowed posts or made the call. The weekly summary
            on the server only names people who allowed it. If you turn on Linked Roles in Discord, the site keeps,
            encrypted, the permission Discord gives to update your games, wins and rating on your server profile; it is
            deleted if you turn it off in Discord.
          </li>
          <li>
            <strong>In your browser</strong> (local storage, not tracking cookies): your session, the key to your private
            profile (erased when you sign out), the last table you set up and the decks you marked before signing in.
          </li>
        </ul>
      </Section>

      <Section title="What stays visible">
        <p>
          Encryption covers personal data. What other players need to see for the site to work is not encrypted:
          username, profile photo (if you upload one), decks, deals, games and the name you use in rooms and tables.
          When you sign in or ask for a password
          reset, the email you type passes through the server only during that request, to compute the fingerprint or
          send the message, and is not stored.
        </p>
      </Section>

      <Section title="What we use it for">
        <p>
          Only to make the site work: signing in, building your deck pool, dealing decks, applying the "No repeats" rule
          and showing shared results. The legal basis is performing the service you request when you use the site (art.
          7, item V, of the LGPD).
        </p>
      </Section>

      <Section title="Who else sees it">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Anyone with the link to a deal or a room sees the player names and the decks dealt. Imported decks can be
            seen by whoever gets the link, but the original pasted list is visible only to you.
          </li>
          <li>
            The public <strong>Ranking</strong> shows only the username and the number of games and wins of account
            holders who have played at least 3 games with a recorded result. Email and other data never appear.
          </li>
          <li>
            Supporters can add a <strong>banner</strong> to their public profile (it goes away when the support
            expires; other players can report it) and vote in the <strong>poll of the month</strong>: the site keeps
            only the option each account chose, and the published result has only the totals.
          </li>
          <li>
            <strong>Name in Upkeeper posts</strong> (social media and the Discord server) and the <strong>supporters
            wall</strong> are on by default: your username (and, on the wall, your photo) can appear there. To stay out,
            turn them off in My account at any time. Wherever this page says someone “allowed” it, it means the option
            is on.
          </li>
          <li>
            A game's <strong>replay</strong> is only for the people who played it, until one of them turns on the public
            link. Anyone with that link sees the game (cards, life and what happened, without the chat); it shows the
            username of whoever turned it on and of those who allowed their name in Upkeeper's posts, and the others
            appear as “Player 2”, “Player 3”... Any player in the game can turn the link off.
          </li>
          <li>
            Your <strong>year in review</strong> is yours alone and shows the names of the people who played with you the
            most (as in your history). In the images to post, only the name and photo of people who allowed their name
            in Upkeeper's posts appear; the others show as “Someone”. The Upkeeper in numbers page is public and has
            only totals, with nobody's name.
          </li>
          <li>
            Card images come from Scryfall (scryfall.com): when they load, your browser connects to their servers. When
            importing decks, our server queries Scryfall with card names only. To estimate the bracket, the deck's card
            list (without your name, email or any other data of yours) is sent to Commander Spellbook
            (commanderspellbook.com).
          </li>
          <li>
            In the <strong>deck generator</strong> and in the deckbuilder suggestions, your browser queries EDHREC
            (edhrec.com) and Scryfall with the names of the commander, the themes and the cards. If you use “Describe
            your deck” or “Write the play guide”, our server sends only the sentence you typed, or the deck's card list,
            to Gemini, Google's AI, to read the request or write the guide, without your name, email or any other data
            of yours (without the AI, the sentence is read in your browser, and only the words that may be the
            commander's name go to the Scryfall search). Don't put personal data in the sentence. The text isn't stored
            in our database, and the history of generated decks stays only in your browser.
          </li>
          <li>
            When the <strong>Upkeeper AI</strong> plays at a table you opened, our server sends Gemini, Google's AI,
            what it needs to play: the table as an opponent sees it (cards, life, the game log), the usernames of the
            seated players and the table chat messages. No email or other account data goes with it. With it at the
            table, everyone sees that an AI is playing. We keep only how many games each account played with it per
            day and what the AI cost, for the daily limit.
          </li>
          <li>
            In the <strong>cube draft</strong>, when you import a cube from CubeCobra (cubecobra.com), our server sends
            only the cube's address and receives the card list, without your name, email or any other data of yours.
            The cube is kept in your account; the draft (who joined, by username, and the cards picked) is deleted 14
            days after its last change.
          </li>
          <li>
            The <strong>card scanner</strong> (upkeeper.online/app) uses your phone's camera only while the scanner
            screen is open. The images are read on the device itself and are never stored or sent anywhere: only the
            text read (the card's name, set and number) goes from your browser to the Scryfall search, which returns the
            card. The scanned list stays in your browser until you save the cards to your collection or to a deck.
          </li>
          <li>
            The <strong>Upkeeper Scanner app for Android</strong> does the same with the camera: each photo is read on the
            phone itself by Google's text reader (ML Kit) and deleted right away, never sent anywhere, and only the text
            read goes to the Scryfall search. ML Kit sends Google usage and performance statistics about the reader
            (without the photos or the text read). The app signs in with your Upkeeper account (your password never leaves
            the phone, as on the site), or with Google or Discord the same way as the site, and keeps the access in
            Android's secure storage; the scanned list stays on the phone until you save it. Creating an account in the app
            works as on the site: your email is encrypted on the phone itself before it goes to the server. Opening boosters
            in the app only fetches the cards from Scryfall and keeps nothing.
          </li>
          <li>
            Password reset emails are sent through Resend (resend.com), which receives the address only to deliver it.
          </li>
          <li>
            If you turn on notifications in the Android app, the phone gets a random code from the Expo push service
            (expo.dev), which delivers the notifications through Google's Firebase Cloud Messaging. We keep that code and
            the app's language to notify you about friend requests, table invites, new members in your playgroups and
            tournament matches ready to play. Each notification carries only a short title, the username of whoever caused
            it and the screen it opens. The code is deleted when you turn notifications off, sign out in the app or
            uninstall it.
          </li>
          <li>
            The data is kept with hosting providers hired to run the site, who don't use it for any other purpose.
          </li>
        </ul>
      </Section>

      <Section title="Donations">
        <p>
          Donations are made by Pix or on Ko-fi (ko-fi.com), which process the payment and follow their own privacy
          policies. We don't receive card details. The Pix is generated by Mercado Pago (mercadopago.com.br) for that
          donation only: the site keeps the amount, the account (and the friend, for a gift) and the payment number
          until it is paid or expires, then activates the perks on its own and deletes all of that. The payer's name
          and CPF stay with Mercado Pago and the bank; the site never receives them, and it gives Mercado Pago an email
          address of its own instead of yours. From donations
          we keep only the summed total, for the Founder badge: nothing about each donation, bank name or email.
          Donating unlocks cosmetics and the AI opponents (My AI, played by your own AI, and the Upkeeper AI); everything else about Magic on the site stays free for everyone.
        </p>
      </Section>

      <Section title="How long we keep it">
        <p>
          For as long as your account exists. When you delete your account, we erase your private profile, the email
          fingerprint, your password, decks, marked precons and your year in review numbers; in other people's past deals, your name is replaced with
          "(deleted account)".
        </p>
      </Section>

      <Section title="Your rights">
        <p>
          At any time, on the{' '}
          <Link to="/account" className="text-gold hover:underline">
            My account
          </Link>{' '}
          page, you can download a copy of your data and delete your account.
          {CONTACT_EMAIL && (
            <>
              {' '}
              For any other request (corrections, questions, information), write to{' '}
              <a href={`mailto:${CONTACT_EMAIL}`} className="text-gold hover:underline">
                {CONTACT_EMAIL}
              </a>
              .
            </>
          )}
        </p>
      </Section>
    </>
  )
}

export default function PrivacyPage() {
  const { t, lang, locale } = useI18n()
  useTitle(t('Privacy'))
  const pt = lang === 'pt'
  return (
    <article className="mx-auto max-w-2xl space-y-8">
      <header className="space-y-2">
        <h1 className="font-display text-3xl text-parchment">{t('Privacy policy')}</h1>
        <p className="text-sm text-parchment/50">
          {t('Updated on {date}.', { date: formatIsoDate(PRIVACY_UPDATED_AT, locale) })}
        </p>
        {pt ? <IntroPt /> : <IntroEn />}
      </header>

      {pt ? <BodyPt /> : <BodyEn />}
    </article>
  )
}
