from django.urls import path

from . import views

urlpatterns = [
    path("", views.groups, name="playgroups"),
    path("join/<str:code>/", views.join, name="playgroup-join"),
    path("<int:pk>/", views.group, name="playgroup"),
    path("<int:pk>/leave/", views.leave, name="playgroup-leave"),
    path("<int:pk>/remove/", views.remove, name="playgroup-remove"),
    path("<int:pk>/code/", views.new_invite, name="playgroup-code"),
    path("<int:pk>/games/", views.record_game, name="playgroup-games"),
    path("<int:pk>/games/<int:game_id>/", views.delete_game, name="playgroup-game"),
]
