"""
Atalhos de carta: lê o texto oficial (oracle) e reconhece habilidades comuns que dá para fazer com
um clique, sem motor de regras. A mesa continua manual: o jogador escolhe usar o atalho, e o
servidor só executa o que o texto diz (buscar terreno e embaralhar, criar fichas, marcadores em
todas as suas criaturas, comprar, moer, vidência, drenar, ganhar vida, destruir tudo, destruir ou
exilar um alvo, devolver do cemitério, olhar o topo, marcadores na própria carta, +N/+N até o fim
do turno, cópia de uma criatura, um jogador perde vida).

Cada carta guarda uma lista curta de atalhos ("acts") calculada ao carregar o deck. O que não
encaixa com certeza num modelo fica sem atalho: melhor nenhum botão que um botão errado.

Também daqui: se a carta entra virada ("This land enters tapped.") ou com marcadores ("enters with
two +1/+1 counters on it") e os gatilhos de manutenção, combate e etapa final, que a mesa mostra
como lembrete na hora certa (sem executar nada).
"""

import re

WORDS = {
    "a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "nine": 9, "ten": 10,
}  # fmt: skip
NUM = r"(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)"
# Quantidade que depende do jogo (X, "that many"): o atalho pergunta ao jogador (n = 0)
ANY_N = rf"(?:{NUM}|X|that many|a number of)"
LAND_SUBTYPES = ("Plains", "Island", "Swamp", "Mountain", "Forest", "Desert", "Gate", "Cave", "Town", "Sphere")
CARD_TYPES = ("creature", "artifact", "enchantment", "instant", "sorcery", "planeswalker", "land", "battle")
MAX_ACTS = 5
MAX_N = 20
# A própria carta, depois de trocar o nome dela por "~" (o texto novo diz "this creature")
SELF = (
    r"(?:~|this (?:creature|artifact|enchantment|land|permanent|planeswalker|vehicle|equipment|saga|battle"
    r"|spacecraft))"
)
# Tipo de marcador: +1/+1, -1/-1 ou uma palavra (charge, shield, stun, lore...)
COUNTER = r"(?P<c>\+1/\+1|-1/-1|[a-z]{2,16})"
NOT_COUNTER = {"additional", "more", "extra", "the", "that", "those", "each", "number", "of"}


def _num(word: str) -> int | None:
    word = word.lower()
    n = int(word) if word.isdigit() else WORDS.get(word)
    return n if n is not None and 1 <= n <= MAX_N else None


def _counter_kind(word: str) -> str | None:
    """'+1/+1' fica igual; 'charge' vira 'Charge' (como no menu de marcadores da mesa)."""
    if word in ("+1/+1", "-1/-1"):
        return word
    return None if word in NOT_COUNTER else word.capitalize()


def _abilities(text: str) -> list[str]:
    """
    Habilidades da frente da carta, uma por linha, sem os lembretes entre parênteses e sem o que
    vem entre aspas (habilidade dada a outra coisa: 'tokens with "When this token dies..."').
    """
    front = (text or "").split("\n//\n")[0]
    out = []
    for line in front.splitlines():
        line = re.sub(r"\([^)]*\)|\"[^\"]*\"", "", line).strip()
        if line:
            out.append(line)
    return out


def _names(name: str) -> list[str]:
    """O nome e os jeitos curtos de o texto falar da carta ("Animar" em "Animar, Soul of Elements")."""
    out = []
    for face in (name or "").split(" // "):
        for n in (face.strip(), face.split(",")[0].strip()):
            if len(n) >= 3 and n not in out:
                out.append(n)
    return sorted(out, key=len, reverse=True)


def _named(line: str, name: str) -> str:
    """
    Troca o nome da carta por "~" (o texto antigo diz "Nantuko Husk gets +2/+2"; o novo, "this
    creature gets"). "Until end of turn, X gets +1/+1" vira "X gets +1/+1 until end of turn".
    """
    for n in _names(name):
        line = re.sub(rf"(?<!\w){re.escape(n)}(?!\w)", "~", line)
    return re.sub(r"(^|[.:,] )[Uu]ntil end of turn, ([^.]*?)\.", r"\1\2 until end of turn.", line)


