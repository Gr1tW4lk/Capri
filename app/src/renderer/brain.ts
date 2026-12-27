// Поведение героини: потребности и настроение, умный выбор занятий по ситуации на ПК,
// реакции на события Windows и мышку, физика и связка с анимацией.
import { Player } from './character/anims'
import { C, type Face } from './character/design'
import { Emotion } from './character/emotion'
import { CLIPS, type Clip } from './character/anims'
import { Rig } from './character/rig'
import { Fx } from './fx'
import type { SceneKind, SceneOpts, Stage } from './stage'
import { GADGET_ACTS, privateWindow, showEye } from './gadgets'
import type { Pixel } from './pixel'
import type { SenseEvent, Senses } from './senses'
import { Body, World, type Platform } from './world'
import { BONUS, MORE_LINES } from './lines'

export const S = 0.5 // пикселей на единицу рисунка (рост ~185 px)
const HANG = 352 * S // от кистей (руки вверх) до линии ступней
const rnd = (a: number, b: number): number => a + Math.random() * (b - a)
const pick = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)]
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v))

type Mood = { happy: number; energy: number; affection: number; annoy: number; boredom: number; social: number; curiosity: number }
type Spot = { p: Platform; x: number }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Act = { name: string; t: number; dur: number; d: Record<string, any> }
export type Def = {
  enter?: (c: Capri, a: Act) => void
  update?: (c: Capri, a: Act, dt: number) => boolean | void
  exit?: (c: Capri, a: Act) => void
  reaction?: boolean
}

// Все реплики — свои.
const LINES: Record<string, string[]> = {
  greet: ['Йо! Я тут.', 'Загрузка завершена. Я живая!', 'Приве-ет! Скучал?'],
  poke1: ['Эй!', 'Ай!', 'Чего тыкаешь?'],
  poke2: ['Щекотно же!', 'Хи-хи, перестань!'],
  poke3: ['Так, хватит.', 'Ещё раз — и обижусь.'],
  poke4: ['Ну всё!', 'Всё, ты доигрался!'],
  dodge: ['Не поймаешь!', 'Мимо!', 'Глюк-глюк, и меня нет!'],
  pet: ['Мрр… ещё.', 'Ладно, это приятно.', 'Хм… продолжай.'],
  petNo: ['Не трогай, я злая!', 'Руки!'],
  grabFun: ['Уи-и-и!', 'Покатай меня!', 'Выше!'],
  grab: ['Эй, поставь!', 'Ва-а-а!', 'Куда несёшь?!'],
  dizzy: ['Всё… кру-ужится…', 'Мир шатается…', 'Где верх?..'],
  throwFun: ['Ещё! Ещё!', 'Вот это полёт!'],
  throwHurt: ['Ай! Больно вообще-то.', 'Пиксели отбила…'],
  bored: ['Скучно-о…', 'Поиграем?', 'Эй, обрати на меня внимание!'],
  wake: ['А? Я не спала!', 'Пять минуточек…', 'М-м? Что?'],
  caught: ['Поймала!', 'Попался!', 'Я быстрее!'],
  highfive: ['Дай пять! Йес!', 'Отлично!', 'Команда!'],
  peek: ['Ку-ку!', 'Я тебя вижу!'],
  hack: ['Взламываю… ничего. Просто красиво.', 'Пишу вирус… шучу.', 'Код сам себя не напишет.'],
  sneeze: ['Апчхи! Ой, глюкнула.', 'Апчхи! Кто-то меня вспоминает.'],
  night: ['Звёзды сегодня яркие.', 'Ночью экран такой уютный.'],
  wave: ['Привет-привет!', 'Йо!'],
  chase: ['Сейчас поймаю!', 'Стой, курсор!'],
  dance: ['Танцуем!', 'Ритм пошёл!'],
  danceMusic: ['О, музыка! Танцуем!', 'Этот бит качает!', 'Сделай погромче!'],
  sulk: ['Хмф.', 'Не разговариваю.'],
  spin: ['Уиии!', 'Я юла!'],
  // по программам
  code: ['О, код. Только не ломай прод.', 'Опять баги ловишь?', 'Скомпилируется с первого раза? Ставлю на нет.', 'Я посижу тут, посмотрю, как ты кодишь.'],
  terminal: ['Хакер, да?', 'Зелёные буковки бы сюда.', 'Только ничего не удаляй, ладно?'],
  browser: ['Что ищем?', 'Опять сто вкладок?', 'Покажи что-нибудь интересное!'],
  video: ['Что смотрим?', 'Я тоже посмотрю!', 'Тсс, кино.'],
  office: ['Пишешь роман?', 'Таблички… обожаю клеточки.', 'Скучные документы, да?'],
  chat: ['С кем болтаешь?', 'Передай привет от меня!', 'Сплетничаешь?'],
  music: ['О, плеер! Включай что-нибудь бодрое.', 'Музыку выбираешь?'],
  explorer: ['Наводишь порядок?', 'Сколько же тут папок…'],
  creative: ['Ого, творишь!', 'Красиво получается.'],
  ai: ['Ты что, болтаешь с другим ИИ?!', 'Эй, я тоже ИИ вообще-то.'],
  launcher: ['Во что играем?', 'О, игрушки!'],
  other: ['Что это у тебя?', 'Интересно…'],
  // события ПК
  returned: ['О, вернулся!', 'Наконец-то! Я скучала.', 'С возвращением!'],
  returnedLong: ['Ты где был так долго?!', 'Я уже думала, ты меня бросил.'],
  morning: ['Доброе утро!', 'Утро! Кофе уже был?'],
  lateNight: ['Уже ночь. Может, спать?', 'Глаза не устали?'],
  breakTime: ['Ты уже давно без перерыва. Потянись со мной!', 'Перерыв! Глаза отдохнут.'],
  windowGone: ['Эй! Я же тут сидела!', 'Кто убрал пол?!'],
  windowNew: ['О, новое окно!', 'Что там открылось?'],
  jolt: ['Эй, аккуратнее!', 'Землетрясение!'],
  backFromGame: ['Ну как, выиграл?', 'Я тут подождала.'],
  backFromVideo: ['Как кино?', 'Что-то интересное было?'],
  ride: ['Поехали!', 'Я теперь на курсоре!', 'Вези меня!'],
  rideFall: ['Эй, помедленнее!', 'Ва-а-а!'],
  possess: ['Это окно теперь моё!', 'Захват окна завершён.', 'Подключилась!'],
  knock: ['Тук-тук! Есть кто?', 'Эй, ты там?'],
  graffiti: ['Шедевр!', 'Подпишусь в углу.', 'Искусство!'],
  cpu: ['Жарко тут… комп пыхтит.', 'Процессор кипит!'],
  loud: ['Ай, громко!', 'Мои уши!'],
  hang: ['Держусь!', 'Ух, чуть не упала!']
}

// часть 2 банка (lines.ts): дописываем варианты к тем же поводам
for (const [k, more] of [...Object.entries(MORE_LINES), ...Object.entries(BONUS)]) (LINES[k] ??= []).push(...more)

const QUIET_OK = new Set(['returned', 'returnedLong', 'breakTime', 'morning', 'lateNight', 'windowGone'])
const GRAFFITI = ['star', 'heart', 'smile', 'bolt', 'spiral', 'hi', 'crown', 'cat', 'sign']

export class Capri {
  readonly rig = new Rig()
  readonly player = new Player()
  /** эмоции: меняются по делу, держатся и остывают (character/emotion.ts) */
  readonly emotion = new Emotion(() => this.mood)
  readonly body: Body
  senses: Senses | null = null
  windowOp: ((kind: string, id: string) => void) | null = null
  /** большие сцены (врезки, окно с лицом, манга…) */
  stage: Stage | null = null
  /** пиксельный слой (её гаджеты и эффекты) */
  pix: Pixel | null = null
  /** снимок куска экрана (в памяти, на диск не пишется) */
  grab: ((r: { x: number; y: number; w: number; h: number }) => Promise<HTMLImageElement | null>) | null = null
  /** участок экрана, который сейчас ловит мышь (дыра от бластера, полароид) */
  hot: { x: number; y: number; w: number; h: number; click: () => void } | null = null
  /** идёт разговор голосом/чатом (думает или говорит) — свои реплики молчат */
  voiceActive = false
  /** когда последний раз шёл разговор (он говорил ей / она отвечала): 30 с после — никуда не убегает */
  convoAt = -1e9
  voiceSpeaking = false
  /** можно ли ей шалить с окнами (лёгкая тряска) */
  chaos = true
  /** режим самостоятельности: 0 — сон (только отвечает), 1 — тихая (гуляет, после «СТОП»), 2 — живая, 3 — хаос (шалит чаще) */
  mode: 0 | 1 | 2 | 3 = 2
  /** для мозга: quiet — сама на экран не смотрит и ничего не открывает */
  get autonomy(): 'live' | 'quiet' {
    return this.mode >= 2 && !this.focusOn && !this.quietHours ? 'live' : 'quiet'
  }
  /** игровой режим: она «на связи» плашкой в углу (comm.ts); тогда её значки и пузырь — у плашки, а человечек не выходит */
  commAnchor: (() => [number, number]) | null = null
  /** она занята своим делом в своём браузере / Word (пока носителя нет) */
  selfBusy = false
  /** спросить мозг, есть ли что рассказать вернувшемуся носителю; false — мозга нет, здороваемся сами */
  askWelcome: ((awaySec: number) => boolean) | null = null
  private pendingReturn: number | null = null
  private returnTimer = 0
  /** большие сцены разрешены (настройки) */
  scenesOn = true
  /** зрение включено (настройки / Ctrl+Alt+B) — без него сама на экран не заглядывает */
  visionOn = true
  /** попросить мозг взглянуть на экран («любопытно, чем он занят») — лимиты считает мозг */
  requestLook: (() => void) | null = null
  /** сейчас смотрит на экран (значок-глаз над головой) */
  looking = false
  private lookOff = 0
  /** где сейчас её призрачный курсор (экранные px) — туда она показывает, пока работает */
  ghostAt: [number, number] | null = null
  mood: Mood = { happy: 0.4, energy: 0.85, affection: 0.35, annoy: 0, boredom: 0.2, social: 0.3, curiosity: 0.5 }
  act: Act = { name: 'hidden', t: 0, dur: 1e9, d: {} }
  cursor = { x: -999, y: -999, vx: 0, vy: 0, moved: 0, samples: [] as [number, number, number][] }
  visible = false
  glitchFrames = 0
  interactive = false
  hoverBody = false
  hoverHead = false
  bobFrames = 0
  private frame = 0
  private lastSpeech = 0
  private blinkAt = performance.now() + 2500
  private blinkFrames = 0
  private pokes: number[] = []
  private pet = { dir: 0, lastX: 0, flips: [] as number[], last: 0 }
  private press: { x: number; y: number; t: number; off: [number, number] } | null = null
  private shakes: number[] = []
  private dizzy = false
  private wheelSpin = 0
  private wheelAt = 0
  private hoverSince = 0
  private nowS = 0
  private prevY = 0
  private lastDone: Record<string, number> = {}
  private history: string[] = []
  private knownWindows = new Set<string>()
  private lastJoltTalk = 0

  constructor(
    private world: World,
    readonly fx: Fx,
    private sayFn: (text: string) => void,
    private setInteractiveFn: (on: boolean) => void
  ) {
    this.body = new Body(world)
    this.rig.svg.style.width = `${340 * S}px`
    this.rig.svg.style.height = `${500 * S}px`
    document.body.appendChild(this.rig.svg)
    this.rig.dissolve(1, 1)
  }

