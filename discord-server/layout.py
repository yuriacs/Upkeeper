"""O servidor do Upkeeper no Discord: cargos, canais, permissões e textos.

Tudo aqui é só dado; quem aplica é setup_server.py. Para mudar um texto ou um canal, edite este
arquivo e rode o script de novo: ele atualiza o que já existe em vez de duplicar.

Nos textos, {#canal} vira a menção do canal e {@Cargo} a menção do cargo.
"""

SITE = "https://www.upkeeper.online"
GOLD = 0xECB93F

GUILD = {
    "name": "Upkeeper",
    "description": "Mesa virtual gratuita de Magic Commander. Ache mesa, troque ideia de decks e acompanhe os torneios.",
    "icon": "../frontend/public/app-icon-512.png",
    "preferred_locale": "pt-BR",
}

# Permissões (bits da API do Discord)
P = {
    "CREATE_INSTANT_INVITE": 1 << 0, "KICK_MEMBERS": 1 << 1, "BAN_MEMBERS": 1 << 2,
    "ADMINISTRATOR": 1 << 3, "MANAGE_CHANNELS": 1 << 4, "MANAGE_GUILD": 1 << 5,
    "ADD_REACTIONS": 1 << 6, "VIEW_AUDIT_LOG": 1 << 7, "PRIORITY_SPEAKER": 1 << 8, "STREAM": 1 << 9,
    "VIEW_CHANNEL": 1 << 10, "SEND_MESSAGES": 1 << 11, "MANAGE_MESSAGES": 1 << 13,
    "EMBED_LINKS": 1 << 14, "ATTACH_FILES": 1 << 15, "READ_MESSAGE_HISTORY": 1 << 16,
    "MENTION_EVERYONE": 1 << 17, "USE_EXTERNAL_EMOJIS": 1 << 18, "CONNECT": 1 << 20,
    "SPEAK": 1 << 21, "MUTE_MEMBERS": 1 << 22, "DEAFEN_MEMBERS": 1 << 23, "MOVE_MEMBERS": 1 << 24,
    "USE_VAD": 1 << 25, "CHANGE_NICKNAME": 1 << 26, "MANAGE_NICKNAMES": 1 << 27,
    "MANAGE_ROLES": 1 << 28, "MANAGE_WEBHOOKS": 1 << 29, "MANAGE_GUILD_EXPRESSIONS": 1 << 30,
    "USE_APPLICATION_COMMANDS": 1 << 31, "REQUEST_TO_SPEAK": 1 << 32, "MANAGE_EVENTS": 1 << 33,
    "MANAGE_THREADS": 1 << 34, "CREATE_PUBLIC_THREADS": 1 << 35, "CREATE_PRIVATE_THREADS": 1 << 36,
    "USE_EXTERNAL_STICKERS": 1 << 37, "SEND_MESSAGES_IN_THREADS": 1 << 38,
    "USE_EMBEDDED_ACTIVITIES": 1 << 39, "MODERATE_MEMBERS": 1 << 40, "USE_SOUNDBOARD": 1 << 42,
    "CREATE_EVENTS": 1 << 44, "USE_EXTERNAL_SOUNDS": 1 << 45, "SEND_VOICE_MESSAGES": 1 << 46,
    "SEND_POLLS": 1 << 49, "USE_EXTERNAL_APPS": 1 << 50,
}


def perms(*names: str) -> int:
    total = 0
    for name in names:
        total |= P[name]
    return total


# O que todo mundo pode fazer (cargo @everyone). Sem @everyone/@here para membros.
EVERYONE = perms(
    "CREATE_INSTANT_INVITE", "CHANGE_NICKNAME", "VIEW_CHANNEL", "SEND_MESSAGES",
    "SEND_MESSAGES_IN_THREADS", "CREATE_PUBLIC_THREADS", "EMBED_LINKS", "ATTACH_FILES",
    "ADD_REACTIONS", "USE_EXTERNAL_EMOJIS", "USE_EXTERNAL_STICKERS", "READ_MESSAGE_HISTORY",
    "CONNECT", "SPEAK", "STREAM", "USE_VAD", "USE_APPLICATION_COMMANDS", "USE_EMBEDDED_ACTIVITIES",
    "REQUEST_TO_SPEAK", "SEND_VOICE_MESSAGES", "SEND_POLLS", "USE_EXTERNAL_APPS", "USE_SOUNDBOARD",
    "USE_EXTERNAL_SOUNDS",
)

