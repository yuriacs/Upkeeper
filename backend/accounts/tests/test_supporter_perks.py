import io
from datetime import date, timedelta
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.authtoken.models import Token

from accounts import discord_api, discord_posts, supporter
from accounts.models import ImageReport, ProfileBanner, Supporter, SupporterPoll
from accounts.tests.test_discord_posts import FakeDiscord
from tables import state

User = get_user_model()


def picture():
    out = io.BytesIO()
    Image.new("RGB", (2000, 800), (90, 30, 140)).save(out, "PNG")
    return SimpleUploadedFile("banner.png", out.getvalue(), content_type="image/png")


def auth(user):
    token, _ = Token.objects.get_or_create(user=user)
    return {"HTTP_AUTHORIZATION": f"Token {token.key}"}


class FounderBadgeTests(TestCase):
    def test_founder_flag_reaches_the_table_even_without_active_support(self):
        ana = User.objects.create_user("ana", "", "x")
        Supporter.objects.create(user=ana, until=timezone.now() - timedelta(days=5), founder_at=timezone.now())
        perks = supporter.cosmetics(ana)
        self.assertFalse(perks["supporter"])
        self.assertTrue(perks["founder"])
        t = state.Table(state.new_table("FUND1"))
        t.join(ana.pk, "ana", None, perks)
        self.assertTrue(t.view(ana.pk)["players"][0]["founder"])


class BadgeIdsTests(TestCase):
    def test_one_query_for_supporters_and_founders(self):
        ana, bia, caio = (User.objects.create_user(n, "", "x") for n in ("ana", "bia", "caio"))
        Supporter.objects.create(user=ana, until=timezone.now() + timedelta(days=3))
        Supporter.objects.create(user=bia, until=timezone.now() - timedelta(days=3), founder_at=timezone.now())
        with self.assertNumQueries(1):
            active, founders = supporter.badge_ids([ana.pk, bia.pk, caio.pk])
        self.assertEqual((active, founders), ({ana.pk}, {bia.pk}))


class BannerTests(TestCase):
    def setUp(self):
        cache.clear()
        self.ana = User.objects.create_user("ana", "", "x")
        self.bia = User.objects.create_user("bia", "", "x")

    def test_supporter_uploads_banner_shown_on_profile_and_reportable(self):
        self.assertEqual(self.client.post("/api/auth/me/banner/", {"file": picture()}, **auth(self.ana)).json()["code"],
                         "not_supporter")
        Supporter.objects.create(user=self.ana, until=timezone.now() + timedelta(days=30))
        res = self.client.post("/api/auth/me/banner/", {"file": picture()}, **auth(self.ana))
        self.assertEqual(res.status_code, 201, res.content)
        url = res.json()["banner"]
        key = url.rstrip("/").rsplit("/", 1)[1]
        self.assertEqual(self.client.get(f"/api/banner/{key}/").status_code, 200)
        with Image.open(io.BytesIO(bytes(ProfileBanner.objects.get().image))) as img:
            self.assertEqual(img.size, supporter.BANNER_SIZE)
        self.assertEqual(self.client.get("/api/users/ana/").json()["banner"], url)
        # Denúncia: vai para a fila como banner
        res = self.client.post("/api/auth/report-image/", {"url": url}, content_type="application/json", **auth(self.bia))
        self.assertIn(res.status_code, (200, 201, 204), res.content)
        self.assertEqual(ImageReport.objects.get().kind, ImageReport.Kind.BANNER)
        # Apoio vencido: some do perfil (a imagem fica guardada)
        Supporter.objects.filter(user=self.ana).update(until=timezone.now() - timedelta(days=1))
        cache.clear()
        self.assertIsNone(self.client.get("/api/users/ana/").json()["banner"])


@override_settings(DISCORD_BOT_TOKEN="tok", DISCORD_GUILD_ID="g1", FRONTEND_URL="https://www.upkeeper.online")
class SupporterPollTests(TestCase):
    def setUp(self):
        cache.clear()
        self.fake = FakeDiscord()
        for p in (mock.patch.object(discord_api, "call", self.fake),
                  mock.patch("accounts.discord_roles._in_background", lambda fn, *a: fn(*a))):
            p.start()
            self.addCleanup(p.stop)
        self.dono = User.objects.create_user("dono", "", "x", is_staff=True)
        self.ana = User.objects.create_user("ana", "", "x")
        self.bia = User.objects.create_user("bia", "", "x")
        Supporter.objects.create(user=self.ana, until=timezone.now() + timedelta(days=30))

    def create(self, **body):
        return self.client.put("/api/admin/supporter-poll/", {"question": "O que vem agora?",
                               "options": ["Skins de dado", "Modo Planechase 2"], **body},
                               content_type="application/json", **auth(self.dono))

    def vote(self, user, option):
        return self.client.post("/api/auth/supporter-poll/", {"option": option}, content_type="application/json",
                                **auth(user))

    def test_supporters_vote_and_result_posts_after_the_month(self):
        self.assertEqual(self.create(options=["só uma"]).json()["code"], "bad_options")
        self.assertEqual(self.create().status_code, 200)
        self.assertEqual(len(self.fake.posts), 0)  # canal #apoiadores não existe no Discord de mentira
        public = self.client.get("/api/auth/supporter-poll/").json()["poll"]
        self.assertIsNone(public["counts"])
        self.assertFalse(public["can_vote"])
        self.assertEqual(self.vote(self.bia, 0).json()["code"], "not_supporter")
        poll = self.vote(self.ana, 1).json()["poll"]
        self.assertEqual((poll["voted"], poll["counts"]), (1, [0, 1]))
        self.assertEqual(self.vote(self.ana, 0).json()["poll"]["counts"], [1, 0])  # trocou o voto
        self.assertEqual(self.create().json()["code"], "has_votes")
        # Virou o mês: o resultado sai no #novidades, uma vez
        SupporterPoll.objects.update(month=date(2020, 1, 1))
        self.assertEqual(discord_posts.poll_results(), 1)
        self.assertEqual(discord_posts.poll_results(), 0)
        [body] = self.fake.in_channel("novidades")
        self.assertIn("Skins de dado: 1 voto (100%)", body["embeds"][0]["description"])
        self.assertIn("janeiro de 2020", body["embeds"][0]["title"])


@override_settings(DISCORD_BOT_TOKEN="tok", DISCORD_GUILD_ID="g1")
class ChangelogCreditTests(TestCase):
    def test_idea_credit_in_discord_post(self):
        fake = FakeDiscord()
        with mock.patch.object(discord_api, "call", fake):
            old = [{"date": "2026-12-01", "tag": "site", "pt": "Antigo", "en": "Old"}]
            discord_posts.sync_changelog(old)
            discord_posts.sync_changelog(old + [{"date": "2026-12-12", "tag": "site", "pt": "Banner", "en": "Banner",
                                                 "by": "ana"}])
        [body] = fake.in_channel("novidades")
        self.assertIn("ideia de **ana**", body["embeds"][0]["description"])
