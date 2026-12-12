from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0018_discordpost"),
    ]

    operations = [
        migrations.AddField(
            model_name="privateprofile",
            name="discord_dm",
            field=models.BooleanField(default=False),
        ),
    ]
