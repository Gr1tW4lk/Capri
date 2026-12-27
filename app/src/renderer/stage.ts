// Большие сцены: Капри выходит из «человечка» в крупный формат — но не мешает работать.
//   bigsit   — она крупно сидит в углу экрана (присед «паучком», сидя откинувшись или лёжа), без фона, с диалоговым окном
//   facewin  — открывается окно «capri.exe», в нём её лицо на всё окно (следит за курсором, обижается на ✕)
//   edgepeek — огромная голова выглядывает из-за края экрана и прячется, если подвести курсор
//   tear     — экран трескается, разлом раскрывается, а внутри — её глаз
//   manga    — страница манги на весь экран (только вручную: она закрывает экран)
// Фона нет: сквозь её тело клики проходят, мышь ловят только голова и диалоговое окно.
// Лицо — из общей системы эмоций (character/emotion.ts): эмоция меняется по делу, рот двигается при речи.
import { dressGopnik } from './character/costume'
import { Player } from './character/anims'
import { FACES, glitterTile, type Face } from './character/design'
import { EMO_LABEL, type Emotion } from './character/emotion'
import { Rig, type Pose } from './character/rig'

const NS = 'http://www.w3.org/2000/svg'
const K = '#000000'
const CR = '#FF0846'
const GR = '#00FA6B'
const VI = '#C536CA'
const BL = '#066BE5'
const WH = '#FCFCFC'
const GLITCH = '#%&@$*?!<>/\\_|01'

const rnd = (a: number, b: number): number => a + Math.random() * (b - a)
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)]
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v))
const f1 = (v: number): string => v.toFixed(1)
type Pt = [number, number]
const ptsStr = (p: Pt[]): string => p.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' ')
const cssPoly = (p: Pt[]): string => `polygon(${p.map(([x, y]) => `${f1(x)}px ${f1(y)}px`).join(',')})`

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  parent?.appendChild(e)
  return e
}
function div(cls: string, parent?: Element, text = ''): HTMLDivElement {
  const e = document.createElement('div')
  e.className = cls
  if (text) e.textContent = text
  parent?.appendChild(e)
  return e
}
const inRect = (p: { x: number; y: number }, r: DOMRect, pad = 0): boolean => p.x >= r.left - pad && p.x <= r.right + pad && p.y >= r.top - pad && p.y <= r.bottom + pad

export type SceneKind = 'bigsit' | 'facewin' | 'edgepeek' | 'tear' | 'manga'
export const SCENES: SceneKind[] = ['bigsit', 'facewin', 'edgepeek', 'tear', 'manga']
/** реплика: текст и эмоция, с которой сказано */
export type Line = { t: string; e?: string }
export type SceneOpts = {
  /** что сказать (по очереди) */
  lines?: Line[]
  /** один текст (для манги и окна) */
  text?: string
  /** поза: для bigsit — crouch | hug | lie, для манги — имя клипа */
  pose?: string
  /** костюм на время сцены: 'gopnik' — олимпийка, кепка, бутылка (для приседа на кортах); 'none' — без костюма */
  costume?: string
  /** где сейчас «человечек» (экранные px) — сцена выбирает сторону */
  x?: number
  y?: number
}

// ---------------------------------------------------------------- свои реплики
const SIT_LINES: Record<string, Line[][]> = {
  calm: [
    [{ t: 'Решила посидеть поближе. Не против?', e: 'playful' }, { t: 'Я тихо. Работай, я просто рядом.', e: 'content' }],
    [{ t: 'Отсюда отлично видно, чем ты занят.', e: 'smug' }, { t: 'Не бойся, никому не скажу.', e: 'playful' }],
    [{ t: 'Знаешь, с тобой тут уютно.', e: 'content' }],
    [{ t: 'Посижу немного. У тебя тут красивые окна.', e: 'neutral' }]
  ],
  bored: [[{ t: 'Скучно-о… Ты там долго ещё?', e: 'bored' }, { t: 'Ладно, подожду. Но недолго!', e: 'playful' }]],
  grumpy: [[{ t: 'Я всё ещё дуюсь, если что.', e: 'grumpy' }, { t: 'Но могу передумать. Может быть.', e: 'smug' }]],
  sleepy: [[{ t: 'Мм… посижу тут. Глаза сами закрываются…', e: 'sleepy' }]],
  sad: [[{ t: 'Можно я просто посижу рядом?', e: 'sad' }]]
}
/** на кортах, в олимпийке: дворовые реплики (свои, безобидные) */
const GOP_LINES: Line[][] = [
  [{ t: 'Слышь, носитель. Семки есть?', e: 'smug' }, { t: 'А если найду?', e: 'playful' }],
  [{ t: 'Чё, работаешь? Ну работай, работай.', e: 'smug' }, { t: 'Я тут на кортах посижу. Район держу.', e: 'content' }],
  [{ t: 'Это мой двор. В смысле — рабочий стол.', e: 'smug' }, { t: 'Курсор тут не паркуй.', e: 'playful' }],
  [{ t: 'В бутылке лимонад, если что.', e: 'playful' }, { t: 'Мне другое нельзя: я из пикселей.', e: 'content' }],
  [{ t: 'Позвонить есть? Шучу. У меня весь интернет в кармане.', e: 'smug' }],
  [{ t: 'Чётко сидим. Ты за компом, я на кортах.', e: 'content' }, { t: 'Каждому своё, братишка.', e: 'playful' }]
]
function sitLines(key: string): Line[] {
  const g = key === 'bored' ? 'bored' : key === 'grumpy' || key === 'angry' ? 'grumpy' : key === 'sleepy' ? 'sleepy' : key === 'sad' ? 'sad' : 'calm'
  return pick(SIT_LINES[g])
}
const HEAD_POKE: Line[] = [
  { t: 'Эй! Это голова, а не кнопка.', e: 'surprised' },
  { t: 'Хи-хи. Щекотно.', e: 'shy' },
  { t: 'Гладить можно. Тыкать — нет.', e: 'smug' }
]
const FACEWIN: Line[] = [
  { t: 'Тук-тук. Это я, в твоём окне.', e: 'playful' },
  { t: 'Привет крупным планом!', e: 'happy' },
  { t: 'Окно моё. Правила мои.', e: 'smug' },
  { t: 'Не пугайся, я просто посмотреть.', e: 'content' }
]
const PEEK: Line[] = [{ t: 'ку-ку', e: 'playful' }, { t: 'я тут', e: 'content' }, { t: 'вижу тебя', e: 'smug' }, { t: 'тсс…', e: 'playful' }]
const MANGA: { text: string; pose: string }[] = [
  { text: 'ДАВАЙ\nИГРАТЬ!', pose: 'cheer' },
  { text: 'НЕ\nСКУЧАЙ!', pose: 'peace' },
  { text: 'ЭТО\nЯ!', pose: 'handsHips' }
]

// ---------------------------------------------------------------- кукла: та же героиня в HD
type PuppetOpts = { clip?: string; pose?: Pose; grounded?: boolean; fit?: string; emotion?: Emotion | null; fixed?: string | Face; breathe?: boolean }

