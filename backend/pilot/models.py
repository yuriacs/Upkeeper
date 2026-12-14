from django.conf import settings
from django.db import models


class PilotKey(models.Model):
    """
    A chave da IA de uma conta (uma por conta). Com ela, um programa de fora (Claude Code, a API
    da Anthropic ou da OpenAI, um bot próprio...) joga pelo segundo lugar da mesa de treino, pelo
    servidor MCP em /api/mcp (pilot/mcp.py). Guardada só como hash: a chave aparece uma vez, ao criar.
    """

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="pilot_key")
    name = models.CharField("nome da IA", max_length=30)
    key_hash = models.CharField(max_length=64, unique=True)
    prefix = models.CharField("começo da chave", max_length=16)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "chave de IA"
        verbose_name_plural = "chaves de IA"

    def __str__(self):
        return f"{self.name} ({self.user})"


class UpkeeperAIDay(models.Model):
    """
    Uso da IA do Upkeeper (Gemini, pilot/server.py) por conta e por dia: quantas partidas ela
    começou (o limite diário de cada apoiador) e quanto gastou (o painel do admin soma tudo).
    """

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="upkeeper_ai_days")
    day = models.DateField("dia")
    games = models.PositiveIntegerField("partidas", default=0)
    calls = models.PositiveIntegerField("pedidos ao Gemini", default=0)
    failed = models.PositiveIntegerField("falhas", default=0)
    tokens_in = models.PositiveBigIntegerField("tokens de entrada", default=0)
    tokens_out = models.PositiveBigIntegerField("tokens de saída", default=0)
    ms = models.PositiveBigIntegerField("espera pelo Gemini (ms)", default=0)

    class Meta:
        verbose_name = "uso da IA do Upkeeper"
        verbose_name_plural = "uso da IA do Upkeeper"
        constraints = [models.UniqueConstraint(fields=["user", "day"], name="upkeeper_ai_day_unique")]

    def __str__(self):
        return f"{self.user} {self.day}: {self.games}"
