from django.urls import path

from . import views

urlpatterns = [
    path("", views.cubes, name="cubes"),
    path("drafts/", views.drafts, name="drafts"),
    path("drafts/<str:code>/", views.draft, name="draft"),
    path("<int:pk>/", views.cube, name="cube"),
    path("<int:pk>/draft/", views.start_draft, name="cube-draft"),
]
