"""
Doação por Pix pelo Mercado Pago, sem conferência manual.

1. A pessoa escolhe o valor em /support: `create_charge` pede ao Mercado Pago um Pix só daquela doação
   (QR Code e "copia e cola") e guarda um PixCharge com a conta (e o presenteado, se for presente).
2. Quando o Pix é pago, o Mercado Pago chama /api/mercadopago/webhook/. O aviso só diz o id do
   pagamento: `settle` busca o pagamento direto na API do Mercado Pago (com o nosso token) e só
   ativa se estiver aprovado, com o mesmo valor e a mesma referência. Um aviso forjado não ativa nada.
3. Se o aviso não chegar, a tela da doação pergunta de tempos em tempos (`check`), que faz a mesma
   conferência. O PixCharge some ao ativar, ao ser recusado ou ao vencer: não sobra nada do pagamento.

O Mercado Pago exige um e-mail do pagador: vai um endereço do próprio site por doação
(`apoio-<n>@upkeeper.online`), nunca o e-mail da pessoa. O nome e o CPF de quem paga ficam só no
Mercado Pago (o banco manda para ele no Pix); o site não pede nem recebe.
"""

import hashlib
import hmac
import json
import logging
import uuid
from datetime import timedelta
from urllib import error, request

from django.conf import settings
from django.db import transaction
from django.utils import timezone

log = logging.getLogger(__name__)

API = "https://api.mercadopago.com"
MIN_CENTS, MAX_CENTS = 500, 100_000  # de R$ 5 a R$ 1.000
EXPIRES = timedelta(minutes=60)  # o QR vale 1 hora
OPEN_PER_USER = 5  # Pix ainda não pagos por conta (evita encher o Mercado Pago de cobranças)


class PixError(Exception):
    """Código curto para a tela: amount, too_many, unavailable."""


def enabled() -> bool:
    return bool(token())


def token() -> str:
    """O Access Token como foi colado no Render, sem espaços, aspas ou um "Bearer" na frente."""
    raw = settings.MERCADOPAGO_ACCESS_TOKEN.strip().strip("\"'").strip()
    return raw[7:].strip() if raw.lower().startswith("bearer ") else raw


def token_shape() -> str:
    """Para o log, sem mostrar o token: o começo e o formato (Access Token ou Public Key)."""
    import re

    value = token()
    if re.fullmatch(r"(APP_USR|TEST)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", value):
        return "parece a Public Key, não o Access Token"
    return f"começa com {value[:8]!r}, {len(value)} caracteres"


def _call(method: str, path: str, body: dict | None = None, idempotency: str | None = None) -> tuple[int, dict]:
    headers = {"Authorization": f"Bearer {token()}", "Content-Type": "application/json"}
    if idempotency:
        headers["X-Idempotency-Key"] = idempotency
    data = json.dumps(body).encode() if body is not None else None
    req = request.Request(API + path, data=data, method=method, headers=headers)
    try:
        with request.urlopen(req, timeout=15) as resp:
            return resp.status, json.loads(resp.read() or b"{}")
    except error.HTTPError as exc:
        try:
            payload = json.loads(exc.read() or b"{}")
        except ValueError:
            payload = {}
        return exc.code, payload
    except (error.URLError, TimeoutError, OSError) as exc:
        log.warning("mercadopago: %s %s falhou: %s", method, path, exc)
        return 0, {}


def reference(charge) -> str:
    return f"upk-{charge.pk}"


def purge() -> None:
    """Apaga cobranças vencidas há mais de um dia (o Pix delas já não pode ser pago)."""
    from .models import PixCharge

    PixCharge.objects.filter(expires_at__lt=timezone.now() - timedelta(days=1)).delete()


