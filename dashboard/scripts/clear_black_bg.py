from PIL import Image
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


def autocrop_alpha(img, pad=8):
    bbox = img.getbbox()
    if not bbox:
        return img
    l, t, r, b = bbox
    l = max(0, l - pad)
    t = max(0, t - pad)
    r = min(img.width, r + pad)
    b = min(img.height, b + pad)
    return img.crop((l, t, r, b))


def scrub_dark_fringe(img, thresh=50):
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a and r < thresh and g < thresh and b < thresh:
                px[x, y] = (0, 0, 0, 0)
    return img


card_path = root / 'hero-gmail-card.png'
card = Image.open(card_path)
print('card before', card.size, card.mode)
card2 = flood_clear_black(card, thresh=32)
card2 = autocrop_alpha(card2, pad=12)
card2.save(card_path, optimize=True)
print('card after', card2.size)

alt = root / 'Gmail Email Tracking Card.png'
if alt.exists():
    a = flood_clear_black(Image.open(alt), thresh=32)
    a = autocrop_alpha(a, pad=12)
    a.save(alt, optimize=True)
    print('alt card after', a.size)

wave_path = root / 'hero-wave-bg.png'
wave = Image.open(wave_path)
print('wave before', wave.size, wave.mode)
wave2 = flood_clear_black(wave, thresh=40)
wave2 = scrub_dark_fringe(wave2, thresh=50)
wave2 = autocrop_alpha(wave2, pad=4)
wave2.save(wave_path, optimize=True)
print('wave after', wave2.size)

altw = root / 'Pale Blue Wave Transparency Background.png'
if altw.exists():
    aw = flood_clear_black(Image.open(altw), thresh=40)
    aw = scrub_dark_fringe(aw, thresh=50)
    aw = autocrop_alpha(aw, pad=4)
    aw.save(altw, optimize=True)
    print('alt wave after', aw.size)

print('done')
