# Genera el icono de CARRY (1024/512/180 px) con supersampling
import math, random
from PIL import Image, ImageDraw, ImageFilter, ImageChops

S = 2048  # lienzo de trabajo
def lerp(a, b, t): return a + (b - a) * t
def mix(c1, c2, t): return tuple(int(lerp(c1[i], c2[i], t)) for i in range(len(c1)))

img = Image.new('RGBA', (S, S), (0, 0, 0, 0))

# ── fondo: degradado vertical verde noche + resplandor ──
bg = Image.new('RGBA', (S, S))
px = bg.load()
for y in range(S):
    t = y / S
    c = mix((18, 52, 36), (3, 14, 9), t ** 0.8)
    for x in range(S):
        px[x, y] = c + (255,)
glow = Image.new('L', (S, S), 0)
gd = ImageDraw.Draw(glow)
for r in range(900, 0, -12):
    gd.ellipse((1450 - r, 520 - r, 1450 + r, 520 + r), fill=int(70 * (1 - r / 900) ** 1.6))
glow = glow.filter(ImageFilter.GaussianBlur(40))
bg = Image.composite(Image.new('RGBA', (S, S), (255, 170, 90, 255)), bg, glow.point(lambda v: v))

# ── colinas y green con franjas de siega ──
hill = Image.new('RGBA', (S, S), (0, 0, 0, 0))
hd = ImageDraw.Draw(hill)
hd.ellipse((-900, 1380, 2600, 2900), fill=(30, 92, 52, 255))
hd.ellipse((-300, 1520, 2300, 2700), fill=(46, 128, 66, 255))
bg.alpha_composite(hill)
# franjas
stripes = Image.new('RGBA', (S, S), (0, 0, 0, 0))
sd = ImageDraw.Draw(stripes)
for i in range(-6, 14):
    x0 = i * 180
    sd.polygon([(x0, S), (x0 + 120, S), (x0 + 520, 1560), (x0 + 440, 1560)], fill=(255, 255, 255, 16))
mask = Image.new('L', (S, S), 0)
ImageDraw.Draw(mask).ellipse((-300, 1520, 2300, 2700), fill=255)
bg.paste(stripes, (0, 0), ImageChops.multiply(stripes.split()[3], mask))
img.alpha_composite(bg)

# ── bandera en el green ──
d = ImageDraw.Draw(img)
fx, fy = 560, 1600
d.ellipse((fx - 46, fy - 14, fx + 46, fy + 14), fill=(10, 30, 16, 255))
d.rectangle((fx - 9, fy - 620, fx + 9, fy), fill=(245, 245, 240, 255))
d.polygon([(fx + 9, fy - 620), (fx + 330, fy - 540), (fx + 9, fy - 450)], fill=(230, 40, 45, 255))
d.polygon([(fx + 9, fy - 620), (fx + 330, fy - 540), (fx + 240, fy - 560)], fill=(255, 90, 80, 255))

# ── trazador naranja con brillo ──
P0, P1, P2 = (260, 1840), (700, 300), (1380, 760)
def bez(t):
    return ((1 - t) ** 2 * P0[0] + 2 * (1 - t) * t * P1[0] + t * t * P2[0], (1 - t) ** 2 * P0[1] + 2 * (1 - t) * t * P1[1] + t * t * P2[1])
tr = Image.new('RGBA', (S, S), (0, 0, 0, 0))
tg = Image.new('RGBA', (S, S), (0, 0, 0, 0))
td, tgd = ImageDraw.Draw(tr), ImageDraw.Draw(tg)
N = 600
for i in range(N):
    t = i / N
    x, y = bez(t)
    w = lerp(14, 58, t)
    a = int(lerp(40, 255, t ** 0.7))
    td.ellipse((x - w / 2, y - w / 2, x + w / 2, y + w / 2), fill=(255, int(lerp(70, 140, t)), 30, a))
    gw = w * 2.6
    tgd.ellipse((x - gw / 2, y - gw / 2, x + gw / 2, y + gw / 2), fill=(255, 110, 40, int(a * 0.35)))
