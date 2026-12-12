from datetime import datetime, timedelta
from unittest import mock
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.authtoken.models import Token

from accounts import discord_api, discord_commands, discord_linked, discord_posts, discord_tables
from accounts.models import DiscordPost, DiscordRoleLink, PrivateProfile, SocialAccount
from accounts.tests.test_discord_posts import FakeDiscord
from tables import state
from tables.models import TableGame, TableResult, TableResultEntry

User = get_user_model()


class FakeDiscord2(FakeDiscord):
    """O Discord de mentira, com canais de voz e mensagens que dá para ler e editar."""

    def __init__(self):
        super().__init__()
        self.edits = []
        self.voice = {}

    def __call__(self, method, path, body=None, files=None, auth=True):
        if method == "GET" and path == "/guilds/g1/channels":
            return 200, [{"id": "cat-voz", "name": "🔊 Voz"},
                         *[{"id": f"c-{n}", "name": n} for n in ("procurando-mesa", "resultados-e-replays", "mod-log")]]
        if method == "POST" and path == "/guilds/g1/channels":
            cid = f"v{len(self.voice) + 1}"
            self.voice[cid] = body
            self.calls.append((method, path))
            return 201, {"id": cid, **body}
        if path.startswith("/channels/v"):
            self.calls.append((method, path))
            cid = path.split("/")[2]
            if method == "DELETE":
                self.voice.pop(cid, None)
                return 204, None
            return (200, {"id": cid}) if cid in self.voice else (404, {})
        if "/messages/" in path and method in ("GET", "PATCH"):
            self.calls.append((method, path))
            n = int(path.rsplit("/", 1)[1])
            if method == "PATCH":
                self.edits.append(body)
                return 200, body
            return 200, self.posts[n - 1][1]
        return super().__call__(method, path, body, files, auth)


