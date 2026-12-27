// Голос и разговор на стороне лица: связь с мозгом (Python, WebSocket + токен), её голос потоком,
// цифровая обработка «ИИ из чипа» (хорус + лёгкий биткраш), рот по громкости, перебивание.
// Мозг шлёт: hello, think{heard}, filler{b64}, say{emotion,anim,voice,source}, line{text}, audio{b64}, audio_end, done{cost,silent},
// stop, hear{on}, looking{on,reason}, mood{emotion}, act{tool,title,state,ok}, ghost{x,y,kind}, confirm{id,title,detail,sec}, confirm_end, step_end,
// news{n}, welcome{spoke}, self{on}, corner{to}, cmd{cmd}, error. audio с mime 'audio/wav' — голос Windows (фраза целиком).

import { mixer } from './mixer'
import { dbToGain } from './loudness'

type Msg = Record<string, unknown> & { t: string }

/**
 * уровень голоса после обработки, дБ (замер: tools/preview/audio_mix.py на фразах Fish и Windows):
 * trim — к общему уровню микшера (−16 LUFS на 100%, как музыка), fish / win — поправка на голос.
 */
export const VOICE_LEVEL = { fish: -0.5, win: 0.8, trim: 2.2 }
/** выравниватель голоса (компрессор перед обработкой): шёпот и крик Fish — разница 12 дБ → 3–4 дБ */
export const LEVELER = { threshold: -40, knee: 6, ratio: 8, attack: 0.008, release: 0.6 }
/** рот по громкости: множитель под выровненный уровень (рот открывается так же, как до выравнивания) */
const MOUTH_K = 2.9

/** цифровая обработка «ИИ из чипа»: хорус + лёгкий биткраш + яркость + компрессор → выход (уже выровненный) */
export function voiceChain(ctx: BaseAudioContext, fx: number, engine: 'fish' | 'win' = 'fish'): { input: GainNode; out: GainNode; wet: GainNode; crush: GainNode } {
  const entry = ctx.createGain()
  // выравниватель: Fish говорит то тихо (шёпот, −21 LUFS), то очень громко (крик, −10) — разница сжимается в несколько раз,
  // и любая фраза выходит примерно одной громкости; дальше — её «цифровой» характер
  const lev = ctx.createDynamicsCompressor()
  lev.threshold.value = LEVELER.threshold
  lev.knee.value = LEVELER.knee
  lev.ratio.value = LEVELER.ratio
  lev.attack.value = LEVELER.attack
  lev.release.value = LEVELER.release
  const input = ctx.createGain()
  entry.connect(lev).connect(input)
  const dry = ctx.createGain()
  dry.gain.value = 1
  // хорус: две плавающие задержки — «много голосов в одном»
  const wet = ctx.createGain()
  wet.gain.value = 0.32 * fx
  for (const [d, f] of [[0.013, 0.7], [0.021, 1.15]] as const) {
    const dl = ctx.createDelay(0.05)
    dl.delayTime.value = d
    const lfo = ctx.createOscillator()
    lfo.frequency.value = f
    const depth = ctx.createGain()
    depth.gain.value = 0.0025
    lfo.connect(depth).connect(dl.delayTime)
    lfo.start()
    input.connect(dl).connect(wet)
  }
  // биткраш: ступенчатая кривая — лёгкая «цифровая» шершавость
  const crush = ctx.createWaveShaper()
  const steps = 48
  const curve = new Float32Array(2048)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1
    curve[i] = Math.round(x * steps) / steps
  }
  crush.curve = curve
  const crushGain = ctx.createGain()
  crushGain.gain.value = 0.22 * fx
  input.connect(crush).connect(crushGain)
  // яркость и компрессия
  const shelf = ctx.createBiquadFilter()
  shelf.type = 'highshelf'
  shelf.frequency.value = 3800
  shelf.gain.value = 3
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -20
  comp.ratio.value = 3
  input.connect(dry)
  for (const n of [dry, wet, crushGain]) n.connect(shelf)
  const out = ctx.createGain()
  out.gain.value = dbToGain(VOICE_LEVEL.trim + VOICE_LEVEL[engine])
  shelf.connect(comp).connect(out)
  return { input: entry, out, wet, crush: crushGain }
}

