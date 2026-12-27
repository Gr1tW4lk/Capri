// Пиксельный слой: эффекты и её гаджеты рисуются на сетке «пикселей» (P экранных px на клетку), палитрой Капри.
// Правила (как в хорошем пиксель-арте): одна сетка для всего, ограниченная палитра, никакого размытия —
// затухание дизерингом (матрица Байера), «свечение» — светлой каймой из палитры, движение рывками (кадры 24 к/с).
// Всё в экранных px снаружи; внутри — клетки. Пока ничего не рисуется — слой не тратит процессор.

export const PAL = {
  K: '#07040c', // чернила
  k: '#24123a', // тёмно-фиолетовый
  R: '#ff0846', // малиновый
  r: '#8e0029', // тёмный малиновый
  G: '#00fa6b', // неон-зелёный
  g: '#008f3d', // тёмный зелёный
  P: '#c536ca', // фиолетовая кромка
  p: '#5a1d80',
  W: '#fcfcfc',
  w: '#b9b0cc', // серебро
  B: '#066be5',
  b: '#86d6ff',
  Y: '#ffe45c', // искры
  O: '#ff8a2a'
} as const
export type PalKey = keyof typeof PAL

const hex32 = (h: string): number => {
  const n = parseInt(h.slice(1), 16)
  return (0xff << 24) | ((n & 0xff) << 16) | (n & 0xff00) | (n >> 16)
}
export const C32: Record<string, number> = Object.fromEntries(Object.entries(PAL).map(([k, v]) => [k, hex32(v) >>> 0]))
/** «раскалённое → остывшее»: для искр и лучей */
export const RAMP_HOT = ['W', 'Y', 'R', 'r', 'p'].map((k) => C32[k])
export const RAMP_NEON = ['W', 'G', 'g', 'p'].map((k) => C32[k])
export const RAMP_PINK = ['W', 'R', 'P', 'p'].map((k) => C32[k])

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)
const rnd = (a: number, b: number): number => a + Math.random() * (b - a)
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v))

/** Спрайт из строк: каждый символ — ключ палитры, '.' — пусто. */
export type Sprite = { w: number; h: number; px: Uint32Array }
export function sprite(rows: string[]): Sprite {
  const w = Math.max(...rows.map((r) => r.length))
  const h = rows.length
  const px = new Uint32Array(w * h)
  rows.forEach((r, y) => {
    for (let x = 0; x < r.length; x++) {
      const c = r[x]
      if (c !== '.' && c !== ' ') px[y * w + x] = C32[c] ?? 0
    }
  })
  return { w, h, px }
}

// ---------------------------------------------------------------- эффекты
type Fx = { update(dt: number, pix: Pixel): boolean; draw(pix: Pixel): void; z?: number }

type Part = { x: number; y: number; vx: number; vy: number; life: number; max: number; ramp: number[]; size: number; grav: number; drag: number; floor: number; bounce: number; spark?: boolean }

/** Искры/пиксели: цвет «остывает» по рампе, в конце тают дизерингом, отскакивают от пола. */
class Particles implements Fx {
  parts: Part[] = []
  update(dt: number): boolean {
    for (const p of this.parts) {
      p.life += dt
      p.vy += p.grav * dt
      p.vx *= 1 - p.drag * dt
      p.vy *= 1 - p.drag * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      if (p.y > p.floor) {
        p.y = p.floor
        p.vy = -p.vy * p.bounce
        p.vx *= 0.6
      }
    }
    this.parts = this.parts.filter((p) => p.life < p.max)
    return this.parts.length > 0
  }
  draw(pix: Pixel): void {
    for (const p of this.parts) {
      const k = p.life / p.max
      const col = p.ramp[Math.min(p.ramp.length - 1, Math.floor(k * p.ramp.length))]
      const a = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4
      const cx = pix.cell(p.x)
      const cy = pix.cell(p.y)
      if (p.spark && p.size >= 2) pix.glint(cx, cy, Math.round(p.size * (1 - k * 0.5)), col, a)
      else pix.rect(cx, cy, p.size, p.size, col, a)
    }
  }
}

