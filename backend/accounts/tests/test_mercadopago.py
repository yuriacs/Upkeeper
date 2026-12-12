import hashlib
import hmac
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.authtoken.models import Token

from accounts import mercadopago, supporter
from accounts.models import PixCharge, Supporter

User = get_user_model()


class FakeMP:
    """API do Mercado Pago de mentira: cria Pix e devolve o pagamento com o status escolhido."""

    def __init__(self):
        self.payments = {}
        self.created = []

    def __call__(self, method, path, body=None, idempotency=None):
        if method == "POST" and path == "/v1/payments":
            assert idempotency
            pid = str(9000 + len(self.payments))
            self.created.append(body)
            self.payments[pid] = {"id": int(pid), "status": "pending", "external_reference": body["external_reference"],
                                  "transaction_amount": body["transaction_amount"]}
            return 201, {"id": int(pid), "status": "pending", "point_of_interaction": {"transaction_data": {
                "qr_code": f"000201pix{pid}", "qr_code_base64": "aGVsbG8="}}}
        if method == "GET" and path.startswith("/v1/payments/"):
            pay = self.payments.get(path.rsplit("/", 1)[1])
            return (200, pay) if pay else (404, {})
        return 404, {}


@override_settings(MERCADOPAGO_ACCESS_TOKEN="TEST-tok", MERCADOPAGO_WEBHOOK_SECRET="",
                   PUBLIC_API_BASE="https://api.example.com", FRONTEND_URL="https://www.upkeeper.online")
