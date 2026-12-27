"""Выгрузка модельки Fable в приложение: спрайты частей + avatar.ts.
Запуск из папки tools:  .venv/Scripts/python.exe model/fable/export_fable.py   (--dry — в model/out/dry, приложение не трогать)
Что править: внешний вид — design.py; как рисуется (блёстки, кромка, переходы) — draw.py."""
import json, math, os, random, sys

HERE = os.path.dirname(os.path.abspath(__file__)).replace(os.sep, '/') + '/'
sys.path.insert(0, HERE)
import numpy as np
import cv2
from PIL import Image
import draw
import design

DRY = '--dry' in sys.argv
APP = (HERE + '../out/dry/') if DRY else os.path.normpath(HERE + '../../../app/src/renderer/character').replace(os.sep, '/') + '/'
OUT, OUT_HD = APP + 'avatar/', APP + 'avatar_hd/'
SS = draw.SS          # 18 px на единицу при рисовании
K_HD, K_SM = 2, 6     # → 9 px/ед. (большие сцены) и 3 px/ед. (обычный размер)
for d in (OUT, OUT_HD):
    os.makedirs(d, exist_ok=True)
    for fn in os.listdir(d):
        os.remove(d + fn)

SPR = {}
SMALL = {}


def save(name, shapes, min_area=30):
    img, x0, y0 = draw.render(shapes, SS, seed=sum(map(ord, name)))
    a = np.asarray(img)[..., 3]
    ys, xs = np.nonzero(a > 2)
    # обрезаем пустые поля по сетке 6 px, чтобы оба размера совпали точь-в-точь
    bx0, by0 = (xs.min() // K_SM) * K_SM, (ys.min() // K_SM) * K_SM
    bx1, by1 = -(-(xs.max() + 1) // K_SM) * K_SM, -(-(ys.max() + 1) // K_SM) * K_SM
    pad = Image.new('RGBA', (bx1 - bx0, by1 - by0), (0, 0, 0, 0))
    pad.paste(img.crop((bx0, by0, min(bx1, img.width), min(by1, img.height))), (0, 0))
    x0, y0 = x0 + bx0 / SS, y0 + by0 / SS
    w, h = pad.width / SS, pad.height / SS
    hd = draw.shrink(pad, K_HD)
    sm = draw.shrink(pad, K_SM)
    sm.save(OUT + name + '.png', optimize=True)
    hd.save(OUT_HD + name + '.webp', quality=92, method=6)
    m = (np.asarray(sm)[..., 3] > 90).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    polys = []
    for c in cnts:
        if cv2.contourArea(c) < min_area:
            continue
        ap = cv2.approxPolyDP(c, 1.0, True).reshape(-1, 2)
        polys.append(' '.join(f'{x0 + px * w / sm.width:.1f},{y0 + py * h / sm.height:.1f}' for px, py in ap))
    SPR[name] = {'x': round(x0, 2), 'y': round(y0, 2), 'w': round(w, 2), 'h': round(h, 2), 'hit': polys}
    SMALL[name] = (sm, x0, y0)


for name, fn in design.PARTS.items():
    save(name, fn(), min_area=60 if name.startswith('hair') else 14)
    print(' ', name, SPR[name]['w'], 'x', SPR[name]['h'])

# блёстки, которые мерцают в приложении: точки внутри кристаллов, ближе к кончикам
rnd = random.Random(11)
GLITTER = []
for layer, name in enumerate(('hair_a', 'hair_b', 'hair_c')):
    sm, x0, y0 = SMALL[name]
    solid = cv2.erode((np.asarray(sm)[..., 3] > 250).astype(np.uint8), np.ones((7, 7), np.uint8))
    ys, xs = np.nonzero(solid)
    want, tries, got = (20, 16, 10)[layer], 0, []
    while len(got) < want and tries < 20000:
        tries += 1
        i = rnd.randrange(len(xs))
        gx, gy = x0 + xs[i] / (SS / K_SM), y0 + ys[i] / (SS / K_SM)
        if math.hypot(gx, gy) < (58, 46, 34)[layer]:
            continue
        if any(math.hypot(gx - q[0], gy - q[1]) < 11 for q in got):
            continue
        got.append([round(gx, 1), round(gy, 1), layer])
    GLITTER += got

H = design.H
AV = {
    'neck': [design.NECK[0], design.NECK[1]],
    'shoulder': {s: list(design.SHOULDER[s]) for s in ('l', 'r')},
    'elbow': design.ELBOW, 'wrist': design.WRIST,
    'hip': {s: list(design.HIP[s]) for s in ('l', 'r')},
    'knee': {s: list(design.KNEE[s]) for s in ('l', 'r')},
    'ankle': {s: list(design.ANKLE[s]) for s in ('l', 'r')},
    'hair': list(design.HAIR_AT),
    'headTop': round(H([(76, 61.5)])[0][1], 1),
    'spikeTop': round(min(y for _, y in H(design._SPIKE_B)), 1),
}
FOOT = {s: [list(p) for p in design.FOOT_PTS] for s in ('l', 'r')}

names = sorted(SPR)
L = ['// Моделька Fable: нарисована кодом с нуля (tools/model/fable). Не править руками — перегенерировать export_fable.py.',
     '// Единицы — скелета: бёдра в (0,0), земля на y=160, конечности в покое смотрят вниз. Она смотрит вправо (facing=1).']
for n in names:
    L.append(f"import img_{n} from './avatar/{n}.png'")
for n in names:
    L.append(f"import hd_{n} from './avatar_hd/{n}.webp'")
L += ['', '/** те же части в высоком разрешении — для больших сцен */',
      'export const HD: Record<string, string> = { ' + ', '.join(f'{n}: hd_{n}' for n in names) + ' }', '',
      'export type Sprite = { src: string; x: number; y: number; w: number; h: number; hit: string[] }',
      'const s = (src: string, x: number, y: number, w: number, h: number, hit: string[]): Sprite => ({ src, x, y, w, h, hit })', '',
      'export const SPRITES: Record<string, Sprite> = {']
for n in names:
    d = SPR[n]
    L.append(f"  {n}: s(img_{n}, {d['x']}, {d['y']}, {d['w']}, {d['h']}, {json.dumps(d['hit'])}),")
L += ['}', '', f'export const AV = {json.dumps(AV)}', '',
      '/** точки подошвы (в координатах щиколотки) — по ним ставим на землю */',
      f'export const FOOT: Record<"l" | "r", [number, number][]> = {json.dumps(FOOT)}', '',
      '/** глаза: центр, зелёное кольцо, чёрное внутреннее, синяя радужка, белый зрачок, чёрная «линза» (в координатах шеи) */',
      f'export const EYE_GEO = {json.dumps(design.eye_geo())}', '',
      '/** рот: центр, нейтральный зигзаг (смещения от центра), u — единица рисунка рта */',
      f'export const MOUTH_GEO = {json.dumps(design.mouth_geo())}', '',
      '/** слои копны (сзади вперёд): задний тяжёлый, средний, передний лёгкий — у каждого своё запаздывание */',
      "export const HAIR_LAYERS = ['hair_a', 'hair_b', 'hair_c']", '',
      '/** блёстки на волосах: [x, y, слой] от точки крепления копны */',
      f'export const GLITTER: [number, number, number][] = {json.dumps(GLITTER)}']
open(APP + 'avatar.ts', 'w', encoding='utf-8').write('\n'.join(L) + '\n')
print('sprites', len(SPR), '->', OUT, '| glitter', len(GLITTER))