# Alvos que o atalho entende ("target artifact or enchantment"): tipos de carta, "nonland" e "permanent"
TARGET_WHAT = {
    "creature": ["creature"], "artifact": ["artifact"], "enchantment": ["enchantment"], "land": ["land"],
    "planeswalker": ["planeswalker"], "permanent": ["permanent"], "nonland permanent": ["nonland"],
    "artifact or enchantment": ["artifact", "enchantment"], "creature or planeswalker": ["creature", "planeswalker"],
    "artifact or creature": ["artifact", "creature"], "creature or enchantment": ["creature", "enchantment"],
    "artifact, enchantment, or planeswalker": ["artifact", "enchantment", "planeswalker"],
    "artifact, creature, or enchantment": ["artifact", "creature", "enchantment"],
}  # fmt: skip
TARGET_CTL = {"": None, " an opponent controls": "opp", " you don't control": "opp", " you control": "you"}
# O que pode vir depois do alvo sem mudar o efeito ("Exile target creature. Its controller gains...");
# "until this enchantment leaves the battlefield" (Oblivion Ring): a volta fica para o jogador
_TAIL = re.compile(r"(?:$|,? then\b|,? and (?!target|each|all|up to)| until (?:~|this \w+) leaves the battlefield)")
# "another target", "up to one other target": a própria carta não serve, o jogador escolhe outra
_OTHER = r"(?:up to one )?(?:other |another )?"


def _target_of(rest: str) -> tuple[list[str], str | None] | None:
    """'artifact or enchantment an opponent controls' → (["artifact", "enchantment"], "opp")."""
    # Quem escolhe o alvo é o jogador: "nonblack", "attacking", "tapped" só restringem a escolha
    rest = re.sub(r"^(?:(?:non(?!land permanent)-?\w+|attacking|blocking|tapped|untapped|attacking or blocking),? )+", "", rest)
    for what in sorted(TARGET_WHAT, key=len, reverse=True):
        if not rest.startswith(what):
            continue
        tail = rest[len(what) :]
        for ctl in sorted(TARGET_CTL, key=len, reverse=True):
            if tail.startswith(ctl) and _TAIL.match(tail[len(ctl) :]):
                return TARGET_WHAT[what], TARGET_CTL[ctl]
        return None
    return None


_TARGET_DO = re.compile(rf"\b(?P<do>destroy|exile|tap|untap) {_OTHER}target (?P<rest>[^.;]*)")
# Sai e volta na hora (Ephemerate, Conjurer's Closet); "at the beginning of the next end step" fica de fora
_BLINK = re.compile(
    rf"\bexile {_OTHER}target (?P<rest>[^.;]*?)(?:,? then|\.) return (?:it|that card) to the battlefield"
    r"(?P<tapped> tapped)? under (?:its owner's|your) control(?P<after>[^.;]*)"
)
_BOUNCE = re.compile(rf"\breturn {_OTHER}target (?P<rest>[^.;]*?) to its owner's hand(?P<after>[^.;]*)")
# "Return a land you control to its owner's hand" (terrenos-karoo): sem alvo, o jogador escolhe uma sua
_BOUNCE_OWN = re.compile(r"\breturn (?:a|an) (?P<rest>[^.;]*? you control) to its owner's hand(?P<after>[^.;]*)")
_TARGET_COUNTERS = re.compile(rf"\bput (?P<n>{NUM}|x) {COUNTER} counters? on {_OTHER}target (?P<rest>[^.;]*)")
_DAMAGE = re.compile(
    r"\bdeals? (?P<n>\d+|x) damage to (?P<to>any target|each opponent|target (?:player|opponent)(?: or planeswalker)?)"
    r"(?P<after>[^.;]*)"
)
# +N/+N até o fim do turno ("and gains flying": a habilidade fica com o jogador; "for each": quantas vezes)
_PUMP = (
    r"gets? (?P<p>[+-]\d+)/(?P<t>[+-]\d+)(?P<each> for each [^.;]*?)?(?: and (?:gains?|has) [^.;]*?)? "
    r"until end of turn(?P<after>[^.;]*)"
)
_TARGET_PUMP = re.compile(rf"\b{_OTHER}target (?P<rest>[^.;]*?) {_PUMP}")
_COPY = re.compile(
    rf"\bcreate (?P<n>{NUM}) tokens? that(?:'s| are) (?:a )?cop(?:y|ies) of {_OTHER}target (?P<rest>[^.;]*)"
)
# "loses 2 life", "loses X life", "loses life equal to...": quanto (n) ou "eq" (o jogador diz)
LIFE_N = rf"(?:(?P<n>{NUM}|x) life|(?P<eq>life equal to))(?P<after>[^.;]*)"
_LOSE = re.compile(rf"\btarget (?:player|opponent) loses {LIFE_N}")


def _life_n(m: re.Match) -> int | None:
    """Quanto de vida num LIFE_N: 0 quando depende do jogo (X, "equal to", "for each")."""
    if m.group("eq") or m.group("n") == "x" or m.group("after").startswith(" for each"):
        return 0
    return _num(m.group("n"))


def _with_ctl(act: dict, ctl: str | None) -> dict:
    if ctl:
        act["ctl"] = ctl
    return act


def _pump_n(m: re.Match) -> dict:
    """+N/+N de um _PUMP; "for each ..." pergunta quantas vezes (n = 0)."""
    act = {"p": int(m.group("p")), "t": int(m.group("t"))}
    if m.group("each") or m.group("after").startswith(" for each"):
        act["n"] = 0
    return act