MOD = perms(
    "KICK_MEMBERS", "BAN_MEMBERS", "MANAGE_MESSAGES", "MANAGE_THREADS", "MODERATE_MEMBERS",
    "MUTE_MEMBERS", "DEAFEN_MEMBERS", "MOVE_MEMBERS", "MANAGE_NICKNAMES", "VIEW_AUDIT_LOG",
    "MENTION_EVERYONE", "MANAGE_EVENTS", "CREATE_EVENTS", "PRIORITY_SPEAKER",
)
TEAM = MOD | perms("MANAGE_CHANNELS", "MANAGE_ROLES", "MANAGE_GUILD", "MANAGE_WEBHOOKS", "MANAGE_GUILD_EXPRESSIONS")

# Cargos, do mais alto para o mais baixo. Os três últimos cada um escolhe para si na entrada.
ROLES = [
    {"name": "Equipe Upkeeper", "color": 0xE4572E, "hoist": True, "mentionable": True, "permissions": TEAM},
    {"name": "Moderação", "color": 0x38BDF8, "hoist": True, "mentionable": True, "permissions": MOD},
    # Fundador e Apoiador chegam sozinhos para quem ligou o Discord na conta do site
    # (backend/accounts/discord_roles.py procura os cargos por estes nomes: não renomeie).
    {"name": "Fundador", "color": 0xF59E0B, "hoist": True, "mentionable": False, "permissions": 0},
    {"name": "Apoiador", "color": GOLD, "hoist": True, "mentionable": False, "permissions": 0},
    {"name": "Campeão", "color": 0x10B981, "hoist": True, "mentionable": False, "permissions": 0},
    {"name": "Procurando mesa", "color": 0, "hoist": False, "mentionable": True, "permissions": 0},
    {"name": "Torneios", "color": 0, "hoist": False, "mentionable": False, "permissions": 0},
    {"name": "Novidades", "color": 0, "hoist": False, "mentionable": False, "permissions": 0},
]
STAFF = ["Equipe Upkeeper", "Moderação"]


def embed(title: str, description: str = "", fields: list[tuple[str, str]] | None = None, footer: str | None = None) -> dict:
    out: dict = {"title": title, "color": GOLD}
    if description:
        out["description"] = description
    if fields:
        out["fields"] = [{"name": n, "value": v, "inline": False} for n, v in fields]
    if footer:
        out["footer"] = {"text": footer}
    return out


# ---------------------------------------------------------------------------------------------
# Textos
# ---------------------------------------------------------------------------------------------

WELCOME = [
    {"embeds": [embed(
        "Bem-vindo à comunidade do Upkeeper! 🃏",
        "O **Upkeeper** é uma mesa virtual gratuita de **Magic Commander**: você monta (ou sorteia) um deck, "
        "abre uma mesa e joga com até três amigos direto no navegador, sem instalar nada.\n\n"
        "Este servidor é o lugar para achar mesa, trocar ideia sobre decks, acompanhar os torneios e ajudar "
        "a deixar o site melhor.",
        [
            ("Comece por aqui",
             "1. Leia as {#regras}.\n"
             "2. Dúvidas rápidas? O {#faq} responde as mais comuns.\n"
             "3. Conte quem você é em {#apresente-se}.\n"
             "4. Quer jogar agora? Poste em {#procurando-mesa}."),
            ("Escolha seus avisos",
             "Em **Canais e cargos**, no topo da lista de canais, você escolhe ser chamado quando alguém "
             "procura mesa ({@Procurando mesa}), quando abre torneio ({@Torneios}) e quando sai novidade no "
             "site ({@Novidades})."),
            ("Apoiador do site?",
             "Ligue o Discord na sua conta do Upkeeper (Minha conta > Formas de entrar) e os cargos "
             "{@Apoiador} e {@Fundador} chegam sozinhos aqui."),
            ("Links",
             f"🎲 [Jogar]({SITE}/table) · 🎓 [Tutorial]({SITE}/tutorial) · 🏆 [Torneios]({SITE}/tournaments)\n"
             f"📈 [Ranking]({SITE}/ranking) · ✨ [Novidades]({SITE}/changelog) · 💛 [Apoie]({SITE}/support)"),
        ],
        footer="Upkeeper não é afiliado à Wizards of the Coast.",
    )]},
]

