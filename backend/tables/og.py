"""
Prévia do link de convite de uma mesa (WhatsApp, Discord, Telegram...), como a dos decks em
pools/og.py: a Vercel manda os robôs de prévia (frontend/vercel.json) para `og_page`, que devolve só as
tags Open Graph, e a imagem 1200x630 sai de `og_image`.

O que aparece: o código da mesa, quantos lugares estão ocupados, se ainda há vaga (ou se a partida já
começou e dá só para assistir), o comandante de cada lugar (só se os decks não estiverem escondidos) e um
botão "Entrar na mesa" desenhado na imagem (as prévias não têm botão de verdade: tocar abre o link).
Nome de jogador só de quem autorizou aparecer nos posts (PrivateProfile.social_opt_in), como nas redes;
os outros viram "Jogador". A imagem muda de endereço quando a mesa muda, para a prévia não ficar velha.
"""

import hashlib
import io
import re
from html import escape

from django.conf import settings
from django.core.cache import caches
from django.http import Http404, HttpResponse

from pools.og import GOLD, INK, PARCHMENT, H, W, _cover, _fetch, _font, _wrap

from . import state, store

CODE_RE = re.compile(r"^[A-Za-z0-9]{4,10}$")
# Só imagens do Scryfall: arte enviada por jogador (que pode ter sido denunciada) não vai para a prévia
SCRYFALL_IMG = re.compile(r"^https://(?:(?:cards|c1|c2)\.scryfall\.io/|api\.scryfall\.com/cards/)")
CACHE_SECONDS = 600
SEAT_COLORS = [(245, 185, 66), (56, 189, 248), (52, 211, 153), (167, 139, 250), (251, 113, 133)]


def _scryfall(url) -> str:
    return url if isinstance(url, str) and SCRYFALL_IMG.match(url) else ""


def _table(code: str) -> state.Table | None:
    """A mesa aberta com esse código (na memória ou no banco), sem criar uma nova."""
    if not CODE_RE.match(code or ""):
        return None
    code = code.upper()
    table = state.TABLES.get(code)
    if table is None:
        # (store.load_table é assíncrono e apaga mesa expirada; aqui só se lê)
        from .models import TableGame

        row = TableGame.objects.filter(code=code).first()
        data = store._alive(row) if row else None
        if data:
            store._fill_mana(data)
        table = state.Table(data) if data else None
    if table is None or table.data.get("closed") or table.expired():
        return None
    return table


def info(table: state.Table) -> dict:
    """Resumo público da mesa para a prévia (sem cartas além do comandante, sem nomes sem autorização)."""
    from accounts.models import PrivateProfile

    seats = sorted(table.data["seats"].values(), key=lambda s: s["seat"])
    ids = [int(s["user_id"]) for s in seats if not s.get("ai_of")]
    allowed = set(PrivateProfile.objects.filter(user_id__in=ids, social_opt_in=True).values_list("user_id", flat=True))
    players = []
    for s in seats:
        commanders = []
        if s.get("deck") and not table.hides_deck(s, None):
            commanders = [c for c in s["cards"].values() if c.get("commander") and c.get("name")]
        players.append({
            "seat": s["seat"],
            "name": s["name"] if s.get("ai_of") or int(s["user_id"]) in allowed else "Jogador",
            "commander": commanders[0]["name"] if commanders else "",
            "image": _scryfall(commanders[0].get("image")) if commanders else "",
        })
    turn = table.data["turn"]["number"]
    finished = table.data["result"] is not None
    free = max(0, table.max_seats - len(seats))
    watch = table.options().get("allow_watch", True)
    if finished:
        status, action = "Partida encerrada", "VER A MESA"
    elif turn:
        status = f"Partida em andamento · turno {turn}"
        rnd = table.data["turn"].get("round")
        if rnd:
            status += f" · rodada {rnd}"
        action = "ASSISTIR" if watch else "VER A MESA"
    elif free:
        status = f"{len(seats)} de {table.max_seats} lugares · {'1 vaga' if free == 1 else f'{free} vagas'}"
        action = "ENTRAR NA MESA"
    else:
        status, action = "Mesa cheia · esperando começar", "ASSISTIR" if watch else "VER A MESA"
    opts = table.options()
    tags = []
    if table.teams:
        tags.append("Two-Headed Giant")
    elif table.max_seats == 2:
        tags.append("1 contra 1")
    if opts.get("friends_only"):
        tags.append("Só amigos")
    if opts.get("practice"):
        tags.append("Treino")
    return {"code": table.code, "players": players, "max_seats": table.max_seats, "status": status,
            "action": action, "tags": tags, "free": free and not turn and not finished}


def _version(data: dict) -> str:
    raw = repr((data["players"], data["status"], data["max_seats"], data["tags"]))
    return hashlib.sha1(raw.encode()).hexdigest()[:10]


