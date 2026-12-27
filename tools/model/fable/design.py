"""Капри — моделька Fable: нарисована кодом с нуля (без вырезок из арта и без частей прежней модели).
Единицы — скелета приложения: бёдра в (0,0), земля y=160, конечности в покое смотрят вниз. Она смотрит ВПРАВО
(мордочка к +x); в приложении при повороте влево получается расклад арта автора: чёрные рука и нога слева, малиновые справа.

Правила рисунка (взяты с арта автора, остальное — моё):
  • всё из острых осколков, ни одной кривой, кроме глаз;
  • три цвета света на чёрном: малиновый с блёстками, неон-зелёный, фиолетовая кромка-тень у каждого осколка;
  • копна — взрыв кристаллов: у корней густо-малиновая, к кончикам светлеет и густо искрит; три слоя (задний тяжёлый, передний лёгкий);
  • лицо: зелёная полоса-визор — верх головы; глаза-кольца в чёрных остроугольных линзах; красная прядь клином между глаз;
    низ лица — чёрный перевёрнутый треугольник; рот — тонкий белый зигзаг.
"""
from __future__ import annotations

import math

from draw import (BLUE, CRIM, DEEP, EDGE, GREEN, GREEN_D, K, PALE, PURPLE, PURPLE_D, ROSE, WHITE, Grad, circle, line, mirror_x, move, poly, rot)

# ------------------------------------------------------------------ скелет (как у приложения — анимации остаются в силе)
NECK = (0.0, -64.0)
SHOULDER = {'l': (-13.87, -54.39), 'r': (13.87, -54.39)}
ELBOW = 34.48
WRIST = 36.26
HIP = {'l': (-8.18, 4.27), 'r': (8.18, 4.27)}
KNEE = {'l': (-3.2, 68.0), 'r': (3.2, 68.0)}
ANKLE = {'l': (-1.6, 56.0), 'r': (1.6, 56.0)}
FOOT_H = 17.61
HAIR_AT = (-10.0, -40.0)      # крепление копны — от шеи (чуть выше линии глаз)

# стороны: 'r' — передняя по ходу (рисуется поверх торса) — чёрная; 'l' — задняя — малиновая с блёстками
INK = {'r': K, 'l': CRIM}


def glitter(side):
    return 0.0 if side == 'r' else 1.0


def ink_of(side, y0, y1, a=(206, 0, 58), b=(255, 30, 88)):
    """заливка части: чёрная или малиновая с переходом сверху (y0) вниз (y1)"""
    return K if side == 'r' else Grad(a, b, 'axis', p0=(0, y0), p1=(0, y1))


def spark_of(side, y0, y1):
    return None if side == 'r' else Grad(K, K, 'axis', p0=(0, y0), p1=(0, y1), power=1.3)


# ------------------------------------------------------------------ ГОЛОВА
# Срисована по точкам с крупного плана автора (кадр 247x310, лицо почти анфас, мордочкой влево) и отражена.
KH = 0.52                     # единиц скелета на пиксель кадра
_NX, _NY = 92.0, 150.0        # куда на кадре приходит шея


def H(pts):
    """точки кадра → единицы скелета от сустава шеи, мордочкой вправо"""
    return [(-(x - _NX) * KH, (y - _NY) * KH + 2.0) for x, y in pts]