RULES = [
    {"embeds": [embed(
        "📜 Regras do servidor",
        "Valem aqui e nas mesas do Upkeeper. São poucas e de bom senso:",
        [
            ("1. Respeito acima de tudo",
             "Sem ofensa, preconceito, assédio ou ataque pessoal. Discordar de uma jogada é normal; humilhar quem jogou, não."),
            ("2. Jogo limpo",
             "A mesa do Upkeeper não tem motor de regras: ela confia em quem joga. Não mexa nas cartas dos outros, "
             "não \"esqueça\" gatilho de propósito e não abandone a partida sem avisar."),
            ("3. Combine a mesa antes",
             "Antes de embaralhar, diga o nível de poder do deck e o que você não curte (combo infinito, "
             "stax, partida longa). Mesa combinada é mesa divertida."),
            ("4. Sem spam e sem divulgação",
             "Propaganda de outros servidores, lojas, canais ou sorteios só com autorização da equipe. "
             "Nada de flood nem de mensagem repetida em vários canais."),
            ("5. Conteúdo adequado",
             "Nada de NSFW, gore ou conteúdo ilegal. Proxy para jogar é tranquilo; vender carta falsificada, não."),
            ("6. Cada coisa no seu canal",
             "Bugs em {#bugs}, dúvidas em {#ajuda}, ideias em {#sugestoes}. Fora do português, use {#english}."),
            ("7. Privacidade",
             "Não poste dados pessoais seus ou de outras pessoas (telefone, endereço, e-mail). "
             "A equipe **nunca** pede sua senha, nem aqui nem no site."),
            ("8. Pings com moderação",
             "{@Procurando mesa} é para chamar gente para jogar agora, no máximo uma vez a cada 30 minutos. "
             "Não marque a equipe por coisa que dá para esperar."),
            ("9. A moderação decide",
             "A equipe pode apagar mensagens, silenciar ou banir quem quebrar as regras. Teve problema com "
             "alguém aqui ou numa mesa? Chame {@Moderação} ou {@Equipe Upkeeper} no privado, com print e o "
             "código da mesa se for o caso."),
        ],
        footer="Também valem os Termos de Serviço e as Diretrizes da Comunidade do Discord.",
    )]},
]

ANNOUNCEMENTS = [
    {"embeds": [embed(
        "📣 Avisos",
        "Aqui sai o que é importante para todo mundo: manutenção no site, eventos, torneios grandes e "
        "mudanças no servidor.\n\nQuem tem o cargo {@Novidades} ou {@Torneios} é marcado quando o aviso é do "
        "assunto. Escolha os seus em **Canais e cargos**.",
    )]},
]

NEWS = [
    {"embeds": [embed(
        "✨ Novidades do Upkeeper",
        "Cada mudança no site que você nota na mesa aparece aqui: comandos novos, atalhos de carta, "
        "modos de jogo, correções.\n\n"
        f"A lista completa, dia a dia, fica em **[upkeeper.online/changelog]({SITE}/changelog)**.\n"
        "Quer ser marcado quando sair algo novo? Pegue o cargo {@Novidades} em **Canais e cargos**.",
    )]},
]

