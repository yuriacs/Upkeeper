import uuid

from django.conf import settings
from django.db import models

from decks.models import BracketFields, Card, Deck


class OwnedPrecon(models.Model):
    """Um precon oficial que o usuário tem (entra na deckpool dele)."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="owned_precons")
    deck = models.ForeignKey(Deck, on_delete=models.CASCADE, related_name="owners")
    created_at = models.DateTimeField(auto_now_add=True)
    # Organização do "Meu pool" (só o dono vê): uma pasta e etiquetas livres
    folder = models.CharField("pasta", max_length=40, blank=True)
    tags = models.JSONField("etiquetas", default=list, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "deck"], name="unique_owned_precon")]
        verbose_name = "precon do usuário"
        verbose_name_plural = "precons dos usuários"

    def __str__(self):
        return f"{self.user} — {self.deck}"


class UserDeck(BracketFields):
    """Deck montado pelo usuário, importado a partir de uma lista colada."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="user_decks")
    name = models.CharField("nome", max_length=100)
    face_commander = models.ForeignKey(Card, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    color_identity = models.CharField("identidade de cor", max_length=5, blank=True)
    decklist_text = models.TextField("lista original", blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    # Organização do "Meu pool" (só o dono vê): uma pasta e etiquetas livres
    folder = models.CharField("pasta", max_length=40, blank=True)
    tags = models.JSONField("etiquetas", default=list, blank=True)

    cards = models.ManyToManyField(Card, through="UserDeckCard", related_name="user_decks")

    class Meta:
        ordering = ["name"]
        verbose_name = "deck de usuário"
        verbose_name_plural = "decks de usuários"

    def __str__(self):
        return f"{self.name} ({self.owner})"


class UserDeckCard(models.Model):
    deck = models.ForeignKey(UserDeck, on_delete=models.CASCADE, related_name="deck_cards")
    card = models.ForeignKey(Card, on_delete=models.PROTECT, related_name="user_deck_cards")
    quantity = models.PositiveSmallIntegerField(default=1)
    is_commander = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["deck", "card", "is_commander"], name="unique_card_per_user_deck_zone"),
        ]


class DeckGuide(models.Model):
    """
    Guia de jogo de um deck montado, escrito pela IA a pedido do dono (pools/generator.py). Fica
    guardado para não pagar a IA de novo a cada visita; aparece para quem abre a página do deck.
    """

    deck = models.OneToOneField(UserDeck, on_delete=models.CASCADE, related_name="ai_guide")
    text = models.JSONField("guia")
    lang = models.CharField("idioma", max_length=2)
    # As cartas do deck quando o guia foi escrito: se mudarem, a página avisa que ele está desatualizado
    cards_hash = models.CharField("cartas", max_length=64)
    written_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "guia de jogo (IA)"
        verbose_name_plural = "guias de jogo (IA)"

    def __str__(self):
        return str(self.deck)


class FavoriteCard(models.Model):
    """
    Carta favorita do usuário no deckbuilder (as que ele mais usa). Guarda só o oracle id (a carta,
    qualquer edição): o navegador busca nome, imagem e preço no Scryfall.
    """

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="favorite_cards")
    oracle_id = models.UUIDField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "oracle_id"], name="unique_favorite_card")]
        ordering = ["-created_at"]
        verbose_name = "carta favorita"
        verbose_name_plural = "cartas favoritas"

    def __str__(self):
        return f"{self.user} — {self.oracle_id}"


class CardArt(models.Model):
    """
    Arte personalizada (alter, proxy, arte de fã) de uma carta ou ficha. Fica ligada à carta (oracle
    id, qualquer edição): todo mundo vê as artes daquela carta e pode usar qualquer uma nos próprios
    decks e fichas. Quem enviou não aparece para os outros; só essa pessoa pode apagá-la. A imagem
    fica no próprio banco, já tratada pelo servidor (pools/services/card_art.py): sem metadados,
    recortada na proporção da carta e em WebP pequeno.
    """

    ART, TOKEN = "art", "token"
    # Face da carta que a arte cobre: a frente ou o verso (cartas de duas faces: Delver, MDFC...)
    FRONT, BACK = 0, 1
    FACES = [(FRONT, "frente"), (BACK, "verso")]

    key = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="card_arts")
    # "token": ficha personalizada montada no site (a imagem é a carta inteira da ficha), para
    # fichas que não existem no Scryfall; tem nome e força/resistência e nunca tem carta
    # (não aparece na galeria de artes). Só o dono cria a ficha na mesa
    kind = models.CharField(max_length=8, choices=[(ART, "arte"), (TOKEN, "ficha")], default=ART)
    name = models.CharField(max_length=80, blank=True)
    power = models.CharField(max_length=4, blank=True)
    toughness = models.CharField(max_length=4, blank=True)
    # Carta da arte. Vazio: arte enviada antes das artes serem por carta e usada em mais de uma
    # carta (ou em nenhuma); ela ganha a carta na primeira vez que o dono a escolhe para uma
    oracle_id = models.UUIDField(null=True, blank=True, db_index=True)
    face = models.PositiveSmallIntegerField("face", choices=FACES, default=FRONT)
    image = models.BinaryField(editable=False)
    width = models.PositiveSmallIntegerField(default=0)
    height = models.PositiveSmallIntegerField(default=0)
    size = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    # Escondida pelo admin depois de denúncia (accounts/moderation.py): o endereço dá 404 e as
    # cartas e fichas voltam à imagem original
    hidden_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "arte personalizada"
        verbose_name_plural = "artes personalizadas"

    def __str__(self):
        return f"arte {self.key} de {self.owner}"


