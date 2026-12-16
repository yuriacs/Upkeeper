"""Preferências do site salvas na conta."""

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import SiteSettings

URL = "/api/auth/me/settings/"


class SiteSettingsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.ana = get_user_model().objects.create_user("ana", password="x")
        self.api = APIClient()
        self.api.force_authenticate(self.ana)

    def save(self, settings):
        return self.api.put(URL, {"settings": settings}, format="json")

    def mine(self):
        return self.api.get("/api/auth/me/").json()["settings"]

    def test_saved_settings_come_with_the_account(self):
        self.assertIsNone(self.mine())
        data = {"table": {"boardScale": 1.2, "v": 3}, "hotkeys": {"KeyD": {"combo": "KeyQ"}}, "theme": "blue", "muted": True}
        self.assertEqual(self.save(data).status_code, 204)
        self.assertEqual(self.mine(), data)
        self.assertEqual(self.save({"theme": "rose"}).status_code, 204)  # troca tudo
        self.assertEqual(self.mine(), {"theme": "rose"})
        self.assertEqual(SiteSettings.objects.count(), 1)

    def test_only_known_settings_of_a_sane_size(self):
        for bad in (None, [], "x", {"other": 1}, {"theme": 3}, {"table": []}, {"muted": "yes"}, {"table": {"x": "a" * 9000}}):
            self.assertEqual(self.save(bad).status_code, 400, str(bad)[:40])
        self.assertIsNone(self.mine())

    def test_each_account_has_its_own_and_login_is_required(self):
        self.save({"theme": "blue"})
        beto = APIClient()
        beto.force_authenticate(get_user_model().objects.create_user("beto", password="x"))
        self.assertIsNone(beto.get("/api/auth/me/").json()["settings"])
        self.assertIn(APIClient().put(URL, {"settings": {}}, format="json").status_code, (401, 403))

    def test_in_the_data_export(self):
        self.save({"theme": "blue"})
        self.assertEqual(self.api.get("/api/auth/me/export/").json()["site_settings"], {"theme": "blue"})
