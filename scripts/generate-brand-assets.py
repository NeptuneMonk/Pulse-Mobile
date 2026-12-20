#!/usr/bin/env python3
"""Generate Pulse Mobile favicon, PWA icons, and the Open Graph card."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
BG = (11, 11, 20, 255)
VIOLET = (106, 0, 255, 255)
MAGENTA = (255, 61, 189, 255)
CYAN = (0, 229, 255, 255)
WHITE = (244, 241, 255, 255)
MUTED = (183, 176, 208, 255)

SPACE_BOLD = "/tmp/pulse-fonts/SpaceGrotesk-Bold.ttf"
SPACE_MED = "/tmp/pulse-fonts/SpaceGrotesk-Medium.ttf"
SPACE_REG = "/tmp/pulse-fonts/SpaceGrotesk-Regular.ttf"
MONO = "/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Medium.ttf"


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3)) + (255,)


def gradient_color(t):
    if t < 0.42:
        return lerp(CYAN, VIOLET, t / 0.42)
    return lerp(VIOLET, MAGENTA, (t - 0.42) / 0.58)


def draw_mark(draw, origin, scale, rounded_bg=False, canvas=None):
    ox, oy = origin
    if rounded_bg and canvas is not None:
        radius = int(14 * scale)
        draw.rounded_rectangle(
            [ox, oy, ox + 64 * scale, oy + 64 * scale],
            radius=radius,
            fill=BG,
        )

    def box(x, y, w, h, fill):
        draw.rounded_rectangle(
            [ox + x * scale, oy + y * scale, ox + (x + w) * scale, oy + (y + h) * scale],
            radius=max(1, 2.5 * scale),
            fill=fill,
        )

    box(7, 28, 5, 10, CYAN)
    box(15, 20, 5, 26, VIOLET)
    box(23, 12, 5, 40, MAGENTA)
    box(31, 22, 5, 22, gradient_color(0.55))

    # Stylized P: stem + bowl, filled with a left-to-right brand gradient.
    p = Image.new("RGBA", (int(64 * scale), int(64 * scale)), (0, 0, 0, 0))
    pd = ImageDraw.Draw(p)
    pd.rounded_rectangle(
        [40 * scale, 14 * scale, 46 * scale, 50 * scale],
        radius=max(1, 1.5 * scale),
        fill=WHITE,
    )
    pd.rounded_rectangle(
        [40 * scale, 14 * scale, 61.5 * scale, 37 * scale],
        radius=max(2, 10 * scale),
        fill=WHITE,
    )
    pd.rounded_rectangle(
        [46 * scale, 21.2 * scale, 54.7 * scale, 29.8 * scale],
        radius=max(1, 3 * scale),
        fill=(0, 0, 0, 0),
    )
    # Punch the bowl hole by drawing background if we have a solid bg.
    hole = Image.new("L", p.size, 0)
    hd = ImageDraw.Draw(hole)
    hd.rounded_rectangle(
        [46 * scale, 21.2 * scale, 54.7 * scale, 29.8 * scale],
        radius=max(1, 3 * scale),
        fill=255,
    )
    px = p.load()
    hx = hole.load()
    for y in range(p.size[1]):
        for x in range(p.size[0]):
            if hx[x, y]:
                px[x, y] = (0, 0, 0, 0)
            elif px[x, y][3]:
                t = min(1.0, max(0.0, (x / scale - 38) / 24))
                px[x, y] = gradient_color(t)
    canvas.alpha_composite(p, (int(ox), int(oy)))


def make_icon(size, pad_ratio=0.12):
    img = Image.new("RGBA", (size, size), BG)
    draw = ImageDraw.Draw(img)
    inner = size * (1 - 2 * pad_ratio)
    scale = inner / 64
    origin = ((size - inner) / 2, (size - inner) / 2)
    draw_mark(draw, origin, scale, canvas=img)
    return img


def make_favicon_ico():
    images = [make_icon(size, pad_ratio=0.08).convert("RGBA") for size in (16, 32, 48)]
    images[0].save(
        PUBLIC / "favicon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
        append_images=images[1:],
    )


def wave_layer(width, height):
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    for i, color in enumerate(
        [
            (106, 0, 255, 70),
            (255, 61, 189, 55),
            (0, 229, 255, 50),
        ]
    ):
        y = 430 + i * 28
        points = []
        for x in range(0, width + 20, 20):
            yy = y + int(26 * __import__("math").sin((x / 90) + i))
            points.append((x, yy))
        points += [(width, height), (0, height)]
        draw.polygon(points, fill=color)
    return layer.filter(ImageFilter.GaussianBlur(10))


def make_og_card():
    width, height = 1200, 630
    img = Image.new("RGBA", (width, height), BG)
    glow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([-80, 280, 520, 760], fill=(106, 0, 255, 90))
    gd.ellipse([760, 260, 1320, 760], fill=(0, 229, 255, 70))
    gd.ellipse([420, -120, 980, 260], fill=(255, 61, 189, 50))
    img = Image.alpha_composite(img, glow.filter(ImageFilter.GaussianBlur(40)))
    img = Image.alpha_composite(img, wave_layer(width, height))

    mark = make_icon(168, pad_ratio=0.08)
    img.alpha_composite(mark, (72, 72))

    draw = ImageDraw.Draw(img)
    title_font = ImageFont.truetype(SPACE_BOLD, 64)
    sub_font = ImageFont.truetype(SPACE_REG, 28)
    brand_font = ImageFont.truetype(SPACE_BOLD, 28)
    mono_font = ImageFont.truetype(MONO, 18)

    draw.text((260, 108), "PULSE MOBILE", font=brand_font, fill=WHITE)
    draw.text((260, 148), "ENCRYPTED PEER-TO-PEER CALLS", font=mono_font, fill=CYAN)
    draw.text((72, 280), "Encrypted Calls.", font=title_font, fill=WHITE)
    draw.text((72, 356), "On-Chain Signals.", font=title_font, fill=MAGENTA)
    subtitle = "Private P2P phone. Elektron signaling, then secure WebRTC."
    draw.text((72, 460), subtitle, font=sub_font, fill=MUTED)
    img.convert("RGB").save(PUBLIC / "og-card.png", format="PNG", optimize=True)


def main():
    PUBLIC.mkdir(exist_ok=True)
    make_icon(180, pad_ratio=0.1).save(PUBLIC / "apple-touch-icon.png")
    make_icon(192, pad_ratio=0.1).save(PUBLIC / "icon-192.png")
    make_icon(512, pad_ratio=0.1).save(PUBLIC / "icon-512.png")
    make_icon(32, pad_ratio=0.08).save(PUBLIC / "favicon-32.png")
    make_favicon_ico()
    make_og_card()
    print("wrote brand assets to", PUBLIC)


if __name__ == "__main__":
    main()