export class Puppet {
  readonly rig = new Rig({ hd: true })
  readonly player = new Player()
  readonly svg: SVGSVGElement
  /** куда смотреть (экранные px) */
  lookAt: Pt | null = null
  /** поворачивать голову к курсору (а не только глаза) */
  headFollow = false
  /** добавка к позе */
  extra: Record<string, number> = {}
  /** жесты кистей поверх позы (например, кулак с бутылкой) */
  hands: [string, string] | null = null
  /** постоянное лицо (кадр комикса); иначе — из системы эмоций */
  fixed: string | Face | null
  private emotion: Emotion | null
  private pose: Pose | null
  private grounded: boolean
  private frame = 0
  private blinkAt = rnd(15, 40)
  private blinkLeft = 0
  private lastEmo = ''
  private headOff = 0

  constructor(parent: Element, viewBox: string, o: PuppetOpts = {}) {
    this.svg = this.rig.svg
    this.svg.setAttribute('class', 'stage-rig')
    this.svg.setAttribute('viewBox', viewBox)
    this.svg.setAttribute('preserveAspectRatio', o.fit ?? 'xMidYMid meet')
    parent.appendChild(this.svg)
    this.emotion = o.emotion ?? null
    this.fixed = o.fixed ?? null
    this.pose = o.pose ?? null
    this.grounded = o.grounded ?? true
    this.breathe = !!o.breathe
    this.player.play(o.clip ?? 'stand', true)
    this.step12()
  }
  private breathe: boolean

  place(x: number, y: number, w: number, h: number): void {
    const s = this.svg.style
    s.left = `${f1(x)}px`
    s.top = `${f1(y)}px`
    s.width = `${f1(w)}px`
    s.height = `${f1(h)}px`
  }

  /** точка тела → экран */
  screen(bx: number, by: number): Pt {
    const [vx, vy] = this.rig.toView(bx, by)
    const m = this.svg.getScreenCTM()
    if (!m) return [0, 0]
    const p = new DOMPoint(vx, vy).matrixTransform(m)
    return [p.x, p.y]
  }

  step12(): void {
    this.frame++
    let pose: Pose
    let grounded = this.grounded
    let hands: [string, string] = ['open', 'open']
    if (this.pose) {
      pose = { ...this.pose }
    } else {
      const st = this.player.step()
      if (this.player.done) this.player.play(this.player.name, true)
      pose = { ...st.pose }
      grounded = st.grounded
      hands = st.hands ?? hands
    }
    if (this.breathe) {
      const b = Math.sin(this.frame / 10)
      pose.t = (pose.t ?? 0) + b * 1.3
      pose.y = (pose.y ?? 0) + Math.round(b * 1.2)
    }
    for (const [k, v] of Object.entries(this.extra)) (pose as Record<string, number>)[k] = ((pose as Record<string, number>)[k] ?? 0) + v
    // голова плавно поворачивается к курсору (немного — только наклон)
    if (this.headFollow && this.lookAt) {
      const m = this.svg.getScreenCTM()
      if (m) {
        const p = new DOMPoint(this.lookAt[0], this.lookAt[1]).matrixTransform(m.inverse())
        const [hx, hy] = this.rig.toView(...this.rig.headPoint(0, -22))
        const want = clamp((p.y - hy) / 26, -9, 8) * (Math.sign(p.x - hx) === this.rig.facing ? 1 : 0.4)
        this.headOff += (want - this.headOff) * 0.25
      }
      pose.h = (pose.h ?? 0) + this.headOff
    }
    this.rig.applyPose(pose, grounded)
    let face: Face
    if (this.fixed) face = typeof this.fixed === 'string' ? FACES[this.fixed] ?? FACES.neutral : this.fixed
    else if (this.emotion) {
      face = this.emotion.render(this.frame)
      if (this.emotion.key !== this.lastEmo) {
        this.lastEmo = this.emotion.key
        this.blinkLeft = Math.max(this.blinkLeft, 1)
      }
    } else face = FACES.neutral
    this.rig.setFace(face)
    this.rig.setHands(...(this.hands ?? hands))
    if (--this.blinkAt <= 0) {
      this.blinkLeft = 2
      this.blinkAt = rnd(26, 64)
    }
    this.rig.blink = this.blinkLeft-- > 0
    if (this.lookAt) {
      const m = this.svg.getScreenCTM()
      if (m) {
        const p = new DOMPoint(this.lookAt[0], this.lookAt[1]).matrixTransform(m.inverse())
        const [ex, ey] = this.rig.toView(...this.rig.headPoint(0, -22))
        const f = this.rig.facing
        this.rig.look = [clamp((p.x - ex) / 30, -1, 1) * 4.5 * f, clamp((p.y - ey) / 30, -1, 1) * 3.5]
      }
    } else this.rig.look = [0, 0]
    this.rig.renderStep()
  }

  step24(): void {
    this.rig.simulate(1 / 24, [0, 0])
    this.rig.renderChains()
  }

  destroy(): void {
    this.svg.remove()
  }
}

// ---------------------------------------------------------------- печать текста
class Typer {
  private i = 0
  private acc = 0
  done = false
  constructor(private el: HTMLElement, private text: string, private cps = 30) {}
  get length(): number {
    return this.text.length
  }
  finish(): void {
    this.i = this.text.length
    this.el.textContent = this.text
    this.done = true
  }
  update(dt: number): void {
    if (this.done) return
    this.acc += dt * this.cps
    while (this.acc >= 1 && this.i < this.text.length) {
      this.i++
      this.acc -= 1
    }
    this.el.textContent = this.text.slice(0, this.i)
    if (this.i < this.text.length) {
      const s = document.createElement('span')
      s.className = 'glitch-char'
      s.textContent = GLITCH[Math.floor(Math.random() * GLITCH.length)]
      this.el.append(s)
    } else this.done = true
  }
}

// ---------------------------------------------------------------- диалоговое окно в её стиле
// Чёрная карточка со срезанным углом, малиновая черта слева, жёсткая фиолетовая тень со сдвигом (как её обводка),
// имя зелёным, тег эмоции приглушённо, текст печатается с «битыми» символами. Клик — дочитать / дальше.
class Dialog {
  readonly el: HTMLDivElement
  private card: HTMLDivElement
  private emoEl: HTMLSpanElement
  private textEl: HTMLDivElement
  private typer: Typer | null = null
  private queue: Line[] = []
  private readUntil = 0
  private now = 0
  started = false
  finished = false

  constructor(parent: Element, private emotion: Emotion | null, kind: 'big' | 'small' | 'inwin' = 'big') {
    this.el = div(`dlg dlg-${kind}`, parent)
    this.el.dataset.hit = '1'
    this.card = div('dlg-card', this.el)
    const name = div('dlg-name', this.card, 'Капри')
    this.emoEl = document.createElement('span')
    this.emoEl.className = 'dlg-emo'
    name.appendChild(this.emoEl)
    this.textEl = div('dlg-text', this.card)
    div('dlg-next', this.card)
    div('dlg-tail', this.el)
    this.el.style.visibility = 'hidden'
  }

  say(lines: Line[]): void {
    this.queue = [...lines]
    this.started = true
    this.finished = false
    this.next()
  }

