// Костюмы: одёжка поверх частей тела (вектор, обрезается по контуру части — поэтому садится на любую модельку).
// Пока один: «гопник» для большого приседа на кортах — олимпийка и треники с тремя полосками, кепка, бутылка лимонада.
import type { Rig } from './rig'

const NAVY = '#1b2a68'
const NAVY_D = '#121c4a'
const WHITE = '#f4f4f6'
const CAP = '#2a2a33'
const CAP_L = '#41414f'
const GLASS = '#8a4a14'
const GLASS_L = '#d08a34'
const GOLD = '#e8c14a'
const LABEL = '#f2efe6'
const CR = '#ff0846'
const VI = '#c536ca'

const f = (v: number): string => v.toFixed(2)
const poly = (pts: [number, number][], fill: string, extra = ''): string => `<polygon points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}" fill="${fill}" ${extra}/>`

/** три полоски вдоль отрезка (0,0)→(ex,ey): от доли t0 до t1 длины */
function stripes(ex: number, ey: number, t0 = 0, t1 = 1, gap = 1.25, w = 0.6): string {
  const d = Math.hypot(ex, ey) || 1
  const nx = -ey / d
  const ny = ex / d
  let s = ''
  for (const o of [-gap, 0, gap]) {
    s += `<line x1="${f(ex * t0 + nx * o)}" y1="${f(ey * t0 + ny * o)}" x2="${f(ex * t1 + nx * o)}" y2="${f(ey * t1 + ny * o)}" stroke="${WHITE}" stroke-width="${w}"/>`
  }
  return s
}

/** «залить» часть цветом: большой прямоугольник, который обрежется по её контуру; yMax — докуда (например, штаны заправлены в сапоги) */
const cloth = (color: string, yMin = -60, yMax = 120): string => `<rect x="-60" y="${yMin}" width="120" height="${yMax - yMin}" fill="${color}"/>`

