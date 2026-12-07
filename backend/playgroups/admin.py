from django.contrib import admin

from .models import Playgroup, PlaygroupMember


class MemberInline(admin.TabularInline):
    model = PlaygroupMember
    extra = 0
    raw_id_fields = ["user"]


@admin.register(Playgroup)
class PlaygroupAdmin(admin.ModelAdmin):
    list_display = ["name", "created_at"]
    search_fields = ["name"]
    inlines = [MemberInline]
