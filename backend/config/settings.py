"""
Configurações do Django para o Upkeeper.

Tudo que muda entre ambientes vem de variáveis de ambiente (arquivo .env em dev).
Veja .env.example.
"""

import re
import sys
import warnings
from pathlib import Path

import environ
from corsheaders.defaults import default_headers
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

env = environ.Env(
    DEBUG=(bool, False),
    ALLOWED_HOSTS=(list, ["localhost", "127.0.0.1"]),
    CORS_ALLOWED_ORIGINS=(list, ["http://localhost:5173"]),
)
environ.Env.read_env(BASE_DIR / ".env")

SECRET_KEY = env("SECRET_KEY")
DEBUG = env("DEBUG")
ALLOWED_HOSTS = env("ALLOWED_HOSTS")
TESTING = "test" in sys.argv

# No Render, o domínio do serviço vem pronto nesta variável: não precisa repetir em ALLOWED_HOSTS
RENDER_EXTERNAL_HOSTNAME = env("RENDER_EXTERNAL_HOSTNAME", default="")
if RENDER_EXTERNAL_HOSTNAME:
    ALLOWED_HOSTS.append(RENDER_EXTERNAL_HOSTNAME)

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Terceiros
    "rest_framework",
    "corsheaders",
    "django_filters",
    "rest_framework.authtoken",
    # Nossos apps
    "decks",
    "accounts",
    "pools",
    "rooms",
    "tables",
    "tournaments",
    "social",
    "achievements",
    "playgroups",
    "cubes",
    "pilot",
    "channels",
]

