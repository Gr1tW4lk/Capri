// Дизайн героини (оригинальный): глитч-девушка из ПК, нарисованная «осколками».
// Стиль: плоские неоновые цвета без градиентов, острые клинья вместо плавных форм, блёстки на волосах,
// чёрные осколки под цветными, сиреневая обводка со сдвигом (её рисует фильтр в rig.ts).
// Лицо — яркий экран-визор (LCD), на нём тёмные пиксельные эмоции. Два хвоста-ленты из рваных осколков,
// наушники-клинки с антенной, оверсайз-куртка с острыми плечами, юбка-зубцы, хвост-кабель со штекером.
// Все детали — векторные многоугольники в локальных координатах сустава (сустав в 0,0, конечность вниз по +y).

export const C = {
  ink: '#07040F', // тело, чёрные осколки
  ink2: '#170D2E', // куртка, обувь
  visor: '#19E6FF', // экран лица
  lcd: '#0A0618', // пиксели на экране
  mag: '#FF2D95', // маджента — волосы, акценты
  magDark: '#B3126A',
  cyan: '#19E6FF', // неон: подошвы, огоньки
  vio: '#7B4DFF', // обводка
  white: '#F6F7FF',
  yellow: '#FFE45C'
}

export const DIM = {
  neckY: -94, // шея от бёдер
  shoulderX: 29,
  shoulderY: -84,
  upperArm: 50,
  foreArm: 46,
  hipX: 12,
  hipY: 6,
  thigh: 70,
  shin: 64,
  groundY: 160, // от бёдер до земли, когда стоит прямо
  headTop: -206
}

/** Заливка блёстками; rig.ts подменяет __GLIT__ на id своего узора. */
export const GLIT = 'url(#__GLIT__)'

const st = (w = 2) => `stroke="${C.vio}" stroke-width="${w}" stroke-linejoin="miter" stroke-miterlimit="12"`
const poly = (pts: string, fill: string, extra = ''): string => `<polygon points="${pts}" fill="${fill}" ${extra}/>`
/** осколок с блёстками */
const gl = (pts: string, base: string = C.mag): string => poly(pts, base) + poly(pts, GLIT)

/** Лучистый осколочный контур: [угол°, длина луча, глубина впадины после луча]; угол 0 — вверх, по часовой. */
function burst(cx: number, cy: number, rays: [number, number, number][], lean = 0): string {
  const at = (a: number, r: number): string => {
    const t = (a * Math.PI) / 180
    return `${(cx + Math.sin(t) * r).toFixed(1)},${(cy - Math.cos(t) * r).toFixed(1)}`
  }
  const out: string[] = []
  rays.forEach(([a, len, valley], i) => {
    const next = rays[(i + 1) % rays.length][0]
    const gap = (next - a + 360) % 360
    out.push(at(a + lean, len))
    out.push(at(a + gap * 0.42, valley))
  })
  return out.join(' ')
}

export const PARTS = {
  torso: `
    <polygon points="-6,-102 6,-102 5,-86 -5,-86" fill="${C.ink}"/>
    ${poly('-26,-92 -19,-118 -9,-94', C.ink2, st(1.6))}
    ${poly('26,-92 19,-118 9,-94', C.ink2, st(1.6))}
    ${poly('-22,-97 0,-90 22,-97 42,-104 35,-86 37,-62 30,-40 32,-12 -32,-12 -30,-40 -37,-62 -35,-86 -42,-104', C.ink, st(2.2))}
    ${gl('-10,-92 10,-92 3,-73 10,-70 -4,-38 -1,-62 -8,-64')}
    ${poly('-37,-62 -30,-40 -33,-47', C.ink2)}
    <polyline points="-33,-58 -25,-56 -28,-44 -22,-37" fill="none" stroke="${C.cyan}" stroke-width="2" stroke-linejoin="miter"/>
    <polyline points="33,-58 26,-55 29,-45" fill="none" stroke="${C.cyan}" stroke-width="2" stroke-linejoin="miter"/>
    ${poly('-29,-17 29,-18 27,-9 -27,-9', C.ink2)}
    ${poly('-4,-19 7,-19 4,-7 -7,-7', C.mag)}`,
  skirt: `
    ${poly('-28,-12 28,-12 34,8 41,27 26,16 18,33 9,17 -1,31 -9,16 -19,33 -27,16 -41,27 -34,8', C.ink2, st(2))}
    ${gl('-22,-8 -13,-8 -19,24')}
    ${gl('11,-8 20,-8 17,22')}
    <polyline points="-41,27 -27,16 -19,33" fill="none" stroke="${C.cyan}" stroke-width="2.2" stroke-linejoin="miter"/>`,
  upperArm: `
    ${poly('-12,-4 11,-6 13,36 19,55 6,47 -4,57 -11,44', C.ink, st(2))}
    ${gl('-11,41 13,35 19,55 6,47 -4,57')}`,
  foreArm: `
    ${poly('-6,0 6,0 4,46 -4,46', '#120A26', st(1.4))}
    <polyline points="4,6 2,24 4,40" fill="none" stroke="${C.cyan}" stroke-width="1.8" opacity=".8"/>`,
  thigh: `
    ${poly('-11,0 11,0 9,70 -8,70', C.ink, st(1.8))}
    ${gl('6,4 11,4 9,34 4,60')}`,
  shin: `
    ${poly('-8,0 8,0 7,64 -7,64', C.ink, st(1.6))}
    ${poly('-9,-7 7,-8 18,-15 9,5 -7,7', C.ink2, st(1.6))}
    ${poly('-2,-3 5,-3 3,1 -3,1', C.cyan)}`,
  boot: `
    ${poly('-10,-6 10,-6 13,5 35,13 31,20 -12,20 -15,8', C.ink2, st(2))}
    ${poly('-12,12 -21,23 -9,20', C.ink2)}
    <line x1="-12" y1="20" x2="31" y2="20" stroke="${C.cyan}" stroke-width="3.2"/>
    <polyline points="-9,5 3,3 12,6" fill="none" stroke="${C.mag}" stroke-width="2.6"/>`
}