/** Луч: ломаная от дула к цели, белая сердцевина → жёлтая → малиновая кайма; мерцает и сужается. */
class Beam implements Fx {
  t = 0
  private pts: [number, number][] = []
  constructor(private x1: number, private y1: number, private x2: number, private y2: number, private dur: number, private width: number) {
    this.jag()
  }
  private jag(): void {
    const n = 8
    this.pts = []
    for (let i = 0; i <= n; i++) {
      const k = i / n
      const j = i === 0 || i === n ? 0 : rnd(-1, 1) * 6
      const nx = -(this.y2 - this.y1)
      const ny = this.x2 - this.x1
      const d = Math.hypot(nx, ny) || 1
      this.pts.push([this.x1 + (this.x2 - this.x1) * k + (nx / d) * j, this.y1 + (this.y2 - this.y1) * k + (ny / d) * j])
    }
  }
  update(dt: number): boolean {
    this.t += dt
    if (Math.random() < 0.5) this.jag()
    return this.t < this.dur
  }
  draw(pix: Pixel): void {
    const k = this.t / this.dur
    const w = Math.max(1, Math.round(this.width * (1 - k * 0.7)))
    for (let i = 1; i < this.pts.length; i++) {
      const [ax, ay] = this.pts[i - 1]
      const [bx, by] = this.pts[i]
      pix.line(pix.cell(ax), pix.cell(ay), pix.cell(bx), pix.cell(by), C32.P, w + 2, 1)
      pix.line(pix.cell(ax), pix.cell(ay), pix.cell(bx), pix.cell(by), C32.R, w + 1, 1)
      pix.line(pix.cell(ax), pix.cell(ay), pix.cell(bx), pix.cell(by), k < 0.5 ? C32.Y : C32.R, w, 1)
      if (w > 1) pix.line(pix.cell(ax), pix.cell(ay), pix.cell(bx), pix.cell(by), C32.W, Math.max(1, w - 2), 1)
    }
  }
}

/** Кольцо ударной волны (окружность по клеткам). */
class Ring implements Fx {
  t = 0
  constructor(private x: number, private y: number, private r: number, private dur: number, private ramp: number[]) {}
  update(dt: number): boolean {
    this.t += dt
    return this.t < this.dur
  }
  draw(pix: Pixel): void {
    const k = this.t / this.dur
    const r = Math.max(1, Math.round(pix.cell(this.r) * (0.25 + 0.75 * (1 - (1 - k) * (1 - k)))))
    pix.circle(pix.cell(this.x), pix.cell(this.y), r, this.ramp[Math.min(this.ramp.length - 1, Math.floor(k * this.ramp.length))], 1 - k * 0.9)
  }
}

/** Вспышка удара: 2 кадра белого «креста» */
class Flash implements Fx {
  t = 0
  constructor(private x: number, private y: number, private size: number) {}
  update(dt: number): boolean {
    this.t += dt
    return this.t < 0.09
  }
  draw(pix: Pixel): void {
    pix.glint(pix.cell(this.x), pix.cell(this.y), this.size, C32.W, 1)
  }
}

// ---------------------------------------------------------------- «разбитый» кусок экрана
type Chunk = { cells: Uint32Array; w: number; h: number; hx: number; hy: number; x: number; y: number; vx: number; vy: number; rest: boolean; delay: number; fx: number; fy: number }

/**
 * Кусок экрана (снимок в памяти, на диск не пишется) разлетается на пиксельные осколки, на его месте — «дыра».
 * restore() — осколки летят обратно, дыра закрывается, и под ней снова настоящий экран: ничего не сломано.
 */
export class Shatter implements Fx {
  z = 1
  private chunks: Chunk[] = []
  private phase: 'break' | 'rest' | 'return' | 'done' = 'break'
  private t = 0
  private rt = 0
  private holeOpen = 0
  readonly cx: number
  readonly cy: number
  private c0: number
  private r0: number
  private cw: number
  private chh: number

