"""Opt-in moderator shipping and public-interaction scoring."""

from __future__ import annotations

from collections.abc import Iterable

import random

from cachetools import TTLCache

from config import config
from db.database import ormar_config
from db.models.shipping import ShippingInteraction, ShippingPair, ShippingProfile


GENDERS = frozenset({"male", "female"})
_recent_message_authors: TTLCache = TTLCache(maxsize=20000, ttl=86400)


async def init_shipping_storage() -> None:
    """Create only the feature's tables; never drop or rewrite existing data."""
    tables = [
        ShippingProfile.ormar_config.table,
        ShippingInteraction.ormar_config.table,
        ShippingPair.ormar_config.table,
    ]
    async with ormar_config.engine.begin() as connection:
        await connection.run_sync(ormar_config.metadata.create_all, tables=tables)


async def set_profile(user_id: int, gender: str) -> ShippingProfile:
    gender = gender.strip().lower()
    if gender not in GENDERS:
        raise ValueError("gender must be male or female")
    profile = await ShippingProfile.objects.get_or_none(user_id=user_id)
    if profile is None:
        return await ShippingProfile.objects.create(user_id=user_id, gender=gender, opted_in=True)
    await profile.update(gender=gender, opted_in=True)
    return profile


async def opt_out(user_id: int) -> None:
    profile = await ShippingProfile.objects.get_or_none(user_id=user_id)
    if profile is not None:
        await profile.update(opted_in=False)


async def get_profile(user_id: int) -> ShippingProfile | None:
    return await ShippingProfile.objects.get_or_none(user_id=user_id, opted_in=True)


async def record_interaction(chat_id: int, actor_id: int, target_id: int, weight: int = 1) -> None:
    """Count a visible reply/reaction only when both people opted in."""
    if actor_id == target_id or weight <= 0:
        return
    actor = await get_profile(actor_id)
    target = await get_profile(target_id)
    if actor is None or target is None or actor.gender == target.gender:
        return
    low, high = sorted((actor_id, target_id))
    row = await ShippingInteraction.objects.get_or_none(
        chat_id=chat_id, user_low=low, user_high=high
    )
    if row is None:
        await ShippingInteraction.objects.create(
            chat_id=chat_id, user_low=low, user_high=high, score=weight
        )
    else:
        await row.update(score=min(row.score + weight, 1000))


async def observe_message(message) -> None:
    """Learn only from public group replies; message text is never stored."""
    if (not config.shipping.enabled or message.from_user is None
            or not config.groups.is_main_group(message.chat.id)):
        return
    _recent_message_authors[(message.chat.id, message.message_id)] = message.from_user.id
    replied = message.reply_to_message
    if replied is not None and replied.from_user is not None:
        await record_interaction(message.chat.id, message.from_user.id, replied.from_user.id, weight=3)


async def observe_reaction(event) -> None:
    """Associate a visible reaction with a message author seen during this run."""
    if (not config.shipping.enabled or event.user is None or event.user.is_bot
            or not config.groups.is_main_group(event.chat.id) or not event.new_reaction):
        return
    target_id = _recent_message_authors.get((event.chat.id, event.message_id))
    if target_id is not None:
        await record_interaction(event.chat.id, event.user.id, target_id, weight=1)


async def interaction_scores(chat_ids: Iterable[int]) -> dict[tuple[int, int], int]:
    scores: dict[tuple[int, int], int] = {}
    for chat_id in chat_ids:
        rows = await ShippingInteraction.objects.filter(chat_id=chat_id).all()
        for row in rows:
            key = (row.user_low, row.user_high)
            scores[key] = scores.get(key, 0) + row.score
    return scores


async def previously_used(channel_id: int) -> set[tuple[int, int]]:
    rows = await ShippingPair.objects.filter(channel_id=channel_id).all()
    return {(row.user_low, row.user_high) for row in rows}


def select_pairings(
    initiator_id: int,
    eligible: dict[int, str],
    scores: dict[tuple[int, int], int],
    used: set[tuple[int, int]],
    max_pairs: int = 4,
) -> list[tuple[int, int]]:
    """Create several disjoint male/female pairs; initiator is always in pair one."""
    if max_pairs < 1 or eligible.get(initiator_id) not in GENDERS:
        return []

    def pair_key(a: int, b: int) -> tuple[int, int]:
        return tuple(sorted((a, b)))

    def rank(pair: tuple[int, int]) -> tuple[int, float]:
        key = pair_key(*pair)
        return (scores.get(key, 0), random.random())

    partners = [
        user_id for user_id, gender in eligible.items()
        if user_id != initiator_id
        and gender in GENDERS
        and gender != eligible[initiator_id]
        and pair_key(initiator_id, user_id) not in used
    ]
    if not partners:
        return []

    first_partner = max(partners, key=lambda user_id: rank((initiator_id, user_id)))
    chosen = [(initiator_id, first_partner)]
    remaining = set(eligible) - {initiator_id, first_partner}

    candidates = [
        (a, b)
        for a in remaining
        for b in remaining
        if a < b and eligible.get(a) in GENDERS
        and eligible.get(b) in GENDERS
        and eligible[a] != eligible[b]
        and pair_key(a, b) not in used
    ]
    candidates.sort(key=rank, reverse=True)
    for a, b in candidates:
        if len(chosen) >= max_pairs:
            break
        if a in remaining and b in remaining:
            chosen.append((a, b))
            remaining.remove(a)
            remaining.remove(b)
    return chosen


async def save_pairings(channel_id: int, pairs: list[tuple[int, int]]) -> None:
    for a, b in pairs:
        low, high = sorted((a, b))
        await ShippingPair.objects.create(channel_id=channel_id, user_low=low, user_high=high)


def select_any_pairings(
    user_ids: list[int],
    used: set[tuple[int, int]],
    max_pairs: int = 4,
) -> list[tuple[int, int]]:
    """Randomly pair moderators without gender/profile requirements or repeats."""
    candidates = list(dict.fromkeys(user_ids))
    random.shuffle(candidates)
    pairs: list[tuple[int, int]] = []
    while len(candidates) >= 2 and len(pairs) < max_pairs:
        # Prefer a partner that has not previously appeared with this person.
        first = candidates.pop()
        fresh_index = next(
            (i for i, other in enumerate(candidates)
             if tuple(sorted((first, other))) not in used),
            None,
        )
        if fresh_index is None:
            continue
        second = candidates.pop(fresh_index)
        pairs.append((first, second))
    return pairs