  // ---------- помощники ----------
  get now(): number {
    return this.nowS
  }
  /** человек занят (печатает, читает, смотрит) — не шумим */
  get quiet(): boolean {
    if (this.focusOn || this.quietHours) return true // фокус / тихие часы: не болтает и ничего не затевает
    const st = this.senses?.state
    return st === 'typing' || st === 'watching' || st === 'gaming'
  }
  /** режим фокуса (помодоро) идёт — тише воды, сама ничего не затевает */
  focusOn = false
  /** тихие часы (настройки → Поведение): то же, что фокус, плюс без звука */
  quietHours = false
  /** внешний вид (настройки): размер 0.8–1.3, сила глитчей 0–1, скорость движения 0.6–1.5 */
  size = 1
  glitchK = 1
  speedK = 1

  // ---------- бонусы: события ПК (main/pc.ts, pcwatch.ts) ----------
  onPc(e: { kind: string; [k: string]: unknown }): void {
    if (!this.visible || this.mode === 0 || this.voiceActive || this.selfBusy) return
    const a = this.act.name
    if (ACTS[a]?.reaction || ['grabbed', 'thrown', 'hang', 'teleport', 'hiddenFs', 'scene'].includes(a)) return
    const since = this.nowS - (this.lastDone['pc:' + e.kind] ?? -1e9)
    if (since < 20) return // флешку дёргают туда-сюда — не тараторим
    this.lastDone['pc:' + e.kind] = this.nowS
    // важное (перегрев, батарея садится) — всегда; остальное — когда ты не занят
    const important = e.kind === 'gpuHot' || e.kind === 'batteryLow'
    if (!important && (this.quiet || this.mode <= 1)) return
    const line = (key: string): string => pick(LINES[key] ?? [key]).replace('{type}', String(e.type ?? 'флешка')).replace('{drive}', String(e.drive ?? '')).replace('{temp}', String(e.temp ?? '')).replace('{level}', String(e.level ?? ''))
    switch (e.kind) {
      case 'usb':
        if (e.on) {
          this.emote('!')
          this.showFace('surprised', 2)
          this.say(line('usbIn'))
          this.start('lookAround')
        } else {
          this.say(line('usbOut'))
          this.start('wave')
        }
        break
      case 'power':
        this.showFace(e.ac ? 'happy' : 'shock', 2)
        this.say(line(e.ac ? 'acOn' : 'acOff'))
        if (e.ac) this.start('peace')
        break
      case 'batteryLow':
        this.showFace('shock', 3)
        this.emote('sweat')
        this.say(line('batteryLow'))
        break
      case 'headset':
        this.showFace(e.on ? 'happy' : 'content', 2)
        this.say(line(e.on ? 'headsetIn' : 'headsetOut'))
        if (e.on) this.start('dance')
        break
      case 'gpuHot':
        this.start('fan', { say: line('gpuHot') })
        break
    }
  }
  speak(key: string, chance = 1, force = false): void {
    if (this.act.name === 'scene' || this.voiceActive) return // говорит сама крупная Капри, не человечек
    if (!force && this.quiet && !QUIET_OK.has(key)) return
    if (!force && this.mode <= 1) chance *= 0.35 // тихая: говорит редко
    if (!force && (Math.random() > chance || this.nowS - this.lastSpeech < 5)) return
    this.lastSpeech = this.nowS
    this.sayFn(pick(LINES[key] ?? [key]))
  }
  /** реакция-эмоция: сила 0.8 — заметная, держится sec секунд */
  showFace(name: string | Face, sec = 1.5, strength = 0.8): void {
    this.emotion.feel(name, strength, sec)
  }
  /** сказать готовую фразу (пузырём) */
  say(text: string): void {
    if (this.act.name === 'scene') return
    this.lastSpeech = this.nowS
    this.sayFn(text)
  }
  // ---------- разговор (мозг на Haiku, voice.ts)
  /** носитель что-то сказал/написал — она слушает и думает */
  onThink(_heard: string, _source: string): void {
    this.voiceActive = true
    this.convoAt = this.nowS
    this.touched()
    if (!this.visible) return
    // ты заговорил — важнее большой сцены: сворачивает её и собирается к тебе
    if (this.act.name === 'scene') this.start('idle')
    // позвали, а она спала / валялась — просыпается и поворачивается
    if (['sleep', 'lie', 'sulk', 'stargaze', 'hack'].includes(this.act.name)) {
      this.showFace('surprised', 0.8, 0.85)
      this.emote('!')
      this.start('idle')
      this.mood.energy = Math.max(this.mood.energy, 0.35)
    } else {
      this.emote('dots')
      this.showFace('focus', 1.2, 0.5)
    }
    this.faceTo(this.cursor.x)
  }
  /** она смотрит на экран: значок-глаз над головой, поворачивается к активному окну */
  onLooking(on: boolean, _reason = ''): void {
    window.clearTimeout(this.lookOff)
    this.looking = on
    showEye(this, on && this.visible)
    if (!on || !this.visible) return
    // страховка: мозг не ответил — глаз сам закроется
    this.lookOff = window.setTimeout(() => this.onLooking(false), 12000)
    const fg = this.senses?.ctx.fg
    if (fg && !['grabbed', 'thrown', 'falling', 'teleport', 'hang'].includes(this.act.name)) this.faceTo((fg.l + fg.r) / 2)
    this.showFace('focus', 2.5, 0.5)
  }
  /** она что-то делает на ПК (Word, браузер…): встаёт в рабочую позу; закончила — искра или «ой» */
  onAct(tool: string, state: string, ok: boolean): void {
    if (!this.visible) return
    const blocked = ['grabbed', 'thrown', 'falling', 'teleport', 'hang', 'scene', 'hiddenFs'].includes(this.act.name)
    if (state === 'start') {
      if (!blocked) this.start('working', { tool })
    } else if (this.act.name === 'working') {
      this.emote(ok ? 'spark' : 'sweat')
      this.showFace(ok ? 'smug' : 'dizzy', 1.6, 0.7)
      this.start('idle')
    }
  }
  /** мозг сообщил: она занялась своим делом (пока носителя нет) / закончила */
  onSelf(on: boolean): void {
    this.selfBusy = on
    if (!this.visible) return
    const blocked = ['grabbed', 'thrown', 'falling', 'teleport', 'hang', 'scene', 'hiddenFs'].includes(this.act.name)
    if (on) {
      if (!blocked) this.start('working', { tool: 'self' })
    } else if (this.act.name === 'working') this.start('idle')
  }
  /** мозг ответил на «он вернулся»: spoke — расскажет сама, чем занималась; иначе здороваемся по-старому */
  onWelcome(spoke: boolean): void {
    if (this.pendingReturn === null) return
    const sec = this.pendingReturn
    this.pendingReturn = null
    window.clearTimeout(this.returnTimer)
    this.greetBack(sec, spoke)
  }
  private greetBack(awaySec: number, told: boolean): void {
    if (!this.visible || ['grabbed', 'thrown', 'hiddenFs', 'scene'].includes(this.act.name)) return
    if (told) {
      // «пока тебя не было, я…» — подбегает и машет, а говорит уже мозг
      this.start('greet', { long: awaySec > 900, silent: true })
      return
    }
    if (this.mode >= 2 && awaySec > 900 && Math.random() < 0.7) {
      const ok = this.scene('bigsit', { lines: [{ t: 'Наконец-то! Я уже думала, ты меня бросил.', e: 'joy' }, { t: 'Ладно, прощаю. Садись, работай.', e: 'content' }] })
      if (ok) return
    }
    if (this.mode >= 2 && Math.random() < 0.45 && this.scene('facewin', { lines: [pick([{ t: 'О, вернулся! Я тут присмотрела за экраном.', e: 'happy' }, { t: 'С возвращением! Я никуда не делась.', e: 'content' }, { t: 'Тук-тук. Ты где пропадал?', e: 'playful' }])] })) return
    this.start('greet', { long: awaySec > 900 })
  }
  /** начало ответа: эмоция и жест от модели (source: chat / voice / look) */
  onSay(emotion: string, anim: string, source = ''): void {
    this.voiceActive = true
    if (source !== 'look') this.convoAt = this.nowS
    if (emotion) this.emotion.feel(emotion, 0.8, 4)
    if (!this.visible) return
    // сама заговорила про увиденное, а до этого дремала/валялась — приподнимается
    if (source === 'look' && ['lie', 'sulk', 'stargaze'].includes(this.act.name)) this.start('idle')
    const busy = ACTS[this.act.name]?.reaction || ['grabbed', 'thrown', 'hang', 'teleport', 'falling', 'scene', 'gadgetErase', 'gadgetFish', 'gadgetPhoto', 'working'].includes(this.act.name)
    // в игре говорит из плашки «на связи» — человечек поверх игры не вылезает
    if (!busy && !(this.commAnchor && this.act.name === 'hiddenFs')) this.start('talk', { anim })
  }
  /** ответ сказан до конца */
  onSpoken(): void {
    if (this.nowS - this.convoAt < 60) this.convoAt = this.nowS
    window.setTimeout(() => {
      if (!this.voiceSpeaking) this.voiceActive = false
    }, 400)
  }
  /** носитель заговорил (микрофон) — поворачивается и слушает */
  onHearing(on: boolean): void {
    if (!on || !this.visible) return
    if (this.nowS - this.convoAt < 30) this.convoAt = this.nowS // он отвечает ей — разговор продолжается
    this.faceTo(this.cursor.x)
    if (!this.voiceActive) this.emote('?')
  }
  /** говорит sec секунд — двигается рот */
  talk(sec: number): void {
    this.emotion.speak(sec)
  }
  glitch(frames: number): void {
    frames = Math.round(frames * this.glitchK) // сила глитчей (настройки): 0 — без мигания
    this.glitchFrames = Math.max(this.glitchFrames, frames)
    if (frames >= 4) this.sfx?.play('glitch', 0.4)
  }
  /** «Хаос»: утащить курсор носителя к точке (CSS-пиксели); его движение — отпускает */
  tugFn: ((x: number, y: number) => Promise<'done' | 'stopped'>) | null = null
  /** звуковые эффекты (sfx.ts) — подключает оверлей */
  sfx: { play(kind: 'glitch' | 'zap' | 'blip' | 'pop' | 'thud' | 'click' | 'land', gap?: number, pitch?: number): void } | null = null
  screen(bx: number, by: number): [number, number] {
    const [vx, vy] = this.rig.toView(bx, by)
    return [this.body.x + vx * S, this.body.y + (vy - 160) * S]
  }
  headTop(): [number, number] {
    if (this.commAnchor) return this.commAnchor()
    const [hx, hy] = this.rig.headPoint(0, this.rig.headTopY)
    return this.screen(hx, hy)
  }
  emote(kind: string): void {
    this.sfx?.play('pop', 0.3)
    const [x, y] = this.headTop()
    this.fx.emote(x + 18, y - 6, kind)
  }
  center(): [number, number] {
    return this.screen(0, -34)
  }
  faceTo(x: number): void {
    if (Math.abs(x - this.body.x) > 6) this.rig.facing = x > this.body.x ? 1 : -1
  }
  touched(): void {
    this.mood.boredom = 0
    this.mood.social = Math.max(0, this.mood.social - 0.25)
  }

  start(name: string, d: Record<string, unknown> = {}): void {
    const prev = this.act
    ACTS[prev.name]?.exit?.(this, prev)
    // пряталась от полного экрана, а её прервали (позвали, сменилось окно) — выходит видимой, а не остаётся рассыпанной
    if (prev.name === 'hiddenFs' && name !== 'hiddenFs' && name !== 'reappear') this.rig.dissolve(0, 1)
    if (prev.name !== 'hidden') {
      this.lastDone[prev.name] = this.nowS
      this.history.push(prev.name)
      if (this.history.length > 8) this.history.shift()
    }
    this.rig.tailPin = null
    this.player.playOverlay(null)
    this.player.beatMode = false
    this.body.frozen = false
    this.rig.svg.classList.remove('ghost')
    this.act = { name, t: 0, dur: 1e9, d: { ...d } }
    ACTS[name]?.enter?.(this, this.act)
  }

