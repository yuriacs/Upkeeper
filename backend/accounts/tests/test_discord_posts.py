import io
import json
from datetime import timedelta
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.authtoken.models import Token

from accounts import discord_api, discord_commands, discord_posts, discord_roles
from accounts.models import DiscordPost, PrivateProfile, SocialAccount
from tables import state
from tournaments import services
from tournaments.models import Tournament

User = get_user_model()
CHANNELS = [{"id": f"c-{n}", "name": n} for n in ("novidades", "torneios", "procurando-mesa", "resultados-e-replays")]
ROLES = [{"id": i, "name": n} for i, n in (("r-news", "Novidades"), ("r-tour", "Torneios"), ("r-lfg", "Procurando mesa"),
                                           ("r-champ", "Campeão"))]


class FakeDiscord:
    """Registra o que o site manda para o Discord."""

    def __init__(self):
        self.posts = []  # (canal, corpo, arquivos)
        self.calls = []

    def __call__(self, method, path, body=None, files=None, auth=True):
        self.calls.append((method, path))
        if path.endswith("/channels") and method == "GET":
            return 200, CHANNELS
        if path.endswith("/roles") and method == "GET":
            return 200, ROLES
        if method == "POST" and path.endswith("/messages"):
            cid = path.split("/")[2]
            self.posts.append((cid.removeprefix("c-"), body, files))
            return 200, {"id": str(len(self.posts)), "channel_id": cid}
        return 204, None

    def in_channel(self, name):
        return [b for c, b, _ in self.posts if c == name]


def png(w=400, h=300) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (w, h), "black").save(out, "PNG")
    return out.getvalue()


