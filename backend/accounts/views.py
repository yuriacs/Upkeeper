from datetime import timedelta

from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.models import update_last_login
from django.conf import settings
from django.core.cache import cache, caches
from django.utils import timezone
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from config.throttles import (
    AccountThrottle,
    AuthThrottle,
    AvatarThrottle,
    ExportThrottle,
    FriendThrottle,
    ReportThrottle,
    WebhookThrottle,
)

from decks.serializers import MyDrawSerializer
from decks.services.draw import reset_user_history
from decks.services.stats import user_stats
from decks.views import my_draws_queryset

from django.contrib.auth.tokens import default_token_generator
from django.db import IntegrityError, transaction
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from django.utils.translation import gettext as _

from . import discord_api, oauth, privacy
from .mail import send_reset
from .models import DonationClaim, PrivateProfile
from .serializers import (
    USERNAME_COOLDOWN,
    UsernameUpdateSerializer,
    EmailUpdateSerializer,
    ForgotSerializer,
    LoginSerializer,
    PreloginSerializer,
    RegisterSerializer,
    ResetCheckSerializer,
    ResetSerializer,
    UserSerializer,
    VaultReplaceSerializer,
    VaultUpdateSerializer,
    email_taken,
    profile_of,
    save_vault,
    vault_payload,
)
from .services import delete_account, export_account

User = get_user_model()


def _auth_response(user, status_code=status.HTTP_200_OK):
    if not user.is_active:  # suspensa pelo admin (também vale para o login pelo Google/Discord)
        return Response({"detail": _("This account has been suspended.")}, status=status.HTTP_403_FORBIDDEN)
    update_last_login(None, user)
    token, _ = Token.objects.get_or_create(user=user)
    return Response({"token": token.key, "user": UserSerializer(user).data}, status=status_code)


@api_view(["POST"])
@throttle_classes([AuthThrottle])
def register(request):
    ser = RegisterSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    user = ser.save()
    return _auth_response(user, status.HTTP_201_CREATED)


def _failures_key(username: str) -> str:
    return f"login-failures:{username.lower()[:150]}"


def find_user(login_value: str):
    """Conta pelo nome de usuário ou pela impressão digital do e-mail (se tiver "@")."""
    login_value = login_value.strip()
    if "@" in login_value:
        profile = (
            PrivateProfile.objects.select_related("user")
            .filter(email_digest=privacy.email_digest(login_value))
            .first()
        )
        return profile.user if profile else None
    return User.objects.filter(username__iexact=login_value).first()


@api_view(["POST"])
@throttle_classes([AuthThrottle])
def prelogin(request):
    """
    Antes do login, o navegador pergunta o salt da conta para derivar a chave da senha.
    Conta que não existe recebe um salt falso (sempre o mesmo): não revela quem tem conta.
    "legacy": conta antiga que ainda manda a senha uma última vez para passar para o modo novo.
    """
    ser = PreloginSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    login_value = ser.validated_data["login"]
    user = find_user(login_value)
    profile = profile_of(user) if user else None
    if user and user.has_usable_password() and profile.auth_scheme == PrivateProfile.Scheme.LEGACY:
        return Response({"scheme": "legacy", "salt": None, "iterations": privacy.KDF_ITERATIONS})
    if profile and profile.kdf_salt:
        return Response({"scheme": "derived", "salt": profile.kdf_salt, "iterations": profile.kdf_iterations})
    return Response({"scheme": "derived", "salt": privacy.fake_salt(login_value), "iterations": privacy.KDF_ITERATIONS})


@api_view(["POST"])
@throttle_classes([AuthThrottle])
def login(request):
    ser = LoginSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    data = ser.validated_data
    login_value = data["login"].strip()
    match = find_user(login_value)
    username = match.username if match else login_value
    # Senhas erradas demais nesta conta (de qualquer IP): login dela bloqueado por um tempo
    key = _failures_key(username)
    limits = caches["limits"]
    if limits.get(key, 0) >= settings.LOGIN_MAX_FAILURES:
        return Response(
            {"detail": _("Too many wrong passwords for this account. Try again in a few minutes.")},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )
    secret = data.get("auth_key") or data.get("password")
    user = authenticate(request, username=username, password=secret)
    if user is None and match is not None and not match.is_active and match.check_password(secret or ""):
        return Response({"detail": _("This account has been suspended.")}, status=status.HTTP_403_FORBIDDEN)
    if user is None:
        try:
            limits.incr(key)
        except ValueError:
            limits.set(key, 1, settings.LOGIN_LOCK_MINUTES * 60)
        return Response({"detail": _("Wrong username or password.")}, status=status.HTTP_400_BAD_REQUEST)
    limits.delete(key)
    profile = profile_of(user)
    upgrade = data.get("upgrade")
    if upgrade and profile.auth_scheme == PrivateProfile.Scheme.LEGACY and data.get("password"):
        # Última vez que esta senha passou pelo servidor: daqui em diante só a chave derivada
        user.set_password(upgrade["auth_key"])
        user.save(update_fields=["password"])
        profile.auth_scheme = PrivateProfile.Scheme.DERIVED
        profile.kdf_salt = upgrade["salt"]
        profile.kdf_iterations = privacy.KDF_ITERATIONS
        # O cofre antigo (se houver) estava trancado com a senha: o navegador cria um novo
        profile.key_by_secret = profile.key_by_recovery = profile.vault = ""
        profile.save()
    return _auth_response(user)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout(request):
    Token.objects.filter(user=request.user).delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["GET", "DELETE"])
