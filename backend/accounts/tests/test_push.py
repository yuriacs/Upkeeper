from unittest import mock

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.authtoken.models import Token

from accounts import push
from accounts.models import PushDevice

User = get_user_model()
TOKEN_A = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]"
TOKEN_B = "ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]"


@override_settings(PUSH_ENABLED=True, PUSH_SYNC=True)
class PushTests(TestCase):
    """Celular guardado pelo app; avisos de amizade vão para a Expo só com nome de usuário e a tela."""

    def setUp(self):
        self.ana = User.objects.create_user("ana", "", "x")
        self.beto = User.objects.create_user("beto", "", "x")

    def call(self, user, method, path, body=None):
        token = Token.objects.get_or_create(user=user)[0].key
        fn = getattr(self.client, method)
        return fn(f"/api/auth/{path}", body or {}, content_type="application/json", HTTP_AUTHORIZATION=f"Token {token}")

    def test_register_move_and_remove_device(self):
        self.assertEqual(self.call(self.ana, "post", "me/push/", {"token": "nope"}).status_code, 400)
        self.assertEqual(self.call(self.ana, "post", "me/push/", {"token": TOKEN_A, "lang": "en"}).status_code, 200)
        self.assertEqual(PushDevice.objects.get(token=TOKEN_A).lang, "en")
        # Mesmo celular, outra conta: passa para ela
        self.call(self.beto, "post", "me/push/", {"token": TOKEN_A})
        self.assertEqual(PushDevice.objects.get(token=TOKEN_A).user, self.beto)
        self.call(self.ana, "delete", "me/push/", {"token": TOKEN_A})  # não é dela: nada muda
        self.assertTrue(PushDevice.objects.filter(token=TOKEN_A).exists())
        self.assertEqual(self.call(self.beto, "delete", "me/push/", {"token": TOKEN_A}).status_code, 204)
        self.assertFalse(PushDevice.objects.exists())

    def test_friend_request_sends_and_drops_uninstalled(self):
        PushDevice.objects.create(user=self.beto, token=TOKEN_A, lang="pt")
        PushDevice.objects.create(user=self.beto, token=TOKEN_B, lang="en")
        sent = []

        def fake_post(batch):
            sent.extend(batch)
            return [{"status": "ok"}, {"status": "error", "details": {"error": "DeviceNotRegistered"}}]

        with mock.patch.object(push, "_post", side_effect=fake_post), self.captureOnCommitCallbacks(execute=True):
            res = self.call(self.ana, "post", "friends/", {"username": "beto"})
        self.assertEqual(res.status_code, 201)
        self.assertEqual(len(sent), 2)
        bodies = {m["to"]: m for m in sent}
        self.assertEqual(bodies[TOKEN_A]["title"], "Novo pedido de amizade")
        self.assertIn("ana", bodies[TOKEN_B]["body"])
        self.assertEqual(bodies[TOKEN_A]["data"], {"url": "/friends"})
        self.assertEqual(list(PushDevice.objects.values_list("token", flat=True)), [TOKEN_A])

    def test_no_devices_no_call(self):
        with mock.patch.object(push, "_post") as post, self.captureOnCommitCallbacks(execute=True):
            self.call(self.ana, "post", "friends/", {"username": "beto"})
        post.assert_not_called()

    def test_network_error_is_swallowed(self):
        PushDevice.objects.create(user=self.beto, token=TOKEN_A)
        with mock.patch.object(push, "_post", side_effect=TimeoutError), self.captureOnCommitCallbacks(execute=True):
            res = self.call(self.ana, "post", "friends/", {"username": "beto"})
        self.assertEqual(res.status_code, 201)
        self.assertTrue(PushDevice.objects.exists())
