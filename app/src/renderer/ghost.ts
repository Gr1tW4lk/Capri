// Призрачный курсор Капри (ТЗ 3.4): малиновый, с глитч-хвостом. Она «водит» им и «кликает» — а само действие делает программа
// (Word, её браузер), поэтому мышь носителя свободна. И карточка «Капри хочет: …» с кнопками Да / Нет.
import type { Pixel } from './pixel'
import { RAMP_NEON, RAMP_PINK } from './pixel'

const ARROW = '0,0 0,19 5,14.5 8.6,22.5 11.6,21.2 8.2,13.4 14.6,13.4'

export class Ghost {
  private el: HTMLDivElement
  private trail: HTMLDivElement[] = []
  private hist: [number, number][] = []
  private x = 0
  private y = 0
  private tx = 0
  private ty = 0
  private shown = false
  private idle = 0
  private frame = 0

  constructor(private pix: () => Pixel | null, private from: () => [number, number]) {
    const mk = (cls: string, op: number): HTMLDivElement => {
      const d = document.createElement('div')
      d.className = cls
      d.style.opacity = String(op)
      d.innerHTML = `<svg width="22" height="30" viewBox="-2 -2 22 30"><polygon points="${ARROW}" fill="#c536ca" transform="translate(1.6 1.4)"/><polygon points="${ARROW}" fill="#ff0846" stroke="#07040c" stroke-width="1"/></svg>`
      document.body.appendChild(d)
      return d
    }
    for (let i = 0; i < 5; i++) this.trail.push(mk('ghost ghost-trail hidden', 0.42 - i * 0.07))
    this.el = mk('ghost hidden', 1)
  }

  /** x, y — CSS-пиксели экрана. kind: move — вести, click — вести и кликнуть, type — печатает (искры), hide — спрятать */
  to(x: number, y: number, kind: string): void {
    if (kind === 'hide') {
      this.idle = 0.9 // доиграет и растает
      return
    }
    if (!this.shown) {
      // появляется из её руки
      ;[this.x, this.y] = this.from()
      this.hist = []
      this.shown = true
      this.el.classList.remove('hidden')
      for (const t of this.trail) t.classList.remove('hidden')
    }
    this.tx = x
    this.ty = y
    this.idle = 6
    const pix = this.pix()
    if (kind === 'click') window.setTimeout(() => this.shown && pix?.ring(this.tx, this.ty, 26, 0.3, RAMP_PINK), 260)
    if (kind === 'type' && pix && this.frame % 2 === 0) pix.sparkle(x, y - 4, 2, 9, RAMP_NEON)
  }

  hide(): void {
    this.shown = false
    this.el.classList.add('hidden')
    for (const t of this.trail) t.classList.add('hidden')
  }

  get pos(): [number, number] | null {
    return this.shown ? [this.x, this.y] : null
  }

  update(dt: number): void {
    if (!this.shown) return
    this.frame++
    this.idle -= dt
    if (this.idle <= 0) return this.hide()
    // рывками, «на двойках»: догоняет цель и чуть глитчит
    this.x += (this.tx - this.x) * Math.min(1, dt * 11)
    this.y += (this.ty - this.y) * Math.min(1, dt * 11)
    const far = Math.hypot(this.tx - this.x, this.ty - this.y) > 6
    const jx = far && this.frame % 9 === 0 ? (Math.random() - 0.5) * 10 : 0
    this.el.style.transform = `translate(${Math.round(this.x + jx)}px, ${Math.round(this.y)}px)`
    if (this.frame % 2 === 0) {
      this.hist.unshift([this.x, this.y])
      this.hist.length = Math.min(this.hist.length, 6)
    }
    this.trail.forEach((t, i) => {
      const h = this.hist[i + 1]
      if (!h || !far) t.style.display = 'none'
      else {
        t.style.display = ''
        t.style.transform = `translate(${Math.round(h[0])}px, ${Math.round(h[1])}px)`
      }
    })
    if (this.idle < 0.9) this.el.style.opacity = String(Math.max(0, this.idle / 0.9))
    else this.el.style.opacity = '1'
  }
}

/** Карточка подтверждения: «Капри хочет: … [Да] [Нет]». Ловит мышь сама (data-ui). */
export class Confirm {
  private el: HTMLDivElement
  private bar: HTMLDivElement
  private id = 0
  private left = 0
  private total = 1

  constructor(private reply: (id: number, ok: boolean) => void) {
    const el = document.createElement('div')
    el.className = 'confirm hidden'
    el.dataset.ui = '1'
    el.innerHTML = `<div class="confirm-card"><div class="confirm-tag">Капри хочет</div><div class="confirm-title"></div><div class="confirm-detail"></div>
      <div class="confirm-btns"><button class="confirm-yes" data-ok="1">Да</button><button class="confirm-no" data-ok="0">Нет</button><span class="confirm-hint">или скажи «да» / «нет»</span></div>
      <div class="confirm-bar"></div></div>`
    document.body.appendChild(el)
    this.el = el
    this.bar = el.querySelector('.confirm-bar') as HTMLDivElement
    el.addEventListener('mousedown', (e) => {
      const b = (e.target as Element).closest('button')
      if (!b) return
      e.stopPropagation()
      this.reply(this.id, b.dataset.ok === '1')
      this.hide()
    })
  }

  show(id: number, title: string, detail: string, sec: number): void {
    this.id = id
    this.left = this.total = Math.max(5, sec)
    ;(this.el.querySelector('.confirm-title') as HTMLDivElement).textContent = title
    const d = this.el.querySelector('.confirm-detail') as HTMLDivElement
    d.textContent = detail
    d.style.display = detail ? '' : 'none'
    this.el.classList.remove('hidden')
  }

  hide(id?: number): void {
    if (id !== undefined && id !== this.id) return
    this.el.classList.add('hidden')
  }

  get open(): boolean {
    return !this.el.classList.contains('hidden')
  }

  /** ставим рядом с ней: слева от головы, в пределах экрана */
  update(dt: number, head: [number, number], W: number, H: number): void {
    if (!this.open) return
    this.left -= dt
    this.bar.style.width = `${Math.max(0, (this.left / this.total) * 100).toFixed(1)}%`
    const w = this.el.offsetWidth
    const h = this.el.offsetHeight
    const left = Math.max(12, Math.min(W - w - 12, head[0] - w - 26))
    const top = Math.max(12, Math.min(H - h - 60, head[1] - h - 10))
    this.el.style.left = `${Math.round(left)}px`
    this.el.style.top = `${Math.round(top)}px`
  }
}