@override_settings(DISCORD_BOT_TOKEN="tok", DISCORD_GUILD_ID="g1", FRONTEND_URL="https://www.upkeeper.online")
class DiscordPostsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.fake = FakeDiscord()
        patcher = mock.patch.object(discord_api, "call", self.fake)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.ana = User.objects.create_user("ana", password="x" * 12)
        self.bia = User.objects.create_user("bia", password="x" * 12)

    # ---- novidades ---------------------------------------------------------------------------

    def test_changelog_first_run_marks_then_posts_only_new(self):
        old = [{"date": "2026-12-10", "tag": "table", "pt": "Antigo", "en": "Old"}]
        self.assertEqual(discord_posts.sync_changelog(old), 0)
        self.assertEqual(self.fake.posts, [])
        new = old + [{"date": "2026-12-12", "tag": "fix", "pt": "Corrigido X", "en": "Fixed X"}]
        self.assertEqual(discord_posts.sync_changelog(new), 1)
        [body] = self.fake.in_channel("novidades")
        self.assertIn("Corrigido X", body["embeds"][0]["description"])
        self.assertNotIn("Antigo", body["embeds"][0]["description"])
        self.assertEqual(body["allowed_mentions"]["roles"], ["r-news"])
        self.assertEqual(discord_posts.sync_changelog(new), 0)  # nunca repete

    def test_changelog_failure_retries_next_time(self):
        discord_posts.sync_changelog([{"date": "2026-12-01", "tag": "site", "pt": "A", "en": "A"}])
        items = [{"date": "2026-12-12", "tag": "site", "pt": "B", "en": "B"}]
        with mock.patch.object(discord_api, "post", side_effect=discord_api.DiscordError("x")):
            with self.assertRaises(discord_api.DiscordError):
                discord_posts.sync_changelog(items)
        self.assertEqual(discord_posts.sync_changelog(items), 1)

    # ---- torneios ----------------------------------------------------------------------------

    def bracket(self, **extra):
        t = services.create(self.ana, {"name": "Copa", "kind": "bracket", **extra})
        for u in (self.ana, self.bia):
            services.join(t, u, set())
        return t

    def test_tournament_open_start_finish_and_champion_role(self):
        SocialAccount.objects.create(user=self.bia, provider="discord", uid="d-bia")
        PrivateProfile.objects.filter(user=self.bia).update(social_opt_in=True)
        t = self.bracket()
        self.assertEqual(discord_posts.sync_tournament(t.pk), 1)
        self.assertIn("Inscrições abertas: Copa", self.fake.in_channel("torneios")[0]["embeds"][0]["title"])
        services.start(t)
        t.refresh_from_db()
        match = t.matches.get(round=1)
        winner = next(s.entry for s in match.seats.all() if s.entry.user_id == self.bia.pk)
        services.set_result(t, match, [winner])
        self.assertEqual(discord_posts.sync_tournament(t.pk), 2)  # começo e fim
        finish = self.fake.in_channel("torneios")[-1]["embeds"][0]["description"]
        self.assertIn("bia", finish)
        self.assertIn(("PUT", "/guilds/g1/members/d-bia/roles/r-champ"), self.fake.calls)
        self.assertEqual(discord_posts.sync_tournament(t.pk), 0)

    def test_champion_name_only_with_opt_in(self):
        t = self.bracket()
        services.start(t)
        t.refresh_from_db()
        match = t.matches.get(round=1)
        services.set_result(t, match, [s.entry for s in match.seats.all() if s.entry.user_id == self.bia.pk])
        discord_posts.sync_tournament(t.pk)
        finish = self.fake.in_channel("torneios")[-1]["embeds"][0]["description"]
        self.assertNotIn("bia", finish)
        self.assertIn("Parabéns ao campeão", finish)

    def test_friends_only_and_old_tournaments_are_not_posted(self):
        t = services.create(self.ana, {"name": "Copa", "kind": "bracket", "friends_only": True})
        self.assertEqual(discord_posts.sync_tournament(t.pk), 0)
        old = self.bracket()
        Tournament.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=3))
        self.assertEqual(discord_posts.sync_tournament(old.pk), 0)

    def test_create_view_schedules_post(self):
        token = Token.objects.create(user=self.ana)
        with mock.patch.object(discord_roles, "_in_background") as bg:
            with self.captureOnCommitCallbacks(execute=True):
                res = self.client.post("/api/tournaments/", {"name": "Liga", "kind": "league"},
                                       content_type="application/json", HTTP_AUTHORIZATION=f"Token {token}")
        self.assertEqual(res.status_code, 201)
        bg.assert_called_once_with(discord_posts.sync_tournament, res.json()["id"])

    # ---- procurando mesa ---------------------------------------------------------------------

    def table(self, **setup):
        data = state.new_table("LFG1", setup=state.table_setup({"title": "Mesa da Ana", **setup}, self.ana.pk))
        t = state.Table(data)
        t.join(self.ana.pk, "ana")
        state.TABLES["LFG1"] = t
        self.addCleanup(state.TABLES.pop, "LFG1", None)
        return t

    def lfg(self, user=None):
        token = Token.objects.create(user=user or self.ana) if not Token.objects.filter(user=user or self.ana).exists() \
            else Token.objects.get(user=user or self.ana)
        return self.client.post("/api/tables/LFG1/discord/", {}, content_type="application/json",
                                HTTP_AUTHORIZATION=f"Token {token}")

    def test_lfg_posts_once_per_half_hour(self):
        self.table()
        res = self.lfg()
        self.assertEqual(res.status_code, 200, res.content)
        [body] = self.fake.in_channel("procurando-mesa")
        self.assertIn("ana procura", body["embeds"][0]["title"])
        self.assertIn("Mesa da Ana", body["embeds"][0]["description"])
        self.assertEqual(body["components"][0]["components"][0]["url"], "https://www.upkeeper.online/table/LFG1")
        self.assertEqual(self.lfg().json()["code"], "too_soon")

    def test_lfg_refuses_strangers_and_friends_only(self):
        self.table(friends_only=True)
        self.assertEqual(self.lfg(self.bia).json()["code"], "not_seated")
        self.assertEqual(self.lfg().json()["code"], "friends_only")
        self.assertEqual(self.fake.posts, [])

    # ---- imagens -----------------------------------------------------------------------------

    def share(self, raw, kind="summary"):
        token, _ = Token.objects.get_or_create(user=self.ana)
        return self.client.post("/api/discord/share/", {"kind": kind, "image": io.BytesIO(raw)},
                                HTTP_AUTHORIZATION=f"Token {token}")

    def test_share_posts_png_with_username(self):
        res = self.share(png(), "recap")
        self.assertEqual(res.status_code, 200, res.content)
        [(channel, body, files)] = self.fake.posts
        self.assertEqual(channel, "resultados-e-replays")
        self.assertIn("**ana** compartilhou a retrospectiva", body["content"])
        self.assertEqual(files[0][1], "image/png")

    def test_share_rejects_non_png_and_limits_rate(self):
        self.assertEqual(self.share(b"GIF89a....").json()["code"], "bad_image")
        self.assertEqual(self.share(png(50, 50)).json()["code"], "bad_image")
        for _ in range(3):
            self.assertEqual(self.share(png()).status_code, 200)
        self.assertEqual(self.share(png()).json()["code"], "too_soon")

    @override_settings(DISCORD_BOT_TOKEN="")
    def test_flags_and_routes_off_without_bot(self):
        self.assertFalse(self.client.get("/api/auth/oauth/providers/").json()["discord_posts"])
        self.assertEqual(self.share(png()).status_code, 404)


