"""Build the browser and Windows icons from the transparent icon.png (Pillow)."""

from io import BytesIO
from pathlib import Path
from struct import pack

from PIL import Image, ImageOps


root = Path(__file__).resolve().parents[1]
output = root / "assets" / "icons"
output.mkdir(parents=True, exist_ok=True)


def windows_frame(image, size):
    frame = ImageOps.pad(image, (size, size), Image.Resampling.LANCZOS)
    if size == 256:
        png = BytesIO()
        frame.save(png, format="PNG", optimize=True)
        return png.getvalue()

    # Explorer can extract small 32-bit DIB frames from classic .lnk icons.
    bottom_up = frame.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    pixels = bottom_up.tobytes("raw", "BGRA")
    mask_stride = ((size + 31) // 32) * 4
    mask = bytearray(size * mask_stride)
    for index, alpha in enumerate(bottom_up.getchannel("A").tobytes()):
        if alpha == 0:
            row, column = divmod(index, size)
            mask[row * mask_stride + column // 8] |= 0x80 >> (column % 8)
    header = pack("<IiiHHIIiiII", 40, size, size * 2, 1, 32, 0, len(pixels), 0, 0, 0, 0)
    return header + pixels + mask


def windows_icon(image):
    sizes = (16, 20, 24, 32, 40, 48, 64, 96, 128, 256)
    directory = bytearray(pack("<HHH", 0, 1, len(sizes)))
    frames = bytearray()
    for size in sizes:
        frame = windows_frame(image, size)
        offset = 6 + 16 * len(sizes) + len(frames)
        directory.extend(pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(frame), offset))
        frames.extend(frame)
    return directory + frames


with Image.open(root / "icon.png") as source:
    original = source.convert("RGBA")
    if original.getchannel("A").getextrema()[0] == 255:
        raise SystemExit("icon.png needs a transparent background")

    for size in (192, 512):
        ImageOps.pad(original, (size, size), Image.Resampling.LANCZOS).save(
            output / f"icon-{size}.png", optimize=True
        )

    ico = windows_icon(original)
    (root / "icon.ico").write_bytes(ico)
    # Older Windows links may still point at paperread.ico.
    (root / "paperread.ico").write_bytes(ico)