FAQ = [
    {"embeds": [embed(
        "❓ Perguntas frequentes",
        fields=[
            ("O Upkeeper é pago?",
             f"Não. Jogar é de graça e vai continuar sendo. Quem quiser pode [apoiar o site]({SITE}/support): "
             "a doação libera só enfeites (selo, nome dourado, sleeves, fundo do campo). Nada de jogo fica pago."),
            ("Preciso instalar alguma coisa?",
             "Não: a mesa roda no navegador, feita para computador (mouse e teclado). No celular tem o "
             f"[app de scanner]({SITE}/app) para escanear suas cartas e montar a coleção."),
            ("Nunca joguei lá. Por onde começo?",
             f"Pelo [tutorial]({SITE}/tutorial): uma partida guiada contra o Upkeeper que ensina os comandos da mesa em poucos minutos."),
            ("Posso jogar com o meu deck?",
             f"Pode. Importe a lista em [Meu pool]({SITE}/my-pool), sorteie um precon em [Sortear]({SITE}/draw) "
             f"ou gere um deck a partir de um comandante em [Gerar deck]({SITE}/my-pool/generate)."),
            ("A mesa aplica as regras do Magic?",
             "Não. É uma mesa livre, como na vida real: você move as cartas, controla vida, marcadores e a pilha. "
             "Para os efeitos mais comuns há atalhos de carta que fazem o trabalho repetitivo por você."),
            ("Como acho gente para jogar?",
             "Entre na fila de partidas do site ou poste em {#procurando-mesa} marcando {@Procurando mesa}. "
             "Os canais de voz **Mesa 1–4** estão livres para quem quiser jogar conversando."),
            ("Como funcionam ranking e torneios?",
             f"Partidas valem pontos no [ranking]({SITE}/ranking) (dá para criar mesa sem contar rating). "
             f"Os [torneios]({SITE}/tournaments) têm chave 1v1, 2x2, liga e pré-release selado; os avisos saem em {{#torneios}}."),
            ("Entrei no site com o Discord. Isso liga as duas contas?",
             "Não. O login com Discord só serve para entrar no site. Estar neste servidor não cria conta lá, "
             "e o site não vê o que você faz aqui."),
            ("Achei um bug!",
             "Abra um post em {#bugs} com print, navegador e o código da mesa. Quanto mais detalhe, mais rápido sai a correção."),
        ],
    )]},
]

INTRODUCE = [
    {"embeds": [embed(
        "👋 Apresente-se",
        "Chegou agora? Conta pra gente:\n\n"
        "• seu nome no Upkeeper\n"
        "• de onde você joga\n"
        "• há quanto tempo joga Magic\n"
        "• seu comandante favorito (e o que você mais odeia enfrentar 😅)",
    )]},
]

LFG = [
    {"pin": True, "embeds": [embed(
        "🎲 Procurando mesa",
        "Quer jogar agora? Poste aqui no modelo abaixo e marque {@Procurando mesa} para chamar quem está "
        "disponível (no máximo uma vez a cada 30 minutos).\n\n"
        "```\n"
        "Formato: Commander, 4 jogadores\n"
        "Poder: casual / médio / alto / cEDH\n"
        "Quando: agora (ou 21h)\n"
        "Vagas: 2\n"
        "Mesa: código da mesa, se já abriu\n"
        "```\n"
        f"Para abrir a mesa: **[upkeeper.online/table]({SITE}/table)**. Quer jogar conversando? "
        "Os canais de voz **Mesa 1–4** são de vocês.\n\n"
        "Para receber esses chamados, pegue o cargo em **Canais e cargos**.",
    )]},
]

TOURNAMENTS = [
    {"pin": True, "embeds": [embed(
        "🏆 Torneios",
        f"Conversa e avisos dos [torneios do Upkeeper]({SITE}/tournaments): chave 1v1 e 2x2, liga e "
        "pré-release selado.\n\n"
        "Quando abrir inscrição, quem tem o cargo {@Torneios} é marcado aqui. Combine horário com seus "
        "adversários neste canal e mande o resultado pelo próprio site. Quem ganha leva o cargo {@Campeão}.",
    )]},
]

RESULTS = [
    {"embeds": [embed(
        "📸 Resultados e replays",
        "Mostre como foi: a imagem de resumo do fim da partida, o link de um replay que valeu a pena, "
        f"a sua [retrospectiva do ano]({SITE}/recap). Jogada absurda merece plateia.",
    )]},
]

