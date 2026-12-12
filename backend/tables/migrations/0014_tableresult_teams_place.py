from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("tables", "0013_tableresult_rated"),
    ]

    operations = [
        migrations.AddField(
            model_name="tableresult",
            name="teams",
            field=models.BooleanField(default=False, verbose_name="em duplas"),
        ),
        migrations.AddField(
            model_name="tableresultentry",
            name="place",
            field=models.PositiveSmallIntegerField(blank=True, null=True, verbose_name="colocação"),
        ),
    ]
