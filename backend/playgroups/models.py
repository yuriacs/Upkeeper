"""
Grupo de jogo (playgroup): um grupo fixo de jogadores, com ranking próprio, o histórico das
partidas entre os membros e os decks de cada um. Entra-se por um código de convite. As partidas
vêm das mesas (tables.TableResult): conta a partida em que todos os jogadores eram do grupo.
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
