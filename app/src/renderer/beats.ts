// Доли и «дроп» трека без готовой карты (свой трек носителя: %APPDATA%\Capri\music\intro.mp3 и т. п.; загрузка — mixer.ts).
// Темп — автокорреляцией всплесков громкости, фаза — по самым сильным ударам, дроп — где громкость резче всего выросла.
export type BeatMap = { beats: number[]; downbeats: number[]; drop: number; duration: number }

const HOP = 512

/** карта долей по первым ~45 с трека; появление длится до дропа + ~24 с */
export function beatMap(buf: AudioBuffer): BeatMap {
  const sr = buf.sampleRate
  const len = Math.min(buf.length, Math.round(sr * 45))
  const chans = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i))
  const frames = Math.floor(len / HOP)
  const energy = new Float32Array(frames)
  for (let f = 0; f < frames; f++) {
    let s = 0
    for (const ch of chans) for (let i = f * HOP; i < (f + 1) * HOP; i++) s += ch[i] * ch[i]
    energy[f] = Math.log(1e-9 + s / (HOP * chans.length))
  }
  // всплески: насколько громкость выросла по сравнению с прошлым кадром
  const onset = new Float32Array(frames)
  for (let f = 1; f < frames; f++) onset[f] = Math.max(0, energy[f] - energy[f - 1])
  const fps = sr / HOP
  // темп 70–180 BPM: самая похожая на себя задержка; немного предпочитаем 100–130 (так считает ухо)
  let bestLag = Math.round(fps * 0.55)
  let best = -1
  for (let lag = Math.round((fps * 60) / 180); lag <= Math.round((fps * 60) / 70); lag++) {
    let s = 0
    for (let f = lag; f < frames; f++) s += onset[f] * onset[f - lag]
    const bpm = (60 * fps) / lag
    s *= 1 - Math.min(0.25, Math.abs(Math.log2(bpm / 115)) * 0.35)
    if (s > best) {
      best = s
      bestLag = lag
    }
  }
  // фаза: сдвиг, при котором доли попадают на самые сильные всплески
  let phase = 0
  best = -1
  for (let p = 0; p < bestLag; p++) {
    let s = 0
    for (let f = p; f < frames; f += bestLag) s += onset[f]
    if (s > best) {
      best = s
      phase = p
    }
  }
  const period = bestLag / fps
  const dur = len / sr
  const beats: number[] = []
  for (let t = phase / fps; t < dur; t += period) beats.push(+t.toFixed(3))
  // дроп: между 3-й и 16-й секундой — где следующие 2 с громче предыдущих сильнее всего
  const win = Math.round(fps * 2)
  const mean = (a: number, b: number): number => {
    let s = 0
    for (let f = Math.max(0, a); f < Math.min(frames, b); f++) s += energy[f]
    return s / Math.max(1, Math.min(frames, b) - Math.max(0, a))
  }
  let dropF = Math.round(fps * 6)
  best = -Infinity
  for (let f = Math.round(fps * 3); f < Math.min(frames - win, Math.round(fps * 16)); f++) {
    const jump = mean(f, f + win) - mean(f - win, f)
    if (jump > best) {
      best = jump
      dropF = f
    }
  }
  // дроп — на ближайшую долю; сильные доли — каждая 4-я, считая от дропа
  const dropT = dropF / fps
  const di = beats.reduce((bi, b, i) => (Math.abs(b - dropT) < Math.abs(beats[bi] - dropT) ? i : bi), 0)
  const drop = beats[di] ?? dropT
  const downbeats = beats.filter((_, i) => (i - di) % 4 === 0)
  return { beats, downbeats, drop, duration: Math.min(dur, drop + 24) }
}

