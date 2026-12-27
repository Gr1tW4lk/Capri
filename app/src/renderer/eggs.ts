// Пасхалки (ТЗ 3.10): Konami-код, особые даты, спутник ночью. И слежение за батареей и наушниками (бонус «реакции на ПК»).
import type { Capri } from './brain'
import type { Fx } from './fx'
import { RAMP_HOT, RAMP_NEON, RAMP_PINK, type Pixel } from './pixel'
import { bonusLine, plural } from './lines'

const rnd = (a: number, b: number): number => a + Math.random() * (b - a)

/** её день рождения — день, когда она появилась (06.11.2026) */
const BORN = 2026
function age(n: number): string {
  return n <= 0 ? 'ноль лет — я только родилась' : plural(n, 'год', 'года', 'лет')
}

type Special = { key: string; act?: string; o?: Record<string, unknown>; vars?: Record<string, string | number> }

export class Eggs {
  private sat: { t0: number; dur: number; x0: number; x1: number; y: number } | null = null
  private nextSat = Date.now() + rnd(4, 12) * 60000
  private rainbowUntil = 0

  constructor(
    private capri: Capri,
    private pix: Pixel,
    private fx: Fx,
    private say: (text: string) => void
  ) {}

  /** особая дата сегодня? */
  today(d = new Date()): Special | null {
    const m = d.getMonth() + 1
    const day = d.getDate()
    if ((m === 12 && day === 31) || (m === 1 && day === 1)) return { key: 'newYear', act: 'dance' }
    if (m === 2 && day === 14) return { key: 'valentine', act: 'graffiti', o: { kind: 'heart' } }
    if (m === 4 && day === 1) return { key: 'aprilFools', act: 'hack' }
    if (m === 4 && day === 12) return { key: 'cosmos', act: 'stargaze' }
    if (m === 10 && day === 31) return { key: 'halloween', act: 'peek' }
    if (m === 11 && day === 6) return { key: 'herBirthday', act: 'dance', vars: { age: age(d.getFullYear() - BORN) } }
    return null
  }

  /** поздравить с особой датой — один раз за день (помнит в localStorage) */
  celebrate(force?: string): boolean {
    const sp = force ? { key: force, act: 'dance', vars: { age: age(new Date().getFullYear() - BORN) } } : this.today()
    if (!sp) return false
    const stamp = new Date().toDateString()
    if (!force) {
      try {
        if (localStorage.getItem('capri_egg_day') === stamp) return false
        localStorage.setItem('capri_egg_day', stamp)
      } catch {
        /* нет хранилища — поздравит ещё раз, не страшно */
      }
    }
    const [x, y] = this.capri.headTop()
    for (const ramp of [RAMP_HOT, RAMP_NEON, RAMP_PINK]) this.pix.burst(x, y - 30, 26, ramp, 420)
    this.capri.showFace(sp.key === 'halloween' ? 'smug' : 'joy', 4, 0.9)
    if (sp.key === 'halloween') this.capri.glitch(8)
    if (sp.act) this.capri.start(sp.act, { forced: true, ...(sp.o ?? {}) })
    window.setTimeout(() => this.say(bonusLine(sp.key, sp.vars)), 400)
    return true
  }

  /** ↑↑↓↓←→←→BA — она переливается радугой, «+30» и танец */
  konami(): void {
    if (!this.capri.visible) return
    this.rainbowUntil = performance.now() + 12000
    this.capri.rig.svg.classList.add('rainbow')
    const [x, y] = this.capri.headTop()
    this.fx.sfxText(x, y - 40, '+30')
    for (let i = 0; i < 4; i++) window.setTimeout(() => this.pix.burst(x + rnd(-60, 60), y - rnd(20, 80), 22, i % 2 ? RAMP_NEON : RAMP_HOT, 380), i * 180)
    this.capri.glitch(6)
    this.capri.showFace('joy', 5, 0.95)
    this.capri.start('dance', { forced: true })
    this.say(bonusLine('konami'))
  }

