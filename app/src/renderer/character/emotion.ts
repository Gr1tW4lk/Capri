// Система эмоций Капри. Эмоция — не случайная картинка, а состояние: у неё есть причина, сила и время.
//
//   событие  — реакция на то, что случилось (ткнули, погладили, вернулся, сказала что-то). Сильная, но остывает.
//   занятие  — эмоция текущего дела (танцует — весело, спит — спит). Держится, пока дело идёт.
//   фон      — из настроения (радость, скука, энергия, раздражение). Меняется медленно и с запасом (гистерезис).
//
// Побеждает верхний живой слой: событие → занятие → фон. Сменить эмоцию можно не раньше, чем через MIN_DWELL —
// кроме сильных реакций (испуг, злость): они по делу и сразу. Смена эмоции = моргание (переход не «щёлкает»).
// Рот во время речи открывается/закрывается по слогам, но эмоция (глаза, форма рта) остаётся той же.
import { FACES, type Face } from './design'

export type MoodView = { happy: number; energy: number; annoy: number; boredom: number }

type Layer = { key: string; face: Face; strength: number; hold: number; t: number; scripted?: boolean }

/** минимум, сколько эмоция держится на лице, прежде чем её сменит более слабая причина */
const MIN_DWELL = 1.2
/** сколько секунд настроение должно «настояться», чтобы сменить фон */
const BASE_STABLE = 4
/** не чаще, чем раз в столько секунд меняется фон */
const BASE_GAP = 10
/** за сколько секунд остывает событие после своего срока */
const FADE = 1.6

/** как эмоция называется в теге реплики */
export const EMO_LABEL: Record<string, string> = {
  neutral: 'спокойно', content: 'довольна', happy: 'весело', joy: 'в восторге', playful: 'игриво', smug: 'дерзко',
  surprised: 'удивлена', shock: 'в шоке', angry: 'злится', grumpy: 'ворчит', sad: 'грустит', bored: 'скучает',
  sleepy: 'сонная', asleep: 'спит', love: 'нежно', shy: 'смущена', dizzy: 'кружится', knocked: 'нокаут',
  focus: 'сосредоточена', yawn: 'зевает', cat: 'мурлычет'
}

/** какой рот открывать во время речи — под характер эмоции */
const TALK_OPEN: Record<string, string> = { grin: 'grin', smile: 'open', cat: 'open', teeth: 'teeth', frown: 'o', flat: 'o', smug: 'open', wavy: 'o', tongue: 'open', yawn: 'yawn' }

function resolve(name: string | Face): { key: string; face: Face } {
  if (typeof name !== 'string') return { key: `${name.eyes}/${name.mouth}${name.blush ? '+' : ''}`, face: name }
  return { key: name, face: FACES[name] ?? FACES.neutral }
}

export class Emotion {
  private now = 0
  private ev: Layer | null = null
  private act: Layer | null = null
  private actId = ''
  private baseKey = 'neutral'
  private baseCand = 'neutral'
  private baseCandSince = 0
  private baseChanged = -1e9
  private shownKey = 'neutral'
  private shownFace: Face = FACES.neutral
  private shownSince = 0
  private changedFlag = false
  private talkUntil = 0
  /** громкость её голоса сейчас (0..1) — рот открывается по звуку, а не по таймеру */
  private level = 0
  private levelAt = -1
  private mouthOpen = false
  private peak = 0.1

  constructor(private mood: () => MoodView) {}

  /** имя показанной эмоции */
  get key(): string {
    return this.shownKey
  }
  get face(): Face {
    return this.shownFace
  }
  get label(): string {
    return EMO_LABEL[this.shownKey] ?? ''
  }
  /** эмоция сменилась с прошлого вызова (для моргания на переходе) */
  takeChanged(): boolean {
    const c = this.changedFlag
    this.changedFlag = false
    return c
  }
  get talking(): boolean {
    return this.now < this.talkUntil
  }

  /** Событие: почувствовать эмоцию. strength 0..1 (≥0.75 — сразу, без ожидания), hold — сколько держать, с. */
  feel(name: string | Face, strength = 0.6, hold = 2): void {
    const { key, face } = resolve(name)
    const cur = this.ev
    if (cur && key !== cur.key && strength < this.weight(cur)) return // слабее текущей реакции — не перебивает
    this.ev = { key, face, strength, hold, t: this.now }
  }

