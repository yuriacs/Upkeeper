"""
Draft de cubo: cada um monta os próprios cubos (lista colada ou importada do CubeCobra) e abre um
draft com os amigos. O draft roda na memória do servidor (cubes/draft.py), pelo WebSocket, e é
gravado aqui a cada mudança, para sobreviver a um reinício.
"""

import secrets

from django.conf import settings
from django.db import models

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
# 7 letras: as mesas abertas pelo site têm 6, então a mesa do draft (código + número da mesa, 8)
# nunca bate com uma mesa comum
CODE_LENGTH = 7


def new_draft_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


class Cube(models.Model):
    class Kind(models.TextChoices):
        CLASSIC = "classic", "clássico (40 cartas)"
        COMMANDER = "commander", "Commander"

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="cubes")
    name = models.CharField("nome", max_length=60)
    kind = models.CharField("formato", max_length=10, choices=Kind.choices, default=Kind.CLASSIC)
    # Cartas do cubo: ids de decks.Card, na ordem da lista (uma entrada por cópia)
    cards = models.JSONField("cartas", default=list)
    source = models.CharField("importado de", max_length=200, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]
        verbose_name = "cubo"
        verbose_name_plural = "cubos"

    def __str__(self):
        return self.name


class Draft(models.Model):
    code = models.CharField("código", max_length=CODE_LENGTH, primary_key=True)
    host = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    data = models.JSONField("estado", default=dict)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "draft"
        verbose_name_plural = "drafts"


class DraftSeat(models.Model):
    """Quem está no draft (para a lista "meus drafts", sem ler o estado inteiro)."""

    draft = models.ForeignKey(Draft, on_delete=models.CASCADE, related_name="seats")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="draft_seats")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["draft", "user"], name="draft_seat_once")]