export const HANDS: Record<string, string> = {
  open: `${poly('-7,0 7,0 10,9 10,20 6,16 4,26 0,18 -4,25 -6,16 -10,19 -10,8', C.ink, st(1.6))}
         <circle cx="4" cy="23" r="1.7" fill="${C.cyan}"/><circle cx="-4" cy="22" r="1.7" fill="${C.cyan}"/>`,
  fist: `${poly('-8,0 8,0 10,8 8,15 -8,15 -10,7', C.ink, st(1.6))}
         <line x1="-5" y1="11" x2="5" y2="11" stroke="${C.cyan}" stroke-width="1.4" opacity=".8"/>`,
  point: `${poly('-8,0 8,0 10,8 8,14 -8,14 -10,7', C.ink, st(1.6))}
          ${poly('1,11 7,11 4,31', C.ink, st(1.4))}<circle cx="4" cy="28" r="1.8" fill="${C.cyan}"/>`,
  peace: `${poly('-8,0 8,0 10,7 8,13 -8,13 -10,6', C.ink, st(1.6))}
          ${poly('-6,10 -1,10 -6,29', C.ink, st(1.3))}
          ${poly('1,10 6,10 7,29', C.ink, st(1.3))}`
}

// Волосы: чёрные осколки сзади, поверх — маджента с блёстками. Центр головы около (0,-58).
const HAIR_INK = burst(0, -64, [
  [-150, 70, 44], [-122, 118, 46], [-96, 96, 48], [-72, 132, 46], [-44, 112, 46], [-18, 138, 46],
  [8, 118, 46], [30, 140, 46], [56, 112, 48], [80, 130, 46], [104, 104, 46], [130, 116, 44], [156, 68, 40]
], 6)
const HAIR_MAG = burst(0, -62, [
  [-140, 82, 46], [-112, 108, 48], [-86, 80, 52], [-62, 118, 50], [-36, 92, 52], [-12, 124, 50],
  [14, 98, 52], [38, 126, 50], [64, 90, 52], [90, 114, 50], [116, 86, 48], [142, 94, 44]
], 8)

// Голова: сустав шеи в (0,0), центр головы около (0,-58).
const VISOR = '-40,-87 36,-90 43,-70 39,-31 8,-26 -37,-29 -43,-56'
export const HEAD = {
  backHair: poly(HAIR_INK, C.ink) + gl(HAIR_MAG),
  shell: poly('-44,-30 -50,-60 -44,-93 -20,-108 18,-110 45,-93 51,-60 45,-30 24,-12 2,6 -24,-12', C.ink),
  visorPts: VISOR,
  visor: poly(VISOR, C.visor),
  fringe: `
    ${poly('-40,-29 -25,-29 -39,-45', C.ink)}
    ${poly('39,-31 27,-27 41,-47', C.ink)}
    ${poly('-18,-112 -4,-114 -12,-86', C.ink)}
    ${gl('-46,-90 -18,-112 -13,-80 -22,-91 -35,-60')}
    ${gl('-20,-109 15,-114 6,-82 0,-97 -10,-75')}
    ${gl('9,-112 46,-95 43,-54 33,-84 22,-73')}`,
  fins: `
    ${poly('-46,-77 -76,-102 -63,-63 -70,-37 -46,-46', C.ink2, st(2))}
    ${poly('46,-77 76,-102 63,-63 70,-37 46,-46', C.ink2, st(2))}
    ${poly('60,-82 80,-128 66,-80', C.ink2, st(1.4))}`,
  leds: [[-58, -62], [58, -62]] as [number, number][],
  antennaTip: [78, -124] as [number, number],
  // анкеры двух хвостов-лент в координатах головы
  tailAnchors: [[-47, -86], [47, -86]] as [number, number][]
}

