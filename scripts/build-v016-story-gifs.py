from __future__ import annotations

import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
SOURCE_ROOT = ROOT / "demo" / "output" / "v016-readme-story"
ASSET_ROOT = ROOT / "docs" / "assets"
OUTPUTS = {
    "direct-edit": "demo-direct-edit.gif",
    "selection-ai": "demo-selection-ai.gif",
    "analysis-loop": "demo-analysis-loop.gif",
    "template-transfer": "demo-template-transfer.gif",
    "large-figure": "demo-large-figure.gif",
}


def ease(t: float) -> float:
    return 1 - (1 - t) ** 3


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def normalize_camera(camera: dict | None, src_w: int, src_h: int, aspect: float, coordinate_space: dict | None = None) -> tuple[float, float, float, float]:
    """Resolve a center+zoom camera without pushing the subject to an edge.

    The old demo renderer accepted an arbitrary focus rectangle and then
    repeatedly expanded/clamped it. For large DOM containers that meant the
    math could be valid while the visible figure ended up in a corner. Product
    demos now store the visual subject centre explicitly and animate zoom around
    that centre.
    """
    base_w = min(float(src_w), float(src_h) * aspect)
    base_h = base_w / aspect
    default_cx = src_w / 2
    default_cy = src_h / 2
    css_w = float((coordinate_space or {}).get("width") or src_w)
    css_h = float((coordinate_space or {}).get("height") or src_h)
    scale_x = src_w / css_w if css_w else 1.0
    scale_y = src_h / css_h if css_h else 1.0

    if not camera:
        cx, cy, zoom = default_cx, default_cy, 1.0
    elif "cx" in camera or "zoom" in camera:
        cx = float(camera.get("cx", css_w / 2)) * scale_x
        cy = float(camera.get("cy", css_h / 2)) * scale_y
        zoom = min(1.75, max(1.0, float(camera.get("zoom", 1.0))))
    else:
        # Backward-compatible support for any old x/y/w/h manifest.
        x = float(camera.get("x", 0)) * scale_x
        y = float(camera.get("y", 0)) * scale_y
        w = max(120.0, float(camera.get("w", css_w)) * scale_x)
        h = max(80.0, float(camera.get("h", css_h)) * scale_y)
        cx = x + w / 2
        cy = y + h / 2
        zoom = min(1.75, max(1.0, min(base_w / w, base_h / h)))

    w = base_w / zoom
    h = base_h / zoom
    x = min(max(0.0, cx - w / 2), max(0.0, src_w - w))
    y = min(max(0.0, cy - h / 2), max(0.0, src_h - h))
    return x, y, w, h


def crop_resize(image: Image.Image, camera: tuple[float, float, float, float], out_w: int, out_h: int) -> Image.Image:
    x, y, w, h = camera
    crop = image.crop((round(x), round(y), round(x + w), round(y + h)))
    return crop.resize((out_w, out_h), Image.Resampling.LANCZOS)


def map_point(point: dict | None, camera: tuple[float, float, float, float], out_w: int, out_h: int) -> tuple[float, float] | None:
    if not point:
        return None
    x, y, w, h = camera
    return ((float(point["x"]) - x) / w * out_w, (float(point["y"]) - y) / h * out_h)


def load_font(size: int, bold: bool = False):
    candidates = [
        Path("C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf"),
        Path("C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf"),
    ]
    for candidate in candidates:
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default()


TITLE_FONT = load_font(31, True)
CAPTION_FONT = load_font(24, True)
FOOTER_H = 54


def draw_cursor(draw: ImageDraw.ImageDraw, pos: tuple[float, float] | None, click_phase: float = 0.0):
    if not pos:
        return
    x, y = pos
    pts = [(x, y), (x + 3, y + 28), (x + 10, y + 20), (x + 18, y + 34), (x + 24, y + 30), (x + 15, y + 17), (x + 28, y + 16)]
    draw.polygon(pts, fill="white", outline="#171717")
    draw.line(pts + [pts[0]], fill="#171717", width=2)
    if click_phase > 0:
        radius = 20 + 16 * click_phase
        alpha = int(220 * (1 - click_phase))
        draw.ellipse((x - radius, y - radius, x + radius, y + radius), outline=(210, 54, 54, alpha), width=4)


