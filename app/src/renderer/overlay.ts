// Оверлей: связывает героиню, мир, эффекты, мышь и появление под музыку.
import { Capri } from './brain'
import { Fx } from './fx'
import { Senses, type RawContext } from './senses'
import { Stage, type SceneKind } from './stage'
import { Pixel, RAMP_HOT, RAMP_NEON } from './pixel'
import { Voice } from './voice'
import { privacy, privateWindow } from './gadgets'
import { World, type Platform } from './world'
import { currentModel, setModel, type ModelName } from './character/rig'
import { Confirm, Ghost } from './ghost'
import { Comm, isCorner } from './comm'
import type { BeatMap } from './beats'
import { mixer, type Playing, type Track } from './mixer'
import { TransCard } from './translate'
import { Focus } from './focus'
import { Eggs, watchDevices } from './eggs'
import { bonusLine, plural } from './lines'
import { Sfx } from './sfx'
import { Vibe } from './vibe'

type Api = {
  setInteractive(on: boolean): void
  windowOp(kind: string, id: string): void
  grab?(r: { x: number; y: number; w: number; h: number }): Promise<string | null>
  onContext(fn: (c: RawContext) => void): void
  onCommand(fn: (cmd: string) => void): void
  onCursor(fn: (p: { x: number; y: number }) => void): void
  onPlatforms(fn: (list: Platform[]) => void): void
  onDisplay(fn: (d: { width: number; height: number; floorY: number }) => void): void
  onCore?(fn: (c: { port: number; token: string } | null) => void): void
  onChatInput?(fn: (text: string) => void): void
  talkState?(st: Record<string, unknown>): void
  onAppSettings?(fn: (s: Record<string, unknown>) => void): void
  getAppSettings?(): Promise<Record<string, unknown>>
  greeted?(): void
  copySelection?(keys: boolean): Promise<string>
  clipboardWrite?(text: string): void
  onPc?(fn: (e: { kind: string; [k: string]: unknown }) => void): void
  tug?(x: number, y: number): Promise<'done' | 'stopped'>
}
declare global {
  interface Window {
    capri?: Api
  }
}
const api = window.capri

const fxLayer = document.getElementById('fx') as unknown as SVGSVGElement
const flashEl = document.getElementById('flash') as HTMLDivElement
const bubbleEl = document.getElementById('bubble') as HTMLDivElement
const bubbleText = bubbleEl.querySelector('.bubble-text') as HTMLDivElement

window.addEventListener('unhandledrejection', (e) => console.error('[capri] ошибка:', e.reason))
const world = new World()
const fx = new Fx(fxLayer, flashEl)

// ---------- пузырь с репликой ----------
const GLITCH = '#%&@$*?!<>/\\_|01'
let bubbleTimer = 0
let bubbleHide = 0
let bubbleFull = ''
let bubbleI = 0
function say(text: string, cps = 30, keep = false): void {
  if (!keep) capri?.talk(text.length * 0.034 + 0.15)
  window.clearInterval(bubbleTimer)
  window.clearTimeout(bubbleHide)
  const wasVisible = !bubbleEl.classList.contains('hidden')
  bubbleEl.classList.remove('hidden')
  // ответ приходит кусками: если текст дописался — печатаем дальше, а не сначала
  let i = keep && wasVisible && text.startsWith(bubbleFull) ? Math.min(bubbleI, text.length) : 0
  bubbleFull = text
  bubbleTimer = window.setInterval(() => {
    i = Math.min(text.length, i + 1)
    bubbleI = i
    bubbleText.textContent = text.slice(0, i)
    // «бип» по слогам — только когда она не говорит голосом
    if (i % 3 === 0 && /[аеёиоуыэюяaeiou]/i.test(text[i - 1] ?? '') && !capri?.voiceSpeaking) sfx.play('blip', 0.05, 0.9 + Math.random() * 0.25)
    if (i < text.length) {
      const s = document.createElement('span')
      s.className = 'glitch-char'
      s.textContent = GLITCH[Math.floor(Math.random() * GLITCH.length)]
      bubbleText.append(s)
    } else {
      window.clearInterval(bubbleTimer)
      bubbleHide = window.setTimeout(() => bubbleEl.classList.add('hidden'), 1800 + text.length * 30)
    }
  }, Math.round(1000 / cps))
}

const sfx = new Sfx()
const capri = new Capri(world, fx, say, (on) => api?.setInteractive(on))
capri.sfx = sfx
capri.tugFn = api?.tug ? (x, y) => api.tug!(x, y) : null
const stage = new Stage(
  () => capri.cursor,
  () => ({ W: world.width || window.innerWidth, H: world.height || window.innerHeight, floor: world.floorY || world.height || window.innerHeight }),
  capri.emotion
)
capri.stage = stage