  private next(): boolean {
    const l = this.queue.shift()
    if (!l) return false
    if (l.e) this.emotion?.feel(l.e, 0.76, 1.6 + l.t.length * 0.05)
    this.emoEl.textContent = EMO_LABEL[l.e ?? this.emotion?.key ?? ''] ?? ''
    this.typer = new Typer(this.textEl, l.t, 32)
    this.readUntil = Infinity
    this.el.style.visibility = ''
    return true
  }

  update(dt: number, cursor: { x: number; y: number }): void {
    this.now += dt
    const ty = this.typer
    if (!ty) return
    if (!ty.done) {
      ty.update(dt)
      this.emotion?.speak(0.12)
      if (ty.done) this.readUntil = this.now + 1.4 + ty.length * 0.045
    } else if (inRect(cursor, this.card.getBoundingClientRect(), 6)) this.readUntil = Math.max(this.readUntil, this.now + 0.6)
    this.el.classList.toggle('more', ty.done && this.queue.length > 0)
    if (ty.done && this.now >= this.readUntil && !this.next()) {
      this.typer = null
      this.finished = true
    }
  }

  click(): void {
    const ty = this.typer
    if (!ty) return
    if (!ty.done) {
      ty.finish()
      this.readUntil = this.now + 0.9 + ty.length * 0.03
    } else this.readUntil = this.now
  }

  hide(): void {
    this.el.style.visibility = 'hidden'
  }

  /** рядом с точкой (голова): dir — с какой стороны от неё (к центру экрана) */
  place(anchor: Pt, dir: 1 | -1, W: number, H: number, gap: number): void {
    const w = this.el.offsetWidth
    const h = this.el.offsetHeight
    let x = dir > 0 ? anchor[0] + gap : anchor[0] - gap - w
    let y = anchor[1] - h - gap * 0.35
    x = clamp(x, 14, W - w - 14)
    y = clamp(y, 14, H - h - 14)
    this.el.style.left = `${f1(x)}px`
    this.el.style.top = `${f1(y)}px`
    this.el.classList.toggle('tail-l', dir > 0)
    this.el.classList.toggle('tail-r', dir < 0)
  }
}

type Shard = { el: SVGPolygonElement; x: number; y: number; vx: number; vy: number; r: number; vr: number; life: number; max: number }
function shards(layer: SVGElement, box: [number, number, number, number], n: number, colors: string[], from: Pt | null, speed = 900, size = 60): Shard[] {
  const out: Shard[] = []
  const [x0, y0, x1, y1] = box
  for (let i = 0; i < n; i++) {
    const x = rnd(x0, x1)
    const y = rnd(y0, y1)
    const s = rnd(size * 0.3, size)
    const pts: Pt[] = [[rnd(-s, s * 0.2), rnd(-s, -s * 0.2)], [rnd(s * 0.2, s), rnd(-s * 0.4, s * 0.4)], [rnd(-s * 0.4, s * 0.4), rnd(s * 0.2, s)]]
    const el = svg('polygon', { points: ptsStr(pts), fill: pick(colors) }, layer)
    let vx: number
    let vy: number
    if (from) {
      const a = Math.atan2(y - from[1], x - from[0])
      const v = rnd(0.4, 1) * speed
      vx = Math.cos(a) * v
      vy = Math.sin(a) * v - rnd(0, speed * 0.3)
    } else {
      vx = rnd(-speed, speed) * 0.5
      vy = rnd(-speed * 0.6, speed * 0.2)
    }
    out.push({ el, x, y, vx, vy, r: rnd(0, 360), vr: rnd(-600, 600), life: 0, max: rnd(0.45, 0.8) })
  }
  return out
}
function stepShards(arr: Shard[], dt: number, g = 1600): void {
  for (const s of arr) {
    s.life += dt
    s.vy += g * dt
    s.x += s.vx * dt
    s.y += s.vy * dt
    s.r += s.vr * dt
    s.el.setAttribute('transform', `translate(${f1(s.x)} ${f1(s.y)}) rotate(${f1(s.r)})`)
    s.el.setAttribute('opacity', clamp(1 - s.life / s.max, 0, 1).toFixed(2))
  }
}

let patId = 0
/** узор блёсток для заливок сцен */
function glitterPattern(defs: SVGDefsElement, scale = 2): string {
  const id = `stglit${patId++}`
  const tile = glitterTile(64)
  const p = svg('pattern', { id, width: 64 * scale, height: 64 * scale, patternUnits: 'userSpaceOnUse' }, defs)
  const g = svg('g', { transform: `scale(${scale})` }, p)
  g.innerHTML = tile.a + tile.b
  return `url(#${id})`
}

// ---------------------------------------------------------------- база сцены
type Ctx = { W: number; H: number; floor: number; cursor: () => { x: number; y: number }; root: HTMLDivElement; emotion: Emotion }

abstract class Scene {
  t = 0
  done = false
  /** куда вернуть «человечка» после сцены (экранный x), если сцена «уводит» её */
  exitX: number | null = null
  protected els: Element[] = []
  protected puppets: Puppet[] = []
  protected frame = 0
  constructor(protected ctx: Ctx, protected o: SceneOpts) {}
  abstract update(dt: number): void
  step12(): void {
    this.frame++
    for (const p of this.puppets) p.step12()
  }
  step24(): void {
    for (const p of this.puppets) p.step24()
  }
  /** клик по живой части: what = 'close' | 'hit' */
  click(_what: string, _target: Element): void {}
  dragTo(_x: number, _y: number): void {}
  destroy(): void {
    for (const p of this.puppets) p.destroy()
    for (const e of this.els) e.remove()
  }
  protected layer(cls = 'st-layer'): SVGSVGElement {
    const s = svg('svg', { class: cls, width: this.ctx.W, height: this.ctx.H, viewBox: `0 0 ${this.ctx.W} ${this.ctx.H}` })
    this.ctx.root.appendChild(s)
    this.els.push(s)
    return s
  }
  protected box(cls: string, parent: Element = this.ctx.root): HTMLDivElement {
    const d = div(cls, parent)
    if (parent === this.ctx.root) this.els.push(d)
    return d
  }
}

// ================================================================ 1. КРУПНО: СИДИТ В УГЛУ ЭКРАНА
// Как в сериях: она большая, но без всякого фона — просто сидит в углу, смотрит на курсор и говорит.
type SitPose = { pose?: Pose; clip?: string; grounded: boolean }
/** Крупно — на полэкрана: тело (без волос) занимает SIT_H высоты экрана или SIT_W ширины — что раньше упрётся. */
const SIT_H = 0.56
const SIT_W = 0.5
// Позы читаются анфас (все её детали нарисованы спереди): широкий присед «паучком», сидит откинувшись, лежит на животе.
const SIT_POSES: Record<string, SitPose> = {
  squat: { pose: { thl: 105, shl: -88, thr: -105, shr: 88, t: 4, h: 8, ual: 58, fal: -58, uar: -58, far: 58 }, grounded: true },
  sit: { pose: { y: 150, thl: -150, shl: 150, thr: -84, shr: 0, ftr: -12, ual: 35, fal: 4, uar: -100, far: 72, t: -12, h: 6 }, grounded: false },
  lie: { clip: 'lie', grounded: false }
}