  /** спутник ночью: раз в 12–30 минут пересекает верх экрана; она замечает и машет */
  satellite(force = false): void {
    if (this.sat) return
    const W = this.pix.cw * this.pix.P
    const ltr = Math.random() < 0.5
    this.sat = { t0: performance.now(), dur: rnd(13, 18) * 1000, x0: ltr ? -20 : W + 20, x1: ltr ? W + 20 : -20, y: rnd(40, 160) }
    const s = this.sat
    this.pix.hold('satellite', (p) => {
      const k = (performance.now() - s.t0) / s.dur
      const cx = p.cell(s.x0 + (s.x1 - s.x0) * k)
      const cy = p.cell(s.y + Math.sin(k * Math.PI) * -18)
      const dir = s.x1 > s.x0 ? -1 : 1
      for (let i = 1; i <= 6; i++) p.dot(cx + dir * (i * 2 + 6), cy + 1, 0xffffe619, 0.55 - i * 0.08) // след
      p.rect(cx - 2, cy, 4, 3, 0xffd8d0e0) // корпус
      p.rect(cx - 8, cy, 5, 2, 0xffffe619) // панели (голубые)
      p.rect(cx + 3, cy, 5, 2, 0xffffe619)
      p.dot(cx - 6, cy, 0xff8a5a6a)
      p.dot(cx + 5, cy, 0xff8a5a6a)
      if (Math.floor(performance.now() / 450) % 2) p.dot(cx, cy - 1, 0xff4608ff) // мигает красным
    })
    const c = this.capri
    window.setTimeout(() => {
      // на середине пути — замечает, если свободна
      if (!c.visible || c.voiceActive || c.act.name === 'scene' || c.act.name === 'hiddenFs' || (c.quiet && !force)) return
      c.emote('!')
      c.start('stargaze')
      if (force || Math.random() < 0.6) this.say(bonusLine('satellite'))
    }, s.dur * 0.4)
  }

  /** раз в кадр: убрать радугу и спутник, когда пора; ночью — запустить следующий спутник */
  update(on: boolean): void {
    const now = performance.now()
    if (this.rainbowUntil && now > this.rainbowUntil) {
      this.rainbowUntil = 0
      this.capri.rig.svg.classList.remove('rainbow')
    }
    if (this.sat && now - this.sat.t0 > this.sat.dur) {
      this.sat = null
      this.pix.drop('satellite')
    }
    if (!on || Date.now() < this.nextSat) return
    this.nextSat = Date.now() + rnd(12, 30) * 60000
    const h = new Date().getHours()
    if ((h >= 22 || h < 5) && this.capri.visible && this.capri.mode >= 1) this.satellite()
  }
}

/** батарея садится (ноутбук) и наушники / колонки подключили или сняли — события для brain.onPc */
export function watchDevices(emit: (e: { kind: string; [k: string]: unknown }) => void): void {
  type Battery = EventTarget & { level: number; charging: boolean }
  const nav = navigator as Navigator & { getBattery?: () => Promise<Battery> }
  nav
    .getBattery?.()
    .then((b) => {
      let warned = false
      const check = (): void => {
        if (!b.charging && b.level <= 0.15 && !warned) {
          warned = true
          emit({ kind: 'batteryLow', level: Math.round(b.level * 100) })
        }
        if (b.charging || b.level > 0.25) warned = false
      }
      b.addEventListener('levelchange', check)
      b.addEventListener('chargingchange', check)
      check()
    })
    .catch(() => undefined)
  const md = navigator.mediaDevices
  if (!md?.enumerateDevices) return
  const outputs = async (): Promise<number> => (await md.enumerateDevices()).filter((d) => d.kind === 'audiooutput').length
  let count = -1
  void outputs().then((n) => (count = n))
  let timer = 0
  md.addEventListener('devicechange', () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(async () => {
      const n = await outputs()
      if (count >= 0 && n !== count) emit({ kind: 'headset', on: n > count })
      count = n
    }, 1500)
  })
}