def _targeted(line: str) -> list[dict]:
    """
    Efeitos num alvo: destruir, exilar, devolver à mão, virar, desvirar, marcadores, +N/+N até o fim
    do turno, cópia (ficha), dano ou perda de vida de um jogador.
    """
    out = []
    low = line.lower()
    for m in _TARGET_DO.finditer(low):
        found = _target_of(m.group("rest"))
        # "Exile target creature. Return it to the battlefield...": a carta volta, não é exilar
        if m.group("do") == "exile" and re.search(r"\breturn (?:it|that card|them|those cards)\b", low[m.start() :]):
            continue
        if found:
            out.append(_with_ctl({"k": "target", "do": m.group("do"), "what": found[0]}, found[1]))
    m = _BLINK.search(low)
    if m and not m.group("after").strip():
        found = _target_of(m.group("rest"))
        if found:
            act = _with_ctl({"k": "target", "do": "blink", "what": found[0]}, found[1])
            if m.group("tapped"):
                act["tapped"] = True
            out.append(act)
    # "Return a land you control to its owner's hand: ..." no custo não é o efeito
    effect = low.partition(":")[2] if re.match(r"^[^\"]{0,90}:", low) else low
    m = _BOUNCE.search(low) or _BOUNCE_OWN.search(effect)
    if m and not m.group("after").strip():
        found = _target_of(m.group("rest"))
        if found:
            out.append(_with_ctl({"k": "target", "do": "bounce", "what": found[0]}, found[1]))
    m = _TARGET_COUNTERS.search(low)
    if m:
        found = _target_of(m.group("rest"))
        n = 0 if m.group("n") == "x" else _num(m.group("n"))
        c = _counter_kind(m.group("c"))
        if found and n is not None and c:
            act = {"k": "target", "do": "counters", "what": found[0], "n": n, "c": c}
            out.append(_with_ctl(act, found[1]))
    m = re.search(r"\bbolster (?P<n>\d+)\b", low)
    if m and _num(m.group("n")):
        out.append({"k": "target", "do": "counters", "what": ["creature"], "n": _num(m.group("n")), "c": "+1/+1", "ctl": "you"})
    m = _TARGET_PUMP.search(low)
    if m:
        found = _target_of(m.group("rest"))
        if found and found[0] == ["creature"]:
            out.append(_with_ctl({"k": "target", "do": "pump", "what": found[0], **_pump_n(m)}, found[1]))
    m = _COPY.search(low)
    if m and _num(m.group("n")):
        rest = re.sub(r",? except\b.*$", "", m.group("rest"))
        token = " token" in rest
        found = _target_of(rest.replace(" token", ""))
        if found:
            act = _with_ctl({"k": "target", "do": "copy", "what": found[0]}, found[1])
            if token:
                act["token"] = True
            if _num(m.group("n")) > 1:
                act["n"] = _num(m.group("n"))
            out.append(act)
    if re.search(r"\bpopulate\b", low):  # cópia de uma ficha de criatura sua
        out.append({"k": "target", "do": "copy", "what": ["creature"], "ctl": "you", "token": True})
    m = _DAMAGE.search(low)
    # "deals 2 damage to any target and 2 damage to you": o resto da frase fica para o jogador
    if m and not re.search(r"\bdamage\b", m.group("after")):
        # "for each creature card in your graveyard": quanto depende da mesa, o jogador diz
        n = 0 if m.group("n") == "x" or m.group("after").startswith(" for each") else _num(m.group("n"))
        if n is not None:
            # A cada oponente é igual a perder vida (drenar sem ganhar); num alvo, o jogador escolhe quem
            out.append({"k": "drain", "n": n} if m.group("to") == "each opponent" else {"k": "damage", "n": n})
    m = _LOSE.search(low)
    if m:
        n = _life_n(m)
        if n is not None:
            act = {"k": "lose", "n": n}
            gain = re.match(rf" and you gain (?P<g>{NUM}) life", m.group("after"))
            if gain and _num(gain.group("g")):
                act["gain"] = _num(gain.group("g"))
            out.append(act)
    return out


_SELF_COUNTERS = re.compile(rf"\bput (?P<n>{NUM}|x|that many|a number of) {COUNTER} counters? on {SELF}(?P<after>[^.;]*)")
_SELF_PUMP = re.compile(rf"(?:^|[.:,] |\bthen |\band ){SELF} {_PUMP}")
_SELF_COPY = re.compile(rf"\bcreate (?P<n>{NUM}) tokens? that(?:'s| are) (?:a )?cop(?:y|ies) of {SELF}\b")


