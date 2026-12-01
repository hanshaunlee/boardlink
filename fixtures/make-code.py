"""Render the original 18-second code walkthrough with Pillow and FFmpeg."""
import os
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).parent
W, H, FPS, SECONDS = 960, 540, 10, 18
FONT_ROOT = Path(os.environ.get("BOARDLINK_FONT_ROOT", "/System/Library/Fonts"))
MONO = FONT_ROOT / "Menlo.ttc"
SANS = FONT_ROOT / "Supplemental" / "Arial.ttf"

def font(face, size):
    return ImageFont.truetype(str(face), size)

header, code, small, badge = font(SANS, 25), font(MONO, 22), font(SANS, 17), font(SANS, 34)

def draw_frame(t):
    img = Image.new("RGB", (W, H), "#151a1c")
    draw = ImageDraw.Draw(img)
    draw.rectangle((0, 0, W, 74), fill="#1e2728")
    draw.text((28, 22), "Cart review  /  quote_total.py", font=header, fill="#f1f2eb")
    draw.text((711, 28), "Source walkthrough", font=small, fill="#b8c5bf")
    draw.rounded_rectangle((28, 103, 628, 512), radius=13, fill="#1d2527")
    draw.rounded_rectangle((652, 103, 932, 512), radius=13, fill="#222d2a")
    draw.text((681, 131), "Duplicate SKU test", font=header, fill="#f1f2eb")
    draw.text((681, 179), "A  $7    B  $16    A  $7", font=small, fill="#b8c5bf")
    draw.text((681, 233), "Expected total", font=small, fill="#b8c5bf")
    draw.text((681, 257), "$23", font=badge, fill="#e4e8dc")
    draw.text((681, 321), "Observed total", font=small, fill="#b8c5bf")
    draw.text((681, 345), "$23" if t >= 12 else "$30", font=badge, fill="#92e0b3" if t >= 12 else "#f3b892")
    rows = [
        "def quote_total(cart):",
        "    total, seen = 0, set()",
        "    for sku, price in cart:",
        "",
        "",
        "        seen.add(sku)",
        "        total += price",
        "    return total",
    ]
    if t >= 7.9:
        rows[3] = "        if sku in seen:"
    if t >= 9.0:
        rows[4] = "            continue"
    for i, line in enumerate(rows, 1):
        y = 128 + (i-1)*43
        draw.text((52, y+3), str(i), font=small, fill="#89978f")
        draw.text((96, y), line, font=code, fill="#cbefde" if i in (4,5) else "#d7ded7")
    return img

def main():
    cmd=["ffmpeg","-hide_banner","-loglevel","error","-y","-f","rawvideo","-pix_fmt","rgb24",
         "-s",f"{W}x{H}","-r",str(FPS),"-i","-","-an","-c:v","libx264","-pix_fmt","yuv420p",
         "-crf","19","-movflags","+faststart",str(ROOT/"Original code walkthrough.mp4")]
    with subprocess.Popen(cmd,stdin=subprocess.PIPE) as writer:
        for i in range(SECONDS*FPS):
            writer.stdin.write(draw_frame(i/FPS).tobytes())
    if writer.returncode:
        raise SystemExit(writer.returncode)

if __name__ == "__main__":
    main()
