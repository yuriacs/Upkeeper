"""Escolha do deck na mesa: partidas com cada deck e precons mais jogados (decks/services/stats.py)."""

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from decks.models import Deck, Draw, DrawEntry, Edition
from decks.services import stats
from pools.models import UserDeck
from tables.models import TableResult, TableResultEntry

URL = "/api/stats/decks/"


class DeckChoicesTests(TestCase):
    def setUp(self):
        cache.clear()
        User = get_user_model()
        self.ana, self.beto = User.objects.create_user("ana", password="x"), User.objects.create_user("beto", password="x")
        edition = Edition.objects.create(code="TST", name="Teste")
        self.a, self.b, self.off = (
            Deck.objects.create(edition=edition, name=n, slug=n, is_active=n != "off") for n in ("alpha", "bravo", "off"))
        self.mine = UserDeck.objects.create(owner=self.ana, name="Meu")
        self.his = UserDeck.objects.create(owner=self.beto, name="Dele", folder="Segredo")
        self.game(("ana", self.a, True), ("beto", self.b, False))
        self.game(("ana", self.mine, False), ("beto", self.b, True))
        self.game(("ana", self.mine, True), ("beto", self.his, False))
        self.game(("ana", self.off, False), ("beto", self.b, True))
        # Um sorteio com resultado em que a ana venceu com o mesmo precon, e um sem resultado
        for winner in (1, None):
            draw = Draw.objects.create(code=f"D{winner}", winner_position=winner, pool_size=2)
            DrawEntry.objects.create(draw=draw, position=1, player_name="ana", player=self.ana, deck=self.a)
            DrawEntry.objects.create(draw=draw, position=2, player_name="beto", player=self.beto, user_deck=self.his)
        stats.rebuild()

    def game(self, *seats):
        result = TableResult.objects.create(turns=5)
        for name, deck, won in seats:
            field = "deck" if isinstance(deck, Deck) else "user_deck"
            TableResultEntry.objects.create(result=result, player=getattr(self, name), won=won, **{field: deck})

    def get(self, user=None):
        api = APIClient()
        if user:
            api.force_authenticate(user)
        return api.get(URL).json()

    def test_my_games_with_each_deck(self):
        data = self.get(self.ana)
        self.assertEqual(data["played"]["precon"], {"alpha": {"games": 2, "wins": 2}})  # mesa + sorteio
        self.assertEqual(data["played"]["user"], {str(self.mine.pk): {"games": 2, "wins": 1}})
        self.assertEqual([d["name"] for d in data["most_played"]], ["alpha", "Meu"])

    def test_popular_precons_only_active_ones(self):
        self.assertEqual([(p["deck"]["slug"], p["games"]) for p in self.get()["popular"]], [("bravo", 3), ("alpha", 2)])

    def test_visitor_gets_only_the_public_part(self):
        data = self.get()
        self.assertEqual((data["played"], data["most_played"]), ({"precon": {}, "user": {}}, []))

    def test_someone_elses_deck_stays_out(self):
        draw = Draw.objects.create(code="POOL", winner_position=1, pool_size=2)
        DrawEntry.objects.create(draw=draw, position=1, player_name="ana", player=self.ana, user_deck=self.his)
        data = self.get(self.ana)
        self.assertNotIn(str(self.his.pk), data["played"]["user"])
        self.assertNotIn("Segredo", str(data))