export type VoiceHooks = {
  /** носитель сказал / написал — она «думает» */
  think(heard: string, source: string): void
  /** в начале ответа: эмоция и жест; source — chat / voice / look (сама заговорила про увиденное) */
  say(emotion: string, anim: string, source: string): void
  /** она смотрит на экран (значок-глаз) */
  looking(on: boolean, reason: string): void
  /** посмотрела и промолчала — но по лицу видно */
  mood(emotion: string): void
  /** она что-то делает на ПК: start / end (ok — получилось ли) */
  act(tool: string, title: string, state: string, ok: boolean): void
  /** призрачный курсор: физические пиксели экрана; kind: move | click | type | hide */
  ghost(x: number, y: number, kind: string): void
  /** карточка «Капри хочет: …» (id < 0 — убрать карточку -id) */
  confirm(id: number, title: string, detail: string, sec: number): void
  /** текст ответа для пузыря: full — всё, что сказано на сейчас; cps — скорость печати */
  text(full: string, cps: number): void
  /** громкость её голоса 0..1 */
  level(v: number): void
  /** ответ закончен (silent — посмотрела и ничего не сказала) */
  done(cost: number, silent: boolean): void
  /** её перебили */
  stopped(): void
  /** её голос сейчас звучит */
  speaking(on: boolean): void
  /** носитель говорит (микрофон слышит речь) */
  hearing(on: boolean): void
  /** пока носителя не было, она чем-то занималась: n записей в её журнале ждут рассказа */
  news(n: number): void
  /** ответ на «он вернулся»: spoke — сейчас сама расскажет, чем занималась */
  welcome(spoke: boolean): void
  /** перевод выделенного готов (Ctrl+Alt+Y) */
  translated?(id: number, r: { text: string; err: string; to: string; by: string; cost: number }): void
  /** занялась своим делом (свой браузер, Word) / закончила */
  self(on: boolean): void
  /** носитель попросил пересесть: next | br | bl | tl | tr | left | right | up | down | hide | show */
  corner(to: string): void
  /** мозг просит лицо сделать что-то самой: come | dance | scene:gopnik */
  cmd(c: string): void
  status(s: {
    up: boolean
    voice?: boolean
    mic?: string
    key?: boolean
    cost?: number
    error?: string
    vision_on?: boolean
    comment_rate?: string
    vision_blacklist?: string[]
    permissions?: Record<string, string>
    autonomy_mode?: number
    news?: number
    /** мозг: что выбрано (main | free), что работает на самом деле, какая бесплатная модель, почему ушли с основного */
    brain?: string
    brain_now?: string
    neural?: boolean
    free_model?: string
    free_error?: string
    why_free?: string
    tts_engine?: string
    tts_now?: string
    win_voice?: boolean
    /** голос по режимам мозга (настройки → Голос) */
    voice_main?: boolean
    voice_free?: boolean
    /** распознавание речи: что выбрано (auto | gpu | cpu) и что работает */
    stt_device?: string
    stt_now?: string
  }): void
}

const b64ToBytes = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

/** Один ответ — один поток mp3 через MediaSource (играет с первых байтов). */
class Reply {
  readonly audio = new Audio()
  private ms = new MediaSource()
  private sb: SourceBuffer | null = null
  private q: Uint8Array[] = []
  private ended = false
  started = false
  lines: string[] = []
  constructor(readonly id: number, private onPlaying: () => void, private onEnded: () => void) {
    this.audio.src = URL.createObjectURL(this.ms)
    this.ms.addEventListener('sourceopen', () => {
      this.sb = this.ms.addSourceBuffer('audio/mpeg')
      this.sb.addEventListener('updateend', () => this.pump())
      this.pump()
    })
    this.audio.addEventListener('playing', () => this.onPlaying())
    this.audio.addEventListener('ended', () => this.onEnded())
  }
  push(bytes: Uint8Array): void {
    this.q.push(bytes)
    this.pump()
  }
  end(): void {
    this.ended = true
    this.pump()
  }
  private pump(): void {
    const sb = this.sb
    if (!sb || sb.updating) return
    const next = this.q.shift()
    if (next) {
      sb.appendBuffer(next as BufferSource)
      if (!this.started) {
        this.started = true
        void this.audio.play().catch(() => undefined)
      }
      return
    }
    if (this.ended && this.ms.readyState === 'open') {
      try {
        this.ms.endOfStream()
      } catch {
        /* уже закрыт */
      }
    }
  }
  stop(): void {
    this.audio.pause()
    URL.revokeObjectURL(this.audio.src)
  }
}

