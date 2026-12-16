# A IA do Upkeeper (Gemini jogando na mesa) foi retirada: o Gemini fica só no gerador de decks.

from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("pilot", "0002_upkeeperaiday"),
    ]

    operations = [
        migrations.DeleteModel(name="UpkeeperAIDay"),
    ]
