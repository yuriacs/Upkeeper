from django.contrib import admin

from .models import Cube, Draft


@admin.register(Cube)
class CubeAdmin(admin.ModelAdmin):
    list_display = ["name", "owner", "kind", "updated_at"]
    search_fields = ["name", "owner__username"]
    raw_id_fields = ["owner"]
    exclude = ["cards"]


@admin.register(Draft)
class DraftAdmin(admin.ModelAdmin):
    list_display = ["code", "host", "created_at"]
    raw_id_fields = ["host"]
    exclude = ["data"]