MIDDLEWARE = [
    # Compacta as respostas JSON (a lista de cartas de um deck cai de ~55 KB para ~8 KB)
    "django.middleware.gzip.GZipMiddleware",
    "corsheaders.middleware.CorsMiddleware",  # precisa vir antes do CommonMiddleware
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",  # serve os arquivos estáticos (admin) em produção
    "django.contrib.sessions.middleware.SessionMiddleware",
    # Idioma das mensagens pelo cabeçalho Accept-Language que o site manda (inglês ou português)
    "django.middleware.locale.LocaleMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# Banco: DATABASE_URL no formato mysql://usuario:senha@host:3306/banco
DATABASES = {"default": env.db("DATABASE_URL")}
_db = DATABASES["default"]
if _db["ENGINE"] == "django.db.backends.mysql":
    _db.setdefault("OPTIONS", {})["charset"] = "utf8mb4"
# Reaproveita conexões entre requisições e testa antes de usar (bancos como o Neon
# "dormem" e derrubam conexões ociosas)
# Abrir conexão nova com o Neon (TCP + TLS + login) custa centenas de ms por requisição,
# então ela é mantida aberta por até 10 minutos.
_db["CONN_MAX_AGE"] = env.int("CONN_MAX_AGE", default=600)
_db["CONN_HEALTH_CHECKS"] = True
# Estimativa do compute do Neon no painel do admin (config/dbawake.py): tamanho do compute (CU),
# segundos que ele fica acordado depois da última consulta, limite do plano grátis e CU-horas já
# gastas no mês antes de a contagem começar (só para a projeção do mês em que ela foi ligada).
NEON_CU = env.float("NEON_CU", default=0.25)
NEON_SUSPEND_SECONDS = env.int("NEON_SUSPEND_SECONDS", default=300)
NEON_CU_HOURS_LIMIT = env.float("NEON_CU_HOURS_LIMIT", default=100)
NEON_CU_HOURS_BEFORE = env.float("NEON_CU_HOURS_BEFORE", default=0)
# Conexão pelo pooler do Neon (host com "-pooler", PgBouncer em modo transação): manter a
# conexão com o pooler é seguro; só os cursores do lado do servidor não funcionam.
if "-pooler" in (_db.get("HOST") or ""):
    _db["DISABLE_SERVER_SIDE_CURSORS"] = True
# Postgres (Neon): nunca esperar para sempre por uma conexão que caiu sem avisar (o Neon dorme e
# derruba conexões ociosas). Sem isso, uma consulta pendurada trava a fila de banco da mesa
# virtual e todas as mesas ficam em "Conectando…".
if "postgresql" in _db["ENGINE"]:
    _db.setdefault("OPTIONS", {}).update(
        connect_timeout=10,  # abrir a conexão: no máximo 10 s
        keepalives=1,  # TCP keepalive: descobre conexão morta em ~1 min
        keepalives_idle=30,
        keepalives_interval=10,
        keepalives_count=3,
        tcp_user_timeout=30000,  # dado enviado sem resposta por 30 s: a conexão é dada como morta
    )

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# Inglês por padrão; português quando o site pede (Accept-Language: pt-BR)
LANGUAGE_CODE = "en"
LANGUAGES = [("en", "English"), ("pt-br", "Português")]
LOCALE_PATHS = [BASE_DIR / "locale"]
TIME_ZONE = "America/Sao_Paulo"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {
        # Em produção: arquivos com hash no nome + gzip/brotli (rode collectstatic no build)
        "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"
        if DEBUG or TESTING
        else "whitenoise.storage.CompressedManifestStaticFilesStorage",
    },
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# API pública e somente leitura por padrão
REST_FRAMEWORK = {
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.AllowAny"],
    # Login por token (header "Authorization: Token <chave>"), guardado pelo frontend.
    # Sem autenticação por sessão: o frontend fica em outro domínio e não precisa de cookies/CSRF.
    "DEFAULT_AUTHENTICATION_CLASSES": ["accounts.auth.CachedTokenAuthentication"],  # token com cache curto (accounts/auth.py)
    # Limites por usuário logado (ou por IP, sem login). Ver config/throttles.py
    "DEFAULT_THROTTLE_CLASSES": ["config.throttles.GeneralThrottle"],
    "DEFAULT_THROTTLE_RATES": {
        # Limite geral, para todos os endpoints; vazio desliga. Por conta, ou por IP sem login (mais
        # folgado: várias pessoas podem dividir o mesmo IP). Confira TRUSTED_PROXIES antes de apertar
        "general": env("THROTTLE_GENERAL", default="300/min") or None,
        "general_ip": env("THROTTLE_GENERAL_IP", default="600/min") or None,
        "auth": env("THROTTLE_AUTH", default="20/min"),
        "deck_import": env("THROTTLE_DECK_IMPORT", default="30/hour"),  # cada importação consulta o Scryfall
        "collection_import": env("THROTTLE_COLLECTION_IMPORT", default="300/hour"),  # lotes da coleção (400 linhas cada)
        "card_art": env("THROTTLE_CARD_ART", default="150/hour"),  # envio de artes (cabe um deck inteiro em lote)
        "deck_estimate": env("THROTTLE_DECK_ESTIMATE", default="20/min"),  # deckbuilder: a cada mudança
        "generator_ai": env("THROTTLE_GENERATOR_AI", default="20/day"),  # gerador de decks: pedidos à IA
        "generator_stats": env("THROTTLE_GENERATOR_STATS", default="200/hour"),  # gerador: registro de cada geração
        "room_create": env("THROTTLE_ROOM_CREATE", default="30/hour"),
        "room_join": env("THROTTLE_ROOM_JOIN", default="60/hour"),
        "draw": env("THROTTLE_DRAW", default="120/hour"),
        "random_deck": env("THROTTLE_RANDOM_DECK", default="30/min"),  # precon ao acaso para a mesa
        "account": env("THROTTLE_ACCOUNT", default="10/hour"),
        "avatar": env("THROTTLE_AVATAR", default="20/hour"),
        "report": env("THROTTLE_REPORT", default="20/day"),
        "friends": env("THROTTLE_FRIENDS", default="60/hour"),
        "cube": env("THROTTLE_CUBE", default="60/hour"),  # criar e editar cubo (consulta o CubeCobra e o Scryfall)
        "tournament": env("THROTTLE_TOURNAMENT", default="60/hour"),  # criar torneio, entrar e sair
        "webhook": env("THROTTLE_WEBHOOK", default="120/min"),  # avisos do Mercado Pago, por IP
    },
    "DEFAULT_FILTER_BACKENDS": ["django_filters.rest_framework.DjangoFilterBackend"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"]
    + (["rest_framework.renderers.BrowsableAPIRenderer"] if DEBUG else []),
}

# Artes personalizadas das cartas que cada conta pode enviar (pools/services/card_art.py). Um deck
# com uma arte por cópia (28 Shadowborn Apostle, terrenos básicos variados) passa fácil das 60 antigas
CARD_ART_MAX_PER_USER = env.int("CARD_ART_MAX_PER_USER", default=200)

# Estimativa de bracket pelo Commander Spellbook (desligada nos testes, que não acessam a rede)
BRACKETS_ENABLED = env.bool("BRACKETS_ENABLED", default=not TESTING)
# Preço das cartas no Scryfall ao abrir um deck com valor velho (desligado nos testes, sem rede)
PRICES_REFRESH_ENABLED = env.bool("PRICES_REFRESH_ENABLED", default=not TESTING)
COMMANDER_SPELLBOOK_URL = env("COMMANDER_SPELLBOOK_URL", default="https://backend.commanderspellbook.com")

# Sincronizações com o Spellbook e o Scryfall (manage.py run_syncs): o servidor roda sozinho
# SYNCS_DELAY segundos depois de subir e a cada SYNCS_INTERVAL (config/syncs.py). Liga em produção.
SYNCS_ENABLED = env.bool("SYNCS_ENABLED", default=not DEBUG and not TESTING)
SYNCS_DELAY = env.int("SYNCS_DELAY", default=120)
SYNCS_INTERVAL = env.int("SYNCS_INTERVAL", default=24 * 3600)

# Curadoria do Instagram (social/curation.py, manage.py social_run): coleta pelo Apify, legenda
# pelo Gemini (Google), mídia no Cloudinary e publicação pela API oficial da Meta. O servidor roda nos
# horários de SOCIAL_SLOTS (social/scheduler.py) só com SOCIAL_CURATION_ENABLED=true.
SOCIAL_CURATION_ENABLED = env.bool("SOCIAL_CURATION_ENABLED", default=False)
SOCIAL_SLOTS = env.list("SOCIAL_SLOTS", default=["12:00", "19:00"])
# Repost de perfil autorizado entra já aprovado (sem passar pelo painel). Comece com false.
SOCIAL_AUTO_APPROVE = env.bool("SOCIAL_AUTO_APPROVE", default=False)
SOCIAL_WINDOW_HOURS = env.int("SOCIAL_WINDOW_HOURS", default=48)  # só posts dessa janela
SOCIAL_MIN_OUTLIER = env.float("SOCIAL_MIN_OUTLIER", default=1.5)  # vezes a mediana do perfil
SOCIAL_LANG = env("SOCIAL_LANG", default="pt")
APIFY_TOKEN = env("APIFY_TOKEN", default="")
APIFY_ACTOR = env("APIFY_ACTOR", default="apify~instagram-profile-scraper")
GEMINI_API_KEY = env("GEMINI_API_KEY", default="")  # editor da curadoria (aprova e escreve a legenda)
GEMINI_MODEL = env("GEMINI_MODEL", default="gemini-3.8-flash")
# Gerador de decks (pools/generator.py): com a GEMINI_API_KEY, a IA entende o deck descrito numa frase e
# escreve o guia de jogo. false desliga só a IA do gerador (a curadoria continua usando a chave).
GENERATOR_AI_ENABLED = env.bool("GENERATOR_AI_ENABLED", default=True)
# Preço do modelo do Gemini em US$ por 1 milhão de tokens (entrada e saída; os de "raciocínio" contam como saída),
# para o painel do admin estimar o custo da IA do gerador. Confira em ai.google.dev/pricing; 0 = não estima.
GEMINI_PRICE_INPUT = env.float("GEMINI_PRICE_INPUT", default=0.0)
GEMINI_PRICE_OUTPUT = env.float("GEMINI_PRICE_OUTPUT", default=0.0)
CLOUDINARY_URL = env("CLOUDINARY_URL", default="")  # cloudinary://<chave>:<segredo>@<nuvem>
INSTAGRAM_USER_ID = env("INSTAGRAM_USER_ID", default="")  # conta profissional do Upkeeper
INSTAGRAM_ACCESS_TOKEN = env("INSTAGRAM_ACCESS_TOKEN", default="")
INSTAGRAM_GRAPH_URL = env("INSTAGRAM_GRAPH_URL", default="https://graph.facebook.com/v23.0")

if TESTING:
    # Nos testes, os limites não podem interferir (os de limite têm teste próprio)
    REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] = {k: "10000/min" for k in REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]}
    REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] |= {"general": None, "general_ip": None}