class MercadoPagoPixTests(TestCase):
    def setUp(self):
        cache.clear()
        self.mp = FakeMP()
        patcher = mock.patch.object(mercadopago, "_call", self.mp)
        patcher.start()
        self.addCleanup(patcher.stop)
        alert = mock.patch("accounts.discord_posts.alert")
        self.alert = alert.start()
        self.addCleanup(alert.stop)
        self.ana = User.objects.create_user("ana", password="x" * 12)
        self.bia = User.objects.create_user("bia", password="x" * 12)
        self.auth = {"HTTP_AUTHORIZATION": f"Token {Token.objects.create(user=self.ana)}"}

    def create(self, cents=1000, gift=""):
        return self.client.post("/api/auth/me/donation/pix/", {"amount_cents": cents, "gift": gift},
                                content_type="application/json", **self.auth)

    def webhook(self, pid, **headers):
        return self.client.post(f"/api/mercadopago/webhook/?data.id={pid}&type=payment",
                                {"type": "payment", "action": "payment.updated", "data": {"id": pid}},
                                content_type="application/json", **headers)

    def test_creates_pix_without_personal_email(self):
        res = self.create()
        self.assertEqual(res.status_code, 201)
        body = self.mp.created[0]
        self.assertEqual((body["transaction_amount"], body["payment_method_id"]), (10.0, "pix"))
        self.assertTrue(body["payer"]["email"].endswith("@upkeeper.online"))
        self.assertEqual(body["notification_url"], "https://api.example.com/api/mercadopago/webhook/")
        self.assertEqual(res.json()["qr_code"], "000201pix9000")
        self.assertEqual(PixCharge.objects.get().mp_id, "9000")

    def test_amount_limits_and_open_charges(self):
        self.assertEqual(self.create(400).json()["code"], "amount")
        self.assertEqual(self.create(100_001).json()["code"], "amount")
        for _ in range(mercadopago.OPEN_PER_USER):
            self.assertEqual(self.create().status_code, 201)
        self.assertEqual(self.create().json()["code"], "too_many")

    def test_webhook_activates_once_after_checking_the_api(self):
        self.create(2000)
        self.assertEqual(self.webhook("9000").status_code, 200)  # ainda pendente: nada
        self.assertFalse(supporter.is_active(self.ana))
        self.mp.payments["9000"]["status"] = "approved"
        self.webhook("9000")
        self.webhook("9000")  # aviso repetido não ativa de novo
        row = Supporter.objects.get(user=self.ana)
        self.assertEqual((row.times, row.total_cents), (1, 2000))
        self.assertFalse(PixCharge.objects.exists())
        self.alert.assert_called_once()

    def test_unknown_or_tampered_payment_does_nothing(self):
        self.create(1000)
        self.mp.payments["9000"].update(status="approved", transaction_amount=1.0)  # valor diferente
        self.webhook("9000")
        self.webhook("123")  # não existe no Mercado Pago
        self.assertFalse(Supporter.objects.exists())

    def test_gift_goes_to_friend_and_amount_to_payer(self):
        res = self.create(1500, gift="bia")
        self.assertEqual(res.json()["gift"], "bia")
        self.mp.payments["9000"]["status"] = "approved"
        self.webhook("9000")
        self.assertTrue(supporter.is_active(self.bia))
        self.assertFalse(supporter.is_active(self.ana))
        self.assertEqual(Supporter.objects.get(user=self.ana).total_cents, 1500)

    def test_status_polling_settles_without_webhook(self):
        pk = self.create().json()["id"]
        url = f"/api/auth/me/donation/pix/{pk}/"
        self.assertEqual(self.client.get(url, **self.auth).json()["status"], "pending")
        self.mp.payments["9000"]["status"] = "approved"
        cache.clear()
        self.assertEqual(self.client.get(url, **self.auth).json()["status"], "approved")
        self.assertTrue(supporter.is_active(self.ana))
        self.assertEqual(self.client.get(url, **self.auth).json()["status"], "done")

    def test_rejected_payment_closes_charge(self):
        self.create()
        self.mp.payments["9000"]["status"] = "cancelled"
        self.webhook("9000")
        self.assertFalse(PixCharge.objects.exists())

    @override_settings(MERCADOPAGO_WEBHOOK_SECRET="segredo")
    def test_webhook_signature(self):
        self.create()
        self.mp.payments["9000"]["status"] = "approved"
        self.assertEqual(self.webhook("9000").status_code, 401)
        self.assertEqual(self.webhook("9000", HTTP_X_SIGNATURE="ts=1,v1=abc", HTTP_X_REQUEST_ID="r1").status_code, 401)
        sig = hmac.new(b"segredo", b"id:9000;request-id:r1;ts:1;", hashlib.sha256).hexdigest()
        self.assertEqual(self.webhook("9000", HTTP_X_SIGNATURE=f"ts=1,v1={sig}", HTTP_X_REQUEST_ID="r1").status_code, 200)
        self.assertTrue(supporter.is_active(self.ana))

    def test_legacy_topic_notification_without_signature(self):
        self.create()
        self.mp.payments["9000"]["status"] = "approved"
        res = self.client.post("/api/mercadopago/webhook/?id=9000&topic=payment")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(supporter.is_active(self.ana))

    def test_paid_after_expiry_still_activates(self):
        from datetime import timedelta

        from django.utils import timezone

        pk = self.create().json()["id"]
        PixCharge.objects.update(expires_at=timezone.now() - timedelta(minutes=30))
        self.mp.payments["9000"]["status"] = "approved"
        self.assertEqual(self.client.get(f"/api/auth/me/donation/pix/{pk}/", **self.auth).json()["status"], "approved")

    @override_settings(MERCADOPAGO_WEBHOOK_SECRET="segredo")
    def test_legacy_topic_with_secret_still_checks_api(self):
        self.create()
        self.mp.payments["9000"]["status"] = "approved"
        self.assertEqual(self.client.post("/api/mercadopago/webhook/?id=9000&topic=payment").status_code, 200)
        self.assertTrue(supporter.is_active(self.ana))

    def test_user_search_for_gift(self):
        User.objects.create_user("bianca", password="x" * 12)
        User.objects.create_user("bob", password="x" * 12, is_active=False)
        url = "/api/auth/users/search/?q="
        self.assertEqual(self.client.get(url + "b", **self.auth).json()["results"], [])  # 2 letras no mínimo
        names = [r["username"] for r in self.client.get(url + "BI", **self.auth).json()["results"]]
        self.assertEqual(names, ["bia", "bianca"])  # sem inativos, o mais curto primeiro
        self.assertEqual(self.client.get(url + "an", **self.auth).json()["results"], [])  # não acha a própria conta (ana)
        self.assertEqual(self.client.get(url + "bi").status_code, 401)

    def test_providers_flag(self):
        self.assertTrue(self.client.get("/api/auth/oauth/providers/").json()["pix_auto"])


class TokenTests(TestCase):
    def test_token_is_cleaned_and_shape_hides_it(self):
        with override_settings(MERCADOPAGO_ACCESS_TOKEN='  "Bearer APP_USR-123-456-abc-789"\n'):
            self.assertEqual(mercadopago.token(), "APP_USR-123-456-abc-789")
            self.assertNotIn("abc", mercadopago.token_shape())
        with override_settings(MERCADOPAGO_ACCESS_TOKEN="APP_USR-1b2c3d4e-0000-4111-8222-123456789abc"):
            self.assertIn("Public Key", mercadopago.token_shape())
