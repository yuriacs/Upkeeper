"""
Grupo de jogo (playgroup): um grupo fixo de jogadores, com ranking próprio, o histórico das
partidas entre os membros e os decks de cada um. Entra-se por um código de convite. As partidas
vêm das mesas (tables.TableResult): conta a partida em que todos os jogadores eram do grupo.
As partidas presenciais (contador de vida do app) ficam em PlaygroupGame e só contam no grupo,
nunca no ranking geral nem no rating.
"""

import secrets

from django.conf import settings
from django.db import models

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # sem 0/O e 1/I, para ditar sem confusão
CODE_LENGTH = 8


def new_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


class Playgroup(models.Model):
    name = models.CharField("nome", max_length=40)
    code = models.CharField("código de convite", max_length=CODE_LENGTH, unique=True, default=new_code)
    created_at = models.DateTimeField("criado em", auto_now_add=True)

    class Meta:
        verbose_name = "grupo de jogo"
        verbose_name_plural = "grupos de jogo"

    def __str__(self):
        return self.name


class PlaygroupMember(models.Model):
    group = models.ForeignKey(Playgroup, on_delete=models.CASCADE, related_name="members")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="playgroups")
    # Quem cuida do grupo: troca o nome, o código e tira membros (quem criou; ao sair, passa adiante)
    owner = models.BooleanField("dono", default=False)
    joined_at = models.DateTimeField("entrou em", auto_now_add=True)

    class Meta:
        verbose_name = "membro do grupo"
        verbose_name_plural = "membros do grupo"
        constraints = [models.UniqueConstraint(fields=["group", "user"], name="playgroup_member_once")]
        ordering = ["joined_at", "id"]


class PlaygroupGame(models.Model):
    """
    Partida presencial registrada por um membro (contador de vida do app Android). Só conta no
    ranking do grupo; quem registrou ou o dono do grupo pode apagar.
    """

    group = models.ForeignKey(Playgroup, on_delete=models.CASCADE, related_name="games")
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+", verbose_name="registrada por"
    )
    finished_at = models.DateTimeField("encerrada em", auto_now_add=True, db_index=True)
    turns = models.PositiveIntegerField("turnos", default=0)

    class Meta:
        verbose_name = "partida presencial"
        verbose_name_plural = "partidas presenciais"
        ordering = ["-finished_at", "-id"]

    def __str__(self):
        return f"partida presencial {self.pk}"


class PlaygroupGamePlayer(models.Model):
    game = models.ForeignKey(PlaygroupGame, on_delete=models.CASCADE, related_name="players")
    # Conta excluída: a partida fica sem a pessoa (e deixa de contar, como as das mesas)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    won = models.BooleanField("ganhou", default=False)

    class Meta:
        verbose_name = "jogador da partida presencial"
        verbose_name_plural = "jogadores da partida presencial"