@override_settings(DISCORD_BOT_TOKEN="tok", DISCORD_GUILD_ID="g1", FRONTEND_URL="https://www.upkeeper.online")
class DiscordTablesTests(TestCase):
    def setUp(self):
        cache.clear()
        self.fake = FakeDiscord2()
        for target in (mock.patch.object(discord_api, "call", self.fake),
                       mock.patch.object(discord_tables, "_background", lambda fn, *a: fn(*a))):
            target.start()
            self.addCleanup(target.stop)
        self.ana = User.objects.create_user("ana", password="x" * 12)
        self.bia = User.objects.create_user("bia", password="x" * 12)

    def table(self, code="VOZ1", **setup):
        data = state.new_table(code, setup=state.table_setup({"players": 2, **setup}, self.ana.pk))
        t = state.Table(data)
        t.join(self.ana.pk, "ana")
        state.TABLES[code] = t
        TableGame.objects.create(code=code, data=data)
        self.addCleanup(state.TABLES.pop, code, None)
        return t

    def post(self, url, user=None):
        token, _ = Token.objects.get_or_create(user=user or self.ana)
        return self.client.post(url, {}, content_type="application/json", HTTP_AUTHORIZATION=f"Token {token}")

    # ---- sala de voz -------------------------------------------------------------------------

    def test_voice_room_created_once_and_removed_on_close(self):
        t = self.table()
        res = self.post("/api/tables/VOZ1/discord/voice/")
        self.assertEqual(res.json()["url"], "https://discord.com/channels/g1/v1")
        self.assertEqual(self.fake.voice["v1"]["parent_id"], "cat-voz")
        self.assertEqual(self.fake.voice["v1"]["name"], "Mesa VOZ1")
        cache.clear()  # passa o limite de clique duplo
        self.assertEqual(self.post("/api/tables/VOZ1/discord/voice/").json()["url"], "https://discord.com/channels/g1/v1")
        self.assertEqual(len(self.fake.voice), 1)
        self.assertEqual(self.post("/api/tables/VOZ1/discord/voice/").json()["code"], "too_soon")  # clique duplo
        self.assertEqual(self.post("/api/tables/VOZ1/discord/voice/", self.bia).json()["code"], "not_seated")
        discord_tables.table_closed(t, "idle")
        self.assertEqual(self.fake.voice, {})
        self.assertFalse(DiscordPost.objects.filter(key__startswith="voice:").exists())

    def test_sweep_drops_rooms_of_tables_that_are_gone(self):
        self.table()
        self.post("/api/tables/VOZ1/discord/voice/")
        TableGame.objects.all().delete()
        self.assertEqual(discord_tables.sweep(), 1)
        self.assertEqual(self.fake.voice, {})

    # ---- post ao vivo ------------------------------------------------------------------------

    def test_lfg_post_follows_the_table(self):
        PrivateProfile.objects.update(social_opt_in=False)  # padrão é ligado: o teste quer quem desligou
        t = self.table()
        self.assertEqual(self.post("/api/tables/VOZ1/discord/").status_code, 200)
        discord_tables.table_changed(t)
        self.assertEqual(self.fake.edits[-1]["embeds"][0]["fields"][0]["value"], "1 de 2")
        n = len(self.fake.edits)
        discord_tables.table_changed(t)  # nada mudou: não edita
        self.assertEqual(len(self.fake.edits), n)
        t.join(self.bia.pk, "bia")
        discord_tables.table_changed(t)
        self.assertEqual(self.fake.edits[-1]["embeds"][0]["fields"][0]["value"], "Lotada, esperando começar")
        t.data["turn"]["number"] = 1
        discord_tables.table_changed(t)
        self.assertIn("em andamento", self.fake.edits[-1]["embeds"][0]["fields"][0]["value"])
        self.assertNotIn("Entrar na mesa", str(self.fake.edits[-1]["components"]))
        t.data["result"] = {"winner": self.bia.pk, "winner_name": "bia", "by": self.ana.pk, "turn": 1}
        discord_tables.table_closed(t, "finished")
        last = self.fake.edits[-1]
        self.assertIn("Partida encerrada com vencedor", last["embeds"][0]["fields"][0]["value"])  # bia não autorizou o nome
        self.assertEqual(last["components"], [])
        self.assertFalse(DiscordPost.objects.filter(key__startswith="lfg:").exists())

    def test_finished_post_names_winner_who_opted_in(self):
        PrivateProfile.objects.filter(user=self.bia).update(social_opt_in=True)
        t = self.table()
        self.post("/api/tables/VOZ1/discord/")
        t.join(self.bia.pk, "bia")
        t.data["result"] = {"winner": self.bia.pk, "winner_name": "bia", "by": self.ana.pk, "turn": 3}
        discord_tables.table_closed(t, "finished")
        self.assertIn("**bia** venceu", self.fake.edits[-1]["embeds"][0]["fields"][0]["value"])

    # ---- /desafiar ---------------------------------------------------------------------------

    def test_challenge_opens_duel_and_mentions(self):
        SocialAccount.objects.create(user=self.ana, provider="discord", uid="d-ana")
        SocialAccount.objects.create(user=self.bia, provider="discord", uid="d-bia")
        PrivateProfile.objects.filter(user=self.bia).update(discord_dm=True)
        opts = {"options": [{"name": "usuario", "value": "d-bia"}]}
        self.assertIn("outra pessoa", discord_commands.challenge("d-ana", {"options": [{"name": "usuario", "value": "d-ana"}]}, {})["content"])
        self.assertIn("Bots", discord_commands.challenge("d-ana", opts, {"users": {"d-bia": {"bot": True}}})["content"])
        reply = discord_commands.challenge("d-ana", opts, {})
        self.assertEqual(reply["allowed_mentions"], {"users": ["d-bia"]})
        self.assertIn("<@d-bia>", reply["content"])
        self.assertIn("ana desafiou", reply["embeds"][0]["title"])
        code = reply["components"][0]["components"][0]["url"].rsplit("/", 1)[1]
        self.assertEqual(TableGame.objects.get(code=code).data["max_seats"], 2)
        self.assertTrue(any(c == ("POST", "/users/@me/channels") for c in self.fake.calls))  # DM para a bia


@override_settings(DISCORD_BOT_TOKEN="tok", DISCORD_GUILD_ID="g1", FRONTEND_URL="https://www.upkeeper.online",
                   TIME_ZONE="America/Sao_Paulo")
