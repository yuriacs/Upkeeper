"""
Prévia de link de um deck de usuário (WhatsApp, Discord, X, Telegram...).

Os robôs das redes não rodam o JavaScript do site: a Vercel manda os que se identificam como robô
(frontend/vercel.json) para `og_page`, que devolve só as tags Open Graph, e a imagem 1200x630 sai de
`og_image`: a arte do comandante de fundo, a carta ao lado e o resumo do deck (cores, cartas,
bracket, poder, valor e de quem é). Só o que a página do deck já mostra para qualquer pessoa.
Com imagens personalizadas, usa as do deck: a arte personalizada do comandante no lugar da carta do
Scryfall e o fundo do campo do deck (Fundador com apoio ativo, como na mesa) de plano de fundo.
Imagens escondidas pelo admin depois de denúncia não entram.
"""

import io
import logging
import urllib.request
from html import escape
from pathlib import Path

from django.conf import settings
from django.core.cache import caches
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404

from .models import UserDeck

log = logging.getLogger(__name__)

W, H = 1200, 630
FONTS = Path(settings.BASE_DIR) / "assets" / "fonts"
GOLD = (236, 185, 63)
INK = (9, 9, 11)
PARCHMENT = (237, 230, 214)
PIPS = {"W": (248, 241, 214), "U": (74, 144, 226), "B": (40, 34, 38), "R": (226, 86, 60), "G": (60, 160, 90)}
CACHE_SECONDS = 24 * 3600


def _font(name: str, size: int):
    from PIL import ImageFont

    try:
        return ImageFont.truetype(str(FONTS / name), size)
    except OSError:
        return ImageFont.load_default(size)