// ---------- разговор с мозгом (Haiku + голос) ----------
const heardEl = document.createElement('div')
heardEl.className = 'heard hidden'
document.body.appendChild(heardEl)
let heardHide = 0
const voice = new Voice({
  think: (heard, source) => {
    capri.onThink(heard, source)
    if (heard && source === 'voice') {
      heardEl.textContent = heard
      heardEl.classList.remove('hidden')
      window.clearTimeout(heardHide)
      heardHide = window.setTimeout(() => heardEl.classList.add('hidden'), 5000)
    }
  },
  say: (emotion, anim, source) => capri.onSay(emotion, anim, source),
  looking: (on, reason) => capri.onLooking(on, reason),
  act: (tool, _title, state, ok) => {
    capri.onAct(tool, state, ok)
    if (state === 'end') capri.ghostAt = null
  },
  ghost: (x, y, kind) => {
    // мозг шлёт физические пиксели экрана; оверлей живёт в CSS-пикселях
    const k = window.devicePixelRatio || 1
    ghost.to(x / k, y / k, kind)
    capri.ghostAt = kind === 'hide' ? null : [x / k, y / k]
  },
  confirm: (id, title, detail, sec) => {
    if (id < 0) confirm.hide(-id)
    else {
      confirm.show(id, title, detail, sec)
      capri.showFace('playful', 3, 0.6)
      capri.emote('?')
    }
  },
  mood: (e) => {
    if (e) capri.emotion.feel(e, 0.5, 3)
  },
  text: (full, cps) => say(full, cps, true),
  level: (v) => {
    voiceLevel = v
    capri.emotion.voiceLevel(v)
  },
  speaking: (on) => {
    capri.voiceSpeaking = on
    if (!on) capri.onSpoken()
  },
  done: (cost) => {
    capri.onSpoken()
    capri.onLooking(false)
    api?.talkState?.({ cost })
  },
  stopped: () => {
    capri.voiceActive = false
    capri.voiceSpeaking = false
  },
  hearing: (on) => {
    hearingNow = on
    capri.onHearing(on)
  },
  news: (n) => console.info(`[capri] ей есть что рассказать: ${n}`),
  welcome: (spoke) => capri.onWelcome(spoke),
  self: (on) => capri.onSelf(on),
  corner: (to) => moveCorner(to),
  translated: (id, r) => {
    trans.done(id, r)
    if (Number.isFinite(r.cost)) api?.talkState?.({ cost: r.cost })
    capri.showFace(r.err ? 'bored' : 'smug', 2, 0.7)
  },
  cmd: (c) => {
    // мозг (сценарий или модель) просит: подойти, станцевать, присесть на корты — только это, не что угодно
    if (['come', 'dance', 'scene:gopnik', 'focus:off', 'vibe'].includes(c) || /^focus:\d{1,3}$/.test(c)) runCommand(c)
  },
  status: (s) => {
    console.info('[voice]', s)
    // режим самостоятельности хранит приложение; мозг узнаёт его при каждом подключении
    if (typeof s.autonomy_mode === 'number' && s.autonomy_mode !== capri.mode && performance.now() - modeSentAt > 2000) {
      modeSentAt = performance.now()
      voice.send({ t: 'settings', autonomy_mode: capri.mode })
    }
    // приложение запустили, а в её журнале остались нерассказанные дела — расскажет, когда появится и освободится
    if ((s.news ?? 0) > 0 && !toldAtStart) {
      toldAtStart = true
      whenCalm(() => voice.send({ t: 'returned', away_sec: 0 }))
    }
    if (typeof s.vision_on === 'boolean') capri.visionOn = s.vision_on
    if (s.vision_blacklist) privacy.extra = s.vision_blacklist.map((x) => x.toLowerCase())
    // в главный процесс — всё о мозге (трей и окно настроек); пара полей под старыми именами
    api?.talkState?.({ ...s, vision: s.vision_on, rate: s.comment_rate, blacklist: s.vision_blacklist })
  }
})
capri.requestLook = () => voice.send({ t: 'look' })
capri.askWelcome = (sec) => {
  if (!voice.up) return false
  voice.send({ t: 'returned', away_sec: Math.round(sec) })
  return true
}
let modeSentAt = 0
let toldAtStart = false
let hearingNow = false
let voiceLevel = 0