EYES = [  # центр на кадре, радиус зелёного кольца, радужки, зрачка, чёрной линзы
    dict(c=(136.7, 87.0), ring=10.6, blue=6.4, white=2.9, lens=14.2),   # дальний от мордочки (в приложении — слева)
    dict(c=(81.3, 85.3), ring=11.8, blue=7.1, white=3.3, lens=16.2),    # у мордочки (справа)
]
RING_W = 1.5
MOUTH_C = (111.0, 115.0)
MOUTH_ZIG = [(90, 118), (100, 113.8), (106.7, 116.2), (115, 112), (119.7, 115.8), (132.5, 111.2)]
_MASK = [(76, 61.5), (98, 61.5), (100.5, 100), (124, 64), (156, 62), (154, 104), (64, 106.5), (61.7, 75)]
_STRAND = [(97.5, 43), (100.5, 100.5), (124, 64), (139, 40), (121, 12)]
_JAW = [(76, 61.5), (61.7, 75), (40, 97), (38.5, 103), (62, 127), (86, 148.5), (99, 149), (132, 126), (150, 113), (165, 101.5), (154, 104), (64, 106.5)]
_SIDE = [(156, 62), (168, 66), (173, 82), (165, 101.5), (154, 104)]
_SPIKE_F = [(76, 61.5), (97.5, 43), (98, 61.5)]                      # малый шип у мордочки
_SPIKE_B = [(124, 64), (190, -6), (186, 10), (198, -22), (172, 50), (156, 62)]   # большой шип с зазубриной, наклонён назад
_FAN = [[(167, 54), (236, 38), (169, 65)], [(161, 66), (250, 68), (173, 81)], [(170, 80), (228, 98), (166, 95)]]
_LENS = [
    [[(126.7, 78.3), (122.5, 70.8), (133.3, 73.3)], [(124, 90), (117.5, 100), (131, 99)], [(143, 96.5), (152.5, 103.7), (148.5, 91)],
     [(147, 76), (155.6, 72), (155, 93), (149, 96)]],
    [[(88, 71), (98.7, 67.5), (96, 80)], [(68.5, 92), (66.7, 104.7), (76, 98.5)], [(65.5, 82), (72.5, 65), (84, 69.5)]],
]


def head(eyes=False, mouth=None):
    sh = [poly(H(f), K, off=(-0.8, 0.7)) for f in _FAN]
    sh.append(poly(H(_SPIKE_B), K))
    sh.append(poly(H(_SIDE), K))
    sh.append(poly(H(_JAW), K, off=(-1.2, 1.0)))
    sh.append(poly(H(_MASK), GREEN, edge=False))
    sh.append(poly(H(_STRAND), Grad((255, 44, 100), (226, 2, 62), 'axis', p0=H([(100.5, 100.5)])[0], p1=H([(120, 38)])[0]), edge=False, glit=0.5, seed=77))
    sh.append(poly(H(_SPIKE_F), K, edge=False))
    for e, tris in zip(EYES, _LENS):
        c = H([e['c']])[0]
        sh.append(poly(circle(c[0], c[1], e['lens'] * KH), K, edge=False))
        for t in tris:
            sh.append(poly(H(t), K, edge=False))
        if eyes:
            sh.append(poly(circle(c[0], c[1], e['ring'] * KH), GREEN, edge=False))
            sh.append(poly(circle(c[0], c[1], (e['ring'] - RING_W) * KH), K, edge=False))
            sh.append(poly(circle(c[0], c[1], e['blue'] * KH), BLUE, edge=False))
            sh.append(poly(circle(c[0], c[1], e['white'] * KH), WHITE, edge=False))
    if mouth == 'zig':
        sh.append(line(H(MOUTH_ZIG), WHITE, 0.42))
    return sh


def eye_geo():
    out = []
    for e in EYES:
        c = H([e['c']])[0]
        out.append({'x': round(c[0], 2), 'y': round(c[1], 2), 'ring': round(e['ring'] * KH, 2), 'inner': round((e['ring'] - RING_W) * KH, 2),
                    'iris': round(e['blue'] * KH, 2), 'pupil': round(e['white'] * KH, 2), 'lens': round(e['lens'] * KH, 2)})
    return out


def mouth_geo():
    m = H([MOUTH_C])[0]
    zig = [[round(x - m[0], 2), round(y - m[1], 2)] for x, y in H(MOUTH_ZIG)][::-1]
    return {'x': round(m[0], 2), 'y': round(m[1], 2), 'zig': zig, 'u': 0.168}