/** Одеть гопником. Возвращает функцию «раздеть». */
export function dressGopnik(rig: Rig): () => void {
  const AV = rig.m.AV
  const off: (() => void)[] = []
  const put = (...a: Parameters<Rig['wear']>): void => void off.push(rig.wear(...a))

  // олимпийка: торс целиком, молния, воротник-стойка, белый пояс-резинка; тёмная половина — объём
  const neckY = AV.neck[1]
  put(
    't',
    'torso',
    cloth(NAVY) +
      `<rect x="-60" y="-80" width="60" height="200" fill="${NAVY_D}" opacity="0.55"/>` +
      `<line x1="1.6" y1="${f(neckY + 6)}" x2="1.2" y2="-8" stroke="${WHITE}" stroke-width="0.7"/>` +
      poly([[-4.2, neckY + 4.6], [1.5, neckY + 11.5], [6.4, neckY + 4.8], [4.6, neckY + 2.6], [1.5, neckY + 8], [-2.6, neckY + 2.6]], WHITE) +
      `<rect x="-30" y="-9.6" width="60" height="1.6" fill="${WHITE}"/>` +
      // три полоски по плечам к вороту
      stripes(AV.shoulder.l[0] - 1.5, AV.shoulder.l[1] - neckY - 6, 0.25, 0.95, 1.05, 0.5).replace(/<line /g, `<line transform="translate(0 ${f(neckY + 6)})" `) +
      stripes(AV.shoulder.r[0] + 1.5, AV.shoulder.r[1] - neckY - 6, 0.25, 0.95, 1.05, 0.5).replace(/<line /g, `<line transform="translate(0 ${f(neckY + 6)})" `)
  )
  // рукава: три полоски, белая манжета
  for (const s of ['l', 'r'] as const) {
    put(`ua${s}`, `upperarm_${s}`, cloth(s === 'l' ? NAVY_D : NAVY) + stripes(0, AV.elbow, -0.05, 1.05))
    put(`fa${s}`, `forearm_${s}`, cloth(s === 'l' ? NAVY_D : NAVY) + stripes(0, AV.wrist, -0.05, 0.8) + `<rect x="-20" y="${f(AV.wrist - 8)}" width="40" height="2.4" fill="${WHITE}"/>`)
    // треники: бедро целиком, голень — до сапога (заправлены)
    const [kx, ky] = AV.knee[s]
    const [ax, ay] = AV.ankle[s]
    put(`th${s}`, `thigh_${s}`, cloth(s === 'l' ? NAVY_D : NAVY) + stripes(kx, ky, -0.05, 1.05))
    const tuck = ay * 0.3
    put(`sh${s}`, `shin_${s}`, cloth(s === 'l' ? NAVY_D : NAVY, -60, tuck) + stripes(ax, ay, -0.2, 0.3) + `<rect x="-30" y="${f(tuck - 1.6)}" width="60" height="1.6" fill="${WHITE}"/>`)
  }
  // кепка: сидит на верхнем крае маски, козырёк — вперёд; большой шип торчит сквозь неё
  const E = rig.m.EYE_GEO
  const x0 = Math.min(...E.map((e) => e.x - e.lens)) - 2.4
  const x1 = Math.max(...E.map((e) => e.x + e.lens)) + 2.2
  const cb = AV.headTop + 0.6
  const w = x1 - x0
  put(
    'h',
    null,
    poly([[x0 - 1.2, cb], [x0 + 1.2, cb - 8.6], [x0 + w * 0.42, cb - 13], [x1 - 4, cb - 10.4], [x1 + 1.6, cb - 3.6], [x1 + 1.8, cb]], VI, 'transform="translate(-0.9 0.8)"') +
      poly([[x0 - 1.2, cb], [x0 + 1.2, cb - 8.6], [x0 + w * 0.42, cb - 13], [x1 - 4, cb - 10.4], [x1 + 1.6, cb - 3.6], [x1 + 1.8, cb]], CAP) +
      poly([[x0 + w * 0.42, cb - 13], [x1 - 4, cb - 10.4], [x1 + 1.6, cb - 3.6], [x0 + w * 0.5, cb - 4.4]], CAP_L) +
      poly([[x1 - 1.4, cb - 3.4], [x1 + 14.5, cb + 0.6], [x1 + 13.4, cb + 2.8], [x1 - 0.6, cb + 0.2]], '#18181e') +
      `<rect x="${f(x0 - 1.2)}" y="${f(cb - 1.5)}" width="${f(w + 3)}" height="1.5" fill="#18181e"/>` +
      `<circle cx="${f(x0 + w * 0.42)}" cy="${f(cb - 13.2)}" r="1.1" fill="${CAP_L}"/>`,
    'over',
    false
  )
  // бутылка в передней руке: висит горлышком в кулаке (рисуется под кистью — пальцы поверх)
  const by = 4.2
  put(
    'har',
    null,
    `<g transform="translate(0.4 ${by}) rotate(6) scale(1.28)">` +
      poly([[-3.9, 11.8], [-1.5, 7.2], [-1.4, -1.2], [1.4, -1.2], [1.5, 7.2], [3.9, 11.8], [3.9, 27.4], [2.9, 29], [-2.9, 29], [-3.9, 27.4]], VI, 'transform="translate(-0.8 0.7)"') +
      poly([[-3.9, 11.8], [-1.5, 7.2], [-1.4, -1.2], [1.4, -1.2], [1.5, 7.2], [3.9, 11.8], [3.9, 27.4], [2.9, 29], [-2.9, 29], [-3.9, 27.4]], GLASS) +
      poly([[-3.0, 12.6], [-1.9, 12.2], [-1.9, 26.6], [-3.0, 26.2]], GLASS_L) +
      poly([[-1.7, -2.8], [1.7, -2.8], [1.6, -0.9], [-1.6, -0.9]], GOLD) +
      poly([[-3.9, 15.4], [3.9, 15.4], [3.9, 23], [-3.9, 23]], LABEL) +
      poly([[0, 16.6], [2.3, 19.2], [0, 21.8], [-2.3, 19.2]], CR) +
      `</g>`,
    'under',
    false
  )
  return () => off.forEach((fn) => fn())
}
