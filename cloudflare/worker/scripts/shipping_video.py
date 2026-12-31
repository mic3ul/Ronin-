#!/usr/bin/env python3
"""Build a short square shipping montage from Telegram channel administrators."""
from __future__ import annotations

import io
import json
import os
import random
import subprocess
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

API = "https://api.telegram.org/bot{}/{}"
SIZE = 576
FPS = 12
SECONDS_PER_PAIR = 4


def api(token: str, method: str, payload: dict | None = None):
    data = json.dumps(payload or {}).encode()
    req = urllib.request.Request(
        API.format(token, method), data=data,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=30) as response:
        result = json.loads(response.read())
    if not result.get("ok"):
        raise RuntimeError(f"Telegram {method}: {result.get('description', 'failed')}")
    return result["result"]


def get_photo(token: str, user: dict) -> Image.Image:
    photos = api(token, "getUserProfilePhotos", {"user_id": user["id"], "limit": 1})
    if photos.get("total_count"):
        photo = photos["photos"][0][-1]
        file_info = api(token, "getFile", {"file_id": photo["file_id"]})
        url = "https://api.telegram.org/file/bot{}/{}".format(token, file_info["file_path"])
        with urllib.request.urlopen(url, timeout=30) as response:
            return Image.open(io.BytesIO(response.read())).convert("RGB")
    return Image.new("RGB", (SIZE, SIZE), (48, 35, 58))


def font(size: int, bold: bool = False):
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",
    ]
    for candidate in candidates:
        if Path(candidate).exists():
            return ImageFont.truetype(candidate, size)
    return ImageFont.load_default()


def cover(image: Image.Image, size: int):
    image = image.convert("RGB")
    scale = max(size / image.width, size / image.height)
    image = image.resize((int(image.width * scale), int(image.height * scale)), Image.Resampling.LANCZOS)
    x = (image.width - size) // 2
    y = (image.height - size) // 2
    return image.crop((x, y, x + size, y + size))


def label(user: dict):
    return (user.get("first_name") or user.get("username") or "Unknown")[:24]


def make_card(a: dict, b: dict, pa: Image.Image, pb: Image.Image, output: Path):
    canvas = Image.new("RGB", (SIZE, SIZE), (13, 10, 20))
    draw = ImageDraw.Draw(canvas)
    left = cover(pa, 270)
    right = cover(pb, 270)
    canvas.paste(left, (12, 70))
    canvas.paste(right, (294, 70))
    draw.rounded_rectangle((12, 70, 282, 340), radius=18, outline=(245, 190, 225), width=3)
    draw.rounded_rectangle((294, 70, 564, 340), radius=18, outline=(245, 190, 225), width=3)
    draw.text((SIZE // 2, 215), "×", font=font(52, True), fill=(255, 225, 245), anchor="mm",
              stroke_width=3, stroke_fill=(20, 10, 30))
    draw.text((SIZE // 2, 30), "RONIN  •  SHIPPING", font=font(22, True), fill=(255, 210, 235), anchor="mm")
    draw.text((SIZE // 2, 405), label(a), font=font(28, True), fill="white", anchor="mm",
              stroke_width=2, stroke_fill=(15, 8, 20))
    draw.text((SIZE // 2, 455), "×", font=font(30, True), fill=(255, 170, 220), anchor="mm")
    draw.text((SIZE // 2, 505), label(b), font=font(28, True), fill="white", anchor="mm",
              stroke_width=2, stroke_fill=(15, 8, 20))
    draw.text((SIZE // 2, 555), "just for fun", font=font(14), fill=(185, 170, 195), anchor="mm")
    canvas.save(output, quality=92)


def main():
    token = os.environ["TELEGRAM_BOT_TOKEN"]
    chat_id = os.environ["SHIPPING_CHAT_ID"]
    admins = api(token, "getChatAdministrators", {"chat_id": chat_id})
    me = api(token, "getMe")
    people = [x["user"] for x in admins if x.get("user") and not x["user"].get("is_bot")
              and x["user"]["id"] != me["id"]]
    random.SystemRandom().shuffle(people)
    pairs = list(zip(people[::2], people[1::2]))
    if not pairs:
        raise RuntimeError("Need at least two non-bot channel administrators.")

    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        frames = root / "frames"
        frames.mkdir()
        cached = {}
        for user in people:
            try:
                cached[user["id"]] = get_photo(token, user)
            except Exception:
                cached[user["id"]] = Image.new("RGB", (SIZE, SIZE), (48, 35, 58))

        frame_no = 0
        for pair_index, (a, b) in enumerate(pairs):
            card = root / f"pair_{pair_index:02d}.jpg"
            make_card(a, b, cached[a["id"]], cached[b["id"]], card)
            image = Image.open(card).convert("RGB")
            for _ in range(SECONDS_PER_PAIR * FPS):
                image.save(frames / f"frame_{frame_no:05d}.jpg", quality=88)
                frame_no += 1

        video = root / "shipping.mp4"
        subprocess.run([
            "ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS),
            "-i", str(frames / "frame_%05d.jpg"), "-c:v", "libx264",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(video),
        ], check=True)

        audio_url = os.environ.get("SHIPPING_AUDIO_URL", "").strip()
        if audio_url:
            audio_file = root / "background-audio"
            request = urllib.request.Request(audio_url, headers={"User-Agent": "Ronin-Shipping/1.0"})
            with urllib.request.urlopen(request, timeout=60) as response:
                audio_file.write_bytes(response.read())
            muxed = root / "shipping-with-audio.mp4"
            subprocess.run([
                "ffmpeg", "-y", "-loglevel", "error", "-i", str(video),
                "-stream_loop", "-1", "-i", str(audio_file), "-map", "0:v:0",
                "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
                "-shortest", "-movflags", "+faststart", str(muxed),
            ], check=True)
            video = muxed

        boundary = "----RoninShippingBoundary"
        body = bytearray()
        def field(name, value):
            body.extend(f"--{boundary}\r\n".encode())
            body.extend(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode())
            body.extend(str(value).encode())
            body.extend(b"\r\n")
        def file_field(name, filename, content, mime):
            body.extend(f"--{boundary}\r\n".encode())
            body.extend(f'Content-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'.encode())
            body.extend(f"Content-Type: {mime}\r\n\r\n".encode())
            body.extend(content)
            body.extend(b"\r\n")
        field("chat_id", chat_id)
        field("caption", "💘 Ronin Shipping — ثنائيات عشوائية للمزاح فقط")
        field("supports_streaming", "true")
        file_field("video", "ronin-shipping.mp4", video.read_bytes(), "video/mp4")
        body.extend(f"--{boundary}--\r\n".encode())
        req = urllib.request.Request(
            API.format(token, "sendVideo"), data=bytes(body),
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        )
        with urllib.request.urlopen(req, timeout=120) as response:
            result = json.loads(response.read())
        if not result.get("ok"):
            raise RuntimeError(f"Telegram sendVideo: {result.get('description', 'failed')}")


if __name__ == "__main__":
    main()