@permission_classes([IsAuthenticated])
@throttle_classes([AccountThrottle])
def me(request):
    """
    GET: dados da conta. DELETE {"password"}: exclui a conta e os dados pessoais (LGPD). Conta sem
    senha (criada pelo Google/Discord) confirma digitando o nome de usuário: {"confirm"}.
    """
    if request.method == "DELETE":
        user = request.user
        if user.has_usable_password():
            # Conta nova manda a chave derivada da senha; conta antiga, a senha
            password = request.data.get("auth_key") or request.data.get("password")
            if not isinstance(password, str) or not user.check_password(password):
                return Response({"detail": _("Wrong password.")}, status=status.HTTP_400_BAD_REQUEST)
        else:
            confirm = request.data.get("confirm")
            if not isinstance(confirm, str) or confirm.strip().lower() != user.username.lower():
                return Response(
                    {"detail": _("Type your username to confirm.")}, status=status.HTTP_400_BAD_REQUEST
                )
        delete_account(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)
    # O site chama esta rota ao abrir: conta como "último acesso" (no máximo 1 gravação por hora),
    # já que com o login salvo a pessoa quase nunca digita a senha de novo
    last = request.user.last_login
    if last is None or timezone.now() - last > timedelta(hours=1):
        update_last_login(None, request.user)
    return Response(UserSerializer(request.user).data)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
@throttle_classes([ExportThrottle])
def export_data(request):
    """Todos os dados pessoais da conta em JSON (direito de acesso da LGPD)."""
    response = Response(export_account(request.user))
    response["Content-Disposition"] = f'attachment; filename="upkeeper-{request.user.username}.json"'
    return response


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def reset_history(request):
    cleared = reset_user_history(request.user)
    return Response({"cleared": cleared})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def my_stats(request):
    return Response(user_stats(request.user))


class MyDrawsPagination(PageNumberPagination):
    page_size = 20


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def my_draws(request):
    """
    Histórico do jogador, do mais recente ao mais antigo: cada sorteio em que ele estava e cada
    partida terminada numa mesa aberta sem sorteio (mode "table", sem código de sorteio).
    """
    from django.db.models import Prefetch

    from decks.serializers import DrawEntrySerializer
    from tables.models import TableResultEntry

    user = request.user
    loaded = "deck__edition", "deck__face_commander", "user_deck__owner", "user_deck__face_commander"
    tables = TableResultEntry.objects.filter(player=user).select_related("result", *loaded).prefetch_related(
        Prefetch("result__entries", queryset=TableResultEntry.objects.select_related("player", *loaded))
    )
    items = [(e.draw.created_at, "draw", e) for e in my_draws_queryset(user)]
    items += [(e.result.finished_at, "table", e) for e in tables]
    items.sort(key=lambda x: x[0], reverse=True)
    paginator = MyDrawsPagination()
    page = paginator.paginate_queryset(items, request)
    deck_of = DrawEntrySerializer().get_deck

    def table_item(entry):
        others = [o for o in entry.result.entries.all() if o.pk != entry.pk]
        winners = [o for o in entry.result.entries.all() if o.won]
        winner = winners[0] if winners else None
        name = lambda e: e.player.username if e.player else "—"  # noqa: E731 — conta excluída
        return {
            "code": f"t{entry.result_id}",
            "mode": "table",
            "created_at": entry.result.finished_at.isoformat(),
            "position": 0,
            "player_name": user.username,
            "deck": deck_of(entry),
            "result": "won" if entry.won else "lost",
            "winner": " & ".join(name(w) for w in winners) if winner else None,
            # Colocação (quem desistiu fica na posição em que saiu; null: não se sabe) e se foi em duplas
            "place": entry.place,
            "teams": entry.result.teams,
            "opponents": [
                {"position": 0, "player_name": name(o), "deck": deck_of(o), "owner": None, "rerolled_from": ""}
                for o in others
            ],
        }

    data = [MyDrawSerializer(e).data if kind == "draw" else table_item(e) for _, kind, e in page]
    return paginator.get_paginated_response(data)


# ---- login com Google e Discord (accounts/oauth.py) ---------------------------------------


def _oauth_error(code: str):
    return Response({"detail": code, "code": code}, status=status.HTTP_400_BAD_REQUEST)


@api_view(["GET"])
def oauth_providers(request):
    """Serviços de login configurados no servidor (os botões só aparecem para estes)."""
    return Response({
        "providers": oauth.enabled(),
        "password_reset": settings.PASSWORD_RESET_ENABLED,
        "discord_invite": settings.DISCORD_INVITE_URL,
        "discord_posts": discord_api.enabled(),  # botões "Chamar no Discord" e "Postar no Discord"
        "pix_auto": bool(settings.MERCADOPAGO_ACCESS_TOKEN),  # Pix do Mercado Pago com ativação automática
    })


