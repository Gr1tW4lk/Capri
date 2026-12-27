"""Мой движок для рисования модельки (Fable). Всё рисуется кодом: никаких вырезок из готовых картинок.

Фигура — список «осколков» (многоугольников) в единицах скелета. У каждого:
  fill   — цвет (r,g,b) или Grad(...) — переход цвета по расстоянию от точки или вдоль оси;
  edge   — фиолетовая кромка со сдвигом (как на арте: каждый осколок отбрасывает «неоновую тень»);
  glit   — блёстки: плотность (может расти к кончикам вместе с переходом цвета);
  cut    — список многоугольников-вырезов («битые пиксели», зазубрины).
Рисуем крупно (SS пикселей на единицу), потом уменьшаем — края гладкие, блёстки мелкие и чёткие."""
from __future__ import annotations

import math
import random
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw

# палитра (арт автора)
K = (5, 3, 9)            # чернила
CRIM = (255, 8, 70)      # малиновый
DEEP = (198, 0, 56)      # малиновый в тени
ROSE = (255, 96, 150)    # розовый — кончики прядей
PALE = (255, 190, 214)   # почти белый розовый — самые кончики
GREEN = (0, 250, 107)
GREEN_D = (0, 176, 82)
PURPLE = (197, 54, 202)
PURPLE_D = (112, 36, 170)
BLUE = (6, 107, 229)
WHITE = (252, 252, 252)

EDGE = (-1.05, 0.9)      # сдвиг кромки: влево-вниз (она смотрит вправо; повернётся влево — кромка справа, как на арте)
SS = 18                  # пикселей на единицу при рисовании (HD-спрайт = 9, обычный = 3)


@dataclass
class Grad:
    """Переход цвета. kind='radial': от c0 в точке center к c1 на расстоянии r1 (до r0 — чистый c0).
    kind='axis': вдоль отрезка p0→p1. mid — необязательный средний цвет. power — кривая перехода."""
    c0: tuple
    c1: tuple
    kind: str = 'radial'
    center: tuple = (0.0, 0.0)
    r0: float = 0.0
    r1: float = 100.0
    p0: tuple = (0.0, 0.0)
    p1: tuple = (0.0, 1.0)
    mid: tuple | None = None
    power: float = 1.0

    def t(self, x: np.ndarray, y: np.ndarray) -> np.ndarray:
        if self.kind == 'radial':
            d = np.hypot(x - self.center[0], y - self.center[1])
            t = (d - self.r0) / max(1e-6, self.r1 - self.r0)
        else:
            ax, ay = self.p1[0] - self.p0[0], self.p1[1] - self.p0[1]
            t = ((x - self.p0[0]) * ax + (y - self.p0[1]) * ay) / max(1e-6, ax * ax + ay * ay)
        return np.clip(t, 0, 1) ** self.power

    def color(self, t: np.ndarray) -> np.ndarray:
        c0, c1 = np.array(self.c0, np.float32), np.array(self.c1, np.float32)
        return c0 + (c1 - c0) * t[..., None]


def poly(pts, fill, edge=True, glit=0.0, cut=None, glit_grad=None, seed=None, edge_color=PURPLE, off=None):
    return dict(pts=[(float(x), float(y)) for x, y in pts], fill=fill, edge=edge, glit=glit, cut=cut or [], glit_grad=glit_grad, seed=seed,
                edge_color=edge_color, off=off)


def line(pts, color, width, edge=False):
    return dict(kind='line', pts=[(float(x), float(y)) for x, y in pts], fill=color, width=width, edge=edge, glit=0.0, cut=[], glit_grad=None, seed=None,
                edge_color=PURPLE, off=None)


def circle(cx, cy, r, n=72):
    return [(cx + math.cos(2 * math.pi * i / n) * r, cy + math.sin(2 * math.pi * i / n) * r) for i in range(n)]


def mirror_x(pts):
    return [(-x, y) for x, y in pts][::-1]


def rot(pts, deg, origin=(0.0, 0.0)):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    ox, oy = origin
    return [(ox + (x - ox) * c - (y - oy) * s, oy + (x - ox) * s + (y - oy) * c) for x, y in pts]


def move(pts, dx, dy):
    return [(x + dx, y + dy) for x, y in pts]


def bounds(shapes, pad=2.5):
    xs = [x for s in shapes for x, _ in s['pts']]
    ys = [y for s in shapes for _, y in s['pts']]
    return min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad


def _sparkles(draw: ImageDraw.ImageDraw, rnd: random.Random, box, n: int, ss: float, accept):
    """n блёсток в прямоугольнике box (px). accept(x,y) → 0..1 — вероятность принять (маска × плотность)."""
    x0, y0, x1, y1 = box
    for _ in range(n):
        x, y = rnd.uniform(x0, x1), rnd.uniform(y0, y1)
        if rnd.random() > accept(x, y):
            continue
        k = rnd.random()
        r = (0.06 + 0.36 * k ** 4) * ss            # в основном мелкая пыль, изредка крупная искра
        al = rnd.randint(150, 255)
        col = (255, 255, 255, al) if rnd.random() > 0.3 else (255, 206, 228, al)
        if r > 0.2 * ss and rnd.random() < 0.55:      # крупные — четырёхлучевой звёздочкой
            q = r * 0.3
            R = r * 1.9
            draw.polygon([(x, y - R), (x + q, y - q), (x + R, y), (x + q, y + q), (x, y + R), (x - q, y + q), (x - R, y), (x - q, y - q)], fill=col)
        else:
            draw.ellipse([x - r, y - r, x + r, y + r], fill=col)


