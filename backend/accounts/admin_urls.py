from django.urls import path

from tables import admin_views as table_admin
from tables import sound_views

from . import admin_views

urlpatterns = [
    path("overview/", admin_views.overview, name="admin-overview"),
    path("supporter-poll/", admin_views.supporter_poll, name="admin-supporter-poll"),
    path("users/", admin_views.users, name="admin-users"),
    path("request-info/", admin_views.request_info, name="admin-request-info"),
    path("reports/", admin_views.reports, name="admin-reports"),
    path("reports/<uuid:key>/", admin_views.resolve_report, name="admin-report-resolve"),
    path("upload-blocks/<str:username>/", admin_views.upload_block, name="admin-upload-block"),
    path("supporters/", admin_views.supporters, name="admin-supporters"),
    path("donations/", admin_views.donations, name="admin-donations"),
    path("donations/<int:pk>/", admin_views.resolve_donation, name="admin-donation-resolve"),
    path("supporters/<str:username>/", admin_views.supporter_revoke, name="admin-supporter-revoke"),
    path("users/<int:pk>/", admin_views.user_detail, name="admin-user"),
    # Mesas abertas e partidas encerradas (tables/admin_views.py)
    path("tables/", table_admin.live_tables, name="admin-tables"),
    path("tables/<str:code>/", table_admin.end_table, name="admin-table-end"),
    path("live-cost/", table_admin.live_cost, name="admin-live-cost"),
    path("games/", table_admin.finished_games, name="admin-games"),
    path("games/<str:source>/<int:pk>/", table_admin.edit_game, name="admin-game"),
    # Soundboard da mesa: enviar, renomear, reordenar e apagar sons
    path("sounds/", sound_views.admin_sounds, name="admin-sounds"),
    path("sounds/<uuid:key>/", sound_views.admin_sound, name="admin-sound"),
]
