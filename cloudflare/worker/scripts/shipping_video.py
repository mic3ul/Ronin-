#!/usr/bin/env python3
"""Render an editorial-style Ronin shipping montage with optional LRC lyrics."""
from __future__ import annotations

import io
import json
import os
import random
import re
import subprocess
import tempfile
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

API = "https://api.telegram.org/bot{}/{}"
SIZE = 576
FPS = 12
SECONDS_PER_PAIR = 4
BG = (18, 17, 23)
INK = (246, 239, 230)
MUTED = (196, 184, 178)
ACCENT = (220, 164, 177)


def api(token: str, method: str, payload: dict | None = None):
    data = json.dumps(payload or {}).encode()
    req = urllib.request.Request(API.format(token, method), data=data,
        headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as response:
        result = json.loads(response.read())
    if not result.get("ok"):
        raise RuntimeError(f"Telegram {method}: {result.get('description', 'failed')}")
    return result["result"]


def get_photo(token: str, user: dict) -> Image.Image:
    photos = api(token, "getUserProfilePhotos", {"user_id": user["id"], "limit": 1})
    if photos.get("total_count"):
        photo = photos["photos"][0][-1]
        info = api(token, "getFile", {"file_id": photo["file_id"]})
        url = "https://api.telegram.org/file/bot{}/{}".format(token, info["file_path"])
        with urllib.request.urlopen(url, timeout=30) as response:
            return Image.open(io.BytesIO(response.read())).convert("RGB")
    return Image.new("RGB", (SIZE, SIZE), (48, 42, 52))


def load_font(size: int, serif: bool = False, bold: bool = False):
    names = []
    if serif:
        names += ["/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
                  "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"]
    else:
        names += ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
                  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]
    if bold:
        names.reverse()
    for name in names:
        if Path(name).exists():
            return ImageFont.truetype(name, size)
    return ImageFont.load_default()


def label(user: dict):
    return (user.get("first_name") or user.get("username") or "Unknown")[:22]


def crop_zoom(image: Image.Image, size: int, zoom: float = 1.0):
    return crop_to_box(image, size, size, zoom)


