"""Create the original sample from its drawings, with FFmpeg and Pillow."""
from pathlib import Path
import subprocess

from PIL import Image, ImageDraw

ROOT = Path(__file__).parent
WIDTH, HEIGHT, FPS, SECONDS = 640, 360, 10, 25
PAPER, INK = (244, 223, 142), (90, 40, 89)

GLYPHS = {
    "x": [[(1, 4), (8, 14)], [(9, 4), (1, 14)]],
    "y": [[(1, 4), (5, 12)], [(9, 4), (3, 19)]],
    "2": [[(1, 5), (3, 2), (7, 2), (9, 5), (8, 8), (1, 14), (10, 14)]],
    "3": [[(1, 2), (8, 2), (5, 7), (8, 8), (9, 11), (7, 14), (2, 14)]],
    "4": [[(7, 1), (1, 10), (10, 10)], [(7, 3), (7, 15)]],
    "5": [[(9, 2), (3, 2), (2, 7), (7, 7), (9, 10), (8, 13), (5, 15), (1, 13)]],
    "+": [[(1, 8), (10, 8)], [(5, 3), (5, 13)]],
    "-": [[(1, 8), (9, 8)]],
    "=": [[(1, 6), (10, 6)], [(1, 11), (10, 11)]],
}

def write(draw, text, x, y, count=None):
    strokes = [
        [(x + index * 35 + a * 2.6, y + b * 2.6) for a, b in path]
        for index, char in enumerate(text) for path in GLYPHS.get(char, [])
    ]
    for path in strokes[:count]:
        draw.line(path, fill=INK, width=5, joint="curve")

def frame(t):
    image = Image.new("RGB", (WIDTH, HEIGHT), (46, 52, 51))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((30, 20, 609, 339), radius=8, fill=PAPER)
    for y in range(51, 332, 27):
        draw.line((40, y, 603, y), fill=(226, 205, 137))
    write(draw, "2x+y=5", 105, 64)
    write(draw, "x-y=4", 105, 122)
    if t >= 8:
        write(draw, "3x=9".replace("9", " "), 105, 218, max(0, int((t - 8) * 32)))
        if t >= 8.3:
            draw.line([(227, 228), (216, 225), (213, 236), (224, 244), (232, 237), (228, 226), (228, 249), (223, 258)], fill=INK, width=5)
    if 14.0 <= t < 14.8:
        dx = int(65 * (t - 14.0))
        draw.polygon([(645, 317), (590-dx, 313), (467-dx, 207),
                      (477-dx, 199), (543, 227), (640, 228)], fill=(161, 104, 78))
    if t >= 18:
        write(draw, "x=3", 365, 219, max(0, int((t - 18) * 32)))
    return image

def main():
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo",
           "-pix_fmt", "rgb24", "-s", f"{WIDTH}x{HEIGHT}", "-r", str(FPS), "-i", "-",
           "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20",
           "-movflags", "+faststart", str(ROOT / "Original board exercise.mp4")]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
        for index in range(FPS * SECONDS):
            encoder.stdin.write(frame(index / FPS).tobytes())
    if encoder.returncode:
        raise SystemExit(encoder.returncode)

if __name__ == "__main__":
    main()
