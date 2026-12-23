import struct, zlib, os

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icons")
os.makedirs(OUT, exist_ok=True)

def in_round_rect(x, y, box, r):
    x0, y0, x1, y1 = box
    if x < x0 or x > x1 or y < y0 or y > y1:
        return False
    cx = max(x0 + r, min(x, x1 - r))
    cy = max(y0 + r, min(y, y1 - r))
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r

def make(size, path):
    s = size
    blue = (47, 111, 237, 255)
    white = (255, 255, 255, 255)
    soft = (205, 225, 255, 255)
    gap = (47, 111, 237, 255)
    bg = (0.0, 0.0, 1.0, 1.0)
    back_tab = (0.40, 0.20, 0.84, 0.62)
    front_halo = (0.14, 0.34, 0.66, 0.82)
    front_tab = (0.18, 0.38, 0.62, 0.78)
    r_bg = 0.22 * s
    r_tab = 0.09 * s

    def box(b):
        return (b[0] * s, b[1] * s, b[2] * s, b[3] * s)

    rows = []
    for y in range(s):
        row = bytearray([0])
        for x in range(s):
            px = x + 0.5
            py = y + 0.5
            c = (0, 0, 0, 0)
            if in_round_rect(px, py, box(bg), r_bg):
                c = blue
                if in_round_rect(px, py, box(back_tab), r_tab):
                    c = soft
                if in_round_rect(px, py, box(front_halo), r_tab + 0.02 * s):
                    c = gap
                if in_round_rect(px, py, box(front_tab), r_tab):
                    c = white
            row.extend(c)
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", s, s, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)

for sz in (16, 48, 128):
    make(sz, os.path.join(OUT, f"icon{sz}.png"))
print("icons generated")