// ---------- игровой режим: в игре на весь экран она «на связи» в углу (comm.ts)
const comm = new Comm(capri.emotion)
let gameHinted = false
let gameSince = 0
/** «поменяй угол» (голос, чат, Ctrl+Alt+G): в игре — пересаживается плашка; на рабочем столе — сама перебегает на другую сторону */
function moveCorner(to: string): void {
  if (gameOn()) {
    if (to === 'hide') {
      comm.away = true
      return
    }
    comm.away = false
    if (to !== 'show') {
      comm.move(to)
      api?.talkState?.({ game_corner: comm.corner })
    }
    return
  }
  if (to === 'hide' || to === 'show' || !capri.visible || ['grabbed', 'thrown', 'scene', 'hidden', 'hiddenFs'].includes(capri.act.name)) return
  const W = world.width || window.innerWidth
  const left = to === 'left' || to === 'bl' || to === 'tl' ? true : to === 'right' || to === 'br' || to === 'tr' ? false : capri.body.x > W / 2
  capri.start('teleport', { spot: { p: world.floor, x: left ? 130 : W - 130 } })
}
/** сейчас игра на весь экран и игровой режим включён */
function gameOn(): boolean {
  return !!app.game_mode && capri.visible && capri.act.name === 'hiddenFs' && senses.category === 'game' && !!senses.ctx.fg?.full
}
/** дождаться, пока она появится и ничем не занята (не сцена, не разговор), а носитель — за компьютером */
function whenCalm(fn: () => void, tries = 90): void {
  const ok = !entering && capri.visible && !stage.busy && !capri.voiceActive && capri.mode >= 1 && senses.state !== 'away' && !['appear', 'scene', 'hidden', 'hiddenFs'].includes(capri.act.name)
  if (ok) window.setTimeout(fn, 1500)
  else if (tries > 0) window.setTimeout(() => whenCalm(fn, tries - 1), 1000)
}
const ghost = new Ghost(
  () => capri.pix,
  () => capri.screen(...capri.rig.handPoint('r'))
)
const confirm = new Confirm((id, ok) => voice.send({ t: 'confirm_reply', id, ok }))
if (import.meta.env.DEV) (window as unknown as { __voice: Voice }).__voice = voice
api?.onCore?.((c) => {
  if (c) voice.connect(c.port, c.token)
})
api?.onChatInput?.((text) => voice.chat(text))

// ---------- настройки лица
const app = { music: true, music_volume: 1, voice_fx: 0.45, chaos: true, scenes: true, autonomy_mode: 2, first_today: false, game_mode: true, game_corner: 'br', film_mode: false, intro_track: 'auto', pc_events: true, eggs: true, voice_volume: 1, sfx: true, sfx_volume: 0.4,
  quiet_hours: false, quiet_from: '23', quiet_to: '8', size: 1, glitch: 1, speed: 1, ghost_cursor: true }