# ------------------------------------------------------------------ КОПНА: взрыв кристаллов в три слоя
# осколок: точки (доля длины вдоль оси, доля ширины поперёк). Крупные кристаллы со сколами, а не иголки.
PATTERNS = {
    'blade': [(0, -.32), (.34, -.50), (1, 0), (.46, .44), (0, .32)],
    'wedge': [(0, -.40), (.26, -.50), (1, .14), (.62, .44), (0, .40)],
    'slab': [(0, -.34), (.30, -.50), (.78, -.42), (.74, -.15), (1, -.03), (.86, .22), (.50, .45), (0, .34)],
    'tower': [(0, -.30), (.52, -.47), (.58, -.20), (.80, -.23), (.86, -.50), (1, -.12), (.90, .28), (.40, .46), (0, .30)],
    'step': [(0, -.32), (.30, -.50), (.60, -.40), (.64, -.16), (1, 0), (.50, .42), (0, .32)],
    'fork': [(0, -.32), (.40, -.50), (.88, -.40), (.70, -.10), (1, .12), (.55, .46), (0, .32)],
    'notch': [(0, -.32), (.34, -.50), (.50, -.45), (.52, -.22), (.65, -.20), (.67, -.37), (1, 0), (.42, .45), (0, .32)],
    'bolt': [(0, -.28), (.32, -.46), (.52, -.26), (.58, -.44), (1, -.06), (.62, .20), (.56, .42), (.30, .45), (0, .28)],
}


def shard(a, length, width, pat='blade', bend=0.0, flip=False, r0=4.0):
    ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
    pts = []
    for t, u in PATTERNS[pat]:
        if flip:
            u = -u
        r = r0 + t * (length - r0)
        v = u * width + bend * t * t
        pts.append((ca * r - sa * v, sa * r + ca * v))
    return pts[::-1] if flip else pts


def frag(a, r, size, spin=20.0, k=0.55):
    """отколовшийся кусочек у кончика пряди: маленький ромб"""
    ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
    cx, cy = ca * r, sa * r
    return rot([(cx - size, cy), (cx, cy - size * k), (cx + size * 1.25, cy), (cx, cy + size * k)], a + spin, (cx, cy))


# (угол°, длина, ширина, узор, изгиб, отразить) — 0° вперёд (к лицу), 270° вверх, 180° назад.
# Силуэт — не шар, а пламя: тяжёлая масса назад и вверх, длинная прядь вниз за спину, к лицу — коротко.
HAIR_BACK = [
    (140, 96, 44, 'wedge', 10, False), (162, 126, 52, 'slab', -6, False), (186, 112, 46, 'notch', 0, True), (208, 142, 58, 'fork', 0, False),
    (234, 120, 50, 'slab', 0, True), (258, 138, 52, 'fork', 0, True), (283, 114, 46, 'wedge', 0, True), (306, 84, 40, 'step', -4, False),
    (330, 52, 28, 'blade', 0, False),
]
HAIR_MID = [
    (150, 82, 34, 'bolt', 0, False), (174, 96, 38, 'step', 0, True), (197, 88, 36, 'wedge', 4, False), (221, 104, 40, 'notch', 0, False),
    (246, 92, 36, 'fork', 0, True), (270, 104, 38, 'slab', 0, False), (294, 80, 32, 'blade', -3, True), (318, 58, 24, 'wedge', 0, False),
]
HAIR_FRONT = [
    (116, 92, 20, 'bolt', 10, False), (130, 74, 22, 'wedge', 6, False), (146, 60, 26, 'blade', 0, True), (176, 62, 26, 'step', 0, False), (206, 66, 26, 'wedge', 0, True),
    (236, 70, 26, 'notch', 0, False), (264, 72, 24, 'blade', 0, False), (290, 60, 22, 'step', 0, True), (314, 44, 18, 'blade', 0, False),
]
HAIR_FRAGS = {  # слой → [(угол, расстояние, размер)]
    0: [(163, 134, 4.6), (209, 149, 5.4), (259, 144, 4.4), (236, 127, 3.6), (141, 104, 3.8), (284, 120, 3.4), (187, 119, 3.0)],
    1: [(222, 112, 3.4), (271, 112, 3.6), (175, 104, 3.0), (247, 99, 2.6)],
    2: [(113, 100, 2.8), (265, 78, 2.4), (131, 80, 2.2)],
}
HAIR_SLIVERS = [(190, 52, 5.0), (154, 44, 4.0), (238, 42, 3.8), (214, 35, 3.2)]   # чёрные просветы у головы (как на арте)
HAIR_TONE = [  # корни → середина → кончики
    ((150, 0, 44), (226, 2, 62), (255, 120, 166)),
    ((196, 0, 54), (255, 8, 70), (255, 156, 190)),
    ((228, 2, 64), (255, 44, 100), (255, 204, 222)),
]