@api_view(["POST"])
@throttle_classes([AuthThrottle])
def oauth_start(request, provider):
    """
    {"mode": "login" | "connect" | "app"} → {"url", "nonce"}. Ligar a uma conta exige estar logado.
    "app": login pelo app Android; a página de volta do site devolve o code ao app (upkeeper://oauth),
    que completa com o nonce que só ele tem.
    """
    asked = request.data.get("mode")
    mode = asked if asked in ("connect", "app") else "login"
    if mode == "connect" and not request.user.is_authenticated:
        return Response(status=status.HTTP_401_UNAUTHORIZED)
    try:
        return Response(oauth.start(provider, mode, request.user.pk if mode == "connect" else None))
    except oauth.OAuthError as err:
        return _oauth_error(err.code)


@api_view(["POST"])
@throttle_classes([AuthThrottle])
def oauth_complete(request, provider):
    """{"code", "state", "nonce"} da volta do serviço → token (login) ou a conta atualizada (ligar)."""
    code, state = request.data.get("code"), request.data.get("state")
    if not isinstance(code, str) or not isinstance(state, str) or not code:
        return _oauth_error("invalid_state")
    try:
        data = oauth.read_state(provider, state, request.data.get("nonce"))
        if data["m"] == "connect":
            # Só a mesma conta que pediu para ligar (o state leva o id dela)
            if not request.user.is_authenticated or request.user.pk != data["u"]:
                return _oauth_error("invalid_state")
            oauth.connect_user(provider, oauth.fetch_profile(provider, code), request.user)
            return Response({"connected": provider, "user": UserSerializer(request.user).data})
        user, created = oauth.login_user(provider, oauth.fetch_profile(provider, code))
    except oauth.OAuthError as err:
        return _oauth_error(err.code)
    return _auth_response(user, status.HTTP_201_CREATED if created else status.HTTP_200_OK)


# ---- e-mail e cofre (accounts/privacy.py) ---------------------------------------------------


@api_view(["PUT"])
@permission_classes([IsAuthenticated])
@throttle_classes([AccountThrottle])
def me_username(request):
    """
    Troca o nome de usuário (o nick que todos veem; também serve para entrar). Amigos, rankings e
    decks seguem a conta; partidas já registradas guardam o nome de quando foram jogadas. Uma troca
    a cada USERNAME_COOLDOWN; só mudar maiúsculas e minúsculas não conta.
    """
    ser = UsernameUpdateSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    name = ser.validated_data["username"]
    user = request.user
    if name == user.username:
        return Response(UserSerializer(user).data)
    if User.objects.filter(username__iexact=name).exclude(pk=user.pk).exists():
        return Response({"username": [_("This username is already taken.")]}, status=400)
    profile = profile_of(user)
    case_only = name.lower() == user.username.lower()
    if not case_only and profile.username_changed_at and profile.username_changed_at + USERNAME_COOLDOWN > timezone.now():
        return Response({"username": [_("You can change your username once a week.")]}, status=400)
    with transaction.atomic():
        user.username = name
        try:
            user.save(update_fields=["username"])
        except IntegrityError:
            return Response({"username": [_("This username is already taken.")]}, status=400)
        if not case_only:
            profile.username_changed_at = timezone.now()
            profile.save(update_fields=["username_changed_at"])
    return Response(UserSerializer(user).data)


@api_view(["PUT"])
@permission_classes([IsAuthenticated])
@throttle_classes([AccountThrottle])
def me_social(request):
    """PUT {"opt_in": true|false}: deixa (ou não) o nome de usuário aparecer nos posts do Upkeeper nas redes."""
    opt_in = request.data.get("opt_in")
    if not isinstance(opt_in, bool):
        return Response({"opt_in": ["true or false"]}, status=400)
    profile = profile_of(request.user)
    profile.social_opt_in = opt_in
    profile.save(update_fields=["social_opt_in"])
    return Response(UserSerializer(request.user).data)


@api_view(["PUT"])
@permission_classes([IsAuthenticated])
@throttle_classes([AccountThrottle])
def me_discord_dm(request):
    """PUT {"on": true|false}: avisos por mensagem direta no Discord (precisa do Discord ligado)."""
    from .models import SocialAccount

    on = request.data.get("on")
    if not isinstance(on, bool):
        return Response({"on": ["true or false"]}, status=400)
    if on and not SocialAccount.objects.filter(user=request.user, provider=SocialAccount.Provider.DISCORD).exists():
        return Response({"detail": "discord_not_linked", "code": "discord_not_linked"}, status=400)
    profile = profile_of(request.user)
    profile.discord_dm = on
    profile.save(update_fields=["discord_dm"])
    return Response(UserSerializer(request.user).data)


@api_view(["PUT"])
@permission_classes([IsAuthenticated])
@throttle_classes([AccountThrottle])
def me_email(request):
    """
    Troca (ou adiciona) o e-mail da conta: o servidor guarda só a impressão digital. A cópia
    legível o navegador põe no cofre. Serve também para conferir: mandar o mesmo e-mail de novo
    responde "matches": true sem mudar nada.
    """
    ser = EmailUpdateSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    email = ser.validated_data["email"]
    profile = profile_of(request.user)
    digest = privacy.email_digest(email)
    if profile.email_digest == digest:
        return Response({"matches": True, "user": UserSerializer(request.user).data})
    if email_taken(email, exclude_user=request.user):
        return Response({"email": [_("There is already an account with this email.")]}, status=400)
    profile.email_digest = digest
    try:
        profile.save(update_fields=["email_digest"])
    except IntegrityError:
        return Response({"email": [_("There is already an account with this email.")]}, status=400)
    return Response({"matches": False, "user": UserSerializer(request.user).data})


