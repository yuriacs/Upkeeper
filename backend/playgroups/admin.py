from django.contrib import admin

from .models import Playgroup, PlaygroupGame, PlaygroupGamePlayer, PlaygroupMember


class MemberInline(admin.TabularInline):
    model = PlaygroupMember
    extra = 0
    raw_id_fields = ["user"]


@admin.register(Playgroup)
class PlaygroupAdmin(admin.ModelAdmin):
    list_display = ["name", "created_at"]
    search_fields = ["name"]
    inlines = [MemberInline]


class GamePlayerInline(admin.TabularInline):
    model = PlaygroupGamePlayer
    extra = 0
    raw_id_fields = ["user"]


@admin.register(PlaygroupGame)
class PlaygroupGameAdmin(admin.ModelAdmin):
    list_display = ["group", "finished_at", "turns"]
    raw_id_fields = ["group", "recorded_by"]
    inlines = [GamePlayerInline]