def render(data: dict) -> bytes:
    from PIL import Image, ImageDraw, ImageFilter

    canvas = Image.new("RGB", (W, H), INK)
    art = next((_fetch(p["image"]) for p in data["players"] if p["image"]), None)
    if art is not None:
        canvas.paste(_cover(art, W, H).filter(ImageFilter.GaussianBlur(14)), (0, 0))
        canvas = Image.blend(canvas, Image.new("RGB", (W, H), INK), 0.72)
    draw = ImageDraw.Draw(canvas)
    x = 70
    draw.text((x, 52), "UPKEEPER", font=_font("BarlowCondensed-Bold.ttf", 34), fill=GOLD)
    draw.text((x, 92), f"MESA {data['code']}", font=_font("BarlowCondensed-Bold.ttf", 96), fill=PARCHMENT)
    draw.text((x, 196), data["status"], font=_font("Barlow-SemiBold.ttf", 34), fill=GOLD)
    if data["tags"]:
        draw.text((x, 242), " · ".join(data["tags"]), font=_font("Barlow-Regular.ttf", 28), fill=(190, 182, 166))

    # Lugares: o comandante de cada um (ou o verso) e o nome; lugar vazio tracejado
    n = max(data["max_seats"], len(data["players"]))
    cw, ch, gap = 170, 238, 28
    total = n * cw + (n - 1) * gap
    left = (W - total) // 2 if n > 4 else x
    top = 300
    name_font = _font("Barlow-SemiBold.ttf", 24)
    by_seat = {p["seat"]: p for p in data["players"]}
    seats = sorted(by_seat) + [None] * (n - len(by_seat))
    for i, seat in enumerate(seats[:n]):
        cx = left + i * (cw + gap)
        p = by_seat.get(seat) if seat is not None else None
        color = SEAT_COLORS[(seat - 1) % len(SEAT_COLORS)] if seat else (90, 86, 80)
        box = [cx, top, cx + cw, top + ch]
        if p is None:
            draw.rounded_rectangle(box, radius=12, outline=(120, 114, 104), width=3)
            plus = _font("BarlowCondensed-Bold.ttf", 70)
            draw.text((cx + cw / 2, top + ch / 2 - 10), "+", font=plus, fill=(150, 142, 128), anchor="mm")
            draw.text((cx + cw / 2, top + ch + 26), "Lugar livre", font=name_font, fill=(150, 142, 128), anchor="mm")
            continue
        card = _fetch(p["image"]) if p["image"] else None
        if card is not None:
            card = _cover(card, cw, ch)
            mask = Image.new("L", (cw, ch), 0)
            ImageDraw.Draw(mask).rounded_rectangle([0, 0, cw, ch], radius=10, fill=255)
            canvas.paste(card, (cx, top), mask)
            draw = ImageDraw.Draw(canvas)
            draw.rounded_rectangle(box, radius=12, outline=color, width=4)
        else:
            draw.rounded_rectangle(box, radius=12, fill=(28, 26, 30), outline=color, width=4)
            draw.ellipse([cx + cw / 2 - 30, top + ch / 2 - 30, cx + cw / 2 + 30, top + ch / 2 + 30], fill=color)
        label = _wrap(draw, p["name"], name_font, cw + gap - 6, 1)
        draw.text((cx + cw / 2, top + ch + 26), label[0] if label else "", font=name_font, fill=PARCHMENT, anchor="mm")

    # O "botão" (a prévia abre o link ao tocar)
    btn_font = _font("BarlowCondensed-Bold.ttf", 40)
    text = data["action"]
    tw = draw.textlength(text, font=btn_font)
    bx, by = W - 70 - tw - 64, 64
    draw.rounded_rectangle([bx, by, bx + tw + 64, by + 70], radius=35, fill=(228, 87, 46) if data["free"] else GOLD)
    draw.text((bx + 32 + tw / 2, by + 35), text, font=btn_font, fill=INK, anchor="mm")
    out = io.BytesIO()
    canvas.save(out, "PNG", optimize=True)
    return out.getvalue()


def og_image(request, code: str):
    table = _table(code)
    if table is None:
        raise Http404
    data = info(table)
    key = f"og:table:{data['code']}:{_version(data)}"
    png = caches["images"].get(key)
    if png is None:
        png = render(data)
        caches["images"].set(key, png, CACHE_SECONDS)
    response = HttpResponse(png, content_type="image/png")
    response["Cache-Control"] = "public, max-age=300"
    return response


def og_page(request, code: str):
    """Só para robôs de prévia (a Vercel desvia pelo user-agent): tags Open Graph e um link para a mesa."""
    table = _table(code)
    url = f"{settings.FRONTEND_URL}/table/{escape((code or '').upper())}"
    if table is None:
        title, desc, image = "Mesa no Upkeeper", "Commander online com os amigos, direto no navegador.", None
    else:
        data = info(table)
        names = [p["name"] for p in data["players"]]
        title = f"Mesa {data['code']} · {data['status']}"
        desc = (f"Na mesa: {', '.join(names)}. " if names else "") + (
            "Toque para entrar e jogar Commander no Upkeeper." if data["free"] else "Toque para abrir a mesa no Upkeeper."
        )
        image = f"{settings.PUBLIC_API_BASE}/api/og/table/{data['code']}.png?v={_version(data)}"
    tags = {"og:type": "website", "og:site_name": "Upkeeper", "og:title": title, "og:description": desc, "og:url": url,
            "twitter:card": "summary_large_image" if image else "summary", "twitter:title": title,
            "twitter:description": desc}
    if image:
        tags |= {"og:image": image, "og:image:width": str(W), "og:image:height": str(H), "twitter:image": image}
    metas = "\n".join(
        f'<meta {"name" if k.startswith("twitter:") else "property"}="{k}" content="{escape(v)}">' for k, v in tags.items()
    )
    html = (f'<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>{escape(title)}</title>'
            f'<meta name="description" content="{escape(desc)}">{metas}'
            f'<link rel="canonical" href="{escape(url)}"></head>'
            f'<body><a href="{escape(url)}">{escape(title)}</a></body></html>')
    response = HttpResponse(html, content_type="text/html; charset=utf-8")
    response["Cache-Control"] = "public, max-age=60"
    return response
