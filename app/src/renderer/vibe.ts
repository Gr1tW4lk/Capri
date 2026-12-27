// Вайб-моменты (ТЗ 3.7): редкие минуты под музыку — полночь, пятница вечер, у неё отличное настроение, ты что-то закончил.
// Музыка: твой трек вайба (%APPDATA%\Capri\music\vibe.mp3) или дроп её темы; уже играет твоя музыка — просто танцует под неё.
import type { Capri } from './brain'
import { RAMP_HOT, RAMP_NEON, RAMP_PINK, type Pixel } from './pixel'
import { mixer, type Playing } from './mixer'
import { bonusLine } from './lines'

export type VibeReason = 'midnight' | 'friday' | 'mood' | 'done'
type Opts = { music: () => boolean; volume: () => number; allowed: () => boolean; musicPlaying: () => boolean }

export class Vibe {
  private audio: Playing | null = null
  private lastAt = 0
  private beatTimer = 0

  constructor(
    private capri: Capri,
    private pix: Pixel,
    private say: (t: string) => void,
    private o: Opts
  ) {
    window.setInterval(() => this.check(), 60000)
  }

  /** раз в минуту: полночь, пятница вечер, отличное настроение — каждое не чаще раза в день (кроме настроения: раз в 3 часа) */
  private check(): void {
    const d = new Date()
    const day = d.toDateString()
    const once = (key: string): boolean => {
      try {
        if (localStorage.getItem(key) === day) return false
        localStorage.setItem(key, day)
      } catch {
        /* без хранилища — просто разрешаем */
      }
      return true
    }
    if (d.getHours() === 0 && d.getMinutes() < 10 && this.o.allowed() && once('capri_vibe_midnight')) void this.play('midnight')
    else if (d.getDay() === 5 && d.getHours() >= 19 && this.o.allowed() && once('capri_vibe_friday')) void this.play('friday')
    else {
      const m = (this.capri as unknown as { mood: { happy: number; energy: number } }).mood
      if (m.happy > 0.7 && m.energy > 0.55 && Date.now() - this.lastAt > 3 * 3600_000 && Math.random() < 0.15 && this.o.allowed()) void this.play('mood')
    }
  }

  get playing(): boolean {
    return !!this.audio && this.audio.playing
  }

  /** вайб-момент: музыка (если можно), танец, пиксели в бит, фраза */
  async play(reason: VibeReason, force = false): Promise<boolean> {
    if (this.playing || (!force && !this.o.allowed()) || !this.capri.visible) return false
    this.lastAt = Date.now()
    console.info(`[capri] вайб: ${reason}`)
    this.say(bonusLine(`vibe_${reason}`))
    this.capri.showFace('joy', 6, 0.9)
    window.setTimeout(() => this.capri.start('dance', { forced: true }), 900)
    if (this.o.music() && !this.o.musicPlaying()) {
      // свой трек вайба → свой трек появления (с его дропа) → её тема (с дропа). Громкость выравнивает микшер
      const vibeTr = await mixer.userTrack('vibe')
      const tr = vibeTr ?? (await mixer.userTrack('intro')) ?? (await mixer.load('capri://music/intro_theme.ogg', 'capri://music/intro_theme.beats.json'))
      this.audio = tr ? mixer.play(tr, this.o.volume(), vibeTr ? 0 : Math.max(0, tr.map.drop - 0.05)) : null
      const bpm = tr && tr.map.beats.length > 1 ? (tr.map.beats.length - 1) / (tr.map.beats[tr.map.beats.length - 1] - tr.map.beats[0]) * 60 : 110
      const beat = 60 / (bpm > 40 && bpm < 220 ? bpm : 110)
      let n = 0
      window.clearInterval(this.beatTimer)
      this.beatTimer = window.setInterval(() => {
        if (!this.audio || !this.audio.playing) return window.clearInterval(this.beatTimer)
        const [x, y] = this.capri.headTop()
        n++
        this.pix.burst(x + (Math.random() - 0.5) * 160, y - 40 - Math.random() * 60, n % 4 === 0 ? 18 : 8, [RAMP_HOT, RAMP_NEON, RAMP_PINK][n % 3], 300)
      }, beat * 1000)
      // минута вайба — не больше 24 секунд, потом плавно гасим
      window.setTimeout(() => this.fade(), 22000)
    }
    return true
  }

  stop(): void {
    this.fade(200)
  }

  private fade(ms = 1800): void {
    const a = this.audio
    if (!a) return
    a.fade(ms)
    window.setTimeout(() => {
      if (this.audio === a) this.audio = null
    }, ms + 100)
  }
}