class BigSit extends Scene {
  private puppet: Puppet
  private dlg: Dialog
  private hit: HTMLDivElement
  private side: 1 | -1
  private s = 1
  private phase: 'in' | 'talk' | 'out' = 'in'
  private outT = 0
  private lines: Line[]
  private pokes = 0
  private gopnik = false
  private undress: (() => void) | null = null

  constructor(ctx: Ctx, o: SceneOpts) {
    super(ctx, o)
    this.side = o.x !== undefined && o.x < ctx.W / 2 ? -1 : 1
    const key = o.pose && SIT_POSES[o.pose] ? o.pose : ctx.emotion.key === 'sleepy' ? pick(['lie', 'sit']) : pick(['squat', 'squat', 'sit', 'lie'])
    const v = SIT_POSES[key]
    this.puppet = new Puppet(ctx.root, '-170 -300 340 500', { clip: v.clip, pose: v.pose, grounded: v.grounded, emotion: ctx.emotion, breathe: !v.clip })
    this.puppet.rig.facing = this.side > 0 ? -1 : 1 // лицом к центру экрана
    this.puppet.headFollow = true
    // на кортах — всегда в костюме гопника (при появлении, под музыку, по событиям — тоже); костюм можно только запретить явно
    this.gopnik = o.costume === 'gopnik' || (key === 'squat' && o.costume !== 'none')
    if (this.gopnik) {
      this.undress = dressGopnik(this.puppet.rig)
      this.puppet.hands = ['open', 'fist']
    }
    this.puppets.push(this.puppet)
    this.layout()
    this.puppet.rig.dissolve(1, this.side)
    this.hit = this.box('st-hit')
    this.hit.dataset.hit = '1'
    this.dlg = new Dialog(ctx.root, ctx.emotion, 'big')
    this.els.push(this.dlg.el)
    this.lines = o.lines ?? (o.text ? [{ t: o.text }] : this.gopnik ? pick(GOP_LINES) : sitLines(ctx.emotion.key))
  }

  /** Масштаб и место — по точкам скелета (рамки картинок у повёрнутых частей больше видимого, а волосы не считаем):
   *  поза целиком в экране, прижата к углу, «пол» — над панелью задач. */
  private layout(): void {
    const { W, H, floor } = this.ctx
    this.puppet.place(0, 0, 340, 500)
    const pts = this.puppet.rig.skeletonPoints()
    const xs = pts.map((p) => p[0])
    const minX = Math.min(...xs)
    const maxX = Math.max(...xs)
    const top = Math.min(...pts.map((p) => p[1]))
    const ground = Math.max(...pts.map((p) => p[1])) // самая нижняя точка позы стоит на «полу»
    const s = Math.min((H * SIT_H) / Math.max(40, ground - top), (W * SIT_W) / Math.max(40, maxX - minX))
    // у новой модельки копна уходит назад (к краю экрана, раз она лицом к центру) — оставляем ей место, чтобы не резалась
    const margin = 0.02 * W + (this.puppet.rig.model === 'fable' ? 44 * s : 0)
    const left = this.side > 0 ? W - margin - (maxX + 170) * s : margin - (minX + 170) * s
    this.puppet.place(left, floor - (ground + 300) * s, 340 * s, 500 * s)
    this.s = s
  }

  update(dt: number): void {
    this.t += dt
    const c = this.ctx.cursor()
    this.puppet.lookAt = [c.x, c.y]
    const head = this.puppet.screen(...this.puppet.rig.headPoint(0, -30))
    const R = 30 * this.s
    const hs = this.hit.style
    hs.left = `${f1(head[0] - R)}px`
    hs.top = `${f1(head[1] - R)}px`
    hs.width = hs.height = `${f1(R * 2)}px`
    hs.display = this.phase === 'talk' ? '' : 'none'
    this.dlg.place(head, -this.side as 1 | -1, this.ctx.W, this.ctx.H, R * 1.15)
    if (this.phase === 'in' && this.t > 0.45) {
      this.phase = 'talk'
      this.dlg.say(this.lines)
    }
    this.dlg.update(dt, c)
    if (this.phase === 'talk' && (this.dlg.finished || this.t > 30)) {
      this.phase = 'out'
      this.outT = this.t
      this.dlg.hide()
    }
    if (this.phase === 'out' && this.t - this.outT > 0.5) this.done = true
  }

  step12(): void {
    // в костюме: кисть с бутылкой чуть покачивается, голова — вальяжно набок
    if (this.gopnik) this.puppet.extra = { har: Math.sin(this.t * 2.2) * 7, h: Math.sin(this.t * 0.9) * 2.5 - 3 }
    super.step12()
    // сборка и распад полосами, «на двойках»
    if (this.phase === 'in') this.puppet.rig.dissolve(clamp(1 - this.t / 0.42, 0, 1), this.side)
    else if (this.phase === 'out') this.puppet.rig.dissolve(clamp((this.t - this.outT) / 0.4, 0, 1), this.side)
    else this.puppet.rig.dissolve(0, this.side)
  }

  click(_what: string, target: Element): void {
    if (this.phase !== 'talk') return
    if (target.closest('.dlg')) return this.dlg.click()
    this.pokes++
    const l: Line = this.pokes > 2 ? { t: 'Всё, ухожу. Ты невыносим!', e: 'grumpy' } : pick(HEAD_POKE)
    this.dlg.say([l])
  }
}

// ================================================================ 2. ОКНО С ЛИЦОМ
class FaceWin extends Scene {
  private win: HTMLDivElement
  private bodyEl: HTMLDivElement
  private puppet: Puppet
  private dlg: Dialog
  private lines: Line[]
  private x: number
  private y: number
  private w: number
  private h: number
  private closing = -1
  private shake = 0
  private out: Shard[] = []
  private outLayer: SVGSVGElement

  constructor(ctx: Ctx, o: SceneOpts) {
    super(ctx, o)
    const { W, H } = ctx
    this.w = clamp(W * 0.3, 400, 660)
    this.h = this.w * 0.68 + 34
    const ax = o.x ?? W / 2
    const ay = o.y ?? H * 0.6
    this.x = clamp(ax - this.w / 2, 24, W - this.w - 40)
    this.y = clamp(ay - this.h - 120, 24, H - this.h - 60)
    this.outLayer = this.layer()
    this.win = this.box('fw')
    this.win.dataset.hit = '1'
    const bar = div('fw-bar', this.win)
    bar.dataset.drag = '1'
    div('fw-dot', bar)
    div('fw-title', bar, 'capri.exe')
    div('fw-sub', bar, 'не закрывай')
    const btns = div('fw-btns', bar)
    div('fw-b fw-min', btns)
    div('fw-b fw-max', btns)
    const x = div('fw-b fw-x', btns)
    x.dataset.close = '1'
    this.bodyEl = div('fw-body', this.win)
    this.puppet = new Puppet(this.bodyEl, '-46 -113 92 66', { clip: 'stand', fit: 'xMidYMin slice', emotion: ctx.emotion })
    this.puppet.svg.style.inset = '0'
    this.puppet.svg.style.width = '100%'
    this.puppet.svg.style.height = '100%'
    this.puppets.push(this.puppet)
    div('fw-scan', this.bodyEl)
    this.dlg = new Dialog(this.bodyEl, ctx.emotion, 'inwin')
    this.lines = o.lines ?? (o.text ? [{ t: o.text, e: 'playful' }] : [pick(FACEWIN)])
    ctx.emotion.feel('surprised', 0.8, 0.9) // окно открылось — её застали врасплох
    this.apply(0)
  }

