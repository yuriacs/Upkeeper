from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0017_supporters_lifetime_for_donors"),
    ]

    operations = [
        migrations.CreateModel(
            name="DiscordPost",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("key", models.CharField(max_length=80, unique=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
            ],
            options={"verbose_name": "post no Discord", "verbose_name_plural": "posts no Discord"},
        ),
    ]
