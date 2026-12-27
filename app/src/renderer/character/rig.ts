// Скелет героини: суставы, позы, лицо, копна волос в три слоя, блёстки, кабель, глитч-полосы.
// Внешность — спрайты по арту автора (avatar.ts + ./avatar/*.png). Глаза и рот рисуются вектором поверх головы,
// поэтому работают все эмоции из design.ts (FACES). Снаружи интерфейс тот же, что был у старой модели.
import { FACES, type Face } from './design'
import * as FABLE from './avatar'
import * as OPUS from './avatar_opus'

/** Моделька: fable — новая, нарисована кодом с нуля; opus — прежняя, срисованная с арта. Обе в приложении — для сравнения. */
export type ModelName = 'fable' | 'opus'
type SpriteT = { src: string; x: number; y: number; w: number; h: number; hit: string[] }
type XY = readonly number[]
export type Pack = {
  SPRITES: Record<string, SpriteT>
  HD: Record<string, string>
  AV: { neck: XY; shoulder: { l: XY; r: XY }; elbow: number; wrist: number; hip: { l: XY; r: XY }; knee: { l: XY; r: XY }; ankle: { l: XY; r: XY }; hair: XY; headTop: number }
  FOOT: Record<'l' | 'r', [number, number][]>
  EYE_GEO: readonly EyeGeo[]
  MOUTH_GEO: { x: number; y: number; zig: readonly XY[]; u: number }
  HAIR_LAYERS: readonly string[]
  GLITTER: [number, number, number][]
}
const PACKS: Record<ModelName, Pack> = { fable: FABLE as unknown as Pack, opus: OPUS as unknown as Pack }
const MODEL_KEY = 'capri.model'
/** какая моделька выбрана (хранится в окне оверлея; меняется из трея и настроек — окно перезагружается) */
export function currentModel(): ModelName {
  try {
    return localStorage.getItem(MODEL_KEY) === 'opus' ? 'opus' : 'fable'
  } catch {
    return 'fable'
  }
}
export function setModel(m: ModelName): void {
  try {
    localStorage.setItem(MODEL_KEY, m)
  } catch {
    /* нет хранилища — останется новая */
  }
}

const NS = 'http://www.w3.org/2000/svg'

export const JOINTS = ['t', 'h', 'ual', 'fal', 'hal', 'uar', 'far', 'har', 'thl', 'shl', 'ftl', 'thr', 'shr', 'ftr'] as const
export type Joint = (typeof JOINTS)[number]
export type Pose = Partial<Record<Joint, number>> & { x?: number; y?: number; r?: number; sx?: number; sy?: number }

/** цвета новой модели */
const K = '#000000'
const GR = '#00FA6B'
const BL = '#066BE5'
const WH = '#FCFCFC'
const CR = '#FF0846'
const VI = '#C536CA'

const GROUND_Y = 160
const HAND_KINDS = ['open', 'fist', 'point', 'peace'] as const

const rad = (d: number): number => (d * Math.PI) / 180
const rot = (a: number, x: number, y: number): [number, number] => {
  const c = Math.cos(rad(a))
  const s = Math.sin(rad(a))
  return [x * c - y * s, x * s + y * c]
}
const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, html = ''): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  if (html) e.innerHTML = html
  return e
}
const f1 = (v: number): string => v.toFixed(2)
const pts = (a: [number, number][], u = 1): string => a.map(([x, y]) => `${f1(x * u)},${f1(y * u)}`).join(' ')

type Chain = { pts: [number, number][]; prev: [number, number][]; seg: number; rest: [number, number]; k: number; g: number; damp: number }

let uid = 0
let wearUid = 0

export class Rig {
  readonly svg: SVGSVGElement
  readonly ch: SVGGElement
  readonly id: string
  /** высота «макушки» над шеей (для подсказок и эмоций над головой) */
  readonly headTopY = -96
  facing: 1 | -1 = 1
  pose: Pose = {}
  face: Face = FACES.neutral
  hands: [string, string] = ['open', 'open']
  look: [number, number] = [0, 0]
  blink = false
  glow = 1
  /** куда тянуть кончик кабеля (в координатах тела), например в руку; null — кабель спрятан */
  tailPin: [number, number] | null = null
  /** текущий сдвиг бёдер (после постановки на землю) */
  py = 0

  private j = {} as Record<Joint, SVGGElement>
  private hairT: SVGGElement
  private hairH: SVGGElement
  /** слои копны (сзади вперёд) — у каждого своё запаздывание, поэтому волосы «доезжают» за движением */
  private hairL: SVGGElement[] = []
  private hairSway: number[] = []
  private sparks: { el: SVGPathElement; life: number }[] = []
  private clock = 0
  private faceG: SVGGElement
  private pupils: SVGGElement[] = []
  private handSets: [Record<string, SVGGElement>, Record<string, SVGGElement>] = [{}, {}]
  private cableG: SVGGElement
  private cableEls: [SVGPolylineElement, SVGPolylineElement, SVGGElement]
  private hair: Chain
  private cable: Chain
  private sway = 0
  private faceKey = ''
  private handKey = ''
  private tears: { use: SVGUseElement; rect: SVGRectElement }[] = []
  private bands: { use: SVGUseElement; rect: SVGRectElement }[] = []
  private frame = 0