def _tint(c, k):
    return tuple(max(0, min(255, int(round(v * k)))) for v in c)


def hair(layer):
    spec = (HAIR_BACK, HAIR_MID, HAIR_FRONT)[layer]
    c0, mid, c1 = HAIR_TONE[layer]
    r0 = (34, 28, 22)[layer]
    off = ((-2.0, 1.7), (-1.6, 1.35), (-1.25, 1.05))[layer]
    dens = (1.5, 1.7, 1.9)[layer]

    def G(reach, k=1.0):
        return Grad(_tint(c0, k), _tint(c1, min(1.0, k + 0.04)), 'radial', center=(0, 0), r0=r0, r1=reach, mid=_tint(mid, k), power=1.05)

    def GG(reach):     # где искрит: ближе к кончику
        return Grad(c0, c1, 'radial', center=(0, 0), r0=r0 + reach * 0.16, r1=reach * 0.98, power=1.7)

    sh = []
    # ядро у головы — чтобы между осколками не было дыр
    core = (40, 33, 26)[layer]
    sh.append(poly([(math.cos(math.radians(a)) * core * (1 if i % 2 else 0.84), math.sin(math.radians(a)) * core * (1 if i % 2 else 0.84))
                    for i, a in enumerate(range(118, 352, 18))] + [(9, -5), (5, 11)], G(core * 3.2), edge=False, glit=0.0, seed=500 + layer))
    for i, (a, ln, w, pat, bend, flip) in enumerate(spec):
        k = (0.90, 1.0, 0.95, 1.06, 0.92, 1.03, 0.97, 1.08, 0.94)[(i * 5 + layer * 2) % 9]     # соседние кристаллы чуть разного тона — видно грани
        sh.append(poly(shard(a, ln, w, pat, bend, flip), G(ln, k), glit=dens, glit_grad=GG(ln), seed=layer * 100 + i, off=off))
    for i, (a, r, size) in enumerate(HAIR_FRAGS[layer]):
        sh.append(poly(frag(a, r, size), G(r * 0.9, 1.05), glit=dens * 1.3, glit_grad=GG(r * 0.8), seed=layer * 100 + 50 + i, off=(off[0] * 0.6, off[1] * 0.6)))
    if layer == 2:
        for a, ln, w in HAIR_SLIVERS:
            sh.append(poly(shard(a, ln, w, 'blade', 0, False, r0=16), K, edge=False))
    return sh


# ------------------------------------------------------------------ ТОРС: «песочные часы» из осколков
_HALF = [(2.4, -66.5), (2.6, -58.8), (9.0, -57.4), (15.2, -55.4), (16.2, -51.8), (14.6, -46.6), (13.4, -42.2), (13.9, -38.6), (11.8, -33.8), (8.0, -28.8),
         (5.6, -24.4), (6.0, -20.2), (9.2, -14.2), (13.0, -7.6), (15.8, -1), (16.6, 5.0), (15.0, 9.6), (8.2, 12.2), (0, 10.6)]