# Cache na memória do processo. Cada assunto tem o seu espaço: num só (300 itens no padrão do Django),
# páginas e imagens empurravam para fora o bloqueio de senha errada e os limites de requisição.
_LOCMEM = "django.core.cache.backends.locmem.LocMemCache"
CACHES = {
    "default": {"BACKEND": _LOCMEM, "LOCATION": "default", "OPTIONS": {"MAX_ENTRIES": 300}},
    # Limites de requisição, senhas erradas e "no máximo uma vez a cada X": itens pequenos
    "limits": {"BACKEND": _LOCMEM, "LOCATION": "limits", "OPTIONS": {"MAX_ENTRIES": 20_000}},
    # Limite geral: um item por visitante, à parte para não empurrar os de cima para fora
    "traffic": {"BACKEND": _LOCMEM, "LOCATION": "traffic", "OPTIONS": {"MAX_ENTRIES": 5_000}},
    # Prévias de link em PNG: itens grandes (centenas de KB), então poucos
    "images": {"BACKEND": _LOCMEM, "LOCATION": "images", "OPTIONS": {"MAX_ENTRIES": 40}},
}
if TESTING:
    for _cache in CACHES.values():
        _cache["LOCATION"] = "tests"  # o cache.clear() dos testes limpa todos

# Senhas erradas seguidas na mesma conta (venham de qualquer IP) antes de bloquear o login dela
# por LOGIN_LOCK_MINUTES: contra quem tenta adivinhar a senha de alguém (accounts/views.py)
LOGIN_MAX_FAILURES = env.int("LOGIN_MAX_FAILURES", default=10)
LOGIN_LOCK_MINUTES = env.int("LOGIN_LOCK_MINUTES", default=15)

