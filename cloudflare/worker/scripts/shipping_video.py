#!/usr/bin/env python3
"""Render a vertical, TikTok-style Ronin shipping edit."""
from __future__ import annotations

import io
import json
import os
import random
import subprocess
import tempfile
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFont

API = "https://api.telegram.org/bot{}/{}"
WIDTH, HEIGHT = 720, 1280
FPS = 20
SECONDS_PER_PAIR = 2.8
GAP = 8
PANEL_HEIGHT = (HEIGHT - GAP) // 2
INK = (250, 246, 239)
MUTED = (220, 211, 204)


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
    return Image.new("RGB", (WIDTH, HEIGHT), (34, 32, 37))


def load_font(size: int, serif: bool = False, bold: bool = False):
    if serif:
        names = [
            "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
        ]
    else:
        names = [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
    if bold:
        names.reverse()
    for name in names:
        if Path(name).exists():
            return ImageFont.truetype(name, size)
    return ImageFont.load_default()


def label(user: dict):
    return (user.get("first_name") or user.get("username") or "Unknown")[:22]


def crop_to_box(image: Image.Image, width: int, height: int, zoom: float = 1.0,
                focus_x: float = 0.5, focus_y: float = 0.5):
    image = image.convert("RGB")
    scale = max(width / image.width, height / image.height) * zoom
    image = image.resize((max(width, int(image.width * scale)),
                          max(height, int(image.height * scale))), Image.Resampling.LANCZOS)
    x = int((image.width - width) * max(0.0, min(1.0, focus_x)))
    y = int((image.height - height) * max(0.0, min(1.0, focus_y)))
    return image.crop((x, y, x + width, y + height))


def add_vertical_shade(image: Image.Image, top_alpha: int, bottom_alpha: int):
    overlay = Image.new("RGBA", image.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    h = image.height
    band = max(1, int(h * 0.28))
    for y in range(band):
        alpha = int(top_alpha * (1 - y / band))
        draw.line((0, y, image.width, y), fill=(8, 7, 10, alpha))
        alpha = int(bottom_alpha * (y / band))
        draw.line((0, h - band + y, image.width, h - band + y),
                  fill=(8, 7, 10, alpha))
    return Image.alpha_composite(image.convert("RGBA"), overlay)


def draw_tracking(draw, position, text, font, fill, tracking=3):
    x, y = position
    for char in text:
        draw.text((x, y), char, font=font, fill=fill)
        x += draw.textlength(char, font=font) + tracking


def render_frame(a, b, photo_a, photo_b, pair_number, local_time):
    progress = local_time / SECONDS_PER_PAIR
    zoom = 1.025 + 0.075 * progress

    top = crop_to_box(photo_a, WIDTH, PANEL_HEIGHT, zoom,
                      0.46 + 0.06 * progress, 0.43 + 0.08 * progress)
    bottom = crop_to_box(photo_b, WIDTH, PANEL_HEIGHT, zoom,
                         0.54 - 0.06 * progress, 0.56 - 0.08 * progress)

    # Natural contrast and restrained colour: keep the real profile photos as the focus.
    top = ImageEnhance.Color(ImageEnhance.Contrast(top).enhance(1.06)).enhance(1.08)
    bottom = ImageEnhance.Color(ImageEnhance.Contrast(bottom).enhance(1.06)).enhance(1.08)

    canvas = Image.new("RGB", (WIDTH, HEIGHT), (10, 9, 12))
    canvas.paste(top, (0, 0))
    canvas.paste(bottom, (0, PANEL_HEIGHT + GAP))
    canvas = add_vertical_shade(canvas, 105, 178)
    draw = ImageDraw.Draw(canvas, "RGBA")

    micro = load_font(16, bold=True)
    name_font = load_font(48, serif=True)
    pair_font = load_font(14, bold=True)
    credit_font = load_font(15)

    # Minimal edit metadata, tucked into the image rather than boxed UI.
    draw_tracking(draw, (34, 34), "RONIN", micro, (255, 250, 244, 235), 4)
    draw.text((WIDTH - 34, 39), f"{pair_number:02d}", font=pair_font,
              fill=(255, 250, 244, 205), anchor="ra")

    # Names sit directly on the footage with a restrained shadow.
    draw.text((WIDTH // 2 + 2, PANEL_HEIGHT - 82 + 2), label(a), font=name_font,
              fill=(0, 0, 0, 145), anchor="mm")
    draw.text((WIDTH // 2, PANEL_HEIGHT - 82), label(a), font=name_font,
              fill=(*INK, 255), anchor="mm")
    draw.text((WIDTH // 2 + 2, HEIGHT - 106 + 2), label(b), font=name_font,
              fill=(0, 0, 0, 145), anchor="mm")
    draw.text((WIDTH // 2, HEIGHT - 106), label(b), font=name_font,
              fill=(*INK, 255), anchor="mm")

    # A clean cut line between the two portraits.
    draw.line((WIDTH // 2 - 22, PANEL_HEIGHT + GAP // 2,
               WIDTH // 2 + 22, PANEL_HEIGHT + GAP // 2),
              fill=(250, 246, 239, 220), width=2)

    # Small, consistent creator credit at the bottom edge.
    draw.text((WIDTH - 30, HEIGHT - 28), "by weirdo | qais", font=credit_font,
              fill=(235, 228, 220, 220), anchor="rs")
    return canvas.convert("RGB")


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
                cached[user["id"]] = Image.new("RGB", (WIDTH, HEIGHT), (34, 32, 37))

        frame_no = 0
        previous_frame = None
        transition_frames = 5
        for pair_index, (a, b) in enumerate(pairs):
            for frame in range(int(SECONDS_PER_PAIR * FPS)):
                local_time = frame / FPS
                current = render_frame(a, b, cached[a["id"]], cached[b["id"]],
                                       pair_index + 1, local_time)
                if previous_frame is not None and frame < transition_frames:
                    blend = (frame + 1) / (transition_frames + 1)
                    current = Image.blend(previous_frame, current, blend)
                current.save(frames / f"frame_{frame_no:05d}.jpg", quality=91)
                previous_frame = current
                frame_no += 1

        video = root / "shipping.mp4"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS),
            "-i", str(frames / "frame_%05d.jpg"), "-c:v", "libx264", "-preset", "veryfast",
            "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            "-vf", "setsar=1", str(video)], check=True)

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