class DeckCardArt(models.Model):
    """
    Qual arte personalizada uma carta usa num deck montado. Ligada pela carta (oracle id), não pela
    linha da lista: sobrevive a salvar o deck de novo e vale para qualquer edição da carta.
    Uma carta com várias cópias pode ter várias artes (uma linha por arte, na ordem de `position`),
    cada uma em `copies` cópias; a mesa reparte as cópias entre elas (card_art.split_copies).
    Carta de duas faces: o verso tem as artes dele (face = verso); a mesa usa a primeira.
    """

    deck = models.ForeignKey(UserDeck, on_delete=models.CASCADE, related_name="card_arts")
    oracle_id = models.UUIDField()
    face = models.PositiveSmallIntegerField("face", choices=CardArt.FACES, default=CardArt.FRONT)
    art = models.ForeignKey(CardArt, on_delete=models.CASCADE, related_name="uses")
    position = models.PositiveSmallIntegerField("ordem", default=0)
    copies = models.PositiveSmallIntegerField("cópias", default=1)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["deck", "oracle_id", "face", "position"], name="unique_deck_card_art_face")
        ]
        verbose_name = "arte de carta no deck"
        verbose_name_plural = "artes de cartas nos decks"


class TokenArt(models.Model):
    """
    Arte personalizada que o usuário escolheu para uma ficha do Scryfall (Treasure, Soldier...):
    a ficha continua a mesma (nome, força/resistência), só a imagem muda, em toda mesa. Ligada
    pela ficha (oracle id): vale para qualquer impressão dela.
    """

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="token_arts")
    oracle_id = models.UUIDField()
    art = models.ForeignKey(CardArt, on_delete=models.CASCADE, related_name="token_uses")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["owner", "oracle_id"], name="unique_token_art")]
        verbose_name = "arte de ficha"
        verbose_name_plural = "artes de fichas"


class GeneratorDay(models.Model):
    """
    Uso do gerador de decks por dia, para o painel do admin saber quanto cada geração custa: quantas
    terminaram, quanto tempo levaram e quantos pedidos fizeram (a maioria sai do navegador, para o
    Scryfall e o EDHREC; os do nosso servidor contam à parte), e os tokens gastos com a IA. Só somas:
    nada de quem gerou nem do que foi gerado (pools/generator.py).
    """

    day = models.DateField("dia", unique=True)
    done = models.PositiveIntegerField("prontas", default=0)
    failed = models.PositiveIntegerField("com erro", default=0)
    cancelled = models.PositiveIntegerField("canceladas", default=0)
    saved = models.PositiveIntegerField("salvas na pool", default=0)
    # Das gerações prontas: tempo no navegador (ms) e pedidos feitos
    ms = models.PositiveBigIntegerField("tempo (ms)", default=0)
    scryfall = models.PositiveIntegerField("pedidos ao Scryfall", default=0)
    edhrec = models.PositiveIntegerField("pedidos ao EDHREC", default=0)
    server = models.PositiveIntegerField("pedidos ao servidor", default=0)
    # IA (Gemini): pedidos, falhas, tokens e o tempo que o servidor esperou a resposta
    ai_describe = models.PositiveIntegerField("IA: frases lidas", default=0)
    ai_guide = models.PositiveIntegerField("IA: guias escritos", default=0)
    ai_failed = models.PositiveIntegerField("IA: falhas", default=0)
    tokens_in = models.PositiveBigIntegerField("tokens de entrada", default=0)
    tokens_out = models.PositiveBigIntegerField("tokens de saída", default=0)
    ai_ms = models.PositiveBigIntegerField("espera pela IA (ms)", default=0)

    class Meta:
        ordering = ["-day"]
        verbose_name = "uso do gerador (dia)"
        verbose_name_plural = "uso do gerador (dias)"

    def __str__(self):
        return f"{self.day}: {self.done} decks"


class CollectionCard(models.Model):
    """
    Uma carta da coleção do jogador (a impressão exata e se é foil), importada do ManaBox, Moxfield,
    Archidekt, Deckbox ou de uma lista (pools/services/collection.py).
    """

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="collection_cards")
    card = models.ForeignKey(Card, on_delete=models.PROTECT, related_name="+")
    foil = models.BooleanField(default=False)
    quantity = models.PositiveIntegerField("quantidade", default=1)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "card", "foil"], name="unique_collection_card")]
        verbose_name = "carta da coleção"
        verbose_name_plural = "cartas das coleções"

    def __str__(self):
        return f"{self.quantity}x {self.card} ({self.user})"