export class Voice {
  private ws: WebSocket | null = null
  private url = ''
  private ctx: AudioContext | null = null
  private input: AudioNode | null = null
  private analyser: AnalyserNode | null = null
  private buf = new Float32Array(1024)
  private reply: Reply | null = null
  private wetGain: GainNode | null = null
  private crushGainNode: GainNode | null = null
  private volGain: GainNode | null = null
  private outGain: GainNode | null = null
  /** громкость её голоса 0..1 (настройки → Голос); рот двигается по звуку до громкости */
  volume = 1
  private replyText = ''
  private speaking = false
  private retry = 0
  /** насколько сильна «цифровая» обработка голоса 0..1 (настройки) */
  fx = 0.45
  up = false

  constructor(private hooks: VoiceHooks) {}

  connect(port: number, token: string): void {
    this.url = `ws://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`
    this.open()
  }

  private open(): void {
    const ws = new WebSocket(this.url)
    this.ws = ws
    ws.onopen = () => {
      this.retry = 0
      this.up = true
    }
    ws.onmessage = (e) => {
      try {
        this.onMsg(JSON.parse(String(e.data)) as Msg)
      } catch (err) {
        console.warn('[voice] bad message', err)
      }
    }
    ws.onclose = () => {
      this.up = false
      this.hooks.status({ up: false })
      this.ws = null
      this.retry = Math.min(this.retry + 1, 8)
      window.setTimeout(() => this.open(), 500 * this.retry)
    }
  }

