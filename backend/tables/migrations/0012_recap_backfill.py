"""
Retrospectiva do ano: preenche o que já existia antes dela.

- PlayYear de 2026 = o total do PlayTime (que existe desde outubro de 2026, então só tem 2026).
- PlayerGameStats de cada partida para rever já salva (as anteriores a REPLAY_DAYS já sumiram).
  Partida que não abre (dados estragados) fica sem números.
"""

import json
import zlib

from django.conf import settings
from django.db import migrations

FIRST_YEAR = 2026


def forwards(apps, schema_editor):
    from tables.recap_stats import drop_lands, is_land, player_stats

    PlayTime = apps.get_model("tables", "PlayTime")
    PlayYear = apps.get_model("tables", "PlayYear")
    GameReplay = apps.get_model("tables", "GameReplay")
    PlayerGameStats = apps.get_model("tables", "PlayerGameStats")
    Card = apps.get_model("decks", "Card")
    User = apps.get_model(settings.AUTH_USER_MODEL)

    PlayYear.objects.bulk_create(
        [
            PlayYear(user_id=uid, year=FIRST_YEAR, seconds=seconds, games=games)
            for uid, seconds, games in PlayTime.objects.values_list("user_id", "seconds", "games")
            if seconds or games
        ],
        ignore_conflicts=True,
    )

    users = set(User.objects.values_list("pk", flat=True))
    land: dict[str, bool] = {}
    for pk, data, finished_at in GameReplay.objects.order_by("pk").values_list("pk", "data", "finished_at").iterator(chunk_size=50):
        try:
            replay = json.loads(zlib.decompress(bytes(data)))
            stats = player_stats(replay)
        except Exception:  # noqa: BLE001 — partida estragada: fica sem números
            continue
        names = {name for s in stats.values() for name in s["cards"]}
        unknown = names - set(land)
        if unknown:
            for name in unknown:
                land[name] = False
            for name, type_line in Card.objects.filter(name__in=unknown).values_list("name", "type_line"):
                land[name] = land[name] or is_land(type_line)
        drop_lands(stats, {name for name in names if land[name]})
        PlayerGameStats.objects.bulk_create(
            [
                PlayerGameStats(user_id=uid, replay_id=pk, finished_at=finished_at, data=s)
                for uid, s in stats.items()
                if uid in users
            ],
            ignore_conflicts=True,
        )


class Migration(migrations.Migration):
    dependencies = [
        ("tables", "0011_recap"),
        ("decks", "0015_ratings_seasons"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