  private apply(i: number): void {
    const s = this.win.style
    s.left = `${f1(this.x)}px`
    s.top = `${f1(this.y)}px`
    s.width = `${f1(this.w)}px`
    s.height = `${f1(this.h)}px`
    let sc: Pt = [1, 1]
    if (this.closing < 0) sc = ([[0.6, 0.01], [1, 0.04], [1, 0.5], [1.02, 1.04], [1, 1]] as Pt[])[Math.min(i, 4)]
    else {
      const j = Math.floor((this.t - this.closing) * 12)
      sc = ([[1.02, 0.6], [1, 0.05], [0.25, 0.03], [0.01, 0.01]] as Pt[])[Math.min(j, 3)]
    }
    const jx = this.shake > 0 ? rnd(-8, 8) : 0
    s.transform = `translate(${f1(jx)}px, 0) scale(${sc[0]}, ${sc[1]})`
    this.win.classList.toggle('rgb', i === 2 || i === 3 || this.shake > 0)
  }

  update(dt: number): void {
    this.t += dt
    const c = this.ctx.cursor()
    this.puppet.lookAt = [c.x, c.y]
    this.shake = Math.max(0, this.shake - dt)
    if (this.closing < 0) {
      if (this.t > 0.9 && !this.dlg.started) this.dlg.say(this.lines)
      this.dlg.update(dt, c)
      // пока курсор над окном — не уходит
      const over = inRect(c, this.win.getBoundingClientRect())
      if ((this.dlg.finished && !over) || this.t > 24) this.close()
    } else {
      stepShards(this.out, dt)
      if (this.t - this.closing > 0.75) this.done = true
    }
  }

  private close(): void {
    if (this.closing >= 0) return
    this.closing = this.t
    this.dlg.hide()
    const cx = this.x + this.w / 2
    const cy = this.y + this.h / 2
    this.out = shards(this.outLayer, [cx - 40, cy - 6, cx + 40, cy + 6], 14, [CR, VI, GR, WH], [cx, cy], 700, 24)
  }

  step12(): void {
    super.step12()
    this.puppet.extra = { h: Math.sin(this.frame / 11) * 2.5 }
    this.apply(this.frame - 1)
    if (this.closing >= 0 && this.t - this.closing > 0.34) this.win.style.visibility = 'hidden'
  }

  click(what: string, target: Element): void {
    if (this.closing >= 0) return
    if (what === 'close') {
      this.shake = 0.5
      this.dlg.say([{ t: 'Эй! Не закрывай меня!', e: 'angry' }, { t: '…ладно. Пока.', e: 'sad' }])
    } else if (target.closest('.dlg')) this.dlg.click()
    else this.dlg.say([pick([{ t: 'Ай! Это вообще-то мой глаз.', e: 'surprised' }, { t: 'Хи-хи, щекотно.', e: 'shy' }, { t: 'Тыкать в лицо — невежливо.', e: 'grumpy' }])])
  }

  dragTo(x: number, y: number): void {
    this.x = clamp(x, -this.w * 0.5, this.ctx.W - this.w * 0.5)
    this.y = clamp(y, 0, this.ctx.H - 40)
  }

  get pos(): Pt {
    return [this.x, this.y]
  }
}

// ================================================================ 3. ИЗ-ЗА КРАЯ ЭКРАНА
class EdgePeek extends Scene {
  private wrap: HTMLDivElement
  private inner: HTMLDivElement
  private hit: HTMLDivElement
  private dlg: Dialog
  private puppet: Puppet
  private edge: 'bottom' | 'left' | 'right' = 'bottom'
  private ax = 0
  private ay = 0
  private w: number
  private h: number
  private rise = 0
  private target = 0.8
  private base = 0.8
  private hides = 0
  private hiddenAt = -1
  private leaving = -1
  private tilt = 0

  constructor(ctx: Ctx, o: SceneOpts) {
    super(ctx, o)
    const { H } = ctx
    this.h = H * 0.66
    this.w = (this.h * 224) / 196
    this.wrap = this.box('st-abs')
    this.inner = div('st-abs', this.wrap)
    this.inner.style.inset = '0'
    this.puppet = new Puppet(this.inner, '-112 -228 224 196', { clip: 'stand', emotion: ctx.emotion })
    this.puppet.place(0, 0, this.w, this.h)
    this.puppets.push(this.puppet)
    this.hit = div('st-hit', this.inner)
    this.hit.dataset.hit = '1'
    this.dlg = new Dialog(ctx.root, ctx.emotion, 'small')
    this.els.push(this.dlg.el)
    this.spot(true)
  }

  /** край и место подальше от курсора */
  private spot(first: boolean): void {
    const { W, H } = this.ctx
    const c = this.ctx.cursor()
    const r = Math.random()
    this.edge = first ? (r < 0.6 ? 'bottom' : r < 0.8 ? 'left' : 'right') : pick(['bottom', 'left', 'right'] as const)
    if (this.edge === 'bottom') {
      let x = rnd(0.15, 0.85) * W
      for (let i = 0; i < 8 && Math.abs(x - c.x) < 0.28 * W; i++) x = rnd(0.15, 0.85) * W
      this.ax = x
      this.ay = H
      this.tilt = pick([-7, 6, -4])
    } else {
      this.ax = this.edge === 'left' ? 0 : W
      let y = rnd(0.3, 0.75) * H
      for (let i = 0; i < 8 && Math.abs(y - c.y) < 0.25 * H; i++) y = rnd(0.3, 0.75) * H
      this.ay = y
      this.tilt = this.edge === 'left' ? 72 : -72
    }
    const s = this.wrap.style
    s.left = `${f1(this.ax - this.w / 2)}px`
    s.top = `${f1(this.ay - this.h)}px`
    s.width = `${f1(this.w)}px`
    s.height = `${f1(this.h)}px`
    s.transformOrigin = '50% 100%'
    s.transform = `rotate(${this.tilt}deg)`
    const hs = this.hit.style
    hs.left = `${f1(this.w * 0.28)}px`
    hs.top = `${f1(this.h * 0.4)}px`
    hs.width = `${f1(this.w * 0.44)}px`
    hs.height = `${f1(this.h * 0.45)}px`
    this.rise = 0
    this.base = this.edge === 'bottom' ? 0.87 : 0.9
    this.target = this.base
    this.dlg.hide()
    this.dlg.started = false
  }

  private eye(): Pt {
    return this.puppet.screen(0, -86)
  }

