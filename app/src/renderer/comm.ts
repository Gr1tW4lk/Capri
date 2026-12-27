// Игровой режим: в игре на весь экран она не прячется, а остаётся «на связи» — небольшая плашка с её лицом в углу экрана.
// Плашка не ловит мышь (клики идут в игру). Загораживает — «Капри, поменяй угол» (или Ctrl+Alt+G); «спрячься» — уберётся совсем.
import type { Emotion } from './character/emotion'
import { Puppet } from './stage'

export type Corner = 'br' | 'bl' | 'tl' | 'tr'
const ORDER: Corner[] = ['br', 'bl', 'tl', 'tr']
const NAMES: Record<Corner, string> = { br: 'правый нижний', bl: 'левый нижний', tl: 'левый верхний', tr: 'правый верхний' }
export const isCorner = (v: unknown): v is Corner => typeof v === 'string' && (ORDER as string[]).includes(v)

function div(cls: string, parent: Element, text = ''): HTMLDivElement {
  const e = document.createElement('div')
  e.className = cls
  if (text) e.textContent = text
  parent.appendChild(e)
  return e
}

export class Comm {
  readonly el: HTMLDivElement
  corner: Corner = 'br'
  /** носитель попросил спрятаться — до «вернись» или до конца этой игры */
  away = false
  private puppet: Puppet
  private face: HTMLDivElement
  private status: HTMLDivElement
  private bars: HTMLElement[] = []
  private want = false
  private k = 0
  private jump = 0
  private acc12 = 0
  private acc24 = 0
  private rect = { x: 0, y: 0, w: 200, h: 170 }

  constructor(emotion: Emotion) {
    this.el = div('comm hidden', document.body)
    const bar = div('comm-bar', this.el)
    div('comm-dot', bar)
    div('comm-name', bar, 'Капри')
    this.status = div('comm-st', bar, 'на связи')
    const lv = div('comm-lv', bar)
    for (let i = 0; i < 5; i++) this.bars.push(div('', lv))
    this.face = div('comm-face', this.el)
    this.puppet = new Puppet(this.face, '-58 -130 116 84', { clip: 'stand', fit: 'xMidYMin slice', emotion })
    const s = this.puppet.svg.style
    s.position = 'absolute'
    s.inset = '0'
    s.width = '100%'
    s.height = '100%'
    s.overflow = 'visible'
    s.pointerEvents = 'none'
    div('comm-scan', this.face)
  }

  /** плашка сейчас на экране (хотя бы появляется) */
  get visible(): boolean {
    return this.k > 0.02
  }
  get cornerName(): string {
    return NAMES[this.corner]
  }
  show(on: boolean): void {
    this.want = on
  }

  /** куда пересесть: 'next' — следующий угол по кругу; угол; или сторона: left / right / up / down */
  move(to: string): Corner {
    const c = this.corner
    let n: Corner = c
    if (isCorner(to)) n = to
    else if (to === 'left') n = (c[0] + 'l') as Corner
    else if (to === 'right') n = (c[0] + 'r') as Corner
    else if (to === 'up') n = ('t' + c[1]) as Corner
    else if (to === 'down') n = ('b' + c[1]) as Corner
    else n = ORDER[(ORDER.indexOf(c) + 1) % ORDER.length]
    // просили «влево», а она уже слева — значит, мешает именно здесь: уходит по вертикали
    if (n === c && !isCorner(to)) n = ((c[0] === 'b' ? 't' : 'b') + c[1]) as Corner
    if (n !== c) this.jump = 1
    this.corner = n
    return n
  }

  /** точка над плашкой — для её значков (вопрос, искра, глаз) */
  anchor(): [number, number] {
    const r = this.rect
    return [r.x + r.w / 2, this.corner[0] === 't' ? r.y + r.h + 26 : r.y - 4]
  }

  /** где встать пузырю с репликой: сбоку от плашки, в сторону середины экрана */
  bubblePos(bw: number, bh: number, W: number, H: number): [number, number] {
    const r = this.rect
    const left = this.corner[1] === 'r' ? r.x - bw - 14 : r.x + r.w + 14
    const top = this.corner[0] === 'b' ? r.y + r.h - bh : r.y
    return [Math.max(10, Math.min(W - bw - 10, left)), Math.max(10, Math.min(H - bh - 10, top))]
  }

  /** level — громкость её голоса 0..1; mic — носитель сейчас говорит; busy — она думает над ответом */
  update(dt: number, W: number, H: number, cursor: { x: number; y: number }, level: number, state: 'idle' | 'hear' | 'think' | 'talk'): void {
    this.k = Math.max(0, Math.min(1, this.k + (this.want ? dt * 5 : -dt * 6)))
    this.jump = Math.max(0, this.jump - dt * 5)
    const show = this.k > 0.02
    this.el.classList.toggle('hidden', !show)
    if (!show) return
    const w = Math.round(Math.max(150, Math.min(250, H * 0.175)))
    const h = Math.round(w * 0.72) + 22
    const m = Math.round(Math.max(14, H * 0.02))
    const x = this.corner[1] === 'r' ? W - w - m : m
    const y = this.corner[0] === 'b' ? H - h - m : m
    this.rect = { x, y, w, h }
    const s = this.el.style
    s.left = `${x}px`
    s.top = `${y}px`
    s.width = `${w}px`
    s.height = `${h}px`
    // появляется и пересаживается «на двойках»: сначала полоска, потом раскрывается
    const q = Math.round(Math.min(this.k, 1 - this.jump) * 4) / 4
    s.transform = `scale(${q < 0.5 ? 0.6 + q * 0.8 : 1}, ${Math.max(0.03, q)})`
    this.el.classList.toggle('rgb', q > 0.2 && q < 1)
    this.status.textContent = state === 'hear' ? 'слушаю' : state === 'think' ? 'думаю…' : state === 'talk' ? 'говорю' : 'на связи'
    this.el.classList.toggle('live', state !== 'idle')
    const n = state === 'talk' ? Math.round(level * 5) : 0
    this.bars.forEach((b, i) => b.classList.toggle('on', i < n))
    this.puppet.lookAt = [cursor.x, cursor.y]
    this.acc12 += dt
    this.acc24 += dt
    if (this.acc12 >= 1 / 12) {
      this.acc12 %= 1 / 12
      this.puppet.step12()
    }
    if (this.acc24 >= 1 / 24) {
      this.acc24 %= 1 / 24
      this.puppet.step24()
    }
  }
}
