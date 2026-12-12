"""
Servidor MCP da IA do treino: POST /api/mcp (JSON-RPC 2.0, transporte "Streamable HTTP" respondendo
só em JSON). Autenticação: `Authorization: Bearer upk_ai_...` (a chave criada em Minha conta).

Roda como app ASGI à parte (config/asgi.py desvia o caminho para cá), no mesmo loop de eventos das
mesas: as jogadas mexem na mesa sem passar pelas threads do HTTP, e o wait_for (que espera até 8 s)
não segura uma thread. Funciona com Claude Code (`claude mcp add --transport http`), o modo
desenvolvedor do ChatGPT, Cursor, VS Code e qualquer cliente MCP, ou com um script próprio.
"""

import json
import logging
import time

from . import keys, tools

log = logging.getLogger(__name__)

PROTOCOL = "2025-06-18"
MAX_BODY = 64 * 1024
RATE, BURST = 6.0, 30.0  # chamadas por segundo por conta (balde de fichas)
_buckets: dict[int, list[float]] = {}


def _allow(user_id: int) -> bool:
    now = time.monotonic()
    tokens, last = _buckets.get(user_id, [BURST, now])
    tokens = min(BURST, tokens + (now - last) * RATE)
    if tokens < 1:
        _buckets[user_id] = [tokens, now]
        return False
    _buckets[user_id] = [tokens - 1, now]
    return True


async def _send(send, status: int, body: dict | None, headers: list | None = None) -> None:
    data = b"" if body is None else json.dumps(body, ensure_ascii=False, default=str).encode()
    head = [(b"content-type", b"application/json"), (b"cache-control", b"no-store")] + (headers or [])
    await send({"type": "http.response.start", "status": status, "headers": head})
    await send({"type": "http.response.body", "body": data})


def _error(rid, code: int, message: str) -> dict:
    return {"jsonrpc": "2.0", "id": rid, "error": {"code": code, "message": message}}


def _result(rid, result: dict) -> dict:
    return {"jsonrpc": "2.0", "id": rid, "result": result}


async def _read(receive) -> bytes | None:
    body = b""
    while True:
        msg = await receive()
        if msg["type"] == "http.disconnect":
            return None
        body += msg.get("body", b"")
        if len(body) > MAX_BODY:
            return None
        if not msg.get("more_body"):
            return body


def _bearer(scope) -> str | None:
    for name, value in scope.get("headers") or ():
        if name == b"authorization":
            text = value.decode("latin-1").strip()
            if text[:7].lower() == "bearer ":
                return text[7:].strip()
    return None


async def handle(user: dict, msg: dict) -> dict | None:
    """Uma mensagem JSON-RPC. None: era uma notificação (sem resposta)."""
    rid, method, params = msg.get("id"), msg.get("method"), msg.get("params") or {}
    if "id" not in msg:
        return None  # notifications/initialized e afins
    if method == "initialize":
        version = params.get("protocolVersion") if isinstance(params, dict) else None
        return _result(rid, {
            "protocolVersion": version if isinstance(version, str) else PROTOCOL,
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": "upkeeper-pilot", "title": "Upkeeper AI player", "version": "0.1.0"},
            "instructions": tools.INSTRUCTIONS,
        })  # fmt: skip
    if method == "ping":
        return _result(rid, {})
    if method == "tools/list":
        return _result(rid, {"tools": tools.tool_list()})
    if method == "tools/call":
        name = params.get("name") if isinstance(params, dict) else None
        if name not in {t[0] for t in tools.TOOLS}:
            return _error(rid, -32602, f"Unknown tool: {name}")
        if not _allow(user["user_id"]):
            out, ok = "Too many calls: slow down a little.", False
        else:
            try:
                out, ok = await tools.call(user, name, params.get("arguments") or {}), True
            except tools.Refused as err:
                out, ok = str(err), False
            except Exception:
                log.exception("pilot: erro na ferramenta %s", name)
                out, ok = "Server error. Try again.", False
        text = out if isinstance(out, str) else json.dumps(out, ensure_ascii=False, default=str)
        structured = {"ok": ok, "result": out} if ok else {"ok": False, "error": out}
        return _result(rid, {"content": [{"type": "text", "text": text}], "structuredContent": structured,
                             "isError": not ok})  # fmt: skip
    return _error(rid, -32601, f"Method not found: {method}")


async def app(scope, receive, send) -> None:
    if scope["method"] == "OPTIONS":
        await _send(send, 204, None, [(b"allow", b"POST")])
        return
    if scope["method"] != "POST":
        await _send(send, 405, {"error": "Use POST (MCP Streamable HTTP, JSON responses)."}, [(b"allow", b"POST")])
        return
    user = await keys.owner_of(_bearer(scope) or "")
    if user is None:
        await _send(send, 401, _error(None, -32001, "Unknown or revoked key. Create one in My account → My AI."),
                    [(b"www-authenticate", b'Bearer realm="upkeeper"')])  # fmt: skip
        return
    if user.get("not_supporter"):
        # A chave é válida: 403 sem WWW-Authenticate, para o cliente não tentar outro login
        await _send(send, 403, _error(None, -32003, "My AI is for Upkeeper supporters, and this account's support "
                                      "is not active. Your key is kept: it works again when the support is renewed."))  # fmt: skip
        return
    body = await _read(receive)
    if body is None:
        await _send(send, 413, _error(None, -32600, "Request too large."))
        return
    try:
        msg = json.loads(body)
    except ValueError:
        await _send(send, 400, _error(None, -32700, "Parse error."))
        return
    if isinstance(msg, list):  # lote (versões antigas do protocolo)
        out = [r for r in [await handle(user, m) for m in msg if isinstance(m, dict)] if r is not None]
        await _send(send, 200 if out else 202, out or None)
        return
    if not isinstance(msg, dict):
        await _send(send, 400, _error(None, -32600, "Invalid request."))
        return
    out = await handle(user, msg)
    await _send(send, 202 if out is None else 200, out)
