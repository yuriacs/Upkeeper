from asgiref.sync import async_to_sync
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Friendship
from tables import state
from tables.store import tournament_setup
from tournaments import services
from tournaments.models import Tournament

from .test_tournaments import bracket, make_tournament, make_users


class FriendsOnlyTests(TestCase):
    """Torneio "só amigos": a página e as mesas das partidas só abrem para amigos e inscritos."""

    def setUp(self):
        state.TABLES.clear()
        self.host, self.friend, self.player, self.stranger = make_users(4)
        Friendship.objects.create(from_user=self.friend, to_user=self.host, accepted=True)
        self.t = make_tournament(self.host, friends_only=True)
        services.join(self.t, self.host, set())
        services.join(self.t, self.player, {self.host.id})

    def status(self, user=None):
        api = APIClient()
        if user:
            api.force_authenticate(user)
        return api.get(f"/api/tournaments/{self.t.pk}/").status_code

    def test_page(self):
        for user in (self.host, self.friend, self.player):
            self.assertEqual(self.status(user), 200, user)
        self.assertEqual((self.status(self.stranger), self.status()), (403, 403))
        self.stranger.is_staff = True
        self.assertEqual(self.status(self.stranger), 200)
        Tournament.objects.update(friends_only=False)
        self.assertEqual(self.status(), 200)

    def test_match_table(self):
        services.start(self.t)
        table = state.Table(state.new_table("TFRIENDS", setup=async_to_sync(tournament_setup)(bracket(self.t, 1)[0].code)))
        self.assertTrue(table.restricted())
        self.assertEqual(table.access(self.player.id, set()), (True, True))
        self.assertEqual(table.access(self.friend.id, {self.host.id}), (False, True))
        self.assertEqual(table.access(self.stranger.id, set()), (False, False))
        table.join(self.player.id, "p2")
        state.TABLES["TFRIENDS"] = table
        self.addCleanup(state.TABLES.clear)

        def listed(user=None):
            api = APIClient()
            if user:
                api.force_authenticate(user)
            return [t["code"] for t in api.get("/api/tables/open/").json()["tables"]]

        self.assertEqual((listed(self.friend), listed(self.stranger), listed()), (["TFRIENDS"], [], []))
