// Мир: пол (верх панели задач) и верхние края окон как платформы + простая физика тела.

export type Platform = { id: string; wx: number; x1: number; x2: number; y: number; wr?: number; wb?: number }

export class World {
  width = window.innerWidth
  height = window.innerHeight
  floorY = window.innerHeight - 48
  windows: Platform[] = []

  get floor(): Platform {
    return { id: 'floor', wx: 0, x1: 0, x2: this.width, y: this.floorY }
  }

  all(): Platform[] {
    return [this.floor, ...this.windows]
  }

  /** Платформа, которую тело пересекло при падении от y0 к y1 на позиции x. */
  landing(x: number, y0: number, y1: number): Platform | null {
    let best: Platform | null = null
    for (const p of this.all()) {
      if (x < p.x1 || x > p.x2) continue
      if (y0 <= p.y + 1 && y1 >= p.y && (!best || p.y < best.y)) best = p
    }
    return best
  }

  /** Сегмент окна с этим id, содержащий x. */
  segment(id: string, x: number, margin = 6): Platform | null {
    if (id === 'floor') return this.floor
    for (const p of this.windows) if (p.id === id && x >= p.x1 - margin && x <= p.x2 + margin) return p
    return null
  }

  /** Случайная точка на случайной платформе (окна чаще пола — так интереснее). */
  randomSpot(minWidth = 90): { p: Platform; x: number } {
    const wide = this.windows.filter((p) => p.x2 - p.x1 >= minWidth && p.y > 80)
    const p = wide.length && Math.random() < 0.65 ? wide[Math.floor(Math.random() * wide.length)] : this.floor
    const x = p.x1 + 40 + Math.random() * Math.max(1, p.x2 - p.x1 - 80)
    return { p, x }
  }

  /** Платформы, на которые можно запрыгнуть с (x,y): выше/ниже в пределах прыжка. */
  reachable(x: number, y: number, maxUp = 260, maxSide = 420): { p: Platform; x: number }[] {
    const out: { p: Platform; x: number }[] = []
    for (const p of this.all()) {
      if (Math.abs(p.y - y) < 20) continue
      if (y - p.y > maxUp) continue
      const tx = Math.max(p.x1 + 30, Math.min(p.x2 - 30, x))
      if (p.x2 - p.x1 < 70 || Math.abs(tx - x) > maxSide) continue
      out.push({ p, x: tx })
    }
    return out
  }
}

export class Body {
  x = window.innerWidth - 260
  y = window.innerHeight - 48
  vx = 0
  vy = 0
  onGround = false
  platform: Platform | null = null
  /** экранное ускорение (для физики волос) */
  ax = 0
  ay = 0
  private pvx = 0
  private pvy = 0
  private lastWx = new Map<string, number>()

  constructor(private world: World) {}

  /** заморожена (висит на краю, едет на курсоре) — физика не действует */
  frozen = false
  /** рывок окна под ней за кадр (px), чтобы она могла испугаться */
  jolt = 0

  /** Гравитация, стены, приземление, «прилипание» к окну, которое двигают. Возвращает скорость удара при посадке. */
  update(dt: number, gravity = 2300): number {
    let impact = 0
    this.jolt = 0
    if (this.frozen) {
      this.ax = this.ay = 0
      this.vx = this.vy = 0
      return 0
    }
    if (this.onGround && this.platform) {
      const seg = this.world.segment(this.platform.id, this.x)
      if (!seg) {
        this.onGround = false
        this.platform = null
      } else {
        const prevWx = this.lastWx.get(seg.id)
        if (prevWx !== undefined && prevWx !== seg.wx) {
          this.x += seg.wx - prevWx // окно двигают — едем с ним
          this.jolt = Math.abs(seg.wx - prevWx)
        }
        this.lastWx.set(seg.id, seg.wx)
        if (Math.abs(seg.y - this.y) > 70) {
          this.onGround = false
          this.platform = null
        } else {
          this.y = seg.y
          this.platform = seg
          this.vy = 0
        }
      }
    }
    if (!this.onGround) {
      const y0 = this.y
      this.vy += gravity * dt
      this.x += this.vx * dt
      this.y += this.vy * dt
      if (this.x < 30 || this.x > this.world.width - 30) {
        this.x = Math.max(30, Math.min(this.world.width - 30, this.x))
        this.vx = -this.vx * 0.45
      }
      if (this.y < 120 && this.vy < 0) {
        this.y = 120
        this.vy = -this.vy * 0.3
      }
      if (this.vy > 0) {
        const p = this.world.landing(this.x, y0, this.y)
        if (p) {
          impact = this.vy
          this.y = p.y
          this.vy = 0
          this.vx *= 0.3
          this.onGround = true
          this.platform = p
          this.lastWx.set(p.id, p.wx)
        }
      }
    }
    this.ax = (this.vx - this.pvx) / Math.max(dt, 1e-3)
    this.ay = (this.vy - this.pvy) / Math.max(dt, 1e-3)
    this.pvx = this.vx
    this.pvy = this.vy
    return impact
  }

  /** Края текущей платформы (чтобы не уходить в пустоту при ходьбе). */
  bounds(): [number, number] {
    const p = this.platform ?? this.world.floor
    return [p.x1 + 24, p.x2 - 24]
  }

  launch(vx: number, vy: number): void {
    this.onGround = false
    this.platform = null
    this.vx = vx
    this.vy = vy
  }

  /** Баллистика к точке (tx,ty) за время T. */
  jumpTo(tx: number, ty: number, T: number, gravity = 2300): void {
    this.launch((tx - this.x) / T, (ty - this.y - 0.5 * gravity * T * T) / T)
  }
}
