import uuid

from django.conf import settings
from django.db import models

from .fields import ZlibJSONField


class TableGame(models.Model):
    """Mesa virtual salva a cada ação, para sobreviver a um reinício do servidor (tables/state.py)."""

    code = models.CharField("código", max_length=12, primary_key=True)
    data = ZlibJSONField("estado (zlib)")
    updated_at = models.DateTimeField("atualizada em", auto_now=True, db_index=True)

    class Meta:
        verbose_name = "mesa virtual"
        verbose_name_plural = "mesas virtuais"

    def __str__(self):
        return self.code


class TableReplayTurn(models.Model):
    """
    Um turno já fechado de uma mesa aberta, para rever a partida: gravado uma vez só, ao fechar o
    turno. Antes os turnos iam dentro do estado da mesa, que crescia a partida inteira e era
    regravado a cada poucos segundos. O turno em andamento continua no estado.
    """

    table = models.ForeignKey(TableGame, on_delete=models.CASCADE, related_name="turns")
    index = models.PositiveIntegerField("ordem")
    data = ZlibJSONField("turno (zlib)")

    class Meta:
        verbose_name = "turno de mesa aberta"
        verbose_name_plural = "turnos de mesas abertas"
        constraints = [models.UniqueConstraint(fields=["table", "index"], name="unique_table_turn")]


class TableSeat(models.Model):
    """
    Quem está sentado em cada mesa salva, para "Suas mesas" e a lista de mesas abertas acharem as
    mesas sem abrir o estado de cada uma. Só o id da conta (sem chave estrangeira: a mesa guarda
    o lugar mesmo de quem apagou a conta, até fechar).
    """

    table = models.ForeignKey(TableGame, on_delete=models.CASCADE, related_name="seated")
    user_id = models.PositiveIntegerField("conta", db_index=True)

    class Meta:
        verbose_name = "lugar em mesa aberta"
        verbose_name_plural = "lugares em mesas abertas"
        constraints = [models.UniqueConstraint(fields=["table", "user_id"], name="unique_table_seat")]


class TableResult(models.Model):
    """
    Partida encerrada numa mesa que não veio de um sorteio (as de sorteio vão para o próprio
    sorteio): alimenta o ranking das mesas. Só partidas com vencedor e com 2 ou mais jogadores
    com deck. Sem texto: quem jogou, com qual deck e quem ganhou ficam nas entradas.
    """

    finished_at = models.DateTimeField("encerrada em", auto_now_add=True, db_index=True)
    turns = models.PositiveIntegerField("turnos", default=0)
    # Mesa aberta com "Contar rating" desligado: entra no ranking de vitórias, mas não mexe no
    # rating de ninguém (decks/services/ratings.py)
    rated = models.BooleanField("conta rating", default=True)
    # Two-Headed Giant: duas duplas (a dupla vencedora tem as duas entradas com won)
    teams = models.BooleanField("em duplas", default=False)

    class Meta:
        verbose_name = "partida de mesa"
        verbose_name_plural = "partidas de mesa"

    def __str__(self):
        return f"partida {self.pk}"


class TableResultEntry(models.Model):
    """Um jogador da partida: a conta, o deck (precon ou da pool) e se ganhou."""

    result = models.ForeignKey(TableResult, on_delete=models.CASCADE, related_name="entries")
    # Conta excluída: a partida continua contando para o deck, sem ligação com a pessoa
    player = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="table_games")
    deck = models.ForeignKey("decks.Deck", null=True, blank=True, on_delete=models.SET_NULL, related_name="table_games")
    user_deck = models.ForeignKey("pools.UserDeck", null=True, blank=True, on_delete=models.SET_NULL, related_name="table_games")
    won = models.BooleanField("ganhou", default=False)
    # Colocação (1 = venceu; quem desistiu fica na posição em que saiu). Nulo: não se sabe (a
    # partida acabou com ele ainda jogando, sem ter vencido)
    place = models.PositiveSmallIntegerField("colocação", null=True, blank=True)

    class Meta:
        verbose_name = "jogador da partida"
        verbose_name_plural = "jogadores da partida"


