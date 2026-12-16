"""Vitrine do perfil público: escolha, padrão, validação e o que cai fora."""

import uuid

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from achievements.models import UserAchievement
from decks.models import Card
from pools.models import UserDeck
from tables.models import TableResult, TableResultEntry

URL = "/api/auth/me/showcase/"


class ShowcaseTests(TestCase):
    def setUp(self):
        cache.clear()
        self.ana = get_user_model().objects.create_user("ana", password="x")
        self.beto = get_user_model().objects.create_user("beto", password="x")
        self.api = APIClient()
        self.api.force_authenticate(self.ana)
        self.atraxa = self.card("Atraxa")
        self.krenko = self.card("Krenko")
        self.played = UserDeck.objects.create(owner=self.ana, name="Jogado", face_commander=self.atraxa, folder="Segredo")
        self.new = UserDeck.objects.create(owner=self.ana, name="Novo", face_commander=self.krenko)
        result = TableResult.objects.create(turns=5)
        TableResultEntry.objects.create(result=result, player=self.ana, user_deck=self.played, won=True)
        UserAchievement.objects.create(user=self.ana, key="host", progress=1, earned_at=timezone.now())

    def card(self, name):
        return Card.objects.create(scryfall_id=uuid.uuid4(), name=name, image_art_crop=f"https://x/{name}.jpg")

    def shown(self, name="ana"):
        return APIClient().get(f"/api/users/{name}/").json()["showcase"]

    def save(self, commander="", deck=None, achievements=()):
        body = {"commander": commander, "deck": deck, "achievements": list(achievements)}
        return self.api.put(URL, body, format="json")

    def test_default_is_most_played_or_nothing(self):
        show = self.shown()
        self.assertEqual((show["commander"]["name"], show["commander"]["games"], show["commander"]["wins"]), ("Atraxa", 1, 1))
        self.assertEqual((show["deck"], show["achievements"]), (None, []))
        self.assertIsNone(self.shown("beto")["commander"])

    def test_choose_and_everyone_sees_right_away(self):
        self.shown()  # perfil já em cache
        res = self.save("Krenko", str(self.new.pk), ["host", "first_win"])
        self.assertEqual(res.status_code, 200)
        self.assertEqual([c["name"] for c in res.json()["options"]["commanders"]], ["Atraxa", "Krenko"])
        show = self.shown()
        self.assertEqual((show["commander"]["name"], show["commander"]["games"]), ("Krenko", 0))
        self.assertEqual((show["deck"]["name"], show["achievements"]), ("Novo", ["host", "first_win"]))

    def test_refuses_what_is_not_yours(self):
        other = UserDeck.objects.create(owner=self.beto, name="Do beto")
        for kw in (
            {"commander": "Niv-Mizzet"},
            {"commander": None},
            {"deck": str(other.pk)},
            {"deck": "abc"},
            {"achievements": ["legend"]},  # ainda não ganhou
            {"achievements": ["host", "host"]},
            {"achievements": [["host"]]},
            {"achievements": ["host", "first_win", "first_game", "deckbuilders_pride"]},
        ):
            self.assertEqual(self.save(**kw).status_code, 400, kw)
        self.assertEqual(APIClient().get(URL).status_code, 401)

    def test_deleted_deck_falls_out(self):
        self.save("Krenko", str(self.new.pk))
        self.new.delete()
        cache.clear()
        show = self.shown()
        self.assertEqual((show["commander"]["name"], show["deck"]), ("Atraxa", None))

    def test_public_profile_hides_folder_and_tags(self):
        self.save(deck=str(self.played.pk))
        self.assertNotIn("Segredo", APIClient().get("/api/users/ana/").content.decode())

    def test_export_and_account_deletion(self):
        from accounts.services import export_account

        self.save("Atraxa", str(self.played.pk), ["host"])
        self.assertEqual(
            export_account(self.ana)["profile_showcase"],
            {"commander": "Atraxa", "deck": "Jogado", "achievements": ["host"]},
        )
