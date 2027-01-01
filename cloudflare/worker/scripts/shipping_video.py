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
SECONDS_PER_PAIR = 4.2
GAP = 8
PANEL_HEIGHT = (HEIGHT - GAP) // 2
INK = (250, 246, 239)
MUTED = (220, 211, 204)
POEMS = [
    ("ولِمَن أضاءَ بِطَلَّةٍ أيّامِي", "فالحُبُّ في عَينَيهِ بَعضُ غَرامِي"),
    ("ولِمَن أُديرُ إِليهِ أَشرِعَةَ الرِّضا", "فَيَصيرُ مَرسى الرّوحِ بَعدَ هُيامِي"),
    ("ولِصاحبي نَبعُ الصَّفاءِ إذا التَقَتْ", "خُطُواتُنا في النّورِ والظَّلْماءِ"),
    ("ولِغائبٍ سَكَنَ الضُّلوعَ بِصَمتِهِ", "يَبقَى نِداءُ الشَّوقِ خَلفَ كَلامِي"),
    ("ولِمن تَقاسَمَ ضِحْكَتي وَمَرارَتي", "شُكرُ الفُؤادِ، وَعِطرُ كُلِّ إِخاءِ"),
    ("لَقَدْ كَتَمْتُ الْهَوَى حَتَّى تَهَيَّمَنِي", "لَا أَسْتَطِيعُ لِهَذَا الْحُبِّ كِتْمَانَا"),
]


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