let gotSettings: () => void = () => undefined
const settingsReady = new Promise<void>((res) => (gotSettings = res))
let settingsSeen = false
/** появление уже решило, большое оно или нет: «первый раз за день» больше не принимаем */
let greetDecided = false
const MODE_LINES = ['Режим сна. Позовёшь — проснусь.', 'Тихий режим. Гуляю и не шумлю.', 'Свобода! Я снова живу как хочу.', 'Хаос? Ну, ты сам напросился.']
/** режим самостоятельности 0–3 (трей, настройки, СТОП): поведение на экране + сообщить мозгу */
function applyMode(m: number, announce: boolean): void {
  const mode = (Number.isFinite(m) ? Math.max(0, Math.min(3, Math.round(m))) : 2) as 0 | 1 | 2 | 3
  const prev = capri.mode
  capri.mode = mode
  // шалости с твоими окнами: в «хаосе» — всегда, в «живой» — если включены в настройках
  capri.chaos = mode === 3 || (!!app.chaos && mode === 2)
  if (mode === prev) return
  modeSentAt = performance.now()
  voice.send({ t: 'settings', autonomy_mode: mode })
  if (mode < prev && mode <= 1 && capri.visible && !['grabbed', 'thrown', 'hidden', 'hiddenFs'].includes(capri.act.name)) {
    stage.stop()
    capri.start('idle')
  }
  if (announce) say(MODE_LINES[mode])
}
function applyAppSettings(s: Record<string, unknown>): void {
  // сменили модельку (трей / настройки) — запоминаем и перезагружаем оверлей: она появится заново уже другой
  const want: ModelName = s.model === 'opus' ? 'opus' : 'fable'
  if (want !== currentModel()) {
    setModel(want)
    location.reload()
    return
  }
  const first = 'first_today' in s ? !!s.first_today && !greetDecided : app.first_today
  const filmWas = app.film_mode
  Object.assign(app, s, { first_today: first })
  // режим съёмки: крупные пузыри; номера по Ctrl+Alt+1…0 вешает главный процесс
  document.body.classList.toggle('film', !!app.film_mode)
  if (settingsSeen && app.film_mode !== filmWas) say(app.film_mode ? 'Мотор! Ctrl+Alt+1…0 — мои коронные номера.' : 'Снято! Возвращаюсь к обычной жизни.')
  voice.setFx(Number(app.voice_fx))
  voice.setVolume(Number(app.voice_volume ?? 1))
  sfx.volume = Number(app.sfx_volume ?? 0.4)
  applyLook()
  applyMode(Number(app.autonomy_mode), settingsSeen)
  if (isCorner(app.game_corner)) comm.corner = app.game_corner
  settingsSeen = true
  capri.scenesOn = !!app.scenes
  gotSettings()
}
api?.onAppSettings?.(applyAppSettings)
// и сразу спросить самим: не ждать, пока окно догрузится (раньше при первом запуске она из-за этого появлялась без музыки)
void api?.getAppSettings?.().then(applyAppSettings).catch(() => undefined)
// клик по ней, пока говорит, — перебить
window.addEventListener('mousedown', () => {
  if (capri.hoverBody && capri.voiceSpeaking) voice.interrupt()
})
// контекст для мозга: время, чем занят, что за окно (приватные — без заголовка), её настроение
window.setInterval(() => {
  const fg = senses.ctx.fg
  const priv = !!fg && privateWindow(fg.title, fg.exe)
  const d = new Date()
  voice.send({
    t: 'ctx',
    time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
    state: senses.state,
    category: senses.category,
    title: priv ? '' : (fg?.title ?? '').slice(0, 120),
    music: !!senses.audio.music,
    sound: senses.sound,
    emotion: capri.emotion.label,
    // чем занята она сама: во время сцен, гаджетов и когда её нет на экране мозг сам на экран не заглядывает
    act: capri.act.name,
    busy: !capri.visible || stage.busy || ['scene', 'gadgetErase', 'gadgetFish', 'gadgetPhoto', 'hiddenFs', 'grabbed', 'thrown', 'possess'].includes(capri.act.name),
    autonomy: capri.autonomy,
    quiet_hours: capri.quietHours
  })
}, 4000)
const pix = new Pixel()
capri.pix = pix
capri.grab = async (r) => {
  const url = await api?.grab?.(r)
  if (!url) return null
  const img = new Image()
  img.src = url
  await img.decode().catch(() => undefined)
  return img.naturalWidth ? img : null
}
// для отладки в dev-режиме: window.__capri.scene('manga')
if (import.meta.env.DEV) (window as unknown as { __capri: Capri }).__capri = capri
const senses = new Senses()
capri.senses = senses
capri.windowOp = (kind, id) => api?.windowOp(kind, id)
senses.on((e) => capri.onSense(e))
api?.onContext((raw) => senses.update(raw, capri.now - capri.cursor.moved))
// слух: звук системы для танцев в бит (если Windows не даст — попробуем ещё раз при первом клике по ней)
void senses.startAudio().then((ok) => console.info(`[capri] audio ${ok ? 'on' : 'off'}`))
window.addEventListener('mousedown', () => void senses.startAudio(), { once: true })

