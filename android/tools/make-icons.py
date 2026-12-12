"""Draws the Handwritten app icon and writes every Android icon resource.

Run from the android/ folder:  python3 tools/make-icons.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

NAVY = (19, 26, 46, 255)
CREAM = (247, 241, 227, 255)
PAPER = (253, 249, 237, 255)
RULE = (231, 220, 198, 255)
GOLD = (232, 217, 184, 255)

DRAW = 2048  # drawing canvas, downsampled to 512


def scale(value: float) -> float:
    return value * DRAW / 512.0


def draw_paper(icon: Image.Image, paper: Image.Image) -> None:
    """Paper sheet with a soft shadow and ruled lines."""
    shadow = Image.new("RGBA", icon.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [scale(126), scale(102), scale(390), scale(424)],
        radius=scale(4),
        fill=(60, 50, 30, 70),
    )
    icon.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(scale(10))))

    d = ImageDraw.Draw(paper)
    d.rounded_rectangle(
        [scale(124), scale(92), scale(388), scale(418)],
        radius=scale(3),
        fill=PAPER,
    )
    for i in range(10):
        y = scale(142 + i * 29)
        d.line([scale(158), y, scale(354), y], fill=RULE, width=int(scale(2.6)))


PEN_TIP = (250, 1550)
PEN_ANGLE = 45


def draw_pen() -> Image.Image:
    """The fountain pen, nib at the tip, drawn along +x then rotated."""
    size = 1800
    x0, y0 = PEN_TIP
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    # Nib: a slim wedge from the point to the grip.
    d.polygon(
        [
            (x0, y0),
            (x0 + 170, y0 - 20),
            (x0 + 233, y0 - 38),
            (x0 + 233, y0 + 38),
            (x0 + 170, y0 + 20),
        ],
        fill=NAVY,
    )
    # Slit and breather hole.
    d.line([(x0 + 14, y0), (x0 + 168, y0)], fill=PAPER, width=7)
    d.ellipse([x0 + 168, y0 - 17, x0 + 202, y0 + 17], fill=PAPER)

    # Grip section.
    d.rounded_rectangle(
        [x0 + 228, y0 - 44, x0 + 333, y0 + 44],
        radius=10,
        fill=NAVY,
    )

    # Gold ring between grip and barrel.
    d.rectangle([x0 + 331, y0 - 51, x0 + 353, y0 + 51], fill=GOLD)

    # Barrel with a rounded cap end.
    d.rounded_rectangle(
        [x0 + 351, y0 - 78, x0 + 1321, y0 + 78],
        radius=78,
        fill=NAVY,
    )

    # Thin gold band near the cap.
    d.rectangle([x0 + 1219, y0 - 78, x0 + 1243, y0 + 78], fill=GOLD)

    return layer.rotate(PEN_ANGLE, center=(x0, y0), resample=Image.BICUBIC)


def compose(with_background: bool, size: int) -> Image.Image:
    icon = Image.new("RGBA", (DRAW, DRAW), CREAM if with_background else (0, 0, 0, 0))
    paper = Image.new("RGBA", (DRAW, DRAW), (0, 0, 0, 0))
    draw_paper(icon, paper)
    icon.alpha_composite(paper)

    pen = draw_pen()
    icon.alpha_composite(
        pen,
        (int(scale(192)) - PEN_TIP[0], int(scale(352)) - PEN_TIP[1]),
    )
    return icon.resize((size, size), Image.LANCZOS)


def main() -> None:
    base = Path(__file__).resolve().parent.parent
    res = base / "app/src/main/res"

    full = compose(True, 512)
    (res / "drawable").mkdir(parents=True, exist_ok=True)
    full.save(res / "drawable/app_icon.png")

    foreground = compose(False, 432)
    (res / "drawable-xxxhdpi").mkdir(parents=True, exist_ok=True)
    foreground.save(res / "drawable-xxxhdpi/ic_launcher_foreground.png")

    for density, pixels in (
        ("mdpi", 48),
        ("hdpi", 72),
        ("xhdpi", 96),
        ("xxhdpi", 144),
        ("xxxhdpi", 192),
    ):
        folder = res / f"mipmap-{density}"
        folder.mkdir(parents=True, exist_ok=True)
        full.resize((pixels, pixels), Image.LANCZOS).save(folder / "ic_launcher.png")


if __name__ == "__main__":
    main()