  constructor(pix: Pixel, img: CanvasImageSource, private x: number, private y: number, private w: number, private h: number, hitX: number, hitY: number, floorY: number) {
    const P = pix.P
    this.c0 = pix.cell(x)
    this.r0 = pix.cell(y)
    this.cw = Math.max(1, Math.round(w / P))
    this.chh = Math.max(1, Math.round(h / P))
    this.cx = x + w / 2
    this.cy = y + h / 2
    // снимок → сетка клеток (усреднение)
    const cv = document.createElement('canvas')
    cv.width = this.cw
    cv.height = this.chh
    const g = cv.getContext('2d', { willReadFrequently: true })!
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, 0, 0, this.cw, this.chh)
    const data = new Uint32Array(g.getImageData(0, 0, this.cw, this.chh).data.buffer)
    const S = 3
    for (let cy = 0; cy < this.chh; cy += S) {
      for (let cx = 0; cx < this.cw; cx += S) {
        const w2 = Math.min(S, this.cw - cx)
        const h2 = Math.min(S, this.chh - cy)
        const cells = new Uint32Array(w2 * h2)
        for (let yy = 0; yy < h2; yy++) for (let xx = 0; xx < w2; xx++) cells[yy * w2 + xx] = data[(cy + yy) * this.cw + cx + xx] | 0xff000000
        const hx = (this.c0 + cx) * P
        const hy = (this.r0 + cy) * P
        const a = Math.atan2(hy - hitY, hx - hitX)
        const sp = rnd(160, 520)
        this.chunks.push({ cells, w: w2, h: h2, hx, hy, x: hx, y: hy, vx: Math.cos(a) * sp + rnd(-60, 60), vy: Math.sin(a) * sp - rnd(220, 480), rest: false, delay: 0, fx: floorY - h2 * P, fy: floorY })
      }
    }
  }

  restore(): void {
    if (this.phase === 'return' || this.phase === 'done') return
    this.phase = 'return'
    this.rt = 0
    // волной: ближние к дыре — первыми
    for (const c of this.chunks) c.delay = Math.hypot(c.x - this.cx, c.y - this.cy) / 2600 + rnd(0, 0.15)
  }

  get restoring(): boolean {
    return this.phase === 'return' || this.phase === 'done'
  }

  /** вытащить один осколок на пути к цели (для пылесоса) */
  update(dt: number): boolean {
    this.t += dt
    if (this.phase === 'break' || this.phase === 'rest') {
      this.holeOpen = Math.min(1, this.holeOpen + dt * 10)
      let moving = 0
      for (const c of this.chunks) {
        if (c.rest) continue
        c.vy += 1500 * dt
        c.x += c.vx * dt
        c.y += c.vy * dt
        if (c.y > c.fx) {
          c.y = c.fx
          c.vy *= -0.32
          c.vx *= 0.55
          if (Math.abs(c.vy) < 60) {
            c.vy = 0
            c.rest = Math.abs(c.vx) < 30
            c.vx *= 0.8
          }
        }
        if (!c.rest) moving++
      }
      if (!moving) this.phase = 'rest'
      if (this.t > 30) this.restore() // страховка: дольше не держим
    } else if (this.phase === 'return') {
      this.rt += dt
      let home = 0
      for (const c of this.chunks) {
        const k = clamp((this.rt - c.delay) / 0.45, 0, 1)
        if (k <= 0) continue
        const e = 1 - Math.pow(1 - k, 3)
        c.x += (c.hx - c.x) * Math.min(1, e * 0.5 + dt * 14)
        c.y += (c.hy - c.y) * Math.min(1, e * 0.5 + dt * 14)
        if (k >= 1) {
          c.x = c.hx
          c.y = c.hy
          home++
        }
      }
      if (home === this.chunks.length) {
        this.holeOpen = Math.max(0, this.holeOpen - dt * 8)
        if (this.holeOpen <= 0) this.phase = 'done'
      }
    }
    return this.phase !== 'done'
  }

  draw(pix: Pixel): void {
    // дыра: чёрное с «битой» шумовой рябью и рваной малиновой кромкой
    if (this.holeOpen > 0) {
      const ow = Math.round(this.cw * this.holeOpen)
      const oc = this.c0 + Math.round((this.cw - ow) / 2)
      for (let y = 0; y < this.chh; y++) {
        const jag = (Math.sin((y + pix.tick) * 1.7) > 0.6 ? 1 : 0) + (Math.random() < 0.06 ? 1 : 0)
        for (let x = 0; x < ow; x++) {
          const edge = x < 1 + jag || x >= ow - 1 - jag || y === 0 || y === this.chh - 1
          let col = C32.K
          if (edge) col = (x + y) % 2 ? C32.R : C32.P
          else if (Math.random() < 0.025) col = Math.random() < 0.5 ? C32.k : C32.p
          pix.set(oc + x, this.r0 + y, col)
        }
      }
    }
    for (const c of this.chunks) pix.cells(pix.cell(c.x), pix.cell(c.y), c.w, c.h, c.cells)
  }
}