def render(shapes, ss: int = SS, pad: float = 2.5, seed: int = 1):
    """Рисует фигуру. Возвращает (картинка RGBA в ss px/ед., x0, y0 — где левый верхний угол в единицах)."""
    x0, y0, x1, y1 = bounds(shapes, pad)
    W, H = int(math.ceil((x1 - x0) * ss)), int(math.ceil((y1 - y0) * ss))
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    P = lambda pts, dx=0.0, dy=0.0: [((x + dx - x0) * ss, (y + dy - y0) * ss) for x, y in pts]
    for i, s in enumerate(shapes):
        rnd = random.Random((s['seed'] if s['seed'] is not None else seed * 1000 + i))
        if s.get('kind') == 'line':
            d = ImageDraw.Draw(img)
            w = max(1, int(round(s['width'] * ss)))
            if s['edge']:
                d.line(P(s['pts'], *(s['off'] or EDGE)), fill=s['edge_color'] + (255,), width=w, joint='curve')
            d.line(P(s['pts']), fill=s['fill'] + (255,), width=w, joint='curve')
            continue
        # маска осколка (с вырезами) — только в его прямоугольнике
        xs = [p[0] for p in s['pts']]
        ys = [p[1] for p in s['pts']]
        off = s['off'] or EDGE
        bx0 = int(max(0, math.floor((min(xs) + min(0, off[0]) - x0) * ss) - 2))
        by0 = int(max(0, math.floor((min(ys) + min(0, off[1]) - y0) * ss) - 2))
        bx1 = int(min(W, math.ceil((max(xs) + max(0, off[0]) - x0) * ss) + 2))
        by1 = int(min(H, math.ceil((max(ys) + max(0, off[1]) - y0) * ss) + 2))
        bw, bh = bx1 - bx0, by1 - by0
        if bw <= 0 or bh <= 0:
            continue
        L = lambda pts, dx=0.0, dy=0.0: [((x + dx - x0) * ss - bx0, (y + dy - y0) * ss - by0) for x, y in pts]
        mask = Image.new('L', (bw, bh), 0)
        md = ImageDraw.Draw(mask)
        md.polygon(L(s['pts']), fill=255)
        for c in s['cut']:
            md.polygon(L(c), fill=0)
        if s['edge']:
            em = Image.new('L', (bw, bh), 0)
            ed = ImageDraw.Draw(em)
            ed.polygon(L(s['pts'], *off), fill=255)
            for c in s['cut']:
                ed.polygon(L(c, *off), fill=0)
            img.paste(Image.new('RGBA', (bw, bh), s['edge_color'] + (255,)), (bx0, by0), em)
        fill = s['fill']
        if isinstance(fill, Grad):
            yy, xx = np.mgrid[0:bh, 0:bw].astype(np.float32)
            ux, uy = (xx + bx0) / ss + x0, (yy + by0) / ss + y0
            t = fill.t(ux, uy)
            if fill.mid is None:
                rgb = fill.color(t)
            else:
                c0, m, c1 = (np.array(c, np.float32) for c in (fill.c0, fill.mid, fill.c1))
                a = np.clip(t * 2, 0, 1)[..., None]
                b = np.clip(t * 2 - 1, 0, 1)[..., None]
                rgb = (c0 + (m - c0) * a) * (1 - b) + c1 * b
            patch = Image.fromarray(np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), np.full((bh, bw), 255, np.uint8)]), 'RGBA')
        else:
            patch = Image.new('RGBA', (bw, bh), tuple(fill) + (255,))
        img.paste(patch, (bx0, by0), mask)
        if s['glit'] > 0:
            g = Image.new('RGBA', (bw, bh), (0, 0, 0, 0))
            gd = ImageDraw.Draw(g)
            ma = np.asarray(mask)
            gg = s['glit_grad']

            def accept(x, y, ma=ma, gg=gg):
                xi, yi = int(x), int(y)
                if xi < 0 or yi < 0 or xi >= bw or yi >= bh or ma[yi, xi] < 128:
                    return 0.0
                if gg is None:
                    return 1.0
                tt = float(gg.t(np.array((x + bx0) / ss + x0), np.array((y + by0) / ss + y0)))
                return 0.05 + 0.95 * tt      # у корней почти чисто, к кончикам — густо
            area = (bw / ss) * (bh / ss)
            _sparkles(gd, rnd, (0, 0, bw, bh), int(area * s['glit']), ss, accept)
            ga = np.minimum(np.asarray(g)[..., 3], ma)
            g = Image.fromarray(np.dstack([np.asarray(g)[..., :3], ga]), 'RGBA')
            base = img.crop((bx0, by0, bx1, by1))
            base.alpha_composite(g)
            img.paste(base, (bx0, by0))
    return img, x0, y0


def shrink(img: Image.Image, k: int) -> Image.Image:
    """Уменьшить в k раз без тёмной каймы по краям (через «умноженную» прозрачность)."""
    if k == 1:
        return img
    return img.convert('RGBa').resize((max(1, img.width // k), max(1, img.height // k)), Image.LANCZOS).convert('RGBA')