def compose_frame(frame: Image.Image, title: str, caption: str, first: bool) -> Image.Image:
    composed = Image.new("RGBA", (frame.width, frame.height + FOOTER_H), (25, 25, 25, 255))
    composed.paste(frame, (0, 0))
    draw = ImageDraw.Draw(composed, "RGBA")
    if first:
        tw = draw.textbbox((0, 0), title, font=TITLE_FONT)[2]
        x = 34
        y = 28
        draw.rounded_rectangle((x - 14, y - 10, x + tw + 14, y + 46), radius=13, fill=(18, 18, 18, 224))
        draw.text((x, y), title, font=TITLE_FONT, fill="white")

    if caption:
        bbox = draw.textbbox((0, 0), caption, font=CAPTION_FONT)
        text_w = bbox[2] - bbox[0]
        x = (composed.width - text_w) / 2
        y = frame.height + 12
        draw.text((x, y), caption, font=CAPTION_FONT, fill="white")
    return composed


def render_demo(folder: Path, output: Path):
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    fps = int(manifest.get("fps", 12))
    out_w = int(manifest.get("width", 1200))
    out_h = int(manifest.get("height", 675))
    aspect = out_w / out_h
    specs = manifest["frames"]
    images = [Image.open(spec["file"]).convert("RGB") for spec in specs]
    src_w, src_h = images[0].size
    coordinate_space = manifest.get("coordinateSpace") or {}
    cameras = [normalize_camera(spec.get("camera"), src_w, src_h, aspect, coordinate_space) for spec in specs]

    frames: list[Image.Image] = []
    durations: list[int] = []
    frame_ms = round(1000 / fps)

    for index, spec in enumerate(specs):
        image = images[index]
        current_camera = cameras[index]
        next_camera = cameras[min(index + 1, len(cameras) - 1)]
        cursor = spec.get("cursor")
        next_cursor = specs[min(index + 1, len(specs) - 1)].get("cursor")
        hold_ms = int(spec.get("hold", 900))
        transition_ms = int(spec.get("transition", 320)) if index < len(specs) - 1 else 0
        hold_frames = max(1, round(hold_ms / frame_ms))
        transition_frames = max(0, round(transition_ms / frame_ms))

        for j in range(hold_frames):
            rendered = crop_resize(image, current_camera, out_w, out_h).convert("RGBA")
            composed = compose_frame(rendered, manifest["title"], spec.get("caption", ""), first=(index == 0 and j < min(hold_frames, fps)))
            frames.append(composed.convert("RGB"))
            durations.append(frame_ms)

        for j in range(transition_frames):
            t = ease((j + 1) / max(1, transition_frames))
            camera = tuple(lerp(current_camera[k], next_camera[k], t) for k in range(4))
            rendered = crop_resize(image, camera, out_w, out_h).convert("RGBA")
            composed = compose_frame(rendered, manifest["title"], spec.get("caption", ""), first=False)
            frames.append(composed.convert("RGB"))
            durations.append(frame_ms)

    output.parent.mkdir(parents=True, exist_ok=True)
    palette_frames = [frame.quantize(colors=96, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG) for frame in frames]
    # Preserve the rendered tween timeline at 12 fps. The GIF encoder may merge
    # identical hold frames, but camera-motion frames remain distinct.
    palette_frames[0].save(output, save_all=True, append_images=palette_frames[1:], duration=durations, loop=0, optimize=True, disposal=2)
    print(f"{output.name}: {len(frames)} frames, {sum(durations)/1000:.1f}s, {output.stat().st_size/1024/1024:.2f} MB")


def main():
    for folder_name, filename in OUTPUTS.items():
        folder = SOURCE_ROOT / folder_name
        if not (folder / "manifest.json").exists():
            raise SystemExit(f"missing manifest: {folder / 'manifest.json'}")
        render_demo(folder, ASSET_ROOT / filename)


if __name__ == "__main__":
    main()