  send(m: Msg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m))
  }

  chat(text: string): void {
    this.send({ t: 'chat', text })
  }

  /** перебить её (кликом, хоткеем) */
  interrupt(): void {
    this.send({ t: 'stop' })
    this.stopAudio()
  }

  // ---------------------------------------------------------------- звук
  private chain(): AudioNode {
    if (this.input && this.ctx) return this.input
    // общий микшер: голос, музыка и эффекты в одном месте и на одном уровне
    const ctx = mixer.ctx
    this.ctx = ctx
    const c = voiceChain(ctx, this.fx)
    this.wetGain = c.wet
    this.crushGainNode = c.crush
    this.outGain = c.out
    const an = ctx.createAnalyser()
    an.fftSize = 1024
    c.out.connect(an)
    const vol = ctx.createGain()
    vol.gain.value = this.volume
    this.volGain = vol
    c.out.connect(vol).connect(mixer.voiceIn)
    this.analyser = an
    this.input = c.input
    return c.input
  }

  /** engine: fish — голос Fish (ответы, отклики), win — голос Windows; уровень после обработки у них чуть разный */
  private route(audio: HTMLAudioElement, engine: 'fish' | 'win' = 'fish'): void {
    const input = this.chain()
    if (this.outGain) this.outGain.gain.value = dbToGain(VOICE_LEVEL.trim + VOICE_LEVEL[engine])
    mixer.ctx.createMediaElementSource(audio).connect(input)
  }

  /** сила цифровой обработки 0..1 (настройки) */
  setFx(v: number): void {
    this.fx = Math.max(0, Math.min(1, v))
    if (this.wetGain) this.wetGain.gain.value = 0.32 * this.fx
    if (this.crushGainNode) this.crushGainNode.gain.value = 0.22 * this.fx
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v))
    if (this.volGain) this.volGain.gain.value = this.volume * (this.ducked ? 0.3 : 1)
  }
  /** носитель говорит поверх неё — голос приглушён */
  private ducked = false

  /** вызывать каждый кадр: громкость → рот */
  tick(): void {
    const an = this.analyser
    if (!an || !this.speaking) return
    an.getFloatTimeDomainData(this.buf)
    let sum = 0
    for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i]
    this.hooks.level(Math.min(1, Math.sqrt(sum / this.buf.length) * MOUTH_K))
  }

  private setSpeaking(on: boolean): void {
    if (on === this.speaking) return
    this.speaking = on
    mixer.duck(on) // пока говорит — музыка чуть тише
    console.info(`[capri] голос: ${on ? 'говорит (музыка −4 дБ)' : 'замолчала'}`)
    this.send({ t: 'speaking', on })
    this.hooks.speaking(on)
    if (!on) this.hooks.level(0)
  }

  private stopAudio(): void {
    this.reply?.stop()
    this.reply = null
    this.clips = []
    this.clip?.pause()
    this.clip = null
    this.setSpeaking(false)
  }

  // бесплатный голос (Windows): фразы приходят готовыми WAV — играем по очереди через ту же цифровую обработку
  private clips: HTMLAudioElement[] = []
  private clip: HTMLAudioElement | null = null
  private pushClip(bytes: Uint8Array): void {
    const a = new Audio(URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'audio/wav' })))
    this.route(a, 'win')
    this.clips.push(a)
    this.pumpClips()
  }
  private pumpClips(): void {
    if (this.clip) return
    const a = this.clips.shift()
    if (!a) {
      if (!this.reply?.started) this.setSpeaking(false)
      return
    }
    this.clip = a
    const next = (): void => {
      URL.revokeObjectURL(a.src)
      if (this.clip === a) this.clip = null
      this.pumpClips()
    }
    a.addEventListener('playing', () => this.setSpeaking(true))
    a.addEventListener('ended', next)
    a.addEventListener('error', next)
    void a.play().catch(next)
  }

  // ---------------------------------------------------------------- сообщения мозга
  private onMsg(m: Msg): void {
    switch (m.t) {
      case 'hello':
        this.hooks.status({
          ...(m as Record<string, unknown>),
          up: true,
          voice: !!m.voice,
          mic: String(m.mic),
          key: !!m.key,
          cost: Number(m.cost),
          vision_on: m.vision_on !== false,
          comment_rate: String(m.comment_rate ?? 'normal'),
          vision_blacklist: Array.isArray(m.vision_blacklist) ? (m.vision_blacklist as unknown[]).map(String) : [],
          permissions: (m.permissions as Record<string, string>) ?? {},
          autonomy_mode: Number(m.autonomy_mode ?? 2),
          news: Number(m.news ?? 0),
          brain: String(m.brain ?? 'main'),
          brain_now: String(m.brain_now ?? 'main'),
          neural: !!m.neural,
          free_model: String(m.free_model ?? ''),
          free_error: String(m.free_error ?? ''),
          why_free: String(m.why_free ?? ''),
          tts_engine: String(m.tts_engine ?? 'auto'),
          tts_now: String(m.tts_now ?? 'fish'),
          win_voice: !!m.win_voice,
          voice_main: m.voice_main !== false,
          voice_free: m.voice_free !== false,
          stt_device: String(m.stt_device ?? 'auto'),
          stt_now: String(m.stt_now ?? '')
        })
        break
      case 'news':
        this.hooks.news(Number(m.n ?? 0))
        break
      case 'welcome':
        this.hooks.welcome(!!m.spoke)
        break
      case 'translated':
        this.hooks.translated?.(Number(m.id), { text: String(m.text ?? ''), err: String(m.err ?? ''), to: String(m.to ?? ''), by: String(m.by ?? ''), cost: Number(m.cost ?? NaN) })
        break
      case 'self':
        this.hooks.self(!!m.on)
        break
      case 'corner':
        this.hooks.corner(String(m.to ?? 'next'))
        break
      case 'cmd':
        this.hooks.cmd(String(m.cmd ?? ''))
        break
      case 'act':
        this.hooks.act(String(m.tool ?? ''), String(m.title ?? ''), String(m.state ?? ''), m.ok !== false)
        break
      case 'ghost':
        this.hooks.ghost(Number(m.x ?? 0), Number(m.y ?? 0), String(m.kind ?? 'move'))
        break
      case 'confirm':
        this.hooks.confirm(Number(m.id), String(m.title ?? ''), String(m.detail ?? ''), Number(m.sec ?? 40))
        break
      case 'confirm_end':
        this.hooks.confirm(-Number(m.id), '', '', 0)
        break
      case 'step_end':
        // она сказала фразу и принялась за дело: звук этой фразы закончен (следующая придёт отдельно)
        this.reply?.end()
        break
      case 'looking':
        this.hooks.looking(!!m.on, String(m.reason ?? ''))
        break
      case 'mood':
        this.hooks.mood(String(m.emotion ?? ''))
        break
      case 'hear':
        this.hooks.hearing(!!m.on)
        break
      case 'duck': {
        // носитель заговорил поверх неё — она приглушает голос и слушает; замолчал, не перебив, — говорит дальше как было
        this.ducked = !!m.on
        const g = this.volGain
        if (g && this.ctx) {
          const t = this.ctx.currentTime
          g.gain.cancelScheduledValues(t)
          g.gain.setTargetAtTime(this.volume * (this.ducked ? 0.3 : 1), t, this.ducked ? 0.05 : 0.25)
        }
        console.info(`[capri] голос: ${this.ducked ? 'слушаю тебя (тише)' : 'дальше как было'}`)
        break
      }
      case 'think':
        this.stopAudio()
        this.replyText = ''
        this.hooks.think(String(m.heard ?? ''), String(m.source ?? ''))
        break
      case 'filler': {
        // короткий отклик с диска, пока она думает
        const a = new Audio(URL.createObjectURL(new Blob([b64ToBytes(String(m.b64)) as BlobPart], { type: 'audio/mpeg' })))
        this.route(a)
        a.addEventListener('playing', () => this.setSpeaking(true))
        a.addEventListener('ended', () => {
          if (!this.reply?.started) this.setSpeaking(false)
        })
        void a.play().catch(() => undefined)
        break
      }
      case 'say': {
        const id = Number(m.id)
        this.reply?.stop()
        this.replyText = ''
        if (m.voice === false) {
          // без голоса (выключен или «только пузырём») — звуковой поток не нужен
          this.reply = null
          this.setSpeaking(false)
          this.hooks.say(String(m.emotion ?? ''), String(m.anim ?? ''), String(m.source ?? ''))
          break
        }
        const r = new Reply(
          id,
          () => this.setSpeaking(true),
          () => {
            if (this.reply === r) {
              this.reply = null
              this.setSpeaking(false)
            }
          }
        )
        this.route(r.audio)
        this.reply = r
        this.replyText = ''
        this.hooks.say(String(m.emotion ?? ''), String(m.anim ?? ''), String(m.source ?? ''))
        break
      }
      case 'line':
        this.replyText = `${this.replyText} ${String(m.text)}`.trim()
        // текст печатается со скоростью речи (~15 символов в секунду), без голоса — быстрее
        this.hooks.text(this.replyText, this.reply ? 15 : 30)
        break
      case 'audio':
        if (m.mime === 'audio/wav') this.pushClip(b64ToBytes(String(m.b64)))  // голос Windows: фраза целиком
        else if (this.reply && Number(m.id) === this.reply.id) this.reply.push(b64ToBytes(String(m.b64)))
        break
      case 'done':
        this.reply?.end()
        this.hooks.done(Number(m.cost ?? 0), !!m.silent)
        break
      case 'stop':
        this.stopAudio()
        this.hooks.stopped()
        break
      case 'error':
        console.warn('[voice] brain error', m)
        this.hooks.status({ up: true, error: String(m.text ?? '') })
        break
    }
  }
}