class PlayTime(models.Model):
    """
    Horas jogadas de cada conta (aparece no perfil): soma da duração das partidas, do primeiro
    turno até o fim (confirmado ou a mesa fechar), com pelo menos 2 jogadores com deck.
    """

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="play_time")
    seconds = models.PositiveBigIntegerField(default=0)
    games = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "tempo de jogo"
        verbose_name_plural = "tempo de jogo"

    def __str__(self):
        return f"{self.user_id}: {self.seconds // 3600} h"


class PlayYear(models.Model):
    """
    Horas jogadas de cada conta em cada ano, para a retrospectiva do ano (accounts/recap.py): a mesma
    soma do PlayTime, separada por ano. A de 2026 começou com o total do PlayTime, que até então só
    tinha partidas de 2026 (o PlayTime existe desde outubro de 2026).
    """

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    year = models.PositiveSmallIntegerField("ano")
    seconds = models.PositiveBigIntegerField(default=0)
    games = models.PositiveIntegerField(default=0)

    class Meta:
        verbose_name = "tempo de jogo no ano"
        verbose_name_plural = "tempo de jogo por ano"
        constraints = [models.UniqueConstraint(fields=["user", "year"], name="unique_play_year")]

    def __str__(self):
        return f"{self.user_id} em {self.year}: {self.seconds // 3600} h"


class PlayerGameStats(models.Model):
    """
    Os números de um jogador numa partida (cartas jogadas, comandante, fichas, dados, menor vida, se
    ganhou), tirados da partida para rever ao salvar (tables/recap_stats.py). Servem à retrospectiva
    do ano e ficam depois que a partida para rever some (REPLAY_DAYS). Sem coluna de texto: nomes de
    cartas e contagens, compactados. Somem com a conta.
    """

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    # A partida para rever de onde saíram (sem chave estrangeira: ela some antes destes números)
    replay_id = models.PositiveIntegerField("partida", db_index=True)
    finished_at = models.DateTimeField("encerrada em", db_index=True)
    data = ZlibJSONField("números (zlib)")

    class Meta:
        verbose_name = "números da partida"
        verbose_name_plural = "números das partidas"
        constraints = [models.UniqueConstraint(fields=["replay_id", "user"], name="unique_player_game_stats")]


class GameReplay(models.Model):
    """
    Uma partida para rever (Histórico → Rever): o resumo de cada turno, compactado (zlib + JSON),
    com os nomes de usuário, os decks e as cartas no campo. Sem coluna de texto: só quem jogou vê
    (GameReplayPlayer). Some depois de REPLAY_DAYS (tables/store.py).
    """

    finished_at = models.DateTimeField("encerrada em", auto_now_add=True, db_index=True)
    turns = models.PositiveIntegerField("turnos", default=0)
    data = models.BinaryField("partida (zlib)", editable=False)
    # Só o que a lista do histórico mostra (replay_summary), para ela não abrir cada partida inteira
    summary = ZlibJSONField("resumo (zlib)", null=True, editable=False)
    # A mesa inteira ao fechar sem vencedor (zlib + JSON), para restaurar a partida (tables/views.py)
    resume = models.BinaryField("mesa para restaurar (zlib)", null=True, editable=False)
    # Código da mesa restaurada a partir desta partida (para os outros jogadores voltarem a ela)
    restored_code = models.CharField("restaurada na mesa", max_length=12, blank=True, default="")
    # Link público (Rever → Compartilhar): chave aleatória do endereço; vazio = só quem jogou vê
    share = models.CharField("link público", max_length=24, blank=True, default="", db_index=True)
    # Quem ligou o link: o nome dele aparece; o dos outros só se autorizou (PrivateProfile.social_opt_in)
    shared_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                  related_name="+")
    # Na página de replays públicos (só com o link ligado, e se um jogador marcou) e quantas vezes foi vista
    listed = models.BooleanField("na lista pública", default=False, db_index=True)
    views = models.PositiveIntegerField("vezes vista", default=0)

    class Meta:
        verbose_name = "partida para rever"
        verbose_name_plural = "partidas para rever"


