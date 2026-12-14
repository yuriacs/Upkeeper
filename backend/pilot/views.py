"""
/api/pilot/key/: a IA da conta (Minha conta → Minha IA).

- GET: {"pilot": {"name", "prefix", "created_at"} ou null, "allowed": é apoiador com apoio ativo}.
- POST {"name"}: cria a chave (ou troca a antiga). A resposta traz "key" uma única vez.
  Só apoiadores (403 "not_supporter"); trocar o nome e apagar valem para todos.
- PATCH {"name"}: só troca o nome.
- DELETE: apaga a chave (a IA para de funcionar na hora).
"""

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from . import keys
from .models import PilotKey


def _row(row: PilotKey | None) -> dict | None:
    if row is None:
        return None
    return {"name": row.name, "prefix": row.prefix, "created_at": row.created_at}


@api_view(["GET", "POST", "PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def my_pilot(request):
    user = request.user
    if request.method == "GET":
        return Response({"pilot": _row(PilotKey.objects.filter(user=user).first()), "allowed": keys.allowed(user)})
    if request.method == "DELETE":
        keys.revoke(user)
        return Response(status=204)
    name = keys.clean_name(request.data.get("name"))
    if name is None:
        return Response({"detail": "name"}, status=400)
    if request.method == "PATCH":
        row = keys.rename(user, name)
        if row is None:
            return Response({"detail": "no_key"}, status=404)
        return Response(_row(row))
    if not keys.allowed(user):
        return Response({"detail": "not_supporter", "code": "not_supporter"}, status=403)
    row, key = keys.create(user, name)
    return Response({**_row(row), "key": key}, status=201)