// Эмоции на визоре. Глаза — в точках (-15,-60) и (15,-60), рот — (0,-39). Тёмные пиксели на светлом экране.
const E = C.lcd
const HL = `<rect x="-3" y="-7" width="3.5" height="3.5" fill="${C.white}"/>`
const eye = (svg: string) => (x: number) => `<g transform="translate(${x} -60)">${svg}</g>`

export const EYES: Record<string, (side: -1 | 1) => string> = {
  open: (s) => eye(`<polygon points="-5,-9 5,-10 5,9 -5,10" fill="${E}"/>${HL}`)(15 * s),
  wide: (s) => eye(`<circle r="9" fill="none" stroke="${E}" stroke-width="3.2"/><rect x="-3.5" y="-3.5" width="7" height="7" fill="${E}"/>`)(15 * s),
  happy: (s) => eye(`<polyline points="-8,5 0,-5 8,5" fill="none" stroke="${E}" stroke-width="4" stroke-linejoin="miter"/>`)(15 * s),
  closed: (s) => eye(`<polygon points="-8,0 8,-1 8,3 -8,3" fill="${E}"/>`)(15 * s),
  sleep: (s) => eye(`<path d="M-8 -1 Q0 6 8 -1" fill="none" stroke="${E}" stroke-width="3.4" stroke-linecap="square"/>`)(15 * s),
  angry: (s) => eye(`<polygon points="${s < 0 ? '-9,-4 9,3 8,9 -8,9' : '-9,3 9,-4 8,9 -8,9'}" fill="${E}"/><rect x="${s < 0 ? 0 : -4}" y="3" width="3.5" height="3.5" fill="${C.white}"/>`)(15 * s),
  heart: (s) => eye(`<path d="M0 8 L-8 0 A4 4 0 0 1 0 -5 A4 4 0 0 1 8 0 Z" fill="${C.mag}" stroke="${E}" stroke-width="1.6"/>`)(15 * s),
  dizzy: (s) => eye(`<path d="M0 0 m-1 0 a1 1 0 1 1 2 0 a3 3 0 1 1 -6 0 a5 5 0 1 1 10 0 a7 7 0 1 1 -14 0" fill="none" stroke="${E}" stroke-width="2.4"/>`)(15 * s),
  x: (s) => eye(`<path d="M-6 -6 L6 6 M6 -6 L-6 6" stroke="${E}" stroke-width="3.6"/>`)(15 * s),
  star: (s) => eye(`<polygon points="0,-10 2.8,-2.8 10,0 2.8,2.8 0,10 -2.8,2.8 -10,0 -2.8,-2.8" fill="${C.mag}" stroke="${E}" stroke-width="1.4"/>`)(15 * s),
  sus: (s) => eye(`<polygon points="-7,-1 7,-2 7,5 -7,5" fill="${E}"/><line x1="-9" y1="-5" x2="9" y2="-4" stroke="${E}" stroke-width="2.4"/>`)(15 * s),
  dot: (s) => eye(`<rect x="-3.4" y="-3.4" width="6.8" height="6.8" fill="${E}"/>`)(15 * s),
  cry: (s) => eye(`<polygon points="-5,-9 5,-10 5,7 -5,8" fill="${E}"/>${HL}<path d="M${s * 3} 10 l-3.5 6 l3.5 4 l3.5 -4 z" fill="${C.white}" stroke="${E}" stroke-width="1.2"/>`)(15 * s),
  wink: (s) => (s < 0 ? EYES.open(-1) : EYES.happy(1))
}

