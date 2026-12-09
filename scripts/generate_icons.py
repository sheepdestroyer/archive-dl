#!/usr/bin/env python3
"""Generate crisp PNG icons (16x16, 48x48, 128x128) for Antenati Full-Res Downloader."""

from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "icons"
ICONS_DIR.mkdir(parents=True, exist_ok=True)


def draw_icon(size: int) -> Image.Image:
    # Render at 4x supersampling for clean antialiasing
    scale = 4
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Archival deep navy-slate background with warm parchment-gold accent
    pad = max(scale, s // 16)
    radius = s // 4
    bg_color = (30, 58, 95, 255)       # #1E3A5F (matches Antenati header/footer navy)
    border_color = (212, 175, 106, 255) # #D4AF6A warm archival gold
    fg_color = (248, 245, 238, 255)    # #F8F5EE parchment white

    draw.rounded_rectangle(
        [pad, pad, s - pad, s - pad],
        radius=radius,
        fill=bg_color,
        outline=border_color if size >= 48 else None,
        width=max(scale, s // 32) if size >= 48 else 0,
    )

    cx = s // 2
    stroke = max(scale * 2, round(s * 0.11))

    # Downward arrow shaft
    shaft_top = round(s * 0.23)
    shaft_bottom = round(s * 0.60)
    draw.rounded_rectangle(
        [cx - stroke // 2, shaft_top, cx + stroke // 2, shaft_bottom],
        radius=stroke // 3,
        fill=fg_color,
    )

    # Arrowhead chevron
    head_y = round(s * 0.67)
    wing_x = round(s * 0.22)
    wing_y = round(s * 0.48)
    draw.polygon(
        [
            (cx, head_y),
            (cx - wing_x, wing_y),
            (cx - wing_x + stroke // 2, wing_y - stroke // 2),
            (cx, head_y - stroke),
            (cx + wing_x - stroke // 2, wing_y - stroke // 2),
            (cx + wing_x, wing_y),
        ],
        fill=fg_color,
    )

    # Archival tray / baseline bar in warm gold
    tray_y = round(s * 0.75)
    tray_h = max(scale * 2, round(s * 0.09))
    tray_left = round(s * 0.24)
    tray_right = round(s * 0.76)
    draw.rounded_rectangle(
        [tray_left, tray_y, tray_right, tray_y + tray_h],
        radius=tray_h // 2,
        fill=border_color,
    )

    return img.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    for size in (16, 48, 128):
        out_path = ICONS_DIR / f"icon-{size}.png"
        draw_icon(size).save(out_path, format="PNG")
        print(f"Created {out_path} ({size}x{size})")


if __name__ == "__main__":
    main()