// ---------- данные от главного процесса ----------
api?.onDisplay((d) => {
  world.width = d.width
  world.height = d.height
  world.floorY = d.floorY
  pix.resize(d.width, d.height)
  pix.floorY = d.floorY
})
api?.onPlatforms((list) => {
  world.windows = list
  capri.onWindows(list)
})
api?.onCursor((p) => capri.onCursor(p.x, p.y))
function runCommand(cmd: string): void {
  if (cmd === 'entrance') void entrance(true)
  if (cmd === 'dance') capri.start('dance', { forced: true })
  if (cmd === 'come') {
    const p = world.landing(capri.cursor.x, capri.cursor.y - 20, world.height + 100) ?? world.floor
    capri.start('teleport', { spot: { p, x: Math.max(p.x1 + 30, Math.min(p.x2 - 30, capri.cursor.x)) } })
  }
  if (cmd.startsWith('act:')) capri.start(cmd.slice(4))
  if (cmd === 'scene:gopnik') capri.scene('bigsit', { pose: 'squat', costume: 'gopnik' })
  else if (cmd.startsWith('scene:')) capri.scene(cmd.slice(6) as SceneKind)
  if (cmd === 'stop') {
    // СТОП: замолчать, свернуть сцены и гаджеты, бросить своё дело; режим — «тихая», пока не включишь обратно
    voice.interrupt()
    stage.stop()
    ghost.hide()
    confirm.hide()
    if (capri.mode > 1) {
      applyMode(1, false)
      api?.talkState?.({ mode: 1 })
    }
    capri.selfBusy = false
    // сцена могла застать её в прыжке — ставим на пол, чтобы не шлёпнулась и не перебила «Стоп!» своим «Ай!»
    if (capri.visible && !capri.body.onGround) capri.landAt(capri.body.x)
    capri.start('idle')
    say('Стоп! Ничего не трогаю. Вернуть — в трее: «Самостоятельность».')
  }
  // настройки → Память: забыть одну запись или всё
  if (cmd.startsWith('memory:')) {
    const what = cmd.slice(7)
    voice.send({ t: 'memory', forget: what === 'all' ? 'all' : Number(what) })
  }
  if (cmd.startsWith('chat:')) voice.chat(cmd.slice(5)) // для сценария проверки (CAPRI_DEMO)
  if (cmd.startsWith('corner:')) moveCorner(cmd.slice(7)) // Ctrl+Alt+G, трей
  if (cmd.startsWith('returned:')) capri.onSense({ kind: 'returned', awaySec: Number(cmd.slice(9)) || 600 }) // то же: «носитель вернулся»
  if (cmd.startsWith('perm:')) {
    const [group, mode] = cmd.slice(5).split('=')
    voice.send({ t: 'perm', group, mode })
  }
  if (cmd.startsWith('settings:')) {
    const eq = cmd.indexOf('=')
    const k = cmd.slice(9, eq)
    const v = cmd.slice(eq + 1)
    const val: unknown =
      k === 'voice_on' || k === 'vision_on' || k === 'voice_main' || k === 'voice_free' || k === 'speakers'
        ? v === '1'
        : k === 'vision_blacklist'
          ? v.split(/[,;\n]/).map((x) => x.trim()).filter((x) => x.length >= 2)
          : v
    voice.send({ t: 'settings', [k]: val })
    if (k === 'vision_on') {
      capri.visionOn = v === '1'
      if (!capri.visionOn) capri.onLooking(false)
    }
  }
  // Ctrl+Alt+B — «ослепить» / вернуть зрение: говорит об этом вслух пузырём, чтобы было ясно, в каком она режиме
  if (cmd === 'blind:1') say('Ладно-ладно, не подглядываю. Глаза закрыты.')
  if (cmd === 'blind:0') say('О, снова вижу! Что у тебя тут?')
  if (cmd.startsWith('gadget:')) capri.start(cmd.slice(7), cmd === 'gadget:gadgetErase' ? { reason: 'bored' } : {})
  // бонусы: Ctrl+Alt+Y — перевод; Ctrl+Alt+F и трей — фокус; мозг — focus:25 / focus:off (фразу он сказал сам)
  if (cmd === 'translate') void translateSelection()
  if (cmd.startsWith('vibe')) void vibe.play((cmd.split(':')[1] as 'midnight' | 'friday' | 'mood' | 'done') || 'done', true) // мозг: «я закончил»; проверки
  if (cmd === 'stop') vibe.stop()
  if (cmd.startsWith('sample:')) voice.send({ t: 'sample', engine: cmd.slice(7) })
  if (cmd === 'focus:toggle') {
    if (focus.on) focusStop(true)
    else focusStart(25, true)
  }
  if (cmd === 'focus:off') focusStop(false)
  if (/^focus:\d{1,3}$/.test(cmd)) focusStart(Number(cmd.slice(6)), false)
  if (cmd === 'focus:skip') focus.skip() // для проверок: перемотать к концу текущей части
  // пасхалки по команде (проверки и режим съёмки): egg:konami, egg:satellite, egg:newYear…
  if (cmd === 'egg:konami') eggs.konami()
  else if (cmd === 'egg:satellite') eggs.satellite(true)
  else if (cmd.startsWith('egg:')) eggs.celebrate(cmd.slice(4))
}
api?.onCommand(runCommand)
if (import.meta.env.DEV) (window as unknown as { __cmd: (c: string) => void; __pc: (e: { kind: string }) => void }).__cmd = runCommand
if (import.meta.env.DEV) (window as unknown as { __pc: (e: { kind: string }) => void }).__pc = (e) => onPc(e)

// ---------- мышь ----------
window.addEventListener('mousemove', (e) => capri.onCursor(e.clientX, e.clientY))
window.addEventListener('mousedown', (e) => capri.onMouseDown(e.clientX, e.clientY, e.button))
window.addEventListener('mouseup', () => capri.onMouseUp())
window.addEventListener('dblclick', () => capri.onDblClick())
window.addEventListener('wheel', (e) => capri.onWheel(e.deltaY), { passive: true })
window.addEventListener('contextmenu', (e) => e.preventDefault())

