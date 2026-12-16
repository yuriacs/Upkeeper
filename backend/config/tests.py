from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from .throttles import GeneralThrottle, TournamentThrottle, WebhookThrottle


class GeneralThrottleTests(TestCase):
    def setUp(self):
        cache.clear()

    def limit(self, throttle, **rates):
        patcher = mock.patch.object(throttle, "THROTTLE_RATES", rates)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_by_account_and_by_ip(self):
        self.limit(GeneralThrottle, general="2/min", general_ip="3/min")
        api, user = APIClient(), get_user_model().objects.create_user("ana", password="x")
        self.assertEqual([api.get("/api/editions/").status_code for _ in range(4)], [200, 200, 200, 429])
        self.assertEqual(api.get("/api/editions/", HTTP_X_FORWARDED_FOR="9.9.9.9").status_code, 200)
        api.force_authenticate(user)
        self.assertEqual([api.get("/api/editions/").status_code for _ in range(3)], [200, 200, 429])
        self.assertEqual(api.get("/api/health/").status_code, 200)  # o host de deploy consulta sem parar

    def test_reads_of_a_view_with_its_own_limit_use_the_general_one(self):
        self.limit(GeneralThrottle, general="1/min", general_ip="1/min")
        self.limit(TournamentThrottle, tournament="1/hour")
        api = APIClient()
        self.assertEqual(api.get("/api/tournaments/").status_code, 200)
        res = api.get("/api/tournaments/")
        self.assertEqual(res.status_code, 429)
        self.assertTrue(int(res["Retry-After"]) > 0)
        self.assertEqual(api.post("/api/tournaments/", {}, format="json").status_code, 401)  # conta à parte
        self.assertEqual(api.post("/api/tournaments/", {}, format="json").status_code, 429)

    def test_empty_rate_turns_it_off(self):
        self.limit(GeneralThrottle, general=None, general_ip=None)
        self.assertEqual({self.client.get("/api/editions/").status_code for _ in range(5)}, {200})

    def test_webhook_has_only_its_own_limit(self):
        self.limit(GeneralThrottle, general="1/min", general_ip="1/min")
        self.limit(WebhookThrottle, webhook="3/min")
        url = "/api/mercadopago/webhook/?type=other"
        self.assertEqual([self.client.post(url).status_code for _ in range(4)], [200, 200, 200, 429])