def _self(line: str) -> list[dict]:
    """Na própria carta (ela precisa estar no campo): marcadores, +N/+N até o fim do turno, cópia."""
    out = []
    low = line.lower()
    m = _SELF_COUNTERS.search(low)
    if m:
        c = _counter_kind(m.group("c"))
        many = m.group("n") in ("x", "that many", "a number of") or m.group("after").startswith(" for each")
        n = 0 if many else _num(m.group("n"))
        if c and n is not None:
            out.append({"k": "self", "do": "counters", "n": n, "c": c})
    else:
        # Monstrosity 3, Adapt 2 (só se ainda não fez: isso o jogador sabe)
        m = re.search(r"\b(?:monstrosity|adapt) (?P<n>\d+|x)\b", low)
        if m:
            n = 0 if m.group("n") == "x" else _num(m.group("n"))
            if n is not None:
                out.append({"k": "self", "do": "counters", "n": n, "c": "+1/+1"})
    if re.fullmatch(r"outlast (?:\{[^}]+\})+", low):  # o custo inclui virar
        out.append({"k": "self", "do": "counters", "n": 1, "c": "+1/+1", "tap": True})
    m = _SELF_PUMP.search(low)
    if m:
        out.append({"k": "self", "do": "pump", **_pump_n(m)})
    m = _SELF_COPY.search(low)
    if m and _num(m.group("n")):
        act = {"k": "self", "do": "copy"}
        if _num(m.group("n")) > 1:
            act["n"] = _num(m.group("n"))
        out.append(act)
    return out


_TEAM_PUMP = re.compile(
    r"(?:^|[.:,] |\bthen |\band )(?:(?P<all>all creatures)|(?P<other>other )?creatures (?P<who>you control|your opponents control)) "
    r"get (?P<p>[+-]\d+)/(?P<t>[+-]\d+)(?: and (?:gain|have) [^.;]*?)? until end of turn"
)


def _team(line: str) -> dict | None:
    """'Creatures you control get +1/+1 until end of turn' (ou as dos oponentes, ou todas)."""
    m = _TEAM_PUMP.search(line.lower())
    if not m:
        return None
    act = {"k": "team", "do": "pump", "p": int(m.group("p")), "t": int(m.group("t"))}
    if m.group("all"):
        act["who"] = "all"
    elif m.group("who") == "your opponents control":
        act["who"] = "opp"
    if m.group("other"):
        act["other"] = True
    return act


_REGROW = re.compile(
    r"\breturn (?P<count>target|up to (?:one|two|three) target) (?P<what>[a-z ]*?)cards? from your graveyard "
    r"to (?P<to>your hand|the battlefield)(?P<tapped> tapped)?(?P<after>[^.;]*)"
)
REGROW_WHAT = {
    "": [], "creature": ["creature"], "artifact": ["artifact"], "enchantment": ["enchantment"], "land": ["land"],
    "permanent": ["permanent"], "instant or sorcery": ["instant", "sorcery"], "creature or land": ["creature", "land"],
    "artifact or enchantment": ["artifact", "enchantment"], "artifact or creature": ["artifact", "creature"],
    "nonland permanent": ["nonland"],
}  # fmt: skip


def _regrow(line: str) -> dict | None:
    """'Return target creature card from your graveyard to your hand' (o jogador escolhe no cemitério)."""
    m = _REGROW.search(line.lower())
    if not m or m.group("after").strip() not in ("", "under your control"):
        return None
    what = m.group("what").strip()
    if what not in REGROW_WHAT:
        return None
    count = m.group("count")
    n = 1 if count == "target" else _num(count.split()[2])
    if not n:
        return None
    to = "hand" if m.group("to") == "your hand" else "field_tapped" if m.group("tapped") else "field"
    act = {"k": "regrow", "n": n, "to": to}
    if REGROW_WHAT[what]:
        act["types"] = REGROW_WHAT[what]
    if count != "target":
        act["upto"] = True
    return act


def _cost(line: str, name: str) -> dict:
    """Custo de uma habilidade ativada ("{T}, Pay 1 life, Sacrifice X: ..."): sacrificar, vida, virar."""
    cost, sep, _ = line.partition(":")
    if not sep or len(cost) > 120:
        return {}
    out = {}
    names = {name, name.split(",")[0]} if name else set()
    if re.search(r"Sacrifice (?:this \w+|it\b|~)", cost) or any(n and f"Sacrifice {n}" in cost for n in names):
        out["sac"] = True
    life = re.search(r"Pay (\d+) life", cost)
    if life:
        out["life"] = int(life.group(1))
    if "{T}" in cost:
        out["tap"] = True
    return out


_SEARCH = re.compile(
    rf"search your library for (?P<count>{NUM}|up to (?:one|two|three|four)) (?P<what>[^.]*?)cards?"
    r"(?: with different names)?(?P<rest>[^.]*(?:\.[^.]*?shuffle)?)",
    re.I,
)