def crop_to_box(image: Image.Image, width: int, height: int, zoom: float = 1.0):
    image = image.convert("RGB")
    scale = max(width / image.width, height / image.height) * zoom
    image = image.resize((int(image.width * scale), int(image.height * scale)), Image.Resampling.LANCZOS)
    x = max(0, (image.width - width) // 2)
    y = max(0, (image.height - height) // 2)
    return image.crop((x, y, x + width, y + height))


def parse_lrc(text: str):
    entries = []
    pattern = re.compile(r"\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)")
    for line in text.splitlines():
        match = pattern.match(line.strip())
        if not match:
            continue
        mm, ss, fraction, lyric = match.groups()
        frac = float("0." + (fraction or "0"))
        entries.append((int(mm) * 60 + int(ss) + frac, lyric.strip()))
    return sorted((t, line) for t, line in entries if line)


def lyric_at(lyrics, seconds: float):
    current, started, ends = "", 0.0, 9999.0
    for index, (timestamp, line) in enumerate(lyrics):
        if timestamp > seconds:
            ends = timestamp
            break
        current, started = line, timestamp
    return current, max(0.0, seconds - started), max(0.0, ends - seconds)


def download_lyrics(url: str):
    if url:
        request = urllib.request.Request(url, headers={"User-Agent": "Ronin-Shipping/1.0"})
        with urllib.request.urlopen(request, timeout=30) as response:
            raw = response.read(256_000).decode("utf-8-sig")
    else:
        lyrics_file = Path("cloudflare/worker/assets/shipping-lyrics.lrc")
        raw = lyrics_file.read_text(encoding="utf-8-sig") if lyrics_file.exists() else ""
    return parse_lrc(raw)


def fit_text(draw, text, font, max_width):
    words = text.split()
    lines, line = [], ""
    for word in words:
        candidate = (line + " " + word).strip()
        if draw.textbbox((0, 0), candidate, font=font)[2] <= max_width:
            line = candidate
        else:
            if line:
                lines.append(line)
            line = word
    if line:
        lines.append(line)
    return lines[:2]


def render_frame(a, b, pa, pb, lyric, lyric_age, lyric_remaining, local_time, output):
    progress = local_time / SECONDS_PER_PAIR
    zoom = 1.015 + 0.035 * progress
    # A softly blurred, darkened blend gives the layout depth without a template-like frame.
    bg = crop_zoom(pa.resize((SIZE, SIZE)), SIZE, 1.0).filter(ImageFilter.GaussianBlur(30))
    bg = ImageEnhance.Brightness(bg).enhance(0.28)
    other = crop_zoom(pb.resize((SIZE, SIZE)), SIZE, 1.0).filter(ImageFilter.GaussianBlur(30))
    bg = Image.blend(bg, other, 0.5)
    canvas = bg.convert("RGBA")
    draw = ImageDraw.Draw(canvas, "RGBA")

    margin, gap, panel_w, panel_h = 24, 12, 252, 318
    top = 82
    left = crop_to_box(pa, panel_w, panel_h, zoom)
    right = crop_to_box(pb, panel_w, panel_h, zoom)
    # Tall portrait panels, with restrained warm grading and soft edges.
    left = ImageEnhance.Color(left).enhance(0.78)
    right = ImageEnhance.Color(right).enhance(0.78)
    canvas.alpha_composite(left.convert("RGBA").resize((panel_w, panel_h)), (margin, top))
    canvas.alpha_composite(right.convert("RGBA").resize((panel_w, panel_h)), (margin + panel_w + gap, top))
    draw = ImageDraw.Draw(canvas, "RGBA")
    draw.rectangle((margin, top, margin + panel_w, top + panel_h), outline=(245, 229, 218, 105), width=1)
    draw.rectangle((margin + panel_w + gap, top, margin * 2 + panel_w * 2 + gap, top + panel_h),
                   outline=(245, 229, 218, 105), width=1)

    # Fine editorial details rather than stickers or heavy effects.
    small = load_font(13)
    serif = load_font(29, serif=True)
    name_font = load_font(20, serif=True)
    draw.text((SIZE // 2, 34), "RONIN   /   A LITTLE STORY", font=small, fill=(*MUTED, 235), anchor="mm")
    draw.line((220, 55, 356, 55), fill=(*ACCENT, 150), width=1)
    draw.text((SIZE // 2, 430), label(a), font=name_font, fill=(*INK, 255), anchor="mm")
    draw.text((SIZE // 2, 463), "and", font=load_font(13, serif=True), fill=(*ACCENT, 255), anchor="mm")
    draw.text((SIZE // 2, 493), label(b), font=name_font, fill=(*INK, 255), anchor="mm")
    draw.line((188, 523, 388, 523), fill=(245, 229, 218, 90), width=1)

    if lyric:
        lyric_font = load_font(19, serif=True)
        lines = fit_text(draw, lyric, lyric_font, 500)
        # Fade lyric in and out around the line change.
        alpha = int(235 * max(0.0, min(1.0, lyric_age / 0.18, lyric_remaining / 0.18)))
        y = 548 - (len(lines) - 1) * 11
        for line in lines:
            draw.text((SIZE // 2 + 1, y + 2), line, font=lyric_font, fill=(0, 0, 0, int(alpha * 0.65)), anchor="mm")
            draw.text((SIZE // 2, y), line, font=lyric_font, fill=(*INK, alpha), anchor="mm")
            y += 22

    canvas.convert("RGB").save(output, quality=90)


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

    lyrics = download_lyrics(os.environ.get("SHIPPING_LYRICS_URL", "").strip())

    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        frames = root / "frames"
        frames.mkdir()
        cached = {}
        for user in people:
            try:
                cached[user["id"]] = get_photo(token, user)
            except Exception:
                cached[user["id"]] = Image.new("RGB", (SIZE, SIZE), (48, 42, 52))

        frame_no = 0
        for pair_index, (a, b) in enumerate(pairs):
            for frame in range(SECONDS_PER_PAIR * FPS):
                local_time = frame / FPS
                global_time = pair_index * SECONDS_PER_PAIR + local_time
                lyric, lyric_age, lyric_remaining = lyric_at(lyrics, global_time)
                render_frame(a, b, cached[a["id"]], cached[b["id"]], lyric, lyric_age,
                             lyric_remaining, local_time, frames / f"frame_{frame_no:05d}.jpg")
                frame_no += 1

        video = root / "shipping.mp4"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS),
            "-i", str(frames / "frame_%05d.jpg"), "-c:v", "libx264", "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", str(video)], check=True)

        audio_url = os.environ.get("SHIPPING_AUDIO_URL", "").strip()
        if audio_url:
            audio_file = root / "background-audio"
            request = urllib.request.Request(audio_url, headers={"User-Agent": "Ronin-Shipping/1.0"})
            with urllib.request.urlopen(request, timeout=60) as response:
                audio_file.write_bytes(response.read())
            muxed = root / "shipping-with-audio.mp4"
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(video),
                "-stream_loop", "-1", "-i", str(audio_file), "-map", "0:v:0", "-map", "1:a:0",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags",
                "+faststart", str(muxed)], check=True)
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
        field("caption", "💘 Ronin Shipping")
        field("supports_streaming", "true")
        file_field("video", "ronin-shipping.mp4", video.read_bytes(), "video/mp4")
        body.extend(f"--{boundary}--\r\n".encode())
        req = urllib.request.Request(API.format(token, "sendVideo"), data=bytes(body),
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
        with urllib.request.urlopen(req, timeout=120) as response:
            result = json.loads(response.read())
        if not result.get("ok"):
            raise RuntimeError(f"Telegram sendVideo: {result.get('description', 'failed')}")


if __name__ == "__main__":
    main()