  private hd: boolean
  private hits: boolean
  /** данные модельки: спрайты, суставы, лицо */
  readonly m: Pack
  readonly model: ModelName

  /** hd — части в высоком разрешении (для больших сцен); hit — невидимые контуры для мыши. */
  constructor(opts: { hd?: boolean; hit?: boolean; model?: ModelName } = {}) {
    this.model = opts.model ?? currentModel()
    this.m = PACKS[this.model]
    const AV = this.m.AV
    this.hd = !!opts.hd
    this.hits = opts.hit ?? !opts.hd
    this.id = `rig${uid++}`
    this.svg = el('svg', { viewBox: '-170 -300 340 500', class: 'rig' })
    const defs = el('defs')
    defs.innerHTML = `
      <filter id="${this.id}-rgb" x="-20%" y="-20%" width="140%" height="140%">
        <feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r"/>
        <feOffset in="r" dx="-7" result="r2"/>
        <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0" result="gb"/>
        <feOffset in="gb" dx="7" result="gb2"/>
        <feBlend in="r2" in2="gb2" mode="screen"/>
      </filter>`
    this.svg.appendChild(defs)

    this.ch = el('g', { id: `${this.id}-ch` })
    this.svg.appendChild(this.ch)
    const bodyG = el('g')
    this.ch.appendChild(bodyG)

    // слой за телом: волосы (повторяют наклон торса и головы, плюс своё покачивание) и кабель
    this.hairT = el('g')
    this.hairH = el('g')
    // блёстка — четырёхлучевая звёздочка; у маленькой фигурки крупнее, иначе не видно
    const sr = this.hd ? 3.4 : 5.2
    const q = sr * 0.22
    const star = `M0 ${-sr} L${q} ${-q} L${sr} 0 L${q} ${q} L0 ${sr} L${-q} ${q} L${-sr} 0 L${-q} ${-q} Z`
    this.m.HAIR_LAYERS.forEach((name, i) => {
      const g = el('g')
      g.dataset.part = 'head'
      this.sprite(g, name)
      for (const [gx, gy, layer] of this.m.GLITTER) {
        if (layer !== i) continue
        const sp = el('path', { d: star, fill: WH, transform: `translate(${gx} ${gy})` })
        sp.style.display = 'none'
        sp.style.pointerEvents = 'none'
        g.appendChild(sp)
        this.sparks.push({ el: sp, life: 0 })
      }
      this.hairL.push(g)
      this.hairSway.push(0)
      this.hairH.appendChild(g)
    })
    this.hairT.appendChild(this.hairH)
    bodyG.appendChild(this.hairT)

    this.cableG = el('g')
    const cableOuter = el('polyline', { fill: 'none', stroke: K, 'stroke-width': 4.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })
    const cableInner = el('polyline', { fill: 'none', stroke: GR, 'stroke-width': 1.2, opacity: 0.9 })
    const plug = el('g', {}, `<polygon points="-5,-3 5,-3 7,9 3,13 -3,13 -7,9" fill="${K}" stroke="${VI}" stroke-width="1.2"/>
                               <polygon points="-3,13 3,13 2,19 -2,19" fill="${GR}"/>`)
    this.cableG.append(cableOuter, cableInner, plug)
    this.cableG.style.display = 'none'
    this.cableEls = [cableOuter, cableInner, plug]
    bodyG.appendChild(this.cableG)

    // ноги: бедро → голень → стопа
    const leg = (side: 'l' | 'r'): SVGGElement => {
      const th = this.joint(`th${side}` as Joint, AV.hip[side][0], AV.hip[side][1])
      this.sprite(th, `thigh_${side}`)
      const sh = this.joint(`sh${side}` as Joint, AV.knee[side][0], AV.knee[side][1])
      this.sprite(sh, `shin_${side}`)
      const ft = this.joint(`ft${side}` as Joint, AV.ankle[side][0], AV.ankle[side][1])
      this.sprite(ft, `foot_${side}`)
      sh.appendChild(ft)
      th.appendChild(sh)
      return th
    }
    // руки: плечо → предплечье → кисть (кисть — набор жестов, видим один)
    const arm = (side: 'l' | 'r'): SVGGElement => {
      const ua = this.joint(`ua${side}` as Joint, AV.shoulder[side][0], AV.shoulder[side][1])
      this.sprite(ua, `upperarm_${side}`)
      const fa = this.joint(`fa${side}` as Joint, 0, AV.elbow)
      this.sprite(fa, `forearm_${side}`)
      const ha = this.joint(`ha${side}` as Joint, 0, AV.wrist)
      const set = this.handSets[side === 'l' ? 0 : 1]
      for (const kind of HAND_KINDS) {
        const g = el('g')
        this.sprite(g, `hand_${kind}_${side}`)
        g.style.display = kind === 'open' ? '' : 'none'
        ha.appendChild(g)
        set[kind] = g
      }
      fa.appendChild(ha)
      ua.appendChild(fa)
      return ua
    }
    bodyG.appendChild(leg('l'))
    bodyG.appendChild(leg('r'))

    const torso = this.joint('t', 0, 0)
    torso.appendChild(arm('l'))
    this.sprite(torso, 'torso')
    const head = this.joint('h', AV.neck[0], AV.neck[1])
    head.dataset.part = 'head'
    this.sprite(head, 'head')
    this.faceG = el('g')
    head.appendChild(this.faceG)
    torso.appendChild(head)
    torso.appendChild(arm('r'))
    bodyG.appendChild(torso)

    // полосы для глитча и телепорта: копии персонажа, обрезанные горизонтальными полосами
    const clipDefs = el('defs')
    this.svg.appendChild(clipDefs)
    const mk = (name: string, n: number, store: { use: SVGUseElement; rect: SVGRectElement }[]): void => {
      for (let i = 0; i < n; i++) {
        const cp = el('clipPath', { id: `${this.id}-${name}${i}` })
        const rect = el('rect', { x: -400, width: 800, y: 0, height: 0 })
        cp.appendChild(rect)
        clipDefs.appendChild(cp)
        const use = el('use', { href: `#${this.id}-ch`, 'clip-path': `url(#${this.id}-${name}${i})` })
        use.style.display = 'none'
        this.svg.appendChild(use)
        store.push({ use, rect })
      }
    }
    mk('tear', 3, this.tears)
    mk('band', 10, this.bands)

    const chain = (n: number, seg: number, rest: [number, number], k: number, g: number, damp: number): Chain => {
      const p: [number, number][] = Array.from({ length: n }, (_, i) => [rest[0] * seg * i, rest[1] * seg * i])
      return { pts: p, prev: p.map((q) => [...q] as [number, number]), seg, rest, k, g, damp }
    }
    this.hair = chain(6, 14, [0, 1], 0.07, 900, 0.86)
    this.cable = chain(10, 11, norm(-0.75, 1), 0.02, 1100, 0.9)
    this.setFace('neutral')
    this.applyPose({})
  }

