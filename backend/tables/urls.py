from django.urls import path

from . import views

urlpatterns = [
    path("mine/", views.my_tables, name="my-tables"),
    path("open/", views.open_tables, name="open-tables"),
    path("symbols/", views.my_symbols, name="my-symbols"),
    path("queue/", views.match_queue, name="match-queue"),
    path("replays/", views.my_replays, name="my-replays"),
    path("replays/public/", views.public_replays, name="public-replays"),
    path("replays/<int:pk>/", views.replay_detail, name="replay"),
    path("replays/<int:pk>/restore/", views.restore_replay, name="replay-restore"),
    path("replays/<int:pk>/share/", views.share_replay, name="replay-share"),
    path("replays/shared/<str:key>/", views.shared_replay, name="replay-shared"),
]
