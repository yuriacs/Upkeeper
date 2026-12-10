from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from playgroups.models import Playgroup, PlaygroupMember
from tables.models import TableResult, TableResultEntry

User = get_user_model()


class PlaygroupTests(TestCase):
    def setUp(self):
        self.ana, self.beto, self.caio, self.dani = (User.objects.create_user(n, "", "x") for n in ("ana", "beto", "caio", "dani"))

    def client_for(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c

    def game(self, winner, *players):
        r = TableResult.objects.create(turns=7)
        for p in players:
            TableResultEntry.objects.create(result=r, player=p, won=p == winner)
        return r

    def make_group(self):
        r = self.client_for(self.ana).post("/api/playgroups/", {"name": "  Sexta   à noite "}, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data["name"], "Sexta à noite")
        group = Playgroup.objects.get(pk=r.data["id"])
        for u in (self.beto, self.caio):
            self.assertEqual(self.client_for(u).post(f"/api/playgroups/join/{group.code.lower()}/").status_code, 200)
        return group

    def test_join_ranking_and_history_only_among_members(self):
        group = self.make_group()
        self.game(self.ana, self.ana, self.beto)
        self.game(self.beto, self.ana, self.beto, self.caio)
        self.game(self.beto, self.beto, self.caio)
        self.game(self.dani, self.ana, self.dani)  # dani não é do grupo: não conta
        self.game(self.ana, self.ana)  # sozinha: não conta
        r = self.client_for(self.beto).get(f"/api/playgroups/{group.pk}/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["games_total"], 3)
        self.assertEqual(
            [(x["user"], x["wins"], x["games"]) for x in r.data["ranking"]],
            [(self.beto.pk, 2, 3), (self.ana.pk, 1, 2), (self.caio.pk, 0, 2)],
        )
        self.assertEqual([m["username"] for m in r.data["members"]], ["ana", "beto", "caio"])
        self.assertTrue(r.data["members"][0]["owner"])

    def test_outsiders_see_only_the_invite(self):
        group = self.make_group()
        dani = self.client_for(self.dani)
        self.assertEqual(dani.get(f"/api/playgroups/{group.pk}/").status_code, 404)
        r = dani.get(f"/api/playgroups/join/{group.code}/")
        self.assertEqual((r.data["name"], r.data["members"], r.data["joined"]), ("Sexta à noite", 3, False))
        self.assertNotIn("code", r.data)

    def test_owner_powers_and_leaving(self):
        group = self.make_group()
        beto = self.client_for(self.beto)
        self.assertEqual(beto.patch(f"/api/playgroups/{group.pk}/", {"name": "X"}, format="json").status_code, 403)
        ana = self.client_for(self.ana)
        old = group.code
        self.assertNotEqual(ana.post(f"/api/playgroups/{group.pk}/code/").data["code"], old)
        self.assertEqual(self.client_for(self.dani).post(f"/api/playgroups/join/{old}/").status_code, 404)
        ana.post(f"/api/playgroups/{group.pk}/remove/", {"user": self.caio.pk}, format="json")
        self.assertFalse(PlaygroupMember.objects.filter(group=group, user=self.caio).exists())
        # Dono sai: o grupo passa para o mais antigo; o último a sair apaga o grupo
        ana.post(f"/api/playgroups/{group.pk}/leave/")
        self.assertTrue(PlaygroupMember.objects.get(group=group, user=self.beto).owner)
        beto.post(f"/api/playgroups/{group.pk}/leave/")
        self.assertFalse(Playgroup.objects.filter(pk=group.pk).exists())

    def test_list_and_bad_name(self):
        group = self.make_group()
        r = self.client_for(self.caio).get("/api/playgroups/")
        self.assertEqual(r.data, [{"id": group.pk, "name": "Sexta à noite", "members": 3, "owner": False}])
        self.assertEqual(self.client_for(self.ana).post("/api/playgroups/", {"name": " "}, format="json").status_code, 400)


class InPersonGameTests(TestCase):
    """Partidas presenciais do contador de vida do app: só contam no grupo."""

    def setUp(self):
        self.ana, self.beto, self.caio, self.dani = (User.objects.create_user(n, "", "x") for n in ("ana", "beto", "caio", "dani"))
        self.group = Playgroup.objects.create(name="Sexta")
        PlaygroupMember.objects.create(group=self.group, user=self.ana, owner=True)
        for u in (self.beto, self.caio):
            PlaygroupMember.objects.create(group=self.group, user=u)

    def client_for(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c

    def record(self, user, players, turns=9):
        return self.client_for(user).post(
            f"/api/playgroups/{self.group.pk}/games/",
            {"players": [{"user": p.pk, "won": w} for p, w in players], "turns": turns},
            format="json",
        )

    def test_record_counts_in_group_ranking_only(self):
        r = self.record(self.beto, [(self.ana, False), (self.beto, True), (self.caio, False)])
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data["games_total"], 1)
        game = r.data["games"][0]
        self.assertTrue(game["in_person"])
        self.assertTrue(game["can_delete"])
        self.assertEqual(game["turns"], 9)
        self.assertEqual([(x["user"], x["wins"], x["games"]) for x in r.data["ranking"]][0], (self.beto.pk, 1, 1))
        # Ranking geral e rating não mudam
        self.assertFalse(TableResult.objects.exists())
        # Mistura com as partidas de mesa, da mais nova para a mais antiga
        mesa = TableResult.objects.create(turns=5)
        TableResultEntry.objects.create(result=mesa, player=self.ana, won=True)
        TableResultEntry.objects.create(result=mesa, player=self.caio, won=False)
        r = self.client_for(self.caio).get(f"/api/playgroups/{self.group.pk}/")
        self.assertEqual([g["in_person"] for g in r.data["games"]], [False, True])
        self.assertFalse(r.data["games"][1]["can_delete"])

    def test_rules(self):
        self.assertEqual(self.record(self.ana, [(self.ana, True)]).data["code"], "bad_players")
        self.assertEqual(self.record(self.ana, [(self.ana, True), (self.dani, False)]).data["code"], "bad_players")
        self.assertEqual(self.record(self.ana, [(self.beto, True), (self.caio, False)]).data["code"], "bad_players")
        self.assertEqual(self.record(self.ana, [(self.ana, True), (self.ana, False)]).data["code"], "bad_players")
        self.assertEqual(self.record(self.ana, [(self.ana, True), (self.beto, True)]).data["code"], "one_winner")
        self.assertEqual(self.record(self.ana, [(self.ana, False), (self.beto, False)]).data["code"], "one_winner")
        self.assertEqual(self.record(self.dani, [(self.dani, True), (self.ana, False)]).status_code, 404)

    def test_delete_by_recorder_or_owner(self):
        gid = self.record(self.beto, [(self.beto, True), (self.caio, False)]).data["games"][0]["id"]
        url = f"/api/playgroups/{self.group.pk}/games/{gid}/"
        self.assertEqual(self.client_for(self.caio).delete(url).status_code, 403)
        self.assertEqual(self.client_for(self.ana).delete(url).status_code, 200)
        gid = self.record(self.beto, [(self.beto, True), (self.caio, False)]).data["games"][0]["id"]
        r = self.client_for(self.beto).delete(f"/api/playgroups/{self.group.pk}/games/{gid}/")
        self.assertEqual(r.data["games_total"], 0)

    def test_leaving_member_drops_game_and_export(self):
        self.record(self.beto, [(self.beto, True), (self.caio, False)])
        export = self.client_for(self.caio).get("/api/auth/me/export/")
        self.assertEqual(export.data["in_person_games"][0]["group"], "Sexta")
        self.client_for(self.caio).post(f"/api/playgroups/{self.group.pk}/leave/")
        r = self.client_for(self.ana).get(f"/api/playgroups/{self.group.pk}/")
        self.assertEqual(r.data["games_total"], 0)
