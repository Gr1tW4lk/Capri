// Общий микшер всех её звуков: музыка (появление, вайб), голос, эффекты → мягкий ограничитель → колонки.
// Громкость выровнена «на слух» (EBU R128, LUFS — так меряют YouTube и Spotify): любой трек, голос Fish и голос Windows
// на 100% звучат одинаково громко (−16 LUFS — уровень речи); пока она говорит, музыка тише на 4 дБ — чтобы слова было слышно;
// эффекты — короткие акценты, тише голоса. Замер всей цепочки: tools/preview/audio_mix.py.
import { loudness, dbToGain } from './loudness'
import { beatMap, type BeatMap } from './beats'

/** общий уровень: музыка на 100% и голос на 100% */
export const TARGET_LUFS = -16
/** насколько тише музыка, пока она говорит */
const DUCK_DB = -4
/** пики музыки после выравнивания — не выше −1 дБ (тихий, но «пиковый» трек не будет хрипеть) */
const CEIL = dbToGain(-1)
/** тихий трек поднимаем не больше чем на 12 дБ */
const MAX_BOOST = dbToGain(12)

export type Track = { url: string; buf: AudioBuffer; map: BeatMap; lufs: number; gain: number }

/** ограничитель: до −1 дБ — без изменений (уровни точные), выше — мягко скругляет, чтобы ничего не трещало */
function softClip(): Float32Array<ArrayBuffer> {
  const N = 4097
  const T = 0.9
  const c = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    const a = ((i / (N - 1)) * 2 - 1) * 2 // вход заранее уменьшен вдвое: кривая покрывает −2…+2
    const m = Math.abs(a)
    const y = m <= T ? m : T + (1 - T) * Math.tanh((m - T) / (1 - T))
    c[i] = (Math.sign(a) * y) / 2
  }
  return c
}

function validMap(j: unknown): BeatMap | null {
  const m = j as Partial<BeatMap> | null
  if (!m || !Array.isArray(m.beats) || !Array.isArray(m.downbeats) || !Number.isFinite(m.drop) || !Number.isFinite(m.duration)) return null
  return { beats: m.beats.map(Number), downbeats: m.downbeats.map(Number), drop: Number(m.drop), duration: Number(m.duration) }
}

/** играющий трек: время (для синхронизации с долями), плавное затухание, остановка */
export class Playing {
  private src: AudioBufferSourceNode
  private g: GainNode
  private t0: number
  private wall0 = performance.now()
  ended = false
  constructor(private ctx: AudioContext, readonly track: Track, volume: number, private offset: number, dest: AudioNode) {
    this.src = ctx.createBufferSource()
    this.src.buffer = track.buf
    this.g = ctx.createGain()
    this.g.gain.value = track.gain * Math.max(0, volume)
    this.src.connect(this.g).connect(dest)
    this.t0 = ctx.currentTime
    this.src.onended = () => {
      this.ended = true
      this.g.disconnect()
    }
    this.src.start(this.t0, offset)
  }
  /** секунды от начала трека; если звук не идёт (нет устройства) — по часам, чтобы появление не зависло */
  get time(): number {
    if (this.ctx.state === 'running') return this.ctx.currentTime - this.t0 + this.offset
    return (performance.now() - this.wall0) / 1000 + this.offset
  }
  get playing(): boolean {
    return !this.ended
  }
  /** плавно погасить за ms и остановить */
  fade(ms = 1800): void {
    if (this.ended) return
    const t = this.ctx.currentTime
    const p = this.g.gain
    p.cancelScheduledValues(t)
    p.setValueAtTime(p.value, t)
    p.linearRampToValueAtTime(0, t + ms / 1000)
    try {
      this.src.stop(t + ms / 1000 + 0.05)
    } catch {
      /* уже остановлен */
    }
  }
  stop(): void {
    this.fade(60)
  }
}

export class Mixer {
  private c: AudioContext | null = null
  private bus: { music: GainNode; duck: GainNode; voice: GainNode; sfx: GainNode } | null = null

