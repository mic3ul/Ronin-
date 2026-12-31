"""One-command shipping-video generator for channel moderators."""

from __future__ import annotations

import asyncio
import logging
import os
import random
import tempfile
from pathlib import Path

from aiogram import F, Router
from aiogram.types import FSInputFile, Message

from config import config
from services import shipping
from services.shipping_video import render_shipping_video

router = Router(name="shipping")
logger = logging.getLogger(__name__)
_channel_locks: dict[int, asyncio.Lock] = {}


def _lock(channel_id: int) -> asyncio.Lock:
    return _channel_locks.setdefault(channel_id, asyncio.Lock())


@router.channel_post(F.text.regexp(r"(?i)^\\s*اربطني\\s*$"))
async def channel_shipping_request(message: Message) -> None:
    """Any moderator can trigger a video; no signup or gender selection."""
    if not config.shipping.enabled or not config.groups.is_linked_channel(message.chat.id):
        return

    async with _lock(message.chat.id):
        try:
            admins = await message.bot.get_chat_administrators(message.chat.id)
        except Exception:
            logger.exception("Could not fetch channel admins for shipping")
            await message.reply("تعذر جلب قائمة مشرفي القناة حالياً.")
            return

        moderators = [
            admin for admin in admins
            if admin.status in ("creator", "administrator") and not admin.user.is_bot
        ]
        if len(moderators) < 2:
            await message.reply("نحتاج مشرفين اثنين على الأقل لصنع فيديو الشحن.")
            return

        eligible_ids = [admin.user.id for admin in moderators]
        used = await shipping.previously_used(message.chat.id)
        pairs = shipping.select_any_pairings(
            eligible_ids,
            used,
            max_pairs=max(1, min(config.shipping.max_pairs, 6)),
        )
        if not pairs:
            await message.reply("ما قدرت أجد ثنائيات جديدة هذه المرة. جرّب لاحقاً.")
            return

        await message.reply("💘 جاري تجهيز فيديو المشرفين…")
        photos: dict[int, bytes | None] = {}
        for user_id in {uid for pair in pairs for uid in pair}:
            photos[user_id] = await _profile_photo(message, user_id)

        names = {admin.user.id: admin.user.full_name for admin in moderators}
        audio_path = os.getenv("SHIPPING_AUDIO_PATH", "").strip()
        with tempfile.TemporaryDirectory(prefix="ronin-shipping-") as temp_dir:
            output = str(Path(temp_dir) / "shipping.mp4")
            try:
                await asyncio.to_thread(
                    render_shipping_video,
                    pairs,
                    photos,
                    output,
                    audio_path=audio_path or None,
                    duration=config.shipping.duration_seconds,
                    fps=config.shipping.fps,
                    names=names,
                )
                await message.bot.send_video(
                    chat_id=message.chat.id,
                    video=FSInputFile(output, filename="ronin-shipping.mp4"),
                    caption="💘 Ronin Shipping — ثنائيات مشرفي القناة، للترفيه فقط",
                    supports_streaming=True,
                )
                await shipping.save_pairings(message.chat.id, pairs)
            except Exception:
                logger.exception("Shipping video generation or delivery failed")
                await message.reply(
                    "تعذر إنشاء الفيديو. تأكد من تثبيت FFmpeg وصحة ملف الصوت إن كان مفعّلاً."
                )


async def _profile_photo(message: Message, user_id: int) -> bytes | None:
    try:
        result = await message.bot.get_user_profile_photos(user_id=user_id, limit=1)
        if not result.photos:
            return None
        photo = result.photos[0][-1]
        file = await message.bot.get_file(photo.file_id)
        data = await message.bot.download_file(file.file_path)
        return data.getvalue()
    except Exception:
        logger.exception("Could not retrieve profile photo for user %s", user_id)
        return None