// ---------- бонусы (ТЗ 3.10): перевод выделенного, режим фокуса, события ПК, пасхалки ----------
const trans = new TransCard((t) => api?.clipboardWrite?.(t))
let transId = 0
/** Ctrl+Alt+Y: скопировать выделенное (буфер обмена вернётся как был) → карточка → перевод от мозга */
async function translateSelection(): Promise<void> {
  const fg = senses.ctx.fg
  if (fg && privateWindow(fg.title, fg.exe)) {
    say('Тут личное окно — не трогаю и не перевожу.')
    return
  }
  // в консоли Ctrl+C без выделения прервал бы программу — там берём то, что уже скопировано
  const keys = senses.category !== 'terminal'
  const text = ((await api?.copySelection?.(keys)) ?? '').trim()
  if (!text) {
    say(keys ? 'Выдели текст мышкой — и снова Ctrl+Alt+Y.' : 'В консоли сначала скопируй текст, потом Ctrl+Alt+Y.')
    return
  }
  const id = ++transId
  trans.begin(id, text, [capri.cursor.x, capri.cursor.y])
  if (!voice.up) {
    trans.done(id, { text: '', err: 'Мозг ещё не подключился — попробуй через пару секунд.', to: '', by: '' })
    return
  }
  capri.showFace('focus', 3, 0.7)
  voice.send({ t: 'translate', id, text })
}

const focus = new Focus()
let focusNagAt = 0
let distractSince = 0
/** помодоро: включить (announce — она скажет сама; из мозга — фразу уже сказал мозг) */
function focusStart(min: number, announce: boolean): void {
  focus.start(min)
  console.info(`[capri] фокус: ${focus.workMin} мин`)
  capri.focusOn = true
  focusNagAt = 0
  distractSince = 0
  api?.talkState?.({ focus: true })
  if (announce) say(bonusLine('focusStart', { m: focus.workMin }))
  if (capri.visible && !['hiddenFs', 'scene'].includes(capri.act.name)) capri.start('working')
}
function focusStop(announce: boolean): void {
  if (!focus.on) return
  const n = focus.done
  const x = focus.escapes
  focus.stop()
  console.info(`[capri] фокус снят: помидоров ${n}, побегов ${x}`)
  capri.focusOn = false
  api?.talkState?.({ focus: false })
  if (announce) say(bonusLine('focusEnd', { n: plural(n, 'помидор', 'помидора', 'помидоров'), x: x ? plural(x, 'раз', 'раза', 'раз') : 'ни разу' }))
}
function focusTick(): void {
  const ev = focus.update()
  if (ev) console.info(`[capri] фокус → ${ev}`)
  if (ev === 'break' && focus.done % 2 === 0 && app.music) {
    void vibe.play('done', true) // каждый второй помидор — отметить музыкой
  } else if (ev === 'break') {
    say(bonusLine(focus.longBreak ? 'focusLongBreak' : 'focusBreak'))
    const [x, y] = capri.headTop()
    pix.burst(x, y - 30, 30, RAMP_NEON, 380)
    if (capri.visible && !['hiddenFs', 'scene'].includes(capri.act.name)) capri.start('stretch')
  } else if (ev === 'work') {
    say(bonusLine('focusBack'))
    if (capri.visible && !['hiddenFs', 'scene'].includes(capri.act.name)) capri.start('wave')
  }
  // охрана: работа идёт, а на экране ютуб или игра дольше 8 секунд — гонит (не чаще раза в 40 с)
  if (focus.phase !== 'work') return
  const fg = senses.ctx.fg
  const bad = !!fg && focus.distracting(senses.category, fg.title ?? '')
  const t = performance.now()
  if (!bad) {
    distractSince = 0
    return
  }
  if (!distractSince) distractSince = t
  if (t - distractSince < 8000 || t - focusNagAt < 40000) return
  focusNagAt = t
  focus.nag()
  say(bonusLine('focusNag', { m: focus.minutesLeft }))
  capri.showFace('grumpy', 3, 0.9)
  capri.emote('anger')
}

const eggs = new Eggs(capri, pix, fx, (t) => say(t))
// события ПК от главного процесса (флешки, зарядка, видеокарта, Konami) и свои (батарея, наушники)
function onPc(e: { kind: string; [k: string]: unknown }): void {
  console.info(`[capri] событие ПК: ${e.kind}`)
  if (e.kind === 'konami') {
    if (app.eggs !== false) eggs.konami()
    return
  }
  if (app.pc_events !== false) capri.onPc(e)
}
api?.onPc?.(onPc)
// вайб-моменты: полночь, пятница вечер, отличное настроение, «я закончил» (мозг) и каждый второй помидор
const vibe = new Vibe(capri, pix, (t) => say(t), {
  music: () => !!app.music,
  volume: () => Number(app.music_volume),
  musicPlaying: () => !!senses.audio.music,
  allowed: () => capri.mode >= 2 && !capri.quietHours && !focus.on && !entering && !stage.busy && !['hiddenFs', 'scene'].includes(capri.act.name) && senses.state !== 'typing' && senses.state !== 'gaming' && senses.state !== 'away'
})
if (import.meta.env.DEV) Object.assign(window as unknown as Record<string, unknown>, { __trans: trans, __focus: focus, __eggs: eggs })
watchDevices(onPc)