  update(dt: number): void {
    this.t += dt
    const c = this.ctx.cursor()
    this.puppet.lookAt = [c.x, c.y]
    const [ex, ey] = this.eye()
    const near = Math.hypot(c.x - ex, c.y - ey) < this.ctx.H * 0.17
    if (near && this.target > 0.5 && this.leaving < 0 && this.rise > 0.5) this.duck()
    if (this.hiddenAt > 0 && this.t - this.hiddenAt > 0.8) {
      this.hiddenAt = -1
      if (this.hides < 2) this.spot(false)
      else this.leave()
    }
    if (this.leaving < 0 && this.t > 8) this.leave()
    if (this.rise > 0.6 && this.leaving < 0 && this.target > 0 && !this.dlg.started) {
      this.dlg.say([this.hides ? pick([{ t: 'не поймаешь', e: 'smug' }, { t: 'мимо!', e: 'playful' }]) : pick(PEEK)])
    }
    this.dlg.update(dt, c)
    if (this.leaving >= 0 && this.rise <= 0.01 && this.t - this.leaving > 0.4) this.done = true
    const dir: 1 | -1 = this.edge === 'right' ? -1 : this.edge === 'left' ? 1 : ex < this.ctx.W / 2 ? 1 : -1
    this.dlg.place([ex, ey], dir, this.ctx.W, this.ctx.H, this.ctx.H * 0.08)
  }

  private duck(): void {
    this.hides++
    this.target = 0
    this.hiddenAt = this.t
    this.dlg.hide()
    this.ctx.emotion.feel('shock', 0.9, 0.8)
  }

  private leave(): void {
    if (this.leaving >= 0) return
    this.leaving = this.t
    this.target = 0
    this.dlg.hide()
    this.ctx.emotion.feel({ eyes: 'wink', mouth: 'tongue' }, 0.8, 1)
    if (this.edge === 'bottom') this.exitX = this.ax
  }

  step12(): void {
    super.step12()
    const d = this.target - this.rise
    this.rise = Math.abs(d) < 0.02 ? this.target : this.rise + d * (this.target === 0 ? 0.6 : 0.45)
    if (this.target > 0 && this.rise > this.base - 0.05 && this.frame % 2 === 0) this.target = this.target === this.base ? this.base + 0.02 : this.base
    this.inner.style.transform = `translateY(${f1((1 - this.rise) * this.h)}px)`
    this.puppet.extra = { h: Math.sin(this.frame / 8) * 3 }
  }

  click(_what: string, target: Element): void {
    if (target.closest('.dlg')) return this.dlg.click()
    if (this.target > 0 && this.leaving < 0) this.duck()
  }
}

// ================================================================ 4. РАЗЛОМ С ГЛАЗОМ
class Tear extends Scene {
  private svgL: SVGSVGElement
  private crack: Pt[] = []
  private prof: number[] = []
  private crackLine: SVGPolylineElement
  private crackGlow: SVGPolylineElement
  private gapV: SVGPolygonElement
  private gapR: SVGPolygonElement
  private gapRg: SVGPolygonElement
  private gapK: SVGPolygonElement
  private gapG: SVGPolygonElement
  private eyeG: SVGGElement
  private lidClip: SVGEllipseElement
  private iris: SVGGElement
  private hitEl: SVGPolygonElement
  private maxW: number
  private open = 0
  private lid = 0
  private lidTarget = 1
  private ex = 0
  private ey = 0
  private r = 0
  private falling: Shard[] = []
  private closeAt = 7
  private blinkAt = 3.2

  constructor(ctx: Ctx, o: SceneOpts) {
    super(ctx, o)
    const { W, H } = ctx
    const c = ctx.cursor()
    let x = rnd(0.25, 0.75) * W
    for (let i = 0; i < 8 && Math.abs(x - c.x) < 0.2 * W; i++) x = rnd(0.25, 0.75) * W
    const y0 = H * rnd(0.1, 0.18)
    const y1 = H * rnd(0.82, 0.9)
    const N = 24
    let cx = x
    for (let i = 0; i < N; i++) {
      cx += rnd(-0.012, 0.012) * W
      cx = clamp(cx, x - 0.04 * W, x + 0.04 * W)
      this.crack.push([cx + (i % 2 ? 6 : -6), y0 + ((y1 - y0) * i) / (N - 1)])
      this.prof.push(Math.pow(Math.sin((Math.PI * i) / (N - 1)), 0.75) * rnd(0.85, 1.12))
    }
    this.prof[0] = this.prof[N - 1] = 0
    this.maxW = Math.min(0.075 * W, 0.15 * H)
    const mid = this.crack[Math.floor(N / 2)]
    this.ex = mid[0]
    this.ey = mid[1]
    this.r = this.maxW * 0.78

    this.svgL = this.layer()
    const defs = svg('defs', {}, this.svgL)
    const glit = glitterPattern(defs, 2)
    this.gapV = svg('polygon', { fill: VI }, this.svgL)
    this.gapR = svg('polygon', { fill: CR }, this.svgL)
    this.gapRg = svg('polygon', { fill: glit, opacity: 0.85 }, this.svgL)
    this.gapK = svg('polygon', { fill: '#030008' }, this.svgL)
    this.gapG = svg('polygon', { fill: glit, opacity: 0.25 }, this.svgL)
    const cpId = `tearlid${patId++}`
    const cp = svg('clipPath', { id: cpId }, defs)
    this.lidClip = svg('ellipse', { cx: 0, cy: 0, rx: this.r * 1.08, ry: 0 }, cp)
    this.eyeG = svg('g', { transform: `translate(${f1(this.ex)} ${f1(this.ey)})` }, this.svgL)
    const inner = svg('g', { 'clip-path': `url(#${cpId})` }, this.eyeG)
    svg('circle', { r: this.r, fill: GR }, inner)
    svg('circle', { r: this.r * 0.88, fill: K }, inner)
    this.iris = svg('g', {}, inner)
    svg('circle', { r: this.r * 0.58, fill: BL }, this.iris)
    svg('circle', { r: this.r * 0.32, fill: WH }, this.iris)
    svg('circle', { cx: -this.r * 0.22, cy: -this.r * 0.24, r: this.r * 0.08, fill: WH }, this.iris)
    // веки — зелёные дуги по краю разреза глаза
    svg('ellipse', { cx: 0, cy: 0, rx: this.r * 1.08, ry: 0, fill: 'none', stroke: GR, 'stroke-width': Math.max(3, this.r * 0.08), class: 'tear-lid' }, this.eyeG)
    this.crackGlow = svg('polyline', { fill: 'none', stroke: CR, 'stroke-width': 9, opacity: 0.6, 'stroke-linejoin': 'miter' }, this.svgL)
    this.crackLine = svg('polyline', { fill: 'none', stroke: WH, 'stroke-width': 3, 'stroke-linejoin': 'miter' }, this.svgL)
    this.hitEl = svg('polygon', { fill: 'transparent', 'data-hit': 1 }, this.svgL)
  }

  private gap(w: number, dx = 0, dy = 0): string {
    const L = this.crack.map(([x, y], i): Pt => [x - w * this.prof[i] + dx, y + dy])
    const R = this.crack.map(([x, y], i): Pt => [x + w * this.prof[i] + dx, y + dy]).reverse()
    return ptsStr([...L, ...R])
  }

