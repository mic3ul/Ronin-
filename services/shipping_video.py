"""Square FFmpeg shipping-video renderer using moderator profile photos."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
import math
import subprocess

from PIL import Image, ImageDraw, ImageFont, ImageOps


SIZE = 576
DEFAULT_DURATION = 39.77


def _font(size: int, bold: bool = False) -> ImageFont.ImageFont:
    candidates = (
        ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
         "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"]
        if bold else
        ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
         "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf"]
    )
    for candidate in candidates:
        if Path(candidate).exists():
            return ImageFont.truetype(candidate, size=size)
    return ImageFont.load_default()


def _photo(data: bytes | None, seed: int) -> Image.Image:
    if data:
        try:
            image = Image.open(BytesIO(data)).convert("RGB")
            return ImageOps.fit(image, (SIZE, SIZE), method=Image.Resampling.LANCZOS)
        except Exception:
            pass
    image = Image.new("RGB", (SIZE, SIZE), (30 + seed * 17 % 70, 28, 42 + seed * 19 % 80))
    draw = ImageDraw.Draw(image)
    draw.text((SIZE // 2, SIZE // 2), "?", font=_font(130, True), fill="white", anchor="mm")
    return image


def _cover(image: Image.Image, zoom: float, x_shift: float = 0.0) -> Image.Image:
    width = max(SIZE, int(SIZE * zoom))
    enlarged = ImageOps.fit(image, (width, width), method=Image.Resampling.LANCZOS)
    left = max(0, min(width - SIZE, int((width - SIZE) * (0.5 + x_shift))))
    return enlarged.crop((left, 0, left + SIZE, SIZE))


def _draw_label(frame: Image.Image, label: str, subtitle: str = "") -> None:
    draw = ImageDraw.Draw(frame, "RGBA")
    draw.rounded_rectangle((22, 24, SIZE - 22, 112), radius=18, fill=(0, 0, 0, 150))
    draw.text((SIZE // 2, 49), label, font=_font(30, True), fill=(255, 255, 255), anchor="mm")
    if subtitle:
        draw.text((SIZE // 2, 86), subtitle[:42], font=_font(17), fill=(245, 220, 230), anchor="mm")


def _frame_at(
    t: float,
    duration: float,
    pairs: list[tuple[int, int]],
    images: dict[int, Image.Image],
    names: dict[int, str],
) -> Image.Image:
    intro = 2.0
    outro = 1.5
    usable = max(1.0, duration - intro - outro)
    segment = usable / max(1, len(pairs))
    if t < intro:
        frame = Image.new("RGB", (SIZE, SIZE), (18, 15, 24))
        draw = ImageDraw.Draw(frame)
        draw.text((SIZE // 2, 230), "RONIN", font=_font(56, True), fill="white", anchor="mm")
        draw.text((SIZE // 2, 292), "SHIPPING MODERATORS", font=_font(23, True), fill=(236, 186, 207), anchor="mm")
        draw.text((SIZE // 2, 352), "A little fun, not a real relationship", font=_font(16), fill=(190, 190, 200), anchor="mm")
        return frame

    if t >= duration - outro:
        frame = Image.new("RGB", (SIZE, SIZE), (18, 15, 24))
        draw = ImageDraw.Draw(frame)
        draw.text((SIZE // 2, 260), "RONIN SHIPPING", font=_font(42, True), fill="white", anchor="mm")
        draw.text((SIZE // 2, 320), "JUST FOR FUN", font=_font(22, True), fill=(236, 186, 207), anchor="mm")
        return frame

    index = min(len(pairs) - 1, int((t - intro) / segment))
    local = (t - intro) - index * segment
    first_id, second_id = pairs[index]
    half = segment / 2
    transition = min(0.45, half * 0.12)
    if local < half - transition / 2:
        user_id = first_id
        progress = local / max(0.1, half)
        frame = _cover(images[first_id], 1.02 + 0.10 * progress, -0.08 if index % 2 else 0.08)
    elif local > half + transition / 2:
        user_id = second_id
        progress = (local - half) / max(0.1, half)
        frame = _cover(images[second_id], 1.02 + 0.10 * progress, 0.08 if index % 2 else -0.08)
    else:
        alpha = (local - (half - transition / 2)) / transition
        first_frame = _cover(images[first_id], 1.08, -0.08 if index % 2 else 0.08)
        second_frame = _cover(images[second_id], 1.02, 0.08 if index % 2 else -0.08)
        frame = Image.blend(first_frame, second_frame, max(0.0, min(1.0, alpha)))
        user_id = first_id if alpha < 0.5 else second_id
    overlay = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    draw.rectangle((0, SIZE - 118, SIZE, SIZE), fill=(0, 0, 0, 150))
    draw.text((SIZE // 2, SIZE - 82), f"SHIP {index + 1}", font=_font(27, True), fill="white", anchor="mm")
    draw.text((SIZE // 2, SIZE - 42), names.get(user_id, "RONIN")[:34], font=_font(16, True), fill=(245, 205, 220), anchor="mm")
    frame = Image.alpha_composite(frame.convert("RGBA"), overlay).convert("RGB")
    return frame


def render_shipping_video(
    pairs: list[tuple[int, int]],
    photos: dict[int, bytes | None],
    output_path: str,
    *,
    audio_path: str | None = None,
    duration: float = DEFAULT_DURATION,
    fps: int = 24,
    names: dict[int, str] | None = None,
) -> str:
    """Stream frames to FFmpeg; optional soundtrack must be supplied by the operator."""
    if not pairs:
        raise ValueError("at least one pair is required")
    if not 10 <= duration <= 60:
        raise ValueError("duration must be between 10 and 60 seconds")
    if not 12 <= fps <= 30:
        raise ValueError("fps must be between 12 and 30")
    if audio_path and not Path(audio_path).is_file():
        raise FileNotFoundError(f"shipping audio not found: {audio_path}")

    names = names or {}
    images = {user_id: _photo(data, i) for i, (user_id, data) in enumerate(photos.items())}
    for a, b in pairs:
        images.setdefault(a, _photo(photos.get(a), a % 97))
        images.setdefault(b, _photo(photos.get(b), b % 97))

    command = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{SIZE}x{SIZE}",
        "-r", str(fps), "-i", "pipe:0",
    ]
    if audio_path:
        command += ["-stream_loop", "-1", "-i", audio_path]
    command += [
        "-t", str(duration), "-c:v", "libx264", "-preset", "veryfast",
        "-crf", "22", "-pix_fmt", "yuv420p",
    ]
    if audio_path:
        command += ["-c:a", "aac", "-b:a", "160k", "-shortest"]
    else:
        command += ["-an"]
    command += ["-movflags", "+faststart", output_path]

    process = subprocess.Popen(command, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        total_frames = math.ceil(duration * fps)
        assert process.stdin is not None
        for frame_no in range(total_frames):
            t = frame_no / fps
            frame = _frame_at(t, duration, pairs, images, names)
            process.stdin.write(frame.tobytes())
        process.stdin.close()
        stderr = process.stderr.read() if process.stderr else b""
        return_code = process.wait(timeout=180)
        if return_code:
            raise RuntimeError(stderr.decode("utf-8", "replace")[-2000:])
    except Exception:
        process.kill()
        process.wait()
        raise
    return output_path
