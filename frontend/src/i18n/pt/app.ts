/**
 * App do celular (/app): scanner de cartas, coleção e decks. Carregado só pelo app (app.html), que
 * não traz os dicionários da mesa nem do gerador: textos iguais aos de lá se repetem aqui.
 */
export const app: Record<string, string> = {
  // Abas e entrada
  'Scan': 'Escanear',
  'Collection': 'Coleção',
  'More': 'Mais',
  'Upkeeper Scanner': 'Upkeeper Scanner',
  'Scan your cards, check your collection and build decks.': 'Escaneie suas cartas, consulte sua coleção e monte decks.',

  // Peças comuns
  'One less': 'Uma a menos',
  'One more': 'Uma a mais',
  'Choose the printing': 'Escolha a edição',
  'Set name, code or number': 'Nome ou código da edição, ou número',
  'Nothing found.': 'Nada encontrado.',
  'OK': 'OK',
  'Undo': 'Desfazer',
  'Could not save. Check your connection and try again.': 'Não deu para salvar. Confira sua conexão e tente de novo.',

  // Scanner
  'Scanner': 'Scanner',
  'Fit a card inside the frame': 'Enquadre uma carta na moldura',
  'Hold still…': 'Segure parado…',
  'Reading…': 'Lendo…',
  'Almost there… hold it a moment': 'Quase… segure mais um pouco',
  'Got it! Show the next card': 'Pronto! Mostre a próxima carta',
  'Can’t read it. More light, no glare, the name sharp. Or search by name.':
    'Não consigo ler. Mais luz, sem reflexo e o nome nítido. Ou busque pelo nome.',
  'No connection to Scryfall. Check your internet.': 'Sem conexão com o Scryfall. Confira sua internet.',
  'Scanning for: {deck}': 'Escaneando para: {deck}',
  'Turn off the flashlight': 'Desligar a lanterna',
  'Turn on the flashlight': 'Ligar a lanterna',
  'Preparing the card reader…': 'Preparando o leitor de cartas…',
  'Only the first time (about 5 MB).': 'Só na primeira vez (cerca de 5 MB).',
  'Could not load the card reader. Check your connection.': 'Não deu para carregar o leitor de cartas. Confira sua conexão.',
  'Paused': 'Pausado',
  'Pause': 'Pausar',
  'Resume': 'Continuar',
  'Is it this one?': 'É esta?',
  'Scanned cards show up here.': 'As cartas escaneadas aparecem aqui.',
  'The camera is blocked. Allow camera access for this site in your browser settings, then try again.':
    'A câmera está bloqueada. Permita o acesso à câmera para este site nos ajustes do navegador e tente de novo.',
  'This browser can’t open the camera here. Use Chrome or Safari, on the https:// address.':
    'Este navegador não consegue abrir a câmera aqui. Use o Chrome ou o Safari, no endereço https://.',
  'No camera found on this device.': 'Nenhuma câmera encontrada neste aparelho.',
  'Could not open the camera.': 'Não deu para abrir a câmera.',
  'Search by name': 'Buscar pelo nome',
  'New deck': 'Deck novo',

  // Adicionar pelo nome
  'Card name (in English)': 'Nome da carta (em inglês)',
  'Could not load the card names. Check your connection.': 'Não deu para carregar os nomes das cartas. Confira sua conexão.',
  'Could not load the printings. Check your connection.': 'Não deu para carregar as edições. Confira sua conexão.',
  'Tap the printing you have:': 'Toque na edição que você tem:',

  // Lista escaneada
  'Scanned': 'Escaneadas',
  'Saved!': 'Salvo!',
  'Not found: {names}': 'Não encontradas: {names}',
  'See collection': 'Ver coleção',
  'Scan more': 'Escanear mais',
  'Start a new deck with them': 'Começar um deck novo com elas',
  'Add to {deck}': 'Adicionar a {deck}',
  'Add to the deck': 'Adicionar ao deck',
  'Save to collection': 'Salvar na coleção',
  'To a deck': 'Para um deck',
  'List cleared.': 'Lista limpa.',
  'No cards yet. Point the camera at a card to start.': 'Nenhuma carta ainda. Aponte a câmera para uma carta para começar.',
  'Make foil': 'Marcar foil',
  'Clear the list': 'Limpar a lista',
  'Add to which deck?': 'Adicionar a qual deck?',

  // Ajustes do scanner
  'Scanner settings': 'Ajustes do scanner',
  'Card language': 'Idioma das cartas',
  'Automatic uses the language printed in the bottom-left corner (cards from 2015 on). Pick one to always use it.':
    'O automático usa o idioma impresso no canto inferior esquerdo (cartas de 2015 em diante). Escolha um para usar sempre.',
  'Automatic (reads the card)': 'Automático (lê a carta)',
  'English': 'Inglês',
  'Portuguese': 'Português',
  'Lock a set': 'Travar uma edição',
  'Scanning a whole set? Lock it and every card comes from it.': 'Escaneando uma edição inteira? Trave-a e todas as cartas vêm dela.',
  'Set name or code': 'Nome ou código da edição',
  'Camera': 'Câmera',
  'Phones with several lenses: if the image is blurry up close, try another one.':
    'Celular com várias lentes: se a imagem fica borrada de perto, tente outra.',
  'Default back camera': 'Câmera traseira padrão',
  'Beep when a card is read': 'Bipar ao ler uma carta',
  'Vibrate when a card is read': 'Vibrar ao ler uma carta',
  'Tips for a good scan': 'Dicas para uma boa leitura',
  'Fill the frame with the card, upright, with the name in the dashed box.':
    'Preencha a moldura com a carta, em pé, com o nome na caixa tracejada.',
  'Good light and no glare on the name (sleeves and foils reflect: tilt a little).':
    'Boa luz e sem reflexo no nome (sleeves e foils refletem: incline um pouco).',
  'Cards from 2015 on also have the set and number read in the bottom-left corner, so the exact printing comes in.':
    'Nas cartas de 2015 em diante, a edição e o número do canto inferior esquerdo também são lidos, e entra a edição exata.',
  'Older cards: the name is read and the newest printing comes in; tap the card in the list to change it.':
    'Cartas mais antigas: o nome é lido e entra a edição mais recente; toque na carta na lista para trocar.',
  'Everything is read on your phone: no image leaves it.': 'Tudo é lido no seu celular: nenhuma imagem sai dele.',

  // Coleção
  'different cards': 'cartas diferentes',
  'copies': 'cópias',
  'value': 'valor',
  'Scan your cards with the camera, or import a list from ManaBox, Moxfield and others on the site.':
    'Escaneie suas cartas com a câmera ou importe uma lista do ManaBox, Moxfield e outros no site.',
  'Scan cards': 'Escanear cartas',
  'Could not load your collection. Check your connection.': 'Não deu para carregar sua coleção. Confira sua conexão.',

  // Decks
  'New': 'Novo',
  'New deck (not saved)': 'Deck novo (não salvo)',
  'unsaved changes': 'mudanças não salvas',
  'Could not load your decks. Check your connection.': 'Não deu para carregar seus decks. Confira sua conexão.',
  'You have no decks yet.': 'Você ainda não tem decks.',
  'Build one here, choosing the commander and the cards, or scan the cards of a deck you already have on the table.':
    'Monte um aqui, escolhendo o comandante e as cartas, ou escaneie as cartas de um deck que você já tem.',
  'Scan a deck': 'Escanear um deck',
  'This deck no longer exists.': 'Este deck não existe mais.',
  'Could not load the deck. Check your connection.': 'Não deu para carregar o deck. Confira sua conexão.',
  'Open in the site’s deckbuilder': 'Abrir no deckbuilder do site',
  '{n} of {total} in your collection': '{n} de {total} na sua coleção',
  'Saved, with notes:': 'Salvo, com observações:',
  'Second commander': 'Segundo comandante',
  'A legendary creature: it sets the colors of the deck.': 'Uma criatura lendária: ela define as cores do deck.',
  'Add cards': 'Adicionar cartas',
  'No cards yet: add them by name or scan the ones you have.': 'Nenhuma carta ainda: adicione pelo nome ou escaneie as que você tem.',
  'Changes saved on this phone until you save the deck.': 'As mudanças ficam guardadas neste celular até você salvar o deck.',
  'Choose a commander to save.': 'Escolha um comandante para salvar.',
  'Make it the commander': 'Tornar comandante',
  'Remove from the deck': 'Tirar do deck',
  'All cards': 'Todas as cartas',
  'Commander name': 'Nome do comandante',
  'Card name': 'Nome da carta',
  'Only cards in your commander’s colors.': 'Só cartas nas cores do seu comandante.',
  'Could not open this card. Try again.': 'Não deu para abrir esta carta. Tente de novo.',
  'Could not search. Check your connection.': 'Não deu para buscar. Confira sua conexão.',
  'No card of your collection fits here.': 'Nenhuma carta da sua coleção serve aqui.',
  'in your collection': 'na sua coleção',
  'Added': 'Adicionada',

  // Mais
  'My account on the site': 'Minha conta no site',
  'Install the app': 'Instalar o app',
  'Put the scanner on your home screen: it opens full screen, like any app, straight into the camera.':
    'Coloque o scanner na tela inicial: ele abre em tela cheia, como qualquer app, direto na câmera.',
  'Install': 'Instalar',
  'In Safari, tap Share': 'No Safari, toque em Compartilhar',
  'Choose “Add to Home Screen”': 'Escolha “Adicionar à Tela de Início”',
  'Open this page in Chrome (Android) or Safari (iPhone) and use “Add to Home Screen”.':
    'Abra esta página no Chrome (Android) ou no Safari (iPhone) e use “Adicionar à tela inicial”.',
  'On the site': 'No site',
  'Deck generator': 'Gerador de decks',
  'What’s new': 'Novidades',
  'Cards are read on your phone: no photo leaves it. Card data and images come from Scryfall.':
    'As cartas são lidas no seu celular: nenhuma foto sai dele. Os dados e as imagens das cartas vêm do Scryfall.',
}