def _search(line: str) -> dict | None:
    """'Search your library for ... card(s), put ... , then shuffle.'"""
    m = _SEARCH.search(line)
    if not m:
        return None
    count = m.group("count").lower()
    upto = count.startswith("up to")
    n = _num(count.split()[-1])
    if not n:
        return None
    what = m.group("what").strip()
    rest = m.group("rest").lower()
    # "basic land", "Forest or Plains", "Plains, Island, Swamp, or Mountain", "creature", "" (qualquer carta)
    if re.search(r"\b(?:with|named|that|mana value|power|toughness|of the chosen|from among|and/or)\b", what, re.I):
        return None
    words = re.sub(r"[,]|\bor\b|\band\b", " ", what).split()
    sub = [w for w in words if w in LAND_SUBTYPES]
    basic = any(w.lower() == "basic" for w in words)
    types = [w.lower() for w in words if w.lower() in CARD_TYPES]
    known = {w for w in words if w in LAND_SUBTYPES or w.lower() in CARD_TYPES or w.lower() == "basic"}
    if set(words) - known:
        return None  # algo que o modelo não entende ("legendary", "Equipment", "snow"...)
    if re.search(r"\bone(?: of them)? onto the battlefield", rest) and "other into your hand" in rest:
        to = ["field_tapped" if "battlefield tapped" in rest else "field", "hand"]
        if n != 2:
            return None
    elif "onto the battlefield" in rest:
        to = ["field_tapped" if "battlefield tapped" in rest else "field"]
    elif "into your hand" in rest:
        to = ["hand"]
    elif "on top of your library" in rest or "on top" in rest:
        to = ["top"]
    else:
        return None
    act = {"k": "search", "n": n, "to": to}
    if upto:
        act["upto"] = True
    if sub:
        act["sub"] = sub
    if basic:
        act["basic"] = True
    if types:
        act["types"] = types
    if "shuffle" not in rest:
        act["noshuffle"] = True
    return act


_TOKENS = re.compile(
    rf"\b[Cc]reate (?P<n>{ANY_N}) (?P<tapped>tapped )?(?:(?P<p>\d+)/(?P<t>\d+) )?"
    r"(?P<colors>(?:(?:white|blue|black|red|green|colorless)(?:,? and |, | ))*)"
    r"(?P<name>[A-Z][A-Za-z']*(?: [A-Z][A-Za-z']*)*) (?:(?:legendary |snow )?(?:artifact |enchantment )*(?:creature )?)?tokens?\b",
)
COLOR_CODE = {"white": "w", "blue": "u", "black": "b", "red": "r", "green": "g", "colorless": "c"}


def _tokens(line: str) -> dict | None:
    m = _TOKENS.search(line)
    if not m:
        return None
    word = m.group("n")
    n = _num(word) if word not in ("X", "that many", "a number of") else 0
    if n is None:
        return None
    if re.match(r"[^.]*? for each\b", line[m.end() :]):
        n = 0  # "for each land you control": quantos depende da mesa
    act = {"k": "tokens", "n": n, "name": m.group("name")}
    if m.group("p"):
        act["p"], act["t"] = m.group("p"), m.group("t")
    colors = "".join(COLOR_CODE[c] for c in re.findall(r"white|blue|black|red|green|colorless", m.group("colors")))
    if colors:
        act["c"] = colors
    if m.group("tapped"):
        act["tapped"] = True
    return act


# Começo de uma frase do efeito: "Draw a card", ", then draw", "and you may draw", "you draw"
_START = r"(?:^|[.:,] |\bthen |\band )"


