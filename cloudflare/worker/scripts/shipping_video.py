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
            candidates = [
                "/usr/share/fonts/truetype/noto/NotoNastaliqUrdu-Regular.ttf",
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
                       fill=(250, 246, 239, 245), sans=False, serif=False):
    # Keep Latin and Arabic rendering paths separate. RAQM is only used for Arabic.
    has_arabic = any("\u0600" <= char <= "\u06ff" for char in text)
    size = max_size
    font = load_font(size, arabic=has_arabic, sans=sans, serif=serif)
    while size > min_size:
        if has_arabic:
            text_width = draw.textlength(text, font=font, direction="rtl", language="ar")
        else:
            text_width = draw.textlength(text, font=font)
        if text_width <= max_width:
            break
        size -= 1
        font = load_font(size, arabic=has_arabic, sans=sans, serif=serif)
    if has_arabic:
        draw.text(center, text, font=font, fill=fill, anchor="mm",
                  direction="rtl", language="ar",
                  stroke_width=1, stroke_fill=(0, 0, 0, 115))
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



def draw_shipping_decorations(draw, pair_number: int, local_time: float):
    """Small edge-only hearts and Cupid-style bows; keep faces and poetry clear."""
    rose = (255, 120, 166, 225)
    pale = (255, 215, 226, 220)
    gold = (255, 210, 160, 190)

    def heart(cx, cy, size, color):
        r = size * 0.28
        draw.ellipse((cx-size*0.48, cy-size*0.34, cx, cy+r), fill=color)
        draw.ellipse((cx, cy-size*0.34, cx+size*0.48, cy+r), fill=color)
        draw.polygon([(cx-size*0.48, cy-size*0.12),
                      (cx+size*0.48, cy-size*0.12),
                      (cx, cy+size*0.62)], fill=color)

    def cupid_arrow(x1, y1, x2, y2, color):
        draw.line((x1, y1, x2, y2), fill=color, width=2)
        dx, dy = x2-x1, y2-y1
        length = max(1.0, (dx*dx+dy*dy) ** 0.5)
        ux, uy = dx/length, dy/length
        px, py = -uy, ux
        draw.polygon([(x2, y2),
                      (x2-ux*9+px*4, y2-uy*9+py*4),
                      (x2-ux*9-px*4, y2-uy*9-py*4)], fill=color)
        draw.line((x1-ux*5, y1-uy*5, x1+px*7, y1+py*7), fill=color, width=2)
        draw.line((x1-ux*5, y1-uy*5, x1-px*7, y1-py*7), fill=color, width=2)

    # Four tiny hearts stay close to the frame edges.
    heart(52, 116, 22, rose)
    heart(WIDTH-52, 116, 22, pale)
    heart(52, HEIGHT-108, 20, pale)
    heart(WIDTH-52, HEIGHT-108, 20, rose)

    # A compact bow-and-arrow motif on alternating sides for each pair.
    if pair_number % 2:
        x, y, direction = WIDTH-68, HEIGHT//2-170, -1
    else:
        x, y, direction = 68, HEIGHT//2+170, 1
    draw.arc((x-18, y-24, x+18, y+24), start=270, end=90,
             fill=gold, width=2)
    cupid_arrow(x-2*direction, y, x+30*direction, y-12, pale)
    heart(x+34*direction, y-22, 12, rose)

    # Tiny winged Cupid silhouette beside the bow.
    cx, cy = x, y + 42
    draw.polygon([(cx-5, cy+1), (cx-25, cy-9), (cx-17, cy+10),
                  (cx-5, cy+12)], fill=(255, 215, 226, 165))
    draw.polygon([(cx+5, cy+1), (cx+25, cy-9), (cx+17, cy+10),
                  (cx+5, cy+12)], fill=(255, 215, 226, 165))
    draw.ellipse((cx-6, cy-15, cx+6, cy-3), fill=pale)
    draw.ellipse((cx-7, cy-2, cx+7, cy+17), fill=rose)
    draw.line((cx-3, cy+4, cx-15, cy-2), fill=gold, width=2)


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

    # A translucent dark glass panel keeps Nastaliq readable over bright portraits.
    poem_box = (34, HEIGHT // 2 - 112, WIDTH - 34, HEIGHT // 2 + 112)
    shadow = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    shadow_draw = ImageDraw.Draw(shadow)
    shadow_draw.rounded_rectangle(
        (poem_box[0]+3, poem_box[1]+5, poem_box[2]+3, poem_box[3]+5),
        radius=24, fill=(0, 0, 0, 105))
    canvas = Image.alpha_composite(canvas.convert("RGBA"), shadow)
    draw = ImageDraw.Draw(canvas, "RGBA")
    draw.rounded_rectangle(poem_box, radius=24, fill=(16, 10, 19, 178),
                           outline=(242, 139, 177, 155), width=2)

    # Persian Nastaliq poetry, centered and separated from bright backgrounds.
    draw_arabic_center(draw, (WIDTH // 2, HEIGHT // 2 - 38), poem[0],
                       WIDTH - 104, max_size=34, min_size=22,
                       fill=(255, 246, 239, 255), serif=True)
    draw_arabic_center(draw, (WIDTH // 2, HEIGHT // 2 + 38), poem[1],
                       WIDTH - 104, max_size=34, min_size=22,
                       fill=(255, 246, 239, 255), serif=True)

    draw_shipping_decorations(draw, pair_number, local_time)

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
