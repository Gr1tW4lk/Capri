// Громкость «на слух» по EBU R128 / ITU-R BS.1770-4 — так её меряют YouTube и Spotify (в LUFS).
// K-фильтр (полка +4 дБ над 1,7 кГц и срез ниже 38 Гц), блоки по 400 мс с шагом 100 мс, пороги −70 и −10 LU.
// Нужна, чтобы музыка (своя, любая), голос и эффекты звучали на одном уровне.

export type Loud = {
  /** интегральная громкость, LUFS (−Infinity — тишина) */
  lufs: number
  /** самый громкий отсчёт, 0..1 и выше */
  peak: number
  /** самый громкий момент (окно 400 мс), LUFS — для коротких звуков */
  momentary: number
}

type Coef = [number, number, number, number, number] // b0 b1 b2 a1 a2 (a0 = 1)

/** коэффициенты K-фильтра под любую частоту дискретизации (как в pyloudnorm) */
function kCoefs(sr: number): [Coef, Coef] {
  // полка «голова человека»
  const G = 3.999843853973347
  let Q = 0.7071752369554196
  let fc = 1681.974450955533
  const A = Math.pow(10, G / 40)
  let w0 = (2 * Math.PI * fc) / sr
  let alpha = Math.sin(w0) / (2 * Q)
  let c = Math.cos(w0)
  const sa = 2 * Math.sqrt(A) * alpha
  let a0 = A + 1 - (A - 1) * c + sa
  const shelf: Coef = [
    (A * (A + 1 + (A - 1) * c + sa)) / a0,
    (-2 * A * (A - 1 + (A + 1) * c)) / a0,
    (A * (A + 1 + (A - 1) * c - sa)) / a0,
    (2 * (A - 1 - (A + 1) * c)) / a0,
    (A + 1 - (A - 1) * c - sa) / a0
  ]
  // срез низа (RLB)
  Q = 0.5003270373238773
  fc = 38.13547087602444
  w0 = (2 * Math.PI * fc) / sr
  alpha = Math.sin(w0) / (2 * Q)
  c = Math.cos(w0)
  a0 = 1 + alpha
  const hp: Coef = [(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, (-2 * c) / a0, (1 - alpha) / a0]
  return [shelf, hp]
}

/** квадраты K-взвешенного сигнала одного канала, сложенные по 100-мс кускам */
function chunkPower(x: Float32Array, step: number, [s, h]: [Coef, Coef]): Float64Array {
  const n = Math.floor(x.length / step)
  const out = new Float64Array(n)
  let x1 = 0, x2 = 0 // вход
  let y1 = 0, y2 = 0 // выход полки = вход среза
  let z1 = 0, z2 = 0 // выход среза
  for (let k = 0; k < n; k++) {
    let acc = 0
    for (let i = k * step, e = i + step; i < e; i++) {
      const v = x[i]
      const y = s[0] * v + s[1] * x1 + s[2] * x2 - s[3] * y1 - s[4] * y2
      const z = h[0] * y + h[1] * y1 + h[2] * y2 - h[3] * z1 - h[4] * z2
      x2 = x1
      x1 = v
      y2 = y1
      y1 = y
      z2 = z1
      z1 = z
      acc += z * z
    }
    out[k] = acc
  }
  return out
}

/**
 * громкость сигнала: каналы (1 или 2) → LUFS.
 * Моно играется в обе колонки — поэтому считается как два одинаковых канала (+3 дБ), как его и услышат.
 */
export function loudness(chans: Float32Array[], sr: number): Loud {
  const step = Math.round(sr * 0.1)
  const coefs = kCoefs(sr)
  let peak = 0
  for (const ch of chans) for (let i = 0; i < ch.length; i++) {
    const a = Math.abs(ch[i])
    if (a > peak) peak = a
  }
  const per = chans.map((ch) => chunkPower(ch, step, coefs))
  const weight = chans.length === 1 ? 2 : 1
  const n = per[0]?.length ?? 0
  // блок 400 мс = 4 куска по 100 мс
  const blocks: number[] = []
  for (let k = 0; k + 4 <= n; k++) {
    let z = 0
    for (const p of per) z += p[k] + p[k + 1] + p[k + 2] + p[k + 3]
    blocks.push((z * weight) / (4 * step))
  }
  const L = (z: number): number => -0.691 + 10 * Math.log10(z)
  if (!blocks.length) {
    // короче 400 мс — один блок на всё
    let z = 0
    for (const p of per) for (let k = 0; k < n; k++) z += p[k]
    const v = n ? L((z * weight) / (n * step)) : -Infinity
    return { lufs: v, peak, momentary: v }
  }
  const momentary = L(Math.max(...blocks))
  const abs = blocks.filter((z) => L(z) > -70)
  if (!abs.length) return { lufs: -Infinity, peak, momentary }
  const rel = L(abs.reduce((a, b) => a + b, 0) / abs.length) - 10
  const gated = abs.filter((z) => L(z) > rel)
  return { lufs: L(gated.reduce((a, b) => a + b, 0) / gated.length), peak, momentary }
}

export const dbToGain = (db: number): number => Math.pow(10, db / 20)
