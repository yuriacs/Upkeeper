from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('tables', '0012_recap_backfill'),
    ]

    operations = [
        migrations.AddField(
            model_name='tableresult',
            name='rated',
            field=models.BooleanField(default=True, verbose_name='conta rating'),
        ),
    ]