  private joint(name: Joint, x: number, y: number): SVGGElement {
    const g = el('g', { transform: `translate(${x} ${y})` })
    g.dataset.x = String(x)
    g.dataset.y = String(y)
    this.j[name] = g
    return g
  }

  /** Картинка части + невидимые контуры для мыши (картинка сама «прямоугольная» для курсора). */
  private sprite(parent: SVGGElement, name: string): void {
    const sp = this.m.SPRITES[name]
    parent.appendChild(el('image', { href: this.hd ? this.m.HD[name] : sp.src, x: sp.x, y: sp.y, width: sp.w, height: sp.h, preserveAspectRatio: 'none' }))
    if (this.hits) for (const p of sp.hit) parent.appendChild(el('polygon', { points: p, fill: 'transparent' }))
  }

  /** Поза + автоматическая постановка ног на землю (если grounded). Возвращает сдвиг бёдер по y. */
  applyPose(p: Pose, grounded = true): number {
    this.pose = p
    for (const name of JOINTS) {
      const g = this.j[name]
      g.setAttribute('transform', `translate(${g.dataset.x} ${g.dataset.y}) rotate(${(p[name] ?? 0).toFixed(1)})`)
    }
    this.hairT.setAttribute('transform', `rotate(${(p.t ?? 0).toFixed(1)})`)
    this.hairH.setAttribute('transform', `translate(${this.m.AV.neck[0]} ${this.m.AV.neck[1]}) rotate(${(p.h ?? 0).toFixed(1)})`)
    // ступни — опора и при масштабе (размер в настройках, «наклон к экрану»): нижняя точка × sy
    const py = grounded ? GROUND_Y - this.footBottom(p) * (p.sy ?? 1) + (p.y ?? 0) : p.y ?? 0
    this.py = py
    const sx = (p.sx ?? 1) * this.facing
    this.ch.setAttribute('transform', `translate(${(p.x ?? 0).toFixed(1)} ${py.toFixed(1)}) rotate(${((p.r ?? 0) * this.facing).toFixed(1)} 0 -40) scale(${sx.toFixed(3)} ${(p.sy ?? 1).toFixed(3)})`)
    return py
  }