const M = (svg: string) => `<g transform="translate(0 -39)">${svg}</g>`
const ms = `fill="none" stroke="${E}" stroke-width="2.8" stroke-linecap="square" stroke-linejoin="miter"`
export const MOUTHS: Record<string, string> = {
  smile: M(`<polyline points="-8,-2 -3,2 0,0 3,2 8,-2" ${ms}/>`),
  grin: M(`<path d="M-10 -3 L10 -3 L6 7 L-6 7 Z" fill="${E}"/><polygon points="-3,3 3,3 0,7" fill="${C.mag}"/>`),
  open: M(`<polygon points="-5,-6 5,-6 6,6 -6,6" ${ms}/>`),
  cat: M(`<polyline points="-9,-2 -4.5,3 0,-1 4.5,3 9,-2" ${ms}/>`),
  flat: M(`<line x1="-7" y1="0" x2="7" y2="0" ${ms}/>`),
  frown: M(`<polyline points="-8,4 0,-2 8,4" ${ms}/>`),
  smug: M(`<polyline points="-8,1 3,3 9,-4" ${ms}/>`),
  wavy: M(`<polyline points="-10,0 -6.5,-3 -3,1 0,-3 3,1 6.5,-3 10,0" ${ms}/>`),
  tongue: M(`<polyline points="-8,-2 0,3 8,-2" ${ms}/><polygon points="1,2 7,1 5,8" fill="${C.mag}"/>`),
  teeth: M(`<polygon points="-9,-4 9,-4 9,4 -9,4" ${ms}/><path d="M-3 -4 V4 M3 -4 V4" stroke="${E}" stroke-width="1.8"/>`),
  o: M(`<rect x="-3.4" y="-3.4" width="6.8" height="6.8" ${ms}/>`),
  yawn: M(`<polygon points="-6,-8 6,-8 8,8 -8,8" fill="${E}"/>`)
}

export const BLUSH = `<path d="M-33 -44 l4 -7 M-27 -44 l4 -7 M-21 -44 l4 -7 M19 -44 l4 -7 M25 -44 l4 -7 M31 -44 l4 -7"
                      stroke="${C.mag}" stroke-width="2.6"/>`

export type Face = { eyes: string; mouth: string; blush?: boolean }
export const FACES: Record<string, Face> = {
  neutral: { eyes: 'open', mouth: 'smile' },
  content: { eyes: 'open', mouth: 'cat' },
  happy: { eyes: 'happy', mouth: 'grin' },
  joy: { eyes: 'star', mouth: 'grin' },
  playful: { eyes: 'wink', mouth: 'tongue' },
  smug: { eyes: 'sus', mouth: 'smug' },
  surprised: { eyes: 'wide', mouth: 'o' },
  shock: { eyes: 'wide', mouth: 'open' },
  angry: { eyes: 'angry', mouth: 'teeth' },
  grumpy: { eyes: 'angry', mouth: 'flat' },
  sad: { eyes: 'cry', mouth: 'frown' },
  bored: { eyes: 'sus', mouth: 'flat' },
  sleepy: { eyes: 'sleep', mouth: 'wavy' },
  asleep: { eyes: 'sleep', mouth: 'cat' },
  love: { eyes: 'heart', mouth: 'cat', blush: true },
  shy: { eyes: 'happy', mouth: 'wavy', blush: true },
  dizzy: { eyes: 'dizzy', mouth: 'wavy' },
  knocked: { eyes: 'x', mouth: 'open' },
  focus: { eyes: 'dot', mouth: 'flat' },
  yawn: { eyes: 'closed', mouth: 'yawn' },
  cat: { eyes: 'happy', mouth: 'cat' }
}

/** Узор блёсток: случайные искорки двух «фаз» (A горит всегда, B мерцает). Детерминированный. */
export function glitterTile(size = 64): { a: string; b: string } {
  let seed = 7
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const dot = (): string => {
    const x = (rnd() * size).toFixed(1)
    const y = (rnd() * size).toFixed(1)
    const r = 0.8 + rnd() * rnd() * 2.6
    const o = (0.45 + rnd() * 0.55).toFixed(2)
    const fill = rnd() < 0.18 ? '#FFC2E0' : '#FFFFFF'
    if (r > 2.2) {
      // крупная искра-ромбик
      return `<polygon points="${x},${(+y - r * 1.6).toFixed(1)} ${(+x + r * 0.6).toFixed(1)},${y} ${x},${(+y + r * 1.6).toFixed(1)} ${(+x - r * 0.6).toFixed(1)},${y}" fill="#FFFFFF" opacity="${o}"/>`
    }
    return `<rect x="${x}" y="${y}" width="${r.toFixed(1)}" height="${r.toFixed(1)}" fill="${fill}" opacity="${o}"/>`
  }
  let a = ''
  let b = ''
  for (let i = 0; i < 46; i++) a += dot()
  for (let i = 0; i < 22; i++) b += dot()
  return { a, b }
}