class WeeklySummaryTests(TestCase):
    def setUp(self):
        cache.clear()
        self.fake = FakeDiscord()
        p = mock.patch.object(discord_api, "call", self.fake)
        p.start()
        self.addCleanup(p.stop)
        self.ana = User.objects.create_user("ana", password="x" * 12)
        self.bia = User.objects.create_user("bia", password="x" * 12)
        PrivateProfile.objects.filter(user=self.bia).update(social_opt_in=False)

    def game(self, when, winner, loser):
        r = TableResult.objects.create(turns=8)
        TableResult.objects.filter(pk=r.pk).update(finished_at=when)
        TableResultEntry.objects.create(result=r, player=winner, won=True)
        TableResultEntry.objects.create(result=r, player=loser, won=False)

    def test_posts_monday_once_with_public_names_only(self):
        tz = ZoneInfo("America/Sao_Paulo")
        monday = datetime(2026, 12, 14, 11, 0, tzinfo=tz)
        self.game(monday - timedelta(days=3), self.ana, self.bia)
        self.game(monday - timedelta(days=2), self.ana, self.bia)
        self.game(monday - timedelta(days=1), self.bia, self.ana)
        self.game(monday - timedelta(days=9), self.bia, self.ana)  # semana retrasada: fora
        self.assertFalse(discord_posts.weekly_summary(monday - timedelta(days=1)))  # domingo: não
        self.assertFalse(discord_posts.weekly_summary(monday.replace(hour=9)))  # cedo demais
        self.assertTrue(discord_posts.weekly_summary(monday))
        self.assertFalse(discord_posts.weekly_summary(monday + timedelta(hours=1)))  # uma vez só
        [body] = self.fake.in_channel("resultados-e-replays")
        embed = body["embeds"][0]
        self.assertIn("07/12 a 13/12", embed["title"])
        self.assertIn("**3** partidas", embed["description"])
        top = embed["fields"][0]["value"]
        self.assertIn("🥇 **ana**: 2 vitórias", top)
        self.assertIn("anonimato", top)
        self.assertNotIn("bia", str(body))


@override_settings(OAUTH_CLIENTS={"discord": {"id": "app1", "secret": "s"}}, PUBLIC_API_BASE="https://api.example.com",
                   FRONTEND_URL="https://www.upkeeper.online")
class LinkedRolesTests(TestCase):
    def setUp(self):
        cache.clear()
        self.ana = User.objects.create_user("ana", password="x" * 12)
        SocialAccount.objects.create(user=self.ana, provider="discord", uid="d-ana")
        self.sent = []

    def http(self, method, url, *, form=None, body=None, token=None):
        self.sent.append((method, url, form, body, token))
        if url.endswith("/oauth2/token"):
            if form.get("refresh_token") == "dead":
                return 400, {"error": "invalid_grant"}
            return 200, {"access_token": "acc", "refresh_token": f"ref-{len(self.sent)}"}
        if url.endswith("/users/@me"):
            return 200, {"id": self.discord_id}
        return 200, {}

    def test_start_redirects_and_callback_pushes_stats(self):
        self.discord_id = "d-ana"
        r = TableResult.objects.create(turns=5)
        TableResultEntry.objects.create(result=r, player=self.ana, won=True)
        res = self.client.get("/api/discord/linked-roles/")
        self.assertEqual(res.status_code, 302)
        self.assertIn("role_connections.write", res["Location"])
        state_value = res["Location"].split("state=")[1].split("&")[0]
        with mock.patch.object(discord_linked, "_http", self.http):
            res = self.client.get(f"/api/discord/linked-roles/callback/?code=c&state={state_value}")
            self.assertEqual(res["Location"], "https://www.upkeeper.online/account?linked_roles=ok")
            push = next(s for s in self.sent if s[0] == "PUT")
            self.assertIn("/users/@me/applications/app1/role-connection", push[1])
            self.assertEqual(push[3]["metadata"], {"partidas": "1", "vitorias": "1", "rating": "0"})
            row = DiscordRoleLink.objects.get(user=self.ana)
            self.assertNotIn(b"ref-", bytes(row.token))  # guardado criptografado
            self.assertTrue(discord_linked.refresh(self.ana.pk))
            # state já usado não vale de novo
            again = self.client.get(f"/api/discord/linked-roles/callback/?code=c&state={state_value}")
            self.assertTrue(again["Location"].endswith("linked_roles=error"))

    def test_unlinked_discord_and_revoked_token(self):
        self.discord_id = "someone-else"
        res = self.client.get("/api/discord/linked-roles/")
        state_value = res["Location"].split("state=")[1].split("&")[0]
        with mock.patch.object(discord_linked, "_http", self.http):
            res = self.client.get(f"/api/discord/linked-roles/callback/?code=c&state={state_value}")
            self.assertTrue(res["Location"].endswith("linked_roles=not_linked"))
            DiscordRoleLink.objects.create(user=self.ana, token=discord_linked._fernet().encrypt(b"dead"))
            self.assertFalse(discord_linked.refresh(self.ana.pk))
        self.assertFalse(DiscordRoleLink.objects.exists())