def _fetch(url: str):
    """Imagem do Scryfall (None se não der)."""
    from PIL import Image

    if not url:
        return None
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Upkeeper/1.0", "Accept": "image/*"})
        with urllib.request.urlopen(req, timeout=8) as res:
            return Image.open(io.BytesIO(res.read())).convert("RGB")
    except Exception:
        log.info("og: não deu para baixar %s", url)
        return None


def _cover(img, w: int, h: int):
    from PIL import ImageOps

    return ImageOps.fit(img, (w, h), centering=(0.5, 0.35))


def _wrap(draw, text: str, font, width: int, lines: int) -> list[str]:
    words, out, cur = text.split(), [], ""
    for word in words:
        test = f"{cur} {word}".strip()
        if draw.textlength(test, font=font) <= width:
            cur = test
            continue
        if cur:
            out.append(cur)
        cur = word
        if len(out) == lines:
            break
    if cur and len(out) < lines:
        out.append(cur)
    if len(out) == lines and " ".join(out) != text:
        while out[-1] and draw.textlength(out[-1] + "…", font=font) > width:
            out[-1] = out[-1][:-1]
        out[-1] = out[-1].rstrip() + "…"
    return out


def _open(data):
    from PIL import Image

    try:
        return Image.open(io.BytesIO(bytes(data))).convert("RGB")
    except Exception:
        return None


def custom(deck: UserDeck, face, load: bool = True) -> dict:
    """Imagens personalizadas do deck: {"card": arte do comandante, "bg": fundo do campo, "v": versão}."""
    from accounts import supporter
    from accounts.models import DeckPlaymat

    from .models import DeckCardArt

    out = {"card": None, "bg": None, "v": ""}
    if face is not None and face.oracle_id:
        row = (DeckCardArt.objects.filter(deck=deck, oracle_id=face.oracle_id, face=0, art__hidden_at__isnull=True)
               .select_related("art").order_by("position", "pk").first())
        if row:
            out["card"] = _open(row.art.image) if load else None
            out["v"] += str(row.art.key)[:8]
    if supporter.has_founder_perks(deck.owner):
        mat = DeckPlaymat.objects.filter(deck=deck, hidden_at__isnull=True).first()
        if mat:
            out["bg"] = _open(mat.image) if load else None
            out["v"] += str(mat.key)[:8]
    return out


def summary(deck: UserDeck) -> dict:
    cards = list(deck.deck_cards.all())
    commanders = [dc.card for dc in cards if dc.is_commander]
    face = deck.face_commander or (commanders[0] if commanders else None)
    parts = [f"{sum(dc.quantity for dc in cards)} cartas"]
    if deck.bracket:
        parts.append(f"Bracket {deck.bracket}")
    if deck.power is not None:
        parts.append(f"Poder {deck.power:.1f}".replace(".", ","))
    if deck.price_usd is not None:
        parts.append(f"US$ {deck.price_usd:.0f}")
    return {
        "face": face,
        "commanders": " + ".join(c.name for c in commanders) or (face.name if face else ""),
        "colors": [c for c in "WUBRG" if c in (deck.color_identity or "")],
        "line": " · ".join(parts),
        "owner": deck.owner.username,
    }


def render(deck: UserDeck, mine: dict | None = None) -> bytes:
    from PIL import Image, ImageDraw, ImageFilter

    info = summary(deck)
    face = info["face"]
    mine = mine if mine is not None else custom(deck, face)
    canvas = Image.new("RGB", (W, H), INK)
    # Fundo: o do campo do deck; senão a arte personalizada do comandante; senão a arte do Scryfall
    art = mine["bg"] or mine["card"] or (_fetch(face.image_art_crop) if face else None)
    if art is not None:
        bg = _cover(art, W, H).filter(ImageFilter.GaussianBlur(2))
        canvas.paste(bg, (0, 0))
    # Escurece da esquerda (texto) para a direita (carta) e embaixo
    shade = Image.new("L", (W, H))
    sd = ImageDraw.Draw(shade)
    for x in range(W):
        sd.line([(x, 0), (x, H)], fill=int(235 - 120 * min(1, x / (W * 0.9))))
    canvas = Image.composite(Image.new("RGB", (W, H), INK), canvas, shade)
    draw = ImageDraw.Draw(canvas)

    # Carta do comandante à direita, com sombra e cantos arredondados
    card = mine["card"] or (_fetch(face.image_normal) if face else None)
    text_right = W - 70
    if card is not None:
        ch = 520
        cw = round(card.width * ch / card.height)
        card = card.resize((cw, ch), Image.LANCZOS)
        mask = Image.new("L", (cw, ch), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, cw, ch], radius=round(cw * 0.045), fill=255)
        cx, cy = W - cw - 60, (H - ch) // 2
        shadow = Image.new("L", (W, H), 0)
        ImageDraw.Draw(shadow).rounded_rectangle([cx + 8, cy + 14, cx + cw + 8, cy + ch + 14], radius=24, fill=170)
        canvas = Image.composite(Image.new("RGB", (W, H), (0, 0, 0)), canvas, shadow.filter(ImageFilter.GaussianBlur(14)))
        canvas.paste(card, (cx, cy), mask)
        draw = ImageDraw.Draw(canvas)
        text_right = cx - 50

    x, width = 70, text_right - 70
    draw.text((x, 64), "UPKEEPER", font=_font("BarlowCondensed-Bold.ttf", 34), fill=GOLD)
    title_font = _font("BarlowCondensed-Bold.ttf", 92)
    y = 120
    for line in _wrap(draw, deck.name.upper(), title_font, width, 2):
        draw.text((x, y), line, font=title_font, fill=PARCHMENT)
        y += 92
    sub = _font("Barlow-SemiBold.ttf", 36)
    for line in _wrap(draw, info["commanders"], sub, width, 2):
        draw.text((x, y + 8), line, font=sub, fill=GOLD)
        y += 44
    y += 34
    for i, color in enumerate(info["colors"]):
        cx = x + 22 + i * 52
        draw.ellipse([cx - 20, y, cx + 20, y + 40], fill=PIPS[color], outline=(205, 196, 176), width=3)
    if info["colors"]:
        y += 64
    body = _font("Barlow-Regular.ttf", 32)
    draw.text((x, y), info["line"], font=body, fill=PARCHMENT)
    draw.text((x, H - 80), f"Deck de {info['owner']}", font=_font("Barlow-SemiBold.ttf", 30), fill=(190, 182, 166))
    out = io.BytesIO()
    canvas.save(out, "PNG", optimize=True)
    return out.getvalue()


def _deck(pk: int) -> UserDeck:
    return get_object_or_404(UserDeck.objects.select_related("owner", "face_commander")
                             .prefetch_related("deck_cards__card"), pk=pk)


def og_image(request, pk: int):
    deck = _deck(pk)
    face = summary(deck)["face"]
    key = f"og:user-deck:{pk}:{deck.updated_at.timestamp():.0f}:{custom(deck, face, load=False)['v']}"
    data = caches["images"].get(key)
    if data is None:
        data = render(deck)
        caches["images"].set(key, data, CACHE_SECONDS)
    response = HttpResponse(data, content_type="image/png")
    response["Cache-Control"] = "public, max-age=3600"
    return response


def og_page(request, pk: int):
    """Só para robôs de prévia (a Vercel desvia pelo user-agent): tags Open Graph e um link para o deck."""
    try:
        deck = _deck(pk)
    except Http404:
        raise
    info = summary(deck)
    url = f"{settings.FRONTEND_URL}/user-deck/{pk}"
    version = f"{deck.updated_at.timestamp():.0f}{custom(deck, info['face'], load=False)['v']}"
    image = f"{settings.PUBLIC_API_BASE}/api/og/user-deck/{pk}.png?v={version}"
    title = f"{deck.name} · {info['commanders']}" if info["commanders"] else deck.name
    desc = f"{info['line']} · Deck de {info['owner']} no Upkeeper"
    tags = {
        "og:type": "website", "og:site_name": "Upkeeper", "og:title": title, "og:description": desc,
        "og:url": url, "og:image": image, "og:image:width": str(W), "og:image:height": str(H),
        "twitter:card": "summary_large_image", "twitter:title": title, "twitter:description": desc,
        "twitter:image": image,
    }
    metas = "\n".join(
        f'<meta {"name" if k.startswith("twitter:") else "property"}="{k}" content="{escape(v)}">' for k, v in tags.items()
    )
    html = (f'<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>{escape(title)}</title>'
            f'<meta name="description" content="{escape(desc)}">{metas}'
            f'<link rel="canonical" href="{escape(url)}"></head>'
            f'<body><a href="{escape(url)}">{escape(title)}</a></body></html>')
    response = HttpResponse(html, content_type="text/html; charset=utf-8")
    response["Cache-Control"] = "public, max-age=600"
    return response
