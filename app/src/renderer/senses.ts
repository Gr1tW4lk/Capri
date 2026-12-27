// Как героиня понимает, что происходит: что ты делаешь, какая программа, что играет.
// Всё считается локально и никуда не отправляется.

export type Fg = { id: string; title: string; exe: string; l: number; t: number; r: number; b: number; full: boolean; zoomed: boolean }
export type RawContext = { fg: Fg | null; idle: number; cpu: number }
export type UserState = 'away' | 'typing' | 'mousing' | 'reading' | 'watching' | 'gaming'
export type SenseEvent =
  | { kind: 'fgChanged'; fg: Fg; category: string }
  | { kind: 'returned'; awaySec: number }
  | { kind: 'fullscreenOn'; category: string }
  | { kind: 'fullscreenOff'; category: string }
  | { kind: 'breakTime'; minutes: number }
  | { kind: 'cpuHot' }
  | { kind: 'musicOn' }
  | { kind: 'musicOff' }
  | { kind: 'loud' }
  | { kind: 'beat'; strength: number }
  | { kind: 'morning' }
  | { kind: 'lateNight' }

const CATS: [string, RegExp][] = [
  ['code', /^(code|code - insiders|cursor|windsurf|devenv|idea64|pycharm64|webstorm64|rider64|clion64|goland64|sublime_text|notepad\+\+|zed|android studio|studio64)\.exe$/],
  ['terminal', /^(windowsterminal|cmd|powershell|pwsh|wt|conhost|alacritty|wezterm-gui|mintty)\.exe$/],
  ['browser', /^(chrome|msedge|firefox|opera|opera_gx|browser|yandex|brave|vivaldi|arc|thorium)\.exe$/],
  ['office', /^(winword|excel|powerpnt|onenote|soffice|swriter|wps|et|wpp|obsidian|notion)\.exe$/],
  ['chat', /^(discord|telegram|whatsapp|slack|teams|ms-teams|viber|skype|element|signal)\.exe$/],
  ['music', /^(spotify|yandex music|yandexmusic|foobar2000|aimp|itunes|musicbee|tidal)\.exe$/],
  ['video', /^(vlc|mpc-hc64|mpc-hc|mpc-be64|potplayermini64|potplayer|mpv|kmplayer)\.exe$/],
  ['explorer', /^explorer\.exe$/],
  ['creative', /^(photoshop|blender|krita|figma|resolve|adobe premiere pro|afterfx|obs64|aseprite|clipstudiopaint|paintdotnet|gimp-2\.10|illustrator)\.exe$/],
  ['ai', /^(claude|chatgpt)\.exe$/],
  ['launcher', /^(steam|steamwebhelper|epicgameslauncher|battle\.net|galaxyclient|riotclientux)\.exe$/]
]
const AI_TITLE = /chatgpt|openai|claude|gemini|copilot|deepseek|perplexity|gigachat|гигачат|алиса|yandexgpt|grok|mistral|character\.ai|qwen/i
const VIDEO_TITLE = /youtube|twitch|кинопоиск|netflix|vk видео|rutube|ivi|okko|wink|кино|anime|аниме|смотреть/i

export function categorize(fg: Fg | null): string {
  if (!fg) return 'desktop'
  for (const [name, re] of CATS) if (re.test(fg.exe)) {
    if (name === 'browser' && AI_TITLE.test(fg.title)) return 'ai'
    if (name === 'browser' && VIDEO_TITLE.test(fg.title)) return 'video'
    return name
  }
  if (fg.full) return 'game'
  return 'other'
}

export class Senses {
  ctx: RawContext = { fg: null, idle: 0, cpu: 0 }
  category = 'desktop'
  state: UserState = 'mousing'
  /** начало непрерывной работы (сбрасывается после отлучки 5+ минут) */
  sessionStart = performance.now() / 1000
  lastActive = performance.now() / 1000
  private lastFg = ''
  private wasAway = false
  private awayStart = 0
  private full = false
  private hotSince = 0
  private breakAt = 55 * 60
  private greetedDay = ''
  private lateHour = -1
  private listeners: ((e: SenseEvent) => void)[] = []

  // слух
  audio = { level: 0, music: false, bpm: 0, ok: false }
  private an: AnalyserNode | null = null
  private freq = new Uint8Array(0)
  private prevSpec = new Float32Array(0)
  private flux: number[] = []
  private beats: number[] = []
  private musicScore = 0
  private avgLevel = 0
  private lastBeat = 0
  private lastLoud = 0

  on(fn: (e: SenseEvent) => void): void {
    this.listeners.push(fn)
  }
  private emit(e: SenseEvent): void {
    for (const l of this.listeners) l(e)
  }

