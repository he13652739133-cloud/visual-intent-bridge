from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
FRAME_DIR = ROOT / "demo" / "output" / "v016-release-handtest" / "frames"
OUTPUT = ROOT / "docs" / "assets" / "v016-demo.gif"
FRAME_NAMES = [
    "01-event-study-loaded.png",
    "02-inline-text-edit.png",
    "03-large-figure-mode.png",
    "04-large-figure-drilldown.png",
    "05-analysis-to-coefficient.png",
]
DURATIONS_MS = [1500, 1500, 1500, 1700, 2400]
MAX_WIDTH = 1100


def prepare(image: Image.Image) -> Image.Image:
    frame = image.convert("RGB")
    if frame.width > MAX_WIDTH:
        ratio = MAX_WIDTH / frame.width
        frame = frame.resize((MAX_WIDTH, round(frame.height * ratio)), Image.Resampling.LANCZOS)
    return frame.quantize(colors=192, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)


def main() -> None:
    paths = [FRAME_DIR / name for name in FRAME_NAMES]
    missing = [str(path) for path in paths if not path.exists()]
    if missing:
        raise SystemExit("Missing release handtest frames:\n" + "\n".join(missing))
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    frames = [prepare(Image.open(path)) for path in paths]
    frames[0].save(
        OUTPUT,
        save_all=True,
        append_images=frames[1:],
        duration=DURATIONS_MS,
        loop=0,
        optimize=True,
        disposal=2,
    )
    print(f"wrote {OUTPUT} ({OUTPUT.stat().st_size} bytes, {len(frames)} frames)")


if __name__ == "__main__":
    main()
