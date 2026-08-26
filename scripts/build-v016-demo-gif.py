from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
FRAME_DIR = ROOT / "demo" / "output" / "v016-readme-demo" / "frames"
OUTPUT = ROOT / "docs" / "assets" / "v016-demo.gif"
FRAME_NAMES = [
    "01-direct-edit-start.png",
    "02-select-data.png",
    "03-inline-text-edit.png",
    "04-drag-object.png",
    "05-ai-proposal.png",
    "06-ai-local-edit.png",
    "07-large-figure.png",
    "08-large-context-menu.png",
    "09-large-drilldown.png",
    "10-attach-data.png",
    "11-analysis-result.png",
    "12-coefficient-result.png",
]
DURATIONS_MS = [1250, 1050, 1350, 1350, 1450, 1450, 1350, 1300, 1450, 1250, 1700, 2400]
MAX_WIDTH = 1280


def prepare(image: Image.Image) -> Image.Image:
    frame = image.convert("RGB")
    if frame.width > MAX_WIDTH:
        ratio = MAX_WIDTH / frame.width
        frame = frame.resize((MAX_WIDTH, round(frame.height * ratio)), Image.Resampling.LANCZOS)
    return frame.quantize(colors=160, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)


def main() -> None:
    paths = [FRAME_DIR / name for name in FRAME_NAMES]
    missing = [str(path) for path in paths if not path.exists()]
    if missing:
        raise SystemExit("Missing README demo frames:\n" + "\n".join(missing))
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