  /** Нижняя точка ступней в координатах тела (бёдра в 0,0). */
  footBottom(p: Pose): number {
    let max = -1e9
    for (const s of ['l', 'r'] as const) {
      const th = p[`th${s}`] ?? 0
      const sh = p[`sh${s}`] ?? 0
      const ft = p[`ft${s}`] ?? 0
      const [kx, ky] = rot(th, this.m.AV.knee[s][0], this.m.AV.knee[s][1])
      const [ax, ay] = rot(th + sh, this.m.AV.ankle[s][0], this.m.AV.ankle[s][1])
      const ankleY = this.m.AV.hip[s][1] + ky + ay
      void kx
      void ax
      for (const [fx, fy] of this.m.FOOT[s]) max = Math.max(max, ankleY + rot(th + sh + ft, fx, fy)[1])
    }
    return max
  }

  /** Мировая (в координатах тела) позиция точки головы. */
  headPoint(hx: number, hy: number): [number, number] {
    const t = this.pose.t ?? 0
    const h = this.pose.h ?? 0
    const [nx, ny] = rot(t, this.m.AV.neck[0], this.m.AV.neck[1])
    const [ox, oy] = rot(t + h, hx, hy)
    return [nx + ox, ny + oy]
  }

  handPoint(side: 'l' | 'r'): [number, number] {
    const p = this.pose
    const t = p.t ?? 0
    const ua = p[`ua${side}`] ?? 0
    const fa = p[`fa${side}`] ?? 0
    const [sx, sy] = rot(t, this.m.AV.shoulder[side][0], this.m.AV.shoulder[side][1])
    const [ex, ey] = rot(t + ua, 0, this.m.AV.elbow)
    const [wx, wy] = rot(t + ua + fa, 0, this.m.AV.wrist + 10)
    return [sx + ex + wx, sy + ey + wy]
  }

  setFace(name: string | Face): void {
    this.face = typeof name === 'string' ? FACES[name] ?? FACES.neutral : name
  }

  setHands(l: string, r: string): void {
    this.hands = [l, r]
  }

  /** Перерисовка «на двойках»: лицо, руки. */
  renderStep(): void {
    this.frame++
    const blinkable = ['open', 'wide', 'sus', 'cry', 'angry', 'dot'].includes(this.face.eyes)
    const eyes = this.blink && blinkable ? 'closed' : this.face.eyes
    const key = `${eyes}|${this.face.mouth}|${this.face.blush ? 1 : 0}`
    if (key !== this.faceKey) {
      this.faceKey = key
      this.faceG.innerHTML =
        this.m.EYE_GEO.map((e, i) => eyeSvg(eyes, e, i === 0 ? -1 : 1)).join('') + mouthSvg(this.face.mouth, this.m.MOUTH_GEO) + (this.face.blush ? blushSvg(this.m.EYE_GEO) : '')
      this.pupils = Array.from(this.faceG.querySelectorAll<SVGGElement>('g.pup'))
    }
    // зрачки следят за целью (в пределах глаза)
    const lx = Math.max(-1, Math.min(1, this.look[0] / 4.5)) * 1.3
    const ly = Math.max(-1, Math.min(1, this.look[1] / 3.5)) * 1.1
    for (const p of this.pupils) p.setAttribute('transform', `translate(${lx.toFixed(2)} ${ly.toFixed(2)})`)
    this.faceG.style.opacity = this.glow < 1 ? (0.55 + 0.45 * this.glow).toFixed(2) : ''
    // блёстки: несколько звёздочек вспыхивают и гаснут (по 4 кадра), каждый кадр зажигается новая
    for (const sp of this.sparks) {
      if (sp.life <= 0) continue
      sp.life--
      if (sp.life <= 0) sp.el.style.display = 'none'
      else sp.el.setAttribute('opacity', SPARK_A[sp.life] ?? '1')
    }
    if (this.sparks.length && this.frame % 2 === 0) {
      const sp = this.sparks[Math.floor(Math.random() * this.sparks.length)]
      if (sp.life <= 0) {
        sp.life = 4
        sp.el.setAttribute('opacity', '0.55')
        sp.el.style.display = ''
      }
    }
    const hk = this.hands.join('|')
    if (hk !== this.handKey) {
      this.handKey = hk
      for (let i = 0; i < 2; i++) {
        const want = (HAND_KINDS as readonly string[]).includes(this.hands[i]) ? this.hands[i] : 'open'
        for (const [kind, g] of Object.entries(this.handSets[i])) g.style.display = kind === want ? '' : 'none'
      }
    }
  }

  /** Физика волос и кабеля (вызывать часто), acc — ускорение персонажа на экране в единицах тела. */
  simulate(dt: number, acc: [number, number]): void {
    const ax = -acc[0] * this.facing
    const ay = -acc[1]
    this.step(this.hair, this.headPoint(this.m.AV.hair[0], this.m.AV.hair[1]), dt, ax, ay, null)
    this.step(this.cable, [-12, -2], dt, ax, ay, this.tailPin)
  }