# Login com Google e Discord (accounts/oauth.py): sem as chaves, o botão do serviço não aparece.
# O retorno do serviço volta para FRONTEND_URL/login/social/<serviço> (cadastre esse endereço lá).
OAUTH_CLIENTS = {
    "google": {"id": env("GOOGLE_CLIENT_ID", default=""), "secret": env("GOOGLE_CLIENT_SECRET", default="")},
    "discord": {"id": env("DISCORD_CLIENT_ID", default=""), "secret": env("DISCORD_CLIENT_SECRET", default="")},
}
# Servidor do Upkeeper no Discord (accounts/discord_roles.py): o bot dá os cargos Apoiador e
# Fundador a quem ligou o Discord na conta. Sem token e servidor, não roda. O convite aparece na conta.
DISCORD_BOT_TOKEN = env("DISCORD_BOT_TOKEN", default="")
DISCORD_GUILD_ID = env("DISCORD_GUILD_ID", default="")
DISCORD_INVITE_URL = env("DISCORD_INVITE_URL", default="")
# Comandos do bot (/carta, /perfil, /ranking): chave pública do app (Developer Portal > General Information)
DISCORD_PUBLIC_KEY = env("DISCORD_PUBLIC_KEY", default="")

# Doação por Pix com ativação automática (accounts/mercadopago.py): Access Token de produção da
# aplicação no Mercado Pago (Suas integrações > Credenciais) e a chave secreta do webhook. Sem token,
# a página Apoie volta ao Pix estático com conferência manual.
MERCADOPAGO_ACCESS_TOKEN = env("MERCADOPAGO_ACCESS_TOKEN", default="")
MERCADOPAGO_WEBHOOK_SECRET = env("MERCADOPAGO_WEBHOOK_SECRET", default="")

FRONTEND_URL = env("FRONTEND_URL", default="http://localhost:5173").rstrip("/")
# Endereço público da API, para links que o navegador abre direto (artes personalizadas das cartas).
# No Render vem do domínio do serviço; em desenvolvimento fica vazio (o Vite repassa /api).
PUBLIC_API_BASE = env(
    "PUBLIC_API_BASE",
    default=f"https://{RENDER_EXTERNAL_HOSTNAME}" if RENDER_EXTERNAL_HOSTNAME else "",
).rstrip("/")

# --- Dados pessoais (accounts/privacy.py e PRIVACIDADE.md) ---------------------------------
# Chave da impressão digital dos e-mails. Separada da SECRET_KEY: trocar a SECRET_KEY não pode
# impedir ninguém de entrar com o e-mail. NUNCA troque depois de ter contas (os e-mails gravados
# deixam de bater) e não guarde em lugar nenhum além do painel do host.
EMAIL_PEPPER = env("EMAIL_PEPPER", default="")
if not EMAIL_PEPPER:
    if DEBUG or TESTING:
        import hashlib as _hashlib

        EMAIL_PEPPER = _hashlib.sha256(b"email-pepper:" + SECRET_KEY.encode()).hexdigest()
    else:
        raise ImproperlyConfigured(
            "Falta a variável EMAIL_PEPPER. Gere com: "
            'python -c "import secrets; print(secrets.token_urlsafe(48))" e coloque no painel do host.'
        )

# E-mail de "esqueci a senha" pela API HTTPS do Resend (accounts/resend_backend.py). Não é SMTP
# porque o plano gratuito do Render bloqueia as portas de e-mail. O endereço de quem pediu só
# existe na memória durante o envio; não é gravado.
RESEND_API_KEY = env("RESEND_API_KEY", default="")
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", default="Upkeeper <nao-responda@upkeeper.online>")
if RESEND_API_KEY:
    EMAIL_BACKEND = "accounts.resend_backend.ResendBackend"