// ---------- внешний вид и тихие часы (настройки) ----------
/** тихие часы: с quiet_from до quiet_to (через полночь — тоже) */
function inQuietHours(): boolean {
  if (!app.quiet_hours) return false
  const h = new Date().getHours()
  const a = Number(app.quiet_from)
  const b = Number(app.quiet_to)
  return a === b ? false : a < b ? h >= a && h < b : h >= a || h < b
}
function applyLook(): void {
  const clampN = (v: unknown, lo: number, hi: number, d: number): number => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d)
  capri.size = clampN(app.size, 0.8, 1.3, 1)
  capri.glitchK = clampN(app.glitch, 0, 1, 1)
  capri.speedK = clampN(app.speed, 0.6, 1.5, 1)
  document.body.classList.toggle('no-ghost', app.ghost_cursor === false)
  document.body.classList.toggle('calm-fx', capri.glitchK < 0.35) // слабые глитчи — без цветных разводов
  const q = inQuietHours()
  if (q !== capri.quietHours) {
    capri.quietHours = q
    console.info(`[capri] тихие часы: ${q ? 'начались' : 'кончились'}`)
  }
  sfx.on = app.sfx !== false && !q
}
window.setInterval(applyLook, 30000)

// ---------- главный цикл ----------
let last = performance.now()
let acc12 = 0
let acc24 = 0
function loop(now: number): void {
  requestAnimationFrame(loop)
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  senses.tickAudio()
  capri.update(dt)
  stage.update(dt)
  pix.update(dt)
  ghost.update(dt)
  // игровой режим: плашка «на связи» вместо человечка
  const W = world.width || window.innerWidth
  const H = world.height || window.innerHeight
  const game = gameOn()
  if (!game && comm.away && capri.act.name !== 'hiddenFs') comm.away = false // вышел из игры — в следующей снова на связи
  comm.show(game && !comm.away)
  comm.update(dt, W, H, capri.cursor, voiceLevel, capri.voiceSpeaking ? 'talk' : capri.voiceActive ? 'think' : hearingNow ? 'hear' : 'idle')
  capri.commAnchor = comm.visible ? () => comm.anchor() : null
  if (game && !comm.away) {
    gameSince += dt
    if (!gameHinted && gameSince > 2.5 && capri.mode >= 1 && !capri.voiceActive) {
      gameHinted = true
      say('Я на связи. Загораживаю — скажи «Капри, поменяй угол».')
    }
  } else gameSince = 0
  confirm.update(dt, capri.visible ? capri.headTop() : [world.width - 80, world.height - 200], W, H)
  trans.update(W, H)
  focusTick()
  eggs.update(app.eggs !== false)
  voice.tick()
  acc12 += dt
  acc24 += dt
  if (acc12 >= 1 / 12) {
    acc12 %= 1 / 12
    if (capri.visible) capri.step12()
  }
  if (acc24 >= 1 / 24) {
    acc24 %= 1 / 24
    if (capri.visible) capri.step24()
  }
  if (stage.busy) bubbleEl.classList.add('hidden')
  if (!bubbleEl.classList.contains('hidden')) {
    const w = bubbleEl.offsetWidth
    if (comm.visible || game) {
      // в игре пузырь стоит сбоку от плашки (спряталась — голос всё равно «из угла»)
      const [bx, by] = comm.bubblePos(w, bubbleEl.offsetHeight, world.width || window.innerWidth, world.height || window.innerHeight)
      bubbleEl.style.left = `${bx}px`
      bubbleEl.style.top = `${by}px`
    } else {
      const [hx, hy] = capri.headTop()
      const left = Math.max(10, Math.min(world.width - w - 10, hx - w - 20))
      bubbleEl.style.left = `${left}px`
      bubbleEl.style.top = `${Math.max(10, hy - bubbleEl.offsetHeight - 6)}px`
    }
  }
}
requestAnimationFrame(loop)

// ---------- появление под музыку (если трек лежит в assets/music) ----------
let entering = false
/** manual — позвали сами (Ctrl+Alt+R, трей): всегда большое появление с музыкой.
 *  Сама она так появляется только при первом запуске за день; в остальные разы — быстро и без музыки. */