ENGLISH = [
    {"embeds": [embed(
        "🌎 English",
        "Welcome! Upkeeper is a free virtual table for Magic Commander, and the site works in English too. "
        "Use this channel to chat, find a game or ask for help in English.\n\n"
        f"New here? Start with the [tutorial]({SITE}/tutorial), then [open a table]({SITE}/table).",
    )]},
]

CUBES = [
    {"embeds": [embed(
        "🧊 Cubo e draft",
        f"O Upkeeper tem [draft de cubo]({SITE}/cubes) com importação do CubeCobra e [abertura de pacotes]({SITE}/pack-opening). "
        "Combine drafts aqui, mostre o seu cubo e o deck que saiu dele.",
    )]},
]

PRECONS = [
    {"embeds": [embed(
        "📦 Precons",
        "Qual precon comprar, qual vence qual, o que trocar primeiro. "
        f"Para jogar com um precon sem ter ele, [sorteie um no site]({SITE}/draw).",
    )]},
]

MODLOG = [
    {"embeds": [embed(
        "🛡️ Registro da moderação",
        "Aqui chegam os alertas do AutoMod (spam, golpes, menções em massa) e os avisos do Discord para a equipe.",
    )]},
]

SUPPORTERS = [
    {"embeds": [embed(
        "💛 Canto dos apoiadores",
        "Valeu por manter o Upkeeper no ar! Este canal é só de quem apoia (cargos **Apoiador** e **Fundador**) "
        "e da equipe.\n\n"
        "• Toda virada de mês sai aqui a **enquete dos apoiadores**: vote no site, na página Apoie, no que entra "
        "a seguir; o resultado sai no {#novidades}.\n"
        "• Ideia sua que virar recurso aparece nas novidades com o seu nome.\n"
        "• Recursos novos às vezes aparecem aqui antes para testar.\n\n"
        f"O cargo chega sozinho para quem conectou o Discord em Minha conta: {SITE}/account",
    )]},
]

# Postagens fixadas no topo dos fóruns
HELP_POST = {"name": "Como pedir ajuda", "embeds": [embed(
    "Como pedir ajuda",
    "Abra um post por dúvida, com um título que diga o problema (\"Não consigo importar meu deck\" é melhor "
    "que \"Ajuda\"). Escolha a etiqueta e conte:\n\n"
    "• o que você tentou fazer\n• o que aconteceu\n• o navegador e se é computador ou celular\n\n"
    "Quando resolver, marque a etiqueta **Resolvido**. Antes de abrir, dá uma olhada no {#faq}.",
)]}
BUG_POST = {"name": "Como relatar um bug", "embeds": [embed(
    "Como relatar um bug",
    "Um post por bug. Para a correção sair rápido, mande:\n\n"
    "• **o que aconteceu** e o que você esperava\n"
    "• **como repetir**, passo a passo\n"
    "• **print ou vídeo**\n"
    "• **navegador** e sistema (ex.: Chrome no Windows)\n"
    "• **código da mesa** ou link do replay, se foi numa partida\n\n"
    "A equipe marca **Em análise** quando começar a olhar e **Corrigido** quando a correção estiver no ar.",
)]}
IDEA_POST = {"name": "Como sugerir uma ideia", "embeds": [embed(
    "Como sugerir uma ideia",
    "Um post por ideia, com um título curto. Explique o problema que ela resolve, não só a solução: "
    "\"quero saber de quem é a vez sem olhar a barra\" ajuda mais que \"botão grande de turno\".\n\n"
    "Vote com 👍 nas ideias que você quer ver. A equipe marca **Em estudo**, **Feita** ou **Não vai entrar** "
    "(com o motivo). O que sai aparece em {#novidades}.",
)]}
DECKS_POST = {"name": "Como postar seu deck", "embeds": [embed(
    "Como postar seu deck",
    "Um post por deck. No título, o comandante; no texto, a lista (link do Upkeeper, Moxfield, Archidekt "
    "ou a lista colada) e o que você quer: opinião, ajuda para melhorar, um upgrade barato ou só mostrar.\n\n"
    "Escolha as etiquetas de poder e orçamento para quem for ajudar saber o que sugerir.",
)]}