  update(dt: number): void {
    this.t += dt
    const t = this.t
    const c = this.ctx.cursor()
    const dx = c.x - this.ex
    const dy = c.y - this.ey
    const d = Math.hypot(dx, dy) || 1
    const k = Math.min(1, d / 400) * this.r * 0.3
    this.iris.setAttribute('transform', `translate(${f1((dx / d) * k)} ${f1((dy / d) * k * 0.8)})`)
    if (t > this.blinkAt && t < this.blinkAt + 0.17) this.lidTarget = 0
    else if (t >= this.blinkAt + 0.17 && t < this.closeAt) {
      if (this.lidTarget === 0) this.blinkAt = t + rnd(2.2, 4)
      this.lidTarget = this.lidTarget === 0.35 ? 0.35 : 1
    }
    if (t >= this.closeAt) this.lidTarget = 0
    stepShards(this.falling, dt, 2200)
    if (t > this.closeAt + 1.1) this.done = true
  }

  step12(): void {
    super.step12()
    const t = this.t
    const N = this.crack.length
    // трещина рисуется
    const drawn = Math.min(N, Math.floor((t / 0.42) * N) + 1)
    const vis = this.crack.slice(0, drawn)
    const flick = t > this.closeAt + 0.55 ? (this.frame % 2 ? 0 : 1) * clamp(1 - (t - this.closeAt - 0.55) / 0.5, 0, 1) : 1
    this.crackLine.setAttribute('points', ptsStr(vis))
    this.crackGlow.setAttribute('points', ptsStr(vis))
    const vis2 = flick * clamp(1 - this.open * 1.6, 0, 1)
    this.crackLine.setAttribute('opacity', vis2.toFixed(2))
    this.crackGlow.setAttribute('opacity', (0.6 * vis2).toFixed(2))
    // разлом раскрывается / закрывается
    let tgt = 0
    if (t > 0.45 && t < this.closeAt + 0.25) tgt = 1
    this.open += (tgt - this.open) * (tgt > this.open ? 0.42 : 0.55)
    if (Math.abs(tgt - this.open) < 0.02) this.open = tgt
    const w = this.maxW * this.open
    this.gapV.setAttribute('points', this.gap(w * 1.16 + 6, 13, 10))
    this.gapR.setAttribute('points', this.gap(w * 1.16 + 6))
    this.gapRg.setAttribute('points', this.gap(w * 1.16 + 6))
    this.gapK.setAttribute('points', this.gap(w))
    this.gapG.setAttribute('points', this.gap(w))
    this.hitEl.setAttribute('points', this.gap(w))
    // глаз
    const lidT = this.open > 0.9 ? this.lidTarget : 0
    this.lid += (lidT - this.lid) * 0.55
    const ry = this.r * 1.08 * this.lid
    this.lidClip.setAttribute('ry', f1(ry))
    const lidLine = this.eyeG.querySelector('.tear-lid') as SVGEllipseElement
    lidLine.setAttribute('ry', f1(ry))
    lidLine.setAttribute('opacity', this.lid > 0.05 ? '1' : '0')
    // осыпаются осколки с краёв
    if (this.open > 0.3 && this.open < 0.97 && this.frame % 2 === 0) {
      const i = Math.floor(rnd(2, N - 2))
      const [x, y] = this.crack[i]
      const s = rnd(-1, 1) > 0 ? 1 : -1
      this.falling.push(...shards(this.svgL, [x + s * w * this.prof[i], y, x + s * w * this.prof[i] + 4, y + 4], 2, [CR, K, VI], null, 160, 14))
    }
  }

  click(): void {
    if (this.t < this.closeAt - 0.8) {
      this.lidTarget = 0.35
      this.closeAt = this.t + 0.9
    }
  }
}

// ================================================================ 5. СТРАНИЦА МАНГИ
type MPanel = { el: HTMLDivElement; poly: Pt[]; from: Pt; at: number; lines: SVGSVGElement; focus: Pt; lineColor: string }

class Manga extends Scene {
  private panels: MPanel[] = []
  private border: SVGSVGElement
  private text: HTMLDivElement
  private exitAt = 3.1
  private out: Shard[] = []
  private outLayer: SVGSVGElement

  constructor(ctx: Ctx, o: SceneOpts) {
    super(ctx, o)
    const { W, H } = ctx
    const m = o.text ? { text: o.text, pose: o.pose ?? 'cheer' } : pick(MANGA)
    const g = 18
    const xc = (y: number): number => 0.6 * W + (0.47 * W - 0.6 * W) * (y / H)
    const yA = 0.43 * H
    const yB = 0.49 * H
    const P1: Pt[] = [[0, 0], [xc(0) - g / 2, 0], [xc(yA) - g / 2, yA - g / 2], [0, yB - g / 2]]
    const P3: Pt[] = [[0, yB + g / 2], [xc(yA + g) - g / 2, yA + g / 2], [xc(H) - g / 2, H], [0, H]]
    const P2: Pt[] = [[xc(0) + g / 2, 0], [W, 0], [W, H], [xc(H) + g / 2, H]]
    this.outLayer = this.layer()
    const mk = (poly: Pt[], from: Pt, at: number, focus: Pt, lineColor: string): HTMLDivElement => {
      const el = this.box('manga-p')
      el.dataset.hit = '1'
      el.style.clipPath = cssPoly(poly)
      el.style.visibility = 'hidden'
      const lines = svg('svg', { class: 'st-layer', width: W, height: H, viewBox: `0 0 ${W} ${H}` }, el)
      this.panels.push({ el, poly, from, at, lines, focus, lineColor })
      return el
    }
    const bb = (p: Pt[]): [number, number, number, number] => {
      const xs = p.map((q) => q[0])
      const ys = p.map((q) => q[1])
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    }
    // 1: глаза крупно
    const b1 = bb(P1)
    const e1 = mk(P1, [-90, 0], 0, [(b1[0] + b1[2]) / 2, (b1[1] + b1[3]) / 2], WH)
    const p1 = new Puppet(e1, '-37 -101 74 30', { clip: 'stand', fit: 'xMidYMid slice', fixed: 'wide' })
    p1.place(b1[0], b1[1], b1[2] - b1[0], b1[3] - b1[1])
    // 2: она целиком
    const b2 = bb(P2)
    const e2 = mk(P2, [110, 0], 0.42, [(b2[0] + b2[2]) / 2, H * 0.4], CR)
    const p2 = new Puppet(e2, '-125 -236 250 404', { clip: m.pose, fixed: 'happy' })
    p2.place(b2[0] + (b2[2] - b2[0]) * 0.04, b2[1], (b2[2] - b2[0]) * 0.92, b2[3] - b2[1])
    p2.rig.facing = -1
    // 3: лицо с улыбкой + реплика
    const b3 = bb(P3)
    const e3 = mk(P3, [0, 90], 0.84, [(b3[0] + b3[2]) * 0.6, (b3[1] + b3[3]) / 2], GR)
    const p3 = new Puppet(e3, '-80 -121 118 64', { clip: 'stand', fit: 'xMaxYMid slice', fixed: 'joy' })
    p3.place(b3[0], b3[1], b3[2] - b3[0], b3[3] - b3[1])
    p3.extra = { h: -8 }
    this.puppets.push(p1, p2, p3)
    this.text = this.box('manga-text')
    this.text.textContent = m.text
    this.text.style.left = `${f1(0.03 * W)}px`
    this.text.style.top = `${f1(0.6 * H)}px`
    this.text.style.visibility = 'hidden'
    // рамки панелей: фиолетовая со сдвигом + малиновая
    this.border = this.layer()
    for (const p of [P1, P2, P3]) {
      svg('polygon', { points: ptsStr(p.map(([x, y]): Pt => [x + 7, y + 6])), fill: 'none', stroke: VI, 'stroke-width': 6, class: 'mb', visibility: 'hidden' }, this.border)
      svg('polygon', { points: ptsStr(p), fill: 'none', stroke: CR, 'stroke-width': 5, class: 'mb', visibility: 'hidden' }, this.border)
    }
  }

