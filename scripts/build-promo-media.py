from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import imageio_ffmpeg
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = ROOT / "docs" / "assets"
VIDEO_ROOT = ASSET_ROOT / "video"
SHOT_ROOT = ASSET_ROOT / "screenshots"
DEMO_ROOT = ROOT / "demo" / "output" / "v016-readme-story"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

GIFS = {
    "direct-edit": ASSET_ROOT / "demo-direct-edit.gif",
    "selection-ai": ASSET_ROOT / "demo-selection-ai.gif",
    "analysis-loop": ASSET_ROOT / "demo-analysis-loop.gif",
    "template-transfer": ASSET_ROOT / "demo-template-transfer.gif",
    "large-figure": ASSET_ROOT / "demo-large-figure.gif",
}

# Pick frames that show the actual product state rather than title cards.
SCREENSHOT_FRAMES = {
    "01-direct-edit.png": DEMO_ROOT / "direct-edit" / "02.png",
    "02-selection-ai.png": DEMO_ROOT / "selection-ai" / "02.png",
    "03-analysis-loop.png": DEMO_ROOT / "analysis-loop" / "07.png",
    "04-template-transfer.png": DEMO_ROOT / "template-transfer" / "04.png",
    "05-large-figure.png": DEMO_ROOT / "large-figure" / "02.png",
}


def run(args: list[str]) -> None:
    subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", *args], check=True)


def gif_to_mp4(src: Path, dst: Path, fps: int = 15) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    run([
        "-y",
        "-i", str(src),
        "-vf", f"fps={fps},crop=iw:ih-mod(ih\\,2),scale=1200:-2:flags=lanczos",
        "-an",
        "-c:v", "libx264",
        "-preset", "medium",
        "-crf", "23",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        str(dst),
    ])


def build_overview(dst: Path) -> None:
    """Build a short WeChat-friendly overview from the four core product stories."""
    inputs = [
        VIDEO_ROOT / "demo-direct-edit.mp4",
        VIDEO_ROOT / "demo-selection-ai.mp4",
        VIDEO_ROOT / "demo-analysis-loop.mp4",
        VIDEO_ROOT / "demo-template-transfer.mp4",
    ]
    args: list[str] = ["-y"]
    for item in inputs:
        args += ["-i", str(item)]

    # Keep the core story concise: direct edit, selection-aware AI,
    # data→analysis→figure, template transfer. Large Figure stays an extra.
    filter_complex = (
        "[0:v]trim=0:5.6,setpts=PTS/1.12[v0];"
        "[1:v]trim=0:4.8,setpts=PTS/1.10[v1];"
        "[2:v]trim=0:10.4,setpts=PTS/1.24[v2];"
        "[3:v]trim=0:6.2,setpts=PTS/1.12[v3];"
        "[v0][v1][v2][v3]concat=n=4:v=1:a=0[v]"
    )
    args += [
        "-filter_complex", filter_complex,
        "-map", "[v]",
        "-r", "15",
        "-an",
        "-c:v", "libx264",
        "-preset", "medium",
        "-crf", "23",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        str(dst),
    ]
    run(args)


def build_screenshots() -> None:
    SHOT_ROOT.mkdir(parents=True, exist_ok=True)
    for name, src in SCREENSHOT_FRAMES.items():
        image = Image.open(src).convert("RGB")
        # Electron screenshots are HiDPI. Export a practical 1487px-wide still.
        target_w = 1487
        target_h = round(image.height * target_w / image.width)
        image = image.resize((target_w, target_h), Image.Resampling.LANCZOS)
        image.save(SHOT_ROOT / name, optimize=True)


def probe(path: Path) -> str:
    proc = subprocess.run(
        [FFMPEG, "-hide_banner", "-i", str(path)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    text = proc.stderr
    duration = "?"
    for line in text.splitlines():
        if "Duration:" in line:
            duration = line.split("Duration:", 1)[1].split(",", 1)[0].strip()
            break
    return duration


def main() -> None:
    VIDEO_ROOT.mkdir(parents=True, exist_ok=True)
    for key, src in GIFS.items():
        gif_to_mp4(src, VIDEO_ROOT / f"demo-{key}.mp4")
    build_overview(VIDEO_ROOT / "vib-overview-wechat.mp4")
    build_screenshots()

    result = {
        "ffmpeg": FFMPEG,
        "videos": {
            p.name: {"bytes": p.stat().st_size, "duration": probe(p)}
            for p in sorted(VIDEO_ROOT.glob("*.mp4"))
        },
        "screenshots": {
            p.name: {"bytes": p.stat().st_size, "size": Image.open(p).size}
            for p in sorted(SHOT_ROOT.glob("*.png"))
        },
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