# ---------------------------------------------------------------------------------------------
# Canais
# ---------------------------------------------------------------------------------------------
# type: text, announcement, forum, voice. access: public, readonly (só a equipe escreve), staff.

CATEGORIES = [
    {"name": "📌 Comece aqui", "channels": [
        {"name": "boas-vindas", "type": "text", "access": "readonly",
         "topic": "Bem-vindo ao Upkeeper! Comece por aqui.", "messages": WELCOME},
        {"name": "regras", "type": "text", "access": "readonly",
         "topic": "As regras do servidor e das mesas.", "messages": RULES},
        {"name": "avisos", "type": "announcement", "access": "readonly",
         "topic": "Avisos importantes da equipe do Upkeeper.", "messages": ANNOUNCEMENTS},
        {"name": "novidades", "type": "announcement", "access": "readonly",
         "topic": f"O que mudou no site. Lista completa: {SITE}/changelog", "messages": NEWS},
        {"name": "faq", "type": "text", "access": "readonly",
         "topic": "Perguntas frequentes sobre o Upkeeper.", "messages": FAQ},
    ]},
    {"name": "💬 Comunidade", "channels": [
        {"name": "geral", "type": "text", "access": "public",
         "topic": "Papo geral da comunidade do Upkeeper."},
        {"name": "apresente-se", "type": "text", "access": "public", "slowmode": 60,
         "topic": "Conte quem você é e qual seu comandante favorito.", "messages": INTRODUCE},
        {"name": "magic-geral", "type": "text", "access": "public",
         "topic": "Magic em geral: coleções novas, spoilers, banimentos, histórias de mesa."},
        {"name": "off-topic", "type": "text", "access": "public",
         "topic": "Tudo que não é Magic."},
        {"name": "english", "type": "text", "access": "public",
         "topic": "Chat, games and help in English.", "messages": ENGLISH},
    ]},
    {"name": "🎲 Jogar", "channels": [
        {"name": "procurando-mesa", "type": "text", "access": "public", "slowmode": 60,
         "topic": "Ache gente para jogar agora. Use o modelo fixado e marque @Procurando mesa.", "messages": LFG},
        {"name": "torneios", "type": "text", "access": "public",
         "topic": f"Torneios do Upkeeper: inscrições, horários e resultados. {SITE}/tournaments", "messages": TOURNAMENTS},
        {"name": "resultados-e-replays", "type": "text", "access": "public",
         "topic": "Resumos de partida, replays e retrospectivas.", "messages": RESULTS},
    ]},
    {"name": "🃏 Decks", "channels": [
        {"name": "decks", "type": "forum", "access": "public", "layout": "gallery",
         "topic": "Um post por deck: o comandante no título, a lista e o que você quer (opinião, ajuda, upgrade).",
         "tags": [("Precon", "📦"), ("Upgrade", "⬆️"), ("Orçamento baixo", "🪙"), ("Casual", "🙂"),
                  ("Médio", "⚔️"), ("Alto poder", "🔥"), ("cEDH", "💀"), ("Pedindo ajuda", "🙋")],
         "posts": [DECKS_POST]},
        {"name": "precons", "type": "text", "access": "public",
         "topic": "Qual precon comprar, qual vence qual, o que trocar primeiro.", "messages": PRECONS},
        {"name": "cubos-e-draft", "type": "text", "access": "public",
         "topic": f"Draft de cubo no Upkeeper: {SITE}/cubes", "messages": CUBES},
    ]},
    {"name": "🛠️ Suporte", "channels": [
        {"name": "ajuda", "type": "forum", "access": "public",
         "topic": "Uma dúvida por post. Conte o que tentou, o que aconteceu e em qual navegador. Veja antes o #faq.",
         "tags": [("Conta", "👤"), ("Mesa", "🎲"), ("Decks", "🃏"), ("Torneios", "🏆"), ("Celular", "📱"),
                  ("Resolvido", "✅", True)],
         "posts": [HELP_POST]},
        {"name": "bugs", "type": "forum", "access": "public",
         "topic": "Um bug por post: o que aconteceu, como repetir, print, navegador e código da mesa.",
         "tags": [("Mesa", "🎲"), ("Site", "🌐"), ("App do celular", "📱"), ("Em análise", "🔎", True),
                  ("Corrigido", "✅", True), ("Não é bug", "🙅", True)],
         "posts": [BUG_POST]},
        {"name": "sugestoes", "type": "forum", "access": "public", "reaction": "👍",
         "topic": "Uma ideia por post. Explique o problema que ela resolve. Vote com 👍.",
         "tags": [("Mesa", "🎲"), ("Decks", "🃏"), ("Torneios", "🏆"), ("Site", "🌐"),
                  ("Em estudo", "🤔", True), ("Feita", "✅", True), ("Não vai entrar", "🚫", True)],
         "posts": [IDEA_POST]},
    ]},
    {"name": "🔊 Voz", "channels": [
        {"name": "Mesa 1", "type": "voice", "access": "public", "user_limit": 6},
        {"name": "Mesa 2", "type": "voice", "access": "public", "user_limit": 6},
        {"name": "Mesa 3", "type": "voice", "access": "public", "user_limit": 6},
        {"name": "Mesa 4", "type": "voice", "access": "public", "user_limit": 6},
        {"name": "Bate-papo", "type": "voice", "access": "public"},
    ]},
    {"name": "💛 Apoiadores", "access": "supporters", "channels": [
        {"name": "apoiadores", "type": "text", "access": "supporters",
         "topic": "Só para apoiadores e Fundadores: enquete do mês, novidades antes e papo com a equipe.",
         "messages": SUPPORTERS},
        {"name": "Apoiadores (voz)", "type": "voice", "access": "supporters"},
    ]},
    {"name": "🔒 Equipe", "access": "staff", "channels": [
        {"name": "equipe", "type": "text", "access": "staff", "topic": "Conversa da equipe."},
        {"name": "mod-log", "type": "text", "access": "staff",
         "topic": "Alertas do AutoMod e avisos do Discord para a equipe.", "messages": MODLOG},
        {"name": "entradas", "type": "text", "access": "staff",
         "topic": "Quem entrou no servidor e quem impulsionou (mensagens automáticas do Discord). Só a equipe vê."},
    ]},
]