// ---------------------------------------------------------------- держатели (гаджет в руке и т.п.)
type Holder = { id: string; draw(pix: Pixel): void }

// ================================================================ слой
export class Pixel {
  readonly canvas: HTMLCanvasElement
  P = 3
  cw = 0
  ch = 0
  tick = 0
  private g: CanvasRenderingContext2D
  private img: ImageData | null = null
  private buf = new Uint32Array(0)
  private fx: Fx[] = []
  private holders: Holder[] = []
  private parts = new Particles()
  private dirty = false
  private acc = 0
  floorY = 0

  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.id = 'pix'
    document.body.appendChild(this.canvas)
    this.g = this.canvas.getContext('2d')!
    this.resize(window.innerWidth, window.innerHeight)
  }

  /** размер «пикселя» — от высоты экрана: 1080p → 3 px, 1440p → 4 px, 4K → 6 px */
  resize(W: number, H: number): void {
    this.P = Math.max(2, Math.round(H / 360))
    this.cw = Math.ceil(W / this.P)
    this.ch = Math.ceil(H / this.P)
    this.canvas.width = this.cw
    this.canvas.height = this.ch
    this.canvas.style.width = `${this.cw * this.P}px`
    this.canvas.style.height = `${this.ch * this.P}px`
    this.img = this.g.createImageData(this.cw, this.ch)
    this.buf = new Uint32Array(this.img.data.buffer)
    this.floorY = this.floorY || H - 48
  }

  cell(v: number): number {
    return Math.floor(v / this.P)
  }

  // ---------- примитивы (в клетках)
  set(x: number, y: number, c: number): void {
    if (x < 0 || y < 0 || x >= this.cw || y >= this.ch) return
    this.buf[y * this.cw + x] = c
  }
  /** a — непрозрачность: ниже порога Байера клетка не рисуется (дизеринг вместо прозрачности) */
  dot(x: number, y: number, c: number, a = 1): void {
    if (a < 1 && a <= BAYER[(y & 3) * 4 + (x & 3)]) return
    this.set(x, y, c)
  }
  rect(x: number, y: number, w: number, h: number, c: number, a = 1): void {
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) this.dot(x + xx, y + yy, c, a)
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number, w = 1, a = 1): void {
    const dx = Math.abs(x1 - x0)
    const dy = -Math.abs(y1 - y0)
    const sx = x0 < x1 ? 1 : -1
    const sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    const o = Math.floor((w - 1) / 2)
    for (let i = 0; i < 4000; i++) {
      if (w <= 1) this.dot(x0, y0, c, a)
      else this.rect(x0 - o, y0 - o, w, w, c, a)
      if (x0 === x1 && y0 === y1) break
      const e2 = 2 * err
      if (e2 >= dy) {
        err += dy
        x0 += sx
      }
      if (e2 <= dx) {
        err += dx
        y0 += sy
      }
    }
  }
  circle(cx: number, cy: number, r: number, c: number, a = 1): void {
    let x = r
    let y = 0
    let e = 1 - r
    while (x >= y) {
      for (const [px, py] of [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]]) this.dot(cx + px, cy + py, c, a)
      y++
      if (e < 0) e += 2 * y + 1
      else {
        x--
        e += 2 * (y - x) + 1
      }
    }
  }
  /** четырёхлучевой блик */
  glint(x: number, y: number, s: number, c: number, a = 1): void {
    this.dot(x, y, c, a)
    for (let i = 1; i <= s; i++) {
      const aa = a * (1 - (i - 1) / (s + 1))
      this.dot(x + i, y, c, aa)
      this.dot(x - i, y, c, aa)
      this.dot(x, y + i, c, aa)
      this.dot(x, y - i, c, aa)
    }
  }
  cells(x: number, y: number, w: number, h: number, px: Uint32Array): void {
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) this.set(x + xx, y + yy, px[yy * w + xx])
  }
  /** спрайт; flip — зеркально; a — дизеринг-прозрачность */
  sprite(s: Sprite, x: number, y: number, flip = false, a = 1): void {
    for (let yy = 0; yy < s.h; yy++)
      for (let xx = 0; xx < s.w; xx++) {
        const c = s.px[yy * s.w + (flip ? s.w - 1 - xx : xx)]
        if (c) this.dot(x + xx, y + yy, c, a)
      }
  }

  // ---------- эффекты (координаты — экранные px)
  burst(x: number, y: number, n: number, ramp = RAMP_HOT, speed = 260, opts: Partial<Part> = {}): void {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, Math.PI * 2)
      const v = rnd(0.3, 1) * speed
      this.parts.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, life: 0, max: rnd(0.35, 0.8), ramp, size: Math.random() < 0.25 ? 2 : 1, grav: 700, drag: 1.5, floor: this.floorY, bounce: 0.35, ...opts })
    }
    this.dirty = true
  }
  sparkle(x: number, y: number, n = 6, spread = 30, ramp = RAMP_NEON): void {
    for (let i = 0; i < n; i++) {
      this.parts.parts.push({ x: x + rnd(-spread, spread), y: y + rnd(-spread, spread), vx: 0, vy: -rnd(10, 40), life: rnd(-0.3, 0), max: rnd(0.5, 0.9), ramp, size: rnd(2, 3.5) | 0, grav: 0, drag: 0, floor: 1e9, bounce: 0, spark: true })
    }
    this.dirty = true
  }
  beam(x1: number, y1: number, x2: number, y2: number, dur = 0.32, width = 3): void {
    this.add(new Beam(x1, y1, x2, y2, dur, width))
  }
  ring(x: number, y: number, r: number, dur = 0.35, ramp = RAMP_PINK): void {
    this.add(new Ring(x, y, r, dur, ramp))
  }
  flash(x: number, y: number, size = 6): void {
    this.add(new Flash(x, y, size))
  }
  add(f: Fx): void {
    this.fx.push(f)
    this.dirty = true
  }
  remove(f: Fx): void {
    this.fx = this.fx.filter((q) => q !== f)
  }
  hold(id: string, draw: (pix: Pixel) => void): void {
    this.holders = this.holders.filter((h) => h.id !== id)
    this.holders.push({ id, draw })
    this.dirty = true
  }
  drop(id: string): void {
    this.holders = this.holders.filter((h) => h.id !== id)
  }

  get busy(): boolean {
    return this.fx.length > 0 || this.holders.length > 0 || this.parts.parts.length > 0
  }

  /** кадры 24 к/с — движение рывками, как у неё самой */
  update(dt: number): void {
    this.acc += dt
    if (this.acc < 1 / 24) return
    const step = this.acc
    this.acc = 0
    this.tick++
    if (!this.busy) {
      if (this.dirty) {
        this.buf.fill(0)
        this.g.putImageData(this.img!, 0, 0)
        this.dirty = false
      }
      return
    }
    this.fx = this.fx.filter((f) => f.update(step, this))
    this.parts.update(step)
    this.buf.fill(0)
    const sorted = [...this.fx].sort((a, b) => (a.z ?? 0) - (b.z ?? 0))
    for (const f of sorted) f.draw(this)
    for (const h of this.holders) h.draw(this)
    this.parts.draw(this)
    this.g.putImageData(this.img!, 0, 0)
    this.dirty = true
  }
}
