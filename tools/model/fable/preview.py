"""Быстрый просмотр модельки без приложения: собирает части в позе покоя. python model/fable/preview.py [ss]
Пишет model/out/fable.png (вся фигура, обе стороны) и fable_zoom.png (лицо и торс крупно)."""
import os, sys, importlib

HERE = os.path.dirname(os.path.abspath(__file__)).replace(os.sep, '/') + '/'
sys.path.insert(0, HERE)
from PIL import Image
import draw
import design
importlib.reload(design)

SS = int(sys.argv[1]) if len(sys.argv) > 1 else 8
X0, Y0, X1, Y1 = -172, -262, 66, 152
OUT = HERE + '../out/'
os.makedirs(OUT, exist_ok=True)

canvas = Image.new('RGBA', (int((X1 - X0) * SS), int((Y1 - Y0) * SS)), (0, 0, 0, 0))
for name, jx, jy in design.rest_layout():
    shapes = design.head(True, 'zig') if name == 'head+face' else design.PARTS[name]()
    img, x0, y0 = draw.render(shapes, SS, seed=abs(hash(name)) % 1000 if False else sum(map(ord, name)))
    canvas.alpha_composite(img, (int(round((jx + x0 - X0) * SS)), int(round((jy + y0 - Y0) * SS))))


def on(bg, im):
    b = Image.new('RGBA', im.size, bg)
    b.alpha_composite(im)
    return b.convert('RGB')


left = on((70, 80, 122, 255), canvas)                                  # лицом вправо
right = on((70, 80, 122, 255), canvas.transpose(Image.FLIP_LEFT_RIGHT))   # лицом влево — как на арте
light = on((232, 233, 238, 255), canvas)
k = 1000 / canvas.height
tiles = [im.resize((int(im.width * k), 1000), Image.LANCZOS) for im in (left, right, light)]
sheet = Image.new('RGB', (sum(t.width for t in tiles) + 20, 1000), (16, 12, 26))
x = 0
for t in tiles:
    sheet.paste(t, (x, 0))
    x += t.width + 10
sheet.save(OUT + 'fable.png')

# крупно: голова и торс (лицом вправо) и ноги
z = left.crop((int((-64 - X0) * SS), int((-128 - Y0) * SS), int((44 - X0) * SS), int((22 - Y0) * SS)))
z = z.resize((int(z.width * 1000 / z.height), 1000), Image.LANCZOS)
z.save(OUT + 'fable_zoom.png')
z2 = left.crop((int((-34 - X0) * SS), int((-10 - Y0) * SS), int((38 - X0) * SS), int((152 - Y0) * SS)))
z2.resize((int(z2.width * 1000 / z2.height), 1000), Image.LANCZOS).save(OUT + 'fable_legs.png')
print('ok', sheet.size, z.size)