def torso():
    body = _HALF + [(-x, y) for x, y in reversed(_HALF[:-1])]
    sh = [poly(body, K, off=(-1.2, 1.0))]
    # шея: зелёная жилка
    sh.append(poly([(-1.6, -66), (1.4, -65.6), (0.7, -56.6), (-2.3, -58.2)], GREEN, edge=False))
    # через грудь — малиновая перевязь-осколок от заднего плеча к талии спереди, с чёрной трещиной-молнией
    sash = [(-14.6, -54.6), (-6, -56.9), (1.8, -55.4), (7.0, -45.4), (9.8, -36.6), (5.2, -28.2), (1.4, -30.6), (-2.6, -38.6), (-10.2, -41.2), (-13.8, -46.8)]
    sh.append(poly(sash, Grad(ROSE, (214, 0, 58), 'axis', p0=(-12, -56), p1=(6, -29), mid=CRIM), glit=1.3, glit_grad=Grad(K, K, 'axis', p0=(6, -29), p1=(-12, -56)),
                   off=(-0.8, 0.7), seed=41))
    sh.append(line([(-8.8, -56), (-4.2, -47.6), (-6.8, -45.4), (0.4, -37.2), (-1.6, -35.6), (3.6, -29.6)], K, 0.85))
    # зелёное «ядро» на груди — гранёный ромб
    sh.append(poly([(4.0, -51.4), (8.0, -46.4), (4.4, -40.2), (0.6, -45.8)], GREEN, off=(-0.6, 0.5)))
    sh.append(poly([(4.0, -51.4), (8.0, -46.4), (4.4, -40.2)], GREEN_D, edge=False))
    sh.append(poly([(3.6, -48.6), (5.4, -46.3), (3.9, -43.6), (2.3, -46)], WHITE, edge=False))
    # зелёная пластина на рёбрах спереди
    sh.append(poly([(14.6, -51.4), (10.6, -52.4), (11.2, -43.6), (13.2, -38.8), (14.2, -45)], GREEN, off=(-0.5, 0.45)))
    # талия: тонкая зелёная жилка вниз от ядра
    sh.append(poly([(3.4, -38.6), (4.6, -38.2), (3.2, -22.4), (2.2, -22.8)], GREEN, edge=False))
    # юбка из осколков (закрывает верх бёдер): панели разной длины, у каждой своя кромка
    sh.append(poly([(-16.8, 0.6), (-9.6, -6.2), (-6.8, 6.4), (-15.2, 21.5)], Grad((214, 0, 58), ROSE, 'axis', p0=(-12, -6), p1=(-15, 21)), glit=1.3,
                   glit_grad=Grad(K, K, 'axis', p0=(-12, -4), p1=(-15, 21)), off=(-0.8, 0.7), seed=42))
    sh.append(poly([(-10.2, -6), (-2.2, -8.8), (-0.2, 6.4), (-6.2, 17)], K, off=(-0.8, 0.7)))
    for ln in ([(-7.6, -5), (-6.6, 4), (-6.2, 13.6)], [(-4.6, -6.6), (-3.2, 3), (-4.4, 10.4)]):
        sh.append(line(ln, CRIM, 0.34))
    sh.append(poly([(6.4, -8.4), (14.2, -5.6), (17.4, 2), (13.2, 20), (8.2, 7.4)], K, off=(-0.8, 0.7)))
    sh.append(poly([(15.6, 9.2), (13.2, 20), (10.6, 13.4)], GREEN, edge=False))
    sh.append(poly([(-2.6, -8.9), (6.6, -8.5), (8.6, 6.4), (2.0, 23), (-0.6, 6)], Grad(CRIM, ROSE, 'axis', p0=(2, -8), p1=(2, 23)), glit=1.3,
                   glit_grad=Grad(K, K, 'axis', p0=(2, -6), p1=(2, 23)), off=(-0.8, 0.7), seed=43))
    sh.append(poly([(-2.2, -9.2), (6.2, -8.8), (5.6, -6.4), (-1.8, -6.6)], K, edge=False))          # пояс
    sh.append(poly([(1.0, -9.6), (3.4, -9.4), (3.0, -5.6), (1.2, -5.8)], GREEN, edge=False))        # пряжка
    return sh