def replay_summary(data: dict) -> dict:
    """O resumo de uma partida para rever (GameReplay.data já aberto): a lista do histórico e a pública."""
    return {
        "minutes": round((data["ended"] - data["started"]) / 60),
        "winner": data.get("winner"),
        # "user" e "seat" só para esconder nomes na lista pública: nunca saem na resposta
        "players": [
            {"name": p["name"], "deck": p["deck"].get("name"), "user": p.get("user"), "seat": p.get("seat")}
            for p in data["players"]
        ],
        "restorable": data.get("winner") is None and bool(data["turns"]),
    }


def swap_names(value, names: dict[str, str]):
    """
    Troca nomes de jogador em toda a partida (textos que são só o nome, ou nomes de uma dupla juntos por
    " & ", como o vencedor de um 2x2).
    """
    if isinstance(value, dict):
        return {k: swap_names(v, names) for k, v in value.items()}
    if isinstance(value, list):
        return [swap_names(v, names) for v in value]
    if not isinstance(value, str):
        return value
    if " & " in value and value not in names:
        return " & ".join(names.get(part, part) for part in value.split(" & "))
    return names.get(value, value)


class GameReplayPlayer(models.Model):
    replay = models.ForeignKey(GameReplay, on_delete=models.CASCADE, related_name="players")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="replays")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["replay", "user"], name="unique_replay_player")]


class CustomSymbols(models.Model):
    """Símbolos próprios que a pessoa criou para marcar cartas (tables/symbols.py): lista de emoji e nome."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="custom_symbols")
    items = models.JSONField("símbolos", default=list)

    class Meta:
        verbose_name = "símbolos próprios"
        verbose_name_plural = "símbolos próprios"

    def __str__(self):
        return f"símbolos de {self.user_id}"


class SoundClip(models.Model):
    """Um som do soundboard da mesa (tables/sounds.py). Só o admin envia, já recortado no navegador."""

    key = models.UUIDField(default=uuid.uuid4, unique=True)
    name = models.CharField("nome", max_length=32)
    emoji = models.CharField("emoji", max_length=16, blank=True)
    audio = models.BinaryField("áudio")
    content_type = models.CharField(max_length=32)
    size = models.PositiveIntegerField(default=0)
    position = models.PositiveIntegerField("ordem", default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "som do soundboard"
        verbose_name_plural = "sons do soundboard"

    def __str__(self):
        return f"{self.emoji} {self.name}".strip()


class LiveCostDay(models.Model):
    """
    Custo do cursor ao vivo num dia (UTC), ao lado do resto da mesa e do processo (tables/livecost.py).
    Só totais: nada de contas nem de mesas.
    """

    day = models.DateField(unique=True)
    cursor_in = models.BigIntegerField(default=0)
    cursor_in_bytes = models.BigIntegerField(default=0)
    cursor_out = models.BigIntegerField(default=0)
    cursor_out_bytes = models.BigIntegerField(default=0)
    cursor_cpu = models.FloatField("CPU dos cursores (s)", default=0)
    cursor_seconds = models.FloatField("tempo de mesa com cursor se mexendo (s)", default=0)
    game_in = models.BigIntegerField(default=0)
    game_in_bytes = models.BigIntegerField(default=0)
    game_out = models.BigIntegerField(default=0)
    game_out_bytes = models.BigIntegerField(default=0)
    process_cpu = models.FloatField("CPU do processo (s)", default=0)
    process_seconds = models.FloatField("tempo do processo no ar (s)", default=0)

    class Meta:
        verbose_name = "custo ao vivo do dia"
        verbose_name_plural = "custo ao vivo por dia"

    def __str__(self):
        return f"{self.day}: {self.cursor_cpu:.1f} s de CPU"