# ---------------------------------------------------------------------------------------------
# Comunidade: entrada, tela de boas-vindas e AutoMod
# ---------------------------------------------------------------------------------------------

COMMUNITY = {
    "rules_channel": "regras",
    "updates_channel": "mod-log",   # avisos do Discord para os admins
    "system_channel": "entradas",   # "Fulano entrou no servidor": só a equipe vê, fora do #geral
}

WELCOME_SCREEN = {
    "description": "Mesa virtual gratuita de Magic Commander. Ache mesa, troque ideia de decks e acompanhe os torneios.",
    "channels": [
        ("regras", "Leia antes de jogar", "📜"),
        ("procurando-mesa", "Ache gente para jogar agora", "🎲"),
        ("apresente-se", "Conte quem você é", "👋"),
        ("decks", "Mostre e melhore seus decks", "🃏"),
        ("ajuda", "Tire suas dúvidas", "❓"),
    ],
}

# Perguntas de quem entra (Canais e cargos). Os cargos aqui são escolhidos por cada um.
ONBOARDING = {
    "default_channels": [
        "boas-vindas", "regras", "avisos", "novidades", "faq", "geral", "apresente-se", "magic-geral",
        "off-topic", "procurando-mesa", "torneios", "resultados-e-replays", "precons", "ajuda", "bugs",
        "sugestoes", "Mesa 1", "Mesa 2", "Mesa 3", "Mesa 4", "Bate-papo",
    ],
    "prompts": [
        {"title": "Quais chamados você quer receber?", "single": False, "required": False, "options": [
            {"title": "Procurando mesa", "description": "Ser marcado quando alguém procura gente para jogar agora",
             "emoji": "🎲", "roles": ["Procurando mesa"], "channels": ["procurando-mesa"]},
            {"title": "Torneios", "description": "Saber quando abrem as inscrições",
             "emoji": "🏆", "roles": ["Torneios"], "channels": ["torneios"]},
            {"title": "Novidades do site", "description": "Ser avisado quando sai algo novo na mesa",
             "emoji": "✨", "roles": ["Novidades"], "channels": ["novidades"]},
        ]},
        {"title": "O que mais te interessa?", "single": False, "required": False, "options": [
            {"title": "Montar decks", "description": "Mostrar listas e pedir ajuda para melhorar",
             "emoji": "🃏", "channels": ["decks", "precons"]},
            {"title": "Cubo e draft", "description": "Drafts de cubo e abertura de pacotes",
             "emoji": "🧊", "channels": ["cubos-e-draft"]},
            {"title": "I speak English", "description": "Chat and games in English",
             "emoji": "🌎", "channels": ["english"]},
        ]},
    ],
}