def _simple(line: str) -> list[dict]:
    """Comprar, moer, vidência, marcadores em todas as suas criaturas, drenar, ganhar vida, destruir tudo."""
    out = []
    low = line.lower()
    m = re.search(rf"put (?P<n>{NUM}) \+1/\+1 counters? on each (?P<other>other )?creature you control", low)
    if m and _num(m.group("n")):
        act = {"k": "counters", "n": _num(m.group("n"))}
        if m.group("other"):
            act["other"] = True
        out.append(act)
    # Só você compra ("draw two cards", "you may draw a card"); "draws" é de outro ("each player discards
    # their hand, then draws..."), e "each player draws" mexe na mão dos outros
    m = re.search(rf"{_START}(?:you )?(?:may )?draw (?P<n>a card|{NUM} cards|x cards|cards equal to)(?P<after>[^.;]*)", low)
    if m and not re.search(r"(?:each|target|that) (?:player|opponent)s? (?:\w+ )?draws?", low):
        many = m.group("n") in ("x cards", "cards equal to") or m.group("after").startswith(" for each")
        n = 0 if many else 1 if m.group("n") == "a card" else _num(m.group("n").split()[0])
        if n is not None:
            out.append({"k": "draw", "n": n})
    else:
        # "Target player draws two cards" (Sign in Blood): quase sempre é você; o atalho compra para quem usa
        m = re.search(rf"{_START}target player draws (?P<n>a card|{NUM} cards)\b", low)
        if m and "each player" not in low:
            n = 1 if m.group("n") == "a card" else _num(m.group("n").split()[0])
            if n:
                out.append({"k": "draw", "n": n})
    m = re.search(r"\binvestigate(?P<twice> twice)?\b", low)
    if m:
        out.append({"k": "tokens", "n": 2 if m.group("twice") else 1, "name": "Clue"})
    m = re.search(rf"\blook at the top (?P<n>{NUM}) cards? of your library", low)
    if m and _num(m.group("n")):
        out.append({"k": "look", "n": _num(m.group("n"))})
    m = re.search(rf"(?:{_START}(?:you )?|\byou )(?:may )?mill (?P<n>{NUM}) cards?", low)
    if m and _num(m.group("n")):
        out.append({"k": "mill", "n": _num(m.group("n"))})
    m = re.search(r"\b(?P<k>scry|surveil) (?P<n>\d+)", low)
    if m and _num(m.group("n")):
        out.append({"k": m.group("k"), "n": _num(m.group("n"))})
    m = re.search(rf"each opponent loses {LIFE_N}", low)
    if m:
        n = _life_n(m)
        if n is not None:
            act = {"k": "drain", "n": n}
            gain = re.search(rf"you gain (?P<g>{NUM}|x) life", low)
            if gain and gain.group("g") == "x":
                act["gain_x"] = True  # "each opponent loses X life and you gain X life"
            elif gain and _num(gain.group("g")):
                act["gain"] = _num(gain.group("g"))
            elif "you gain life equal to the life lost" in low:
                act["gain_lost"] = True
            out.append(act)
    else:
        m = re.search(rf"\byou (?:may )?gain {LIFE_N}", low)
        if m:
            n = _life_n(m)
            if n is not None:
                out.append({"k": "gain", "n": n})
    m = re.search(
        r"\b(?P<how>destroy|exile) all (?P<other>other )?(?P<what>creatures|artifacts and enchantments|artifacts|enchantments|nonland permanents)\b",
        low,
    )
    if m and "you control" not in low[m.end() : m.end() + 20]:
        what = {
            "creatures": ["creature"],
            "artifacts": ["artifact"],
            "enchantments": ["enchantment"],
            "artifacts and enchantments": ["artifact", "enchantment"],
            "nonland permanents": ["nonland"],
        }[m.group("what")]
        act = {"k": "wipe", "to": "exile" if m.group("how") == "exile" else "graveyard", "what": what}
        if m.group("other"):
            act["other"] = True
        out.append(act)
    return out


# Exilar do topo para jogar depois ("Exile the top two cards of your library. Until end of turn, you may play them.");
# virada para baixo fica de fora (o exílio da mesa é aberto)
_IMPULSE = re.compile(rf"\bexile the top (?:(?P<n>{NUM}|x) cards|card) of your library(?P<after>[^.;]*)")
# "Counter target noncreature spell": anula o topo da pilha. "Unless its controller pays" fica de fora,
# e "if that spell is countered this way, exile it instead" manda para o exílio
_COUNTER = re.compile(r"\bcounter target (?P<what>[a-z ,]*?)(?P<kind>spell|ability)\b(?P<after>[^.;]*)")
COLOR_WORDS = {"white", "blue", "black", "red", "green", "multicolored", "monocolored", "colorless"}
SPELL_WORDS = {*CARD_TYPES, "permanent", *(f"non{t}" for t in CARD_TYPES)}
# "Put target attacking creature on the bottom of its owner's library", "The owner of target permanent shuffles it..."
_TUCK = re.compile(rf"\bput {_OTHER}target (?P<rest>[^.;]*?) on (?P<pos>top|the bottom) of its owner's library")
_SHUFFLE_IN = re.compile(
    rf"\b(?:the owner of {_OTHER}target (?P<rest>[^.;]*?) shuffles it into their library"
    rf"|{_OTHER}target (?P<rest2>[a-z ]+?)'s owner shuffles it into their library"
    rf"|shuffle {_OTHER}target (?P<rest3>[^.;]*?) into its owner's library)"
)
UNTAP_WHAT = {
    "creatures": ["creature"], "lands": ["land"], "artifacts": ["artifact"], "permanents": ["permanent"],
    "nonland permanents": ["nonland"], "artifacts and creatures": ["artifact", "creature"],
}  # fmt: skip
_UNTAP_ALL = re.compile(
    rf"{_START}(?:you may )?untap all (?P<other>other )?(?P<what>{'|'.join(sorted(UNTAP_WHAT, key=len, reverse=True))}) you control\b"
)
# "You become the monarch" é efeito; "whenever you become the monarch", condição de outra habilidade
_HELPER = re.compile(r"(?<!whenever )(?<!when )(?<!if )\byou (?P<h>become the monarch|take the initiative)\b")
HELPERS = {"become the monarch": "The Monarch", "take the initiative": "The Initiative"}
# "It connives" (comprar uma; descartar fica com o jogador). "Connives X" e "target creature connives"
# (o dono dela compra, pode ser outro) ficam de fora
_CONNIVE = re.compile(rf"{_START}(?:~|it|he|she|target [a-z]+ you control) connives(?=$|[.,;])")


