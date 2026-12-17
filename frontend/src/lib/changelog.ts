/*
 * Novidades do site, dia a dia (página /changelog). Escrito para quem joga, a partir dos commits:
 * a cada mudança que alguém percebe no site, acrescente um item no dia (o mais novo fica em cima).
 * Cada item tem o texto nos dois idiomas, porque a lista não passa pelo t() das traduções.
 */

export type ChangeTag = 'table' | 'deal' | 'site' | 'account' | 'privacy' | 'security' | 'speed' | 'fix'

/**
 * `by`: nome de usuário de quem deu a ideia (crédito "ideia de fulano"), quando um apoiador sugeriu
 * e topou aparecer. Aparece aqui e no post do #novidades.
 */
export type Change = { tag: ChangeTag; en: string; pt: string; by?: string }
export type ChangeDay = { date: string; changes: Change[] }

export const CHANGELOG: ChangeDay[] = [
  {
    date: '2026-12-17',
    changes: [
      {
        tag: 'site',
        en: 'Decks you built can have a play guide written by AI: the opening turns, the game plan, the cards that work together and what to watch out for. Ask for it on the deck page, under “Bracket and price”. It stays there for anyone who opens the deck.',
        pt: 'Os decks que você montou podem ter um guia de jogo escrito por IA: os primeiros turnos, o plano de jogo, as cartas que combinam e com o que tomar cuidado. Peça na página do deck, em “Bracket e preço”. Ele fica lá para quem abrir o deck.',
      },
      {
        tag: 'privacy',
        en: 'Privacy policy updated: the play guide is written by Gemini from the card list only, and is saved with the deck until you remove it.',
        pt: 'Política de privacidade atualizada: o guia de jogo é escrito pelo Gemini só a partir da lista de cartas e fica guardado no deck até você removê-lo.',
      },
      {
        tag: 'site',
        en: 'Deckbuilder: see how many cards of ramp, card draw, removal and board wipes your deck has and how many decks usually have. Click one to see suggestions for it.',
        pt: 'Deckbuilder: veja quantas cartas de ramp, compra, remoção e board wipe o seu deck tem e quantas os decks costumam ter. Clique em uma delas para ver sugestões.',
      },
      {
        tag: 'site',
        en: 'Deckbuilder: filter cards by what they do (card draw, ramp, protection, lifegain and more), in the search and in the suggestions for your commander.',
        pt: 'Deckbuilder: filtre as cartas pelo que elas fazem (compra de cartas, ramp, proteção, ganho de vida e outras), na busca e nas sugestões para o seu comandante.',
      },
      {
        tag: 'table',
        en: 'When card images do not load, the card now shows its name so you can keep playing, the table tells you if the problem is Scryfall or your connection, and the images come back on their own.',
        pt: 'Quando as imagens das cartas não carregam, a carta agora mostra o nome para dar para continuar jogando, a mesa avisa se o problema é no Scryfall ou na sua internet, e as imagens voltam sozinhas.',
      },
      {
        tag: 'fix',
        en: 'When Scryfall is down, saving a deck or a cube now tells you so right away, instead of loading for half a minute and failing with no explanation. Your list stays on the screen.',
        pt: 'Quando o Scryfall está fora do ar, salvar um deck ou um cubo agora avisa na hora, em vez de ficar meio minuto carregando e falhar sem explicação. Sua lista continua na tela.',
      },
    ],
  },
  {
    date: '2026-12-16',
    changes: [
      {
        tag: 'fix',
        en: 'Calling players on Discord no longer fails right after the server restarts, and a deck page waits less when Scryfall or Commander Spellbook is slow.',
        pt: 'Chamar jogadores no Discord não falha mais logo depois de o servidor reiniciar, e a página de um deck espera menos quando o Scryfall ou o Commander Spellbook está lento.',
      },
      {
        tag: 'privacy',
        en: 'Folders and tags of your decks are now visible only to you, and a friends-only tournament (and its tables) can only be opened by the organizer’s friends and the players.',
        pt: 'As pastas e etiquetas dos seus decks agora só aparecem para você, e um torneio “só amigos” (e as mesas dele) só abre para os amigos de quem organiza e para quem joga.',
      },
      {
        tag: 'privacy',
        en: 'Replays: while a game without a winner can still be restored, you only see your own hand.',
        pt: 'Rever partida: enquanto uma partida sem vencedor ainda pode ser restaurada, você só vê a sua própria mão.',
      },
      {
        tag: 'fix',
        en: 'Pre-release: leaving and signing up again now gives you the same kit. Deals: marking the winner again no longer changes the date of the result.',
        pt: 'Pré-release: sair e se inscrever de novo agora dá o mesmo kit. Sorteios: marcar o vencedor de novo não muda mais a data do resultado.',
      },
      {
        tag: 'fix',
        en: '“Forgot your password?” works again: the page in the email link no longer opens the sign-in window on top of the new password fields.',
        pt: '“Esqueceu a senha?” voltou a funcionar: a página do link do e-mail não abre mais a janela de entrar por cima dos campos da senha nova.',
      },
      {
        tag: 'security',
        en: 'A deck list now has a limit of 99 copies of each card and 250 cards in total.',
        pt: 'A lista de um deck agora tem limite de 99 cópias de cada carta e 250 cartas no total.',
      },
      {
        tag: 'site',
        en: '“Play with this deck”: on the deck page and on every deck in My pool, one click opens a new table with that deck already loaded.',
        pt: '“Jogar com este deck”: na página do deck e em cada deck da Minha pool, um clique abre uma mesa nova já com ele carregado.',
      },
      {
        tag: 'site',
        en: 'The deck page now has tabs: the list comes first, and the analysis, the bracket and price, and the opponents are one click away.',
        pt: 'A página do deck agora tem abas: a lista vem primeiro, e a análise, o bracket e preço e os adversários ficam a um clique.',
      },
      {
        tag: 'site',
        en: 'New top menu: Compete (tournaments and ranking) and Modes (cube draft, boosters, public replays), and the site colors have their own button.',
        pt: 'Menu do topo novo: Competir (torneios e ranking) e Modos (draft de cubo, boosters, replays públicos), e as cores do site ganharam um botão próprio.',
      },
      {
        tag: 'site',
        en: 'The open tables are now right below the home page cover, and the season in the Ranking has a podium.',
        pt: 'As mesas abertas agora ficam logo abaixo da capa da página inicial, e a temporada do Ranking tem um pódio.',
      },
      {
        tag: 'fix',
        en: 'When the open tables or your decks fail to load, the site now says so instead of showing an empty list. “Clear filters” in the catalog no longer takes you out of “My decks”.',
        pt: 'Quando as mesas abertas ou os seus decks não carregam, o site agora avisa em vez de mostrar uma lista vazia. “Limpar filtros” no catálogo não tira mais você de “Meus decks”.',
      },
      {
        tag: 'table',
        en: 'Arranging the battlefield (A key) now follows the grid you chose in the table settings, with a layout for each one: small spreads the cards and fans the copies, medium puts them side by side with the copies half covered, large leaves one card per square. With the grid off, the rows stay as before.',
        pt: 'Organizar o campo (tecla A) agora segue a grade que você escolheu nas configurações da mesa, com um arranjo para cada uma: a pequena separa as cartas e junta as cópias em leque, a média põe lado a lado com as cópias meio cobertas e a grande deixa uma carta por quadrado. Com a grade desligada, as fileiras continuam como antes.',
      },
      {
        tag: 'table',
        en: 'See the other players’ cursors on the battlefields, live, with the card they are dragging (a card from the hand appears face down). Shift+V hides or shows theirs and Shift+B stops showing yours (also in the table settings).',
        pt: 'Veja ao vivo o cursor dos outros jogadores nos campos, com a carta que estão arrastando (carta da mão aparece virada para baixo). Shift+V esconde ou mostra o dos outros e Shift+B deixa de mostrar o seu (também nas configurações da mesa).',
      },
      {
        tag: 'site',
        en: 'Public replays: a page with the games players chose to show, the most watched first. To add yours, open the game in your history, share the link and check “Show in the public replays”. Names follow the same rule as the link.',
        pt: 'Replays públicos: uma página com as partidas que os jogadores escolheram mostrar, as mais vistas primeiro. Para pôr a sua, abra a partida no histórico, compartilhe o link e marque “Mostrar nos replays públicos”. Os nomes seguem a mesma regra do link.',
      },
      {
        tag: 'deal',
        en: 'Deckbuilder: select several cards (the “Select” button, Ctrl + click or Shift + click) and remove them, move them to the maybeboard or change their category at once, with undo.',
        pt: 'Deckbuilder: selecione várias cartas (botão “Selecionar”, Ctrl + clique ou Shift + clique) e tire, mande ao maybeboard ou troque a categoria de todas de uma vez, com desfazer.',
      },
      {
        tag: 'privacy',
        en: 'Replays of two-player team games opened by the public link now also hide the winner’s name when that player didn’t allow it.',
        pt: 'Replays de partidas em duplas abertos pelo link público agora também escondem o nome do vencedor quando ele não autorizou.',
      },
      {
        tag: 'account',
        en: 'Your settings now follow your account: table settings, hotkeys, site color and mute are the same on any computer you sign in to.',
        pt: 'As suas configurações agora acompanham a conta: as da mesa, as teclas de atalho, a cor do site e o mudo ficam iguais em qualquer computador em que você entrar.',
      },
      {
        tag: 'table',
        en: 'Don’t want stickers and emojis popping up? Turn reactions off in the reactions panel itself or in the table settings. It only changes your screen, and one click on the same button brings them back.',
        pt: 'Não quer stickers e emojis aparecendo? Desligue as reações no próprio painel delas ou nas configurações da mesa. Só muda a sua tela, e um clique no mesmo botão traz de volta.',
      },
      {
        tag: 'table',
        en: 'Replays: copy a link to the exact moment you are watching, and whoever opens it lands on that play.',
        pt: 'Replay: copie o link do momento exato em que você está, e quem abrir cai direto naquela jogada.',
      },
      {
        tag: 'table',
        en: 'Scry: the library menu now says it by name, and each card has buttons to send it to the bottom or the graveyard. Two-faced cards have a button (or L) to see the other face, only for you; it also works when searching your library.',
        pt: 'Scry: o menu do grimório agora traz a opção pelo nome, e cada carta tem botões para mandar ao fundo ou ao cemitério. Cartas de duas faces têm um botão (ou L) para ver o verso, só para você; também vale ao buscar no grimório.',
      },
      {
        tag: 'table',
        en: 'Revealing from the top: “Stop revealing” puts the cards back on top in the same order, and you can filter the row by card type (creatures, instants, lands...).',
        pt: 'Revelar do topo: “Parar de revelar” devolve as cartas ao topo na mesma ordem, e dá para filtrar a fileira por tipo (criaturas, mágicas instantâneas, terrenos...).',
      },
      {
        tag: 'table',
        en: 'Piles on the battlefield: “Add to the battlefield → Make a pile” (or select cards and make a pile with them). Face up or face down, only yours or shared so everyone can draw from it. Drop cards on it, drag it around, shuffle it. A card drawn by another player goes back to its owner when it hits the graveyard, exile or library.',
        pt: 'Montes no campo: “Adicionar ao campo → Fazer um monte” (ou selecione cartas e faça um monte com elas). Aberto ou fechado, só seu ou liberado para todos comprarem. Solte cartas em cima, arraste pelo campo, embaralhe. A carta que outro jogador comprar volta ao dono quando for para o cemitério, o exílio ou o grimório.',
      },
      {
        tag: 'table',
        en: 'Choosing your deck at the table now shows how many games you played and won with each one. A new “Popular” tab lists the decks you play the most and the most played precons on the site.',
        pt: 'A escolha do deck na mesa agora mostra quantas partidas você jogou e venceu com cada um. A aba nova “Populares” traz os decks que você mais joga e os precons mais jogados no site.',
      },
      {
        tag: 'site',
        en: 'Site colors: besides the gold, choose ember, blue, green, violet, rose or silver in the language menu at the top (or in the table settings). The table changes too.',
        pt: 'Cores do site: além do dourado, escolha brasa, azul, verde, violeta, rosa ou prata no menu de idioma, no topo (ou nas configurações da mesa). A mesa muda junto.',
      },
      {
        tag: 'table',
        en: 'Change the hotkeys: open the hotkey list (?) and click a key to choose another one. If it already had a use, the two shortcuts swap keys.',
        pt: 'Troque as teclas de atalho: abra a lista de atalhos (?) e clique numa tecla para escolher outra. Se ela já tinha uso, os dois atalhos trocam de tecla.',
      },
      {
        tag: 'table',
        en: 'Choose the side of the chat and of your zones (library, graveyard…): left or right, in the table settings.',
        pt: 'Escolha o lado do chat e o das suas zonas (grimório, cemitério…): esquerda ou direita, nas configurações da mesa.',
      },
      {
        tag: 'table',
        en: 'Target with several cards at once: select them and press O (or use “Target with N cards” in the card menu), and one click points them all at the same card or player. Hold Shift to pick more than one target.',
        pt: 'Mire com várias cartas de uma vez: selecione e aperte O (ou use “Mirar com N cartas” no menu da carta), e um clique aponta todas para a mesma carta ou jogador. Segure Shift para escolher mais de um alvo.',
      },
      {
        tag: 'table',
        en: 'Play the top card of an opponent’s library: ask from the library menu, and if they accept the card goes straight to the battlefield, face up on their side, face down where nobody sees it, or face down on your side where only you see it.',
        pt: 'Jogue a carta do topo do grimório de um oponente: peça pelo menu do grimório e, se ele aceitar, a carta vai direto para o campo, virada para cima no lado dele, virada para baixo sem ninguém ver, ou virada para baixo no seu lado, onde só você vê.',
      },
      {
        tag: 'table',
        en: 'Hold Alt as you drop a card on the battlefield and it enters face down, without showing the others what it is.',
        pt: 'Segure Alt ao soltar uma carta no campo e ela entra virada para baixo, sem os outros verem qual é.',
      },
      {
        tag: 'table',
        en: 'Copy the table as text: the clipboard button on the left bar copies everything you can see in the game, ready to paste into any AI and ask for advice. Players show up as “Opponent 1”, “Opponent 2”…',
        pt: 'Copie a mesa em texto: o botão da prancheta na barra da esquerda copia tudo o que você vê na partida, pronto para colar em qualquer IA e pedir uma análise. Os jogadores aparecem como “Oponente 1”, “Oponente 2”…',
      },
      {
        tag: 'table',
        en: 'Eight new Upkeeper stickers for reactions: laughing, in love, nervous, panicking, whatever, suspicious, scheming and shy.',
        pt: 'Oito stickers novos do Upkeeper nas reações: rindo, apaixonado, nervoso, em pânico, tanto faz, desconfiado, tramando e com vergonha.',
      },
      {
        tag: 'fix',
        en: 'With the hand in a fan, the library, facedown, exile and graveyard show the whole card again.',
        pt: 'Com a mão em leque, o grimório, as viradas, o exílio e o cemitério voltam a mostrar a carta inteira.',
      },
      {
        tag: 'account',
        en: 'Profile showcase: the top of your profile now features a commander with its art, your favorite deck and up to three achievements. Choose them with “Edit showcase” on your profile; without a choice, your most played commander shows up.',
        pt: 'Vitrine no perfil: o topo do seu perfil agora destaca um comandante com a arte dele, o seu deck favorito e até três conquistas. Escolha em “Editar vitrine” no seu perfil; sem escolha, aparece o seu comandante mais jogado.',
      },
      {
        tag: 'table',
        en: 'Hand in a fan: bigger cards in an arc, and the one under the mouse rises and straightens up. Turn it on with the fan button next to your hand, or in the table settings.',
        pt: 'Mão em leque: cartas maiores num arco, e a que está sob o mouse sobe e endireita. Ligue no botão do leque ao lado da mão, ou nas configurações da mesa.',
      },
      {
        tag: 'table',
        en: 'Attached cards open up: hover a creature with auras or equipment and they fan out beside it, closing when you leave. In the table settings, choose whether they peek out above or below the card.',
        pt: 'Cartas presas se abrem: passe o mouse numa criatura com auras ou equipamentos e eles abrem em leque ao lado dela, fechando quando você sai. Nas configurações da mesa, escolha se eles aparecem acima ou abaixo da carta.',
      },
      {
        tag: 'table',
        en: 'Your own symbols: in the card menu → Add symbol → My symbols, create symbols with any emoji and a name. Everyone at the table sees them, with the name on hover, and they are saved to your account.',
        pt: 'Símbolos próprios: no menu da carta → Adicionar símbolo → Meus símbolos, crie símbolos com qualquer emoji e um nome. Todos na mesa veem, com o nome ao passar o mouse, e eles ficam salvos na sua conta.',
      },
      {
        tag: 'table',
        en: 'Send several cards to the library in a random order: select them on the battlefield, in the graveyard or in exile and choose “Top of library (random order)” or “Bottom of library (random order)”. Shift+Y sends the cards selected on the battlefield straight to the bottom. Nobody sees the order, not even you.',
        pt: 'Mande várias cartas para o grimório em ordem aleatória: selecione no campo, no cemitério ou no exílio e escolha “Topo do grimório (ordem aleatória)” ou “Fundo do grimório (ordem aleatória)”. Shift+Y manda as selecionadas do campo direto para o fundo. Ninguém vê a ordem, nem você.',
      },
      {
        tag: 'table',
        en: 'Table notices stand out in blue in the log: new turns, who goes first, who joined or stepped away, votes and the end of the game.',
        pt: 'Os avisos da mesa aparecem em azul no registro: novo turno, quem começa, quem entrou ou se ausentou, votações e o fim da partida.',
      },
    ],
  },
  {
    date: '2026-12-14',
    changes: [
      {
        tag: 'fix',
        en: 'The card menu fits the screen again: it moves up to show every option (like commander tax), scrolls on short screens, and turn face down, put an ability on the stack, target and official rulings became icons at the top.',
        pt: 'O menu da carta voltou a caber na tela: ele sobe para mostrar todas as opções (como a taxa de comandante), rola em telas baixas, e virar para baixo, pôr habilidade na pilha, mirar e regras oficiais viraram ícones no topo.',
      },
      {
        tag: 'table',
        en: 'The battlefield grid can be invisible: in the table settings, turn off “Show the grid lines” and your cards still snap into place, without the lines on the screen.',
        pt: 'A grade do campo pode ficar invisível: nas configurações da mesa, desligue “Mostrar as linhas da grade” e as cartas continuam encaixando, sem as linhas na tela.',
      },
      {
        tag: 'table',
        en: 'Whispers at the table: next to the chat box, pick a player instead of “Everyone” and only that player sees the message (a lock marks it in the chat). The chat also shows who is typing, and “… is whispering to you” only to whoever is getting the whisper.',
        pt: 'Cochicho na mesa: ao lado do campo do chat, escolha um jogador no lugar de “Todos” e só ele vê a mensagem (um cadeado marca no chat). O chat também mostra quem está digitando, e “… está cochichando com você” só para quem vai receber.',
      },
      {
        tag: 'table',
        en: 'Alt+click a card on the table to quote that exact copy in the chat: hovering the link lights up that card, not every card with the same name.',
        pt: 'Alt+clique numa carta da mesa cita aquela cópia no chat: passar o mouse no link acende aquela carta, e não todas com o mesmo nome.',
      },
      {
        tag: 'site',
        en: 'The table list shows the round and how long the game has been going, next to the turn.',
        pt: 'A lista de mesas mostra a rodada e há quanto tempo a partida está rolando, junto do turno.',
      },
      {
        tag: 'site',
        en: 'Table invites look better on WhatsApp, Discord and Telegram: the preview shows the table code, who is seated (with their commander), the open seats and a “Join the table” button, or “Watch” once the game has started.',
        pt: 'O convite da mesa ficou mais bonito no WhatsApp, Discord e Telegram: a prévia mostra o código da mesa, quem está sentado (com o comandante), as vagas e um botão “Entrar na mesa”, ou “Assistir” depois que a partida começou.',
      },
      {
        tag: 'site',
        en: 'Import a deck by link from more sites: besides Archidekt and MTGGoldfish, now Moxfield, EDHREC (user decks and a commander’s average deck), MTGTop8 and Pastebin.',
        pt: 'Importar deck por link de mais sites: além de Archidekt e MTGGoldfish, agora Moxfield, EDHREC (decks de usuários e o deck médio de um comandante), MTGTop8 e Pastebin.',
      },
      {
        tag: 'table',
        en: 'Reactions at the table: the Upkeeper stickers (happy, trophy, thinking, “hurry up”…) and emoji, for the whole table (smiley button in the toolbar) or right on top of a card (card menu → React on this card). They pop up for everyone and fade on their own.',
        pt: 'Reações na mesa: os stickers do Upkeeper (feliz, troféu, pensando, “anda logo”…) e emojis, para a mesa toda (botão da carinha na barra) ou em cima de uma carta (menu da carta → Reagir nesta carta). Aparecem para todos e somem sozinhas.',
      },
      {
        tag: 'table',
        en: 'Grid and boxes on the battlefield: turn on a small, medium or large grid in the table settings and your cards snap into place. “Add to the battlefield → Add a box” draws a box with a name and its own counter (combat, command zone, whatever you like); cards dropped inside it line up on their own, and moving the box takes them along.',
        pt: 'Grade e caixas no campo: ligue uma grade pequena, média ou grande nas configurações da mesa e as cartas encaixam no lugar. “Adicionar ao campo → Adicionar uma caixa” desenha uma caixa com nome e contador próprio (combate, zona de comando, o que quiser); as cartas soltas dentro dela se arrumam sozinhas, e mover a caixa leva as cartas junto.',
      },
      {
        tag: 'table',
        en: 'Sort your hand with one button: by type, by color or by mana value (lands always go last).',
        pt: 'Ordene a mão com um botão: por tipo, por cor ou por custo (os terrenos ficam sempre no fim).',
      },
      {
        tag: 'table',
        en: 'Reveal until found, for cascade and discover: in the library menu, cards flip one by one into a row everyone sees, with a slot to flip one more. Send each one wherever you want and put the rest on the bottom in a random order.',
        pt: 'Revelar até achar, para cascata e descobrir: no menu do grimório, as cartas viram uma a uma numa fileira que todos veem, com uma vaga para virar mais uma. Mande cada uma para onde quiser e ponha o resto no fundo em ordem aleatória.',
      },
      {
        tag: 'table',
        en: 'Take a card from an opponent’s library (for cards that steal from it): ask for the top N or the whole library, and choose where it goes: face up in their exile for you to play, face down on your side, or straight onto your battlefield under your control. They allow or refuse.',
        pt: 'Pegar uma carta do grimório de um oponente (para as cartas que roubam do grimório): peça as N do topo ou o grimório todo e escolha para onde ela vai: virada para cima no exílio dele, para você jogar; virada para baixo do seu lado; ou direto no seu campo, sob o seu controle. Ele permite ou recusa.',
      },
      {
        tag: 'table',
        en: 'Clone up to 10 copies at once: the card menu now has a number next to “Clone”.',
        pt: 'Clone até 10 cópias de uma vez: o menu da carta ganhou um número ao lado de “Clonar”.',
      },
      {
        tag: 'table',
        en: 'Pay the cost in one click: cards in your hand show their mana cost, the ones your mana can’t pay are dimmed, and the “Pay” button taps the right lands (and uses your open mana). Works for your commander too, tax included. Prefer it as before? Turn it off with the coins button in the toolbar (Shift+M) or in the table settings.',
        pt: 'Pague o custo num clique: as cartas da mão mostram o custo, as que a sua mana não paga ficam apagadas, e o botão “Pagar” vira os terrenos certos (e usa a mana em aberto). Vale também para o comandante, com o imposto. Prefere como era antes? Desligue no botão das moedas da barra (Shift+M) ou nas configurações da mesa.',
      },
      {
        tag: 'table',
        en: 'An opponent’s life now flashes green when it goes up and red when it goes down, so no damage goes unnoticed.',
        pt: 'A vida dos oponentes agora pisca verde quando sobe e vermelho quando desce, para nenhum dano passar despercebido.',
      },
      {
        tag: 'table',
        en: 'The turn a card arrived where it is (T5 in the corner), on the battlefield, in the graveyard and in exile: right-click a card → Show the turn it arrived (or Shift+T over it), or turn it on for every card with the clock button in the toolbar (Shift+T) or in the table settings.',
        pt: 'O turno em que a carta chegou onde está (T5 no canto), no campo, no cemitério e no exílio: botão direito na carta → Mostrar o turno em que chegou (ou Shift+T sobre ela), ou ligue para todas as cartas no botão do relógio da barra (Shift+T) ou nas configurações da mesa.',
      },
    ],
  },
  {
    date: '2026-12-13',
    changes: [
      {
        tag: 'site',
        en: 'The tutorial now has its own tab, “Learn”, at the top of the site, with a little gold dot until you finish it. It is a quick game against the Upkeeper that teaches the basics of Magic.',
        pt: 'O tutorial ganhou aba própria, “Aprender”, no alto do site, com um pontinho dourado até você terminar. É uma partida rápida contra o Upkeeper que ensina o básico de Magic.',
      },
      {
        tag: 'site',
        en: 'New logo: the fan of cards gave way to the Upkeeper himself, his hat and glowing eyes, at the top of the site, on the browser tab, on the card backs and in the scanner app icon.',
        pt: 'Logo nova: o leque de cartas deu lugar ao próprio Upkeeper, com o chapéu e os olhos brilhando, no alto do site, na aba do navegador, no verso das cartas e no ícone do app do scanner.',
      },
      {
        tag: 'site',
        en: 'The Upkeeper now has a face: our mascot, a little keeper of the table with a lantern-hourglass. In the tutorial he changes expression as he teaches (proud when he plays, grumpy when he takes damage) and hands you the trophy when you win. He also shows up on the “page not found” screen.',
        pt: 'O Upkeeper ganhou rosto: o nosso mascote, um pequeno guardião da mesa com a sua ampulheta. No tutorial ele muda de expressão enquanto ensina (convencido quando joga, bravo quando leva dano) e entrega o troféu quando você vence. Ele também aparece na tela de “página não encontrada”.',
      },
    ],
  },
  {
    date: '2026-12-12',
    changes: [
      {
        tag: 'table',
        en: 'My AI at casual tables: whoever opens a casual table can bring their AI to a free seat before the first turn (say, three people and an AI for a game of four) and pick its deck. It plays against everyone, shows as “AI of …” at the table and in the list of tables, and anyone’s Alert makes it wait. A game with an AI does not count for anything: ranking, rating, achievements or replay.',
        pt: 'Minha IA em mesa casual: quem abre uma mesa casual pode pôr a própria IA num lugar vazio antes do primeiro turno (três pessoas e uma IA para fechar quatro, por exemplo) e escolher o deck dela. Ela joga contra todos, aparece como “IA de …” na mesa e na lista de mesas, e o Alerta de qualquer jogador faz ela esperar. Partida com IA não conta para nada: ranking, rating, conquistas nem rever.',
      },
      {
        tag: 'table',
        en: 'My AI (beta), for supporters: play practice games against your own AI. Create it in My account, connect Claude, ChatGPT or any assistant that supports MCP, and press “Hand this seat to my AI” at a practice table. It plays the second seat with the deck you load for it, sees only what an opponent would see, tells you the damage instead of changing your life, and waits when you press Alert. Its battlefield organizes itself as cards come and go. It uses your own AI subscription.',
        pt: 'Minha IA (beta), para apoiadores: jogue treinos contra a sua própria IA. Crie a sua em Minha conta, conecte o Claude, o ChatGPT ou qualquer assistente com MCP e aperte “Entregar este lugar à minha IA” numa mesa de treino. Ela joga no segundo lugar com o deck que você carregar para ela, vê só o que um oponente veria, avisa o dano em vez de mexer na sua vida e espera quando você aperta Alerta. O campo dela se organiza sozinho quando entram e saem cartas. Ela usa a sua própria assinatura de IA.',
      },
      {
        tag: 'table',
        en: 'Concede: the flag button on the left bar takes you out of the game (or say you were eliminated). You get an OUT badge with your place, your turns are skipped and the game goes on with whoever is left; when only one player (or team) remains, the game ends with them winning, no confirmation needed. Every player’s place is saved and shows in the game summary and in My history.',
        pt: 'Desistir: o botão da bandeira na barra da esquerda tira você da partida (ou avisa que você foi eliminado). Você ganha o selo OUT com a sua colocação, os seus turnos são pulados e a partida segue com quem sobrou; quando resta um jogador (ou uma dupla), a partida acaba com a vitória dele, sem precisar de confirmação. A colocação de cada um fica guardada e aparece no resumo da partida e em Meu histórico.',
      },
      {
        tag: 'table',
        en: 'Two-Headed Giant: open a table with “2x2” for two teams of two. Each team shares 60 life (and poison), takes its turn together and wins or loses together; pick your team at the table before the first turn. The win counts for both partners.',
        pt: 'Two-Headed Giant: abra uma mesa com “2x2” para duas duplas. Cada dupla divide 60 de vida (e o veneno), joga o turno junta e ganha ou perde junta; escolha a sua dupla na mesa antes do primeiro turno. A vitória conta para os dois parceiros.',
      },
      {
        tag: 'table',
        en: 'Pen: draw on any battlefield and everyone sees the line as you draw it (the pen button on the left bar, or Shift + O; Esc puts it away). Lines fade on their own after a few seconds.',
        pt: 'Caneta: desenhe em qualquer campo e todos veem o traço enquanto você desenha (o botão da caneta na barra da esquerda, ou Shift + O; Esc guarda). Os traços somem sozinhos depois de alguns segundos.',
      },
      {
        tag: 'table',
        en: 'Planeswalker loyalty on the battlefield is now a small number in the bottom corner, where the card prints it, instead of a label covering the whole card.',
        pt: 'A lealdade dos planeswalkers no campo agora é um número pequeno no canto de baixo, onde a carta imprime, em vez de uma etiqueta cobrindo a carta inteira.',
      },
      {
        tag: 'site',
        en: 'Sharing a deck link on WhatsApp, Discord, X or Telegram now shows a preview with the commander and a summary of the deck (colors, cards, bracket, power and price). Custom commander art and the deck’s battlefield background show up there too.',
        pt: 'Compartilhar o link de um deck no WhatsApp, Discord, X ou Telegram agora mostra uma prévia com o comandante e um resumo do deck (cores, cartas, bracket, poder e valor). A arte personalizada do comandante e o fundo do campo do deck aparecem nela também.',
      },
      {
        tag: 'site',
        en: 'New for supporters: a banner on your public profile, the poll of the month on the Support page (the result goes to #novidades), a supporters-only channel on Discord, the Founder badge in the ranking and at the table, and credit here in the news when your idea becomes a feature.',
        pt: 'Novidades para apoiadores: banner no perfil público, enquete do mês na página Apoie (o resultado sai no #novidades), canal só de apoiadores no Discord, selo de Fundador no ranking e na mesa, e crédito aqui nas novidades quando a sua ideia vira recurso.',
      },
      {
        tag: 'site',
        en: 'Your username in Upkeeper posts (social media and Discord) and on the supporters wall is now on by default. Don’t want to appear? Turn it off in My account.',
        pt: 'Seu nome de usuário nos posts do Upkeeper (redes sociais e Discord) e no mural de apoiadores agora vem ligado. Não quer aparecer? Desligue em Minha conta.',
      },
      {
        tag: 'site',
        en: 'Leagues: all rounds are drawn when the tournament starts, so each pod plays whenever its players can, in any order. The page shows how many games have been played.',
        pt: 'Ligas: todas as rodadas são sorteadas quando o torneio começa, e cada pod joga quando o pessoal puder, em qualquer ordem. A página mostra quantas partidas já foram jogadas.',
      },
      {
        tag: 'table',
        en: 'Fixed: whoever dropped connection several times in a row (phone switching networks) got stuck on "Too many actions or tabs" and could not get back to the table. Now the newest connection takes the place of the oldest.',
        pt: 'Corrigido: quem caía várias vezes seguidas (celular trocando de rede) ficava preso em "Ações ou abas demais" e não conseguia voltar para a mesa. Agora a conexão nova toma o lugar da mais antiga.',
      },
      {
        tag: 'site',
        en: 'More Discord: a voice room for your table (Invite friends > Create a voice room), the "Call players" post now updates by itself with the seats, the game in progress and the result, the bot’s /desafiar opens a 1v1 and calls the person, Linked Roles show your games and rating on your Discord profile, and every Monday a summary of the week goes to #resultados-e-replays.',
        pt: 'Mais Discord: sala de voz para a sua mesa (Convidar amigos > Criar sala de voz), o post do "Chamar no Discord" agora se atualiza sozinho com as vagas, a partida em andamento e o resultado, o /desafiar do bot abre um 1v1 e chama a pessoa, os Linked Roles mostram suas partidas e rating no perfil do Discord e toda segunda sai o resumo da semana no #resultados-e-replays.',
      },
      {
        tag: 'site',
        en: 'Supporting the site is easier to find: a "Support us" button at the top of every page (a heart on phones), a shortcut in the account menu and an invitation on the home page that you can hide.',
        pt: 'Ficou mais fácil achar como apoiar o site: o botão "Apoie" no topo de todas as páginas (um coração no celular), um atalho no menu da conta e um convite na página inicial que dá para esconder.',
      },
      {
        tag: 'table',
        en: 'When a game is confirmed, the final table stays on screen to look at, with the summary to share as an image or post on Discord, instead of jumping straight to the result page.',
        pt: 'Quando a partida é confirmada, a mesa final continua na tela para olhar, com o resumo para compartilhar como imagem ou postar no Discord, em vez de pular direto para a página do resultado.',
      },
      {
        tag: 'table',
        en: 'Watch a table even when it has free seats: the eye button next to Join in the open tables list, "Just watch" on Discord posts, and, already seated before the game starts, "Watch instead of playing" frees your seat and keeps you watching.',
        pt: 'Dá para assistir a uma mesa mesmo com lugar livre: o botão de olho ao lado de Entrar na lista de mesas abertas, "Só assistir" nos posts do Discord e, já sentado antes de a partida começar, "Assistir em vez de jogar" libera o seu lugar e você continua assistindo.',
      },
      {
        tag: 'site',
        en: 'Donating by Pix is now instant: choose the amount, pay the Pix generated just for you and the supporter perks turn on by themselves in seconds, no more "I donated" and waiting. Gifts for a friend work the same way.',
        pt: 'Doar por Pix agora é na hora: escolha o valor, pague o Pix gerado só para você e os perks de apoiador ligam sozinhos em segundos, sem "Já doei" nem espera. Presente para um amigo funciona do mesmo jeito.',
      },
      {
        tag: 'site',
        en: 'More Discord: boost the Upkeeper server and, with Discord connected to your account, you are a supporter on the site while the boost lasts. Turn on Discord direct messages in My account to hear when your tournament match is ready or a friend invites you to a table. And the bot’s new /mesa command opens a table and gives you the link.',
        pt: 'Mais Discord: impulsione o servidor do Upkeeper e, com o Discord conectado na conta, você é apoiador no site enquanto o impulso durar. Ative os avisos por mensagem direta em Minha conta para saber quando sua partida de torneio está pronta ou quando um amigo te convida para uma mesa. E o comando novo /mesa do bot abre uma mesa e te dá o link.',
      },
      {
        tag: 'account',
        en: 'Upkeeper now has a Discord server! Connect Discord in My account and join it from there: supporters and founders get their role in the server automatically.',
        pt: 'O Upkeeper agora tem servidor no Discord! Conecte o Discord em Minha conta e entre por lá: apoiadores e fundadores recebem o cargo no servidor sozinhos.',
      },
      {
        tag: 'site',
        en: 'The site and the Discord server now talk: “Call players on Discord” in the table’s Invite friends window, “Post on Discord” when sharing a game summary or your year recap, news and open tournaments posted automatically (the winner gets the Champion role), and the bot’s /carta, /perfil and /ranking commands.',
        pt: 'O site e o servidor do Discord agora conversam: “Chamar no Discord” na janela de convidar amigos da mesa, “Postar no Discord” ao compartilhar o resumo da partida ou a retrospectiva, novidades e torneios abertos postados sozinhos (quem ganha leva o cargo Campeão) e os comandos /carta, /perfil e /ranking do bot.',
      },
      {
        tag: 'table',
        en: 'New table option: “Count rating”. Turn it off for a casual game: the win still counts in the rankings, but nobody’s rating goes up or down. Tables without rating show “No rating” in the list and at the table.',
        pt: 'Opção nova ao abrir a mesa: “Contar rating”. Desligue para uma partida sem compromisso: a vitória ainda conta no ranking, mas o rating de ninguém sobe nem desce. Mesas sem rating mostram “Sem rating” na lista e na mesa.',
      },
    ],
  },
  {
    date: '2026-12-11',
    changes: [
      {
        tag: 'account',
        en: 'Supporter perks can now be for life: a lifetime supporter never needs to renew, and the perks card on your account says “Lifetime supporter” instead of a date. Supporters with a date now see the full date (year included) until which their perks are active.',
        pt: 'Os perks de apoiador agora podem ser vitalícios: o apoiador vitalício nunca precisa renovar, e o cartão de perks na sua conta mostra “Apoiador vitalício” em vez de uma data. Quem tem data agora vê até quando os perks valem com o dia completo (com o ano).',
      },
      {
        tag: 'table',
        en: 'Peek at the other face of a double-faced card on the battlefield without turning it: Shift + L on the card (or “Peek at the other face” in its menu). Only you see it, with a blue outline and an eye on the card; for everyone else it stays as it is on the table. Shift + L again goes back, and turning the card for real (L) ends the peek.',
        pt: 'Espie a outra face de uma carta de duas faces no campo sem virar ela na mesa: Shift + L sobre a carta (ou “Espiar a outra face” no menu dela). Só você vê, com contorno azul e um olho na carta; para os outros ela continua como está na mesa. Shift + L de novo volta, e virar a carta de verdade (L) acaba com a espiada.',
      },
    ],
  },
  {
    date: '2026-12-10',
    changes: [
      {
        tag: 'site',
        en: 'Year in review 2026: your year on Upkeeper in story-style screens. Games, wins and hours at the table, your commander and card of the year, your colors, your table partner, nemesis and favorite victim, records (fastest win, biggest comeback, longest game, winning streak), luck with the dice and the achievements of the year. Each screen becomes an image to post (Instagram stories, WhatsApp status), and other players only appear in it by name if they allowed it. Also new: Upkeeper in numbers, the whole site’s year (most played commanders, precons and cards, colors at the table and records), open to everyone. Find it at /recap, on the home page, in the account menu and on your profile.',
        pt: 'Retrospectiva 2026: o seu ano no Upkeeper em telas no estilo stories. Partidas, vitórias e horas de mesa, o comandante e a carta do ano, suas cores, seu parceiro de mesa, seu nêmesis e seu freguês, recordes (vitória mais rápida, maior virada, partida mais longa, sequência de vitórias), a sorte nos dados e as conquistas do ano. Cada tela vira uma imagem para postar (stories do Instagram, status do WhatsApp), e outros jogadores só aparecem nela pelo nome se autorizaram. E também o Upkeeper em números, o ano do site inteiro (comandantes, precons e cartas mais jogados, as cores na mesa e os recordes), aberto a todos. Fica em /recap, na página inicial, no menu da conta e no seu perfil.',
      },
      {
        tag: 'privacy',
        en: 'For the year in review, the site keeps your numbers from each game on the virtual table (the cards you played, tokens, dice and coins, your lowest life and how long it lasted) after the game’s replay expires. Only you see them, they come in your account data export and they are deleted with your account. The privacy page explains it.',
        pt: 'Para a retrospectiva, o site guarda os seus números de cada partida na mesa virtual (as cartas que você jogou, fichas, dados e moedas, a sua menor vida e quanto durou) depois que o rever da partida expira. Só você vê, eles vêm na exportação dos dados da conta e são apagados junto com a conta. A página de privacidade explica.',
      },
      {
        tag: 'table',
        en: 'Card shortcuts now cover about half of the precon cards (51%, up from 41%). New buttons: +N/+N until end of turn on a target, on the card itself or on all your creatures (it wears off when the next turn starts, and the power/toughness box gets a blue outline while it lasts); counters of any kind on the card itself (charge, oil, time…), monstrosity, adapt and bolster; exile and return (blink); token copies, populate included; a player of your choice loses life; exile the top cards of your library to play them; counter the spell on top of the stack; become the monarch or take the initiative; untap all your lands or creatures; and put a target into its owner’s library (on top, on the bottom or shuffled in; a commander goes to the command zone). Cards that enter with counters (Fertilid, modular, fading, the Vivid lands) now come in with them.',
        pt: 'Os atalhos de carta agora cobrem cerca de metade das cartas dos precons (51%, antes 41%). Botões novos: +N/+N até o fim do turno num alvo, na própria carta ou em todas as suas criaturas (some quando o próximo turno começa, e a caixa de força/resistência fica com contorno azul enquanto dura); marcadores de qualquer tipo na própria carta (carga, óleo, tempo…), monstruosidade, adaptar e reforçar; exilar e devolver (blink); fichas que copiam, inclusive povoar; um jogador escolhido perde vida; exilar cartas do topo do grimório para jogar; anular a mágica do topo da pilha; virar o monarca ou pegar a iniciativa; desvirar todos os seus terrenos ou criaturas; e mandar um alvo para o grimório do dono (no topo, no fundo ou embaralhado; o comandante vai para a zona de comando). Cartas que entram com marcadores (Fertilid, modular, desvanecer, os terrenos Vivid) agora já entram com eles.',
      },
      {
        tag: 'fix',
        en: 'Card shortcuts: wheels (each player discards their hand and draws seven) no longer offer “draw 7” to you alone, “draw a card for each…” asks how many, and tapping or untapping with a shortcut no longer changes your mana (untapping a Forest with an Elf lets you tap it for mana again, and tapping a land to use its ability doesn’t add mana).',
        pt: 'Atalhos de carta: as rodas (cada jogador descarta a mão e compra sete) não oferecem mais “comprar 7” só para você, “compre uma carta para cada…” pergunta quantas, e virar ou desvirar com um atalho não mexe mais na sua mana (desvirar uma Floresta com um Elfo deixa virar de novo para gerar mana, e virar um terreno para usar a habilidade dele não soma mana).',
      },
      {
        tag: 'site',
        en: 'Android app, more for in-person games: a Commander life counter for 2 to 6 players (commander damage, poison, tax, energy, the d20 to see who starts, dice and coin) that can record the game in your playgroup ranking; card lookup by name or camera with rulings, price and how many you own; a value mode in the scanner that adds up a pile of cards without saving anything; deal precons for the table; and tournaments (sign up, see the bracket and go to your match). In the deck editor, the mana curve, bracket, power and card roles, plus sharing the list. New My account screen with photo, username and every achievement with its progress, and notifications on the phone for friend requests, table invites, playgroups and tournament matches.',
        pt: 'App Android, mais para o jogo presencial: contador de vida de Commander de 2 a 6 jogadores (dano de comandante, veneno, taxa, energia, o d20 de quem começa, dados e moeda) que pode registrar a partida no ranking do seu grupo de jogo; consulta de carta pelo nome ou pela câmera, com regras, preço e quantas você tem; modo valor no scanner, que soma uma pilha de cartas sem salvar nada; sorteio de precons para a mesa; e torneios (inscrição, chave e ir para a sua partida). No editor de deck, curva de mana, bracket, poder e funções das cartas, e compartilhar a lista. Nova tela Minha conta com foto, nome de usuário e todas as conquistas com o progresso, e notificações no celular para pedido de amizade, convite para mesa, grupos e partidas de torneio.',
      },
      {
        tag: 'site',
        en: 'Playgroups: games recorded in person with the Android app’s life counter now count in the group ranking and show up in the group’s games as “in person”.',
        pt: 'Grupos de jogo: as partidas registradas no presencial pelo contador de vida do app Android agora contam no ranking do grupo e aparecem nas partidas do grupo como “presencial”.',
      },
      {
        tag: 'site',
        en: 'Android app: sign in with Google or Discord, create an account and ask for a new password right in the app. New Community tab with your profile, history, ranking (rating, most wins and the season), friends and playgroups; a playgroup invite link opens straight in the app. You can also open booster packs (with vibration on the rares and mythics, no account needed) and import your collection from ManaBox, Moxfield and others.',
        pt: 'App Android: entre com Google ou Discord, crie a conta e peça uma senha nova direto no app. Nova aba Comunidade com o seu perfil, histórico, ranking (rating, mais vitórias e a temporada), amigos e grupos de jogo; o link de convite de um grupo abre direto no app. Dá também para abrir boosters (com vibração nas raras e míticas, sem precisar de conta) e importar a coleção do ManaBox, Moxfield e outros.',
      },
      {
        tag: 'privacy',
        en: 'Privacy policy updated for the Android app: you can now create an account in it (your email is encrypted on the phone before it goes to the server, as on the site) and sign in with Google or Discord the same way as the site. Optional notifications go through the Expo push service and Google’s Firebase, carrying only a short title, a username and the screen to open.',
        pt: 'Política de privacidade atualizada para o app Android: agora dá para criar a conta nele (o email é criptografado no celular antes de ir para o servidor, como no site) e entrar com Google ou Discord do mesmo jeito que no site. As notificações, opcionais, passam pelo serviço de push da Expo e pelo Firebase do Google, levando só um título curto, um nome de usuário e a tela a abrir.',
      },
    ],
  },
  {
    date: '2026-12-09',
    changes: [
      {
        tag: 'table',
        en: 'Soundboard: the new stop button (the square at the top of the soundboard) silences, only for you, the sounds that are playing. Muting the soundboard or turning off the table’s sound now also cuts the sounds already playing, and the volume slider changes them too. And the site’s sounds can now be longer than a few seconds.',
        pt: 'Soundboard: o botão novo de parar (o quadrado no alto do soundboard) cala, só para você, os sons que estão tocando. Mutar o soundboard ou desligar o som da mesa agora também corta os sons que já estavam tocando, e o controle de volume passa a valer para eles. E os sons do site agora podem durar mais que alguns segundos.',
      },
    ],
  },
  {
    date: '2026-12-07',
    changes: [
      {
        tag: 'site',
        en: 'Pre-release tournaments: when creating a tournament, choose “Pre-release” and a set. Everyone who signs up gets a kit with 6 packs and a foil promo (a rare or mythic of the set), drawn by the server, opens them with the pack-opening animation and builds a 40-card deck with the kit and as many basic lands as they want (with a button that suggests the lands). When everyone is ready, the organizer starts a 1v1 knockout bracket: each match’s table opens with the right players, the pre-release deck loaded and 20 life.',
        pt: 'Torneios de pré-release: ao criar um torneio, escolha “Pré-release” e uma coleção. Cada inscrito ganha um kit com 6 pacotes e uma promo foil (uma rara ou mítica da coleção), sorteado pelo servidor, abre tudo com a animação de abrir boosters e monta um deck de 40 cartas com o kit e quantos terrenos básicos quiser (com um botão que sugere os terrenos). Quando todos estiverem prontos, o organizador começa uma chave eliminatória 1v1: a mesa de cada partida abre com os jogadores certos, o deck do pré-release carregado e 20 de vida.',
      },
      {
        tag: 'site',
        en: 'New tournament bracket: matches line up as a real bracket, with lines leading each winner to the next match (gold along the winner’s path), players’ photos, your matches highlighted, a “Live” mark with Play or Watch on matches being played, and the champion’s trophy at the end.',
        pt: 'Chave nova nos torneios: as partidas ficam como numa chave de verdade, com linhas levando cada vencedor à próxima partida (douradas no caminho de quem venceu), a foto dos jogadores, as suas partidas em destaque, a marca “Ao vivo” com Jogar ou Assistir nas partidas em andamento e o troféu do campeão no fim.',
      },
      {
        tag: 'site',
        en: 'Open boosters, just for fun (in the footer and in your account menu): pick any set and how many packs, up to a whole box, tear each one open and flip the cards one by one. Rares and mythics shake, shine and explode in sparks, foils get a holographic sheen that follows the mouse, and special arts and double-faced cards get their own effect. At the end, a summary with your best pull and the value in dollars from Scryfall. Nothing is saved and nothing goes into your collection; sound is optional.',
        pt: 'Abrir boosters, só por diversão (no rodapé e no menu da sua conta): escolha qualquer coleção e quantos pacotes, até uma caixa inteira, rasgue cada um e vire as cartas uma a uma. Raras e míticas tremem, brilham e explodem em faíscas, os foils ganham um brilho holográfico que segue o mouse, e as artes especiais e as cartas de dupla face têm efeito próprio. No fim, um resumo com a melhor carta e o valor em dólares do Scryfall. Nada é salvo e nada vai para a sua coleção; o som é opcional.',
      },
      {
        tag: 'site',
        en: 'Cube draft (in your account menu): build a cube by pasting a card list or importing it from CubeCobra, open a draft and send the link to your friends. Packs go around the table, everyone picks at their own pace, and whoever opened the draft can pick for someone who stepped away. Then build your deck from your picks with basic lands and play it at the draft’s table: it loads by itself. Classic cube (40 cards, 20 life) or Commander cube, with commanders in the packs.',
        pt: 'Draft de cubo (no menu da sua conta): monte um cubo colando uma lista ou importando do CubeCobra, abra um draft e mande o link para os amigos. Os pacotes giram pela mesa, cada um escolhe no seu ritmo, e quem abriu o draft pode escolher por quem se ausentou. Depois monte o deck com as suas escolhas e terrenos básicos e jogue na mesa do draft: ele entra sozinho. Cubo clássico (40 cartas, 20 de vida) ou cubo de Commander, com comandantes nos pacotes.',
      },
      {
        tag: 'privacy',
        en: 'Privacy policy: importing a cube from CubeCobra sends only the cube’s address to CubeCobra; drafts are deleted 14 days after their last change.',
        pt: 'Política de privacidade: importar um cubo do CubeCobra manda só o endereço do cubo para o CubeCobra; os drafts são apagados 14 dias depois da última mudança.',
      },
      {
        tag: 'table',
        en: 'Visual stack on the table: cast a card (Shift + Space on it, or “Cast” in its menu) and it goes to the stack in the corner of the battlefield, with responses on top. Anyone resolves from the top down with one click: permanents enter the battlefield, instants and sorceries go to the graveyard. Each item can also be countered, returned to hand, exiled or put on top of the library, and Shift + Space on a battlefield card puts one of its abilities on the stack.',
        pt: 'Pilha (stack) visual na mesa: lance uma carta (Shift + Espaço sobre ela, ou “Lançar” no menu dela) e ela vai para a pilha no canto do campo, com as respostas por cima. Qualquer um resolve de cima para baixo com um clique: permanentes entram no campo, instantâneas e feitiços vão para o cemitério. Cada item também pode ser anulado, devolvido à mão, exilado ou posto no topo do grimório, e Shift + Espaço sobre uma carta do campo põe uma habilidade dela na pilha.',
      },
      {
        tag: 'table',
        en: 'Planechase and Archenemy on the table (in “Add to the battlefield”): a planar deck for the whole table, with the current plane in view for everyone, the planar die (it counts the extra mana of each roll in the turn) and planeswalk; and a scheme deck for the archenemy, with ongoing schemes in view until abandoned. Pick the cards or draw a random deck, straight from Scryfall.',
        pt: 'Planechase e Archenemy na mesa (em “Adicionar ao campo”): um deck de planos para a mesa toda, com o plano atual à vista de todos, o dado planar (ele conta a mana a mais de cada rolagem no turno) e o planeswalk; e um deck de esquemas para o arqui-inimigo, com os esquemas contínuos à vista até serem abandonados. Escolha as cartas ou sorteie um deck, direto do Scryfall.',
      },
      {
        tag: 'table',
        en: 'Official rulings of any card: press Q over a card on the table or in the deckbuilder (or use “Official rulings” in its menu) to read Wizards’ clarifications, from Scryfall, without leaving the game.',
        pt: 'Regras oficiais de qualquer carta: aperte Q sobre uma carta na mesa ou no deckbuilder (ou use “Regras oficiais” no menu dela) para ler os esclarecimentos da Wizards, do Scryfall, sem sair do jogo.',
      },
      {
        tag: 'site',
        en: 'Playgroups (in your account menu): a fixed group with its own ranking, the history of the games among you and the decks each one plays. Create a group and send the invite link; every table game in which all the players are in the group counts.',
        pt: 'Grupos de jogo (no menu da sua conta): um grupo fixo com ranking próprio, o histórico das partidas entre vocês e os decks de cada um. Crie um grupo e mande o link de convite; conta toda partida de mesa em que todos os jogadores são do grupo.',
      },
      {
        tag: 'site',
        en: 'Print proxies: on a deck’s page (export menu) or in the deckbuilder, open a sheet with the cards at real size, 9 per page with cut lines, ready to print or save as PDF, to test the deck at a physical table before buying.',
        pt: 'Imprimir proxies: na página do deck (menu de exportar) ou no deckbuilder, abra uma folha com as cartas em tamanho real, 9 por página com linhas de corte, pronta para imprimir ou salvar em PDF, para testar o deck na mesa física antes de comprar.',
      },
      {
        tag: 'fix',
        en: 'The maybeboard of a saved deck no longer disappears: if Scryfall was down when you opened the deck to edit, or a card wasn’t found, saving used to erase the maybeboard. Now the cards that didn’t load are kept as they were (on the site, in the phone scanner and in the Android app), and the card search tries again by itself when Scryfall is busy.',
        pt: 'O maybeboard de um deck salvo não some mais: se o Scryfall estava fora do ar ao abrir o deck para editar, ou uma carta não era encontrada, salvar apagava o maybeboard. Agora as cartas que não carregaram ficam como estavam (no site, no scanner do celular e no app Android), e a busca de cartas tenta de novo sozinha quando o Scryfall está ocupado.',
      },
      {
        tag: 'speed',
        en: 'Deckbuilder: grouping by role (ramp, draw, removal…) now only asks the server about the cards you just added, instead of the whole list on every change.',
        pt: 'Deckbuilder: agrupar por função (ramp, compra, remoção…) agora só consulta o servidor sobre as cartas que você acabou de adicionar, em vez da lista inteira a cada mudança.',
      },
      {
        tag: 'fix',
        en: 'Cards on the table no longer stay blank when their image fails to load (unstable connection, Scryfall busy): the site waits a moment and tries again by itself, and right away when the connection comes back.',
        pt: 'As cartas da mesa não ficam mais em branco quando a imagem falha (conexão instável, Scryfall ocupado): o site espera um pouco e tenta de novo sozinho, e na hora quando a conexão volta.',
      },
      {
        tag: 'fix',
        en: 'The table no longer looks frozen after your phone sleeps or the Wi-Fi changes: if the server stops answering, it reconnects by itself within seconds, and right away when you come back to the tab or the internet returns. A click made while it reconnects now shows a warning instead of doing nothing.',
        pt: 'A mesa não parece mais travada depois que o celular dorme ou o Wi-Fi troca: se o servidor parar de responder, ela reconecta sozinha em segundos, e na hora quando você volta para a aba ou a internet retorna. Um clique feito durante a reconexão agora mostra um aviso, em vez de não fazer nada.',
      },
      {
        tag: 'speed',
        en: 'Cards show up faster on the table: the site now also loads your opponents’ cards in advance (once their decks are revealed), and your cards at the size the hand uses, so a drawn or played card appears right away.',
        pt: 'As cartas aparecem mais rápido na mesa: o site agora também carrega antes as cartas dos adversários (quando os decks são revelados), e as suas no tamanho que a mão usa, então a carta comprada ou jogada aparece na hora.',
      },
    ],
  },
  {
    date: '2026-12-05',
    changes: [
      {
        tag: 'site',
        en: 'Upkeeper Scanner, the phone app: open upkeeper.online/app on your phone (and add it to the home screen) and point the camera at your cards. It reads the name and, on cards from 2015 on, the set and number, so the exact printing (English or Portuguese) goes into a list with its price; then save them all to your collection or to a deck. The app also lets you browse your collection and build decks, with a ✓ on the cards you own. On a computer, the My collection page shows a QR code to open it.',
        pt: 'Upkeeper Scanner, o app do celular: abra upkeeper.online/app no celular (e adicione à tela inicial) e aponte a câmera para as suas cartas. Ele lê o nome e, nas cartas de 2015 em diante, a edição e o número, então entra a edição exata (em inglês ou português) numa lista, com o preço; depois é só salvar tudo na sua coleção ou num deck. O app também mostra a sua coleção e monta decks, com um ✓ nas cartas que você tem. No computador, a página Minha coleção mostra um QR code para abrir.',
      },
      {
        tag: 'privacy',
        en: 'Privacy policy updated for the scanner: the camera is used only while the scanner is open, and the images are read on the phone itself, never stored or sent anywhere. Only the text read (name, set and number) goes to the Scryfall search.',
        pt: 'Política de privacidade atualizada para o scanner: a câmera só é usada com o scanner aberto, e as imagens são lidas no próprio celular, sem ser gravadas nem enviadas a ninguém. Só o texto lido (nome, edição e número) vai para a busca do Scryfall.',
      },
    ],
  },
  {
    date: '2026-11-30',
    changes: [
      {
        tag: 'table',
        en: 'Counters and notes on cards in your graveyard and exile: click the card in the pile (time counters for suspend, “exiled by Myra”, anything). Everyone sees them, and a small number on the pile shows how many cards are marked. They go away when the card leaves the pile.',
        pt: 'Marcadores e notas nas cartas do seu cemitério e exílio: clique na carta na pilha (marcadores de tempo do suspender, “exilada pela Myra”, o que precisar). Todos veem, e um número pequeno na pilha mostra quantas cartas estão marcadas. Somem quando a carta sai da pilha.',
      },
      {
        tag: 'table',
        en: 'Random card from your hand: the new die button in the toolbar reveals, discards or exiles a card at random. The server draws it and the whole table watches the draw run through the card backs before the card flips.',
        pt: 'Carta aleatória da mão: o novo botão de dado na barra revela, descarta ou exila uma carta ao acaso. O servidor sorteia e a mesa toda vê o sorteio passando pelos versos até a carta virar.',
      },
      {
        tag: 'table',
        en: 'Attraction deck (Unfinity), for commanders like Myra the Magnificent: “Add to the battlefield → Attraction deck” builds a separate mini-library of Attractions from Scryfall (or 10 at random). Then “Open an Attraction” puts the top one onto your battlefield and “Roll to visit” rolls a d6 and shows which Attractions light up, with a reminder on the ones with a Midway counter.',
        pt: 'Deck de Atrações (Unfinity), para comandantes como Myra the Magnificent: “Adicionar ao campo → Deck de Atrações” monta um mini-grimório separado com Atrações do Scryfall (ou 10 aleatórias). Depois, “Abrir uma Atração” põe a do topo no seu campo e “Rolar para visitar” rola um d6 e mostra quais Atrações acendem, com um lembrete nas que têm marcador Midway.',
      },
      {
        tag: 'table',
        en: 'Select several cards in your graveyard or exile and move them all at once: “Select” in the pile window (or Ctrl/Shift + click), then Exile, Graveyard, Hand or the top/bottom of the library. “Select all” respects the type filter, so you can exile every creature in your graveyard in two clicks.',
        pt: 'Selecione várias cartas do seu cemitério ou exílio e mova todas de uma vez: “Selecionar” na janela da pilha (ou Ctrl/Shift + clique), depois Exílio, Cemitério, Mão ou topo/fundo do grimório. O “Selecionar todas” respeita o filtro por tipo, então dá para exilar todas as criaturas do cemitério em dois cliques.',
      },
      {
        tag: 'fix',
        en: 'Cards no longer flicker under the mouse when picking from your library (search shortcuts), your graveyard, or in your hand.',
        pt: 'As cartas não piscam mais sob o mouse ao escolher do grimório (atalhos de busca), do cemitério ou na mão.',
      },
    ],
  },
  {
    date: '2026-11-23',
    changes: [
      {
        tag: 'site',
        en: 'New: your card collection (My pool → My collection). Import the cards you really own from ManaBox, Moxfield, Archidekt, Deckbox or Dragon Shield (CSV), or paste a list. You can replace or add to it, search, filter by color and type, see foils and the estimated value, and fix quantities.',
        pt: 'Novidade: a sua coleção de cartas (Meu pool → Minha coleção). Importe as cartas que você tem de verdade do ManaBox, Moxfield, Archidekt, Deckbox ou Dragon Shield (CSV), ou cole uma lista. Dá para trocar ou somar, buscar, filtrar por cor e tipo, ver as foils e o valor estimado, e corrigir quantidades.',
      },
      {
        tag: 'site',
        en: 'The deck generator’s “only with your cards” mode now uses your collection too, and the deckbuilder marks with a ✓ the cards of the deck you already own (“You own 63 of the 99 cards in this deck”).',
        pt: 'O modo “só com as suas cartas” do gerador de decks agora usa também a sua coleção, e o deckbuilder marca com ✓ as cartas do deck que você já tem (“Você tem 63 das 99 cartas deste deck”).',
      },
      {
        tag: 'site',
        en: 'My pool got search and filters (built or precon, colors, bracket), more ways to sort, and folders and tags to organize your decks: the button in the corner of each deck.',
        pt: 'O Meu pool ganhou busca e filtros (montado ou precon, cores, bracket), mais jeitos de ordenar, e pastas e etiquetas para organizar os decks: o botão no canto de cada deck.',
      },
    ],
  },
  {
    date: '2026-11-22',
    changes: [
      {
        tag: 'speed',
        en: 'Faster site and table: the server now remembers who you are, your friends list and your new achievements instead of asking the database every few seconds, so most automatic checks answer straight from memory. At the table, an update only redraws the board of the player who changed, not every board.',
        pt: 'Site e mesa mais rápidos: o servidor agora lembra quem você é, a sua lista de amigos e as conquistas novas, em vez de perguntar ao banco a cada poucos segundos, então a maioria das consultas automáticas responde direto da memória. Na mesa, uma atualização só redesenha o campo do jogador que mudou, não todos.',
      },
      {
        tag: 'table',
        en: 'Soundboard at the table, like Discord’s: the button with sound waves next to the quick signals opens the sounds. A click plays it for the whole table; the headphones play it only for you, and the star adds it to your favorites. Don’t want to hear them? The speaker in the soundboard mutes it only for you (and there is a volume slider). The sounds are picked by the site.',
        pt: 'Soundboard na mesa, como o do Discord: o botão de ondas de som, ao lado dos avisos rápidos, abre os sons. Um clique toca para a mesa toda; o fone toca só para você, e a estrela põe nos seus favoritos. Não quer ouvir? O alto-falante do soundboard muta só para você (e tem controle de volume). Os sons são escolhidos pelo site.',
      },
    ],
  },
  {
    date: '2026-11-21',
    changes: [
      {
        tag: 'table',
        en: 'New “Land” button next to the dice: it shows whether you already played a land this turn. Playing a land from your hand marks it by itself, and you can click to mark or unmark it (for lands that came another way). It resets every turn.',
        pt: 'Novo botão “Terreno” ao lado dos dados: mostra se você já jogou um terreno neste turno. Baixar um terreno da mão já marca sozinho, e dá para clicar para marcar ou desmarcar (para terrenos que entraram de outro jeito). Zera a cada turno.',
      },
      {
        tag: 'table',
        en: 'Draw who goes first: before the first turn, “Who goes first” rolls a d20 for every player at once, with the animation, and whoever rolls highest starts turn 1. A tie at the top rolls again, only between the tied players. “Seats and who goes first” also reorders the seats: highest first, and the turns follow from highest to lowest. Every roll goes to the log.',
        pt: 'Sorteio de quem começa: antes do primeiro turno, “Quem começa” rola um d20 para cada jogador ao mesmo tempo, com animação, e quem tirar mais começa o turno 1. Empate no maior rola de novo, só entre os empatados. “Lugares e quem começa” também muda os lugares: o maior fica primeiro e os turnos seguem do maior para o menor. Todas as rolagens vão para o registro.',
      },
      {
        tag: 'table',
        en: 'Turn phases: a bar right above your cards shows upkeep, draw, main 1, combat, main 2 and end, and everyone sees which phase the active player is in. Only the active player clicks to change it; combat and end open the trigger reminders of your cards for that phase. It’s just a marker: the table doesn’t enforce rules.',
        pt: 'Fases do turno: uma barra logo acima das suas cartas mostra manutenção, compra, principal 1, combate, principal 2 e final, e todos veem em que fase o jogador ativo está. Só quem está com o turno clica para mudar; combate e final abrem os lembretes de gatilho das suas cartas daquela fase. É só marcação: a mesa não aplica regras.',
      },
      {
        tag: 'table',
        en: 'Game summary to share: at the end of a game, “Share summary” makes an image with the winner, everyone’s commander and final life, turns, duration and the decisive play (the last card the winner put onto the battlefield and the damage in the last turn). Download it, copy it to paste on Discord, or share it from your phone.',
        pt: 'Resumo da partida para compartilhar: no fim da partida, “Compartilhar resumo” monta uma imagem com o vencedor, o comandante e a vida final de cada um, os turnos, a duração e a jogada decisiva (a última carta que o vencedor pôs no campo e o dano do último turno). Dá para baixar, copiar para colar no Discord ou compartilhar pelo celular.',
      },
    ],
  },
  {
    date: '2026-11-20',
    changes: [
      {
        tag: 'table',
        en: 'Dice and coin got a show: the d6 is a 3D die that tumbles to the rolled face, the other dice (d4, d8, d10, d12, d20 and custom ones) spin with the numbers racing until they stop, and the coin is tossed, spins standing on the table, gets flicked across or almost lands on the other side. Each roll picks one of several animations and colors, the same on everyone’s screen. A natural 20 and a natural 1 get their own effect. The result still comes from the server and goes to the log.',
        pt: 'Dados e moeda ganharam animação: o d6 é um dado 3D que rola até a face sorteada, os outros dados (d4, d8, d10, d12, d20 e os personalizados) giram com os números correndo até parar, e a moeda é jogada para cima, gira em pé na mesa, leva um peteleco de lado ou quase cai do outro lado. Cada jogada escolhe uma de várias animações e cores, a mesma na tela de todos. 20 natural e 1 natural têm efeito próprio. O resultado continua vindo do servidor e indo para o registro.',
      },
      {
        tag: 'speed',
        en: 'A page left open with nobody using it stops checking the server every few seconds (friends, invites, open tables, tournaments). Moving the mouse or pressing a key brings everything up to date right away.',
        pt: 'Uma página deixada aberta sem ninguém mexendo para de consultar o servidor a cada poucos segundos (amigos, convites, mesas abertas, torneios). Ao mexer o mouse ou apertar uma tecla, tudo se atualiza na hora.',
      },
    ],
  },
  {
    date: '2026-11-17',
    changes: [
      {
        tag: 'site',
        en: 'New: tutorial mode. A quick one-on-one game against the Upkeeper that teaches the basics of Magic step by step: library, opening hand and mulligan, lands and mana, permanents, creatures, instants, attacking and blocking. Always the same cards, no account needed. It’s in “Select game mode” on the Play page (or press T).',
        pt: 'Novidade: modo tutorial. Uma partida rápida 1 contra 1 contra o Upkeeper que ensina o básico de Magic passo a passo: grimório, mão inicial e mulligan, terrenos e mana, permanentes, criaturas, mágicas instantâneas, ataque e bloqueio. Sempre as mesmas cartas, sem precisar de conta. Fica em “Escolha o modo” na página Jogar (ou aperte T).',
      },
    ],
  },
  {
    date: '2026-11-09',
    changes: [
      {
        tag: 'table',
        en: 'The enlarged card (at the table and in the deckbuilder) now shows the card’s original name and its official text below it, with the latest errata, even when it has a custom art. Double-faced cards show the face you are looking at. You can turn it off in the table settings.',
        pt: 'A carta ampliada (na mesa e no deckbuilder) agora mostra embaixo o nome original e o texto oficial da carta, com as erratas mais recentes, mesmo quando ela tem arte personalizada. Cartas de duas faces mostram a face que está à vista. Dá para desligar nas configurações da mesa.',
      },
      {
        tag: 'table',
        en: 'Table: press L with the mouse over a double-faced card in your hand to look at its back (only you see it; L again goes back to the front). The right-click menu of the card has the same option.',
        pt: 'Mesa: aperte L com o mouse sobre uma carta de duas faces na sua mão para olhar o verso (só você vê; L de novo volta para a frente). O menu do botão direito da carta tem a mesma opção.',
      },
      {
        tag: 'site',
        en: 'Deckbuilder: double-faced cards now show their back (L with the mouse over the card, or the flip button), and you can give the back its own custom art. At the table, turning the card shows that art.',
        pt: 'Deckbuilder: as cartas de duas faces agora mostram o verso (L com o mouse sobre a carta, ou o botão de virar), e o verso pode ter a sua própria arte personalizada. Na mesa, virar a carta mostra essa arte.',
      },
      {
        tag: 'site',
        en: 'Each account can now upload up to 200 custom arts (it was 60).',
        pt: 'Cada conta agora pode enviar até 200 artes personalizadas (eram 60).',
      },
    ],
  },
  {
    date: '2026-11-07',
    changes: [
      {
        tag: 'table',
        en: 'New table option “Hide decks until the game starts”: nobody sees the other players’ decks, commanders or battlefield backgrounds (spectators and the table list neither) until someone clicks “Start: I go first”. Then the log shows which deck each player brought.',
        pt: 'Opção nova ao abrir a mesa, “Esconder os decks até a partida começar”: ninguém vê o deck, o comandante nem o fundo do campo dos outros (nem quem assiste, nem a lista de mesas) até alguém clicar em “Começar: eu sou o primeiro”. Aí o registro mostra o deck que cada um trouxe.',
      },
    ],
  },
  {
    date: '2026-11-06',
    changes: [
      {
        tag: 'account',
        en: 'Achievements from the table now only count when the game ends with a winner confirmed by another player. What you do during the game (Snake Eyes, Timmy Moment, Library Empty, Counter Hoarder) waits until the end and is lost if the table closes without a winner; First Upkeep and Host also only come at the end.',
        pt: 'As conquistas da mesa agora só valem quando a partida termina com um vencedor confirmado por outro jogador. O que você faz durante a partida (Snake Eyes, Timmy Moment, Library Empty, Counter Hoarder) fica esperando o fim e se perde se a mesa fechar sem vencedor; First Upkeep e Host também só vêm no fim.',
      },
      {
        tag: 'table',
        en: 'Table chat: Enter sends the message and keeps you typing (Esc, or Enter on an empty message, goes back to the table). A golden glow shows where the keyboard is: around your battlefield while the hotkeys work, around the chat while you type.',
        pt: 'Chat da mesa: o Enter envia a mensagem e você continua digitando (Esc, ou Enter com a mensagem vazia, volta para a mesa). Um brilho dourado mostra onde está o teclado: em volta do seu campo enquanto os atalhos valem, em volta do chat enquanto você digita.',
      },
    ],
  },
  {
    date: '2026-10-31',
    changes: [
      {
        tag: 'account',
        en: 'Founders can now give each of their decks its own battlefield background (on the deck’s page, “Battlefield background for this deck”). At the table, switching decks switches the background too; a deck without one uses your profile background. Every deck starts without one.',
        pt: 'Fundadores agora podem dar a cada deck o seu próprio fundo do campo (na página do deck, “Fundo do campo deste deck”). Na mesa, trocar de deck troca o fundo junto; deck sem fundo usa o do seu perfil. Todo deck começa sem nenhum.',
      },
      {
        tag: 'site',
        en: 'New page “How decks are built” (button on the deck generator and link on each generated deck): where the cards come from, each step of the build, how each card gets its score (with a simulator to try it out), the minimum ramp, draw, removal and board wipes of each bracket, how the budget is used (with a simulator too), the mode with only your cards and what the AI does.',
        pt: 'Página nova “Como os decks são montados” (botão no gerador de decks e link em cada deck gerado): de onde vêm as cartas, cada passo da montagem, como cada carta ganha a sua nota (com um simulador para testar), o mínimo de ramp, compra, remoção e board wipes de cada bracket, como o orçamento é usado (com simulador também), o modo só com as suas cartas e o que a IA faz.',
      },
      {
        tag: 'site',
        en: 'Deck generator: the budget is now a target, not just a limit. The deck starts from what all decks with the commander play (only budgets up to US$ 60 start from the cheapest ones) and, when money is left, swaps cards for better ones that stronger decks with the same commander play, always within your bracket’s rules. A US$ 150 deck that came out at US$ 45 now lands close to the value.',
        pt: 'Gerador de decks: o orçamento agora é um alvo, não só um limite. O deck parte do que todos os decks do comandante jogam (só orçamentos de até US$ 60 partem dos mais baratos) e, se sobrar dinheiro, troca cartas por melhores que os decks mais fortes do mesmo comandante jogam, sempre dentro das regras do seu bracket. Um deck de US$ 150 que saía por US$ 45 agora chega perto do valor.',
      },
      {
        tag: 'site',
        en: 'New deck generator (My pool → Generate a deck): describe the deck in a sentence, answer a few questions or start from your commander, pick up to three themes, a budget and a bracket, and watch it build a 100-card deck from what players run with that commander on EDHREC. Every card is checked on Scryfall (legal, in your colors, cheapest printing) and the bracket is confirmed with Commander Spellbook. At the end you see the price by card type and the ramp, draw, removal and land counts, and you can save the deck to your pool or keep tweaking it in the deckbuilder. There is also a mode that uses only the cards from your precons and decks, and the decks you generate stay in a history in your browser.',
        pt: 'Gerador de decks novo (Minha pool → Gerar um deck): descreva o deck numa frase, responda algumas perguntas ou comece pelo comandante, escolha até três temas, o orçamento e o bracket, e veja ele montar um deck de 100 cartas a partir do que os jogadores usam com aquele comandante no EDHREC. Cada carta é conferida no Scryfall (legal, nas suas cores, na edição mais barata) e o bracket é confirmado no Commander Spellbook. No fim aparecem o preço por tipo de carta e as contas de ramp, compra, remoção e terrenos, e dá para salvar o deck na sua pool ou continuar ajustando no deckbuilder. Tem também um modo que usa só as cartas dos seus precons e decks, e os decks gerados ficam num histórico no seu navegador.',
      },
      {
        tag: 'privacy',
        en: 'Privacy policy updated for the deck generator: what goes out (the names of the commander, themes and cards to EDHREC and Scryfall and, when you use the AI, only the sentence you typed or the card list to Google’s Gemini, never your account data) and that the history of generated decks stays in your browser. The English version also now explains the public replay link, which was only in Portuguese.',
        pt: 'Política de privacidade atualizada para o gerador de decks: o que sai do site (os nomes do comandante, dos temas e das cartas para o EDHREC e o Scryfall e, quando você usa a IA, só a frase digitada ou a lista de cartas para o Gemini, do Google, nunca os dados da sua conta) e que o histórico de decks gerados fica no seu navegador. A versão em inglês também passou a explicar o link público do rever, que só estava em português.',
      },
    ],
  },
  {
    date: '2026-10-30',
    changes: [
      {
        tag: 'site',
        en: 'New page “How the ranking works” (button on the Ranking): where the games come from, what each board counts, how the Rating goes up and down (with a drawing of a 4-player game, a table and a simulator to try it out) and how the monthly season works.',
        pt: 'Página nova “Como o ranking funciona” (botão no Ranking): de onde vêm as partidas, o que cada quadro conta, como o Rating sobe e desce (com um desenho de uma mesa de 4, uma tabela e um simulador para testar) e como funciona a temporada do mês.',
      },
      {
        tag: 'table',
        en: 'Find a game: on the tables screen, pick one-on-one or four players, a bracket and a play style (or “any”) and join the queue. When enough players match, the table opens by itself with everyone seated and takes you there. Anyone with the site open sees a notice when people are looking for a game, with a button to join them.',
        pt: 'Achar partida: na tela das mesas, escolha um contra um ou quatro jogadores, o bracket e o estilo de jogo (ou “qualquer”) e entre na fila. Quando juntarem jogadores com as mesmas escolhas, a mesa abre sozinha com todos sentados e leva você até ela. Quem está com o site aberto vê um aviso quando tem gente procurando partida, com o botão para entrar junto.',
      },
      {
        tag: 'table',
        en: 'Your turn while the table is in another tab: the tab title blinks, a sound plays and, if you allow it, the browser shows a notification. You can turn it off in the table settings.',
        pt: 'Sua vez com a mesa em outra aba: o título da aba pisca, toca um som e, se você permitir, o navegador mostra uma notificação. Dá para desligar nas configurações da mesa.',
      },
      {
        tag: 'site',
        en: 'Ranking and profiles: monthly seasons (whoever wins the most games in the month becomes the champion, with a badge on their profile); a Rating board that also counts who you beat, not just how many times; on another player’s profile, your record against them game by game; and on each deck’s page, the decks it faced most, with wins on each side.',
        pt: 'Ranking e perfil: temporadas mensais (quem mais ganha partidas no mês vira o campeão, com o título no perfil); um quadro de Rating, que conta também de quem você ganhou, não só quantas vezes; no perfil de outro jogador, o seu confronto com ele partida a partida; e na página de cada deck, os decks que ele mais enfrentou, com as vitórias de cada lado.',
      },
      {
        tag: 'table',
        en: 'Replays got three new things: a chart of each player’s life turn by turn (click it to jump to that turn); a public link you can turn on to send the replay to your group or post it, with your name showing and the other players’ only if they allowed it (any player can turn it off); and, for games without a winner, “Restore from this moment” to reopen the table from any point of the replay, not only the end.',
        pt: 'O rever ganhou três coisas: um gráfico com a vida de cada jogador turno a turno (clique para ir àquele turno); um link público que você liga para mandar o rever no grupo ou postar, com o seu nome aparecendo e o dos outros jogadores só se eles autorizaram (qualquer jogador desliga); e, nas partidas sem vencedor, “Restaurar deste momento”, para abrir a mesa de novo de qualquer ponto do rever, não só do fim.',
      },
      {
        tag: 'speed',
        en: 'Faster pages: the list of games to replay and the Ranking now open right away, even with lots of games played, and the virtual table downloads less when it opens (windows like the library, tokens and hotkeys load the first time you use them).',
        pt: 'Páginas mais rápidas: a lista de partidas para rever e o Ranking abrem na hora, mesmo com muitas partidas jogadas, e a mesa virtual baixa menos coisa ao abrir (janelas como grimório, fichas e atalhos carregam na primeira vez que você usa).',
      },
      {
        tag: 'account',
        en: 'Achievements on your profile now show the day you earned them. For the oldest ones, from before the site kept that date, it shows today.',
        pt: 'As conquistas no perfil agora mostram o dia em que foram ganhas. As mais antigas, de antes de o site guardar essa data, ficam com a data de hoje.',
      },
      {
        tag: 'table',
        en: 'Game replays now keep up to 160 turns (it was 80), and a replay of a game that went past that says so instead of just stopping.',
        pt: 'O rever agora guarda até 160 turnos (eram 80), e o rever de uma partida que passou disso avisa, em vez de simplesmente parar.',
      },
      {
        tag: 'speed',
        en: 'The server now stays on all the time: no more waiting up to a minute for it to wake up, and the “Waking up the server” notice is gone.',
        pt: 'O servidor agora fica ligado o tempo todo: nada de esperar até 1 minuto para ele acordar, e o aviso “Acordando o servidor” saiu.',
      },
      {
        tag: 'table',
        en: 'Practice tables: when opening a new table, pick Practice for a one-on-one against yourself. You control both decks and switch between them with the button under the turn or with Tab; passing the turn switches to the other side by itself, and both hands stay open for you. Practice doesn’t count for anything (ranking, hours played, achievements, replays), and other players can only watch.',
        pt: 'Mesa de treino: ao abrir uma mesa nova, escolha Treino para um um contra um contra você mesmo. Você controla os dois decks e troca entre eles pelo botão embaixo do turno ou com Tab; passar o turno já troca para o outro lado, e as duas mãos ficam abertas para você. O treino não conta para nada (ranking, horas jogadas, conquistas, rever partida), e outros jogadores só podem assistir.',
      },
      {
        tag: 'fix',
        en: 'Undoing a life change during a game no longer fails with “someone changed it after”.',
        pt: 'Desfazer uma mudança de vida durante a partida não falha mais dizendo que alguém mexeu depois.',
      },
    ],
  },
  {
    date: '2026-10-29',
    changes: [
      {
        tag: 'site',
        en: 'Separate rankings for 2, 3 and 4-player games: on the Ranking page, pick the game size to see the decks and players that win most in one-on-one, three-player and four-player games (4+ also counts leagues with 5 at the table). "All games" keeps everything together.',
        pt: 'Rankings separados para partidas de 2, 3 e 4 jogadores: na página do Ranking, escolha o tamanho da partida para ver os decks e jogadores que mais ganham no um contra um, com três e com quatro (4+ também conta ligas com 5 na mesa). "Todas" continua juntando tudo.',
      },
      {
        tag: 'table',
        en: 'Restore a table: a game that closed without a winner (10 minutes idle, or closed by a player) can be opened again from Games to replay. Everyone goes back to their seat with hand, library, graveyard, exile, battlefield and life as they were, on the same turn; the other players get an invite and see it in Your tables. When it closes again, the replay keeps the whole game. Games saved before today come back from the last moment of the replay, with the rest of the deck shuffled as the library.',
        pt: 'Restaurar mesa: uma partida que fechou sem vencedor (10 minutos parada, ou fechada por um jogador) pode ser aberta de novo em Partidas para rever. Cada um volta ao seu lugar com a mão, o grimório, o cemitério, o exílio, o campo e a vida como estavam, no mesmo turno; os outros jogadores recebem convite e veem a mesa em Suas mesas. Quando ela fechar de novo, o rever guarda a partida inteira. Partidas salvas antes de hoje voltam do último momento do rever, com o resto do deck embaralhado como grimório.',
      },
    ],
  },
  {
    date: '2026-10-27',
    changes: [
      {
        tag: 'table',
        en: 'New Random tab when choosing your deck at the table: it draws an official precon for you, within the table rules (bracket, tutors and value), with the colors you want and never one another player is already using. Didn’t like it? Draw again, or open the list before playing.',
        pt: 'Nova aba Sortear na escolha do deck da mesa: sorteia um precon oficial para você, dentro das regras da mesa (bracket, tutores e valor), com as cores que você quiser e nunca um que outro jogador já esteja usando. Não gostou? Sorteie de novo, ou abra a lista antes de jogar.',
      },
      {
        tag: 'site',
        en: 'New achievements, shown on your public profile with progress: First Upkeep, Shuffle Up, Mulligan Survivor, Counter Hoarder, Snake Eyes, Marathon, Speedrun, Comeback Kid, Color Pie, WUBRG, Not My Deck, Stolen Thunder, Playgroup, Open Table, Host, Upkeeper, Timmy Moment, Library Empty and Voyeur. The ones earned during a game show up in the table log for everyone, and a notice pops up on any page when you unlock one. Deckbuilder is now called Deckbuilder’s Pride. Achievements that depend on what happens at the table start counting today.',
        pt: 'Novas conquistas, com o progresso no seu perfil público: First Upkeep, Shuffle Up, Mulligan Survivor, Counter Hoarder, Snake Eyes, Marathon, Speedrun, Comeback Kid, Color Pie, WUBRG, Not My Deck, Stolen Thunder, Playgroup, Open Table, Host, Upkeeper, Timmy Moment, Library Empty e Voyeur. As ganhas durante a partida aparecem no registro da mesa para todos, e um aviso aparece em qualquer página quando você desbloqueia uma. A Deckbuilder agora se chama Deckbuilder’s Pride. As conquistas que dependem do que acontece na mesa começam a contar a partir de hoje.',
      },
    ],
  },
  {
    date: '2026-10-24',
    changes: [
      {
        tag: 'table',
        en: 'Tournament leagues: a pod’s table only starts when all 4 are seated, or 5 minutes after the second player sits down, so the game can start with 2 or 3 without waiting for the 4th. The champion of a finished tournament now gets a gold highlight with their profile picture, title and how many titles of that format they have won.',
        pt: 'Ligas dos torneios: a mesa do pod só começa com os 4 sentados, ou 5 minutos depois que o 2º jogador sentou, e aí dá para começar com 2 ou 3 sem esperar o 4º. O campeão do torneio encerrado ganha um destaque dourado com a foto do perfil, o título e quantas vezes já foi campeão daquele formato.',
      },
      {
        tag: 'table',
        en: 'Tournament leagues: every game now has exactly 4 players. When the number of players isn’t a multiple of 4, the extra players take turns sitting out (0 points that round), and the organizer picks the number of rounds at the start among the ones where everyone plays the same number of games (5 players: 5 or 10 rounds). The draw also avoids repeating the same pods.',
        pt: 'Ligas dos torneios: toda partida agora tem exatamente 4 jogadores. Quando o número de jogadores não é múltiplo de 4, quem sobra folga em rodízio (0 ponto naquela rodada), e o organizador escolhe o número de rodadas ao começar, entre os que dão a mesma quantidade de partidas a todos (5 jogadores: 5 ou 10 rodadas). O sorteio também evita repetir os mesmos pods.',
      },
      {
        tag: 'table',
        en: 'New custom token editor: the token is drawn in the frame of current Magic tokens (textured frame in the token’s colors, rules text in the cards’ typeface), with mana symbols in the text ({T}, {U}, {2}…, with buttons to insert them), reminder text in italics, flavor text, artist and text size. Drag the art on the preview and use the mouse wheel to zoom. Or skip the editor and upload the image of a token you already made elsewhere.',
        pt: 'Novo editor de fichas personalizadas: a ficha é desenhada na moldura das fichas atuais de Magic (moldura texturizada nas cores da ficha, texto de regras na fonte das cartas), com símbolos de mana no texto ({T}, {U}, {2}…, com botões para inserir), texto de lembrete em itálico, ambientação, ilustrador e tamanho do texto. Arraste a arte na prévia e use a roda do mouse para dar zoom. Ou pule o editor e envie a imagem de uma ficha que você já fez em outro lugar.',
      },
      {
        tag: 'table',
        en: 'Custom tokens are back, for tokens Scryfall doesn’t have (like the Jellyfish from Cynette, Jelly Drover): in the token window, the Custom tab makes your own token with name, type, colors, text, power/toughness and an image from your computer, saved in your account for any game. When a search finds nothing, a button starts one with that name, and card shortcuts that create that token use yours automatically.',
        pt: 'As fichas personalizadas voltaram, para as fichas que o Scryfall não tem (como a Jellyfish da Cynette, Jelly Drover): na janela de fichas, a aba Personalizadas monta sua própria ficha com nome, tipo, cores, texto, força/resistência e uma imagem do computador, salva na sua conta para qualquer partida. Quando a busca não acha nada, um botão começa uma com esse nome, e os atalhos de carta que criam essa ficha passam a usar a sua sozinhos.',
      },
      {
        tag: 'table',
        en: 'New Tournaments tab: create a knockout bracket (1v1, or 2v2 with pairs drawn at the start) or a league of 4-player pods with points for 1st to 4th place. Players sign up, the site draws the bracket or the pods, and each match opens its own table where only its players sit. The result confirmed at the table moves the bracket forward or updates the standings; the organizer can set results and remove no-shows.',
        pt: 'Nova aba Torneios: crie uma chave eliminatória (1v1, ou 2x2 com as duplas sorteadas ao começar) ou uma liga em pods de 4 com pontos do 1º ao 4º lugar. Os jogadores se inscrevem, o site sorteia a chave ou os pods, e cada partida abre a própria mesa, onde só os jogadores dela sentam. O resultado confirmado na mesa avança a chave ou atualiza a classificação; o organizador pode marcar resultados e tirar quem não apareceu.',
      },
      {
        tag: 'site',
        en: 'Custom arts now belong to the card: when you pick an art for a card or token, you see every art anyone uploaded for it (most used first) and can use any of them. What you upload stays available to everyone for that card, without your name; only you can delete it.',
        pt: 'As artes personalizadas agora são da carta: ao escolher a arte de uma carta ou ficha, você vê todas as artes que alguém já enviou para ela (as mais usadas primeiro) e pode usar qualquer uma. O que você envia fica disponível para todos nessa carta, sem o seu nome; só você pode apagar.',
      },
      {
        tag: 'site',
        en: 'Deck builder: choose which printing of a card you use. Search still shows the cheapest English printing; the layers button on a card opens every printing with its price, to add that one or, in the deck and on the commander, to swap.',
        pt: 'Deckbuilder: escolha qual edição (print) de cada carta usar. A busca continua mostrando a edição em inglês mais barata; o botão de camadas na carta abre todas as edições com o preço de cada uma, para adicionar aquela ou, no deck e no comandante, trocar.',
      },
      {
        tag: 'fix',
        en: 'Deck builder: searching by name now also finds cards outside the Commander format (playtest cards like Blor the Impervious, Un-sets, banned cards), marked “Not legal”.',
        pt: 'Deckbuilder: a busca pelo nome agora acha também cartas fora do formato Commander (cartas de playtest como Blor the Impervious, Un-sets, banidas), marcadas como “Ilegal”.',
      },
      {
        tag: 'fix',
        en: 'Create a token: double-faced tokens (Dinosaur // Treasure, Copy // Horror…) now show up in the search, each face as its own token.',
        pt: 'Criar ficha: as fichas de duas faces (Dinosaur // Treasure, Copy // Horror…) agora aparecem na busca, cada face como uma ficha.',
      },
    ],
  },
  {
    date: '2026-10-23',
    changes: [
      {
        tag: 'table',
        en: 'More card shortcuts: destroy, exile, return to hand, tap, untap or put counters on a target (click the shortcut, then the card on the battlefield), damage to a player you pick, return cards from your graveyard and look at the top of your library. Lands like “This land enters tapped.” now enter tapped on their own. Load your deck again for tables that were already open.',
        pt: 'Mais atalhos de carta: destruir, exilar, devolver à mão, virar, desvirar ou pôr marcadores num alvo (clique no atalho e depois na carta do campo), dano num jogador que você escolhe, devolver cartas do cemitério e olhar o topo do grimório. Terrenos com “This land enters tapped.” agora já entram virados. Em mesas que já estavam abertas, carregue o deck de novo.',
      },
      {
        tag: 'table',
        en: 'Trigger reminders: when a turn starts, a panel lists the upkeep triggers of the cards you control; the Combat button shows the beginning-of-combat ones; and Pass turn first shows the end step triggers (pass again to confirm). It only reminds you, nothing happens on its own. You can turn it off in the table settings.',
        pt: 'Lembretes de gatilho: quando o turno começa, um painel lista os gatilhos de manutenção das cartas que você controla; o botão Combate mostra os do início do combate; e Passar o turno mostra antes os da etapa final (passe de novo para confirmar). É só um lembrete, nada acontece sozinho. Dá para desligar nas configurações da mesa.',
      },
      {
        tag: 'table',
        en: 'Hands are hidden from spectators again: each player chooses to show theirs under “Show your hand to…” → Spectators. Reviewing a finished game shows every hand.',
        pt: 'A mão volta a ficar escondida de quem assiste: cada jogador escolhe mostrar a sua em “Mostrar sua mão para…” → Espectadores. Ao rever uma partida encerrada, as mãos aparecem abertas.',
      },
      {
        tag: 'account',
        en: 'Battlefield background: before sending, frame the image in the shape of your battlefield at the table. Drag and zoom, with a darkened preview of how it looks behind your cards.',
        pt: 'Fundo do campo: antes de enviar, enquadre a imagem no formato do seu campo na mesa. Arraste e dê zoom, com uma prévia escurecida de como fica atrás das cartas.',
      },
      {
        tag: 'account',
        en: 'Founder extras while the perks are active: sleeves with your own image (other players can report it), foil sleeves with a shine across the back of your cards, an animated golden frame around your photo at the table and on your profile, and a title below your name. Pick them in My account.',
        pt: 'Extras de Fundador enquanto os perks estiverem ativos: sleeve com imagem própria (os outros jogadores podem denunciar), sleeve foil com um brilho atravessando o verso das cartas, moldura dourada animada em volta da foto na mesa e no perfil, e um título abaixo do nome. Escolha tudo em Minha conta.',
      },
      {
        tag: 'account',
        en: 'Founder badge: anyone who supports the site until December 31, 2026 becomes a Founder, with a badge that never expires on the profile and their name on the new Credits page. After that, it takes R$ 100 in donations. My account shows your donated total.',
        pt: 'Selo de Fundador: quem apoiar o site até 31 de dezembro de 2026 vira Fundador, com um selo que nunca vence no perfil e o nome na nova página de Créditos. Depois disso, é preciso somar R$ 100 em doações. Minha conta mostra o seu total doado.',
      },
      {
        tag: 'account',
        en: 'Donating by Pix is easier to recognize: signed in, the amount gets cents that are only yours (like R$ 10.37), and after paying you click “I donated” so the perks get activated on the right account. You can also give the 30 days as a gift to a friend.',
        pt: 'Doar por Pix ficou mais fácil de reconhecer: logado, o valor ganha centavos só seus (como R$ 10,37) e, depois de pagar, você clica em “Já doei” para os perks serem ativados na conta certa. Também dá para dar os 30 dias de presente para um amigo.',
      },
    ],
  },
  {
    date: '2026-10-22',
    changes: [
      {
        tag: 'account',
        en: 'Supporter perks: any donation (Pix or Ko-fi) unlocks for 30 days a badge and golden name (profile, ranking and tables), the color of your card sleeves, your own battlefield background at the table and a spot on the supporters wall. Everything about Magic stays free for everyone. Set it up in My account.',
        pt: 'Perks de apoiador: qualquer doação (Pix ou Ko-fi) libera por 30 dias selo e nome dourado (perfil, ranking e mesas), a cor do sleeve das suas cartas, um fundo próprio no seu campo da mesa e um lugar no mural de apoiadores. Tudo de Magic continua grátis para todos. Escolha tudo em Minha conta.',
      },
      {
        tag: 'table',
        en: 'Spectators now see every player’s hand: the one they follow at the bottom and the others in panels in the corner. Players see a “visible to spectators” tag on their hand while someone is watching.',
        pt: 'Quem assiste agora vê a mão de todos os jogadores: a de quem segue embaixo e as outras em painéis no canto. Enquanto alguém assiste, os jogadores veem o aviso “visível para espectadores” na mão.',
      },
      {
        tag: 'table',
        en: 'Several cards selected: clicking the power or toughness of one of them (+1, right-click −1) changes all of them.',
        pt: 'Várias cartas selecionadas: clicar na força ou na resistência de uma delas (+1, botão direito −1) muda todas.',
      },
      {
        tag: 'table',
        en: 'Several cards selected: the right-click menu on one of them now acts on all of them (counters +1/−1, tap, invert, highlight, face down, other face, clone, symbols, note, give control, send to), and so do the card shortcuts (H, I, J, K, L, U). It all undoes in one step.',
        pt: 'Várias cartas selecionadas: o menu do botão direito numa delas agora vale para todas (marcadores +1/−1, virar, inverter, destacar, virar para baixo, outra face, clonar, símbolos, nota, dar o controle, enviar para), e os atalhos de carta também (H, I, J, K, L, U). Tudo se desfaz de uma vez.',
      },
      {
        tag: 'site',
        en: 'The deck page shows the price of each card (one copy, from Scryfall), in the list and on the images.',
        pt: 'A página do deck mostra o preço de cada carta (uma cópia, pelo Scryfall), na lista e nas imagens.',
      },
      {
        tag: 'table',
        en: 'At the table, a card hitting the battlefield (or a token being created) now makes a sound, like drawing and shuffling already did. The sound button in the left bar turns it off.',
        pt: 'Na mesa, carta entrando no campo (ou ficha criada) agora faz som, como já faziam comprar e embaralhar. O botão de som na barra da esquerda desliga.',
      },
      {
        tag: 'site',
        en: 'Page addresses are now in English (/table, /draw, /catalog, /my-pool, /history...). Old links, bookmarks and password e-mails keep working: they take you to the new address.',
        pt: 'Os endereços das páginas agora são em inglês (/table, /draw, /catalog, /my-pool, /history...). Links antigos, favoritos e e-mails de senha continuam funcionando: levam para o endereço novo. No menu, Meus sorteios virou Meu histórico.',
      },
      {
        tag: 'table',
        en: 'Replay your games: in My history, "Games to replay" opens a finished game on the table itself, exactly as you saw it while playing, action by action: the cards where they were, life, graveyard and exile, with the cards each action touched glowing. The replay controls sit in the table’s left bar (back and forward one action or one turn, play by itself, speed) and what happened takes the right side like the chat, turn after turn, scrolling down as the game goes. Jump to any turn from the list. Each action plays its sound as you go, including a card hitting the table. You can also download it as text. Only the players see it, for 6 months.',
        pt: 'Reveja suas partidas: em Meu histórico, "Partidas para rever" abre uma partida encerrada na própria mesa, do jeito que você via jogando, ação a ação: as cartas onde estavam, a vida, o cemitério e o exílio, com as cartas que cada ação mexeu brilhando. Os controles ficam na barra da esquerda da mesa (voltar e avançar uma ação ou um turno, tocar sozinho, velocidade) e o que aconteceu ocupa a lateral direita como o chat, turno após turno, rolando para baixo conforme a partida anda. Dá para pular para qualquer turno pela lista. Cada ação toca o seu som conforme avança, inclusive a carta batendo na mesa. Dá para baixar em texto também. Só quem jogou vê, por 6 meses.',
      },
    ],
  },
  {
    date: '2026-10-21',
    changes: [
      {
        tag: 'speed',
        en: 'The site loads faster: the home page no longer downloads the whole virtual table, and the table’s rarely used windows (settings, deck choice, invites) load only when opened.',
        pt: 'O site abre mais rápido: a página inicial não baixa mais a mesa virtual inteira, e as janelas da mesa que abrem pouco (configurações, escolha de deck, convites) só carregam quando abertas.',
      },
      {
        tag: 'site',
        en: 'You can now report a profile photo or custom card art that someone else uploaded: "Report image" on their profile, in the card menu at the table and on the card in their deck page. An admin reviews each report and can hide the image (cards go back to the original art) and block new uploads from that account.',
        pt: 'Agora dá para denunciar a foto de perfil ou a arte personalizada que outra pessoa enviou: "Denunciar imagem" no perfil dela, no menu da carta na mesa e na carta da página do deck. Um admin analisa cada denúncia e pode esconder a imagem (as cartas voltam à arte original) e bloquear novos envios daquela conta.',
      },
      {
        tag: 'speed',
        en: 'Saving a deck is much faster: the cards are looked up all at once, and saving again only changes what you edited. Renaming a deck or changing categories no longer recalculates bracket and price.',
        pt: 'Salvar o deck ficou bem mais rápido: as cartas são buscadas de uma vez e salvar de novo só mexe no que você editou. Renomear o deck ou trocar categorias não recalcula mais o bracket e o preço.',
      },
      {
        tag: 'table',
        en: 'Closing the table now needs another player to confirm (just one is enough). Alone, or with everyone else offline, it closes right away; an idle table still closes by itself. The End game button moved to the left bar, next to the close button.',
        pt: 'Fechar a mesa agora pede a confirmação de outro jogador (basta um). Sozinho, ou com os outros desconectados, fecha na hora; mesa parada continua fechando sozinha. O botão Encerrar partida foi para a barra da esquerda, ao lado do botão de fechar.',
      },
      {
        tag: 'table',
        en: 'Smaller opponent boards (focus and same-size views): cards shrink in proportion to the board, so they no longer pile on top of each other.',
        pt: 'Campos pequenos dos oponentes (visões destaque e todos iguais): as cartas diminuem na proporção do campo e não ficam mais umas em cima das outras.',
      },
      {
        tag: 'table',
        en: 'New table view, like 1 vs 1: only one opponent at the top, the one whose turn it is. Click anywhere on a player’s card on the right to see another (this works in every view). Switch views with the layout button on the left.',
        pt: 'Nova visão da mesa, como um 1 contra 1: só um oponente em cima, o que está jogando. Clique em qualquer parte do card de um jogador à direita para ver outro (vale em todas as visões). Troque de visão pelo botão de layout à esquerda.',
      },
      {
        tag: 'account',
        en: 'Profile photo: before sending, adjust it. Drag to pick the part that shows and zoom in or out, with a preview of the circle used at the table.',
        pt: 'Foto de perfil: antes de enviar, ajuste a foto. Arraste para escolher a parte que aparece e aproxime ou afaste, vendo o círculo que fica na mesa.',
      },
      {
        tag: 'table',
        en: 'Turn timer: the table panel shows how long the current turn has been going, and the log says how long each turn took when it is passed.',
        pt: 'Tempo do turno: o painel da mesa mostra há quanto tempo o turno atual está rolando, e o registro diz quanto durou cada turno quando ele é passado.',
      },
      {
        tag: 'account',
        en: 'Hours played on your profile: the time of every game at the virtual table (from the first turn to the end, with 2 or more players with decks) adds up.',
        pt: 'Horas jogadas no perfil: o tempo de cada partida na mesa virtual (do primeiro turno até o fim, com 2 ou mais jogadores com deck) vai somando.',
      },
      {
        tag: 'account',
        en: 'Profile photo: in My account, upload a photo. It shows at the table in place of your seat icon and on your public profile. It is cropped square and its hidden data (like location) is removed.',
        pt: 'Foto de perfil: em Minha conta, envie uma foto. Ela aparece na mesa, no lugar do ícone da sua cadeira, e no seu perfil público. Ela é recortada em quadrado e os dados escondidos dela (como a localização) são apagados.',
      },
      {
        tag: 'deal',
        en: 'Deckbuilder: the power level and the bracket now update while you add cards, with the same details as the deck page (Game Changers, combos, ramp, draw…).',
        pt: 'Deckbuilder: o nível de poder e o bracket agora se atualizam enquanto você adiciona cartas, com os mesmos detalhes da página do deck (Game Changers, combos, ramp, compra…).',
      },
      {
        tag: 'fix',
        en: 'Brackets: double-faced cards (like Tergrid, God of Fright) now count. Before, a Game Changer with two faces did not push the deck to bracket 3. Decks that have one are recalculated.',
        pt: 'Brackets: cartas de duas faces (como Tergrid, God of Fright) agora contam. Antes, um Game Changer de duas faces não subia o deck para o bracket 3. Os decks que têm uma são recalculados.',
      },
      {
        tag: 'table',
        en: 'Hotkeys now work inside the graveyard, exile and library windows: hover a card and press R (hand), D (graveyard), S (exile), T/Y (top/bottom of library), P (face down) or Space (battlefield).',
        pt: 'Os atalhos agora funcionam dentro das janelas do cemitério, do exílio e do grimório: passe o mouse numa carta e aperte R (mão), D (cemitério), S (exílio), T/Y (topo/fundo do grimório), P (virada) ou Espaço (campo).',
      },
      {
        tag: 'fix',
        en: 'Cards no longer come in the Phyrexian-language printing (like Jace, the Perfected Mind from ONE), whose text cannot be read. Decks that already had one switch to the cheapest English printing.',
        pt: 'As cartas não vêm mais na edição em idioma phyrexiano (como Jace, the Perfected Mind de ONE), cujo texto não dá para ler. Os decks que já tinham uma passam para a edição em inglês mais barata.',
      },
    ],
  },
  {
    date: '2026-10-20',
    changes: [
      {
        tag: 'fix',
        en: 'Spectators: the board of the player you follow is no longer upside down (lands at the back, creatures in front, like the player sees it).',
        pt: 'Quem assiste: o campo do jogador que você segue não fica mais de cabeça para baixo (terrenos atrás e criaturas na frente, como o jogador vê).',
      },
      {
        tag: 'table',
        en: 'Custom token art, like on untap.in: in the token window, the image button on a token lets you upload a picture from your computer (or reuse one of your arts). That token then shows your art in every game, including tokens made by card shortcuts.',
        pt: 'Arte personalizada nas fichas, como no untap.in: na janela de fichas, o botão de imagem numa ficha deixa você enviar uma imagem do computador (ou reaproveitar uma das suas artes). Essa ficha passa a aparecer com a sua arte em toda partida, inclusive quando criada pelos atalhos de carta.',
      },
      {
        tag: 'deal',
        en: 'Custom card art now works on the commander too (button next to it in the deckbuilder).',
        pt: 'A arte personalizada agora vale também para o comandante (botão ao lado dele no deckbuilder).',
      },
    ],
  },
  {
    date: '2026-10-19',
    changes: [
      {
        tag: 'deal',
        en: 'Custom card art, like on untap.in: in the deckbuilder, upload an image from your computer for any card of a saved deck. It shows at the table and on the deck page for everyone.',
        pt: 'Artes personalizadas nas cartas, como no untap.in: no deckbuilder, envie uma imagem do computador para qualquer carta de um deck salvo. Ela aparece na mesa e na página do deck para todo mundo.',
      },
      {
        tag: 'deal',
        en: 'Deckbuilder: favorite cards. Star the cards you use the most (in the search, the suggestions or your deck) and find them in the new Favorites tab, with filters by name, type, function (ramp, card draw, removal…) and commander colors.',
        pt: 'Deckbuilder: cartas favoritas. Marque com a estrela as cartas que você mais usa (na busca, nas sugestões ou no deck) e ache tudo na nova aba Favoritas, com filtro por nome, tipo, função (ramp, compra, remoção…) e cores do comandante.',
      },
      {
        tag: 'account',
        en: 'My account: a new option lets your username show up in Upkeeper’s social media posts (weekly rankings and highlights). It is off by default.',
        pt: 'Minha conta: uma opção nova deixa seu nome de usuário aparecer nos posts do Upkeeper nas redes sociais (rankings da semana e destaques). Vem desligada.',
      },
    ],
  },
  {
    date: '2026-10-18',
    changes: [
      {
        tag: 'site',
        en: 'My history: the decks your opponents played are links now; open one to see the full list, the analysis and the export options.',
        pt: 'Meu histórico: os decks dos oponentes agora são links; abra um para ver a lista completa, a análise e as opções de exportar.',
      },
      {
        tag: 'fix',
        en: 'My history: games finished at open tables (without a deal) now show up in the list and count in your games, wins and best decks, as they already did in your profile.',
        pt: 'Meu histórico: as partidas terminadas em mesas abertas (sem sorteio) agora aparecem na lista e contam nas suas partidas, vitórias e melhores decks, como já contavam no perfil.',
      },
      {
        tag: 'account',
        en: 'Public profile for every player (open it from your name menu, the friends list or the ranking): games, wins, most played commanders, achievements and decks.',
        pt: 'Perfil público de cada jogador (abra pelo menu do seu nome, pela lista de amigos ou pelo ranking): partidas, vitórias, comandantes mais jogados, conquistas e decks.',
      },
      {
        tag: 'table',
        en: 'Friends: see who is online and at which table, and invite friends to your table; they get a notice anywhere on the site.',
        pt: 'Amigos: veja quem está online e em qual mesa, e convide amigos para a sua mesa; eles recebem um aviso em qualquer página do site.',
      },
      {
        tag: 'table',
        en: 'Table: the Chat tab lights up with the number of new messages when someone writes and you are on another tab.',
        pt: 'Mesa: a aba Chat acende com o número de mensagens novas quando alguém escreve e você está em outra aba.',
      },
      {
        tag: 'table',
        en: 'Table: spectators can now write in the chat. Their messages are marked as spectator and only show in the Chat tab, not in All.',
        pt: 'Mesa: quem está assistindo agora pode escrever no chat. As mensagens aparecem marcadas como de espectador e só na aba Chat, não no Tudo.',
      },
      {
        tag: 'deal',
        en: 'Deckbuilder: a Suggestions tab with cards that fit your commander, from EDHREC data: high synergy, most played and lists by type, with the synergy, how many decks play each card, its price and its role. Cards already in your deck are hidden.',
        pt: 'Deckbuilder: aba Sugestões com cartas que combinam com o seu comandante, pelos dados do EDHREC: alta sinergia, mais jogadas e listas por tipo, com a sinergia, em quantos decks cada carta aparece, o preço e a função. As cartas que já estão no deck não aparecem.',
      },
    ],
  },
  {
    date: '2026-10-17',
    changes: [
      {
        tag: 'fix',
        en: 'Deck values: the catalog and the lists now show the same value as the deck page, for precons and player decks.',
        pt: 'Valor dos decks: o catálogo e as listas agora mostram o mesmo valor da página do deck, nos precons e nos decks dos jogadores.',
      },
      {
        tag: 'deal',
        en: 'Deck values now use the cheapest printing of each card (in dollars and in euros), so a promo or special printing no longer inflates the price. The deckbuilder search also shows the cheapest printing.',
        pt: 'O valor dos decks agora usa a edição mais barata de cada carta (em dólar e em euro), então uma promo ou edição especial não infla mais o preço. A busca do deckbuilder também mostra a edição mais barata.',
      },
      {
        tag: 'site',
        en: 'New preview image when you share the site link, with the current look.',
        pt: 'Nova imagem de prévia ao compartilhar o link do site, com o visual atual.',
      },
      {
        tag: 'table',
        en: 'Table: back to the orange accent it had before (the rest of the site keeps the gold).',
        pt: 'Mesa: voltou ao laranja de antes nos destaques (o resto do site continua dourado).',
      },
      {
        tag: 'site',
        en: 'Deck cards (precons and player decks): the colored light that ran around the border on hover is gone.',
        pt: 'Cards de deck (precons e decks dos jogadores): saiu a luz colorida que girava na borda ao passar o mouse.',
      },
      {
        tag: 'fix',
        en: 'Top menu: My pool sits next to Play, Deal, Catalog and Ranking, and the rest of your account (My history, Friends, My account, Sign out) is in a menu under your name, so the bar fits and the logo no longer gets squeezed.',
        pt: 'Menu do topo: a Minha pool fica ao lado de Jogar, Sortear, Catálogo e Ranking, e o resto da conta (Meus sorteios, Amigos, Minha conta, Sair) fica num menu sob o seu nome, então a barra cabe e o logo não fica mais espremido.',
      },
      {
        tag: 'account',
        en: 'My account: you can change your username (once a week). Friends, rankings and decks follow along; past games keep the name you had then.',
        pt: 'Minha conta: dá para trocar o nome de usuário (uma vez por semana). Amigos, rankings e decks acompanham; partidas antigas guardam o nome da época.',
      },
      {
        tag: 'table',
        en: 'Table chat and log: card names are links. Hover one to see the card and to highlight it on the battlefield. In chat, names of cards on the table become links on their own, and [[Card name]] links any card.',
        pt: 'Chat e log da mesa: os nomes de carta viram links. Passe o mouse para ver a carta e destacá-la no campo. No chat, os nomes das cartas que estão na mesa viram links sozinhos, e [[Nome da carta]] linka qualquer carta.',
      },
      {
        tag: 'table',
        en: 'Table: the action bar is grouped into menus, like untap.in (Library, Add to the battlefield, Dice and Game), and has two quick signals for everyone: Alert (wait, I have a response) and No response.',
        pt: 'Mesa: a barra de ações ficou agrupada em menus, como no untap.in (Grimório, Adicionar ao campo, Dados e Jogo), e ganhou dois avisos rápidos para todos: Alerta (espera, tenho uma resposta) e Sem resposta.',
      },
      {
        tag: 'fix',
        en: 'Card shortcuts: they work on a spell you dragged to the battlefield (or from the graveyard or exile), on a card that is already tapped, and on an opponent’s card you control. When a shortcut can’t be used, the message now says why.',
        pt: 'Atalhos de carta: funcionam na mágica arrastada para o campo (ou no cemitério e no exílio), na carta que já estava virada e na carta de um oponente que você controla. Quando um atalho não dá para usar, a mensagem agora diz o porquê.',
      },
      {
        tag: 'fix',
        en: 'Deckbuilder: the deck list no longer shifts while you move the mouse over it; groups stay in fixed columns.',
        pt: 'Deckbuilder: a lista do deck não balança mais ao passar o mouse; os grupos ficam em colunas fixas.',
      },
      {
        tag: 'deal',
        en: 'Deckbuilder: more categories when grouping by function, so fewer cards land in “Other”: token makers, sacrifice outlets, drain, anthems, blink, self-mill, graveyard hate, discard and lifegain.',
        pt: 'Deckbuilder: mais categorias ao agrupar por função, para menos cartas caírem em “Outro”: geram fichas, sacrifício, drenar vida, bônus para o time, blink, encher o cemitério, contra cemitério, descarte e ganho de vida.',
      },
      {
        tag: 'deal',
        en: 'Deckbuilder: choose where the search looks (name, card text or type), with clickable examples of the Scryfall syntax. The deck list shows the full card names; the buttons appear when you hover over a card.',
        pt: 'Deckbuilder: escolha onde a busca procura (nome, texto da carta ou tipo), com exemplos clicáveis da sintaxe do Scryfall. A lista do deck mostra o nome inteiro das cartas; os botões aparecem ao passar o mouse na carta.',
      },
      {
        tag: 'deal',
        en: 'Deckbuilder, inspired by Archidekt: group the deck by function (ramp, draw, tutors, removal, board wipes, counterspells, protection, recursion), by type or by mana value, as a list or as card images. You can change a card’s category by hand, keep cards in a maybeboard, add a card by typing its name, compare color costs with color sources and draw a sample hand.',
        pt: 'Deckbuilder, inspirado no Archidekt: agrupe o deck por função (ramp, compra, tutores, remoção, board wipes, contramágicas, proteção, recursão), por tipo ou por valor de mana, em lista ou em imagens das cartas. Dá para trocar a categoria de uma carta à mão, guardar cartas num maybeboard, adicionar uma carta digitando o nome, comparar o custo de cada cor com as fontes dela e tirar uma mão de teste.',
      },
      {
        tag: 'deal',
        en: 'Deckbuilder: color filter. For commanders, it finds exactly the colors you pick; for the other cards, any of them.',
        pt: 'Deckbuilder: filtro por cor. Nos comandantes, acha exatamente as cores escolhidas; nas outras cartas, qualquer uma delas.',
      },
      {
        tag: 'deal',
        en: 'Deckbuilder: each card in the search shows its price before you add it.',
        pt: 'Deckbuilder: cada carta da busca mostra o preço antes de você adicionar.',
      },
    ],
  },
  {
    date: '2026-10-16',
    changes: [
      {
        tag: 'deal',
        en: 'Deckbuilder: build Commander decks on the site. Search cards (by name, type, mana value, inside your commander’s colors), pick one or two commanders, see the curve and the value, and get warned about 100 cards, colors, singleton and banned cards. Unsaved work stays as a draft.',
        pt: 'Deckbuilder: monte decks de Commander no site. Busque cartas (por nome, tipo, valor de mana, dentro das cores do comandante), escolha um ou dois comandantes, veja a curva e o valor, e receba avisos sobre 100 cartas, cores, singleton e cartas proibidas. O que não foi salvo fica como rascunho.',
      },
      {
        tag: 'table',
        en: 'Compact hand, like untap.in: only the top of your cards shows and a card rises fully on hover, leaving more room for the battlefield. The arrow next to your graveyard switches between the compact and the whole hand.',
        pt: 'Mão compacta, como no untap.in: aparece só o topo das cartas e a carta sobe inteira ao passar o mouse, sobrando mais espaço para o campo. A seta ao lado do cemitério alterna entre a mão compacta e a inteira.',
      },
      {
        tag: 'table',
        en: 'Ending a game now needs another player to confirm the winner; once confirmed, the win counts in the ranking and the table closes.',
        pt: 'Encerrar a partida agora precisa da confirmação de outro jogador; confirmado, a vitória conta no ranking e a mesa fecha.',
      },
      {
        tag: 'fix',
        en: 'The ranking now shows pool decks too (before, wins with them counted in the total but did not appear in the deck boards).',
        pt: 'O ranking agora mostra também os decks da pool (antes, as vitórias com eles contavam no total mas não apareciam nos quadros de decks).',
      },
      {
        tag: 'table',
        en: 'Deck rules when opening a table: maximum bracket, number of tutors and deck value (up to $150 or $300). Decks outside the rules can’t be loaded.',
        pt: 'Regras dos decks ao abrir a mesa: bracket máximo, quantidade de tutores e valor do deck (até US$ 150 ou US$ 300). Decks fora das regras não podem ser carregados.',
      },
      {
        tag: 'deal',
        en: 'Estimated value of precons and your own decks (sum of the card prices on Scryfall, in dollars and euros), with the most expensive cards. The catalog can sort by price.',
        pt: 'Valor estimado dos precons e dos seus decks (soma dos preços das cartas no Scryfall, em dólar e euro), com as cartas mais caras. O catálogo ordena por preço.',
      },
      {
        tag: 'table',
        en: 'More room for the opponents: their battlefields are now as tall as yours, and the action buttons sit in one row above your zones.',
        pt: 'Mais espaço para os oponentes: o campo deles agora tem a mesma altura que o seu, e os botões de ação ficam numa linha só acima das suas zonas.',
      },
      {
        tag: 'table',
        en: 'Hovering a card on the battlefield brings it to the front of the cards covering it.',
        pt: 'Passar o mouse numa carta do campo traz ela para a frente das que estão por cima.',
      },
      {
        tag: 'deal',
        en: 'Two rankings: one for games with dealt decks and one for games at tables opened without a deal. Ending a game at the table now counts for the second one.',
        pt: 'Dois rankings: um para partidas com decks sorteados e outro para partidas em mesas abertas sem sorteio. Encerrar a partida na mesa agora conta para o segundo.',
      },
      {
        tag: 'table',
        en: 'New table window: name, playstyle (beginner to competitive), 1 vs 1 or 3+ players, friends only and spectators on or off. With 3+, the game starts with whoever is seated; after the first turn, newcomers can only watch.',
        pt: 'Janela de nova mesa: nome, estilo de jogo (de iniciante a competitivo), 1 contra 1 ou 3+ jogadores, só amigos e espectadores ligados ou não. Com 3+, a partida começa com quem estiver sentado; depois do primeiro turno, quem chegar só assiste.',
      },
      {
        tag: 'account',
        en: 'Friends: add someone by username; they accept and can join your "friends only" tables.',
        pt: 'Amigos: adicione alguém pelo nome de usuário; a pessoa aceita e pode entrar nas suas mesas "só amigos".',
      },
      {
        tag: 'table',
        en: 'Card shortcuts: the card menu reads the card text and does it in one click. Fetch lands and ramp spells search your library and shuffle; token makers create the right tokens; plus draw, mill, scry, +1/+1 counters on your creatures, life drain and board wipes. Ctrl+Z undoes it.',
        pt: 'Atalhos de carta: o menu da carta lê o texto dela e faz com um clique. Terrenos de busca e mágicas de rampa buscam no grimório e embaralham; cartas que criam fichas criam as fichas certas; e ainda comprar, moer, vidência, marcadores +1/+1 nas suas criaturas, drenar vida e limpar o campo. Ctrl+Z desfaz.',
      },
    ],
  },
  {
    date: '2026-10-15',
    changes: [
      {
        tag: 'table',
        en: 'Mana pool on the battlefield, by color: tapping a land or another mana source adds its mana, untapping takes it back. Spend it with − on each color; it empties when the turn passes. Turn it on in the table settings.',
        pt: 'Mana em aberto no campo, por cor: virar um terreno ou outra fonte de mana soma a mana dela, desvirar tira. Gaste com o − de cada cor; ela zera quando o turno passa. Ative nas configurações da mesa.',
      },
      {
        tag: 'site',
        en: 'New "What\'s new" page: every change to the site, day by day.',
        pt: 'Nova página de novidades: todas as mudanças do site, dia a dia.',
      },
      {
        tag: 'table',
        en: 'Spectators can follow a player: their battlefield becomes the main one, with their zones below.',
        pt: 'Quem assiste pode seguir um jogador: o campo dele vira o principal, com as zonas embaixo.',
      },
      {
        tag: 'table',
        en: 'Show your hand to spectators, live, until you hide it. They see it below your battlefield while following you.',
        pt: 'Mostre sua mão para quem está assistindo, ao vivo, até esconder. Quem segue você vê a mão embaixo do seu campo.',
      },
      {
        tag: 'table',
        en: 'Abandon a table for good and free your seat. Just leaving still keeps your seat saved.',
        pt: 'Abandone uma mesa de vez e libere o seu lugar. Só sair continua guardando o lugar.',
      },
      {
        tag: 'table',
        en: 'Favorite and recently used tokens and board helpers at the top of the token window.',
        pt: 'Fichas e ajudantes favoritos e usados por último no topo da janela de fichas.',
      },
      {
        tag: 'table',
        en: 'Pressing Enter in the chat sends the message and gives the keyboard back to the hotkeys.',
        pt: 'Enter no chat envia a mensagem e devolve o teclado para os atalhos.',
      },
      {
        tag: 'privacy',
        en: 'Your email is kept only as a fingerprint: nobody can read it on the server, not even us.',
        pt: 'Seu e-mail fica guardado só como uma impressão digital: ninguém consegue lê-lo no servidor, nem nós.',
      },
      {
        tag: 'privacy',
        en: 'Your password never leaves your browser; only a key derived from it is sent.',
        pt: 'Sua senha nunca sai do navegador; só vai uma chave derivada dela.',
      },
      {
        tag: 'privacy',
        en: 'Private profile in an encrypted vault in your browser, with a recovery code.',
        pt: 'Perfil privado num cofre criptografado no seu navegador, com código de recuperação.',
      },
      {
        tag: 'account',
        en: 'Forgot your password? You can now reset it by email.',
        pt: 'Esqueceu a senha? Agora dá para criar uma nova pelo e-mail.',
      },
    ],
  },
  {
    date: '2026-10-14',
    changes: [
      {
        tag: 'site',
        en: 'The site is now called Upkeeper, at upkeeper.online.',
        pt: 'O site agora se chama Upkeeper, em upkeeper.online.',
      },
      {
        tag: 'site',
        en: 'The virtual table is the new home page; the deck dealer moved to its own page.',
        pt: 'A mesa virtual virou a página inicial; o sorteio de decks ganhou uma página própria.',
      },
      {
        tag: 'site',
        en: 'New preview image when you share a link.',
        pt: 'Nova imagem de prévia ao compartilhar um link.',
      },
      {
        tag: 'table',
        en: 'Commander zone: a frame with one slot per commander, partners side by side.',
        pt: 'Zona do comandante: um quadro com uma vaga por comandante, parceiros lado a lado.',
      },
      {
        tag: 'table',
        en: 'Arrange puts creatures on the top row and other permanents in the middle, centered, without moving your commander.',
        pt: 'Organizar põe as criaturas na fileira de cima e as outras permanentes no meio, centralizadas, sem mexer no comandante.',
      },
      {
        tag: 'table',
        en: 'Filter by card type in the graveyard, exile and library (search and look at the top).',
        pt: 'Filtro por tipo de carta no cemitério, no exílio e no grimório (buscar e olhar o topo).',
      },
      {
        tag: 'table',
        en: 'More symbols and counters; power/toughness now sits below the printed one, without covering the card text.',
        pt: 'Mais símbolos e marcadores; a força/resistência agora fica abaixo da impressa, sem cobrir o texto da carta.',
      },
      {
        tag: 'speed',
        en: 'Actions no longer wait for the database: the table answers faster when it is busy.',
        pt: 'As ações não esperam mais o banco de dados: a mesa responde mais rápido quando está cheia.',
      },
      {
        tag: 'security',
        en: 'Protection against abuse: action limits, a cap on tables per account, a notice when the server is full and sign-in lock after wrong passwords.',
        pt: 'Proteção contra abuso: limite de ações, de mesas por conta, aviso de servidor cheio e bloqueio do login depois de senhas erradas.',
      },
      {
        tag: 'account',
        en: 'Sign in with Google or Discord.',
        pt: 'Entrar com Google ou Discord.',
      },
      {
        tag: 'site',
        en: 'Support page: donate by Pix (QR Code or copy and paste) or Ko-fi, and share the site with your group.',
        pt: 'Página Apoie: doação por Pix (QR Code ou copia e cola) ou Ko-fi, e compartilhar o site com o seu grupo.',
      },
    ],
  },
  {
    date: '2026-10-13',
    changes: [
      {
        tag: 'table',
        en: 'Show your hand to one player or to everyone, live, until you hide it.',
        pt: 'Mostre sua mão para um jogador ou para todos, ao vivo, até esconder.',
      },
      {
        tag: 'table',
        en: 'Watch full tables as a spectator.',
        pt: 'Assista às mesas cheias como espectador.',
      },
      {
        tag: 'table',
        en: 'Public list of open tables: join if there is a free seat, watch if it is full.',
        pt: 'Lista pública de mesas abertas: entre se tiver lugar, assista se estiver cheia.',
      },
      {
        tag: 'table',
        en: 'Named counters with − and + in the card menu, saved to reuse on other cards.',
        pt: 'Marcadores com nome próprio, com − e + no menu da carta, salvos para usar em outras cartas.',
      },
      {
        tag: 'table',
        en: 'The enlarged card shows its counters, current power/toughness and state on the battlefield.',
        pt: 'A carta ampliada mostra os marcadores, a força/resistência atual e a situação dela no campo.',
      },
      {
        tag: 'table',
        en: 'Play with the top of your library revealed: everyone sees the top card until you turn it back.',
        pt: 'Jogue com o topo do grimório revelado: todos veem a carta de cima até você desvirar.',
      },
      {
        tag: 'speed',
        en: 'More stable tables: time limits on the database, automatic recovery and reconnection when the table stops answering.',
        pt: 'Mesas mais estáveis: tempo-limite no banco de dados, recuperação automática e reconexão quando a mesa para de responder.',
      },
      {
        tag: 'fix',
        en: 'A full table now says so (it used to stay on "Connecting…"), and players with a seat join as players even from a watch link.',
        pt: 'Mesa cheia agora avisa (antes ficava em "Conectando…"), e quem tem lugar entra como jogador mesmo vindo do link de assistir.',
      },
      {
        tag: 'fix',
        en: 'Fixed a blank screen when changing pages in Chrome; browsers in Portuguese get the site in Portuguese automatically.',
        pt: 'Corrigida a tela branca ao trocar de página no Chrome; navegadores em português já abrem o site em português.',
      },
    ],
  },
  {
    date: '2026-10-12',
    changes: [
      {
        tag: 'table',
        en: 'Ask for control of a card; whoever controls it accepts or declines.',
        pt: 'Peça o controle de uma carta; quem controla aceita ou recusa.',
      },
      {
        tag: 'table',
        en: 'Away players have their turn skipped, and anyone can pass the turn of someone who disconnected.',
        pt: 'Jogador ausente tem o turno pulado, e qualquer um pode passar o turno de quem caiu.',
      },
      {
        tag: 'table',
        en: "Board helpers: the Monarch, the Initiative, The Ring, Day/Night, City's Blessing, energy, radiation, experience, speed and dungeons.",
        pt: 'Ajudantes da mesa: Monarca, Iniciativa, O Anel, Dia/Noite, Bênção da Cidade, energia, radiação, experiência, velocidade e masmorras.',
      },
      {
        tag: 'table',
        en: 'Full-screen table: a side bar with leave and options, and the turn in the right column.',
        pt: 'Mesa em tela cheia: barra lateral com sair e opções, e o turno na coluna da direita.',
      },
      {
        tag: 'table',
        en: "Opponents' graveyard and exile piles on their battlefield, new cards placed in free space and an Arrange button.",
        pt: 'Pilhas de cemitério e exílio no campo dos oponentes, cartas novas em espaço livre e botão Organizar.',
      },
      {
        tag: 'table',
        en: 'Only whoever controls a card changes its power/toughness and counters.',
        pt: 'Só quem controla a carta muda a força/resistência e os marcadores dela.',
      },
      {
        tag: 'speed',
        en: 'Smaller images on the table and much less server work for each action.',
        pt: 'Imagens menores na mesa e muito menos trabalho do servidor a cada ação.',
      },
      {
        tag: 'deal',
        en: 'Imported decks: the sideboard no longer goes into the deck.',
        pt: 'Decks importados: o sideboard não entra mais no deck.',
      },
    ],
  },
  {
    date: '2026-10-11',
    changes: [
      {
        tag: 'table',
        en: 'Virtual table: play Commander online with your deck, hand, battlefield, zones and a game log.',
        pt: 'Mesa virtual: jogue Commander online com seu deck, mão, campo, zonas e registro da partida.',
      },
      {
        tag: 'table',
        en: 'Play now, commander on the battlefield, tokens, counters, dice and chat.',
        pt: 'Jogar agora, comandante no campo, fichas, marcadores, dados e chat.',
      },
      {
        tag: 'table',
        en: 'Keyboard shortcuts and sounds.',
        pt: 'Atalhos de teclado e sons.',
      },
      {
        tag: 'table',
        en: 'Turns (E key), with untap and draw when your turn starts, or done for you automatically.',
        pt: 'Turnos (tecla E), com desvirar e comprar quando o seu turno começa, ou automático.',
      },
      {
        tag: 'table',
        en: 'End the game with a winner, and play again with the same decks.',
        pt: 'Encerre a partida com um vencedor e jogue de novo com os mesmos decks.',
      },
      {
        tag: 'table',
        en: 'Power/toughness and loyalty counters added automatically.',
        pt: 'Força/resistência e lealdade colocadas automaticamente.',
      },
      {
        tag: 'table',
        en: 'List of your active tables; tables close after 10 minutes without changes.',
        pt: 'Lista das suas mesas ativas; a mesa fecha depois de 10 minutos sem alteração.',
      },
      {
        tag: 'table',
        en: "Full card menu on any player's cards, and shake a card to get the table's attention.",
        pt: 'Menu completo nas cartas de qualquer jogador, e sacudir uma carta para chamar a atenção da mesa.',
      },
      {
        tag: 'table',
        en: 'Library menu: draw, mill, exile or play from the top or bottom, scry with reordering, reveal and scoop.',
        pt: 'Menu do grimório: comprar, moer, exilar ou jogar do topo ou do fundo, vidência com reordenar, revelar e recolher.',
      },
      {
        tag: 'table',
        en: 'Notes on cards, select several cards at once, equip when playing and a custom die.',
        pt: 'Notas nas cartas, selecionar várias cartas de uma vez, equipar ao jogar e dado personalizado.',
      },
      {
        tag: 'table',
        en: 'Table settings: card size, enlarged card, automatic turn, sounds and motion.',
        pt: 'Configurações da mesa: tamanho das cartas, carta ampliada, turno automático, sons e movimento.',
      },
      {
        tag: 'table',
        en: "Undo (Ctrl+Z) and go back to a moment of the game, with the other players' approval.",
        pt: 'Desfazer (Ctrl+Z) e voltar a um momento da partida, com a aprovação dos outros jogadores.',
      },
      {
        tag: 'speed',
        en: 'Faster table updates: only what changed is sent.',
        pt: 'Mesa mais rápida: só o que mudou é enviado.',
      },
      {
        tag: 'deal',
        en: 'Online rooms: each player can re-deal their own deck once per deal.',
        pt: 'Salas online: cada jogador pode resortear o próprio deck uma vez por sorteio.',
      },
    ],
  },
  {
    date: '2026-10-10',
    changes: [
      {
        tag: 'site',
        en: 'Site in English, with a Portuguese option.',
        pt: 'Site em inglês, com opção de português.',
      },
      {
        tag: 'site',
        en: "New look with the commander's art in the spotlight.",
        pt: 'Visual novo com a arte do comandante em destaque.',
      },
      {
        tag: 'deal',
        en: 'Estimated bracket for every deck, a bracket filter in the catalog and a bracket rule for the deal.',
        pt: 'Bracket estimado de cada deck, filtro por bracket no catálogo e regra de bracket no sorteio.',
      },
      {
        tag: 'deal',
        en: 'Deck analysis and a power level from 1 to 10.',
        pt: 'Análise do deck e nível de poder de 1 a 10.',
      },
      {
        tag: 'site',
        en: 'Admin panel to look after the site.',
        pt: 'Painel de administração para cuidar do site.',
      },
    ],
  },
  {
    date: '2026-10-09',
    changes: [
      {
        tag: 'deal',
        en: 'Winners, ranking, "My deals" and statistics for each deck.',
        pt: 'Vencedores, ranking, "Meus sorteios" e estatísticas de cada deck.',
      },
      {
        tag: 'deal',
        en: 'Room QR code, link preview image and an option to clear your history.',
        pt: 'QR Code da sala, imagem de prévia do link e opção de zerar o histórico.',
      },
      {
        tag: 'site',
        en: 'A notice while the server is waking up.',
        pt: 'Aviso enquanto o servidor está acordando.',
      },
      {
        tag: 'site',
        en: 'Donation page (Ko-fi).',
        pt: 'Página de doação (Ko-fi).',
      },
      {
        tag: 'speed',
        en: 'Faster site: retries, kept-alive connections, compression and pages loaded only when opened.',
        pt: 'Site mais rápido: novas tentativas, conexão mantida, compressão e páginas carregadas só quando abertas.',
      },
    ],
  },
  {
    date: '2026-10-08',
    changes: [
      {
        tag: 'deal',
        en: 'First version online: catalog of the official Commander precons with filters, a page for each deck with its card list, and a random deal of precons for 2 to 4 players.',
        pt: 'Primeira versão no ar: catálogo dos precons oficiais de Commander com filtros, página de cada deck com a lista de cartas e sorteio de precons para 2 a 4 jogadores.',
      },
    ],
  },
  {
    date: '2026-10-07',
    changes: [
      {
        tag: 'site',
        en: 'The project begins: importing the official Commander precons and their card images.',
        pt: 'Começo do projeto: importação dos precons oficiais de Commander e das imagens das cartas.',
      },
    ],
  },
]