SCAM_KEYWORDS = [
    "*free nitro*", "*nitro grátis*", "*nitro gratis*", "*discord-nitro*", "*discordnitro*",
    "*steamcommunity.ru*", "*steamcommunlty*", "*dlscord*", "*discorcl*", "*@everyone free*",
]

# Comandos do bot. Quem responde é o backend do site (backend/accounts/discord_commands.py), pela
# "Interactions Endpoint URL" do app no Developer Portal. Tipo 3 = texto.
COMMANDS = [
    {"name": "carta", "description": "Mostra uma carta de Magic (texto, imagem e se é legal no Commander)",
     "options": [{"type": 3, "name": "nome", "description": "Nome da carta, em inglês", "required": True,
                  "autocomplete": True}]},
    {"name": "perfil", "description": "Mostra o perfil de alguém no Upkeeper",
     "options": [{"type": 3, "name": "usuario", "description": "Nome de usuário no site (vazio: o seu, se ligou o Discord)",
                  "required": False}]},
    {"name": "ranking", "description": "Os melhores do ranking das mesas do Upkeeper"},
    {"name": "mesa", "description": "Abre uma mesa no Upkeeper e mostra o link (precisa do Discord ligado na conta)",
     "options": [
         {"type": 4, "name": "jogadores", "description": "Quantos lugares", "required": False,
          "choices": [{"name": "2 (um contra um)", "value": 2}, {"name": "4", "value": 4}, {"name": "5", "value": 5}]},
         {"type": 3, "name": "titulo", "description": "Nome da mesa", "required": False, "max_length": 60},
         {"type": 3, "name": "estilo", "description": "Clima da mesa", "required": False,
          "choices": [{"name": "Iniciante", "value": "beginner"}, {"name": "Deck diferentão", "value": "janky"},
                      {"name": "Tranquila", "value": "relaxed"}, {"name": "Otimizada", "value": "optimized"},
                      {"name": "Competitiva", "value": "competitive"}]},
         {"type": 5, "name": "rating", "description": "A partida conta rating? (padrão: sim)", "required": False},
     ]},
    {"name": "desafiar", "description": "Desafia alguém para um 1v1 no Upkeeper (precisa do Discord ligado na conta)",
     "options": [
         {"type": 6, "name": "usuario", "description": "Quem você quer desafiar", "required": True},
         {"type": 3, "name": "titulo", "description": "Nome da mesa", "required": False, "max_length": 60},
         {"type": 5, "name": "rating", "description": "A partida conta rating? (padrão: sim)", "required": False},
     ]},
]


# Linked Roles (accounts/discord_linked.py): números do Upkeeper que um cargo pode exigir.
# type 2 = "maior ou igual a". As chaves precisam bater com discord_linked.stats().
LINKED_ROLES = [
    {"type": 2, "key": "partidas", "name": "Partidas", "description": "Partidas jogadas nas mesas do Upkeeper"},
    {"type": 2, "key": "vitorias", "name": "Vitórias", "description": "Vitórias nas mesas do Upkeeper"},
    {"type": 2, "key": "rating", "name": "Rating", "description": "Rating das mesas do Upkeeper"},
]