  private step(c: Chain, anchor: [number, number], dt: number, ax: number, ay: number, pin: [number, number] | null): void {
    const n = c.pts.length
    c.pts[0] = [...anchor]
    for (let i = 1; i < n; i++) {
      const [x, y] = c.pts[i]
      const [px, py] = c.prev[i]
      const rx = anchor[0] + c.rest[0] * c.seg * i
      const ry = anchor[1] + c.rest[1] * c.seg * i
      const vx = (x - px) * c.damp + (rx - x) * c.k
      const vy = (y - py) * c.damp + (ry - y) * c.k
      c.prev[i] = [x, y]
      c.pts[i] = [x + vx + ax * dt * dt, y + vy + (c.g + ay) * dt * dt]
    }
    if (pin) c.pts[n - 1] = [...pin]
    for (let it = 0; it < 4; it++) {
      for (let i = 1; i < n; i++) {
        const [x0, y0] = c.pts[i - 1]
        const [x1, y1] = c.pts[i]
        const dx = x1 - x0
        const dy = y1 - y0
        const d = Math.hypot(dx, dy) || 1
        const diff = (d - c.seg) / d
        if (i === 1) {
          c.pts[i] = [x1 - dx * diff, y1 - dy * diff]
        } else {
          c.pts[i - 1] = [x0 + dx * diff * 0.5, y0 + dy * diff * 0.5]
          c.pts[i] = [x1 - dx * diff * 0.5, y1 - dy * diff * 0.5]
        }
      }
      c.pts[0] = [...anchor]
      if (pin) c.pts[n - 1] = [...pin]
    }
  }

  /** Волосы покачиваются, кабель рисуется (вызывать на 24 к/с). */
  renderChains(): void {
    const hp = this.hair.pts
    const [x0, y0] = hp[0]
    const [x1, y1] = hp[hp.length - 1]
    // угол отклонения «хвоста» цепочки от вертикали → покачивание всей копны (без учёта наклона головы)
    const tilt = (Math.atan2(x1 - x0, y1 - y0) * 180) / Math.PI + (this.pose.t ?? 0) + (this.pose.h ?? 0)
    const target = Math.max(-11, Math.min(11, tilt * 0.55))
    this.sway += (target - this.sway) * 0.5
    // слои догоняют общий наклон с разной скоростью и размахом + еле заметно «дышат» сами по себе
    this.clock++
    for (let i = 0; i < this.hairL.length; i++) {
      const [amp, rate, ph] = this.hairL.length === 1 ? HAIR_ONE : HAIR_DYN[i] ?? HAIR_DYN[0]
      const idle = Math.sin(this.clock / 19 + ph) * 0.7 + Math.sin(this.clock / 7.3 + ph * 2.1) * 0.25
      this.hairSway[i] += (target * amp + idle - this.hairSway[i]) * rate
      this.hairL[i].setAttribute('transform', `translate(${this.m.AV.hair[0]} ${this.m.AV.hair[1]}) rotate(${this.hairSway[i].toFixed(2)})`)
    }

    if (!this.tailPin) {
      this.cableG.style.display = 'none'
      return
    }
    this.cableG.style.display = ''
    const cp = this.cable.pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
    this.cableEls[0].setAttribute('points', cp)
    this.cableEls[1].setAttribute('points', cp)
    const n = this.cable.pts.length
    const [ex, ey] = this.cable.pts[n - 1]
    const [qx, qy] = this.cable.pts[n - 2]
    const ang = (Math.atan2(ey - qy, ex - qx) * 180) / Math.PI - 90
    this.cableEls[2].setAttribute('transform', `translate(${ex.toFixed(1)} ${ey.toFixed(1)}) rotate(${ang.toFixed(0)})`)
  }

  /** Глитч: RGB-сдвиг + разрывы на полосы. strength 0..1 */
  glitch(strength: number): void {
    if (strength <= 0) {
      this.ch.removeAttribute('filter')
      for (const t of this.tears) t.use.style.display = 'none'
      return
    }
    this.ch.setAttribute('filter', `url(#${this.id}-rgb)`)
    for (const t of this.tears) {
      if (Math.random() > strength + 0.2) {
        t.use.style.display = 'none'
        continue
      }
      t.rect.setAttribute('y', (-230 + Math.random() * 400).toFixed(0))
      t.rect.setAttribute('height', (6 + Math.random() * 40 * strength).toFixed(0))
      t.use.setAttribute('transform', `translate(${((Math.random() - 0.5) * 90 * strength).toFixed(0)} 0)`)
      t.use.style.display = ''
    }
  }