  /** Успокоиться: снять реакцию (например, после конца сцены). */
  settle(): void {
    this.ev = null
  }

  /**
   * Эмоция занятия. Вызывать каждый кадр. id — что за занятие: пока id тот же, слой не перезапускается.
   * scripted — сценка из нескольких лиц (чих, потягушки): каждое лицо в ней — по делу, ждать не нужно.
   */
  activity(name: string | Face | undefined | null, id: string, scripted = false): void {
    if (!name) {
      if (this.actId !== id) {
        this.act = null
        this.actId = id
      }
      return
    }
    const { key, face } = resolve(name)
    if (this.act && this.actId === id && this.act.key === key) return
    this.actId = id
    this.act = { key, face, strength: 0.45, hold: 1e9, t: this.now, scripted }
  }

  /** Громкость голоса (из анализатора звука). */
  voiceLevel(v: number): void {
    this.level = v
    this.levelAt = this.now
    this.peak = Math.max(v, this.peak * 0.985, 0.05) // пики слогов медленно остывают
  }

  /** Сказать что-то длительностью sec — рот двигается, эмоция та же. */
  speak(sec: number): void {
    this.talkUntil = Math.max(this.talkUntil, this.now + sec)
  }

  update(dt: number): void {
    this.now += dt
    // фон: кандидат должен продержаться BASE_STABLE, а фон — не меняться чаще BASE_GAP
    const cand = this.moodKey()
    if (cand !== this.baseCand) {
      this.baseCand = cand
      this.baseCandSince = this.now
    }
    if (cand !== this.baseKey && this.now - this.baseCandSince >= BASE_STABLE && this.now - this.baseChanged >= BASE_GAP) {
      this.baseKey = cand
      this.baseChanged = this.now
    }
    if (this.ev && this.weight(this.ev) <= 0.05) this.ev = null

    let want: { key: string; face: Face }
    let urgent = false
    if (this.ev) {
      want = this.ev
      urgent = this.ev.strength >= 0.75 && this.now - this.ev.t < 0.2
    } else if (this.act) {
      want = this.act
      urgent = !!this.act.scripted
    } else want = resolve(this.baseKey)

    if (want.key !== this.shownKey && (urgent || this.now - this.shownSince >= MIN_DWELL)) {
      this.shownKey = want.key
      this.shownFace = want.face
      this.shownSince = this.now
      this.changedFlag = true
    }
  }

  /** Лицо для кадра: эмоция + движение рта при речи. */
  render(frame: number): Face {
    const f = this.shownFace
    if (this.now - this.levelAt < 0.25) {
      // по звуку: открыт, пока громко (с запасом, чтобы не дрожал)
      // открыт на «ударе» слога, закрыт в провалах между ними — порог от недавних пиков громкости
      this.mouthOpen = this.mouthOpen ? this.level > this.peak * 0.42 : this.level > this.peak * 0.62
      return this.mouthOpen ? { ...f, mouth: TALK_OPEN[f.mouth] ?? 'open' } : f
    }
    if (!this.talking) return f
    // слоги неровные: 2–3 кадра открыт, 1–2 закрыт
    const open = (frame * 7 + (frame >> 2)) % 5 < 3
    return open ? { ...f, mouth: TALK_OPEN[f.mouth] ?? 'open' } : f
  }

  private weight(l: Layer): number {
    const age = this.now - l.t
    if (age <= l.hold) return l.strength
    return l.strength * Math.max(0, 1 - (age - l.hold) / FADE)
  }

  /** фон из настроения — пороги входа и выхода разные, чтобы не дёргалось на границе */
  private moodKey(): string {
    const m = this.mood()
    const b = this.baseKey
    if (m.annoy > (b === 'grumpy' ? 0.38 : 0.55)) return 'grumpy'
    if (m.energy < (b === 'sleepy' ? 0.26 : 0.18)) return 'sleepy'
    if (m.boredom > (b === 'bored' ? 0.62 : 0.78)) return 'bored'
    if (m.happy < (b === 'sad' ? -0.18 : -0.32)) return 'sad'
    if (m.happy > (b === 'content' ? 0.42 : 0.58)) return 'content'
    return 'neutral'
  }
}
