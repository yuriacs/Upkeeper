"""
Soundboard da mesa (como o do Discord): sons que só o admin envia. Na mesa, um jogador toca um som e
ele sai para todos (registro "sound"); cada um pode mutar ou parar no próprio navegador.

O admin recorta o trecho no navegador antes de enviar (components/admin/SoundTrimmer.tsx), então o
que chega aqui já é o som pronto. Não há limite de duração nem de formato de origem: os tetos abaixo
só protegem o servidor e o banco (um som de até MAX_BYTES, uns 8 minutos em M4A, e MAX_TOTAL_BYTES
somando todos, folgado dentro do 1 GB grátis do Neon).

A lista fica na memória depois da primeira leitura: tocar um som na mesa não consulta o banco (o Neon
pode dormir). Os arquivos também, até AUDIO_CACHE_BYTES (sai primeiro o que não toca há mais tempo).
Mudou algo pelo painel do admin, o cache é jogado fora. O arquivo sai por /api/sounds/<chave>/ com
cache de um ano: trocar o áudio = enviar outro som (chave nova).
"""

import threading
from collections import OrderedDict

MAX_BYTES = 8 * 1024 * 1024  # um som, já recortado
MAX_TOTAL_BYTES = 200 * 1024 * 1024  # todos os sons juntos
MAX_SOUNDS = 1000  # só para a lista da mesa não crescer sem fim
AUDIO_CACHE_BYTES = 32 * 1024 * 1024  # arquivos guardados na memória do servidor
NAME_MAX = 32
EMOJI_MAX = 16

_lock = threading.Lock()
_catalog: list[dict] | None = None
_audio: "OrderedDict[str, tuple[bytes, str]]" = OrderedDict()
_audio_bytes = 0


def sniff(data: bytes) -> str | None:
    """Tipo do áudio pelos primeiros bytes (não confia no que o navegador diz)."""
    if data[:3] == b"ID3":
        return "audio/mpeg"
    if len(data) > 1 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0:
        # Camada "00" não existe no MP3: é AAC solto (ADTS)
        return "audio/aac" if (data[1] & 0x06) == 0 else "audio/mpeg"
    if data[:4] == b"OggS":
        return "audio/ogg"
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "audio/wav"
    if data[:4] == b"fLaC":
        return "audio/flac"
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return "audio/webm"
    if data[4:8] == b"ftyp":
        return "audio/mp4"
    return None


def url(key) -> str:
    return f"/api/sounds/{key}/"


def catalog() -> list[dict]:
    """Os sons, na ordem do admin: [{"id", "name", "emoji", "url"}]."""
    global _catalog
    with _lock:
        if _catalog is not None:
            return _catalog
    from .models import SoundClip

    rows = [
        {"id": str(s["key"]), "name": s["name"], "emoji": s["emoji"], "url": url(s["key"])}
        for s in SoundClip.objects.order_by("position", "name", "id").values("key", "name", "emoji")
    ]
    with _lock:
        _catalog = rows
    return rows


def entry(key) -> dict | None:
    key = str(key or "")
    return next((s for s in catalog() if s["id"] == key), None)


def audio(key) -> tuple[bytes, str] | None:
    key = str(key)
    with _lock:
        found = _audio.get(key)
        if found is not None:
            _audio.move_to_end(key)
            return found
    from .models import SoundClip

    row = SoundClip.objects.filter(key=key).values_list("audio", "content_type").first()
    if row is None:
        return None
    found = (bytes(row[0]), row[1])
    _remember(key, found)
    return found


def _remember(key: str, found: tuple[bytes, str]) -> None:
    """Guarda o arquivo na memória, tirando os que não tocam há mais tempo se passar do teto."""
    global _audio_bytes
    size = len(found[0])
    if size > AUDIO_CACHE_BYTES:
        return
    with _lock:
        if key in _audio:
            return
        _audio[key] = found
        _audio_bytes += size
        while _audio_bytes > AUDIO_CACHE_BYTES:
            _, (old, _type) = _audio.popitem(last=False)
            _audio_bytes -= len(old)


def forget() -> None:
    """O admin mudou a lista: relê na próxima vez."""
    global _catalog, _audio_bytes
    with _lock:
        _catalog = None
        _audio.clear()
        _audio_bytes = 0