tg = tg.filter(ImageFilter.GaussianBlur(30))
img.alpha_composite(tg)
img.alpha_composite(tr)

# ── bola de golf con hoyuelos ──
cx, cy, R = 1420, 760, 380
ball = Image.new('RGBA', (S, S), (0, 0, 0, 0))
bp = ball.load()
lx, ly, lz = -0.45, -0.6, 0.66
ln = math.sqrt(lx * lx + ly * ly + lz * lz); lx, ly, lz = lx / ln, ly / ln, lz / ln
# centros de hoyuelos en esfera (espiral de Fibonacci)
dimples = []
M = 420
for k in range(M):
    z = 1 - 2 * (k + 0.5) / M
    rr = math.sqrt(1 - z * z)
    phi = k * math.pi * (3 - math.sqrt(5))
    dimples.append((rr * math.cos(phi), rr * math.sin(phi), z))
# rejilla para búsqueda rápida
from collections import defaultdict
grid = defaultdict(list)
for dv in dimples:
    grid[(int((dv[0] + 1) * 8), int((dv[1] + 1) * 8))].append(dv)
for y in range(cy - R - 2, cy + R + 2):
    for x in range(cx - R - 2, cx + R + 2):
        nx, ny = (x - cx) / R, (y - cy) / R
        q = nx * nx + ny * ny
        if q > 1: continue
        nz = math.sqrt(1 - q)
        # hoyuelo más cercano
        gx, gy = int((nx + 1) * 8), int((ny + 1) * 8)
        best = 9
        for ax in (-1, 0, 1):
            for ay in (-1, 0, 1):
                for dv in grid.get((gx + ax, gy + ay), ()):
                    if dv[2] < 0: continue
                    dd = (nx - dv[0]) ** 2 + (ny - dv[1]) ** 2 + (nz - dv[2]) ** 2
                    if dd < best: best = dd
        dist = math.sqrt(best)
        dimp = max(0.0, 1 - dist / 0.085)
        # normal perturbada por el hoyuelo
        lam = max(0.0, nx * lx + ny * ly + nz * lz)
        shade = 0.42 + 0.66 * lam - dimp * 0.2 * (1 - lam * 0.3)
        spec = max(0.0, (nx * lx + ny * ly + nz * lz)) ** 28 * 0.6
        rim = (1 - nz) ** 3 * 0.25
        v = min(1.0, shade + spec)
        col = (int(255 * min(1, v + rim * 0.3)), int(255 * min(1, v * 0.99 + rim * 0.25)), int(255 * min(1, v * 0.97 + rim * 0.4)))
        a = 255 if q < 0.995 else int(255 * (1 - (q - 0.995) / 0.005))
        bp[x, y] = col + (max(0, a),)
# sombra de la bola
sh = Image.new('RGBA', (S, S), (0, 0, 0, 0))
ImageDraw.Draw(sh).ellipse((cx - R * 0.95 + 40, cy - R * 0.95 + 60, cx + R * 0.95 + 40, cy + R * 0.95 + 60), fill=(0, 0, 0, 120))
sh = sh.filter(ImageFilter.GaussianBlur(40))
img.alpha_composite(sh)
img.alpha_composite(ball)
# ── esquinas redondeadas (formato iOS) ──
mask = Image.new('L', (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), radius=int(S * 0.225), fill=255)
final = Image.new('RGBA', (S, S), (0, 0, 0, 0))
final.paste(img, (0, 0), mask)
# iOS recorta el icono por su cuenta: para apple-touch-icon se usa la versión cuadrada
square = img.convert('RGB')
for size, name, sq in ((1024, 'icon-1024.png', True), (512, 'icon-512.png', True), (180, 'icon-180.png', True), (256, 'icon-round-256.png', False)):
    src = square if sq else final
    src.resize((size, size), Image.LANCZOS).save('icons/' + name)
print('ok')