  // ---------- кадры ----------
  update(dt: number): void {
    this.nowS += dt
    this.emotion.update(dt)
    const a = this.act
    a.t += dt
    const m = this.mood
    const st = this.senses?.state
    m.annoy = clamp(m.annoy - 0.035 * dt, 0, 1)
    m.boredom = clamp(m.boredom + (a.name === 'idle' ? 0.012 : 0.004) * dt, 0, 1)
    m.social = clamp(m.social + (st === 'away' ? 0.004 : 0.007) * dt, 0, 1)
    m.curiosity = clamp(m.curiosity + 0.003 * dt, 0, 1)
    m.happy = clamp(m.happy + (0.25 - m.happy) * 0.01 * dt - m.annoy * 0.02 * dt, -1, 1)
    m.energy = clamp(m.energy + (a.name === 'sleep' ? 0.035 : ['runTo', 'dance', 'chase'].includes(a.name) ? -0.01 : -0.0015) * dt, 0, 1)
    m.affection = clamp(m.affection - 0.0008 * dt, 0, 1)

    if (!this.visible) return

    // физика
    this.prevY = this.body.y
    const wasGround = this.body.onGround
    const lostPlatform = this.body.platform
    const impact = this.body.update(dt)
    if (!wasGround && this.body.onGround && !['jumpTo', 'teleport', 'hang', 'explore', 'perch', 'possess'].includes(a.name)) this.onLand(impact)
    if (wasGround && !this.body.onGround && !this.body.frozen && !['grabbed', 'thrown', 'jumpTo', 'explore', 'perch', 'possess', 'teleport', 'ride', 'greet'].includes(a.name)) {
      if (lostPlatform && lostPlatform.id !== 'floor') this.speak('windowGone', 0.8)
      this.start('falling')
    }
    if (this.body.jolt > 25 && this.nowS - this.lastJoltTalk > 8) {
      this.lastJoltTalk = this.nowS
      this.showFace('shock', 0.8)
      this.emote('!')
      this.speak('jolt', 0.6)
    }
    this.ledgeGrab()

    // мышь
    this.hitTest()
    this.trackHover()

    const def = ACTS[a.name]
    const done = def?.update?.(this, a, dt) === true || a.t >= a.dur
    if (done && this.act === a) this.next()

    this.rig.simulate(dt, [clamp(this.body.ax / S, -9000, 9000), clamp(this.body.ay / S, -9000, 9000)])
    this.place()
  }

  /** Падает мимо края окна — хватается руками. */
  private ledgeGrab(): void {
    if (!['falling', 'thrown'].includes(this.act.name) || this.body.vy <= 120 || this.body.frozen) return
    const hNow = this.body.y - HANG
    const hPrev = this.prevY - HANG
    for (const p of this.world.windows) {
      if (!(hPrev < p.y && hNow >= p.y)) continue
      const x = this.body.x
      if (x >= p.x1 - 28 && x <= p.x1 + 4) return this.start('hang', { p, side: -1 })
      if (x >= p.x2 - 4 && x <= p.x2 + 28) return this.start('hang', { p, side: 1 })
    }
  }

  /** Шаг анимации 12 к/с. */
  step12(): void {
    this.frame++
    const st = this.player.step()
    const pose = st.pose
    if (st.grounded && ['idle', 'watch', 'stargaze', 'think', 'comment'].includes(this.act.name)) {
      // дыхание: корпус, плечи и руки чуть ходят, голова остаётся на месте
      const br = Math.sin(this.frame / 7)
      pose.t = (pose.t ?? 0) + br * 1.2
      pose.h = (pose.h ?? 0) - br * 0.9
      pose.y = (pose.y ?? 0) + Math.round(br * 1.5)
      pose.ual = (pose.ual ?? 0) + br * 1.6
      pose.uar = (pose.uar ?? 0) - br * 1.6
    }
    // кивает в такт музыке
    if (this.bobFrames > 0) {
      this.bobFrames--
      pose.h = (pose.h ?? 0) + 9
      if (st.grounded) pose.y = (pose.y ?? 0) + 3
    }
    // взгляд на курсор
    const [hx, hy] = this.headTop()
    const dx = this.cursor.x - hx
    const dy = this.cursor.y - (hy + 40)
    const near = Math.hypot(dx, dy) < 700 && this.nowS - this.cursor.moved < 6
    if (near && !['sleep', 'teleport', 'hiddenFs'].includes(this.act.name)) {
      this.rig.look = [clamp(dx / 160, -1, 1) * 4.5 * this.rig.facing, clamp(dy / 160, -1, 1) * 3.5]
      if (['idle', 'watch', 'highfiveReady', 'wave', 'sit', 'perch'].includes(this.act.name)) pose.h = (pose.h ?? 0) + clamp(dy / 40, -12, 10)
    } else this.rig.look = [0, 0]
    // показывает пальцем на цель
    const tgt = this.act.d.pointAt as [number, number] | undefined
    if (tgt) {
      const [sx, sy] = this.screen(14, -54)
      const ddx = (tgt[0] - sx) * this.rig.facing
      const ddy = tgt[1] - sy
      pose.uar = (Math.atan2(-ddx, ddy) * 180) / Math.PI
      pose.far = 0
    }
    // повороты в координатах экрана (качается на курсоре, кувырок) — не зависят от того, куда она смотрит
    if (this.act.name === 'grabbed') pose.r = clamp(-this.cursor.vx * 0.025, -45, 45) * this.rig.facing
    if (this.act.name === 'thrown' || this.act.name === 'spin') pose.r = (this.act.d.r ?? 0) * this.rig.facing
    // размер (настройки → Внешний вид) × «наклон к экрану» в некоторых сценках
    const k = ((this.act.d.scale as number | undefined) ?? 1) * this.size
    if (k !== 1) {
      pose.sx = (pose.sx ?? 1) * k
      pose.sy = (pose.sy ?? 1) * k
    }
    this.rig.applyPose(pose, st.grounded)

    // эмоция занятия: у зацикленных клипов — одна на весь клип, у сценок (чих, потягушки) — по ключам
    const clip = this.player.clip
    if (clip.loop) this.emotion.activity(loopFace(clip), this.player.name)
    else this.emotion.activity(st.face as string | Face | undefined, `${this.player.name}:${JSON.stringify(st.face ?? '')}`, true)
    this.rig.setFace(this.emotion.render(this.frame))
    if (this.emotion.takeChanged()) this.blinkFrames = Math.max(this.blinkFrames, 1)
    this.rig.setHands(...(st.hands ?? ['open', 'open']))

    if (performance.now() > this.blinkAt) {
      this.blinkFrames = 2
      this.blinkAt = performance.now() + rnd(2200, 6000)
    }
    this.rig.blink = this.blinkFrames-- > 0

    if (this.glitchFrames > 0) {
      this.glitchFrames--
      this.rig.glitch(0.6)
    } else if (Math.random() < 0.006 && !['sleep', 'hiddenFs'].includes(this.act.name)) this.glitch(2)
    else this.rig.glitch(0)

    if (['runTo', 'chase'].includes(this.act.name) || (this.act.d.tr?.mode === 'run' && this.act.d.tr?.moving)) {
      if (this.frame % 2 === 0) this.fx.afterimage(this.rig.svg, this.frame % 4 ? C.cyan : C.mag)
    }
    this.rig.renderStep()
  }

  step24(): void {
    this.rig.renderChains()
  }

  private place(): void {
    const svg = this.rig.svg
    svg.style.left = `${(this.body.x - 170 * S).toFixed(1)}px`
    svg.style.top = `${(this.body.y - 460 * S).toFixed(1)}px`
  }

  // ---------- умный выбор занятия ----------
  /** Сегмент верхнего края активного окна, где можно устроиться (рядом с курсором). */
  perchSpot(): Spot | null {
    const fg = this.senses?.ctx.fg
    if (!fg || fg.zoomed || fg.full) return null
    const segs = this.world.windows.filter((p) => p.id === fg.id && p.x2 - p.x1 > 90)
    if (!segs.length) return null
    const p = segs.reduce((best, s) => (Math.abs((s.x1 + s.x2) / 2 - this.cursor.x) < Math.abs((best.x1 + best.x2) / 2 - this.cursor.x) ? s : best))
    // садимся ближе к краю, чтобы не загораживать середину заголовка
    const left = Math.abs(this.cursor.x - p.x1) > Math.abs(this.cursor.x - p.x2)
    return { p, x: left ? p.x1 + 40 : p.x2 - 40 }
  }