  /** Новые данные от главного процесса. cursorMovedAgo — сколько секунд назад двигалась мышь. */
  update(raw: RawContext, cursorMovedAgo: number): void {
    const now = performance.now() / 1000
    this.ctx = raw
    this.category = categorize(raw.fg)
    const idle = raw.idle / 1000

    // что делает человек
    let st: UserState
    if (raw.fg?.full && this.category !== 'video') st = 'gaming'
    else if (idle > 75) st = 'away'
    else if ((this.category === 'video' || (raw.fg?.full ?? false)) && idle > 4) st = 'watching'
    else if (idle < 2 && cursorMovedAgo > 2.5) st = 'typing'
    else if (cursorMovedAgo < 2) st = 'mousing'
    else st = 'reading'
    this.state = st

    if (st === 'away') {
      if (!this.wasAway) this.awayStart = now - idle
      this.wasAway = true
    } else {
      if (this.wasAway) {
        const awaySec = now - this.awayStart
        this.emit({ kind: 'returned', awaySec })
        if (awaySec > 300) this.sessionStart = now
      }
      this.wasAway = false
      this.lastActive = now
      // утро: первая активность с 5 до 11
      const d = new Date()
      const day = d.toDateString()
      if (this.greetedDay !== day && d.getHours() >= 5 && d.getHours() < 11) {
        this.greetedDay = day
        this.emit({ kind: 'morning' })
      }
      if (d.getHours() >= 1 && d.getHours() < 5 && this.lateHour !== d.getHours()) {
        this.lateHour = d.getHours()
        this.emit({ kind: 'lateNight' })
      }
      // перерыв
      if (now - this.sessionStart > this.breakAt && st === 'mousing') {
        this.emit({ kind: 'breakTime', minutes: Math.round((now - this.sessionStart) / 60) })
        this.breakAt += 45 * 60
      }
    }

    // смена активного окна
    const fgKey = raw.fg ? `${raw.fg.id}|${this.category}` : ''
    if (raw.fg && fgKey !== this.lastFg) {
      this.lastFg = fgKey
      this.emit({ kind: 'fgChanged', fg: raw.fg, category: this.category })
    }
    // полный экран (игра, видео)
    const full = !!raw.fg?.full
    if (full !== this.full) {
      this.full = full
      this.emit({ kind: full ? 'fullscreenOn' : 'fullscreenOff', category: this.category })
    }
    // процессор кипит 8+ секунд
    if (raw.cpu > 0.88) {
      if (!this.hotSince) this.hotSince = now
      else if (now - this.hotSince > 8) {
        this.emit({ kind: 'cpuHot' })
        this.hotSince = now + 600 // не чаще раза в 10 минут
      }
    } else if (this.hotSince && this.hotSince < now) this.hotSince = 0
  }

  // ---------- слух: звук системы ----------
  async startAudio(): Promise<boolean> {
    if (this.audio.ok) return true
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      stream.getVideoTracks().forEach((t) => t.stop())
      const tracks = stream.getAudioTracks()
      if (!tracks.length) return false
      const ctx = new AudioContext()
      const src = ctx.createMediaStreamSource(new MediaStream(tracks))
      this.an = ctx.createAnalyser()
      this.an.fftSize = 1024
      this.an.smoothingTimeConstant = 0.2
      src.connect(this.an) // в динамики не подключаем — только слушаем
      this.freq = new Uint8Array(this.an.frequencyBinCount)
      this.prevSpec = new Float32Array(this.an.frequencyBinCount)
      this.audio.ok = true
      return true
    } catch {
      return false
    }
  }

  /** в системе сейчас что-то звучит (фильм, музыка, созвон) — сглаженная громкость за последние секунды */
  get sound(): boolean {
    return this.audio.ok && this.avgLevel > 0.012
  }

  /** Вызывать каждый кадр: громкость, бит (спектральный поток в басах), темп, «играет музыка». */
  tickAudio(): void {
    if (!this.an) return
    const now = performance.now() / 1000
    this.an.getByteFrequencyData(this.freq)
    const n = this.freq.length
    let level = 0
    let flux = 0
    const bassEnd = Math.floor(n * 0.08)
    for (let i = 0; i < n; i++) {
      const v = this.freq[i] / 255
      level += v
      if (i < bassEnd) {
        const d = v - this.prevSpec[i]
        if (d > 0) flux += d
      }
      this.prevSpec[i] = v
    }
    level /= n
    this.audio.level = level
    this.avgLevel = this.avgLevel * 0.995 + level * 0.005
    this.flux.push(flux)
    if (this.flux.length > 43) this.flux.shift()
    const mean = this.flux.reduce((a, b) => a + b, 0) / this.flux.length
    const sd = Math.sqrt(this.flux.reduce((a, b) => a + (b - mean) ** 2, 0) / this.flux.length)
    if (flux > mean + 1.4 * sd && flux > 0.6 && now - this.lastBeat > 0.28) {
      this.lastBeat = now
      this.beats.push(now)
      this.emit({ kind: 'beat', strength: Math.min(1, (flux - mean) / (3 * sd + 1e-3)) })
    }
    this.beats = this.beats.filter((b) => now - b < 8)
    // темп по медиане интервалов
    if (this.beats.length >= 6) {
      const iv = this.beats.slice(1).map((b, i) => b - this.beats[i]).sort((a, b) => a - b)
      const med = iv[Math.floor(iv.length / 2)]
      this.audio.bpm = med > 0 ? Math.round(60 / med) : 0
      const regular = iv.filter((x) => Math.abs(x - med) < med * 0.2).length / iv.length
      this.musicScore = this.musicScore * 0.98 + (regular > 0.55 && level > 0.04 ? 0.02 : 0)
    } else this.musicScore *= 0.98
    const music = this.musicScore > 0.55
    if (music !== this.audio.music) {
      this.audio.music = music
      this.emit({ kind: music ? 'musicOn' : 'musicOff' })
    }
    // резкий громкий звук на фоне тишины
    if (level > 0.32 && level > this.avgLevel * 4 && now - this.lastLoud > 20 && !music) {
      this.lastLoud = now
      this.emit({ kind: 'loud' })
    }
  }
}