# ------------------------------------------------------------------ РУКИ: длинные, сужаются к запястью, острый локоть, манжета
def upper_arm(side):
    ink = INK[side]
    sh = [poly([(-4.7, -2.8), (-0.6, -6.0), (4.6, -3.0), (4.7, 8), (3.4, 33.2), (0.2, 37.2), (-3.3, 33.2), (-4.6, 8)], ink_of(side, -6, 37, (196, 0, 54), (244, 4, 68)),
               glit=glitter(side) * 0.5, off=(-1.0, 0.85))]
    if side == 'l':   # малиновая: чёрные полосы у плеча (как на арте)
        sh.append(poly([(-4.7, 3.2), (4.7, 1.4), (4.7, 5.6), (-4.6, 7.6)], K, edge=False))
        sh.append(poly([(-4.5, 10.2), (4.6, 8.6), (4.5, 10.8), (-4.4, 12.6)], K, edge=False))
    else:             # чёрная: малиновая повязка и зелёная жилка
        sh.append(poly([(-4.5, 11.4), (4.6, 9.2), (4.2, 17.2), (-4.2, 19.6)], CRIM, edge=False, glit=1.0))
        sh.append(poly([(0.5, 22), (1.7, 22), (1.1, 32.4), (0.2, 32.4)], GREEN, edge=False))
    return sh


def forearm(side):
    ink = INK[side]
    fill = ink_of(side, -6, 37, (244, 4, 68), (255, 70, 126))
    sh = [poly([(-3.0, -2.2), (-6.6, -6.2), (-3.4, 4.2)], fill, glit=glitter(side) * 0.5, off=(-0.8, 0.7))]      # острый локоть
    sh.append(poly([(-3.4, -2.4), (3.4, -2.4), (4.1, 6), (3.1, 24.6), (4.5, 30.6), (2.8, 37.4), (-2.8, 37.4), (-4.5, 30.6), (-3.1, 24.6), (-4.1, 6)], fill,
                   glit=glitter(side), glit_grad=spark_of(side, -4, 37), off=(-1.0, 0.85)))
    band = K if side == 'l' else GREEN
    sh.append(poly([(-4.1, 28.8), (4.1, 27.8), (4.5, 30.6), (-4.5, 31.8)], band, edge=False))
    return sh


def taper(x0, y0, deg, length, w0, w1, bend=0.0):
    """палец-клин от (x0,y0) в направлении deg (0 — вперёд, 90 — вниз)"""
    r = math.radians(deg)
    dx, dy = math.cos(r), math.sin(r)
    nx, ny = -dy, dx
    mid = (x0 + dx * length * 0.55 + nx * bend, y0 + dy * length * 0.55 + ny * bend)
    tip = (x0 + dx * length + nx * bend * 1.6, y0 + dy * length + ny * bend * 1.6)
    wm = (w0 + w1) / 2
    return [(x0 + nx * w0 / 2, y0 + ny * w0 / 2), (mid[0] + nx * wm / 2, mid[1] + ny * wm / 2), tip, (mid[0] - nx * wm / 2, mid[1] - ny * wm / 2),
            (x0 - nx * w0 / 2, y0 - ny * w0 / 2)]


def hand(side, kind='open'):
    ink = ink_of(side, -2, 24, (255, 70, 126), (255, 150, 186))
    gl = glitter(side) * 1.2
    P = lambda pts: poly(pts, ink, glit=gl, off=(-0.7, 0.6))
    sh = [P([(-2.6, -1.5), (2.6, -1.5), (4.0, 3.4), (3.8, 9.0), (-3.4, 9.6), (-4.2, 4.0)])]
    knuckles = lambda a, b: P([(a, 7.4), (b, 7.4), (b + 0.4, 11.4), (b - 1.6, 13.0), (a + 1.6, 13.0), (a - 0.4, 11)])
    thumb_in = P(taper(3.4, 3.4, 118, 6.8, 2.4, 1.0, 0.4))
    if kind == 'open':     # пять длинных острых пальцев веером; большой — вперёд
        for bx, d, ln, bnd in ((3.1, 70, 13.6, 0.5), (1.1, 83, 16.6, 0.3), (-0.9, 96, 15.6, -0.3), (-2.8, 110, 12.4, -0.5)):
            sh.append(P(taper(bx, 8.8, d, ln, 2.2, 0.45, bnd)))
        sh.append(P(taper(3.6, 2.6, 42, 10.6, 2.5, 0.6, 0.5)))
    elif kind == 'fist':
        sh.append(knuckles(-4.1, 4.2))
        sh.append(thumb_in)
    elif kind == 'point':
        sh.append(knuckles(-4.1, 1.2))
        sh.append(P(taper(2.7, 8.8, 86, 18.0, 2.3, 0.5, 0)))
        sh.append(thumb_in)
    elif kind == 'peace':
        sh.append(knuckles(-4.1, -0.6))
        sh.append(P(taper(3.0, 8.8, 75, 16.6, 2.2, 0.5, 0)))
        sh.append(P(taper(0.6, 8.8, 101, 16.6, 2.2, 0.5, 0)))
        sh.append(thumb_in)
    return sh


