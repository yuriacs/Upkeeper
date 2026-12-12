"""
Enquete do mês dos apoiadores.

O admin cria a enquete do mês (pergunta e de 2 a 6 opções) no painel; ela aparece na página Apoie
para todos, mas só vota quem é apoiador agora ou Fundador. Cada conta vota uma vez e pode trocar o
voto até o fim do mês. Ao criar, o bot avisa no #apoiadores; na virada do mês (varredura de hora em
hora, discord_roles.hourly), o resultado sai no #novidades. Nada de texto escrito por jogador.
"""

import logging

from django.db.models import Count
from django.utils import timezone

from .models import SupporterPoll, SupporterPollVote

log = logging.getLogger(__name__)

MAX_OPTIONS = 6
OPTION_MAX = 80


class PollError(Exception):
    pass


def this_month():
    return timezone.localdate().replace(day=1)


def current() -> SupporterPoll | None:
    return SupporterPoll.objects.filter(month=this_month()).first()


def can_vote(user) -> bool:
    from . import supporter

    if not user or not user.is_authenticated:
        return False
    return supporter.is_active(user) or supporter.is_founder(user)


def counts(poll: SupporterPoll) -> list[int]:
    found = dict(poll.votes.values_list("option").annotate(n=Count("id")))
    return [found.get(i, 0) for i in range(len(poll.options))]


def view(poll: SupporterPoll | None, user) -> dict | None:
    """O que a página mostra. As contagens aparecem depois de votar (e para o admin)."""
    if poll is None:
        return None
    mine = None
    if user and user.is_authenticated:
        mine = SupporterPollVote.objects.filter(poll=poll, user=user).values_list("option", flat=True).first()
    show = mine is not None or (user and user.is_authenticated and user.is_staff)
    return {
        "id": poll.pk,
        "month": poll.month.isoformat(),
        "question": poll.question,
        "options": poll.options,
        "counts": counts(poll) if show else None,
        "voted": mine,
        "can_vote": can_vote(user),
    }


def vote(poll: SupporterPoll, user, option) -> None:
    if not can_vote(user):
        raise PollError("not_supporter")
    if poll.month != this_month():
        raise PollError("closed")
    if not isinstance(option, int) or isinstance(option, bool) or not 0 <= option < len(poll.options):
        raise PollError("bad_option")
    SupporterPollVote.objects.update_or_create(poll=poll, user=user, defaults={"option": option})


def clean(question, options) -> tuple[str, list[str]]:
    q = (question or "").strip() if isinstance(question, str) else ""
    opts = [o.strip()[:OPTION_MAX] for o in options if isinstance(o, str) and o.strip()] if isinstance(options, list) else []
    if not q or len(q) > 200:
        raise PollError("bad_question")
    if not 2 <= len(opts) <= MAX_OPTIONS or len(set(opts)) != len(opts):
        raise PollError("bad_options")
    return q, opts


def save(question, options) -> SupporterPoll:
    """Cria a enquete do mês ou troca o texto dela (só enquanto ninguém votou)."""
    q, opts = clean(question, options)
    poll = current()
    if poll is None:
        poll = SupporterPoll.objects.create(month=this_month(), question=q, options=opts)
    else:
        if poll.votes.exists():
            raise PollError("has_votes")
        poll.question, poll.options = q, opts
        poll.save(update_fields=["question", "options"])
    from . import discord_posts

    try:
        discord_posts.poll_announce(poll)  # aviso no #apoiadores: o Discord fora do ar não impede a enquete
    except Exception:
        log.warning("discord: falha ao avisar a enquete", exc_info=True)
    return poll
