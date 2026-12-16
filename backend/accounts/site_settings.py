"""
Preferências do site salvas na conta (configurações da mesa, teclas, cor, mudo), para valerem em
qualquer computador. Quem entende o conteúdo é o navegador (frontend/src/lib/accountSettings.ts): aqui
só se confere quais são e o tamanho.
"""

import json

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import SiteSettings

KINDS = {"table": dict, "hotkeys": dict, "theme": str, "muted": bool}
MAX_SIZE = 8000  # caracteres do JSON inteiro (as configurações de hoje ocupam perto de 1.500)


def clean(data) -> dict | None:
    """As preferências, se são das conhecidas e cabem; None se não."""
    if not isinstance(data, dict) or not all(k in KINDS and isinstance(v, KINDS[k]) for k, v in data.items()):
        return None
    return data if len(json.dumps(data)) <= MAX_SIZE else None


def settings_of(user) -> dict | None:
    """As preferências salvas; None para quem nunca salvou."""
    return SiteSettings.objects.filter(user=user).values_list("data", flat=True).first()


@api_view(["PUT"])
@permission_classes([IsAuthenticated])
def me_settings(request):
    """PUT {"settings": {...}}: troca as preferências inteiras."""
    data = clean(request.data.get("settings") if isinstance(request.data, dict) else None)
    if data is None:
        return Response({"detail": "bad_settings", "code": "bad_settings"}, status=status.HTTP_400_BAD_REQUEST)
    SiteSettings.objects.update_or_create(user=request.user, defaults={"data": data})
    return Response(status=status.HTTP_204_NO_CONTENT)
