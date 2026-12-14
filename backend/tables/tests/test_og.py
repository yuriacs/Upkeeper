"""Prévia do convite de uma mesa (tables/og.py)."""

import io
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from PIL import Image

from accounts.models import PrivateProfile
from tables import og, state

User = get_user_model()
IMG = "https://cards.scryfall.io/normal/front/x.jpg"


def fake_fetch(url):
    return Image.new("RGB", (488, 680), (80, 40, 120)) if url else None


def row(name, commander=False, image=IMG):
    return {"name": name, "image": image, "back": "", "quantity": 1, "type_line": "Creature", "is_commander": commander,
            "power": "2", "toughness": "2", "loyalty": "", "oracle_text": "", "mana_cost": ""}


@override_settings(FRONTEND_URL="https://www.upkeeper.online", PUBLIC_API_BASE="https://api.example.com")
class TablePreviewTests(TestCase):
    def setUp(self):
        cache.clear()
        state.TABLES.clear()
        self.ana = User.objects.create_user("ana", "", "x")
        self.beto = User.objects.create_user("beto", "", "x")
        PrivateProfile.objects.update_or_create(user=self.ana, defaults={"social_opt_in": True})
        PrivateProfile.objects.update_or_create(user=self.beto, defaults={"social_opt_in": False})
        self.table = state.Table(state.new_table("OGT123"))
        state.TABLES["OGT123"] = self.table
        self.table.join(self.ana.id, "ana")
        self.table.load_deck(self.ana.id, {"kind": "precon", "ref": "x", "name": "X"},
                             [row("Atraxa", commander=True), row("Bear")])
        self.table.join(self.beto.id, "beto")

    def page(self, code="OGT123"):
        return self.client.get(f"/api/og/table/{code}/").content.decode()

    def test_page_shows_seats_and_hides_names_without_permission(self):
        html = self.page("ogt123")
        self.assertIn('content="Mesa OGT123 · 2 de 4 lugares · 2 vagas"', html)
        self.assertIn("Na mesa: ana, Jogador. Toque para entrar", html)
        self.assertNotIn("beto", html)
        self.assertIn('content="https://api.example.com/api/og/table/OGT123.png?v=', html)
        self.assertIn("https://www.upkeeper.online/table/OGT123", html)

    def test_started_game_offers_to_watch(self):
        self.table.pass_turn(self.ana.id)
        data = og.info(self.table)
        self.assertEqual(data["status"], "Partida em andamento · turno 1 · rodada 1")
        self.assertEqual(data["action"], "ASSISTIR")
        self.assertFalse(data["free"])

    def test_unknown_or_bad_code_gives_a_plain_preview(self):
        html = self.page("NOPE99")
        self.assertIn('content="Mesa no Upkeeper"', html)
        self.assertNotIn("og:image", html)
        self.assertEqual(self.client.get("/api/og/table/NOPE99.png").status_code, 404)

    def test_only_scryfall_images(self):
        self.table.load_deck(self.ana.id, {"kind": "precon", "ref": "x", "name": "X"},
                             [row("Atraxa", commander=True, image="https://evil.example/x.png")])
        self.assertEqual(og.info(self.table)["players"][0]["image"], "")

    def test_image_renders(self):
        with mock.patch.object(og, "_fetch", side_effect=fake_fetch):
            res = self.client.get("/api/og/table/OGT123.png")
        self.assertEqual(res.status_code, 200)
        img = Image.open(io.BytesIO(res.content))
        self.assertEqual(img.size, (1200, 630))
