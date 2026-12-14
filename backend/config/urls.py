from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from accounts import discord_views
from accounts import views as account_views
from accounts.profile import public_profile, versus
from accounts.recap import my_recap, site_recap
from accounts.views import avatar_image, banner_image, playmat_image, sleeve_image, supporters_credits, supporters_wall
from pilot.views import my_pilot, upkeeper_usage
from pools import og
from tables import og as table_og
from tables.sound_views import sound_file, sound_list
from decks.views import (
    DeckViewSet,
    EditionViewSet,
    card_roles,
    commander_arts,
    draw,
    draw_detail,
    draw_result,
    health,
    deck_matchups,
    random_deck,
    season_stats,
    stats_overview,
)

router = DefaultRouter()
router.register("editions", EditionViewSet, basename="edition")
router.register("decks", DeckViewSet, basename="deck")

urlpatterns = [
    # Caminho do admin vem do ambiente (ADMIN_PATH): em produção, um que robôs não adivinham
    path(settings.ADMIN_PATH, admin.site.urls),
    path("api/health/", health, name="health"),
    path("api/draw/", draw, name="draw"),
    # Antes do router: senão "random" seria lido como o slug de um deck
    path("api/decks/random/", random_deck, name="random-deck"),
    path("api/draw/<str:code>/", draw_detail, name="draw-detail"),
    path("api/draw/<str:code>/result/", draw_result, name="draw-result"),
    path("api/stats/", stats_overview, name="stats"),
    path("api/stats/season/", season_stats, name="season"),
    path("api/stats/matchups/<str:kind>/<str:ref>/", deck_matchups, name="deck-matchups"),
    path("api/cards/roles/", card_roles, name="card-roles"),
    path("api/arts/", commander_arts, name="commander-arts"),
    path("api/auth/", include("accounts.urls")),
    path("api/users/<str:username>/", public_profile, name="public-profile"),
    path("api/users/<str:username>/versus/", versus, name="versus"),
    # Retrospectiva do ano: a do site inteiro (aberta a todos) e a da conta
    path("api/recap/<int:year>/", site_recap, name="site-recap"),
    path("api/recap/<int:year>/me/", my_recap, name="my-recap"),
    path("api/avatar/<uuid:key>/", avatar_image, name="avatar"),
    path("api/playmat/<uuid:key>/", playmat_image, name="playmat"),
    path("api/banner/<uuid:key>/", banner_image, name="banner"),
    # Prévia de link dos decks (robôs das redes; frontend/vercel.json desvia pelo user-agent)
    path("api/og/user-deck/<int:pk>/", og.og_page, name="og-user-deck"),
    path("api/og/user-deck/<int:pk>.png", og.og_image, name="og-user-deck-image"),
    # ...e do convite de uma mesa (quem está sentado, se há vaga, o botão de entrar desenhado)
    path("api/og/table/<str:code>/", table_og.og_page, name="og-table"),
    path("api/og/table/<str:code>.png", table_og.og_image, name="og-table-image"),
    path("api/sleeve/<uuid:key>/", sleeve_image, name="sleeve"),
    # Soundboard da mesa: a lista e os arquivos (só o admin envia, em api/admin/sounds/)
    path("api/sounds/", sound_list, name="sounds"),
    # IA do treino: a chave da conta (o servidor MCP dela, /api/mcp, é desviado em config/asgi.py)
    path("api/pilot/key/", my_pilot, name="my-pilot"),
    path("api/pilot/usage/", upkeeper_usage, name="upkeeper-ai-usage"),
    path("api/sounds/<uuid:key>/", sound_file, name="sound-file"),
    path("api/supporters/", supporters_wall, name="supporters-wall"),
    path("api/supporters/credits/", supporters_credits, name="supporters-credits"),
    path("api/admin/social/", include("social.urls")),
    path("api/admin/", include("accounts.admin_urls")),
    path("api/rooms/", include("rooms.urls")),
    # Servidor do Upkeeper no Discord: chamar jogadores para a mesa, compartilhar imagem, comandos do bot
    path("api/tables/<str:code>/discord/", discord_views.table_lfg, name="table-discord-lfg"),
    path("api/discord/share/", discord_views.share_image, name="discord-share"),
    path("api/discord/interactions/", discord_views.interactions, name="discord-interactions"),
    path("api/tables/<str:code>/discord/voice/", discord_views.table_voice, name="table-discord-voice"),
    path("api/discord/linked-roles/", discord_views.linked_roles_start, name="discord-linked-roles"),
    path("api/discord/linked-roles/callback/", discord_views.linked_roles_callback, name="discord-linked-roles-callback"),
    path("api/mercadopago/webhook/", account_views.mercadopago_webhook, name="mercadopago-webhook"),
    path("api/tables/", include("tables.urls")),
    path("api/tournaments/", include("tournaments.urls")),
    path("api/achievements/", include("achievements.urls")),
    path("api/playgroups/", include("playgroups.urls")),
    path("api/cubes/", include("cubes.urls")),
    path("api/", include("pools.urls")),
    path("api/", include(router.urls)),
]