  /** Распад/сборка на горизонтальные полосы: k=0 — целая, k=1 — полностью разлетелась. dir — куда летят полосы. */
  dissolve(k: number, dir: 1 | -1): void {
    if (k <= 0) {
      this.ch.style.opacity = '1'
      for (const b of this.bands) b.use.style.display = 'none'
      return
    }
    this.ch.style.opacity = '0'
    const top = -235
    const h = 405 / this.bands.length
    this.bands.forEach((b, i) => {
      const delay = (i % 3) * 0.12 + i * 0.02
      const kk = Math.max(0, Math.min(1, (k - delay) / (1 - delay)))
      b.rect.setAttribute('y', (top + i * h).toFixed(1))
      b.rect.setAttribute('height', (h + 0.5).toFixed(1))
      b.use.setAttribute('transform', `translate(${(dir * kk * kk * 420).toFixed(1)} 0) scale(${(1 + kk * 0.6).toFixed(2)} ${(1 - kk * 0.8).toFixed(2)})`)
      b.use.setAttribute('opacity', (1 - kk).toFixed(2))
      b.use.style.display = kk >= 1 ? 'none' : ''
    })
  }

  /** Точки скелета (суставы, макушка, кончики кистей, подошвы) в координатах viewBox — чтобы мерить позу без волос. */
  skeletonPoints(): [number, number][] {
    const inv = this.svg.getScreenCTM()?.inverse()
    if (!inv) return []
    const out: [number, number][] = []
    const add = (g: SVGGElement, x: number, y: number): void => {
      const m = g.getScreenCTM()
      if (!m) return
      const p = new DOMPoint(x, y).matrixTransform(m).matrixTransform(inv)
      out.push([p.x, p.y])
    }
    for (const n of JOINTS) add(this.j[n], 0, 0)
    add(this.j.h, 0, -70) // макушка
    add(this.j.hal, 0, 24)
    add(this.j.har, 0, 24)
    for (const sd of ['l', 'r'] as const) for (const [fx, fy] of this.m.FOOT[sd]) add(this.j[`ft${sd}`], fx, fy)
    return out
  }

  /** группа сустава ('h' — голова, 't' — торс, …) — чтобы надеть на часть костюм */
  jointEl(name: Joint): SVGGElement {
    return this.j[name]
  }

  /**
   * Надеть на часть тела «одёжку»: SVG-разметка в координатах сустава, обрезанная по контуру части (clip=true).
   * where: 'over' — сразу поверх картинки части (под дочерними суставами), 'under' — под картинкой, 'top' — поверх всего в суставе.
   * Возвращает функцию «снять».
   */
  wear(joint: Joint, sprite: string | null, html: string, where: 'over' | 'under' | 'top' = 'over', clip = true): () => void {
    const g = this.j[joint]
    const wrap = el('g')
    wrap.style.pointerEvents = 'none'
    wrap.dataset.wear = '1'
    const hits = sprite ? this.m.SPRITES[sprite]?.hit ?? [] : []
    if (clip && hits.length) {
      const id = `${this.id}-w${wearUid++}`
      wrap.innerHTML = `<clipPath id="${id}">${hits.map((h) => `<polygon points="${h}"/>`).join('')}</clipPath><g clip-path="url(#${id})">${html}</g>`
    } else wrap.innerHTML = html
    const kids = Array.from(g.children)
    const img = kids.find((k) => k.tagName === 'image')
    if (where === 'top') g.appendChild(wrap)
    else if (!img) where === 'under' ? g.insertBefore(wrap, g.firstChild) : g.appendChild(wrap)
    else if (where === 'under') g.insertBefore(wrap, img)
    else {
      // после картинки и её невидимых контуров, но до вложенных суставов
      let n: Element | null = img.nextElementSibling
      while (n && n.tagName !== 'g') n = n.nextElementSibling
      g.insertBefore(wrap, n)
    }
    return () => wrap.remove()
  }

  /** контуры части (для костюмов) */
  outline(sprite: string): string[] {
    return this.m.SPRITES[sprite]?.hit ?? []
  }

  isHeadElement(e: Element | null): boolean {
    return !!e && !!e.closest('[data-part="head"]')
  }

  /** Точка тела → координаты внутри viewBox (с учётом поворота, разворота, сдвига). */
  toView(bx: number, by: number): [number, number] {
    const p = this.pose
    const sx = (p.sx ?? 1) * this.facing
    const sy = p.sy ?? 1
    let x = bx * sx
    let y = by * sy
    const r = (p.r ?? 0) * this.facing // развёрнутая — поворачивается в другую сторону (иначе ложится на спину)
    if (r) {
      const [rx, ry] = rot(r, x - 0, y + 40)
      x = rx
      y = ry - 40
    }
    return [x + (p.x ?? 0), y + this.py]
  }
}

// ---------------------------------------------------------------- лицо (вектор поверх головы)
type EyeGeo = { x: number; y: number; ring: number; inner: number; iris: number; pupil: number; lens: number }