KEY = None


def signed(body: dict):
    """Corpo assinado como o Discord assina (chave gerada no teste)."""
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    global KEY
    if KEY is None:
        KEY = Ed25519PrivateKey.generate()
    raw = json.dumps(body).encode()
    ts = "1700000000"
    return raw, KEY.sign(ts.encode() + raw).hex(), ts


def public_hex():
    from cryptography.hazmat.primitives import serialization

    signed({})
    return KEY.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw).hex()


class InteractionsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.settings_ctx = override_settings(DISCORD_PUBLIC_KEY=public_hex())
        self.settings_ctx.enable()
        self.addCleanup(self.settings_ctx.disable)

    def send(self, body, sig=None):
        raw, good, ts = signed(body)
        return self.client.post("/api/discord/interactions/", raw, content_type="application/json",
                                HTTP_X_SIGNATURE_ED25519=sig or good, HTTP_X_SIGNATURE_TIMESTAMP=ts)

    def test_ping_and_bad_signature(self):
        self.assertEqual(self.send({"type": 1}).json(), {"type": 1})
        self.assertEqual(self.send({"type": 1}, sig="00" * 64).status_code, 401)

    def test_command_defers_and_answers_in_background(self):
        with mock.patch.object(discord_roles, "_in_background") as bg:
            res = self.send({"type": 2, "data": {"name": "ranking"}, "token": "tk", "application_id": "app"})
        self.assertEqual(res.json(), {"type": 5})
        self.assertIs(bg.call_args.args[0], discord_commands.follow_up)

    def test_autocomplete_lists_cards(self):
        with mock.patch.object(discord_commands, "_scryfall", return_value=(200, {"data": ["Sol Ring", "Sol Talisman"]})):
            res = self.send({"type": 4, "data": {"name": "carta", "options": [{"name": "nome", "value": "sol", "focused": True}]}})
        self.assertEqual(res.json()["data"]["choices"][0], {"name": "Sol Ring", "value": "Sol Ring"})

    def test_answers(self):
        user = User.objects.create_user("carla", password="x" * 12)
        SocialAccount.objects.create(user=user, provider="discord", uid="d-carla")
        mine = discord_commands.answer({"data": {"name": "perfil"}, "member": {"user": {"id": "d-carla"}}})
        self.assertEqual(mine["embeds"][0]["title"], "carla")
        other = discord_commands.answer({"data": {"name": "perfil", "options": [{"name": "usuario", "value": "ninguem"}]}})
        self.assertIn("Não achei", other["content"])
        self.assertIn("Ranking", discord_commands.ranking()["embeds"][0]["title"])
        card = {"name": "Sol Ring", "scryfall_uri": "https://scryfall.com/x", "mana_cost": "{1}", "type_line": "Artifact",
                "oracle_text": "{T}: Add {C}{C}.", "image_uris": {"normal": "https://img/x.jpg"},
                "legalities": {"commander": "legal"}}
        with mock.patch.object(discord_commands, "_scryfall", return_value=(200, card)):
            embed = discord_commands.card("sol ring")["embeds"][0]
        self.assertEqual(embed["image"]["url"], "https://img/x.jpg")
        self.assertEqual(embed["footer"]["text"], "Legal no Commander")

    def test_follow_up_edits_original_message(self):
        sent = []
        with mock.patch.object(discord_api, "call", lambda *a, **k: sent.append((a, k)) or (200, {})):
            discord_commands.follow_up({"data": {"name": "ranking"}, "token": "tk", "application_id": "app"})
        (method, path, body), kwargs = sent[0]
        self.assertEqual((method, path), ("PATCH", "/webhooks/app/tk/messages/@original"))
        self.assertFalse(kwargs["auth"])