def load_font(size: int, serif: bool = False, bold: bool = False,
              arabic: bool = False, sans: bool = False):
    """Use DejaVu for Latin, Noto Sans Arabic for mixed names, Nastaliq for poetry."""
    if arabic:
        if serif:
            candidates = (["/usr/share/fonts/truetype/noto/NotoNastaliqUrdu-Bold.ttf"] if bold else []) + [
                "/usr/share/fonts/truetype/noto/NotoNastaliqUrdu-Regular.ttf",
                "/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf" if bold else "/usr/share/fonts/truetype/noto/NotoNaskhArabic-Regular.ttf",
                "/usr/share/fonts/truetype/noto/NotoNaskhArabic-Regular.ttf",
            ]
        else:
            arabic_font = "NotoSansArabic" if sans else "NotoNaskhArabic"
            candidates = [
                f"/usr/share/fonts/truetype/noto/{arabic_font}-{'Bold' if bold else 'Regular'}.ttf",
                "/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf",
                "/usr/share/fonts/truetype/noto/NotoNaskhArabic-Regular.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            ]
        layout = ImageFont.Layout.RAQM
    else:
        candidates = [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold
            else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf" if bold
            else "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",
            "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
        ]
        # Latin text does not need RAQM. BASIC avoids direction/language shaping
        # changing otherwise ordinary English glyph rendering.
        layout = ImageFont.Layout.BASIC
    for name in candidates:
        if Path(name).exists():
            return ImageFont.truetype(name, size, layout_engine=layout)
    raise RuntimeError("Required font is missing; install fonts-dejavu-core and fonts-noto-core.")


def draw_arabic_center(draw, center, text, max_width, max_size=35, min_size=20,
                       fill=(250, 246, 239, 245), sans=False, serif=False, bold=False):
    # Keep Latin and Arabic rendering paths separate. RAQM is only used for Arabic.
    has_arabic = any("\u0600" <= char <= "\u06ff" for char in text)
    size = max_size
    font = load_font(size, arabic=has_arabic, sans=sans, serif=serif, bold=bold)
    while size > min_size:
        if has_arabic:
            text_width = draw.textlength(text, font=font, direction="rtl", language="ar")
        else:
            text_width = draw.textlength(text, font=font)
        if text_width <= max_width:
            break
        size -= 1
        font = load_font(size, arabic=has_arabic, sans=sans, serif=serif, bold=bold)
    if has_arabic:
        draw.text(center, text, font=font, fill=fill, anchor="mm",
                  direction="rtl", language="ar",
                  stroke_width=4, stroke_fill=(0, 0, 0, 255))
    else:
        draw.text(center, text, font=font, fill=fill, anchor="mm",
                  stroke_width=1, stroke_fill=(0, 0, 0, 115))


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



def make_heart_asset(size, color=(255, 112, 163, 235)):
    asset = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(asset)
    d.ellipse((size*.10, size*.08, size*.55, size*.53), fill=color)
    d.ellipse((size*.45, size*.08, size*.90, size*.53), fill=color)
    d.polygon([(size*.10,size*.31),(size*.90,size*.31),(size*.50,size*.94)], fill=color)
    d.line([(size*.17,size*.28),(size*.27,size*.17)], fill=(255,255,255,125), width=max(1,size//24))
    return asset

def make_cupid_asset():
    size = 112
    asset = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(asset)
    gold, pink, pale = (255,210,153,245), (255,190,211,245), (255,239,231,245)
    d.polygon([(43,49),(10,25),(17,49),(5,61),(39,67)], fill=pink)
    d.polygon([(69,49),(102,25),(95,49),(107,61),(73,67)], fill=pink)
    d.ellipse((46,20,66,40), fill=pale)
    for x,y in ((47,23),(54,18),(62,23)): d.ellipse((x-5,y-5,x+5,y+5), fill=gold)
    d.ellipse((43,39,69,76), fill=pink)
    d.line((49,58,33,78), fill=pale, width=5)
    d.line((63,58,80,77), fill=pale, width=5)
    d.arc((72,31,106,86), 255, 105, fill=gold, width=3)
    d.line((78,59,108,46), fill=pale, width=3)
    d.polygon([(108,46),(99,44),(103,53)], fill=gold)
    return asset

def paste_decor_asset(canvas, asset, center, angle=0):
    if angle: asset = asset.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True)
    canvas.alpha_composite(asset, (int(center[0]-asset.width/2), int(center[1]-asset.height/2)))

def draw_shipping_decorations(canvas, pair_number, local_time):
    import math
    drift = int(3 * math.sin(local_time * 2.2))
    heart = make_heart_asset(34)
    small = make_heart_asset(23, (255,205,220,225))
    cupid = make_cupid_asset()
    paste_decor_asset(canvas, heart, (48,126+drift), 8)
    paste_decor_asset(canvas, small, (WIDTH-48,128-drift), -9)
    paste_decor_asset(canvas, small, (48,HEIGHT-120-drift), 12)
    paste_decor_asset(canvas, heart, (WIDTH-48,HEIGHT-120+drift), -7)
    side = WIDTH-70 if pair_number % 2 else 70
    cy = HEIGHT//2+170 if pair_number % 2 else HEIGHT//2-170
    paste_decor_asset(canvas, cupid.resize((92,92), Image.Resampling.LANCZOS), (side,cy+drift), -5 if pair_number % 2 else 5)

def render_frame(a, b, photo_a, photo_b, pair_number, local_time, poem):
    progress = local_time / SECONDS_PER_PAIR
    zoom = 1.025 + 0.075 * progress

    # Keep each portrait locked to a fixed center while the zoom advances.
    # This preserves the zoom effect without lateral drift or shake.
    top = crop_to_box(photo_a, WIDTH, PANEL_HEIGHT, zoom, 0.5, 0.5)
    bottom = crop_to_box(photo_b, WIDTH, PANEL_HEIGHT, zoom, 0.5, 0.5)

    # Natural contrast and restrained colour: keep the real profile photos as the focus.
    top = ImageEnhance.Color(ImageEnhance.Contrast(top).enhance(1.06)).enhance(1.08)
    bottom = ImageEnhance.Color(ImageEnhance.Contrast(bottom).enhance(1.06)).enhance(1.08)

    canvas = Image.new("RGB", (WIDTH, HEIGHT), (10, 9, 12))
    canvas.paste(top, (0, 0))
    canvas.paste(bottom, (0, PANEL_HEIGHT + GAP))
    canvas = add_vertical_shade(canvas, 105, 178)
    draw = ImageDraw.Draw(canvas, "RGBA")

    micro = load_font(16, bold=True)
    pair_font = load_font(14, bold=True)
    credit_font = load_font(15)

    # Minimal edit metadata, tucked into the image rather than boxed UI.
    draw_tracking(draw, (34, 34), "RONIN", micro, (255, 250, 244, 235), 4)
    draw.text((WIDTH - 34, 39), f"{pair_number:02d}", font=pair_font,
              fill=(255, 250, 244, 205), anchor="ra")

    # Names sit directly on the footage with a restrained shadow.
    draw_arabic_center(draw, (WIDTH // 2, PANEL_HEIGHT - 142), label(a), WIDTH - 56,
                       max_size=43, min_size=24, sans=True)
    draw_arabic_center(draw, (WIDTH // 2, HEIGHT - 144), label(b), WIDTH - 56,
                       max_size=43, min_size=24, sans=True)

    # Direct-on-footage Nastaliq: bold-looking glyphs with a solid black outline.
    # No panel or background is drawn behind the poetry.
    draw_arabic_center(draw, (WIDTH // 2, HEIGHT // 2 - 40), poem[0],
                       WIDTH - 92, max_size=37, min_size=23,
                       fill=(255, 250, 244, 255), serif=True, bold=True)
    draw_arabic_center(draw, (WIDTH // 2, HEIGHT // 2 + 42), poem[1],
                       WIDTH - 92, max_size=37, min_size=23,
                       fill=(255, 250, 244, 255), serif=True, bold=True)
    draw_shipping_decorations(canvas, pair_number, local_time)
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
    # Use every available administrator at most once, up to six complete pairs.
    # An odd final administrator is left out rather than duplicated.
    pair_count = min(len(POEMS), len(people) // 2)
    people = people[:pair_count * 2]
    pairs = list(zip(people[::2], people[1::2]))
    if not pairs:
        print("Shipping video skipped: fewer than two non-bot channel administrators.")
        return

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
            poem = POEMS[pair_index]
            for frame in range(int(SECONDS_PER_PAIR * FPS)):
                local_time = frame / FPS
                current = render_frame(a, b, cached[a["id"]], cached[b["id"]],
                                       pair_index + 1, local_time, poem)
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
