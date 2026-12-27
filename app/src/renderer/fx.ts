// Эффекты на весь экран: молнии, осколки, шлейфы телепорта, пиксели, эмоции над головой,
// голографическая клавиатура, остаточные силуэты, вспышки, круги от клика.
import { C } from './character/design'

const NS = 'http://www.w3.org/2000/svg'
const STEP = 1000 / 12

export class Fx {
  constructor(private layer: SVGSVGElement, private flashEl: HTMLDivElement) {}

  private g(html = ''): SVGGElement {
    const g = document.createElementNS(NS, 'g')
    if (html) g.innerHTML = html
    this.layer.appendChild(g)
    return g
  }

  /** Кадровая анимация: fn(кадр) возвращает false — конец. */
  private frames(fn: (i: number) => boolean | void, ms = STEP): void {
    let i = 0
    const id = window.setInterval(() => {
      if (fn(i++) === false) window.clearInterval(id)
    }, ms)
  }

  flash(opacity: number, ms = 120): void {
    this.flashEl.style.transition = 'none'
    this.flashEl.style.opacity = String(opacity)
    requestAnimationFrame(() => {
      this.flashEl.style.transition = `opacity ${ms}ms steps(3)`
      this.flashEl.style.opacity = '0'
    })
  }

  lightning(x1: number, y1: number, x2: number, y2: number, big = true): void {
    let pts: [number, number][] = [[x1, y1], [x2, y2]]
    const rough = big ? 0.5 : 0.32
    for (let lv = 0; lv < 6; lv++) {
      const nx: [number, number][] = [pts[0]]
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1]
        const [bx, by] = pts[i]
        const len = Math.hypot(bx - ax, by - ay) || 1
        const off = (Math.random() - 0.5) * len * rough
        nx.push([(ax + bx) / 2 - ((by - ay) / len) * off, (ay + by) / 2 + ((bx - ax) / len) * off], pts[i])
      }
      pts = nx
    }
    const s = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
    const layers = big ? [[C.vio, 22, 0.45], [C.mag, 10, 0.95], [C.white, 3.5, 1]] : [[C.cyan, 5, 0.75], [C.white, 1.6, 1]]
    const g = this.g(layers.map(([c, w, o]) => `<polyline points="${s}" fill="none" stroke="${c}" stroke-width="${w}" opacity="${o}" stroke-linejoin="miter"/>`).join(''))
    const seq = big ? [1, 1, 0, 1, 1, 0, 1] : [1, 1, 0, 1]
    this.frames((i) => {
      if (i >= seq.length) {
        g.remove()
        return false
      }
      g.style.display = seq[i] ? '' : 'none'
    }, STEP / 2)
  }

  shards(cx: number, cy: number, count = 14, colors = [C.mag, C.mag, C.cyan, C.ink, C.vio]): void {
    for (let i = 0; i < count; i++) {
      const s = 7 + Math.random() * 20
      const p = this.g(`<polygon points="0,${-s} ${s * 0.35},${s * 0.6} ${-s * 0.3},${s * 0.4}" fill="${colors[i % colors.length]}" stroke="${C.vio}" stroke-width="1.5"/>`)
      const a = Math.random() * Math.PI * 2
      const v = 180 + Math.random() * 420
      const r0 = Math.random() * 360
      const spin = (Math.random() - 0.5) * 900
      this.frames((f) => {
        const t = (f * STEP) / 1000
        p.setAttribute('transform', `translate(${(cx + Math.cos(a) * v * t).toFixed(1)} ${(cy + Math.sin(a) * v * t + 380 * t * t).toFixed(1)}) rotate(${(r0 + spin * t).toFixed(0)})`)
        p.setAttribute('opacity', String(Math.max(0, 1 - t / 0.7)))
        if (t > 0.7) {
          p.remove()
          return false
        }
      })
    }
  }

  /** Шлейф телепорта: пачка неоновых линий от A к B, гаснет за 4 кадра. */
  streak(x1: number, y1: number, x2: number, y2: number): void {
    let html = ''
    for (let i = 0; i < 7; i++) {
      const o = (i - 3) * 9
      const c = [C.cyan, C.mag, C.white, C.vio][i % 4]
      html += `<line x1="${x1}" y1="${y1 + o}" x2="${x2}" y2="${y2 + o * 0.4}" stroke="${c}" stroke-width="${i === 3 ? 4 : 1.6}" opacity="${i === 3 ? 1 : 0.7}"/>`
    }
    const g = this.g(html)
    this.frames((i) => {
      g.setAttribute('opacity', String(1 - i / 4))
      if (i >= 4) {
        g.remove()
        return false
      }
    })
  }

  /** Сыплющиеся пиксели данных. */
  pixels(cx: number, cy: number, n = 10, spread = 60): void {
    for (let i = 0; i < n; i++) {
      const s = 3 + Math.random() * 6
      const x0 = cx + (Math.random() - 0.5) * spread
      const p = this.g(`<rect width="${s}" height="${s}" fill="${Math.random() < 0.5 ? C.cyan : C.mag}"/>`)
      const vy = 40 + Math.random() * 160
      const vx = (Math.random() - 0.5) * 80
      this.frames((f) => {
        const t = (f * STEP) / 1000
        p.setAttribute('transform', `translate(${(x0 + vx * t).toFixed(1)} ${(cy + vy * t + 300 * t * t).toFixed(1)})`)
        p.setAttribute('opacity', String(Math.max(0, 1 - t / 0.8)))
        if (t > 0.8) {
          p.remove()
          return false
        }
      })
    }
  }

  /** Помехи: короткие цветные полосы рядом с точкой. */
  noise(cx: number, cy: number, w = 420, h = 220): void {
    let html = ''
    for (let i = 0; i < 8; i++) {
      html += `<rect x="${(cx + (Math.random() - 0.5) * w).toFixed(0)}" y="${(cy + (Math.random() - 0.5) * h).toFixed(0)}" width="${(20 + Math.random() * 180).toFixed(0)}" height="${(2 + Math.random() * 6).toFixed(0)}" fill="${[C.mag, C.cyan, C.vio, C.white][i % 4]}"/>`
    }
    const g = this.g(html)
    window.setTimeout(() => g.remove(), STEP * 2)
  }

  ring(x: number, y: number, color = C.cyan): void {
    const g = this.g(`<circle cx="${x}" cy="${y}" r="6" fill="none" stroke="${color}" stroke-width="3"/>`)
    const c = g.firstElementChild as SVGCircleElement
    this.frames((i) => {
      c.setAttribute('r', String(6 + i * 7))
      c.setAttribute('opacity', String(1 - i / 5))
      if (i >= 5) {
        g.remove()
        return false
      }
    })
  }

  /** Эмоция над головой: '!', '?', 'heart', 'note', 'z', 'anger', 'sweat', 'spark', 'dots'. */
  emote(x: number, y: number, kind: string): void {
    const t = (s: string, size = 34, fill: string = C.cyan): string =>
      `<text x="0" y="0" text-anchor="middle" font-family="Segoe UI Black, Arial Black, sans-serif" font-size="${size}" fill="${fill}" stroke="${C.ink}" stroke-width="5" paint-order="stroke">${s}</text>`
    const shapes: Record<string, string> = {
      '!': t('!', 40, C.yellow),
      '?': t('?', 38, C.cyan),
      heart: `<path d="M0 12 L-13 -1 A7 7 0 0 1 0 -9 A7 7 0 0 1 13 -1 Z" fill="${C.mag}" stroke="${C.ink}" stroke-width="3"/>`,
      note: t('♪', 34, C.cyan),
      z: t('z', 26, C.cyan),
      anger: `<g stroke="${C.mag}" stroke-width="4.5" fill="none" stroke-linecap="round"><path d="M-12 -4 Q-4 -4 -4 -12"/><path d="M12 -4 Q4 -4 4 -12"/><path d="M-12 4 Q-4 4 -4 12"/><path d="M12 4 Q4 4 4 12"/></g>`,
      sweat: `<path d="M0 -12 Q9 2 0 9 Q-9 2 0 -12 Z" fill="#9BF4FF" stroke="${C.ink}" stroke-width="2.5"/>`,
      spark: `<polygon points="0,-14 3,-3 14,0 3,3 0,14 -3,3 -14,0 -3,-3" fill="${C.yellow}" stroke="${C.ink}" stroke-width="2"/>`,
      dots: t('...', 30, C.cyan)
    }
    const g = this.g(shapes[kind] ?? t(kind, 30))
    const dx = (Math.random() - 0.5) * 20
    const scales = [0.2, 1.3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0.9, 0.7, 0.4]
    this.frames((i) => {
      if (i >= scales.length) {
        g.remove()
        return false
      }
      const rise = kind === 'z' ? i * 4 : i * 1.5
      g.setAttribute('transform', `translate(${(x + dx + (kind === 'z' ? i * 2 : 0)).toFixed(1)} ${(y - rise).toFixed(1)}) scale(${scales[i]})`)
      g.setAttribute('opacity', i > 10 ? String(1 - (i - 10) / 4) : '1')
    })
  }

  /** Голографическая клавиатура и строки «кода». Возвращает функции move/remove. */
  holo(): { move: (x: number, y: number, s: number) => void; remove: () => void } {
    const g = this.g()
    const glyphs = '01<>{}[]#$%&/\\=+*'
    const line = (): string => Array.from({ length: 6 + Math.floor(Math.random() * 10) }, () => glyphs[Math.floor(Math.random() * glyphs.length)]).join('')
    let lines = [line(), line(), line(), line()]
    let tick = 0
    let pos = { x: 0, y: 0, s: 1 }
    const draw = (): void => {
      const { x, y, s } = pos
      const kb = `<polygon points="${-52 * s},0 ${52 * s},0 ${64 * s},${16 * s} ${-64 * s},${16 * s}" fill="${C.cyan}" opacity=".18" stroke="${C.cyan}" stroke-width="1.5"/>`
      let keys = ''
      for (let r = 0; r < 3; r++) for (let k = 0; k < 9; k++) {
        const on = Math.random() < 0.12
        keys += `<rect x="${((-48 + k * 11 - r * 2) * s).toFixed(1)}" y="${((2 + r * 5) * s).toFixed(1)}" width="${(8 * s).toFixed(1)}" height="${(3.4 * s).toFixed(1)}" fill="${on ? C.white : C.cyan}" opacity="${on ? 1 : 0.5}"/>`
      }
      let code = ''
      lines.forEach((l, i) => {
        code += `<text x="${(-60 * s).toFixed(1)}" y="${((-70 + i * 14) * s).toFixed(1)}" font-family="Consolas, monospace" font-size="${(12 * s).toFixed(1)}" fill="${i === lines.length - 1 ? C.mag : C.cyan}" opacity=".85">${l}</text>`
      })
      const panel = `<rect x="${-66 * s}" y="${-84 * s}" width="${132 * s}" height="${64 * s}" fill="${C.visor}" opacity=".55" stroke="${C.cyan}" stroke-width="1.5"/>`
      g.innerHTML = `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">${panel}${code}${kb}${keys}</g>`
    }
    const id = window.setInterval(() => {
      tick++
      if (tick % 3 === 0) lines = [...lines.slice(1), line()]
      draw()
    }, STEP)
    return {
      move: (x, y, s) => {
        pos = { x, y, s }
      },
      remove: () => {
        window.clearInterval(id)
        g.remove()
      }
    }
  }

  /** Неоновое граффити: рисуется линией за ~1.5 с, висит, потом тает. Возвращает длительность рисования. */
  graffiti(x: number, y: number, kind: string, holdSec = 25): number {
    const D: Record<string, string> = {
      star: 'M0 -40 L11 -12 L40 -12 L17 6 L26 36 L0 18 L-26 36 L-17 6 L-40 -12 L-11 -12 Z',
      heart: 'M0 34 L-34 0 A17 17 0 0 1 0 -24 A17 17 0 0 1 34 0 Z',
      smile: 'M-34 0 A34 34 0 1 0 34 0 A34 34 0 1 0 -34 0 M-13 -10 L-13 -4 M13 -10 L13 -4 M-17 10 Q0 24 17 10',
      bolt: 'M8 -42 L-18 4 L2 4 L-8 42 L20 -6 L0 -6 Z',
      spiral: 'M0 0 m-2 0 a2 2 0 1 1 4 0 a6 6 0 1 1 -12 0 a10 10 0 1 1 20 0 a14 14 0 1 1 -28 0 a18 18 0 1 1 36 0',
      hi: 'M-40 -24 L-40 24 M-40 0 L-16 0 M-16 -24 L-16 24 M4 -24 L4 24 M24 -24 L24 14 M24 24 L24 26',
      crown: 'M-38 20 L-38 -16 L-19 4 L0 -28 L19 4 L38 -16 L38 20 Z',
      cat: 'M-30 30 L-30 -10 L-22 -36 L-8 -16 L8 -16 L22 -36 L30 -10 L30 30 Z M-12 2 L-12 6 M12 2 L12 6 M-6 16 Q0 20 6 16',
      sign: 'M-40 10 L-28 -16 L-16 10 L-4 -16 L8 10 M18 -20 L22 -8 L34 -8 L24 0 L28 12 L18 4 L8 12 L12 0 L2 -8 L14 -8 Z'
    }
    const path = D[kind] ?? D.star
    const color = [C.mag, C.cyan, C.yellow][Math.floor(Math.random() * 3)]
    const g = this.g(`
      <g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${((Math.random() - 0.5) * 20).toFixed(0)})">
        <path d="${path}" fill="none" stroke="${color}" stroke-width="10" opacity=".28" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${path}" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${path}" fill="none" stroke="#fff" stroke-width="1.4" opacity=".8" stroke-linecap="round" stroke-linejoin="round"/>
      </g>`)
    const paths = Array.from(g.querySelectorAll('path'))
    const len = Math.max(...paths.map((p) => p.getTotalLength()))
    paths.forEach((p) => {
      p.style.strokeDasharray = `${len}`
      p.style.strokeDashoffset = `${len}`
    })
    const drawFrames = 18
    this.frames((i) => {
      if (i <= drawFrames) {
        const k = i / drawFrames
        paths.forEach((p) => (p.style.strokeDashoffset = `${(len * (1 - k)).toFixed(1)}`))
        return
      }
      const life = i - drawFrames
      const holdFrames = holdSec * 12
      if (life > holdFrames) {
        const k = (life - holdFrames) / 18
        g.setAttribute('opacity', String(Math.max(0, 1 - k)))
        if (Math.random() < 0.3) g.setAttribute('transform', `translate(${((Math.random() - 0.5) * 8).toFixed(0)} 0)`)
        if (k >= 1) {
          g.remove()
          return false
        }
      } else if (Math.random() < 0.01) {
        g.setAttribute('opacity', '0.4')
        window.setTimeout(() => g.setAttribute('opacity', '1'), 80)
      }
    })
    return drawFrames / 12
  }

  /** «Захват окна»: неоновая дрожащая рамка вокруг окна + полосы развёртки, ~1.8 с. */
  possess(l: number, t: number, r: number, b: number): void {
    const g = this.g()
    this.frames((i) => {
      if (i >= 22) {
        g.remove()
        return false
      }
      const j = (): number => (Math.random() - 0.5) * 6
      const o = i < 3 ? i / 3 : i > 16 ? (22 - i) / 6 : 1
      let html = ''
      for (const [c, w, d] of [[C.vio, 10, 0.35], [C.mag, 4, 0.9], [C.cyan, 2, 1]] as [string, number, number][]) {
        html += `<rect x="${(l + j()).toFixed(1)}" y="${(t + j()).toFixed(1)}" width="${(r - l + j()).toFixed(1)}" height="${(b - t + j()).toFixed(1)}" fill="none" stroke="${c}" stroke-width="${w}" opacity="${(d * o).toFixed(2)}"/>`
      }
      for (let k = 0; k < 5; k++) {
        const yy = t + Math.random() * (b - t)
        html += `<rect x="${l}" y="${yy.toFixed(0)}" width="${r - l}" height="${(2 + Math.random() * 5).toFixed(0)}" fill="${Math.random() < 0.5 ? C.cyan : C.mag}" opacity="${(0.25 * o).toFixed(2)}"/>`
      }
      // «глаза» по углам захваченного окна
      for (const [ex, ey] of [[l + 18, t + 18], [r - 18, t + 18], [l + 18, b - 18], [r - 18, b - 18]]) {
        html += `<g transform="translate(${ex} ${ey})" opacity="${o.toFixed(2)}"><rect x="-9" y="-6" width="18" height="12" rx="4" fill="${C.visor}" stroke="${C.cyan}" stroke-width="1.5"/><rect x="-2" y="-4" width="4" height="8" rx="1.5" fill="${C.cyan}"/></g>`
      }
      g.innerHTML = html
    })
  }

  /** Текст-звук («тук», «бам») у точки. */
  sfxText(x: number, y: number, text: string, color: string = C.yellow): void {
    const g = this.g(`<text x="0" y="0" text-anchor="middle" font-family="Segoe UI Black, Arial Black, sans-serif" font-size="22" fill="${color}" stroke="${C.ink}" stroke-width="4" paint-order="stroke">${text}</text>`)
    const r = (Math.random() - 0.5) * 30
    this.frames((i) => {
      g.setAttribute('transform', `translate(${(x + i * 2).toFixed(0)} ${(y - i * 3).toFixed(0)}) rotate(${r.toFixed(0)}) scale(${i < 2 ? 1.3 : 1})`)
      g.setAttribute('opacity', String(Math.max(0, 1 - i / 8)))
      if (i >= 8) {
        g.remove()
        return false
      }
    })
  }

  /** Остаточный силуэт: статичная копия персонажа, окрашенная и гаснущая. */
  afterimage(svg: SVGSVGElement, color: string): void {
    const copy = svg.cloneNode(true) as SVGSVGElement
    copy.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'))
    copy.querySelectorAll('use').forEach((e) => e.remove())
    copy.classList.add('afterimage')
    copy.style.filter = `drop-shadow(0 0 0 ${color}) brightness(1.6) opacity(.55)`
    copy.style.mixBlendMode = 'screen'
    const tint = document.createElementNS(NS, 'rect')
    document.body.appendChild(copy)
    void tint
    this.frames((i) => {
      copy.style.opacity = String(0.55 - i * 0.14)
      if (i >= 4) {
        copy.remove()
        return false
      }
    })
  }
}
