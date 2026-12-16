"""
Símbolos próprios: um emoji e um nome que a pessoa inventa ("🔥 Queimando") para marcar cartas do
campo, além dos que já vêm prontos (state.SYMBOLS).

Na carta o símbolo vai inteiro, como texto ("c:🔥:Queimando"): assim todos na mesa (e o replay) veem
o desenho e o nome sem precisar da lista de quem criou. A lista fica guardada na conta, só para o menu.
"""

import unicodedata

MAX_MINE = 24  # símbolos guardados por pessoa
NAME_MAX = 20
EMOJI_MAX = 10  # em code points (uma família com tons de pele passa de 7)
PREFIX = "c:"


def clean(emoji, name) -> tuple[str, str] | None:
    """Emoji e nome limpos; None se não servem (emoji com letra ou espaço, nome vazio ou longo)."""
    if not isinstance(emoji, str) or not isinstance(name, str):
        return None
    emoji = emoji.strip()
    name = " ".join("".join(c for c in name if unicodedata.category(c)[0] != "C").split())
    if not 1 <= len(emoji) <= EMOJI_MAX or not 1 <= len(name) <= NAME_MAX:
        return None
    # Emoji: algum símbolo fora do ASCII, sem letras, espaços nem controles (ZWJ e tags são "Cf")
    kinds = [unicodedata.category(c) for c in emoji]
    if any(k[0] in "LZ" or k in ("Cc", "Cs", "Co", "Cn") for k in kinds):
        return None
    if not any(k[0] == "S" and ord(c) > 127 for c, k in zip(emoji, kinds)) and "\u20e3" not in emoji:
        return None
    if ":" in emoji:
        return None
    return emoji, name


def parse(symbol) -> str | None:
    """Símbolo próprio vindo do navegador, já limpo ("c:🔥:Queimando"); None se não é um."""
    if not isinstance(symbol, str) or not symbol.startswith(PREFIX):
        return None
    emoji, sep, name = symbol[len(PREFIX) :].partition(":")
    found = clean(emoji, name) if sep else None
    return f"{PREFIX}{found[0]}:{found[1]}" if found else None


def clean_list(items) -> list[dict] | None:
    """A lista da pessoa, limpa e sem repetidos; None se algum item não serve ou passa do limite."""
    if not isinstance(items, list) or len(items) > MAX_MINE:
        return None
    out: list[dict] = []
    for item in items:
        found = clean(item.get("emoji"), item.get("name")) if isinstance(item, dict) else None
        if not found:
            return None
        row = {"emoji": found[0], "name": found[1]}
        if row not in out:
            out.append(row)
    return out
