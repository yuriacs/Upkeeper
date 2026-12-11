"""
Decisão do dono do site (11/12/2026): todo mundo que já doou vira apoiador vitalício, sem precisar
renovar. Vale para quem já foi ativado alguma vez ou tem valor doado no total, inclusive quem já
tinha vencido. Daqui em diante, o admin escolhe no painel: 30 dias, vitalício ou até uma data.
"""

from django.db import migrations
from django.db.models import Q


def lifetime_for_donors(apps, schema_editor):
    Supporter = apps.get_model("accounts", "Supporter")
    Supporter.objects.filter(Q(times__gt=0) | Q(total_cents__gt=0)).update(lifetime=True)


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0016_supporter_lifetime"),
    ]

    # Voltar atrás não desfaz: não dá para saber quem o admin tornou vitalício depois
    operations = [migrations.RunPython(lifetime_for_donors, migrations.RunPython.noop)]