async function entrance(manual = false): Promise<void> {
  if (entering) return
  entering = true
  capri.visible = false
  capri.rig.dissolve(1, 1)
  capri.start('hidden')
  let map: BeatMap = { beats: Array.from({ length: 12 }, (_, i) => 0.4 + i * 0.5), downbeats: [0.4, 2.4, 4.4], drop: 2.2, duration: 3 }
  let song: Playing | null = null
  // настройки приходят из главного процесса (окно само их спрашивает сразу при запуске); от них зависит, с музыкой ли она появится.
  // Раньше ждали 0,5 с — на холодном первом запуске не успевали, и она появлялась молча
  await Promise.race([settingsReady, new Promise((r) => window.setTimeout(r, 6000))])
  const first = app.first_today && !greetDecided
  greetDecided = true
  app.first_today = false
  const full = manual || (first && capri.mode >= 1)
  // день отмечается «поздоровалась» только теперь — когда большое появление правда началось
  if (first) api?.greeted?.()
  if (full) {
    // трек появления: свой трек носителя (%APPDATA%\Capri\music\intro.mp3, рядом можно intro.beats.json), личный трек автора
    // (его нет в публичной сборке) или тема Капри (tools/release/make_theme.py). Громкость каждого выравнивает микшер
    const tracks: (() => Promise<Track | null>)[] = [
      ...(app.intro_track === 'theme'
        ? []
        : [() => mixer.userTrack('intro'), () => mixer.load('capri://music/intro_high_forever.ogg', 'capri://music/intro_high_forever.beats.json')]),
      () => mixer.load('capri://music/intro_theme.ogg', 'capri://music/intro_theme.beats.json')
    ]
    for (const get of tracks) {
      const tr = await get()
      if (!tr) continue
      map = tr.map
      console.info(`[capri] трек появления: ${tr.url} · дроп ${map.drop.toFixed(2)} с · долей ${map.beats.length}`)
      if (app.music && !capri.quietHours) {
        const s = mixer.play(tr, Number(app.music_volume))
        song = s
        // длинный свой трек — плавно гасим, когда появление закончилось
        window.setTimeout(() => s.fade(1800), Math.max(1000, (map.duration - 1.8) * 1000))
      }
      break
    }
  }
  const t0 = performance.now()
  const clock = (): number => (song ? song.time : (performance.now() - t0) / 1000)
  const spawnX = world.width - 300
  const floor = world.floorY || world.height - 48
  let nb = 0
  let filled = 0
  const P = pix.P
  const barW = 24
  const bx = Math.round(spawnX / P) - barW / 2
  const by = Math.round((floor - 150) / P)
  const loadingBar = (): void =>
    pix.hold('loading', (p) => {
      p.rect(bx - 1, by - 1, barW + 2, 6, 0xff0c040c >>> 0)
      for (let i = 0; i < barW; i++) if (i < filled) p.rect(bx + i, by, 1, 4, i % 3 === 0 ? 0xff6bfa00 : 0xff4608ff)
      p.glint(bx + Math.min(filled, barW - 1), by + 2, 2, 0xfffcfcfc, filled < barW ? 1 : 0)
    })
  loadingBar()
  const tick = (): void => {
    const t = clock()
    while (nb < map.beats.length && map.beats[nb] <= t && t < map.drop) {
      const isDown = map.downbeats.some((d) => Math.abs(d - map.beats[nb]) < 0.02)
      fx.noise(spawnX, floor - 100)
      filled = Math.min(barW, Math.round(((nb + 1) / Math.max(1, map.beats.filter((b) => b < map.drop).length)) * barW))
      pix.burst(spawnX + (filled - barW / 2) * P, by * P, isDown ? 10 : 4, isDown ? RAMP_HOT : RAMP_NEON, isDown ? 220 : 120)
      if (isDown) fx.lightning(spawnX + (Math.random() - 0.5) * 700, 0, spawnX + (Math.random() - 0.5) * 120, floor - 60, false)
      nb++
    }
    if (t >= map.drop) {
      pix.drop('loading')
      pix.flash(spawnX, by * P, 10)
      pix.ring(spawnX, by * P, 220, 0.45)
      pix.burst(spawnX, by * P, 40, RAMP_HOT, 520)
      fx.lightning(spawnX + 140, -10, spawnX, floor - 60)
      fx.flash(0.35, 160)
      // на дропе — сразу крупно: сидит в углу и здоровается, потом собирается в «человечка»
      capri.visible = true
      capri.body.x = spawnX
      capri.body.y = floor
      capri.body.onGround = true
      capri.body.platform = world.floor
      if (!full || !capri.scene('bigsit', { pose: 'squat', lines: [{ t: 'Йо! Загрузка завершена.', e: 'joy' }, { t: 'Я живая. И я теперь тут живу.', e: 'playful' }] })) capri.appear(spawnX)
      entering = false
      // особая дата (Новый год, 14 февраля, её день рождения…) — поздравит раз за день, когда освободится
      if (app.eggs !== false && eggs.today()) whenCalm(() => eggs.celebrate())
      return
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}
void entrance()