# ------------------------------------------------------------------ НОГИ: бедро с объёмом, наколенник-шип, сапог с раструбом, носок и шпилька
def thigh(side):
    kx, TH = KNEE[side]
    ax = lambda y: kx * y / TH
    L = [(-7.0, -4.2), (-8.3, 5), (-7.2, TH * 0.4), (-5.0, TH - 6), (-4.1, TH + 1.9)]
    pts = [(ax(-6.6), -6.6)] + [(ax(y) + x, y) for x, y in L] + [(ax(y) - x, y) for x, y in reversed(L)]
    sh = [poly(pts, ink_of(side, -6, TH, (196, 0, 54), (250, 6, 70)), glit=glitter(side) * 0.6, glit_grad=spark_of(side, -30, TH), off=(-1.15, 1.0))]
    if side == 'l':   # малиновая: две чёрные полосы под юбкой
        sh.append(poly([(ax(19) - 7.8, 18.4), (ax(19) + 7.9, 16.0), (ax(23) + 7.7, 20.8), (ax(23) - 7.6, 23.4)], K, edge=False))
        sh.append(poly([(ax(27) - 7.3, 26.6), (ax(27) + 7.5, 24.2), (ax(29) + 7.4, 26.4), (ax(29) - 7.2, 28.8)], K, edge=False))
    else:             # чёрная: зелёный клин у бедра и малиновая вставка вдоль
        y0, y1 = TH * 0.46, TH * 0.84
        sh.append(poly([(ax(y0) - 1.8, y0), (ax(y0) + 3.8, y0 - 1.8), (ax(y1) + 2.6, y1), (ax(y1) - 1.2, y1 - 2.6)], CRIM, edge=False, glit=1.0))
        sh.append(poly([(ax(10) - 7.9, 9), (ax(10) + 1.0, 7.2), (ax(13) - 1.8, 15.2), (ax(15) - 7.7, 17)], GREEN, edge=False))
    return sh


def shin(side):
    kx, SH = ANKLE[side]
    ax = lambda y: kx * y / SH
    gl = glitter(side)
    fill = ink_of(side, -12, SH, (250, 6, 70), (255, 84, 136))
    sp = spark_of(side, -40, SH)
    sh = []
    # голень до сапога
    L = [(-4.5, 0), (-5.1, 8), (-4.3, 19)]
    sh.append(poly([(ax(y) + x, y) for x, y in L] + [(ax(y) - x, y) for x, y in reversed(L)], fill, glit=gl, glit_grad=sp, off=(-1.0, 0.85)))
    # наколенник с шипом вперёд-вверх
    sh.append(poly([(ax(-3) - 4.9, -3.4), (ax(-10) + 3.6, -12.6), (ax(-2) + 5.8, -2.4), (ax(6) + 4.9, 6.8), (ax(6) - 4.9, 6.8)], fill, glit=gl, glit_grad=sp, off=(-1.0, 0.85)))
    # голенище: сужается к щиколотке
    S = [(-5.8, 21), (-4.7, SH * 0.66), (-3.3, SH + 1)]
    sh.append(poly([(ax(y) + x, y) for x, y in S] + [(ax(y) - x, y) for x, y in reversed(S)], fill, glit=gl, glit_grad=sp, off=(-1.1, 0.95)))
    # раструб сапога: большой зубец назад, отворот вперёд — ломает длинную линию ноги
    sh.append(poly([(ax(18) - 5.0, 18.2), (ax(11) - 13.2, 10.4), (ax(20) - 8.0, 19.8), (ax(23) - 10.4, 22), (ax(29) - 5.8, 30), (ax(28) + 5.8, 28.6), (ax(23) + 7.0, 23),
                    (ax(14) + 10.6, 13.4), (ax(18) + 5.0, 17.4)], fill, glit=gl, glit_grad=sp, off=(-1.0, 0.85)))
    band = [(ax(25) - 6.5, 24.4), (ax(25) + 6.4, 23.2), (ax(27) + 6.0, 26.2), (ax(27) - 6.1, 27.6)]
    if side == 'r':
        y0, y1 = SH * 0.6, SH * 0.9
        sh.append(poly([(ax(y0) - 1.1, y0 + 1), (ax(y0) + 2.9, y0), (ax(y1) + 1.8, y1 + 1), (ax(y1) - 0.8, y1 - 1)], GREEN, edge=False))
        sh.append(poly(band, CRIM, edge=False, glit=1.0))
    else:
        sh.append(poly(band, K, edge=False))
    return sh