  next(): void {
    const s = this.senses
    const st = s?.state ?? 'mousing'
    const cat = s?.category ?? 'desktop'
    const music = !!s?.audio.music
    const m = this.mood
    const hour = new Date().getHours()
    const night = hour >= 22 || hour < 5
    const cursorIdle = this.nowS - this.cursor.moved
    const quiet = st === 'typing' || st === 'watching' || st === 'reading'
    const perch = this.perchSpot()
    const onPerch = !!perch && this.body.platform?.id === perch.p.id
    const reach = this.world.reachable(this.body.x, this.body.y).length > 0
    const onFloor = this.body.platform?.id === 'floor'
    const windows = this.world.windows.length > 0

    if (st === 'gaming' || s?.ctx.fg?.full) return this.start('hiddenFs', { cat })
    // занята своим делом (смотрит ролик, пишет): между шагами не засыпает и не убегает
    if (this.selfBusy) return this.start(pick(['think', 'sit', 'hack']))

    // [занятие, полезность]. Каждое число — «насколько это сейчас уместно».
    const mode = this.mode
    const late = hour >= 1 && hour < 5
    const fgW = s?.ctx.fg
    const eraseOk = this.chaos && !!this.pix && !!this.grab && st === 'mousing' && !!fgW && !fgW.full && !privateWindow(fgW.title, fgW.exe) && this.nowS - (this.lastDone.gadgetErase ?? -1e9) > 360
    // большие сцены — редко, не когда человек занят, не в тихих режимах и не чаще раза в 75 с
    const sceneOk = mode >= 2 && this.scenesOn && !!this.stage && !quiet && this.nowS - (this.lastDone.scene ?? -1e9) > 75
    const c: [string, number][] = [
      ['scene:edgepeek', sceneOk && st === 'mousing' ? 0.3 + m.boredom * 0.5 + m.curiosity * 0.2 : 0],
      ['scene:facewin', sceneOk && (st === 'mousing' || st === 'away') ? 0.25 + m.social * 0.6 : 0],
      ['scene:tear', sceneOk ? 0.15 + m.curiosity * 0.25 + (st === 'away' ? 0.3 : 0) : 0],
      ['scene:bigsit', sceneOk && st !== 'away' ? 0.35 + m.social * 0.5 + m.boredom * 0.3 : 0],
      ['idle', 0.7],
      ['walkTo', 0.8 + m.boredom * 0.4 - (quiet ? 0.4 : 0)],
      ['runTo', (m.energy > 0.6 ? 0.5 + m.boredom * 0.4 : 0) - (quiet ? 0.8 : 0)],
      ['perch', perch && !onPerch ? (quiet ? 2.8 : 0.6) : 0],
      ['sit', 0.7 + (quiet ? 0.9 : 0) + (onPerch ? 0.8 : 0)],
      ['explore', windows ? (reach ? 0.8 : 0.5) * (0.4 + m.curiosity + m.boredom * 0.5) - (quiet ? 0.6 : 0) : 0],
      ['lie', (onFloor ? 0.3 : 0.6) + (st === 'away' ? 0.6 : 0) + (m.energy < 0.4 ? 0.4 : 0)],
      ['sleep', (1 - m.energy) * 3 + (st === 'away' ? 1.8 : 0) + (night ? 0.7 : 0) - (st === 'mousing' ? 1.2 : 0) + (mode === 0 ? 3 : 0)],
      ['dance', music ? (quiet ? 0.5 : 3.4) : m.happy > 0.55 && !quiet ? 0.45 : 0],
      ['stretch', m.energy < 0.5 ? 0.5 : 0.15],
      ['lookAround', 0.35 + m.curiosity * 0.3],
      ['hack', (cat === 'code' || cat === 'terminal' ? 1.1 : 0.35) + (st === 'away' ? 0.2 : 0)],
      ['lasso', 0.25 + m.boredom * 0.6],
      // «Хаос»: утащить твой курсор — только когда ты просто водишь мышью (не печатаешь, не смотришь, не играешь)
      ['tug', this.mode === 3 && this.tugFn && st === 'mousing' && !quiet ? 0.35 + m.boredom * 0.5 : 0],
      ['graffiti', !quiet ? 0.25 + m.boredom * 0.7 + (st === 'away' ? 0.5 : 0) : 0],
      ['possess', windows && st !== 'typing' && m.boredom > 0.35 && m.happy > 0 ? 0.6 + m.curiosity * 0.3 : 0],
      ['knock', st === 'away' && m.social > 0.45 ? 1.5 : 0],
      ['ride', this.cursor.x > -900 && cursorIdle > 2.5 && cursorIdle < 40 && st !== 'typing' && st !== 'away' && m.happy > 0.15 ? 0.7 + m.social * 0.9 : 0],
      ['chase', st === 'mousing' ? m.boredom * 1.5 + m.social * 0.8 : 0],
      ['wave', st === 'mousing' && m.social > 0.5 ? 0.6 + m.affection * 0.4 : 0],
      ['watch', st === 'mousing' ? 0.5 + m.affection * 0.5 : st === 'reading' ? 0.6 : 0],
      ['peace', m.happy > 0.4 && !quiet ? 0.3 : 0],
      ['think', cat === 'code' || cat === 'office' ? 0.55 : 0.2],
      // заглянуть ему через плечо (снимок экрана → мозг): когда любопытно/скучно, а он не занят и окно не личное
      ['peekScreen', this.visionOn && !!this.requestLook && st === 'mousing' && !!fgW && !fgW.full && !privateWindow(fgW.title, fgW.exe) ? 0.2 + m.curiosity * 0.7 + m.boredom * 0.4 : 0],
      ['stargaze', night ? 1.3 : 0.04],
      ['sneeze', 0.07],
      ['peek', onFloor && !quiet ? 0.35 : 0],
      ['sulk', m.annoy * 4],
      ['shrug', 0.12],
      // гаджеты: стирает строчку — когда скучно, в отместку или глубокой ночью (только «хаос» разрешён и человек не печатает)
      ['gadgetErase', eraseOk ? (m.boredom > (mode === 3 ? 0.5 : 0.78) ? 0.5 + m.boredom * 0.5 : 0) + (m.annoy > 0.7 ? 1.2 : 0) + (late && cat === 'browser' ? 0.6 : 0) : 0],
      ['gadgetFish', st === 'mousing' && m.social > 0.45 && m.energy > 0.3 ? 0.3 + m.social * 0.5 + m.boredom * 0.3 : 0],
      ['gadgetPhoto', !quiet && m.happy > 0.45 && st !== 'away' ? 0.2 + (music ? 0.45 : 0) + m.affection * 0.2 : 0]
    ]
    const COOL: Record<string, number> = { 'scene:edgepeek': 240, 'scene:facewin': 300, 'scene:tear': 420, 'scene:bigsit': 240, gadgetErase: 360, gadgetFish: 240, gadgetPhoto: 480, peekScreen: 300, graffiti: 120, tug: 1200, possess: 200, knock: 150, ride: 80, sneeze: 120, peek: 90, chase: 40, dance: music ? 0 : 60, hack: 50, lasso: 50, stargaze: 60, explore: 25 }
    let best = 'idle'
    let bestScore = -1e9
    // 0 · сон — только дремлет и сидит; 1 · тихая — гуляет и смотрит по сторонам; 3 · хаос — проказы чаще
    const SLEEPY = new Set(['idle', 'sit', 'lie', 'sleep', 'stretch'])
    const CALM = new Set(['idle', 'sit', 'perch', 'watch', 'lie', 'sleep', 'stretch', 'lookAround', 'think', 'walkTo', 'explore', 'stargaze', 'wave'])
    const PRANK = new Set(['gadgetErase', 'gadgetFish', 'possess', 'knock', 'chase', 'ride', 'lasso', 'graffiti', 'tug', 'scene:tear', 'scene:edgepeek'])
    // идёт разговор (и 30 с после): стоит рядом и слушает — не убегает гулять, не прячется, не устраивает сцен и проказ
    const TALKING = new Set(['idle', 'sit', 'watch', 'lookAround', 'think', 'wave', 'peace', 'stretch', 'shrug', 'dance'])
    const talking = this.voiceActive || this.nowS - this.convoAt < 30
    for (const [n, raw] of c) {
      if (raw <= 0) continue
      if (talking && !TALKING.has(n)) continue
      if (mode === 0 && !SLEEPY.has(n)) continue
      if (mode === 1 && !CALM.has(n)) continue
      const wild = mode === 3 && PRANK.has(n)
      const base = wild ? raw * 1.5 + 0.3 : raw
      const since = this.nowS - (this.lastDone[n] ?? -1e9)
      const cool = since < (COOL[n] ?? 12) * (wild ? 0.5 : 1) ? 1.5 : 0
      const repeat = this.history.slice(-4).filter((h) => h === n).length * 0.45
      const score = base - cool - repeat + Math.random() * 0.5
      if (score > bestScore) {
        bestScore = score
        best = n
      }
    }
    if (best.startsWith('scene:')) this.start('scene', { kind: best.slice(6) })
    else if (best === 'gadgetErase') this.start(best, { reason: m.annoy > 0.7 ? 'revenge' : late && cat === 'browser' ? 'night' : 'bored' })
    else this.start(best)
  }

  // ---------- события ПК ----------
  onSense(e: SenseEvent): void {
    if (!this.visible && e.kind !== 'fullscreenOff') return
    // 0 · сон: на события ПК не реагирует — только прячется от полного экрана и качает головой в бит
    if (this.mode === 0 && !['fullscreenOn', 'fullscreenOff', 'beat'].includes(e.kind)) return
    const a = this.act.name
    const busy = ACTS[a]?.reaction || ['grabbed', 'thrown', 'hang', 'teleport', 'hiddenFs'].includes(a)
    const since = (k: string): number => this.nowS - (this.lastDone[k] ?? -1e9)
    switch (e.kind) {
      case 'beat':
        if (this.act.name === 'dance' && this.player.beatMode) this.player.beat()
        else if (this.senses?.audio.music && ['sit', 'perch', 'ride', 'idle', 'watch', 'hack', 'lie'].includes(a)) this.bobFrames = 2
        break
      case 'musicOn':
        if (this.mode >= 2 && !busy && !this.quiet && ['idle', 'walkTo', 'sit', 'watch', 'lookAround', 'lie'].includes(a)) {
          if (Math.random() < 0.3 && since('scene') > 120 && this.scene('bigsit', { pose: 'squat', lines: [{ t: 'О, музыка! Эту я забираю себе.', e: 'happy' }, { t: 'Всё, я танцевать.', e: 'playful' }] })) break
          this.speak('danceMusic', 0.7)
          this.start('dance')
        }
        break
      case 'fgChanged':
        if (!busy && e.category === 'ai' && this.chaos && since('gadgetErase') > 600 && !privateWindow(e.fg.title, e.fg.exe) && Math.random() < 0.55) {
          this.start('gadgetErase', { reason: 'ai' })
          break
        }
        if (busy || this.quiet || e.category === 'game' || since('comment') < 30) break
        if (Math.random() < (this.mode >= 2 ? 0.5 : 0.15)) this.start('comment', { cat: e.category, fg: e.fg })
        break
      case 'returned': {
        if (e.awaySec <= 40) break
        // сначала спросим мозг: вдруг ей есть что рассказать («пока тебя не было, я…»). Не ответил за 1,5 с — здороваемся сами
        const sec = e.awaySec
        if (this.askWelcome?.(sec)) {
          this.pendingReturn = sec
          window.clearTimeout(this.returnTimer)
          this.returnTimer = window.setTimeout(() => this.onWelcome(false), 1500)
        } else this.greetBack(sec, false)
        break
      }
      case 'fullscreenOn':
        this.start('hiddenFs', { cat: e.category })
        break
      case 'fullscreenOff':
        if (a === 'hiddenFs') this.start('reappear', { cat: this.act.d.cat })
        break
      case 'breakTime':
        if (!busy) {
          this.speak('breakTime', 1, true)
          this.start('stretch')
        }
        break
      case 'morning':
        if (!busy && this.mode >= 2 && this.scene('bigsit', { pose: 'sit', lines: [{ t: 'Доброе утро! Кофе уже был?', e: 'happy' }, { t: 'Мне хватит электричества.', e: 'playful' }] })) break
        this.speak('morning', 1, true)
        if (!busy) this.start('wave')
        break
      case 'lateNight':
        this.speak('lateNight', 1)
        break
      case 'cpuHot':
        if (!busy) this.start('fan')
        break
      case 'loud':
        if (!busy && a !== 'sleep') this.start('coverEars')
        break
    }
  }

  /** Новые окна — любопытство. */
  onWindows(list: Platform[]): void {
    const ids = new Set(list.map((p) => p.id))
    const fresh = list.filter((p) => !this.knownWindows.has(p.id))
    const firstScan = this.knownWindows.size === 0
    this.knownWindows = ids
    if (firstScan || !fresh.length || !this.visible || this.quiet || this.mode === 0 || this.selfBusy) return
    const a = this.act.name
    if (ACTS[a]?.reaction || ['grabbed', 'thrown', 'hang', 'teleport', 'sleep', 'hiddenFs'].includes(a)) return
    if (this.nowS - (this.lastDone.explore ?? -1e9) < 20 || Math.random() > 0.45) return
    const p = fresh.reduce((b, s) => (s.x2 - s.x1 > b.x2 - b.x1 ? s : b))
    if (p.x2 - p.x1 < 100) return
    this.speak('windowNew', 0.6)
    this.start('explore', { spot: { p, x: (p.x1 + p.x2) / 2 + rnd(-40, 40) }, then: 'lookAround' })
  }

  // ---------- появление ----------
  appear(x: number): void {
    this.visible = true
    this.body.x = x
    this.body.y = this.world.floorY
    this.body.onGround = true
    this.body.platform = this.world.floor
    this.start('appear')
  }

  // ---------- мышь ----------
  onCursor(x: number, y: number): void {
    const t = this.nowS
    const s = this.cursor.samples
    s.push([x, y, t])
    while (s.length > 2 && t - s[0][2] > 0.12) s.shift()
    const [x0, y0, t0] = s[0]
    const dtc = Math.max(t - t0, 1e-3)
    this.cursor.vx = (x - x0) / dtc
    this.cursor.vy = (y - y0) / dtc
    if (Math.hypot(x - this.cursor.x, y - this.cursor.y) > 1.5) this.cursor.moved = t
    this.cursor.x = x
    this.cursor.y = y
    if (this.act.name === 'grabbed') this.dragMove()
    else if (this.press && Math.hypot(x - this.press.x, y - this.press.y) > 7) this.startDrag()
    const [cx, cy] = this.center()
    const sp = Math.hypot(this.cursor.vx, this.cursor.vy)
    if (sp > 3200 && Math.hypot(x - cx, y - cy) < 110 && !this.hoverBody && ['idle', 'walkTo', 'watch', 'lookAround'].includes(this.act.name) && this.mood.energy > 0.3) {
      this.start('startled')
    }
  }