  update(dt: number): void {
    this.t += dt
    const c = this.ctx.cursor()
    for (const p of this.puppets) p.lookAt = [c.x, c.y]
    if (this.out.length) stepShards(this.out, dt)
    if (this.t > this.exitAt + 0.5) this.done = true
  }

  private focusLines(p: MPanel): void {
    const [fx, fy] = p.focus
    const R = Math.hypot(this.ctx.W, this.ctx.H)
    let h = ''
    for (let i = 0; i < 64; i++) {
      const a = rnd(0, Math.PI * 2)
      const r0 = rnd(0.16, 0.3) * this.ctx.H
      const da = rnd(0.004, 0.016)
      h += `<polygon points="${ptsStr([[fx + Math.cos(a) * r0, fy + Math.sin(a) * r0], [fx + Math.cos(a - da) * R, fy + Math.sin(a - da) * R], [fx + Math.cos(a + da) * R, fy + Math.sin(a + da) * R]])}" fill="${p.lineColor}" opacity="${rnd(0.2, 0.7).toFixed(2)}"/>`
    }
    p.lines.innerHTML = h
  }

  step12(): void {
    super.step12()
    const t = this.t
    const borders = this.border.querySelectorAll('.mb')
    this.panels.forEach((p, i) => {
      if (t < p.at) return
      const j = Math.floor((t - p.at) * 12)
      p.el.style.visibility = ''
      borders[i * 2].setAttribute('visibility', 'visible')
      borders[i * 2 + 1].setAttribute('visibility', 'visible')
      const k = [1, 0.25, -0.08, 0][Math.min(j, 3)]
      let ox = p.from[0] * k
      let oy = p.from[1] * k
      if (t > this.exitAt) {
        const e = Math.floor((t - this.exitAt) * 12)
        const dir: Pt = i === 0 ? [0, -1] : i === 1 ? [1, 0] : [0, 1]
        const m = [0.05, 0.3, 0.8, 1.6][Math.min(e, 3)]
        ox = dir[0] * this.ctx.W * m
        oy = dir[1] * this.ctx.H * m
        borders[i * 2].setAttribute('visibility', 'hidden')
        borders[i * 2 + 1].setAttribute('visibility', 'hidden')
      }
      p.el.style.transform = `translate(${f1(ox)}px, ${f1(oy)}px)`
      p.el.classList.toggle('flash', j === 0)
      this.focusLines(p)
    })
    if (t > 1.0 && t < this.exitAt) {
      this.text.style.visibility = ''
      const j = Math.floor((t - 1.0) * 12)
      this.text.style.transform = `rotate(-4deg) scale(${[1.5, 0.94, 1.03, 1][Math.min(j, 3)]})`
    } else this.text.style.visibility = 'hidden'
    if (t > this.exitAt && !this.out.length) {
      this.out = shards(this.outLayer, [0, 0, this.ctx.W, this.ctx.H], 40, [K, CR, VI, GR, WH], [this.ctx.W / 2, this.ctx.H / 2], 1300, 90)
    }
  }

  click(): void {
    if (this.t > 1.2 && this.t < this.exitAt) this.exitAt = this.t
  }
}

// ================================================================ режиссёр сцен
export class Stage {
  readonly root: HTMLDivElement
  private scene: Scene | null = null
  private acc12 = 0
  private acc24 = 0
  private drag: { dx: number; dy: number } | null = null
  /** куда вернуть «человечка» после сцены (экранный x) */
  exitX: number | null = null

  constructor(
    private cursor: () => { x: number; y: number },
    private size: () => { W: number; H: number; floor: number },
    private emotion: Emotion
  ) {
    this.root = div('stage')
    this.root.id = 'stage'
    document.body.appendChild(this.root)
    this.root.addEventListener('mousedown', (e) => this.onDown(e))
    window.addEventListener('mouseup', () => (this.drag = null))
  }

  get busy(): boolean {
    return !!this.scene
  }

  get kind(): SceneKind | null {
    const s = this.scene
    if (!s) return null
    return s instanceof BigSit ? 'bigsit' : s instanceof FaceWin ? 'facewin' : s instanceof EdgePeek ? 'edgepeek' : s instanceof Tear ? 'tear' : 'manga'
  }

  play(kind: SceneKind, o: SceneOpts = {}): boolean {
    if (this.scene) return false
    const { W, H, floor } = this.size()
    const ctx: Ctx = { W, H, floor, cursor: this.cursor, root: this.root, emotion: this.emotion }
    this.exitX = null
    this.acc12 = 1
    this.acc24 = 1
    this.scene =
      kind === 'bigsit' ? new BigSit(ctx, o) : kind === 'facewin' ? new FaceWin(ctx, o) : kind === 'edgepeek' ? new EdgePeek(ctx, o) : kind === 'tear' ? new Tear(ctx, o) : new Manga(ctx, o)
    return true
  }

  stop(): void {
    this.scene?.destroy()
    this.scene = null
    this.drag = null
  }

  update(dt: number): void {
    const s = this.scene
    if (!s) return
    if (this.drag && s instanceof FaceWin) {
      const c = this.cursor()
      s.dragTo(c.x - this.drag.dx, c.y - this.drag.dy)
    }
    s.update(dt)
    this.acc12 += dt
    this.acc24 += dt
    if (this.acc12 >= 1 / 12) {
      this.acc12 %= 1 / 12
      s.step12()
    }
    if (this.acc24 >= 1 / 24) {
      this.acc24 %= 1 / 24
      s.step24()
    }
    if (s.done) {
      this.exitX = s.exitX
      this.stop()
    }
  }

  /** курсор над живой частью сцены — окну оверлея нужно ловить мышь */
  wantsMouse(e: Element | null): boolean {
    return !!this.drag || (!!e && this.root.contains(e) && !!e.closest('[data-hit],[data-drag],[data-close]'))
  }

  private onDown(e: MouseEvent): void {
    const s = this.scene
    const t = e.target as Element | null
    if (!s || !t || e.button !== 0) return
    if (t.closest('[data-close]')) s.click('close', t)
    else if (t.closest('[data-drag]') && s instanceof FaceWin) {
      const [x, y] = s.pos
      this.drag = { dx: e.clientX - x, dy: e.clientY - y }
    } else if (t.closest('[data-hit]')) s.click('hit', t)
  }
}