def _more(line: str) -> list[dict]:
    """
    Exilar do topo, anular o topo da pilha, mandar um alvo para o grimório, desvirar tudo de um
    tipo, virar o monarca (ou pegar a iniciativa) e "connive".
    """
    out = []
    low = line.lower()
    m = _IMPULSE.search(low)
    if m and not re.search(r"face.down", m.group("after")):
        many = m.group("n") == "x" or m.group("after").startswith(" for each")  # "for each present vote"
        n = 0 if many else 1 if m.group("n") is None else _num(m.group("n"))
        if n is not None:
            out.append({"k": "impulse", "n": n})
    counter = _counter(low)
    if counter:
        out.append(counter)
    for rx, pos in ((_TUCK, None), (_SHUFFLE_IN, "shuffle")):
        m = rx.search(low)
        if not m:
            continue
        rest = next(g for g in (m.groupdict().get(k) for k in ("rest", "rest2", "rest3")) if g)
        found = _target_of(rest)
        if found:
            where = pos or ("top" if m.group("pos") == "top" else "bottom")
            out.append(_with_ctl({"k": "target", "do": "tuck", "what": found[0], "pos": where}, found[1]))
    m = _UNTAP_ALL.search(low)
    if m:
        act = {"k": "untap", "what": UNTAP_WHAT[m.group("what")]}
        if m.group("other"):
            act["other"] = True
        out.append(act)
    m = _HELPER.search(low)
    if m:
        out.append({"k": "helper", "name": HELPERS[m.group("h")]})
    if _CONNIVE.search(low):
        out.append({"k": "draw", "n": 1})
    return out


def _counter(low: str) -> dict | None:
    """
    Anular: {"k": "counter"} com o que serve ("what": tipos, "noncreature"...; "ability": só
    habilidade; "any": mágica ou habilidade), "ctl": "opp" ("you don't control") e "to": "exile".
    Restrição que o modelo não confere ("legendary", "with mana value 4 or greater") fica com o jogador.
    """
    m = _COUNTER.search(low)
    if not m or "unless" in m.group("after"):
        return None
    act = {"k": "counter"}
    after = m.group("after")
    if "countered this way" in low[m.end() :]:
        if not re.search(r"countered this way, exile it instead", low):
            return None  # "put it on the bottom of its owner's library instead", "destroy that permanent"
        act["to"] = "exile"
    words = [w for w in re.sub(r",|\bor\b|\band\b", " ", m.group("what")).split() if w not in COLOR_WORDS]
    if m.group("kind") == "ability":
        act["ability"] = True  # "counter target activated or triggered ability" (Stifle)
    elif "ability" in after:
        act["any"] = True  # "counter target spell, activated ability, or triggered ability"
    elif words and all(w in SPELL_WORDS for w in words):
        act["what"] = words
    if after.startswith(" you don't control"):
        act["ctl"] = "opp"
    return act


KEYWORDS = {
    "search": ("search",), "tokens": ("create", "investigate"), "counters": ("+1/+1 counter",), "draw": ("draw", "connive"),
    "mill": ("mill",), "scry": ("scry",), "surveil": ("surveil",), "drain": ("loses", "damage"), "gain": ("gain",),
    "wipe": ("destroy all", "exile all"), "look": ("look at",), "regrow": ("from your graveyard",),
    "damage": ("damage",), "target": ("target", "return a", "populate", "bolster"), "lose": ("loses",),
    "self": ("put", "gets", "monstrosity", "adapt", "outlast", "create"), "team": ("creatures",),
    "impulse": ("exile the top",), "counter": ("counter target",), "untap": ("untap all",),
    "helper": ("monarch", "initiative"),
}  # fmt: skip