def create_charge(user, amount_cents: int, gift_to=None) -> dict:
    """Pede o Pix ao Mercado Pago. Devolve o que a tela mostra (QR, copia e cola, validade)."""
    from .models import PixCharge

    if not enabled():
        raise PixError("unavailable")
    if not MIN_CENTS <= amount_cents <= MAX_CENTS:
        raise PixError("amount")
    purge()
    now = timezone.now()
    if PixCharge.objects.filter(user=user, expires_at__gt=now).count() >= OPEN_PER_USER:
        raise PixError("too_many")
    charge = PixCharge.objects.create(
        user=user, gift_to=gift_to if gift_to is not None and gift_to.pk != user.pk else None,
        amount_cents=amount_cents, expires_at=now + EXPIRES,
    )
    site = settings.FRONTEND_URL.split("//", 1)[-1].split("/", 1)[0].removeprefix("www.")
    body = {
        "transaction_amount": amount_cents / 100,
        "payment_method_id": "pix",
        "description": "Apoio ao Upkeeper",
        "external_reference": reference(charge),
        "date_of_expiration": charge.expires_at.isoformat(timespec="milliseconds"),
        "payer": {"email": f"apoio-{charge.pk}@{site or 'upkeeper.online'}"},
    }
    if settings.PUBLIC_API_BASE.startswith("https://"):
        body["notification_url"] = f"{settings.PUBLIC_API_BASE}/api/mercadopago/webhook/"
    status, data = _call("POST", "/v1/payments", body, idempotency=str(uuid.uuid4()))
    pix = (data.get("point_of_interaction") or {}).get("transaction_data") or {}
    if status not in (200, 201) or not pix.get("qr_code"):
        log.error("mercadopago: Pix não criado (HTTP %s): %s%s", status, data.get("message") or data.get("error"),
                  f" (token: {token_shape()})" if status == 401 else "")
        charge.delete()
        raise PixError("unavailable")
    charge.mp_id = str(data["id"])
    charge.save(update_fields=["mp_id"])
    return {
        "id": charge.pk,
        "amount_cents": amount_cents,
        "qr_code": pix["qr_code"],
        "qr_code_base64": pix.get("qr_code_base64") or "",
        "expires_at": charge.expires_at.isoformat(),
        "gift": charge.gift_to.username if charge.gift_to_id else None,
    }


def settle(mp_id: str) -> str:
    """
    Confere um pagamento no Mercado Pago e age: "approved" (apoio ativado agora), "pending",
    "closed" (recusado, cancelado ou vencido: a cobrança some) ou "unknown" (não é nosso / já tratado).
    """
    from . import supporter
    from .models import PixCharge

    status, pay = _call("GET", f"/v1/payments/{mp_id}")
    if status != 200:
        return "unknown"
    ref = str(pay.get("external_reference") or "")
    if not ref.startswith("upk-") or not ref[4:].isdigit():
        return "unknown"
    state = pay.get("status")
    with transaction.atomic():
        charge = (
            # of=("self",): o Postgres não trava o lado opcional do JOIN (gift_to pode ser nulo)
            PixCharge.objects.select_for_update(of=("self",)).select_related("user", "gift_to")
            .filter(pk=int(ref[4:]), mp_id=str(mp_id)).first()
        )
        if charge is None:
            return "unknown"
        if state in ("rejected", "cancelled", "refunded", "charged_back"):
            charge.delete()
            return "closed"
        if state != "approved":
            return "pending"
        paid = round(float(pay.get("transaction_amount") or 0) * 100)
        if paid != charge.amount_cents:
            log.error("mercadopago: valor diferente no pagamento %s (%s != %s)", mp_id, paid, charge.amount_cents)
            return "unknown"
        if charge.gift_to_id:
            supporter.grant(charge.gift_to)
            supporter.credit(charge.user, charge.amount_cents)
        else:
            supporter.grant(charge.user, amount_cents=charge.amount_cents)
        amount = charge.amount_cents
        charge.delete()
    try:
        from . import discord_posts

        discord_posts.alert("💛 Doação por Pix", f"Chegou uma doação de R$ {amount / 100:.2f}".replace(".", ",")
                            + ". O apoio já foi ativado sozinho.")
    except Exception:
        log.warning("discord: falha no aviso de doação", exc_info=True)
    return "approved"


def check(charge) -> str:
    """A tela pergunta: ainda esperando, pago ou vencido? Confere no Mercado Pago no máximo a cada 8 s."""
    from django.core.cache import cache

    expired = charge.expires_at < timezone.now() - timedelta(minutes=5)
    if not charge.mp_id or not cache.add(f"mp:check:{charge.pk}", 1, 8):
        return "expired" if expired else "pending"
    result = settle(charge.mp_id)  # mesmo vencido: um Pix pago no último minuto ainda ativa
    if result == "approved":
        return "approved"
    return "expired" if expired or result == "closed" else "pending"


def valid_signature(header: str, request_id: str, data_id: str) -> bool:
    """
    Assinatura do aviso (cabeçalho x-signature: "ts=...,v1=..."): HMAC-SHA256, com a chave secreta
    do webhook, de "id:<data.id>;request-id:<x-request-id>;ts:<ts>;". Sem chave configurada, aceita
    (a conferência no Mercado Pago em `settle` é o que garante o pagamento de verdade).
    """
    secret = settings.MERCADOPAGO_WEBHOOK_SECRET
    if not secret:
        return True
    parts = dict(p.strip().split("=", 1) for p in (header or "").split(",") if "=" in p)
    ts, v1 = parts.get("ts"), parts.get("v1")
    if not ts or not v1:
        return False
    manifest = f"id:{data_id.lower()};request-id:{request_id};ts:{ts};"
    expected = hmac.new(secret.encode(), manifest.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, v1)