  private hitTest(): void {
    if (!this.visible) return
    const e = document.elementFromPoint(this.cursor.x, this.cursor.y)
    if (this.rig.svg.classList.contains('ghost')) {
      this.hoverBody = this.hoverHead = false
    } else {
      const onMe = !!e && this.rig.svg.contains(e)
      this.hoverBody = onMe
      this.hoverHead = onMe && this.rig.isHeadElement(e)
    }
    const onStage = (this.stage?.wantsMouse(e) ?? false) || !!e?.closest?.('[data-ui]') // карточка «Капри хочет…» тоже ловит мышь
    const h = this.hot
    const onHot = !!h && this.cursor.x >= h.x && this.cursor.x <= h.x + h.w && this.cursor.y >= h.y && this.cursor.y <= h.y + h.h
    const want = this.hoverBody || onStage || onHot || this.act.name === 'grabbed' || !!this.press
    if (want !== this.interactive) {
      this.interactive = want
      this.setInteractiveFn(want)
    }
  }

  private trackHover(): void {
    const t = this.nowS
    if (this.hoverBody) {
      if (!this.hoverSince) this.hoverSince = t
    } else this.hoverSince = 0
    if (this.hoverHead && !this.press) {
      const dxm = this.cursor.x - this.pet.lastX
      if (Math.abs(dxm) > 3) {
        const dir = Math.sign(dxm)
        if (dir && dir !== this.pet.dir) {
          this.pet.flips.push(t)
          this.pet.dir = dir
        }
        this.pet.lastX = this.cursor.x
      }
      this.pet.flips = this.pet.flips.filter((f) => t - f < 1.2)
      if (this.pet.flips.length >= 3) {
        this.pet.last = t
        if (this.act.name !== 'petted' && !ACTS[this.act.name]?.reaction) this.start('petted')
      }
    } else this.pet.lastX = this.cursor.x
    if (this.hoverSince && t - this.hoverSince > 1.4 && this.mood.affection > 0.3 && this.mood.annoy < 0.4 && ['idle', 'watch', 'sit', 'perch'].includes(this.act.name)) {
      this.start('highfiveReady')
    }
  }

  onMouseDown(x: number, y: number, button: number): void {
    const h = this.hot
    if (h && button === 0 && x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) {
      this.hot = null
      h.click()
      return
    }
    if (!this.hoverBody || button !== 0) return
    this.press = { x, y, t: this.nowS, off: [this.body.x - x, this.body.y - y] }
  }

  onMouseUp(): void {
    if (this.act.name === 'grabbed') this.release()
    else if (this.press) {
      if (this.act.name === 'highfiveReady') this.start('highfive')
      else this.poke()
    }
    this.press = null
  }

  onDblClick(): void {
    if (!this.hoverBody) return
    this.touched()
    this.start('dance', { forced: true })
  }

  onWheel(delta: number): void {
    if (!this.hoverBody) return
    this.wheelSpin += delta
    this.wheelAt = this.nowS
    if (this.act.name !== 'spin') this.start('spin')
  }

  private poke(): void {
    const t = this.nowS
    this.pokes = this.pokes.filter((p) => t - p < 6)
    this.pokes.push(t)
    this.touched()
    this.start('poked', { n: this.pokes.length })
  }

  private startDrag(): void {
    if (!this.press) return
    this.shakes = []
    this.dizzy = false
    this.touched()
    this.start('grabbed', { off: this.press.off })
  }

  private dragMove(): void {
    const off = this.act.d.off as [number, number]
    this.body.x = this.cursor.x + off[0]
    this.body.y = this.cursor.y + off[1]
    if (Math.abs(this.cursor.vx) > 900) {
      const dir = Math.sign(this.cursor.vx)
      if (dir !== this.act.d.lastDir) {
        this.shakes.push(this.nowS)
        this.act.d.lastDir = dir
      }
      this.shakes = this.shakes.filter((s) => this.nowS - s < 1.3)
      if (this.shakes.length >= 5 && !this.dizzy) {
        this.dizzy = true
        this.showFace('dizzy', 3, 0.9)
        this.emote('sweat')
        this.glitch(3)
      }
    }
  }

  private release(): void {
    const vx = clamp(this.cursor.vx, -3200, 3200)
    const vy = clamp(this.cursor.vy, -3200, 3200)
    if (Math.hypot(vx, vy) > 450) {
      this.body.launch(vx, vy)
      this.start('thrown', { r: 0, spin: vx * 0.5 })
    } else {
      this.body.launch(0, 0)
      this.start('falling')
    }
  }

  private onLand(impact: number): void {
    const a = this.act.name
    if (a === 'grabbed') return
    if (impact > 1500 || (a === 'thrown' && impact > 1100)) {
      this.fx.shards(this.body.x, this.body.y - 10, 10)
      this.fx.pixels(this.body.x, this.body.y - 20, 12, 80)
      this.glitch(4)
      this.start('splat')
    } else if (this.dizzy) this.start('dizzy')
    else this.start('landed')
  }

  // ---------- мосты для действий ----------
  world_randomSpot(): Spot {
    return this.world.randomSpot()
  }
  world_reachable(): Spot[] {
    return this.world.reachable(this.body.x, this.body.y)
  }
  /** запомнить, что занятие было (для пауз между ними) */
  markDone(name: string): void {
    this.lastDone[name] = this.nowS
  }
  /** поставить на пол в точке x (после большой сцены) */
  landAt(x: number): void {
    this.body.x = clamp(x, 40, this.world.width - 40)
    this.body.y = this.world.floorY
    this.body.vx = this.body.vy = 0
    this.body.onGround = true
    this.body.platform = this.world.floor
  }
  /** большая сцена, если сейчас можно */
  scene(kind: SceneKind, o: SceneOpts = {}): boolean {
    if (!this.stage || this.stage.busy || !this.visible) return false
    this.start('scene', { kind, o })
    return true
  }
  world_width(): number {
    return this.world.width
  }
  world_height(): number {
    return this.world.height
  }
  world_floor(): Platform {
    return this.world.floor
  }
  world_windows(): Platform[] {
    return this.world.windows
  }
  world_platformUnder(x: number, y: number): Platform | null {
    return this.world.landing(x, y - 20, this.world.height + 100)
  }
  petLast(): number {
    return this.pet.last
  }
  clearDizzy(): void {
    this.dizzy = false
  }
  takeWheel(): number {
    const v = this.wheelSpin
    this.wheelSpin = 0
    return v
  }
  wheelLast(): number {
    return this.wheelAt
  }
  sinceDone(name: string): number {
    return this.nowS - (this.lastDone[name] ?? -1e9)
  }
}

// ---------- перемещение к точке: пешком / бегом / прыжком / телепортом ----------
function travel(c: Capri, a: Act, dt: number, spot: Spot): boolean {
  const tr = (a.d.tr ??= { mode: '', t: 0 })
  tr.t += dt
  if (!tr.mode) {
    const here = c.body.platform
    const same = !!here && here.id === spot.p.id && Math.abs(here.y - spot.p.y) < 4
    const dy = c.body.y - spot.p.y
    if (same) tr.mode = Math.abs(spot.x - c.body.x) > 320 && c.mood.energy > 0.4 ? 'run' : 'walk'
    else if (dy > -40 && dy < 300 && Math.abs(spot.x - c.body.x) < 520 && c.body.onGround) tr.mode = 'jump'
    else tr.mode = 'tp'
    tr.t = 0
    if (tr.mode === 'walk') c.player.play('walk', true)
    if (tr.mode === 'run') c.player.play('run', true)
    if (tr.mode === 'jump') {
      c.faceTo(spot.x)
      c.player.play('jumpCrouch', true)
    }
    if (tr.mode === 'tp') {
      tr.from = [c.body.x, c.body.y]
      tr.dir = spot.x > c.body.x ? 1 : -1
      c.glitch(6)
      c.player.play('stand', true)
    }
  }
  if (tr.mode === 'walk' || tr.mode === 'run') {
    const dx = spot.x - c.body.x
    tr.moving = Math.abs(dx) > 5
    if (!tr.moving) return true
    c.faceTo(spot.x)
    c.body.x += Math.sign(dx) * Math.min(Math.abs(dx), (tr.mode === 'run' ? 235 : 78) * dt)
    return false
  }
  if (tr.mode === 'jump') {
    if (!tr.air && tr.t > 0.2) {
      tr.air = true
      const dy = Math.abs(spot.p.y - c.body.y)
      c.body.jumpTo(spot.x, spot.p.y - 2, 0.42 + dy / 1400 + Math.abs(spot.x - c.body.x) / 2600)
      c.fx.pixels(c.body.x, c.body.y - 6, 6, 30)
    }
    if (tr.air) {
      if (!tr.landed) c.player.play(c.body.vy < 0 ? 'jumpUp' : 'jumpDown')
      if (c.body.onGround && tr.t > 0.35 && !tr.landed) {
        tr.landed = tr.t
        c.player.play('land', true)
        c.fx.pixels(c.body.x, c.body.y - 4, 6, 40)
      }
      if (tr.landed && c.player.done) return true
      if (tr.t > 4) return true
    }
    return false
  }
  // телепорт
  if (tr.t < 0.32) {
    c.rig.dissolve(tr.t / 0.32, tr.dir)
    if (Math.random() < 0.4) c.fx.noise(c.body.x, c.body.y - 90, 260, 160)
    return false
  }
  if (!tr.moved) {
    tr.moved = true
    c.fx.streak(tr.from[0], tr.from[1] - 70, spot.x, spot.p.y - 70)
    c.body.x = spot.x
    c.body.y = spot.p.y
    c.body.vx = c.body.vy = 0
    if (spot.p.id === 'cursor') {
      c.body.frozen = true // «платформа» — это курсор, физика не нужна
    } else {
      c.body.onGround = true
      c.body.platform = spot.p
    }
    c.fx.shards(spot.x, spot.p.y - 80, 8, [C.cyan, C.mag, C.vio])
    c.fx.pixels(spot.x, spot.p.y - 140, 10, 70)
    return false
  }
  const k = 1 - Math.min(1, (tr.t - 0.4) / 0.3)
  c.rig.dissolve(k, -tr.dir as 1 | -1)
  return k <= 0
}

function walkStep(c: Capri, a: Act, dt: number, speed: number): boolean {
  const [lo, hi] = c.body.bounds()
  const tx = clamp(a.d.tx, lo, hi)
  const dx = tx - c.body.x
  if (Math.abs(dx) < 5) return true
  c.faceTo(tx)
  c.body.x += Math.sign(dx) * Math.min(Math.abs(dx), speed * c.speedK * dt)
  return false
}

