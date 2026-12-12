import io
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from PIL import Image

from decks.models import Card
from pools import og
from pools.models import UserDeck, UserDeckCard

User = get_user_model()


def fake_fetch(url):
    return Image.new("RGB", (488, 680) if "normal" in url else (626, 457), (80, 40, 120)) if url else None


@override_settings(FRONTEND_URL="https://www.upkeeper.online", PUBLIC_API_BASE="https://api.example.com")
class DeckPreviewTests(TestCase):
    def setUp(self):
        cache.clear()
        owner = User.objects.create_user("nihil", "", "x")
        cmd = Card.objects.create(scryfall_id="00000000-0000-0000-0000-000000000091", name="Toxrill, the Corrosive",
                                  image_normal="https://cards.scryfall.io/normal/x.jpg",
                                  image_art_crop="https://cards.scryfall.io/art_crop/x.jpg")
        land = Card.objects.create(scryfall_id="00000000-0000-0000-0000-000000000092", name="Swamp")
        self.deck = UserDeck.objects.create(owner=owner, name="Lesmas & <amigos>", face_commander=cmd,
                                            color_identity="UB", bracket=2, power=4.9)
        UserDeckCard.objects.create(deck=self.deck, card=cmd, quantity=1, is_commander=True)
        UserDeckCard.objects.create(deck=self.deck, card=land, quantity=99)

    def test_page_has_open_graph_tags_escaped(self):
        html = self.client.get(f"/api/og/user-deck/{self.deck.pk}/").content.decode()
        self.assertIn('property="og:title" content="Lesmas &amp; &lt;amigos&gt; · Toxrill, the Corrosive"', html)
        self.assertIn("100 cartas · Bracket 2 · Poder 4,9 · Deck de nihil no Upkeeper", html)
        self.assertIn(f'content="https://api.example.com/api/og/user-deck/{self.deck.pk}.png?v=', html)
        self.assertIn('name="twitter:card" content="summary_large_image"', html)
        self.assertIn(f"https://www.upkeeper.online/user-deck/{self.deck.pk}", html)
        self.assertEqual(self.client.get("/api/og/user-deck/999999/").status_code, 404)

    def test_image_is_1200x630_png_and_cached(self):
        with mock.patch.object(og, "_fetch", side_effect=fake_fetch) as fetch:
            res = self.client.get(f"/api/og/user-deck/{self.deck.pk}.png")
            self.client.get(f"/api/og/user-deck/{self.deck.pk}.png")
        self.assertEqual(res["Content-Type"], "image/png")
        with Image.open(io.BytesIO(res.content)) as img:
            self.assertEqual(img.size, (1200, 630))
        self.assertEqual(fetch.call_count, 2)  # arte e carta, só na primeira vez

    def test_custom_commander_art_and_deck_background_are_used(self):
        from datetime import timedelta

        from django.utils import timezone

        from accounts.models import DeckPlaymat, Supporter
        from pools.models import CardArt, DeckCardArt

        def webp(color, size):
            out = io.BytesIO()
            Image.new("RGB", size, color).save(out, "WEBP")
            return out.getvalue()

        cmd = self.deck.face_commander
        cmd.oracle_id = "11111111-1111-1111-1111-111111111111"
        cmd.save()
        art = CardArt.objects.create(owner=self.deck.owner, oracle_id=cmd.oracle_id, image=webp((255, 0, 0), (488, 680)))
        DeckCardArt.objects.create(deck=self.deck, oracle_id=cmd.oracle_id, art=art)
        DeckPlaymat.objects.create(deck=self.deck, image=webp((0, 0, 255), (1920, 640)))
        Supporter.objects.create(user=self.deck.owner, until=timezone.now() + timedelta(days=5),
                                 founder_at=timezone.now())
        with mock.patch.object(og, "_fetch", side_effect=AssertionError("não devia ir ao Scryfall")):
            res = self.client.get(f"/api/og/user-deck/{self.deck.pk}.png")
        with Image.open(io.BytesIO(res.content)) as img:
            r, g, b = img.convert("RGB").getpixel((1000, 315))  # meio da carta: a arte personalizada (vermelha)
            self.assertGreater(r, 200)
            self.assertLess(b, 60)
            self.assertGreater(img.convert("RGB").getpixel((600, 20))[2], img.convert("RGB").getpixel((600, 20))[0])  # fundo azul

    def test_image_without_scryfall_still_renders(self):
        with mock.patch.object(og, "_fetch", return_value=None):
            res = self.client.get(f"/api/og/user-deck/{self.deck.pk}.png")
        self.assertEqual(res.status_code, 200)
