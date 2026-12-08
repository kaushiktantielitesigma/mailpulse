from PIL import Image, ImageFilter, ImageChops
from collections import deque
from pathlib import Path

root = Path(r'd:\Kaushik\mailcheck\dashboard\public\images')


def near_black(p, thresh=28):
    r, g, b, a = p
    return a > 0 and r <= thresh and g <= thresh and b <= thresh


def flood_clear_black(img, thresh=28):
    img = img.convert('RGBA')
    w, h = img.size
    px = img.load()
    visited = [[False] * w for _ in range(h)]
    q = deque()

    def try_push(x, y):
        if 0 <= x < w and 0 <= y < h and not visited[y][x] and near_black(px[x, y], thresh):
            visited[y][x] = True
            q.append((x, y))

    for x in range(w):
        try_push(x, 0)
        try_push(x, h - 1)
    for y in range(h):
        try_push(0, y)
        try_push(w - 1, y)

    while q:
        x, y = q.popleft()
        px[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            try_push(nx, ny)
    return img


def scrub_dark(img, thresh=45):
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a and r < thresh and g < thresh and b < thresh:
                # keep mid greys that are part of laptop chrome by requiring near-equal RGB
                if max(r, g, b) <= thresh and abs(r - g) < 8 and abs(g - b) < 8 and r < 35:
                    px[x, y] = (0, 0, 0, 0)
    return img


def autocrop(img, pad=16):
    bbox = img.getbbox()
    if not bbox:
        return img
    l, t, r, b = bbox
    l = max(0, l - pad)
    t = max(0, t - pad)
    r = min(img.width, r + pad)
    b = min(img.height, b + pad)
    return img.crop((l, t, r, b))


def feather(img, blur=24):
    r, g, b, a = img.split()
    hard = a.point(lambda p: 255 if p > 12 else 0)
    soft = hard.filter(ImageFilter.GaussianBlur(blur))
    new_a = ImageChops.multiply(a, soft)
    return Image.merge('RGBA', (r, g, b, new_a))


def pad_transparent(img, pad=40):
    out = Image.new('RGBA', (img.width + pad * 2, img.height + pad * 2), (0, 0, 0, 0))
    out.paste(img, (pad, pad), img)
    return out


# Laptop / analytics dashboard → hero
src = root / 'Gmail Email Analytics Dashboard.png'
laptop = Image.open(src)
print('laptop before', laptop.size, laptop.mode)
laptop = flood_clear_black(laptop, thresh=30)
laptop = scrub_dark(laptop, thresh=40)
laptop = autocrop(laptop, pad=20)
laptop = pad_transparent(laptop, pad=36)
laptop = feather(laptop, blur=18)
out_laptop = root / 'hero-laptop.png'
laptop.save(out_laptop, optimize=True)
print('laptop after', laptop.size, '->', out_laptop.name)

# Wave: re-process original pale blue wave for clean transparency
wave_src = root / 'Pale Blue Wave Transparency Background.png'
if not wave_src.exists():
    wave_src = root / 'hero-wave-bg.png'
wave = Image.open(wave_src)
print('wave before', wave.size, wave.mode)
wave = flood_clear_black(wave, thresh=42)
# clear remaining near-black fringe
px = wave.load()
w, h = wave.size
for y in range(h):
    for x in range(w):
        r, g, b, a = px[x, y]
        if a and r < 55 and g < 55 and b < 55:
            px[x, y] = (0, 0, 0, 0)
wave = autocrop(wave, pad=2)
wave_out = root / 'hero-wave-bg.png'
wave.save(wave_out, optimize=True)
print('wave after', wave.size)

# quick stats
for p in (out_laptop, wave_out):
    im = Image.open(p).convert('RGBA')
    data = list(im.getdata())
    n = len(data)
    trans = sum(1 for pix in data if pix[3] == 0)
    print(p.name, 'trans%', round(100 * trans / n, 1), 'corner', im.getpixel((0, 0)))

print('done')