FOOT_PTS = [(2.8, FOOT_H), (-5.4, FOOT_H), (4.6, 13.0), (-6.0, 12.0)]   # носок и каблук-шпилька — стоит на двух остриях


def foot(side):
    ink = ink_of(side, -2, FOOT_H, (255, 84, 136), (255, 150, 186))
    gl = glitter(side) * 1.2
    sh = [poly([(-2.8, 0.4), (-6.4, 3.0), (-5.4, FOOT_H), (-4.7, 8.8), (-1.4, 7.2)], ink, glit=gl, off=(-0.8, 0.7))]            # шпилька
    sh.append(poly([(-3.4, -1.8), (3.5, -1.8), (5.4, 6.6), (4.8, 12.6), (2.8, FOOT_H), (0.2, 12.4), (-1.4, 7.6)], ink, glit=gl, off=(-0.9, 0.8)))       # носок
    return sh


# ------------------------------------------------------------------ сборка (порядок слоёв как в приложении)
PARTS = {
    'hair_a': lambda: hair(0), 'hair_b': lambda: hair(1), 'hair_c': lambda: hair(2),
    'head': lambda: head(False, None), 'torso': torso,
    'upperarm_l': lambda: upper_arm('l'), 'upperarm_r': lambda: upper_arm('r'), 'forearm_l': lambda: forearm('l'), 'forearm_r': lambda: forearm('r'),
    'thigh_l': lambda: thigh('l'), 'thigh_r': lambda: thigh('r'), 'shin_l': lambda: shin('l'), 'shin_r': lambda: shin('r'),
    'foot_l': lambda: foot('l'), 'foot_r': lambda: foot('r'),
}
for _k in ('open', 'fist', 'point', 'peace'):
    for _s in ('l', 'r'):
        PARTS[f'hand_{_k}_{_s}'] = (lambda k=_k, s=_s: hand(s, k))


def rest_layout():
    """где стоит сустав каждой части в позе покоя (для предпросмотра без приложения), сзади вперёд"""
    out = []
    hx, hy = NECK[0] + HAIR_AT[0], NECK[1] + HAIR_AT[1]
    for n in ('hair_a', 'hair_b', 'hair_c'):
        out.append((n, hx, hy))
    for s in ('l', 'r'):
        out.append((f'thigh_{s}', HIP[s][0], HIP[s][1]))
        kx, ky = HIP[s][0] + KNEE[s][0], HIP[s][1] + KNEE[s][1]
        out.append((f'shin_{s}', kx, ky))
        out.append((f'foot_{s}', kx + ANKLE[s][0], ky + ANKLE[s][1]))
    arm = lambda s: [(f'upperarm_{s}', SHOULDER[s][0], SHOULDER[s][1]), (f'forearm_{s}', SHOULDER[s][0], SHOULDER[s][1] + ELBOW),
                     (f'hand_open_{s}', SHOULDER[s][0], SHOULDER[s][1] + ELBOW + WRIST)]
    out += arm('l')
    out.append(('torso', 0, 0))
    out.append(('head+face', NECK[0], NECK[1]))
    out += arm('r')
    return out
