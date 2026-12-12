from datetime import date, timedelta
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone

from accounts import discord_roles, supporter
from accounts.models import SocialAccount, Supporter

User = get_user_model()
ROLES = [{"id": "r-sup", "name": "Apoiador"}, {"id": "r-fun", "name": "Fundador"}, {"id": "r-x", "name": "Outro"}]


class FakeDiscord:
    """Servidor de mentira: membros com cargos, e registro das chamadas."""

    def __init__(self, members=None):
        self.members = members or {}
        self.calls = []

    def __call__(self, method, path):
        self.calls.append((method, path))
        parts = path.strip("/").split("/")
        if parts[-1] == "roles" and method == "GET":
            return 200, ROLES
        uid = parts[3]
        if uid not in self.members:
            return 404, {"message": "Unknown Member"}
        if method == "GET":
            return 200, {"roles": sorted(self.members[uid])}
        if method == "PUT":
            self.members[uid].add(parts[5])
        else:
            self.members[uid].discard(parts[5])
        return 204, None


@override_settings(DISCORD_BOT_TOKEN="tok", DISCORD_GUILD_ID="g1")
class DiscordRolesTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user("ana", password="x" * 12)
        SocialAccount.objects.create(user=self.user, provider="discord", uid="d1")

    def run_sync(self, fake):
        with mock.patch.object(discord_roles, "_api", fake):
            return discord_roles.sync_user(self.user.pk)

    def test_active_supporter_gets_role_and_founder(self):
        supporter.grant(self.user, 30, 1000)  # até 31/12/2026 toda doação vira Fundador
        fake = FakeDiscord({"d1": {"r-x"}})
        self.assertEqual(self.run_sync(fake), "changed")
        self.assertEqual(fake.members["d1"], {"r-x", "r-sup", "r-fun"})
        before = len(fake.calls)
        self.assertEqual(self.run_sync(fake), "ok")  # já certo: nenhuma escrita
        self.assertEqual([c[0] for c in fake.calls[before:]], ["GET"])

    def test_expired_supporter_loses_role_but_keeps_founder(self):
        Supporter.objects.create(user=self.user, until=timezone.now() - timedelta(days=1), founder_at=timezone.now())
        fake = FakeDiscord({"d1": {"r-sup", "r-fun"}})
        self.assertEqual(self.run_sync(fake), "changed")
        self.assertEqual(fake.members["d1"], {"r-fun"})

    def test_lifetime_and_term_chosen_by_admin(self):
        supporter.set_term(self.user, lifetime=True)
        fake = FakeDiscord({"d1": set()})
        self.run_sync(fake)
        self.assertIn("r-sup", fake.members["d1"])
        supporter.set_term(self.user, until=date.today() - timedelta(days=2))
        self.run_sync(fake)
        self.assertNotIn("r-sup", fake.members["d1"])

    def test_not_in_server_or_not_linked(self):
        supporter.grant(self.user)
        self.assertEqual(self.run_sync(FakeDiscord()), "absent")
        SocialAccount.objects.all().delete()
        self.assertIsNone(self.run_sync(FakeDiscord()))

    def test_supporter_change_schedules_sync_after_commit(self):
        with mock.patch.object(discord_roles, "_in_background") as bg:
            with self.captureOnCommitCallbacks(execute=True):
                supporter.grant(self.user)
        bg.assert_called_once_with(discord_roles.sync_user, self.user.pk)

    @override_settings(DISCORD_BOT_TOKEN="")
    def test_disabled_without_token(self):
        with mock.patch.object(discord_roles, "_in_background") as bg:
            with self.captureOnCommitCallbacks(execute=True):
                supporter.grant(self.user)
            discord_roles.maybe_sweep()
        bg.assert_not_called()

    def test_sweep_covers_linked_supporters_only(self):
        supporter.grant(self.user)
        other = User.objects.create_user("bia", password="x" * 12)
        SocialAccount.objects.create(user=other, provider="discord", uid="d2")  # nunca apoiou: fora
        fake = FakeDiscord({"d1": set(), "d2": set()})
        with mock.patch.object(discord_roles, "_api", fake):
            counts = discord_roles.sweep()
        self.assertEqual(counts, {"absent": 0, "ok": 0, "changed": 1})
        self.assertFalse(any("/d2" in path for _, path in fake.calls))

    def test_sweep_waits_for_awake_db_and_runs_once_an_hour(self):
        from config import dbawake

        with mock.patch.object(discord_roles, "_in_background") as bg:
            with mock.patch.object(dbawake, "_last", None):
                discord_roles.maybe_sweep()  # banco dormindo: não acorda por isso
            bg.assert_not_called()
            with mock.patch.object(dbawake, "_last", discord_roles.time.time()):
                discord_roles.maybe_sweep()
                discord_roles.maybe_sweep()
        bg.assert_called_once_with(discord_roles.hourly)

    def test_providers_endpoint_sends_invite(self):
        with override_settings(DISCORD_INVITE_URL="https://discord.gg/abc"):
            res = self.client.get("/api/auth/oauth/providers/")
        self.assertEqual(res.json()["discord_invite"], "https://discord.gg/abc")