/** Глаз: зелёное кольцо, чёрное, синяя радужка, белый зрачок (радужка со зрачком — в g.pup, они следят за целью). */
function eyeSvg(kind: string, e: EyeGeo, s: -1 | 1): string {
  const R = e.ring
  const ring = `<circle r="${f1(R)}" fill="${GR}"/><circle r="${f1(e.inner)}" fill="${K}"/>`
  const pupil = (iris = e.iris, white = e.pupil): string => `<g class="pup"><circle r="${f1(iris)}" fill="${BL}"/><circle r="${f1(white)}" fill="${WH}"/></g>`
  const line = (a: [number, number][], w = 0.3): string =>
    `<polyline points="${pts(a, R)}" fill="none" stroke="${GR}" stroke-width="${f1(R * w)}" stroke-linejoin="miter" stroke-linecap="square"/>`
  let body: string
  switch (kind) {
    case 'wide':
      body = ring + pupil(e.iris * 0.62, e.pupil * 0.55)
      break
    case 'happy':
      body = line([[-0.85, 0.3], [0, -0.45], [0.85, 0.3]], 0.34)
      break
    case 'closed':
      body = line([[-0.9, 0.05], [0.9, 0.05]], 0.3)
      break
    case 'sleep':
      body = `<path d="M ${f1(-0.85 * R)} ${f1(-0.1 * R)} Q 0 ${f1(0.65 * R)} ${f1(0.85 * R)} ${f1(-0.1 * R)}" fill="none" stroke="${GR}" stroke-width="${f1(0.3 * R)}" stroke-linecap="square"/>`
      break
    case 'angry': {
      // веко срезает глаз сверху, ниже к переносице
      const lid: [number, number][] = [[s * 1.3, -1.5], [-s * 1.3, -1.5], [-s * 1.3, 0.12], [s * 1.3, -0.6]]
      body = ring + pupil() + `<polygon points="${pts(lid, R)}" fill="${K}"/>` + line([[s * 1.15, -0.58], [-s * 1.15, 0.1]], 0.22)
      break
    }
    case 'sus':
      body = ring + pupil() + `<rect x="${f1(-1.3 * R)}" y="${f1(-1.5 * R)}" width="${f1(2.6 * R)}" height="${f1(1.45 * R)}" fill="${K}"/>` + line([[-1.0, -0.05], [1.0, -0.05]], 0.22)
      break
    case 'heart': {
      const r = e.iris * 1.05
      body = ring + `<path d="M0 ${f1(r * 0.9)} L${f1(-r)} ${f1(-r * 0.05)} A${f1(r * 0.5)} ${f1(r * 0.5)} 0 0 1 0 ${f1(-r * 0.55)} A${f1(r * 0.5)} ${f1(r * 0.5)} 0 0 1 ${f1(r)} ${f1(-r * 0.05)} Z" fill="${CR}"/><circle cx="${f1(-r * 0.4)}" cy="${f1(-r * 0.3)}" r="${f1(r * 0.18)}" fill="${WH}"/>`
      break
    }
    case 'dizzy': {
      const r = e.inner
      body = ring + `<path d="M0 0 m${f1(-r * 0.1)} 0 a${f1(r * 0.1)} ${f1(r * 0.1)} 0 1 1 ${f1(r * 0.2)} 0 a${f1(r * 0.3)} ${f1(r * 0.3)} 0 1 1 ${f1(-r * 0.6)} 0 a${f1(r * 0.5)} ${f1(r * 0.5)} 0 1 1 ${f1(r)} 0 a${f1(r * 0.7)} ${f1(r * 0.7)} 0 1 1 ${f1(-r * 1.4)} 0" fill="none" stroke="${WH}" stroke-width="${f1(r * 0.16)}"/>`
      break
    }
    case 'x':
      body = ring + `<path d="M${f1(-R * 0.5)} ${f1(-R * 0.5)} L${f1(R * 0.5)} ${f1(R * 0.5)} M${f1(R * 0.5)} ${f1(-R * 0.5)} L${f1(-R * 0.5)} ${f1(R * 0.5)}" stroke="${WH}" stroke-width="${f1(R * 0.22)}"/>`
      break
    case 'star': {
      const r = e.iris * 1.15
      const q = r * 0.3
      body = ring + `<g class="pup"><polygon points="0,${f1(-r)} ${f1(q)},${f1(-q)} ${f1(r)},0 ${f1(q)},${f1(q)} 0,${f1(r)} ${f1(-q)},${f1(q)} ${f1(-r)},0 ${f1(-q)},${f1(-q)}" fill="${WH}"/></g>`
      break
    }
    case 'dot':
      body = ring + `<g class="pup"><circle r="${f1(e.pupil * 0.75)}" fill="${WH}"/></g>`
      break
    case 'cry':
      body = ring + pupil() + `<path d="M${f1(s * R * 0.35)} ${f1(R * 1.05)} l${f1(-R * 0.3)} ${f1(R * 0.5)} l${f1(R * 0.3)} ${f1(R * 0.38)} l${f1(R * 0.3)} ${f1(-R * 0.38)} z" fill="${WH}"/>`
      break
    case 'wink':
      return s < 0 ? eyeSvg('open', e, s) : eyeSvg('happy', e, s)
    default:
      body = ring + pupil()
  }
  return `<g transform="translate(${e.x} ${e.y})">${body}</g>`
}

