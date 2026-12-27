// Звуковые эффекты (ТЗ 3.7): глитчи, цифровые щелчки, «бип» по слогам в пузыре — всё синтезируется здесь, без чужих файлов.
// Тихо и коротко; выключаются в настройках → «Музыка и звук», молчат в тихие часы.
import { mixer } from './mixer'
import { dbToGain } from './loudness'

export type SfxKind = 'glitch' | 'zap' | 'blip' | 'pop' | 'thud' | 'click' | 'land'
export const SFX_KINDS: SfxKind[] = ['glitch', 'zap', 'blip', 'pop', 'thud', 'click', 'land']
/**
 * уровень каждого эффекта, дБ (замер: tools/preview/audio_mix.py): на 100% удары (глитч, «зап», «шмяк») ≈ −20 LUFS —
 * на 4–6 дБ тише голоса, мелочь (щелчок, «поп», шаг) — ещё тише, «бип» по слогам — мягкий; пики не выше −3 дБ.
 * Раньше эффекты звучали на 15–30 дБ тише голоса — их почти не было слышно.
 */
export const SFX_LEVEL: Record<SfxKind, number> = { glitch: 10.5, zap: 11, thud: 3.5, pop: 11, land: 14, click: 11.5, blip: 16 }

/** полсекунды белого шума — основа для щелчков и шипения */
export function sfxNoise(ctx: BaseAudioContext): AudioBuffer {
  const n = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.5), ctx.sampleRate)
  const d = n.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return n
}

/** синтез одного эффекта в момент t (секунды контекста) → out */
export function synthSfx(ctx: BaseAudioContext, dest: AudioNode, noiseBuf: AudioBuffer, kind: SfxKind, t: number, pitch = 1): void {
  const out = ctx.createGain()
  out.gain.value = dbToGain(SFX_LEVEL[kind])
  out.connect(dest)
  const env = (g: GainNode, a: number, peak: number, dur: number): void => {
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(peak, t + a)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  }
  const osc = (type: OscillatorType, f0: number, f1: number, dur: number, peak: number): void => {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = type
    o.frequency.setValueAtTime(f0, t)
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
    env(g, 0.004, peak, dur)
    o.connect(g).connect(out)
    o.start(t)
    o.stop(t + dur + 0.02)
  }
  const noise = (dur: number, peak: number, f: number, q = 1): void => {
    const s = ctx.createBufferSource()
    s.buffer = noiseBuf
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = f
    bp.Q.value = q
    const g = ctx.createGain()
    env(g, 0.003, peak, dur)
    s.connect(bp).connect(g).connect(out)
    s.start(t, Math.random() * 0.3)
    s.stop(t + dur + 0.02)
  }
  switch (kind) {
    case 'glitch': {
      // рваные ступеньки — «битый сигнал»
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'square'
      for (let i = 0; i < 6; i++) o.frequency.setValueAtTime(200 + Math.random() * 1400, t + i * 0.018)
      env(g, 0.003, 0.12, 0.12)
      o.connect(g).connect(out)
      o.start(t)
      o.stop(t + 0.14)
      noise(0.09, 0.08, 3000, 0.7)
      break
    }
    case 'zap':
      osc('square', 1400, 160, 0.2, 0.1)
      noise(0.16, 0.1, 2400, 0.6)
      break
    case 'blip':
      osc('square', 1300 * pitch, 1150 * pitch, 0.028, 0.035)
      break
    case 'pop':
      osc('sine', 520, 980, 0.07, 0.16)
      break
    case 'click':
      noise(0.018, 0.25, 4200, 1.4)
      osc('triangle', 900, 600, 0.03, 0.08)
      break
    case 'thud':
      osc('sine', 140, 45, 0.16, 0.35)
      noise(0.06, 0.12, 400, 0.8)
      break
    case 'land':
      osc('sine', 110, 60, 0.08, 0.12)
      break
  }
}

export class Sfx {
  on = true
  volume = 0.4
  private ctx: AudioContext | null = null
  private out: GainNode | null = null
  private noise: AudioBuffer | null = null
  private last: Record<string, number> = {}

  private ensure(): AudioContext | null {
    if (!this.ctx) {
      try {
        // общий микшер: эффекты на одном уровне с голосом и музыкой
        this.ctx = mixer.ctx
        this.out = this.ctx.createGain()
        this.out.connect(mixer.sfxIn)
        this.noise = sfxNoise(this.ctx)
      } catch {
        return null
      }
    }
    void mixer.ctx
    this.out!.gain.value = this.volume
    return this.ctx
  }

  /** gap — не чаще, чем раз в столько секунд (один и тот же звук) */
  play(kind: SfxKind, gap = 0.06, pitch = 1): void {
    if (!this.on || this.volume <= 0) return
    const now = performance.now() / 1000
    if (now - (this.last[kind] ?? 0) < gap) return
    this.last[kind] = now
    const ctx = this.ensure()
    if (!ctx || !this.out || !this.noise) return
    synthSfx(ctx, this.out, this.noise, kind, ctx.currentTime, pitch)
  }
}