@api_view(["GET", "PUT", "PATCH"])
@permission_classes([IsAuthenticated])
def me_vault(request):
    """
    GET: o cofre como está (cifrado). PATCH {data, version}: perfil editado. PUT {key_by_secret,
    key_by_recovery, data, version, salt?}: cofre novo ou trancado de novo (novo código de
    recuperação). O servidor nunca vê a chave nem o conteúdo.
    """
    with transaction.atomic():
        profile = PrivateProfile.objects.select_for_update().select_related("user").get(user=request.user)
        if request.method == "GET":
            return Response(vault_payload(profile))
        if request.method == "PATCH":
            ser = VaultUpdateSerializer(data=request.data)
            ser.is_valid(raise_exception=True)
            if not profile.has_vault:
                return Response({"detail": _("Create your private profile first.")}, status=409)
            if ser.validated_data["version"] != profile.vault_version:
                return Response({"detail": _("Your profile changed in another tab. Reload and try again.")}, status=409)
            save_vault(
                profile,
                {"key_by_secret": profile.key_by_secret, "key_by_recovery": profile.key_by_recovery,
                 "data": ser.validated_data["data"]},
            )
            return Response(vault_payload(profile))
        ser = VaultReplaceSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        if data["version"] != profile.vault_version:
            return Response({"detail": _("Your profile changed in another tab. Reload and try again.")}, status=409)
        user = request.user
        salt = None
        if not user.has_usable_password():
            salt = data.get("salt")  # senha do cofre: o salt é dele
            if not salt and not profile.kdf_salt:
                return Response({"salt": [_("This field is required.")]}, status=400)
        elif profile.auth_scheme != PrivateProfile.Scheme.DERIVED or not profile.kdf_salt:
            # Conta antiga ainda logada desde antes: precisa entrar de novo para a senha virar chave
            return Response({"detail": _("Sign out and sign in again to turn on your private profile."),
                             "code": "relogin"}, status=409)
        elif not data.get("auth_key") or not user.check_password(data["auth_key"]):
            return Response({"detail": _("Wrong password."), "code": "wrong_password"}, status=400)
        save_vault(profile, data, salt=salt)
        return Response(vault_payload(profile))


# ---- esqueci a senha --------------------------------------------------------------------------


def _reset_user(uid: str, token: str):
    try:
        pk = int(force_str(urlsafe_base64_decode(uid)))
    except (TypeError, ValueError, OverflowError):
        return None
    user = User.objects.filter(pk=pk, is_active=True).first()
    if user is None or not default_token_generator.check_token(user, token):
        return None
    return user


def _invalid_link():
    return Response(
        {"detail": _("This link is invalid or has expired. Ask for a new one."), "code": "invalid_link"},
        status=status.HTTP_400_BAD_REQUEST,
    )


@api_view(["POST"])
@throttle_classes([AuthThrottle])
def password_forgot(request):
    """
    {"email"} → manda o link para esse endereço, se ele for de alguma conta. A resposta é sempre
    a mesma (não revela se o e-mail tem conta). Um e-mail a cada 2 minutos por conta.
    """
    if not settings.PASSWORD_RESET_ENABLED:
        return Response({"detail": _("Password reset is not available right now.")}, status=503)
    ser = ForgotSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    email = ser.validated_data["email"]
    profile = (
        PrivateProfile.objects.select_related("user")
        .filter(email_digest=privacy.email_digest(email), user__is_active=True)
        .first()
    )
    if profile and caches["limits"].add(f"reset-sent:{profile.user_id}", 1, 120):
        send_reset(profile.user, email)
    return Response({"sent": True})


@api_view(["POST"])
@throttle_classes([AuthThrottle])
def password_reset_check(request):
    """O link ainda vale? Devolve o cofre cifrado, para abrir com o código de recuperação."""
    ser = ResetCheckSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    user = _reset_user(ser.validated_data["uid"], ser.validated_data["token"])
    if user is None:
        return _invalid_link()
    profile = profile_of(user)
    return Response({
        "username": user.username,
        "vault": {
            "exists": bool(profile.key_by_recovery),
            "key_by_recovery": profile.key_by_recovery,
            "data": profile.vault,
        },
    })


@api_view(["POST"])
@throttle_classes([AuthThrottle])
def password_reset(request):
    """
    Nova senha: chega a chave derivada dela, o salt novo e o cofre trancado de novo (aberto com o
    código de recuperação) ou um cofre novo e vazio. Desconecta a conta de todos os aparelhos.
    """
    ser = ResetSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    data = ser.validated_data
    with transaction.atomic():
        user = _reset_user(data["uid"], data["token"])
        if user is None:
            return _invalid_link()
        user.set_password(data["auth_key"])
        user.save(update_fields=["password"])  # o link deixa de valer (o token depende da senha)
        profile = PrivateProfile.objects.select_for_update().get(user=user)
        save_vault(profile, data["vault"], salt=data["salt"], scheme=PrivateProfile.Scheme.DERIVED)
        Token.objects.filter(user=user).delete()
    caches["limits"].delete(_failures_key(user.username))
    return Response({"username": user.username})


# ---- foto de perfil (accounts/avatar.py) ---------------------------------------------------------


