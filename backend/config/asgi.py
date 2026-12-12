"""
Ponto de entrada ASGI (uvicorn, no Render e em desenvolvimento).

- HTTP: o Django de sempre (WSGI), rodando num pool de threads pelo a2wsgi. Assim as views
  síncronas continuam atendendo várias requisições ao mesmo tempo, como no gunicorn com threads.
- WebSocket: Django Channels, para a mesa virtual.

Roda um processo só: as mesas ficam na memória dele (tables/state.py). As sincronizações com
o Spellbook e o Scryfall rodam à parte, num processo filho (config/syncs.py).
"""

import os

from django.core.wsgi import get_wsgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django_wsgi = get_wsgi_application()  # configura o Django antes dos imports abaixo

from a2wsgi import WSGIMiddleware  # noqa: E402
from channels.routing import ProtocolTypeRouter, URLRouter  # noqa: E402
from channels.security.websocket import OriginValidator  # noqa: E402
from django.conf import settings  # noqa: E402

from config.syncs import start_background_syncs  # noqa: E402
from pilot.mcp import app as pilot_mcp  # noqa: E402
from social.scheduler import start_social_schedule  # noqa: E402
from tables.admin_views import remember_loop  # noqa: E402
from cubes.routing import websocket_urlpatterns as draft_urls  # noqa: E402
from tables.routing import websocket_urlpatterns  # noqa: E402

router = ProtocolTypeRouter(
    {
        "http": WSGIMiddleware(django_wsgi, workers=settings.HTTP_THREADS),
        # Só o frontend (as mesmas origens liberadas no CORS) abre a mesa
        "websocket": OriginValidator(URLRouter(websocket_urlpatterns + draft_urls), settings.WEBSOCKET_ALLOWED_ORIGINS),
    }
)


async def application(scope, receive, send):
    # O painel do admin mexe nas mesas a partir das threads do HTTP: precisa do loop onde elas vivem
    remember_loop()
    # Servidor MCP da IA do treino: assíncrono, no loop das mesas (o wait_for não segura uma thread)
    if scope["type"] == "http" and scope.get("path", "").rstrip("/") == "/api/mcp":
        return await pilot_mcp(scope, receive, send)
    return await router(scope, receive, send)


start_background_syncs()
start_social_schedule()