def parse(name: str, type_line: str, oracle_text: str) -> list[dict]:
    """Atalhos de uma carta, na ordem em que aparecem no texto (no máximo MAX_ACTS)."""
    if not oracle_text or "Basic Land" in (type_line or ""):
        return []
    acts: list[dict] = []
    for line in _abilities(oracle_text):
        line = _named(line, name)
        found = []
        search = _search(line)
        if search:
            found.append(search)
        tokens = _tokens(line)
        if tokens:
            found.append(tokens)
        if not search:  # o resto de uma linha de busca ("then shuffle") não vira outro atalho
            regrow = _regrow(line)
            if regrow:
                found.append(regrow)
            else:  # "return target card from your graveyard" não é devolver um alvo do campo
                found.extend(_targeted(line))
            found.extend(_self(line))
            team = _team(line)
            if team:
                found.append(team)
            found.extend(_more(line))
            simple = _simple(line)
            if any(a["k"] == "drain" for a in found):  # dano a cada oponente já virou "drenar"
                simple = [a for a in simple if a["k"] != "drain"]
            if any(a["k"] == "lose" and a.get("gain") for a in found):  # "loses 3 life and you gain 3 life"
                simple = [a for a in simple if a["k"] != "gain"]
            found.extend(simple)
        # Na ordem do texto (Preordain: vidência, depois comprar)
        low = line.lower()
        found.sort(key=lambda a: min((i for i in (low.find(w) for w in KEYWORDS[a["k"]]) if i >= 0), default=0))
        cost = _cost(line, name)
        for act in found:
            act.update(cost)
            if line.startswith(("•", "+ {")):
                act["mode"] = True  # um modo de "Choose one —" (ou de Spree): usar qualquer um gasta a mágica
            if act not in acts:
                acts.append(act)
    return acts[:MAX_ACTS]


_ENTERS_TAPPED = re.compile(
    r"(?:This (?:land|artifact|creature|permanent|enchantment)|~) enters(?: the battlefield)? tapped"
    r"(?: with (?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) [a-z+/\d-]+ counters? on it)?\."
)


def enters_tapped(name: str, oracle_text: str) -> bool:
    """'This land enters tapped.' sem condição (nada de "unless you control...")."""
    for line in _abilities(oracle_text):
        if name:
            line = line.replace(name, "~")
        if _ENTERS_TAPPED.fullmatch(line):
            return True
    return False


_ETB_COUNTERS = re.compile(
    rf"{SELF} enters(?: the battlefield)?(?: tapped)? with (?P<n>{NUM}) {COUNTER} counters? on it\."
)
# Palavras-chave que são "entra com N marcadores" (o lembrete entre parênteses some no _abilities)
ETB_KEYWORDS = {"modular": "+1/+1", "graft": "+1/+1", "fading": "Fade", "vanishing": "Time"}


def etb_counters(name: str, oracle_text: str) -> dict:
    """Marcadores com que a carta entra no campo: "enters with two +1/+1 counters on it" → {"+1/+1": 2}."""
    out = {}
    for line in _abilities(oracle_text):
        low = _named(line, name).lower()
        m = _ETB_COUNTERS.fullmatch(low)
        if m:
            c, n = _counter_kind(m.group("c")), _num(m.group("n"))
        else:
            m = re.fullmatch(r"(?P<k>modular|graft|fading|vanishing) (?P<n>\d+)", low)
            c, n = (ETB_KEYWORDS[m.group("k")], _num(m.group("n"))) if m else (None, None)
        if c and n:
            out[c] = out.get(c, 0) + n
    return out


# Gatilhos lembrados pela mesa: (começo da habilidade, quando, em que turno)
TRIGGERS = (
    ("at the beginning of your upkeep", "upkeep", "you"),
    ("at the beginning of each opponent's upkeep", "upkeep", "opp"),
    ("at the beginning of each upkeep", "upkeep", "each"),
    ("at the beginning of each player's upkeep", "upkeep", "each"),
    ("at the beginning of combat on your turn", "combat", "you"),
    ("at the beginning of each combat", "combat", "each"),
    ("at the beginning of your end step", "end", "you"),
    ("at the beginning of each opponent's end step", "end", "opp"),
    ("at the beginning of each end step", "end", "each"),
    ("at the beginning of each player's end step", "end", "each"),
    ("at the beginning of the end step", "end", "each"),
)
MAX_TRIGGERS = 3
MAX_TRIGGER_TEXT = 240


def triggers(oracle_text: str) -> list[dict]:
    """Gatilhos de manutenção, combate e etapa final: {"w": "upkeep", "who": "you", "text": a habilidade}."""
    out = []
    for line in _abilities(oracle_text):
        # Palavra de habilidade antes do travessão ("Raid — At the beginning of...") não muda o gatilho
        body = re.sub(r"^[A-Z][\w' ]{0,30} — ", "", line)
        low = body.lower()
        for start, when, who in TRIGGERS:
            if low.startswith(start):
                text = body if len(body) <= MAX_TRIGGER_TEXT else body[: MAX_TRIGGER_TEXT - 1] + "…"
                out.append({"w": when, "who": who, "text": text})
                break
    return out[:MAX_TRIGGERS]