@api_view(["POST", "DELETE"])
@permission_classes([IsAuthenticated])
@throttle_classes([AvatarThrottle])
def me_avatar(request):
    """POST (multipart, campo "file"): envia ou troca a foto de perfil. DELETE: remove."""
    from pools.services import card_art

    from . import avatar
    from .models import Avatar
    from .moderation import uploads_blocked

    current = Avatar.objects.filter(user=request.user).first()
    if request.method == "DELETE":
        if current:
            avatar.forget(current.key)
            current.delete()
        cache.delete(f"profile:{request.user.pk}")
        return Response({"avatar": None})
    if uploads_blocked(request.user):
        return Response({"detail": "uploads_blocked", "code": "uploads_blocked"}, status=status.HTTP_403_FORBIDDEN)
    upload = request.FILES.get("file")
    if upload is None or upload.size > card_art.MAX_UPLOAD:
        return Response({"detail": "too_big", "code": "too_big"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        data, _, _ = card_art.process(upload.read(), (avatar.SIZE, avatar.SIZE))
    except card_art.BadImage as exc:
        return Response({"detail": str(exc), "code": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    if current:
        avatar.forget(current.key)
        current.delete()  # chave nova: o navegador guarda cada endereço para sempre
    row = Avatar.objects.create(user=request.user, image=data)
    cache.delete(f"profile:{request.user.pk}")
    return Response({"avatar": avatar.url_for(row.key)}, status=status.HTTP_201_CREATED)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([ReportThrottle])
def report_image(request):
    """
    POST {"url"}: denuncia a foto de perfil ou a arte personalizada de outro jogador (vai para a
    fila do painel de admin, accounts/moderation.py). Denunciar de novo a mesma imagem não conta duas vezes.
    """
    from . import moderation
    from .models import ImageReport

    parsed = moderation.parse_url(request.data.get("url"))
    owner = moderation.owner_id(*parsed) if parsed else None
    if owner is None:
        return Response({"detail": "not_found", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
    if owner == request.user.pk:
        return Response({"detail": "own_image", "code": "own_image"}, status=status.HTTP_400_BAD_REQUEST)
    kind, key = parsed
    _, created = ImageReport.objects.get_or_create(
        reporter=request.user, key=key, defaults={"kind": kind, "owner_id": owner}
    )
    if created:
        from . import discord_posts

        discord_posts.report_alert(ImageReport.Kind(kind).label)  # aviso no #mod-log do Discord
    return Response(status=status.HTTP_204_NO_CONTENT)


def avatar_image(request, key):
    """A foto de perfil (pública: aparece para os outros jogadores)."""
    from django.http import Http404, HttpResponse

    from . import avatar

    data = avatar.cached_image(key)
    if data is None:
        raise Http404
    response = HttpResponse(data, content_type="image/webp")
    response["Cache-Control"] = "public, max-age=31536000, immutable"
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Security-Policy"] = "default-src 'none'"
    return response


# ---- apoiadores (accounts/supporter.py) ----------------------------------------------------------


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def me_supporter(request):
    """
    GET: situação de apoiador. PATCH {"sleeve"?, "on_wall"?, "in_credits"?, "foil"?, "frame"?, "title"?}:
    escolhas (guardadas mesmo vencido; foil, moldura e título só aparecem para Fundador com apoio ativo).
    """
    from . import supporter
    from .models import Supporter

    if request.method == "PATCH":
        row = supporter.row_of(request.user)
        if row is None:
            return Response({"detail": "not_supporter", "code": "not_supporter"}, status=status.HTTP_403_FORBIDDEN)
        fields = []
        if "sleeve" in request.data:
            sleeve = request.data.get("sleeve")
            if sleeve not in ("", *supporter.SLEEVES):
                return Response({"detail": "bad_sleeve", "code": "bad_sleeve"}, status=status.HTTP_400_BAD_REQUEST)
            row.sleeve = sleeve
            fields.append("sleeve")
        if "on_wall" in request.data:
            on_wall = request.data.get("on_wall")
            if not isinstance(on_wall, bool):
                return Response({"detail": "bad_value", "code": "bad_value"}, status=status.HTTP_400_BAD_REQUEST)
            row.on_wall = on_wall
            fields.append("on_wall")
        for flag in ("foil", "frame"):
            if flag in request.data:
                value = request.data.get(flag)
                if not isinstance(value, bool):
                    return Response({"detail": "bad_value", "code": "bad_value"}, status=status.HTTP_400_BAD_REQUEST)
                setattr(row, flag, value)
                fields.append(flag)
        if "title" in request.data:
            title = request.data.get("title")
            if title not in ("", *supporter.TITLES):
                return Response({"detail": "bad_title", "code": "bad_title"}, status=status.HTTP_400_BAD_REQUEST)
            row.title = title
            fields.append("title")
        if "in_credits" in request.data:
            in_credits = request.data.get("in_credits")
            if not isinstance(in_credits, bool):
                return Response({"detail": "bad_value", "code": "bad_value"}, status=status.HTTP_400_BAD_REQUEST)
            row.in_credits = in_credits
            fields.append("in_credits")
        if fields:
            Supporter.objects.filter(pk=row.pk).update(**{f: getattr(row, f) for f in fields})
            cache.delete(supporter.WALL_CACHE)
            cache.delete(supporter.CREDITS_CACHE)
            cache.delete(f"profile:{request.user.pk}")  # título e moldura aparecem no perfil
    return Response(supporter.info(request.user))


@api_view(["GET", "POST", "DELETE"])
@permission_classes([IsAuthenticated])
@throttle_classes([FriendThrottle])
def me_donation(request):
    """
    Aviso de doação por Pix. GET: os centavos desta conta (reserva na primeira vez).
    POST {"gift"?}: "Já doei", entra na fila do admin (com "gift", os 30 dias vão para essa conta).
    DELETE: cancela o aviso.
    """
    from . import supporter

    if request.method == "DELETE":
        DonationClaim.objects.filter(user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    gift_to = None
    if request.method == "POST":
        name = str(request.data.get("gift") or "").strip().lstrip("@")[:150]
        if name:
            gift_to = User.objects.filter(username__iexact=name, is_active=True).first()
            if gift_to is None:
                return Response({"detail": "gift_not_found", "code": "gift_not_found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(supporter.claim_info(supporter.claim(request.user, gift_to)))
    return Response(supporter.claim_info(supporter.reserve(request.user)))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def user_search(request):
    """
    GET ?q=: até 8 contas cujo nome de usuário começa com q (mínimo 2 letras), para escolher o
    amigo do presente. Só nome e foto, que já são públicos no perfil.
    """
    from django.db.models.functions import Length

    from .avatar import url_for
    from .models import Avatar

    q = str(request.query_params.get("q") or "").strip().lstrip("@")[:150]
    if len(q) < 2:
        return Response({"results": []})
    key = f"user-search:{request.user.pk}"  # 60 buscas por minuto por conta (uma por letra digitada)
    limits = caches["limits"]
    limits.add(key, 0, 60)
    if limits.incr(key) > 60:
        return Response({"detail": "too_many", "code": "too_many"}, status=status.HTTP_429_TOO_MANY_REQUESTS)
    users = list(
        User.objects.filter(username__istartswith=q, is_active=True)
        .exclude(pk=request.user.pk)
        .order_by(Length("username"), "username")
        .values_list("pk", "username")[:8]
    )
    avatars = dict(
        Avatar.objects.filter(user_id__in=[pk for pk, _ in users], hidden_at__isnull=True).values_list("user_id", "key")
    )
    return Response({"results": [
        {"username": name, "avatar": url_for(avatars[pk]) if pk in avatars else None} for pk, name in users
    ]})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([FriendThrottle])
def me_pix(request):
    """
    POST {"amount_cents", "gift"?}: gera um Pix no Mercado Pago só desta doação (accounts/mercadopago.py).
    Pago, o apoio é ativado sozinho; com "gift", os 30 dias vão para essa conta.
    """
    from . import mercadopago

    try:
        amount = int(request.data.get("amount_cents"))
    except (TypeError, ValueError):
        return Response({"detail": "amount", "code": "amount"}, status=status.HTTP_400_BAD_REQUEST)
    gift_to = None
    name = str(request.data.get("gift") or "").strip().lstrip("@")[:150]
    if name:
        gift_to = User.objects.filter(username__iexact=name, is_active=True).first()
        if gift_to is None:
            return Response({"detail": "gift_not_found", "code": "gift_not_found"}, status=status.HTTP_404_NOT_FOUND)
    try:
        return Response(mercadopago.create_charge(request.user, amount, gift_to), status=status.HTTP_201_CREATED)
    except mercadopago.PixError as exc:
        code = str(exc)
        http = status.HTTP_503_SERVICE_UNAVAILABLE if code == "unavailable" else status.HTTP_400_BAD_REQUEST
        return Response({"detail": code, "code": code}, status=http)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def me_pix_status(request, pk):
    """A tela da doação pergunta se o Pix já foi pago: pending, approved ou expired."""
    from . import mercadopago
    from .models import PixCharge

    charge = PixCharge.objects.filter(pk=pk, user=request.user).first()
    if charge is None:
        # Some ao ser pago: se a conta (ou o presenteado) está com apoio ativo, foi pago
        return Response({"status": "done"})
    return Response({"status": mercadopago.check(charge)})


@api_view(["POST"])
@permission_classes([AllowAny])
@authentication_classes([])
@throttle_classes([WebhookThrottle])
def mercadopago_webhook(request):
    """
    Aviso do Mercado Pago (pagamento criado ou atualizado). Só leva o id: o pagamento é conferido
    direto na API do Mercado Pago antes de ativar qualquer coisa (mercadopago.settle).
    """
    from . import mercadopago

    body = request.data if isinstance(request.data, dict) else {}
    kind = request.query_params.get("type") or request.query_params.get("topic") or body.get("type") or body.get("topic")
    data_id = request.query_params.get("data.id") or str((body.get("data") or {}).get("id") or request.query_params.get("id") or "")
    if kind != "payment" or not data_id.isdigit():
        return Response(status=status.HTTP_200_OK)  # outros avisos: só confirma o recebimento
    # O aviso antigo (?id=&topic=payment) não vem assinado; os dois só levam o id, e o pagamento é
    # sempre conferido no Mercado Pago antes de ativar
    signed = "topic" not in request.query_params
    if signed and not mercadopago.valid_signature(
        request.headers.get("x-signature", ""), request.headers.get("x-request-id", ""), data_id
    ):
        return Response(status=status.HTTP_401_UNAUTHORIZED)
    if mercadopago.enabled():
        mercadopago.settle(data_id)
    return Response(status=status.HTTP_200_OK)


@api_view(["POST", "DELETE"])
@permission_classes([IsAuthenticated])
@throttle_classes([AvatarThrottle])
def me_playmat(request):
    """POST (multipart, campo "file"): envia ou troca o fundo da mesa (só apoiador). DELETE: remove."""
    from pools.services import card_art

    from . import supporter
    from .models import Playmat
    from .moderation import uploads_blocked

    current = Playmat.objects.filter(user=request.user).first()
    if request.method == "DELETE":
        if current:
            supporter.forget_playmat(current.key)
            current.delete()
        return Response({"playmat": None})
    if not supporter.is_active(request.user):
        return Response({"detail": "not_supporter", "code": "not_supporter"}, status=status.HTTP_403_FORBIDDEN)
    if uploads_blocked(request.user):
        return Response({"detail": "uploads_blocked", "code": "uploads_blocked"}, status=status.HTTP_403_FORBIDDEN)
    upload = request.FILES.get("file")
    if upload is None or upload.size > card_art.MAX_UPLOAD:
        return Response({"detail": "too_big", "code": "too_big"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        data, _, _ = card_art.process(upload.read(), supporter.PLAYMAT_SIZE)
    except card_art.BadImage as exc:
        return Response({"detail": str(exc), "code": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    if current:
        supporter.forget_playmat(current.key)
        current.delete()  # chave nova: o navegador guarda cada endereço para sempre
    row = Playmat.objects.create(user=request.user, image=data)
    return Response({"playmat": supporter.playmat_url_for(row.key)}, status=status.HTTP_201_CREATED)


@api_view(["GET", "POST", "DELETE"])
@permission_classes([IsAuthenticated])
@throttle_classes([AvatarThrottle])
def me_deck_playmat(request, pk):
    """
    Fundo do campo de um deck montado do próprio jogador (Fundador com apoio ativo). GET: o atual.
    POST (multipart, campo "file"): envia ou troca. DELETE: remove (o deck volta a usar o do perfil).
    """
    from django.shortcuts import get_object_or_404

    from pools.models import UserDeck
    from pools.services import card_art

    from . import supporter
    from .models import DeckPlaymat
    from .moderation import uploads_blocked

    deck = get_object_or_404(UserDeck, pk=pk, owner=request.user)
    current = DeckPlaymat.objects.filter(deck=deck).first()
    if request.method == "GET":
        return Response({"playmat": supporter.deck_playmat_url(deck)})
    if request.method == "DELETE":
        if current:
            supporter.forget_deck_playmat(current.key)
            current.delete()
        return Response({"playmat": None})
    if not supporter.has_founder_perks(request.user):
        return Response({"detail": "not_founder", "code": "not_founder"}, status=status.HTTP_403_FORBIDDEN)
    if uploads_blocked(request.user):
        return Response({"detail": "uploads_blocked", "code": "uploads_blocked"}, status=status.HTTP_403_FORBIDDEN)
    upload = request.FILES.get("file")
    if upload is None or upload.size > card_art.MAX_UPLOAD:
        return Response({"detail": "too_big", "code": "too_big"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        data, _, _ = card_art.process(upload.read(), supporter.PLAYMAT_SIZE)
    except card_art.BadImage as exc:
        return Response({"detail": str(exc), "code": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    if current:
        supporter.forget_deck_playmat(current.key)
        current.delete()  # chave nova: o navegador guarda cada endereço para sempre
    row = DeckPlaymat.objects.create(deck=deck, image=data)
    return Response({"playmat": supporter.playmat_url_for(row.key)}, status=status.HTTP_201_CREATED)


@api_view(["POST", "DELETE"])
@permission_classes([IsAuthenticated])
@throttle_classes([AvatarThrottle])
def me_sleeve(request):
    """POST (multipart, campo "file"): envia ou troca o sleeve com imagem (Fundador com apoio ativo). DELETE: remove."""
    from pools.services import card_art

    from . import supporter
    from .models import SleeveArt
    from .moderation import uploads_blocked

    current = SleeveArt.objects.filter(user=request.user).first()
    if request.method == "DELETE":
        if current:
            supporter.forget_sleeve(current.key)
            current.delete()
        return Response({"sleeve_image": None})
    if not supporter.has_founder_perks(request.user):
        return Response({"detail": "not_founder", "code": "not_founder"}, status=status.HTTP_403_FORBIDDEN)
    if uploads_blocked(request.user):
        return Response({"detail": "uploads_blocked", "code": "uploads_blocked"}, status=status.HTTP_403_FORBIDDEN)
    upload = request.FILES.get("file")
    if upload is None or upload.size > card_art.MAX_UPLOAD:
        return Response({"detail": "too_big", "code": "too_big"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        data, _, _ = card_art.process(upload.read())  # formato de carta, como as artes personalizadas
    except card_art.BadImage as exc:
        return Response({"detail": str(exc), "code": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    if current:
        supporter.forget_sleeve(current.key)
        current.delete()  # chave nova: o navegador guarda cada endereço para sempre
    row = SleeveArt.objects.create(user=request.user, image=data)
    return Response({"sleeve_image": supporter.sleeve_url_for(row.key)}, status=status.HTTP_201_CREATED)


@api_view(["POST", "DELETE"])
@permission_classes([IsAuthenticated])
@throttle_classes([AvatarThrottle])
def me_banner(request):
    """POST (multipart, campo "file"): envia ou troca o banner do perfil (apoiador). DELETE: remove."""
    from pools.services import card_art

    from . import supporter
    from .models import ProfileBanner
    from .moderation import uploads_blocked

    current = ProfileBanner.objects.filter(user=request.user).first()
    if request.method == "DELETE":
        if current:
            supporter.forget_banner(current.key)
            current.delete()
            cache.delete(f"profile:{request.user.pk}")
        return Response({"banner": None})
    if not supporter.is_active(request.user):
        return Response({"detail": "not_supporter", "code": "not_supporter"}, status=status.HTTP_403_FORBIDDEN)
    if uploads_blocked(request.user):
        return Response({"detail": "uploads_blocked", "code": "uploads_blocked"}, status=status.HTTP_403_FORBIDDEN)
    upload = request.FILES.get("file")
    if upload is None or upload.size > card_art.MAX_UPLOAD:
        return Response({"detail": "too_big", "code": "too_big"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        data, _, _ = card_art.process(upload.read(), supporter.BANNER_SIZE)
    except card_art.BadImage as exc:
        return Response({"detail": str(exc), "code": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    if current:
        supporter.forget_banner(current.key)
        current.delete()  # chave nova: o navegador guarda cada endereço para sempre
    row = ProfileBanner.objects.create(user=request.user, image=data)
    cache.delete(f"profile:{request.user.pk}")
    return Response({"banner": supporter.banner_url_for(row.key)}, status=status.HTTP_201_CREATED)


def banner_image(request, key):
    """O banner do perfil de um apoiador (público)."""
    from django.http import Http404

    from . import supporter

    data = supporter.cached_banner(key)
    if data is None:
        raise Http404
    return _webp(data)


def _webp(data):
    from django.http import HttpResponse

    response = HttpResponse(data, content_type="image/webp")
    response["Cache-Control"] = "public, max-age=31536000, immutable"
    response["X-Content-Type-Options"] = "nosniff"
    response["Content-Security-Policy"] = "default-src 'none'"
    return response


def sleeve_image(request, key):
    """O sleeve com imagem de um Fundador (público: os outros jogadores veem)."""
    from django.http import Http404

    from . import supporter

    data = supporter.cached_sleeve(key)
    if data is None:
        raise Http404
    return _webp(data)


def playmat_image(request, key):
    """O fundo da mesa de um apoiador, do perfil ou de um deck (público: os outros jogadores veem)."""
    from django.http import Http404

    from . import supporter

    data = supporter.cached_playmat(key)
    if data is None:
        raise Http404
    return _webp(data)


@api_view(["GET"])
@permission_classes([AllowAny])
def supporters_wall(request):
    """Mural da página de apoio: quem apoia agora e escolheu aparecer."""
    from . import supporter

    return Response({"supporters": supporter.wall()})


@api_view(["GET"])
@permission_classes([AllowAny])
def supporters_credits(request):
    """Página de créditos: os Fundadores (selo permanente)."""
    from . import supporter

    return Response({"founders": supporter.credits()})


@api_view(["POST", "DELETE"])
@permission_classes([IsAuthenticated])
def me_push(request):
    """
    Notificações no app Android: POST {"token", "lang"} guarda o celular; DELETE {"token"} tira
    (sair da conta no app ou desligar as notificações). Ver accounts/push.py.
    """
    from . import push
    from .models import PushDevice

    token = str(request.data.get("token", "")).strip()
    if not token.startswith("ExponentPushToken[") or len(token) > 200:
        return Response({"detail": "bad_token", "code": "bad_token"}, status=status.HTTP_400_BAD_REQUEST)
    if request.method == "DELETE":
        PushDevice.objects.filter(user=request.user, token=token).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    lang = "pt" if str(request.data.get("lang", "pt")).startswith("pt") else "en"
    # O mesmo celular com outra conta: passa para a conta atual
    PushDevice.objects.update_or_create(token=token, defaults={"user": request.user, "lang": lang})
    extra = PushDevice.objects.filter(user=request.user).order_by("-last_seen")[push.MAX_DEVICES:]
    PushDevice.objects.filter(pk__in=[d.pk for d in extra]).delete()
    return Response({"ok": True})



@api_view(["GET", "POST"])
@permission_classes([AllowAny])
def supporter_poll(request):
    """GET: a enquete do mês dos apoiadores ({"poll": ...} ou null). POST {"option": n}: vota (apoiador)."""
    from . import polls

    poll = polls.current()
    if request.method == "POST":
        if not request.user.is_authenticated:
            return Response({"detail": "login", "code": "login"}, status=status.HTTP_401_UNAUTHORIZED)
        if poll is None:
            return Response({"detail": "no_poll", "code": "no_poll"}, status=status.HTTP_404_NOT_FOUND)
        try:
            polls.vote(poll, request.user, request.data.get("option"))
        except polls.PollError as err:
            return Response({"detail": str(err), "code": str(err)}, status=status.HTTP_400_BAD_REQUEST)
    return Response({"poll": polls.view(poll, request.user)})
