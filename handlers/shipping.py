"""Shipping-video commands. Channel posts use an admin-confirmation button because
Telegram channel_post updates do not reliably identify the human admin who posted.
"""

from __future__ import annotations

import asyncio
import logging
import os
import tempfile
from pathlib import Path

from aiogram import F, Router
from aiogram.filters import Command
from aiogram.types import (
    CallbackQuery,
    FSInputFile,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
    MessageReactionUpdated,
)

from config import config
from services import shipping
from services.shipping_video import render_shipping_video

router = Router(name="shipping")
logger = logging.getLogger(__name__)
_channel_locks: dict[int, asyncio.Lock] = {}


def _lock(channel_id: int) -> asyncio.Lock:
    return _channel_locks.setdefault(channel_id, asyncio.Lock())


@router.message(Command("shipoff"))
async def opt_out_shipping(message: Message) -> None:
    if message.chat.type != "private" or message.from_user is None:
        await message.reply("أرسل هذا الأمر في الخاص مع البوت.")
        return
    await shipping.opt_out(message.from_user.id)
    await message.answer("تم إيقاف مشاركتك في لعبة الشحن.")


@router.message(Command("shipgender"))
async def set_shipping_gender(message: Message) -> None:
    """Opt in and self-declare gender in private chat: /shipgender male|female."""
    if message.chat.type != "private" or message.from_user is None:
        await message.reply("أرسل هذا الأمر في الخاص مع البوت.")
        return
    parts = (message.text or "").split(maxsplit=1)
    if len(parts) != 2 or parts[1].strip().lower() not in shipping.GENDERS:
        await message.answer(
            "لتسجيل مشاركتك في لعبة الشحن، اختر بنفسك:\n"
            "/shipgender male\n/shipgender female\n"
            "هذا اختيار ترفيهي ويمكنك تغييره بإعادة الأمر."
        )
        return
    await shipping.set_profile(message.from_user.id, parts[1])
    await message.answer("تم تسجيل اختيارك. يمكنك الآن الظهور في فيديوهات الشحن إذا كنت مشرفاً في القناة.")


@router.message_reaction()
async def on_shipping_reaction(event: MessageReactionUpdated) -> None:
    await shipping.observe_reaction(event)


@router.channel_post(F.text.regexp(r"(?i)^\s*اربطني\s*$"))
async def channel_shipping_request(message: Message) -> None:
    """A channel post cannot reliably expose its human author; ask an admin to confirm."""
    if not config.shipping.enabled or not config.groups.is_linked_channel(message.chat.id):
        return
    keyboard = InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(
            text="💘 تأكيد المشاركة وإنشاء الفيديو",
            callback_data=f"ship_confirm:{message.chat.id}",
        )
    ]])
    await message.reply(
        "💘 لعبة الشحن جاهزة. اضغط الزر كمشرف لتأكيد أنك صاحب الطلب.",
        reply_markup=keyboard,
    )


@router.callback_query(F.data.startswith("ship_confirm:"))
async def confirm_shipping_request(callback: CallbackQuery) -> None:
    if not config.shipping.enabled:
        await callback.answer("ميزة الشحن متوقفة حالياً.", show_alert=True)
        return
    if callback.from_user is None:
        await callback.answer("تعذر تحديد حسابك.", show_alert=True)
        return
    try:
        channel_id = int((callback.data or "").split(":", 1)[1])
    except (ValueError, IndexError):
        await callback.answer("طلب غير صالح.", show_alert=True)
        return
    if not config.groups.is_linked_channel(channel_id):
        await callback.answer("هذه القناة غير مفعّلة للميزة.", show_alert=True)
        return

    try:
        admins = await callback.bot.get_chat_administrators(channel_id)
    except Exception:
        logger.exception("Could not verify shipping channel admins")
        await callback.answer("تعذر التحقق من مشرفي القناة.", show_alert=True)
        return
    admin_ids = {
        item.user.id for item in admins
        if item.status in ("creator", "administrator") and not item.user.is_bot
    }
    if callback.from_user.id not in admin_ids:
        await callback.answer("الميزة للمشرفين فقط.", show_alert=True)
        return

    profile = await shipping.get_profile(callback.from_user.id)
    if profile is None:
        await callback.answer("سجّل اختيارك أولاً في الخاص: /shipgender male أو /shipgender female", show_alert=True)
        return

    await callback.answer("بدأ تجهيز الفيديو…")
    async with _lock(channel_id):
        await _build_and_send(callback, channel_id, callback.from_user.id, admins)


async def _build_and_send(callback: CallbackQuery, channel_id: int, initiator_id: int, admins) -> None:
    eligible: dict[int, str] = {}
    for admin in admins:
        if admin.status not in ("creator", "administrator") or admin.user.is_bot:
            continue
        profile = await shipping.get_profile(admin.user.id)
        if profile is not None:
            eligible[admin.user.id] = profile.gender

    if eligible.get(initiator_id) not in shipping.GENDERS:
        await callback.bot.send_message(channel_id, "سجّل اختيارك أولاً في الخاص: /shipgender male أو /shipgender female")
        return

    scores = await shipping.interaction_scores(config.groups.main)
    used = await shipping.previously_used(channel_id)
    pairs = shipping.select_pairings(
        initiator_id, eligible, scores, used,
        max_pairs=max(1, min(config.shipping.max_pairs, 6)),
    )
    if not pairs:
        await callback.bot.send_message(
            channel_id,
            "ما لقيت مشرفين مشاركين من الجنس الآخر أو كل الثنائيات المناسبة استُخدمت سابقاً. "
            "على المشرفين تسجيل /shipgender في الخاص أولاً.",
        )
        return

    photos: dict[int, bytes | None] = {}
    for user_id, _ in pairs:
        if user_id in photos:
            continue
        photos[user_id] = await _profile_photo(callback.bot, user_id)
    for _, user_id in pairs:
        if user_id not in photos:
            photos[user_id] = await _profile_photo(callback.bot, user_id)

    audio_path = os.getenv("SHIPPING_AUDIO_PATH", "").strip()
    with tempfile.TemporaryDirectory(prefix="ronin-shipping-") as temp_dir:
        output = str(Path(temp_dir) / "shipping.mp4")
        try:
            await asyncio.to_thread(
                render_shipping_video, pairs, photos, output,
                audio_path=audio_path or None,
                duration=config.shipping.duration_seconds,
                fps=config.shipping.fps,
                names={admin.user.id: admin.user.full_name for admin in admins},
            )
            await callback.bot.send_video(
                chat_id=channel_id,
                video=FSInputFile(output, filename="ronin-shipping.mp4"),
                caption="💘 Ronin Shipping — توافق ترفيهي بين مشرفي القناة",
                supports_streaming=True,
            )
            await shipping.save_pairings(channel_id, pairs)
        except Exception:
            logger.exception("Shipping video generation or delivery failed")
            await callback.bot.send_message(
                channel_id,
                "تعذر إنشاء فيديو الشحن. تأكد من تثبيت FFmpeg وإعداد ملف الصوت المرخّص إن أردت الموسيقى.",
            )


async def _profile_photo(bot, user_id: int) -> bytes | None:
    try:
        result = await bot.get_user_profile_photos(user_id=user_id, limit=1)
        if not result.photos:
            return None
        photo = result.photos[0][-1]
        file = await bot.get_file(photo.file_id)
        data = await bot.download_file(file.file_path)
        return data.getvalue()
    except Exception:
        logger.exception("Could not retrieve profile photo for user %s", user_id)
        return None