elif DEBUG and not TESTING:
    # Em dev, sem a chave, o e-mail aparece no terminal do backend
    EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
# Sem a chave, em produção o link "Esqueceu a senha?" some do site
PASSWORD_RESET_ENABLED = bool(RESEND_API_KEY) or DEBUG or TESTING
# Link de redefinir senha vale 1 hora (e só uma vez: muda junto com a senha)
PASSWORD_RESET_TIMEOUT = 60 * 60

# Notificações no app Android pelo serviço de push da Expo (accounts/push.py). Nos testes, nada sai
PUSH_ENABLED = env.bool("PUSH_ENABLED", default=not TESTING)

# Quantos proxies escrevem no X-Forwarded-For na frente do servidor (Render): o IP do cliente é o
# valor nessa posição, contando do fim (config/throttles.py). Veja /api/admin/request-info/.
_proxies = env("TRUSTED_PROXIES", default="0").strip()
if not _proxies.isdigit():
    # Valor errado no painel (ex.: uma URL) não derruba o site: avisa e segue sem confiar no cabeçalho
    warnings.warn(f"TRUSTED_PROXIES deve ser um número (0, 1, 2...); recebido {_proxies[:40]!r}. Usando 0.")
    _proxies = "0"
TRUSTED_PROXIES = int(_proxies)

# Caminho do admin do Django: em produção, use um que ninguém adivinhe (ex.: "gestao-8f3k2/")
ADMIN_PATH = env("ADMIN_PATH", default="admin/").strip().strip("/") + "/"
if not re.fullmatch(r"[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*/", ADMIN_PATH):
    raise ImproperlyConfigured(
        "ADMIN_PATH deve ter só letras sem acento, números, hífen ou _ (ex.: painel-x7k2q/), sem https:// nem domínio."
    )

CORS_ALLOWED_ORIGINS = env("CORS_ALLOWED_ORIGINS")

# Mesa virtual (WebSocket): mesmo processo, então a camada de canais fica na memória
ASGI_APPLICATION = "config.asgi.application"
CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
# Cursor dos jogadores ao vivo na mesa (tables/cursors.py): LIVE_CURSORS=False no Render desliga
LIVE_CURSORS = env.bool("LIVE_CURSORS", default=True)
WEBSOCKET_ALLOWED_ORIGINS = list(CORS_ALLOWED_ORIGINS)
# Threads que atendem o HTTP (views do Django) dentro do processo do uvicorn
HTTP_THREADS = env.int("HTTP_THREADS", default=8)
# Header com o token do jogador na sala (/api/rooms/...)
# Header com o token de quem criou o sorteio sem conta (marcar vencedor)
CORS_ALLOW_HEADERS = (*default_headers, "x-room-token", "x-draw-token")

CSRF_TRUSTED_ORIGINS = env.list("CSRF_TRUSTED_ORIGINS", default=[])
if RENDER_EXTERNAL_HOSTNAME:
    CSRF_TRUSTED_ORIGINS.append(f"https://{RENDER_EXTERNAL_HOSTNAME}")  # login do admin

# --- Segurança em produção (DEBUG=False) ---------------------------------------------------
# Atrás do proxy HTTPS do Render/Railway/Fly
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
if not DEBUG:
    SECURE_SSL_REDIRECT = env.bool("SECURE_SSL_REDIRECT", default=not TESTING)
    # O health check do host costuma chegar por HTTP interno: não redireciona
    SECURE_REDIRECT_EXEMPT = [r"^api/health/$"]
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    # Comece com 1 dia; depois que tudo estiver estável, suba para 1 ano (31536000)
    SECURE_HSTS_SECONDS = env.int("SECURE_HSTS_SECONDS", default=86400)
    SECURE_HSTS_INCLUDE_SUBDOMAINS = env.bool("SECURE_HSTS_INCLUDE_SUBDOMAINS", default=False)
    SECURE_HSTS_PRELOAD = False
    SECURE_CONTENT_TYPE_NOSNIFF = True
    X_FRAME_OPTIONS = "DENY"

# Avisos conscientes do check --deploy: subdomínios e preload do HSTS dependem do seu domínio
SILENCED_SYSTEM_CHECKS = ["security.W005", "security.W021"]

# Logs no console (o host de deploy guarda a saída)
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": env("LOG_LEVEL", default="INFO")},
    "loggers": {"django.request": {"handlers": ["console"], "level": "WARNING", "propagate": False}},
}