  get ctx(): AudioContext {
    if (!this.c) {
      const ctx = new AudioContext({ latencyHint: 'interactive' })
      const pre = ctx.createGain()
      pre.gain.value = 0.5
      const clip = ctx.createWaveShaper()
      clip.curve = softClip()
      const post = ctx.createGain()
      post.gain.value = 2
      pre.connect(clip).connect(post).connect(ctx.destination)
      const music = ctx.createGain()
      const duck = ctx.createGain()
      const voice = ctx.createGain()
      const sfx = ctx.createGain()
      music.connect(duck).connect(pre)
      voice.connect(pre)
      sfx.connect(pre)
      this.c = ctx
      this.bus = { music, duck, voice, sfx }
    }
    if (this.c.state === 'suspended') void this.c.resume().catch(() => undefined)
    return this.c
  }
  /** сюда подключается обработанный голос */
  get voiceIn(): AudioNode {
    void this.ctx
    return this.bus!.voice
  }
  /** сюда — звуковые эффекты */
  get sfxIn(): AudioNode {
    void this.ctx
    return this.bus!.sfx
  }
  /** она говорит — музыку приглушить (быстро), замолчала — вернуть (плавно) */
  duck(on: boolean): void {
    if (!this.bus || !this.c) return
    const g = this.bus.duck.gain
    const t = this.c.currentTime
    g.cancelScheduledValues(t)
    g.setTargetAtTime(on ? dbToGain(DUCK_DB) : 1, t, on ? 0.05 : 0.4)
  }

  /**
   * загрузить трек: звук, карта долей (адрес .beats.json, готовая карта или найти самой) и громкость.
   * Хранится только играемый кусок (до конца появления + 3 с) — длинный трек не занимает память.
   */
  async load(url: string, map?: string | BeatMap | null): Promise<Track | null> {
    try {
      const r = await fetch(url)
      if (!r.ok) return null
      const data = await r.arrayBuffer()
      let m: BeatMap | null = map && typeof map === 'object' ? map : null
      if (typeof map === 'string') {
        try {
          const rm = await fetch(map)
          if (rm.ok) m = validMap(await rm.json())
        } catch {
          /* нет карты — найдём доли сами */
        }
      }
      const ctx = this.ctx
      const full = await ctx.decodeAudioData(data)
      if (!m) m = beatMap(full)
      const sr = full.sampleRate
      const keep = Math.min(full.length, Math.ceil((m.duration + 3) * sr))
      let buf = full
      if (keep < full.length) {
        buf = ctx.createBuffer(full.numberOfChannels, keep, sr)
        for (let i = 0; i < full.numberOfChannels; i++) buf.copyToChannel(full.getChannelData(i).subarray(0, keep), i)
      }
      // громкость — по той части, что прозвучит
      const span = Math.min(buf.length, Math.ceil(m.duration * sr))
      const chans = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i).subarray(0, span))
      const L = loudness(chans, sr)
      const gain = Number.isFinite(L.lufs) ? Math.min(dbToGain(TARGET_LUFS - L.lufs), CEIL / Math.max(L.peak, 1e-4), MAX_BOOST) : 1
      console.info(`[capri] звук: ${url.split('/').pop()} · ${L.lufs.toFixed(1)} LUFS, пик ${(20 * Math.log10(Math.max(L.peak, 1e-6))).toFixed(1)} дБ → ${(20 * Math.log10(gain)).toFixed(1)} дБ`)
      return { url, buf, map: m, lufs: L.lufs, gain }
    } catch {
      return null
    }
  }

  /**
   * свой трек носителя: capri://user/<name>.<расширение> (intro — появление, vibe — вайб-моменты).
   * Рядом может лежать <name>.beats.json — готовая карта долей; нет — доли найдутся сами.
   */
  async userTrack(name = 'intro'): Promise<Track | null> {
    for (const ext of ['mp3', 'ogg', 'm4a', 'wav', 'flac']) {
      const tr = await this.load(`capri://user/${name}.${ext}`, `capri://user/${name}.beats.json`)
      if (tr) return tr
    }
    return null
  }

  /** сыграть трек с громкостью ползунка 0..1 (уже выровненный) */
  play(tr: Track, volume: number, offset = 0): Playing {
    void this.ctx
    return new Playing(this.c!, tr, volume, offset, this.bus!.music)
  }
}

export const mixer = new Mixer()