/** Рот: белые линии на чёрной нижней части лица. */
function mouthSvg(kind: string, M: Pack['MOUTH_GEO']): string {
  const u = M.u
  const mu = u * 1.7
  const st = (w = 1.05): string => `fill="none" stroke="${WH}" stroke-width="${w}" stroke-linejoin="miter" stroke-linecap="square"`
  const pl = (a: [number, number][], k = mu): string => `<polyline points="${pts(a, k)}" ${st()}/>`
  let body: string
  switch (kind) {
    case 'grin':
      body = `<polygon points="${pts([[-30, -14], [-20, -24], [-12, -12], [-2, -27], [7, -13], [17, -25], [27, -12], [6, 30], [-9, 30]], u)}" fill="${WH}"/>`
      break
    case 'open':
      body = `<polygon points="${pts([[-9, -8], [9, -8], [7, 9], [-7, 9]], mu)}" fill="${K}" ${st().replace('fill="none" ', '')}/>`
      break
    case 'cat':
      body = pl([[-16, -4], [-8, 4], [0, -2], [8, 4], [16, -4]])
      break
    case 'flat':
      body = pl([[-14, 0], [14, 0]])
      break
    case 'frown':
      body = pl([[-14, 6], [0, -4], [14, 6]])
      break
    case 'smug':
      body = pl([[-14, 2], [6, 4], [16, -6]])
      break
    case 'wavy':
      body = pl([[-18, 0], [-12, -4], [-6, 2], [0, -4], [6, 2], [12, -4], [18, 0]])
      break
    case 'tongue':
      body = `<polyline points="${pts(M.zig as unknown as [number, number][])}" ${st()}/><polygon points="${pts([[2, 0], [12, -1], [8, 12]], mu)}" fill="${CR}"/>`
      break
    case 'teeth':
      body = `<rect x="${f1(-15 * mu)}" y="${f1(-6 * mu)}" width="${f1(30 * mu)}" height="${f1(12 * mu)}" fill="${WH}"/><path d="M${f1(-5 * mu)} ${f1(-6 * mu)} V${f1(6 * mu)} M${f1(5 * mu)} ${f1(-6 * mu)} V${f1(6 * mu)} M${f1(-15 * mu)} 0 H${f1(15 * mu)}" stroke="${K}" stroke-width="0.7"/>`
      break
    case 'o':
      body = `<polygon points="${pts([[0, -7], [7, 0], [0, 7], [-7, 0]], mu)}" fill="${K}" ${st().replace('fill="none" ', '')}/>`
      break
    case 'yawn':
      body = `<polygon points="${pts([[-10, -12], [10, -12], [13, 15], [-13, 15]], mu)}" fill="${K}" ${st().replace('fill="none" ', '')}/><polygon points="${pts([[-8, 9], [8, 9], [10, 13], [-10, 13]], mu)}" fill="${CR}"/>`
      break
    default: // smile — фирменный зигзаг
      body = `<polyline points="${pts(M.zig as unknown as [number, number][])}" ${st()}/>`
  }
  return `<g transform="translate(${M.x} ${M.y})">${body}</g>`
}

function blushSvg(EYE_GEO: readonly EyeGeo[]): string {
  let d = ''
  for (const e of EYE_GEO) {
    const y = e.y + e.ring * 1.55
    for (let i = -1; i <= 1; i++) {
      const x = e.x + i * e.ring * 0.55
      d += `M${f1(x - 0.8)} ${f1(y + 1.2)} l1.6 -2.6 `
    }
  }
  return `<path d="${d}" stroke="${CR}" stroke-width="1"/>`
}

/** слои копны: [размах, скорость догона, фаза «дыхания»] — задний тяжелее и медленнее, крыло легче */
const HAIR_DYN: [number, number, number][] = [
  [1.25, 0.2, 0],
  [0.95, 0.3, 1.9],
  [0.7, 0.45, 3.7]
]
/** копна одним куском (прежняя моделька) */
const HAIR_ONE: [number, number, number] = [1, 0.5, 0]
/** яркость блёстки по оставшимся кадрам жизни */
const SPARK_A = ['0', '0.35', '0.8', '1', '0.55']

function norm(x: number, y: number): [number, number] {
  const d = Math.hypot(x, y)
  return [x / d, y / d]
}