// ---------- действия ----------
const ACTS: Record<string, Def> = {
  hidden: {},
  ...GADGET_ACTS,

  // разговор: стоит лицом к носителю, делает жест, который выбрала модель, пока звучит её голос
  talk: {
    enter(c, a) {
      a.dur = 25
      const anim = String(a.d.anim ?? '')
      c.player.play(anim && anim !== 'none' && CLIPS[anim] ? anim : 'stand', true)
      c.faceTo(c.cursor.x)
    },
    update(c, a) {
      if (c.player.done) c.player.play('stand', true)
      if (c.now - c.cursor.moved < 2) c.faceTo(c.cursor.x)
      if (!c.voiceActive && a.t > 1.2) return true
    }
  },

  // большая сцена: «человечек» рассыпается, Капри выпрыгивает крупно (stage.ts), потом собирается обратно
  scene: {
    reaction: true,
    enter(c, a) {
      a.d.k = c.rig.ch.style.opacity === '0' ? 1 : 0
      c.player.play('stand', true) // эмоция «занятия» человечка не должна просачиваться в сцену
      c.body.frozen = true
      c.rig.svg.classList.add('ghost')
      c.glitch(3)
      c.fx.pixels(c.body.x, c.body.y - 100, 10, 60)
      c.mood.boredom *= 0.4
      c.mood.social = Math.max(0, c.mood.social - 0.35)
    },
    update(c, a, dt) {
      if (!a.d.started) {
        a.d.k = Math.min(1, a.d.k + dt * 4)
        c.rig.dissolve(a.d.k, 1)
        if (a.d.k < 1) return
        a.d.started = true
        const [x, y] = c.center()
        if (!c.stage?.play(a.d.kind, { ...(a.d.o ?? {}), x, y })) return true
        c.markDone(`scene:${a.d.kind}`)
        return
      }
      if (c.stage?.busy) return
      if (a.d.back === undefined) {
        a.d.back = a.t
        const ex = c.stage?.exitX
        if (ex != null) c.landAt(ex)
        c.glitch(4)
        c.fx.pixels(c.body.x, c.body.y - 100, 12, 70)
      }
      const k = 1 - (a.t - a.d.back) / 0.45
      c.rig.dissolve(Math.max(0, k), -1)
      if (k <= 0) return true
    },
    exit(c) {
      if (c.stage?.busy) c.stage.stop()
      c.rig.dissolve(0, 1)
      c.body.frozen = false
    }
  },

  appear: {
    enter(c, a) {
      a.dur = 2.4
      const [x, y] = [c.body.x, c.body.y]
      c.fx.lightning(x + 140, -10, x, y - 60)
      c.fx.flash(0.35, 160)
      c.fx.shards(x, y - 80, 22)
      c.glitch(8)
      c.player.play('cheer', true)
    },
    update(c, a) {
      c.rig.dissolve(Math.max(0, 1 - a.t / 0.45), 1)
      if (a.t > 0.5 && !a.d.said) {
        a.d.said = true
        c.speak('greet', 1, true)
      }
    },
    exit(c) {
      c.rig.dissolve(0, 1)
    }
  },

  idle: {
    enter(c, a) {
      a.dur = rnd(2.5, 6)
      const m = c.mood
      c.player.play(m.annoy > 0.5 ? 'handsHips' : m.boredom > 0.65 ? 'footTap' : 'stand', true)
      a.d.micro = rnd(1.2, 3)
      if (m.boredom > 0.8 || m.social > 0.85) c.speak('bored', 0.35)
    },
    update(c, a) {
      if (c.now - c.cursor.moved < 3) c.faceTo(c.cursor.x)
      if (a.t > a.d.micro) {
        a.d.micro = a.t + rnd(1.5, 3.5)
        // мелкие сценки ожидания — чтобы не стояла столбом; занята (руки в боки, топает ногой) — не перебиваем
        const r = Math.random()
        if (c.player.name !== 'stand') {
          /* доигрывает своё */
        } else if (r < 0.2) c.player.play('lookAround', true)
        else if (r < 0.36) c.player.play('idleShift', true)
        else if (r < 0.46) c.player.play(c.mood.happy > 0.2 ? 'idleHair' : 'idleShift', true)
        else if (r < 0.54 && c.mood.curiosity > 0.4) c.player.play('idleHand', true)
        else if (r < 0.6 && c.mood.curiosity > 0.55) c.player.play('idleTiptoe', true)
        else if (r < 0.66 && c.mood.boredom > 0.6) c.emote('dots')
      }
      if (c.player.done) c.player.play('stand', true)
    }
  },

  watch: {
    enter(c, a) {
      a.dur = rnd(3, 6)
      c.player.play('stand', true)
      if (Math.random() < 0.4) c.player.playOverlay('think')
    },
    update(c) {
      c.faceTo(c.cursor.x)
    }
  },

  walkTo: {
    enter(c, a) {
      const [lo, hi] = c.body.bounds()
      a.d.tx = a.d.tx ?? clamp(c.body.x + rnd(-380, 380), lo, hi)
      a.d.sneak = Math.random() < 0.15
      c.player.play(a.d.sneak ? 'sneak' : 'walk', true)
      a.dur = 12
    },
    update(c, a, dt) {
      return walkStep(c, a, dt, a.d.sneak ? 40 : 78)
    }
  },

  runTo: {
    enter(c, a) {
      const [lo, hi] = c.body.bounds()
      a.d.tx = a.d.tx ?? (Math.random() < 0.5 ? lo + rnd(0, 120) : hi - rnd(0, 120))
      c.player.play('run', true)
      c.glitch(2)
      a.dur = 8
    },
    update(c, a, dt) {
      if (Math.abs(a.d.tx - c.body.x) > 260 && Math.random() < 0.012) {
        const x0 = c.body.x
        c.body.x += Math.sign(a.d.tx - x0) * 110
        c.fx.streak(x0, c.body.y - 50, c.body.x, c.body.y - 50)
        c.glitch(2)
      }
      return walkStep(c, a, dt, 235)
    }
  },

  teleport: {
    enter(c, a) {
      c.sfx?.play('zap', 0.5)
      a.d.spot = a.d.spot ?? c.world_randomSpot()
      a.dur = 3
    },
    update(c, a, dt) {
      return travel(c, Object.assign(a, { d: Object.assign(a.d, { tr: a.d.tr ?? { mode: 'tp', t: 0, from: [c.body.x, c.body.y], dir: a.d.spot.x > c.body.x ? 1 : -1 } }) }), dt, a.d.spot)
    },
    exit(c) {
      c.rig.dissolve(0, 1)
    }
  },

  jumpTo: {
    enter(c, a) {
      const opts = c.world_reachable()
      if (!opts.length) {
        a.dur = 0
        return
      }
      a.d.spot = a.d.spot ?? pick(opts)
      a.dur = 6
    },
    update(c, a, dt) {
      if (!a.d.spot) return true
      return travel(c, a, dt, a.d.spot)
    }
  },

  // пойти в интересное место (другое окно) и там чем-то заняться
  explore: {
    enter(c, a) {
      if (!a.d.spot) {
        const wins = c.world_windows().filter((p) => p.x2 - p.x1 > 110 && p.id !== c.body.platform?.id)
        a.d.spot = wins.length ? (() => { const p = pick(wins); return { p, x: p.x1 + 40 + Math.random() * (p.x2 - p.x1 - 80) } })() : c.world_randomSpot()
      }
      a.dur = 8
    },
    update(c, a, dt) {
      if (!travel(c, a, dt, a.d.spot)) return
      c.start(a.d.then ?? pick(['sit', 'lookAround', 'graffiti', 'idle', 'possess']))
    },
    exit(c) {
      c.rig.dissolve(0, 1)
    }
  },

  // устроиться на верхнем крае активного окна и смотреть, как ты работаешь
  perch: {
    enter(c, a) {
      a.d.spot = a.d.spot ?? c.perchSpot()
      if (!a.d.spot) a.dur = 0
      else a.dur = 90
      a.d.phase = 'go'
    },
    update(c, a, dt) {
      if (a.d.phase === 'go') {
        if (!travel(c, a, dt, a.d.spot)) return
        a.d.phase = 'sit'
        a.d.until = a.t + rnd(20, 50)
        const p = a.d.spot.p as Platform
        c.rig.facing = c.cursor.x > (p.x1 + p.x2) / 2 ? 1 : -1
        c.player.play(Math.random() < 0.5 ? 'sit' : 'sitChill', true)
        return
      }
      if (Math.random() < 0.003) c.emote(pick(['dots', 'note', '?']))
      // человек перестал работать — можно заняться своим
      if (a.t > a.d.until || (c.senses && c.senses.state === 'mousing' && a.t > 12)) return true
    },
    exit(c) {
      c.rig.dissolve(0, 1)
    }
  },

  sit: {
    enter(c, a) {
      const p = c.body.platform
      a.dur = 30
      if (p && p.id !== 'floor') {
        const leftEdge = c.body.x - p.x1 < p.x2 - c.body.x
        a.d.tx = leftEdge ? p.x1 + 14 : p.x2 - 14
        a.d.face = leftEdge ? -1 : 1
        a.d.phase = 'walk'
        c.player.play('walk', true)
      } else {
        a.d.phase = 'sit'
        a.d.until = rnd(6, 14)
        c.player.play(Math.random() < 0.6 ? 'sit' : 'sitChill', true)
      }
    },
    update(c, a, dt) {
      if (a.d.phase === 'walk') {
        const dx = a.d.tx - c.body.x
        c.faceTo(a.d.tx)
        c.body.x += Math.sign(dx) * Math.min(Math.abs(dx), 78 * dt)
        if (Math.abs(dx) < 4) {
          a.d.phase = 'sit'
          a.d.until = a.t + rnd(6, 15)
          c.rig.facing = a.d.face
          c.player.play(Math.random() < 0.65 ? 'sit' : 'sitChill', true)
        }
        return false
      }
      if (Math.random() < 0.004) c.emote('note')
      return a.t > a.d.until
    }
  },

  lie: {
    enter(c, a) {
      a.dur = rnd(6, 12)
      c.player.play('lie', true)
      c.showFace(c.mood.energy < 0.4 ? 'sleepy' : 'content', a.dur, 0.4)
    },
    update(c) {
      if (Math.random() < 0.006) c.emote('note')
    }
  },

  sleep: {
    enter(c, a) {
      a.dur = rnd(18, 45)
      c.player.play('sleep', true)
      a.d.z = 0
    },
    update(c, a) {
      if (a.t > a.d.z) {
        a.d.z = a.t + 1.3
        c.emote('z')
      }
      c.rig.glow = 0.4
      if (c.mood.energy > 0.95 && a.t > 8) return true
      // человек вернулся и водит мышкой рядом — просыпается
      if (c.senses?.state === 'mousing' && Math.hypot(c.cursor.x - c.body.x, c.cursor.y - c.body.y) < 260 && a.t > 3) {
        c.speak('wake', 0.8)
        c.start('startled')
      }
    },
    exit(c) {
      c.rig.glow = 1
    }
  },

  dance: {
    enter(c, a) {
      const music = !!c.senses?.audio.music
      a.dur = music ? rnd(12, 25) : rnd(5, 9)
      c.player.play(pick(['dance1', 'dance2', 'dance3']), true)
      c.player.beatMode = music
      if (!music) c.speak('dance', 0.4)
      a.d.n = 0
    },
    update(c, a) {
      if (a.t > a.d.n) {
        a.d.n = a.t + 0.9
        c.emote('note')
        if (Math.random() < 0.4) c.glitch(1)
      }
      c.mood.happy = clamp(c.mood.happy + 0.002, -1, 1)
      // музыка кончилась — заканчиваем
      if (c.player.beatMode && c.senses && !c.senses.audio.music && a.t > 3) return true
    }
  },

  stretch: {
    enter(c) {
      c.player.play('stretch', true)
    },
    update(c) {
      return c.player.done
    }
  },

  lookAround: {
    enter(c) {
      c.player.play('lookAround', true)
    },
    update(c) {
      return c.player.done
    }
  },

  shrug: {
    enter(c) {
      c.player.play('shrug', true)
      c.emote('dots')
    },
    update(c) {
      return c.player.done
    }
  },

  peace: {
    enter(c) {
      c.faceTo(c.cursor.x)
      c.player.play('peace', true)
      c.emote('spark')
    },
    update(c) {
      return c.player.done
    }
  },

  sneeze: {
    enter(c) {
      c.player.play('sneeze', true)
      c.speak('sneeze', 0.6)
    },
    update(c, a) {
      if (a.t > 0.5 && !a.d.boom) {
        a.d.boom = true
        c.glitch(6)
        const [x, y] = c.center()
        c.fx.pixels(x, y - 40, 16, 120)
        c.fx.noise(x, y - 40, 300, 160)
      }
      return c.player.done
    }
  },

  think: {
    enter(c, a) {
      a.dur = rnd(3, 5)
      c.player.play('think', true)
      c.emote(pick(['?', 'dots']))
    }
  },

  // делает что-то на ПК: пишет — висит по-турецки над голо-клавиатурой; открывает/ищет — показывает на свой призрачный курсор
  working: {
    enter(c, a) {
      a.dur = 180
      a.d.typing = /word|notepad|file/.test(String(a.d.tool))
      if (a.d.typing) {
        c.player.play('hack', true)
        a.d.holo = c.fx.holo()
      } else c.player.play('point', true)
    },
    update(c, a) {
      const g = c.ghostAt
      if (g) c.faceTo(g[0])
      if (a.d.typing) {
        const [x, y] = c.screen(70, -50)
        a.d.holo.move(x + (c.rig.facing > 0 ? 0 : -140 * S), y, S * 1.6)
      } else if (g) a.d.pointAt = g
    },
    exit(_c, a) {
      a.d.holo?.remove()
    }
  },

  // любопытство: поворачивается к активному окну и просит мозг взглянуть (увидит что-то интересное — скажет сама)
  peekScreen: {
    enter(c, a) {
      a.dur = rnd(3.5, 5)
      const fg = c.senses?.ctx.fg
      if (fg) c.faceTo((fg.l + fg.r) / 2)
      c.player.play('lookAround', true)
      c.mood.curiosity = Math.max(0, c.mood.curiosity - 0.35)
      c.requestLook?.()
    }
  },

  stargaze: {
    enter(c, a) {
      a.dur = rnd(5, 9)
      c.player.play('stargaze', true)
      c.speak('night', 0.3)
    },
    update(c) {
      if (Math.random() < 0.01) {
        const [x, y] = c.headTop()
        c.fx.emote(x + rnd(-120, 120), y - rnd(60, 160), 'spark')
      }
    }
  },

  hack: {
    enter(c, a) {
      a.dur = rnd(6, 12)
      c.player.play('hack', true)
      a.d.holo = c.fx.holo()
      c.speak('hack', 0.3)
    },
    update(c, a) {
      const [x, y] = c.screen(70, -50)
      a.d.holo.move(x + (c.rig.facing > 0 ? 0 : -140 * S), y, S * 1.6)
    },
    exit(_c, a) {
      a.d.holo?.remove()
    }
  },

  // «Хаос»: накидывает лассо на твой курсор и тянет к себе; ты двинул мышь — отпускает и обижается понарошку
  tug: {
    enter(c, a) {
      if (!c.tugFn || c.mode !== 3) {
        a.dur = 0
        return
      }
      a.dur = 6
      c.player.play('lasso', true)
      c.speak('tugStart', 1, true)
    },
    update(c, a) {
      const [hx, hy] = c.rig.handPoint('r')
      c.rig.tailPin = [hx + Math.cos(a.t * 11) * 46, hy - 30 + Math.sin(a.t * 11) * 22]
      if (a.t > 1.2 && !a.d.sent) {
        a.d.sent = true
        const [tx, ty] = c.headTop()
        void c.tugFn!(tx + 30 * c.rig.facing, ty + 60).then((r) => {
          a.d.res = r
          c.showFace(r === 'done' ? 'smug' : 'surprised', 2, 0.9)
          c.say(pick(LINES[r === 'done' ? 'tugDone' : 'tugLost'] ?? ['Хи-хи!']))
        })
      }
      if (a.d.res) return a.t > 1.2 + 1.5
    },
    exit(c) {
      c.rig.tailPin = null
    }
  },

  lasso: {
    enter(c, a) {
      a.dur = rnd(3.5, 6)
      c.player.play('lasso', true)
    },
    update(c, a) {
      const [hx, hy] = c.rig.handPoint('r')
      const ang = a.t * 11
      c.rig.tailPin = [hx + Math.cos(ang) * 46, hy - 30 + Math.sin(ang) * 22]
    }
  },

  peek: {
    enter(c, a) {
      a.d.left = c.body.x < c.world_width() / 2
      a.d.spot = { p: c.world_floor(), x: a.d.left ? 34 : c.world_width() - 34 }
      a.dur = 12
    },
    update(c, a, dt) {
      if (!a.d.arrived) {
        if (!travel(c, a, dt, a.d.spot)) return
        a.d.arrived = a.t
        c.body.x = a.d.left ? 2 : c.world_width() - 2
        c.rig.facing = a.d.left ? 1 : -1
        c.player.play('peek', true)
        c.speak('peek', 0.6)
        a.d.until = a.t + rnd(3, 5)
      }
      if (a.t > a.d.until) {
        c.body.x = a.d.left ? 60 : c.world_width() - 60
        return true
      }
    },
    exit(c) {
      c.rig.dissolve(0, 1)
    }
  },

  sulk: {
    enter(c, a) {
      a.dur = rnd(5, 9)
      c.rig.facing = c.cursor.x > c.body.x ? -1 : 1
      c.player.play('sulk', true)
      c.speak('sulk', 0.5)
    },
    update(c) {
      c.mood.annoy = clamp(c.mood.annoy - 0.002, 0, 1)
    }
  },

  wave: {
    enter(c, a) {
      a.dur = rnd(1.8, 2.8)
      c.faceTo(c.cursor.x)
      c.player.play('wave', true)
      c.speak('wave', 0.5)
    }
  },

  chase: {
    enter(c, a) {
      a.dur = 9
      c.player.play('ready', true)
      c.speak('chase', 0.5)
      a.d.phase = 'ready'
    },
    update(c, a, dt) {
      const cx = c.cursor.x
      const cy = c.cursor.y
      if (a.d.phase === 'ready') {
        c.faceTo(cx)
        if (a.t > 0.6) {
          a.d.phase = 'run'
          c.player.play('run', true)
        }
        return
      }
      if (a.d.phase === 'run') {
        const dy = c.body.y - cy
        if ((dy > 320 || dy < -40) && !a.d.tp) {
          a.d.tp = true
          const p = c.world_platformUnder(cx, cy)
          if (p) {
            c.fx.streak(c.body.x, c.body.y - 60, cx, p.y - 60)
            c.body.x = clamp(cx, p.x1 + 20, p.x2 - 20)
            c.body.y = p.y
            c.body.platform = p
            c.body.onGround = true
            c.glitch(4)
          }
        }
        const [lo, hi] = c.body.bounds()
        const tx = clamp(cx, lo, hi)
        c.faceTo(tx)
        c.body.x += Math.sign(tx - c.body.x) * Math.min(Math.abs(tx - c.body.x), 260 * dt)
        if (Math.abs(cx - c.body.x) < 80 && dy > 0 && dy < 280) {
          a.d.phase = 'pounce'
          c.body.jumpTo(cx, c.body.y, 0.45)
          c.player.play('pounce', true)
        }
        return
      }
      if (a.d.phase === 'pounce' && c.body.onGround && a.t > 0.3) {
        const caught = Math.hypot(c.cursor.x - c.body.x, c.cursor.y - (c.body.y - 90)) < 140
        c.start(caught ? 'caught' : 'shrug')
      }
    }
  },

  highfiveReady: {
    enter(c, a) {
      a.dur = 4
      c.faceTo(c.cursor.x)
      c.player.play('highfiveReady', true)
      c.emote('!')
    }
  },

  // ---------- взаимодействие с ПК ----------
  // запрыгивает на курсор и катается на нём
  ride: {
    enter(c, a) {
      a.dur = rnd(9, 18)
      a.d.phase = 'go'
      a.d.spot = { p: { id: 'cursor', wx: 0, x1: c.cursor.x - 2, x2: c.cursor.x + 2, y: c.cursor.y + 6 }, x: c.cursor.x + 6 }
    },
    update(c, a, dt) {
      if (a.d.phase === 'go') {
        a.d.tr = a.d.tr ?? { mode: 'tp', t: 0, from: [c.body.x, c.body.y], dir: a.d.spot.x > c.body.x ? 1 : -1 }
        if (!travel(c, a, dt, a.d.spot)) return
        a.d.phase = 'ride'
        c.body.frozen = true
        c.rig.svg.classList.add('ghost') // клики проходят сквозь неё — курсор остаётся рабочим
        c.player.play('ride', true)
        c.speak('ride', 0.8)
        return
      }
      c.body.x = c.cursor.x + 6
      c.body.y = c.cursor.y + 6
      c.faceTo(c.cursor.x + (c.cursor.vx > 0 ? 20 : -20))
      if (Math.hypot(c.cursor.vx, c.cursor.vy) > 1700) {
        c.body.frozen = false
        c.body.launch(c.cursor.vx * 0.35, c.cursor.vy * 0.35 - 200)
        c.speak('rideFall', 0.9, true)
        c.start('thrown', { r: 0, spin: c.cursor.vx * 0.3 })
        return
      }
      if (a.t > a.dur - 0.1) {
        c.body.frozen = false
        c.body.launch(c.rig.facing * 160, -360)
        c.start('falling')
      }
    },
    exit(c) {
      c.body.frozen = false
      c.rig.svg.classList.remove('ghost')
    }
  },

  // висит на краю окна, потом подтягивается
  hang: {
    reaction: true,
    enter(c, a) {
      const p = a.d.p as Platform
      c.body.frozen = true
      c.body.x = a.d.side < 0 ? p.x1 + 6 : p.x2 - 6
      c.body.y = p.y + HANG
      c.rig.facing = a.d.side < 0 ? 1 : -1
      c.player.play('hang', true)
      c.speak('hang', 0.5)
      c.emote('!')
      a.d.until = rnd(0.8, 1.8)
      a.dur = 6
    },
    update(c, a) {
      const p = a.d.p as Platform
      if (!c.world_windows().some((w) => w.id === p.id)) {
        c.body.frozen = false
        c.start('falling')
        return
      }
      if (!a.d.pull && a.t > a.d.until) {
        if (c.mood.energy < 0.15) {
          c.body.frozen = false
          c.start('falling')
          return
        }
        a.d.pull = a.t
        c.body.y = p.y
        c.body.x += a.d.side < 0 ? 4 : -4
        c.player.play('pullUp', true)
      }
      if (a.d.pull && c.player.done) {
        c.body.frozen = false
        c.body.onGround = true
        c.body.platform = p
        c.body.x = a.d.side < 0 ? p.x1 + 22 : p.x2 - 22
        c.start('landed')
      }
    },
    exit(c) {
      c.body.frozen = false
    }
  },

  // «захватывает» окно: втыкает в него кабель, окно светится и иногда вздрагивает
  possess: {
    enter(c, a) {
      if (!a.d.spot) {
        const fg = c.senses?.ctx.fg
        const wins = c.world_windows().filter((p) => p.x2 - p.x1 > 120 && p.wr !== undefined)
        const target = (fg && wins.find((w) => w.id === fg.id)) || (wins.length ? pick(wins) : null)
        if (!target) {
          a.dur = 0
          return
        }
        a.d.spot = { p: target, x: (target.x1 + target.x2) / 2 + rnd(-30, 30) }
      }
      a.dur = 12
    },
    update(c, a, dt) {
      if (!a.d.arrived) {
        if (!travel(c, a, dt, a.d.spot)) return
        a.d.arrived = a.t
        c.player.play('plugIn', true)
      }
      const t = a.t - a.d.arrived
      c.rig.tailPin = [40, 158]
      if (t > 0.6 && !a.d.zap) {
        a.d.zap = true
        const p = a.d.spot.p as Platform
        c.fx.possess(p.wx, p.y, p.wr ?? p.x2, p.wb ?? p.y + 300)
        c.glitch(5)
        c.speak('possess', 0.8)
        c.emote('spark')
        if (c.chaos && c.senses?.state !== 'typing' && c.windowOp) c.windowOp('shake', p.id)
      }
      if (t > 2.4) return true
    },
    exit(c) {
      c.rig.tailPin = null
      c.rig.dissolve(0, 1)
    }
  },

  // стучит «в экран» — к тебе, когда ты отошёл
  knock: {
    enter(c, a) {
      a.dur = 4.2
      c.player.play('knock', true)
      a.d.n = 0
    },
    update(c, a) {
      a.d.scale = 1 + Math.min(0.35, a.t * 1.2) - (a.t > 3.5 ? (a.t - 3.5) * 0.5 : 0)
      const hits = [0.75, 1.3, 2.0, 2.55]
      if (a.d.n < hits.length && a.t > hits[a.d.n]) {
        a.d.n++
        const [hx, hy] = c.screen(...c.rig.handPoint('r'))
        c.fx.sfxText(hx + 10, hy - 10, 'тук')
        c.fx.ring(hx, hy, C.white)
        if (a.d.n === 2) c.speak('knock', 1)
      }
    }
  },

  // рисует неоновое граффити прямо на экране
  graffiti: {
    enter(c, a) {
      const [hx, hy] = c.headTop()
      const x = clamp(hx + c.rig.facing * 110, 60, c.world_width() - 60)
      const y = Math.max(80, hy + 10)
      c.faceTo(x)
      c.player.play('draw', true)
      const drawSec = c.fx.graffiti(x, y, a.d.kind && GRAFFITI.includes(a.d.kind) ? a.d.kind : pick(GRAFFITI), rnd(20, 35))
      a.dur = drawSec + 1.2
    },
    exit(c) {
      c.speak('graffiti', 0.5)
    }
  },

  // реплика про программу, в которую ты перешёл; показывает на окно пальцем
  comment: {
    enter(c, a) {
      const fg = a.d.fg as { l: number; t: number; r: number; b: number } | undefined
      a.dur = 2.4
      c.player.play('point', true)
      if (fg) {
        const tx = (fg.l + fg.r) / 2
        const ty = (fg.t + fg.b) / 2
        c.faceTo(tx)
        a.d.pointAt = [tx, ty]
      }
      c.emote(pick(['!', '?']))
      c.speak(a.d.cat in LINES ? a.d.cat : 'other', 1)
    }
  },

  // вернулся после отлучки
  greet: {
    enter(c, a) {
      a.dur = 3.5
      const p = c.world_platformUnder(c.cursor.x, c.cursor.y) ?? c.world_floor()
      a.d.spot = { p, x: clamp(c.cursor.x + rnd(-60, 60), p.x1 + 30, p.x2 - 30) }
      a.d.tr = { mode: 'tp', t: 0, from: [c.body.x, c.body.y], dir: a.d.spot.x > c.body.x ? 1 : -1 }
      c.mood.social = Math.max(0, c.mood.social - 0.4)
    },
    update(c, a, dt) {
      if (!a.d.arrived) {
        if (!travel(c, a, dt, a.d.spot)) return
        a.d.arrived = true
        c.faceTo(c.cursor.x)
        c.player.play('wave', true)
        c.showFace(a.d.long ? 'joy' : 'happy', 2.5, 0.8)
        if (!a.d.silent) c.speak(a.d.long ? 'returnedLong' : 'returned', 1, true) // silent — говорит мозг: «пока тебя не было, я…»
        c.emote('heart')
      }
    },
    exit(c) {
      c.rig.dissolve(0, 1)
    }
  },

  // полноэкранная игра/видео — прячется
  hiddenFs: {
    enter(c, a) {
      a.d.k = 0
    },
    update(c, a) {
      a.d.k = Math.min(1, a.d.k + 0.06)
      c.rig.dissolve(a.d.k, 1)
      if (c.senses && !c.senses.ctx.fg?.full && a.t > 2) {
        c.start('reappear', { cat: a.d.cat })
        return
      }
      return false
    }
  },

  reappear: {
    enter(c, a) {
      a.dur = 1.2
      c.glitch(4)
      c.fx.pixels(c.body.x, c.body.y - 120, 12, 80)
    },
    update(c, a) {
      c.rig.dissolve(Math.max(0, 1 - a.t / 0.45), -1)
      if (a.t > 0.5 && !a.d.said) {
        a.d.said = true
        c.speak(a.d.cat === 'video' ? 'backFromVideo' : 'backFromGame', 0.8)
      }
    },
    exit(c) {
      c.rig.dissolve(0, 1)
    }
  },

  fan: {
    enter(c, a) {
      a.dur = 3.2
      c.player.play('fan', true)
      c.emote('sweat')
      if (a.d.say) c.say(String(a.d.say)) // видеокарта перегрелась — своя фраза с температурой
      else c.speak('cpu', 0.9)
    }
  },

  coverEars: {
    reaction: true,
    enter(c, a) {
      a.dur = 1.8
      c.player.play('coverEars', true)
      c.glitch(3)
      c.speak('loud', 0.7)
    }
  },

  // ---------- реакции на мышку ----------
  poked: {
    reaction: true,
    enter(c, a) {
      c.sfx?.play('click')
      const n = (a.d.n as number) || 1
      const m = c.mood
      c.fx.ring(c.cursor.x, c.cursor.y, n >= 4 ? C.mag : C.cyan)
      m.annoy = clamp(m.annoy + (m.happy > 0.6 ? 0.08 : 0.18), 0, 1)
      m.happy = clamp(m.happy - 0.03 * n, -1, 1)
      if (n >= 5 || (m.annoy > 0.8 && n >= 3)) {
        c.speak('dodge', 1, true)
        c.start('teleport', { spot: c.world_randomSpot() })
        return
      }
      if (n === 1) {
        c.body.launch(0, -520)
        c.player.play('jumpJoy', true)
        c.showFace('surprised', 1.1, 0.85)
        c.emote('!')
        c.speak('poke1', 0.5, true)
        a.dur = 0.9
      } else if (n === 2) {
        c.player.play(m.happy > 0.2 ? 'laugh' : 'handsHips', true)
        c.showFace(m.happy > 0.2 ? 'happy' : 'grumpy', 1.8, 0.7)
        c.speak('poke2', 0.6, true)
        a.dur = 1.6
      } else if (n === 3) {
        c.player.play('handsHips', true)
        c.showFace('grumpy', 2.5, 0.75)
        c.emote('anger')
        c.speak('poke3', 0.8, true)
        a.dur = 1.8
      } else {
        c.player.play('stomp', true)
        c.showFace('angry', 3.5, 0.9)
        c.emote('anger')
        c.glitch(4)
        c.speak('poke4', 1, true)
        a.dur = 1.8
      }
    },
    update(c, a) {
      if ((a.d.n ?? 1) === 1 && c.body.onGround && a.t > 0.15) c.player.play('stand')
    }
  },

  petted: {
    reaction: true,
    enter(c, a) {
      a.dur = 30
      if (c.mood.annoy > 0.6) {
        c.player.play('handsHips', true)
        c.speak('petNo', 1, true)
        c.emote('anger')
        a.dur = 1.5
        a.d.no = true
        return
      }
      c.player.play('shy', true)
      c.showFace('shy', 2.5, 0.7)
      c.speak('pet', 0.5, true)
      a.d.h = 0
      c.touched()
    },
    update(c, a, dt) {
      if (a.d.no) return
      const m = c.mood
      m.happy = clamp(m.happy + 0.12 * dt, -1, 1)
      m.affection = clamp(m.affection + 0.04 * dt, 0, 1)
      m.annoy = clamp(m.annoy - 0.2 * dt, 0, 1)
      if (a.t > a.d.h) {
        a.d.h = a.t + 0.55
        c.emote('heart')
      }
      if (a.t > 4) c.showFace('cat', 1.5, 0.7)
      if (c.now - c.petLast() > 0.9) return true
    }
  },

  grabbed: {
    reaction: true,
    enter(c, a) {
      c.body.onGround = false
      c.body.platform = null
      c.body.vx = c.body.vy = 0
      c.player.play('dangle', true)
      const fun = c.mood.happy > 0.3 && c.mood.annoy < 0.4
      a.d.fun = fun
      c.showFace(fun ? 'joy' : 'shock', 1.6, 0.85)
      c.speak(fun ? 'grabFun' : 'grab', 0.8, true)
      c.glitch(2)
    },
    update(c) {
      c.body.vx = 0
      c.body.vy = 0
      return false
    }
  },

  thrown: {
    reaction: true,
    enter(c, a) {
      c.player.play('tumble', true)
      a.d.r = 0
      a.d.spin = clamp(a.d.spin ?? 0, -1400, 1400)
      a.dur = 10
    },
    update(c, a, dt) {
      a.d.r += a.d.spin * dt
      if (Math.random() < 0.3) c.fx.afterimage(c.rig.svg, C.mag)
    }
  },

  falling: {
    reaction: true,
    enter(c, a) {
      c.player.play('fall', true)
      a.dur = 10
    }
  },

  landed: {
    reaction: true,
    enter(c, a) {
      c.sfx?.play('land', 0.3)
      c.player.play('land', true)
      c.fx.pixels(c.body.x, c.body.y - 4, 6, 50)
      a.dur = 0.5
    }
  },

  splat: {
    reaction: true,
    enter(c, a) {
      c.sfx?.play('thud')
      c.player.play('splat', true)
      a.dur = 1.6
      const fun = c.mood.happy > 0.5 && c.mood.annoy < 0.3
      a.d.fun = fun
      c.emote(fun ? 'spark' : 'sweat')
    },
    update(c, a) {
      if (a.t > 0.9 && !a.d.up) {
        a.d.up = true
        c.player.play('getUp', true)
        c.speak(a.d.fun ? 'throwFun' : 'throwHurt', 0.9, true)
        if (!a.d.fun) c.mood.annoy = clamp(c.mood.annoy + 0.2, 0, 1)
        else c.mood.happy = clamp(c.mood.happy + 0.1, -1, 1)
      }
      if (a.d.up && c.player.done) return true
    }
  },

  dizzy: {
    reaction: true,
    enter(c, a) {
      a.dur = 2.6
      c.player.play('dizzy', true)
      c.speak('dizzy', 0.8, true)
      a.d.s = 0
    },
    update(c, a) {
      if (a.t > a.d.s) {
        a.d.s = a.t + 0.5
        c.emote('spark')
      }
    },
    exit(c) {
      c.clearDizzy()
    }
  },

  startled: {
    reaction: true,
    enter(c, a) {
      const dir = c.cursor.x > c.body.x ? -1 : 1
      c.rig.facing = dir > 0 ? -1 : 1
      c.body.launch(dir * 260, -480)
      c.player.play('jumpJoy', true)
      c.showFace('shock', 1)
      c.emote('!')
      c.glitch(3)
      a.dur = 1.2
    },
    update(c, a) {
      if (c.body.onGround && a.t > 0.2) c.player.play('stand')
    }
  },

  caught: {
    reaction: true,
    enter(c, a) {
      a.dur = 2
      c.player.play('cheer', true)
      c.speak('caught', 1, true)
      c.emote('spark')
      c.fx.ring(c.cursor.x, c.cursor.y, C.yellow)
      c.mood.happy = clamp(c.mood.happy + 0.2, -1, 1)
      c.mood.affection = clamp(c.mood.affection + 0.05, 0, 1)
      c.touched()
    }
  },

  highfive: {
    reaction: true,
    enter(c, a) {
      a.dur = 1.6
      c.player.play('highfive', true)
      const [hx, hy] = c.screen(...c.rig.handPoint('r'))
      c.fx.ring(hx, hy, C.yellow)
      c.fx.emote(hx, hy - 20, 'spark')
      c.fx.shards(hx, hy, 8, [C.yellow, C.cyan, C.mag])
      c.speak('highfive', 1, true)
      c.mood.happy = clamp(c.mood.happy + 0.25, -1, 1)
      c.mood.affection = clamp(c.mood.affection + 0.1, 0, 1)
      c.touched()
    }
  },

  spin: {
    reaction: true,
    enter(c, a) {
      a.d.r = 0
      a.dur = 30
      c.player.play('tumble', true)
      c.speak('spin', 0.5, true)
    },
    update(c, a) {
      a.d.r += c.takeWheel() * 0.9
      if (c.now - c.wheelLast() > 0.7) {
        c.start('dizzy')
        return false
      }
    }
  }
}

const loopFaces = new WeakMap<Clip, string | Face | null>()
/** у зацикленного клипа одна эмоция — первая заданная в нём (без мигания между ключами) */
function loopFace(clip: Clip): string | Face | null {
  if (!loopFaces.has(clip)) {
    const k = clip.keys.find((q) => q.face)
    loopFaces.set(clip, (k?.face as string | Face | undefined) ?? null)
  }
  return loopFaces.get(clip) ?? null
}
