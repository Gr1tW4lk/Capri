// Главный процесс Electron: прозрачный оверлей поверх экрана, клики насквозь (кроме героини),
// курсор и края окон для её «мира», трей и хоткеи.
import { app, BrowserWindow, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, Menu, nativeImage, net, protocol, safeStorage, screen, session, shell, Tray } from 'electron'
import { readContext, shakeWindow } from './context'
import { copySelection, tugCursor, watchPc } from './pc'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { basename, extname, join, normalize, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { platforms } from './windows'

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

protocol.registerSchemesAsPrivileged([
  // corsEnabled: оверлей открыт с file:// — без этого fetch('capri://…') (карта долей трека) режется CORS
  { scheme: 'capri', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }
])

// в установленной программе ассеты и мозг лежат в resources рядом с app.asar; при разработке — в папке проекта
const RES_DIR = app.isPackaged ? process.resourcesPath : resolve(app.getAppPath(), '..')
const ASSETS_DIR = join(RES_DIR, 'assets')

const bootAt = Date.now()
let overlay: BrowserWindow | null = null
let chatWin: BrowserWindow | null = null
let settingsWin: BrowserWindow | null = null

// ---------- настройки лица (%APPDATA%\Capri\app.json); настройки мозга — у мозга (settings.json)
// CAPRI_DATA — другая папка данных (для проверок): та же, что у мозга, в ней же память и её зеркало memory_view.json
const APP_DIR = process.env['CAPRI_DATA'] || join(app.getPath('appData'), 'Capri')
const APP_FILE = join(APP_DIR, 'app.json')
const appSettings: Record<string, unknown> = { music: true, music_volume: 1, voice_fx: 0.45, autonomy_mode: 2, chaos: true, scenes: true, model: 'fable', game_mode: true, game_corner: 'br', film_mode: false, pc_events: true, eggs: true,
  intro_track: 'auto', voice_volume: 1, sfx: true, sfx_volume: 0.4, quiet_hours: false, quiet_from: '23', quiet_to: '8',
  size: 1, glitch: 1, speed: 1, ghost_cursor: true, tug: true }

// режим съёмки (ТЗ 3.10): номера по хоткеям, крупные пузыри, в настройках и трее не видно ключа, трат и памяти
const FILM_KEYS: [string, string, string][] = [
  ['1', 'entrance', 'Появление под музыку'],
  ['2', 'act:possess', 'Захват окна'],
  ['3', 'dance', 'Танец'],
  ['4', 'act:graffiti', 'Граффити'],
  ['5', 'scene:gopnik', 'На кортах'],
  ['6', 'scene:facewin', 'Окно с её лицом'],
  ['7', 'scene:tear', 'Разлом с глазом'],
  ['8', 'scene:edgepeek', 'Выглянуть из-за края'],
  ['9', 'gadget:gadgetErase', 'Del-бластер'],
  ['0', 'come', 'Ко мне!']
]
const filming = (): boolean => appSettings.film_mode === true

// ---------- хоткеи (ТЗ 3.9): меняются в настройках → Система; рация (ptt) слушается мозгом
type Hotkey = { id: string; label: string; def: string; run?: () => void }
const HOTKEYS: Hotkey[] = [
  { id: 'chat', label: 'Написать ей', def: 'Control+Alt+Space', run: () => toggleChat() },
  { id: 'ptt', label: 'Рация (держать)', def: 'Control+Alt+T' },
  { id: 'hide', label: 'Спрятать / показать', def: 'Control+Alt+H', run: () => toggleVisible() },
  { id: 'blind', label: 'Не смотреть на экран', def: 'Control+Alt+B', run: () => setVision(!talkState.vision) },
  { id: 'corner', label: 'В игре — другой угол', def: 'Control+Alt+G', run: () => send('capri:command', 'corner:next') },
  { id: 'translate', label: 'Перевести выделенное', def: 'Control+Alt+Y', run: () => send('capri:command', 'translate') },
  { id: 'focus', label: 'Фокус — помодоро', def: 'Control+Alt+F', run: () => send('capri:command', 'focus:toggle') },
  { id: 'entrance', label: 'Появиться заново', def: 'Control+Alt+R', run: () => send('capri:command', 'entrance') },
  { id: 'stop', label: 'СТОП', def: 'Control+Alt+Escape', run: () => send('capri:command', 'stop') }
]
const hkSaved = (): Record<string, string> => (appSettings.hotkeys && typeof appSettings.hotkeys === 'object' ? (appSettings.hotkeys as Record<string, string>) : {})
const hkAccel = (id: string): string => hkSaved()[id] || HOTKEYS.find((h) => h.id === id)?.def || ''
/** «Control+Alt+Space» → «Ctrl+Alt+Space» — для трея и настроек */
const hkPretty = (acc: string): string => acc.replace(/Control/g, 'Ctrl').replace('Escape', 'Esc')
const hk = (id: string): string => `  (${hkPretty(hkAccel(id))})`
let hkActive: string[] = []
/** зарегистрировать все хоткеи; занятое другой программой — откатываем на стандартное */
function registerHotkeys(): string[] {
  for (const a of hkActive) globalShortcut.unregister(a)
  hkActive = []
  const failed: string[] = []
  for (const h of HOTKEYS) {
    if (!h.run) continue
    let acc = hkAccel(h.id)
    let ok = false
    try {
      ok = globalShortcut.register(acc, h.run)
    } catch {
      ok = false
    }
    if (!ok && acc !== h.def) {
      failed.push(h.label)
      acc = h.def
      try {
        ok = globalShortcut.register(acc, h.run)
      } catch {
        ok = false
      }
    }
    if (ok) hkActive.push(acc)
  }
  return failed
}
/** настройки → Система: новое сочетание (пусто — стандартное) */
function setHotkey(id: string, acc: string): void {
  const h = HOTKEYS.find((x) => x.id === id)
  if (!h) return
  const okFmt = /^((Control|Alt|Shift|Super)\+){1,3}([A-Z0-9]|F\d{1,2}|Space|Escape|Tab|Enter|Backquote)$|^F\d{1,2}$/.test(acc)
  const all = { ...hkSaved() }
  if (!acc || acc === h.def || !okFmt) delete all[id]
  else all[id] = acc
  appSettings.hotkeys = all
  saveAppSettings()
  if (id === 'ptt') send('capri:command', `settings:ptt_key=${hkAccel('ptt')}`)
  else registerHotkeys()
  rebuildTray()
}
/** хоткеи номеров живут, только пока включён режим съёмки — в обычной жизни Ctrl+Alt+цифры не заняты */
function filmKeys(): void {
  for (const [k, cmd] of FILM_KEYS) {
    const acc = `Control+Alt+${k}`
    if (filming() && !globalShortcut.isRegistered(acc)) globalShortcut.register(acc, () => send('capri:command', cmd))
    if (!filming() && globalShortcut.isRegistered(acc)) globalShortcut.unregister(acc)
  }
}
function setFilm(on: boolean): void {
  appSettings.film_mode = on
  saveAppSettings()
  filmKeys()
  send('capri:app-settings', appSettings)
  rebuildTray()
}
const MODES = ['Сон', 'Тихая', 'Живая', 'Хаос']
const clampMode = (v: unknown): number => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.max(0, Math.min(3, n)) : 2
}

/** какая моделька на экране: fable — новая, opus — прежняя (для сравнения) */
function setModelPack(m: 'fable' | 'opus'): void {
  appSettings.model = m
  saveAppSettings()
  send('capri:app-settings', appSettings)
  rebuildTray()
}
// свой трек появления в %APPDATA%\Capri\music: intro.mp3 / .ogg / …
const MUSIC_EXT = ['mp3', 'ogg', 'm4a', 'wav', 'flac']
function ownTrack(name: string): string {
  for (const e of MUSIC_EXT) if (existsSync(join(APP_DIR, 'music', `${name}.${e}`))) return `${name}.${e}`
  return ''
}
// самый первый запуск на этом ПК (настроек ещё нет) — после появления откроется инструкция
const firstEver = !existsSync(APP_FILE)
try {
  const saved = JSON.parse(readFileSync(APP_FILE, 'utf8')) as Record<string, unknown>
  // раньше был выключатель «Живёт сама»: выключен — это теперь режим «Тихая»
  if (saved.autonomy_live === false && saved.autonomy_mode === undefined) saved.autonomy_mode = 1
  delete saved.autonomy_live
  Object.assign(appSettings, saved)
} catch {
  /* первый запуск */
}
appSettings.autonomy_mode = clampMode(appSettings.autonomy_mode)
// звук выровнен по громкости (mixer.ts): 100% музыки = её голос на 100%. Прежнее «по умолчанию» 75% — теперь 100%
if (Number(appSettings.mix_v ?? 0) < 2) {
  if (appSettings.music_volume === 0.75) appSettings.music_volume = 1
  appSettings.mix_v = 2
  if (!firstEver) saveAppSettings()
}
// первый запуск за день (день начинается в 5 утра) — появляется с музыкой; остальные разы — быстро и тихо
const dayNow = (): string => {
  const d = new Date(Date.now() - 5 * 3600 * 1000)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}
// «Под музыку при каждом запуске» (Настройки → Музыка и звук) — большое появление на каждом запуске, а не только первом за день
let firstToday = appSettings.intro_every === true || appSettings.greet_day !== dayNow()
const SETTINGS_DELAY = process.env['CAPRI_SNAP'] ? Number(process.env['CAPRI_TEST_SETTINGS_DELAY'] || 0) : 0

/** режим самостоятельности 0–3: трей, настройки, СТОП (announce — она скажет об этом пузырём) */
function setMode(v: unknown): void {
  const m = clampMode(v)
  if (m !== appSettings.autonomy_mode) {
    appSettings.autonomy_mode = m
    saveAppSettings()
    send('capri:app-settings', appSettings)
  }
  rebuildTray()
}
function saveAppSettings(): void {
  try {
    mkdirSync(APP_DIR, { recursive: true })
    writeFileSync(APP_FILE, JSON.stringify(appSettings, null, 1), 'utf8')
  } catch (e) {
    console.error('[capri] настройки не сохранились', e)
  }
}
/** на каком мониторе она живёт (настройки → Внешний вид); нет такого — на основном */
function capriDisplay(): Electron.Display {
  const all = screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
  const i = Number(appSettings.display ?? -1)
  return Number.isInteger(i) && i >= 0 && i < all.length ? all[i] : screen.getPrimaryDisplay()
}
function displayList(): [string, string][] {
  const primary = screen.getPrimaryDisplay().id
  const all = screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
  return [['-1', 'Основной'], ...all.map((d, i): [string, string] => [String(i), `${i + 1}: ${d.size.width}×${d.size.height}${d.id === primary ? ' (основной)' : ''}`])]
}
/** сменили монитор: переносим оверлей и её «мир» */
function moveToDisplay(): void {
  const b = capriDisplay().bounds
  overlay?.setBounds({ x: b.x, y: b.y, width: b.width, height: b.height })
  sendDisplay()
}
const CORE_KEYS = new Set(['mic_mode', 'voice_on', 'vision_on', 'comment_rate', 'vision_blacklist', 'brain', 'tts_engine', 'voice_main', 'voice_free', 'stt_device', 'base_url', 'llm_model', 'daily_limit', 'mic_device', 'speakers', 'spoilers'])
const BOOL_KEYS = new Set(['voice_on', 'vision_on', 'voice_main', 'voice_free', 'speakers', 'spoilers'])

// ключ OpenRouter из окна настроек: лежит зашифрованным средствами Windows (DPAPI), в интерфейс и в журнал не возвращается никогда.
// Нет файла — мозг берёт ключ из .env, как раньше.
const KEY_FILE = join(APP_DIR, 'key.bin')
function savedKey(): string {
  try {
    return safeStorage.isEncryptionAvailable() && existsSync(KEY_FILE) ? safeStorage.decryptString(readFileSync(KEY_FILE)) : ''
  } catch {
    return ''
  }
}
/** то, что вставили в поле, → сам ключ: без пробелов, переносов, кавычек и слова Bearer */
function cleanKey(raw: string): string {
  return raw.replace(/^\s*(authorization:\s*)?bearer\s+/i, '').replace(/[\s"'“”«»‘’`]/g, '')
}
/** сохранить ключ (пустой — убрать). Возвращает причину отказа — чтобы окно настроек сказало правду, а не «сохранён» */
function saveKey(raw: string): { ok: boolean; why?: string } {
  try {
    const key = cleanKey(raw)
    if (!key) {
      rmSync(KEY_FILE, { force: true })
      return { ok: true }
    }
    if (!/^[\x21-\x7e]{20,300}$/.test(key)) return { ok: false, why: key.length < 20 ? 'ключ слишком короткий — скопируй его целиком' : 'в ключе есть лишние символы — скопируй только сам ключ (sk-or-…)' }
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, why: 'Windows не дал зашифровать ключ — попробуй перезапустить Капри' }
    mkdirSync(APP_DIR, { recursive: true })
    writeFileSync(KEY_FILE, safeStorage.encryptString(key))
    return { ok: true }
  } catch (e) {
    return { ok: false, why: `не удалось записать ключ (${(e as Error).message.slice(0, 60)})` }
  }
}

// автозапуск с Windows: в сборке — сам «Капри.exe»; при разработке — electron.exe с папкой приложения
// (без неё Windows при входе запустил бы пустой Electron)
function loginItem(): { path: string; args: string[] } {
  return { path: process.execPath, args: app.isPackaged ? ['--autostart'] : [app.getAppPath(), '--autostart'] }
}
function setAutostart(on: boolean): void {
  app.setLoginItemSettings({ openAtLogin: on, ...loginItem() })
}
function autostartOn(): boolean {
  try {
    return app.getLoginItemSettings(loginItem()).openAtLogin
  } catch {
    return false
  }
}

// инструкция для подписчиков (guide.html): трей → «Как пользоваться», и сама — при самом первом запуске
let guideWin: BrowserWindow | null = null
function openGuide(): void {
  if (guideWin && !guideWin.isDestroyed()) {
    guideWin.show()
    guideWin.focus()
    return
  }
  guideWin = new BrowserWindow({
    width: 900,
    height: 620,
    frame: false,
    resizable: false,
    backgroundColor: '#07040c',
    title: 'Капри — как пользоваться',
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  guideWin.once('ready-to-show', () => guideWin?.show())
  if (process.env['ELECTRON_RENDERER_URL']) guideWin.loadURL(process.env['ELECTRON_RENDERER_URL'] + '/guide.html')
  else guideWin.loadFile(join(__dirname, '../renderer/guide.html'))
}

function openSettings(): void {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show()
    settingsWin.focus()
    return
  }
  settingsWin = new BrowserWindow({
    width: 820,
    height: 560,
    frame: false,
    resizable: false,
    backgroundColor: '#07040c',
    title: 'Капри — настройки',
    show: false,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  settingsWin.once('ready-to-show', () => settingsWin?.show())
  if (process.env['ELECTRON_RENDERER_URL']) settingsWin.loadURL(process.env['ELECTRON_RENDERER_URL'] + '/settings.html')
  else settingsWin.loadFile(join(__dirname, '../renderer/settings.html'))
}

// ---------- мозг (Python): запускаем сами, с портом и секретным токеном; упал — перезапускаем
const CORE_DIR = join(RES_DIR, 'core')
const coreToken = randomBytes(16).toString('hex')
let core: ChildProcess | null = null
let corePort = 0
let coreReady = false
let quitting = false
let coreRestarts: number[] = []

function sendCore(): void {
  send('capri:core', coreReady ? { port: corePort, token: coreToken } : null)
}

function startCore(): void {
  // установленная программа — собранный capri-core.exe; при разработке — питон из core/.venv
  const exe = app.isPackaged ? join(CORE_DIR, 'capri-core.exe') : join(CORE_DIR, '.venv', 'Scripts', 'python.exe')
  if (!existsSync(exe)) {
    console.warn('[capri] мозг не найден:', exe)
    return
  }
  corePort = 47000 + Math.floor(Math.random() * 900)
  coreReady = false
  const key = savedKey()
  core = spawn(exe, app.isPackaged ? [] : ['-m', 'capri_core'], {
    cwd: CORE_DIR,
    windowsHide: true,
    env: { ...process.env, ...(key ? { OPENROUTER_API_KEY: key } : {}), CAPRI_PORT: String(corePort), CAPRI_TOKEN: coreToken, CAPRI_PARENT_PID: String(process.pid), PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' }
  })
  core.stdout?.on('data', (d: Buffer) => {
    const t = d.toString('utf8')
    process.stdout.write(t)
    if (!coreReady && t.includes('ready port=')) {
      coreReady = true
      sendCore()
    }
  })
  core.stderr?.on('data', (d: Buffer) => process.stderr.write(d.toString('utf8')))
  core.on('exit', (code) => {
    core = null
    coreReady = false
    sendCore()
    if (quitting) return
    const now = Date.now()
    coreRestarts = coreRestarts.filter((t) => now - t < 60000)
    if (coreRestarts.length >= 5) {
      console.error('[capri] мозг падает слишком часто, код', code)
      return
    }
    coreRestarts.push(now)
    setTimeout(startCore, 2000)
  })
}

// ---------- окно чата (Ctrl+Alt+Space): пишешь ей текстом, отвечает голосом и пузырём
function toggleChat(): void {
  if (chatWin && !chatWin.isDestroyed() && chatWin.isVisible()) {
    chatWin.hide()
    return
  }
  const wa = capriDisplay().workArea
  const w = 520
  const h = 84
  if (!chatWin || chatWin.isDestroyed()) {
    chatWin = new BrowserWindow({
      width: w,
      height: h,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
    })
    chatWin.setAlwaysOnTop(true, 'screen-saver')
    chatWin.on('blur', () => chatWin?.hide())
    if (process.env['ELECTRON_RENDERER_URL']) chatWin.loadURL(process.env['ELECTRON_RENDERER_URL'] + '/chat.html')
    else chatWin.loadFile(join(__dirname, '../renderer/chat.html'))
  }
  chatWin.setBounds({ x: Math.round(wa.x + (wa.width - w) / 2), y: Math.round(wa.y + wa.height - h - 70), width: w, height: h })
  chatWin.show()
  chatWin.focus()
}
let tray: Tray | null = null

function createOverlay(): void {
  const display = capriDisplay()
  const { x, y, width, height } = display.bounds
  overlay = new BrowserWindow({
    x, y, width, height,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    focusable: false,
    alwaysOnTop: true,
    show: false,
    enableLargerThanScreen: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  })
  overlay.setBounds({ x, y, width, height })
  overlay.setAlwaysOnTop(true, 'screen-saver')
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false })
  overlay.setIgnoreMouseEvents(true, { forward: true })
  overlay.once('ready-to-show', () => overlay?.showInactive())
  overlay.webContents.on('did-finish-load', () => {
    sendDisplay()
    sendCore()
    // «первый раз за день» снимается, только когда оверлей сам скажет, что большое появление началось (capri:greeted):
    // раньше флаг сгорал здесь, и если окно не успевало его прочесть — день уже считался «поздоровалась», а музыки не было
    // проверки: CAPRI_TEST_SETTINGS_DELAY — «медленный холодный запуск», настройки доходят до окна с опозданием
    setTimeout(() => send('capri:app-settings', { ...appSettings, first_today: firstToday }), SETTINGS_DELAY)
  })

  if (process.env['ELECTRON_RENDERER_URL']) overlay.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else overlay.loadFile(join(__dirname, '../renderer/index.html'))
}

function send(channel: string, data: unknown): void {
  if (overlay && !overlay.isDestroyed()) overlay.webContents.send(channel, data)
}

function sendDisplay(): void {
  const d = capriDisplay()
  send('capri:display', { width: d.bounds.width, height: d.bounds.height, floorY: d.workArea.y + d.workArea.height - d.bounds.y })
}

function toggleVisible(): void {
  if (!overlay) return
  if (overlay.isVisible()) overlay.hide()
  else overlay.showInactive()
}

// трей: перестраивается при смене режима микрофона, голоса и счётчика денег
const talkState = {
  mic: 'name',
  voice: true,
  cost: 0,
  up: false,
  key: false,
  vision: true,
  rate: 'normal',
  blacklist: [] as string[],
  permissions: {} as Record<string, string>,
  // мозг: что выбрано и что работает на самом деле
  brain: 'main',
  brainNow: 'main',
  neural: false,
  freeModel: '',
  freeError: '',
  whyFree: '',
  tts: 'auto',
  winVoice: false,
  // голос по режимам мозга и распознавание речи
  voiceMain: true,
  voiceFree: true,
  stt: 'auto',
  sttNow: '',
  // режим фокуса (помодоро) — держит оверлей, трей только показывает
  focus: false,
  // мозг: адрес API и модель, потрачено сегодня, дневной лимит
  baseUrl: 'https://openrouter.ai/api/v1',
  llmModel: 'anthropic/claude-haiku-5.5',
  today: 0,
  dailyLimit: 0,
  // микрофоны из Windows, выбранный, колонки вместо гарнитуры
  mics: [] as string[],
  micDevice: '',
  speakers: false,
  spoilers: false,
  memVec: 'off'
}

/** одной строкой: какой мозг сейчас отвечает */
function brainInfo(): string {
  if (!talkState.up) return 'мозг не подключён'
  if (talkState.brainNow === 'main') return 'основной · Haiku 5.5'
  const why = talkState.brain === 'main' ? ` (${talkState.whyFree || (talkState.key ? 'основной недоступен' : 'нет ключа')})` : ''
  if (talkState.neural && talkState.freeModel) return `бесплатный · нейросеть ${talkState.freeModel.replace(/:free$/, '')}${why}`
  return `бесплатный · по скрипту${why || (talkState.key ? ` (${talkState.freeError || 'нейросеть недоступна'})` : ' (нет ключа)')}`
}
function setBrain(b: 'main' | 'free'): void {
  talkState.brain = b
  send('capri:command', `settings:brain=${b}`)
  rebuildTray()
}

/** «ослепить» / вернуть зрение (трей, настройки, Ctrl+Alt+B) */
function setVision(on: boolean, announce = true): void {
  talkState.vision = on
  send('capri:command', `settings:vision_on=${on ? 1 : 0}`)
  if (announce) send('capri:command', `blind:${on ? 0 : 1}`)
  rebuildTray()
}

function createTray(): void {
  tray = new Tray(nativeImage.createFromPath(join(ASSETS_DIR, 'capri', 'tray.png')))
  rebuildTray()
}

function rebuildTray(): void {
  if (!tray) return
  const mic = (mode: string, label: string): Electron.MenuItemConstructorOptions => ({
    label,
    type: 'radio',
    checked: talkState.mic === mode,
    click: () => {
      talkState.mic = mode
      send('capri:command', `settings:mic_mode=${mode}`)
      rebuildTray()
    }
  })
  // в режиме съёмки траты не показываем — трей может попасть в кадр
  const spent = filming() ? '' : ` · сегодня $${Math.max(talkState.today, talkState.cost).toFixed(4)}${talkState.dailyLimit ? ` из $${talkState.dailyLimit}` : ''}`
  tray.setToolTip(`Капри${filming() ? ' · режим съёмки' : spent}`)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Мозг: ${talkState.up ? 'на связи' : 'не подключён'}${spent}`, enabled: false },
      { label: `Написать ей${hk('chat')}`, click: () => toggleChat() },
      {
        label: 'Микрофон',
        submenu: [mic('name', 'Слушать, отвечать на «Капри»'), mic('ptt', 'Рация: держи Ctrl+Alt+T'), mic('off', 'Выключен')]
      },
      {
        label: 'Её голос',
        type: 'checkbox',
        checked: talkState.voice,
        click: (item) => {
          talkState.voice = item.checked
          send('capri:command', `settings:voice_on=${item.checked ? 1 : 0}`)
        }
      },
      {
        label: `Смотрит на экран${hk('blind')}`,
        type: 'checkbox',
        checked: talkState.vision,
        click: (item) => setVision(item.checked)
      },
      {
        label: `Мозг: ${talkState.brainNow === 'main' ? 'основной' : talkState.neural ? 'бесплатный (нейросеть)' : 'бесплатный (по скрипту)'}`,
        submenu: [
          { label: 'Основной — Haiku 5.5, платно', type: 'radio', checked: talkState.brain !== 'free', click: () => setBrain('main') },
          { label: 'Бесплатный — бесплатная нейросеть или скрипт', type: 'radio', checked: talkState.brain === 'free', click: () => setBrain('free') }
        ]
      },
      {
        label: `Самостоятельность: ${MODES[clampMode(appSettings.autonomy_mode)]}`,
        submenu: [
          ['Сон — только отвечает, когда позовёшь', 0],
          ['Тихая — гуляет, сама ничего не открывает', 1],
          ['Живая — комментирует, занимается своими делами', 2],
          ['Хаос — ещё и проказничает', 3]
        ].map(([label, m]): Electron.MenuItemConstructorOptions => ({
          label: String(label),
          type: 'radio',
          checked: clampMode(appSettings.autonomy_mode) === m,
          click: () => setMode(m)
        }))
      },
      { label: `Фокус — помодоро 25/5${hk('focus')}`, type: 'checkbox', checked: talkState.focus, click: () => send('capri:command', 'focus:toggle') },
      { label: `Перевести выделенное${hk('translate')}`, click: () => send('capri:command', 'translate') },
      { label: `СТОП — прервать всё${hk('stop')}`, click: () => send('capri:command', 'stop') },
      { label: 'Настройки…', click: () => openSettings() },
      { label: 'Как пользоваться', click: () => openGuide() },
      { type: 'separator' },
      { label: 'Ко мне!', click: () => send('capri:command', 'come') },
      { label: 'Станцевать', click: () => send('capri:command', 'dance') },
      { label: `Появиться ещё раз${hk('entrance')}`, click: () => send('capri:command', 'entrance') },
      { label: `В игре: пересесть в другой угол${hk('corner')}`, click: () => send('capri:command', 'corner:next') },
      {
        label: 'Моделька',
        submenu: [
          { label: 'Новая — Fable 5.2', type: 'radio', checked: appSettings.model !== 'opus', click: () => setModelPack('fable') },
          { label: 'Прежняя — Opus 5.5', type: 'radio', checked: appSettings.model === 'opus', click: () => setModelPack('opus') }
        ]
      },
      {
        label: 'Большие сцены',
        submenu: [
          { label: 'Крупно: сидит в углу', click: () => send('capri:command', 'scene:bigsit') },
          { label: 'На кортах (костюм гопника)', click: () => send('capri:command', 'scene:gopnik') },
          { label: 'Окно с её лицом', click: () => send('capri:command', 'scene:facewin') },
          { label: 'Выглянуть из-за края', click: () => send('capri:command', 'scene:edgepeek') },
          { label: 'Разлом с глазом', click: () => send('capri:command', 'scene:tear') },
          { label: 'Страница манги (на весь экран)', click: () => send('capri:command', 'scene:manga') }
        ]
      },
      {
        label: 'Гаджеты',
        submenu: [
          { label: 'Del-бластер (стереть строчку и вернуть)', click: () => send('capri:command', 'gadget:gadgetErase') },
          { label: 'Удочка (поймай баг курсором)', click: () => send('capri:command', 'gadget:gadgetFish') },
          { label: 'Камера (снимок на память)', click: () => send('capri:command', 'gadget:gadgetPhoto') }
        ]
      },
      { label: `Показать / спрятать${hk('hide')}`, click: toggleVisible },
      { type: 'separator' },
      { label: 'Режим съёмки', type: 'checkbox', checked: filming(), click: (item) => setFilm(item.checked) },
      ...(filming()
        ? [
            {
              label: 'Номера для дублей',
              submenu: FILM_KEYS.map(([k, cmd, label]): Electron.MenuItemConstructorOptions => ({ label: `${label}  (Ctrl+Alt+${k})`, click: () => send('capri:command', cmd) }))
            }
          ]
        : []),
      { type: 'separator' },
      { label: 'Выход', click: () => app.quit() }
    ])
  )
}

// вторая копия не нужна: два оверлея, два мозга и два микрофона — запуск повторно просто зовёт её
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => {
  if (overlay && !overlay.isVisible()) overlay.showInactive()
  send('capri:command', 'come')
})

app.whenReady().then(() => {
  protocol.handle('capri', async (req) => {
    const url = new URL(req.url)
    // capri://user/… — папка носителя %APPDATA%\Capri\music (свой трек появления); остальное — ассеты программы
    const base = url.host === 'user' ? join(APP_DIR, 'music') : ASSETS_DIR
    const rel = url.host === 'user' ? url.pathname : join(url.host, url.pathname)
    const file = normalize(join(base, decodeURIComponent(rel)))
    const cors = { 'access-control-allow-origin': '*' }
    if (!file.startsWith(base + sep) || !existsSync(file)) return new Response('not found', { status: 404, headers: cors })
    const r = await net.fetch(pathToFileURL(file).toString())
    const headers = new Headers(r.headers)
    headers.set('access-control-allow-origin', '*')
    return new Response(r.body, { status: r.status, headers })
  })

  // снимок прямоугольника экрана (DIP) — для её гаджетов; только в память, на диск не пишется
  ipcMain.handle('capri:grab', async (_e, r: { x: number; y: number; w: number; h: number }) => {
    try {
      const d = capriDisplay()
      const sf = d.scaleFactor
      const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * sf), height: Math.round(d.size.height * sf) } })
      const img = (src.find((x) => x.display_id === String(d.id)) ?? src[0])?.thumbnail // её монитор
      if (!img || img.isEmpty()) return null
      const sz = img.getSize()
      const k = sz.width / d.size.width
      const x = Math.max(0, Math.round(r.x * k))
      const y = Math.max(0, Math.round(r.y * k))
      const w = Math.min(sz.width - x, Math.round(r.w * k))
      const h = Math.min(sz.height - y, Math.round(r.h * k))
      if (w < 4 || h < 4) return null
      return img.crop({ x, y, width: w, height: h }).toDataURL()
    } catch (err) {
      console.error('grab', err)
      return null
    }
  })
  ipcMain.on('capri:chat-send', (_e, text: string) => {
    if (typeof text === 'string' && text.trim()) send('capri:chat-input', text.trim().slice(0, 2000))
  })
  ipcMain.on('capri:chat-close', () => chatWin?.hide())
  // перевод выделенного (Ctrl+Alt+Y): скопировать выделение, не испортив буфер обмена; «Скопировать» на карточке
  ipcMain.handle('capri:copy-selection', (_e, keys: unknown) => copySelection(0x59, keys !== false))
  // «Хаос»: утащить курсор к ней (CSS-пиксели оверлея → физические пиксели её монитора); твоё движение — отпускает
  ipcMain.handle('capri:tug', (_e, x: unknown, y: unknown) => {
    if (appSettings.tug === false || typeof x !== 'number' || typeof y !== 'number') return 'stopped'
    const d = capriDisplay()
    const p = screen.dipToScreenPoint({ x: d.bounds.x + x, y: d.bounds.y + y })
    return tugCursor(p.x, p.y)
  })
  ipcMain.on('capri:clipboard-write', (_e, text: unknown) => {
    if (typeof text === 'string' && text.length <= 20000) void clipboard.writeText(text)
  })
  ipcMain.handle('capri:settings-get', () => ({
    ...appSettings,
    film_keys: FILM_KEYS.map(([k, , label]) => `Ctrl+Alt+${k} — ${label}`).join(' · '),
    mic_mode: talkState.mic,
    voice_on: talkState.voice,
    voice: appSettings.voice ?? '09f3f59b50254dc29f419fde998fd474',
    vision_on: talkState.vision,
    comment_rate: talkState.rate,
    vision_blacklist: talkState.blacklist.join(', '),
    ...Object.fromEntries(Object.entries(talkState.permissions).map(([g, m]) => [`perm_${g}`, m])),
    autonomy_mode: String(clampMode(appSettings.autonomy_mode)),
    memory_on: talkState.permissions.memory !== 'deny',
    brain: talkState.brain,
    brain_info: brainInfo(),
    tts_engine: talkState.tts,
    win_voice: talkState.winVoice,
    voice_main: talkState.voiceMain,
    voice_free: talkState.voiceFree,
    stt_device: talkState.stt,
    stt_now: talkState.sttNow,
    base_url: talkState.baseUrl,
    llm_model: talkState.llmModel,
    today: talkState.today,
    daily_limit: String(talkState.dailyLimit || 0),
    mics: talkState.mics,
    mic_device: talkState.micDevice,
    speakers: talkState.speakers,
    voice_volume: appSettings.voice_volume ?? 1,
    intro_file: ownTrack('intro') ? String(appSettings.intro_name || ownTrack('intro')) : '',
    displays: displayList(),
    hotkeys: HOTKEYS.map((h) => ({ id: h.id, label: h.label, accel: hkAccel(h.id), def: h.def })),
    display: String(appSettings.display ?? -1),
    spoilers: talkState.spoilers,
    mem_vec: talkState.memVec,
    api_key: '',
    core_up: talkState.up,
    key: talkState.key,
    cost: talkState.cost,
    autostart: autostartOn()
  }))
  ipcMain.on('capri:settings-set', (_e, k: string, v: unknown) => {
    if (typeof k !== 'string') return
    if (k === 'autostart') {
      setAutostart(!!v)
      return
    }
    if (k === 'film_mode') {
      setFilm(!!v)
      return
    }
    if (k === 'hotkey' && v && typeof v === 'object') {
      const o = v as { id?: unknown; accel?: unknown }
      setHotkey(String(o.id ?? ''), String(o.accel ?? ''))
      return
    }
    if (k === 'restart_core') {
      // «Перезапустить мозг»: процесс завершается и поднимается заново (лицо подключится само)
      coreRestarts = []
      core?.kill()
      return
    }
    if (k === 'open_folder') {
      void shell.openPath(APP_DIR)
      return
    }
    if (k === 'display') {
      appSettings.display = Number(v)
      saveAppSettings()
      moveToDisplay()
      return
    }
    if (k === 'play_entrance') {
      // «Показать появление» — как Ctrl+Alt+R: свой трек, громкость, доли
      send('capri:command', 'entrance')
      return
    }
    if (k === 'voice_sample') {
      // «Прослушать»: фраза выбранным голосом
      if (v === 'fish' || v === 'windows') send('capri:command', `sample:${v}`)
      return
    }
    if (k === 'autonomy_mode') {
      setMode(v)
      return
    }
    if (k === 'api_key') {
      // (старый путь) новый ключ — сохранить зашифрованным и перезапустить мозг; окно настроек теперь зовёт capri:save-key и видит результат
      if (saveKey(String(v ?? '')).ok) {
        coreRestarts = []
        core?.kill()
      }
      return
    }
    if (k === 'memory_on') {
      // память — группа разрешений у мозга: «можно» / «нельзя»
      talkState.permissions.memory = v ? 'allow' : 'deny'
      send('capri:command', `perm:memory=${v ? 'allow' : 'deny'}`)
      return
    }
    if (k.startsWith('perm_')) {
      // разрешения живут у мозга: группа действий → «нельзя» / «спросить» / «можно»
      const g = k.slice(5)
      if (/^[a-z_]+$/.test(g) && ['deny', 'ask', 'allow'].includes(String(v))) {
        talkState.permissions[g] = String(v)
        send('capri:command', `perm:${g}=${String(v)}`)
      }
      return
    }
    if (CORE_KEYS.has(k)) {
      if (k === 'mic_mode') talkState.mic = String(v)
      if (k === 'voice_on') talkState.voice = !!v
      if (k === 'vision_on') {
        setVision(!!v)
        return
      }
      if (k === 'comment_rate') talkState.rate = String(v)
      if (k === 'brain') talkState.brain = v === 'free' ? 'free' : 'main'
      if (k === 'tts_engine') talkState.tts = String(v)
      if (k === 'voice_main') talkState.voiceMain = !!v
      if (k === 'voice_free') talkState.voiceFree = !!v
      if (k === 'stt_device') talkState.stt = String(v)
      if (k === 'base_url') talkState.baseUrl = String(v)
      if (k === 'llm_model') talkState.llmModel = String(v)
      if (k === 'daily_limit') talkState.dailyLimit = Number(String(v).replace(',', '.')) || 0
      if (k === 'mic_device') talkState.micDevice = String(v)
      if (k === 'speakers') talkState.speakers = !!v
      if (k === 'spoilers') talkState.spoilers = !!v
      if (k === 'vision_blacklist') {
        talkState.blacklist = String(v).split(/[,;\n]/).map((x) => x.trim()).filter((x) => x.length >= 2).slice(0, 50)
        v = talkState.blacklist.join(',')
      }
      saveAppSettings()
      send('capri:command', `settings:${k}=${BOOL_KEYS.has(k) ? (v ? 1 : 0) : String(v)}`)
      rebuildTray()
      return
    }
    appSettings[k] = v
    saveAppSettings()
    send('capri:app-settings', appSettings)
  })
  // настройки → Память: что она помнит (зеркало, которое пишет мозг) и «забыть»
  ipcMain.handle('capri:memory-get', () => {
    // в режиме съёмки окно настроек может попасть в кадр — память туда не отдаём
    if (filming()) return { facts: [], diary: [], relation: '', hidden: true }
    try {
      return JSON.parse(readFileSync(join(APP_DIR, 'memory_view.json'), 'utf8'))
    } catch {
      return { facts: [], diary: [], relation: '' }
    }
  })
  ipcMain.on('capri:memory-forget', (_e, what: unknown) => {
    if (what === 'all') send('capri:command', 'memory:all')
    else if (typeof what === 'number' && Number.isInteger(what) && what > 0) send('capri:command', `memory:${what}`)
  })
  // оверлей спрашивает настройки сам, сразу при запуске (не дожидаясь did-finish-load)
  ipcMain.handle('capri:app-settings-get', async () => {
    if (SETTINGS_DELAY) await new Promise((r) => setTimeout(r, SETTINGS_DELAY))
    return { ...appSettings, first_today: firstToday }
  })
  // свой трек появления: выбрать файл (копируется в %APPDATA%\Capri\music как intro.<расширение>) или убрать
  ipcMain.handle('capri:pick-track', async (_e, what: unknown) => {
    const dir = join(APP_DIR, 'music')
    const clear = (): void => {
      for (const e of MUSIC_EXT) rmSync(join(dir, `intro.${e}`), { force: true })
      rmSync(join(dir, 'intro.beats.json'), { force: true }) // карта долей — от прежнего трека
    }
    if (what === 'clear') {
      clear()
      delete appSettings.intro_name
      saveAppSettings()
      return { ok: true, name: '' }
    }
    const opts: Electron.OpenDialogOptions = { title: 'Трек, под который она появляется', filters: [{ name: 'Музыка', extensions: MUSIC_EXT }], properties: ['openFile'] }
    const r = settingsWin && !settingsWin.isDestroyed() ? await dialog.showOpenDialog(settingsWin, opts) : await dialog.showOpenDialog(opts)
    const src = r.filePaths[0]
    if (r.canceled || !src) return { ok: false }
    const ext = extname(src).slice(1).toLowerCase()
    if (!MUSIC_EXT.includes(ext)) return { ok: false, why: 'нужен файл mp3, ogg, m4a, wav или flac' }
    try {
      if (statSync(src).size > 80 * 1024 * 1024) return { ok: false, why: 'файл больше 80 МБ' }
      mkdirSync(dir, { recursive: true })
      clear()
      copyFileSync(src, join(dir, `intro.${ext}`))
    } catch (e) {
      return { ok: false, why: `не получилось скопировать (${(e as Error).message.slice(0, 60)})` }
    }
    appSettings.intro_name = basename(src)
    if (appSettings.intro_track === 'theme') appSettings.intro_track = 'auto'
    saveAppSettings()
    send('capri:app-settings', appSettings)
    return { ok: true, name: basename(src) }
  })
  ipcMain.on('capri:greeted', () => {
    if (!firstToday) return
    firstToday = false
    appSettings.greet_day = dayNow()
    saveAppSettings()
    console.log('[capri] первый раз за день: поздоровалась, день отмечен')
  })
  ipcMain.handle('capri:save-key', (_e, raw: unknown) => {
    const r = saveKey(String(raw ?? ''))
    if (r.ok) {
      coreRestarts = []
      core?.kill() // мозг поднимется заново уже с ключом
    }
    return r
  })
  ipcMain.on('capri:settings-close', () => settingsWin?.close())
  // настройки → Система → «Журнал»: её действия и запросы к модели (последние 60, новые сверху)
  ipcMain.handle('capri:log-get', () => {
    const tail = (file: string): Record<string, unknown>[] => {
      try {
        return readFileSync(join(APP_DIR, file), 'utf8').trim().split(/\r?\n/).slice(-80).map((l) => JSON.parse(l) as Record<string, unknown>)
      } catch {
        return []
      }
    }
    const acts = tail('actions.log').map((r) => ({ time: String(r.time ?? ''), kind: 'action', text: `${r.title ?? r.tool}: ${JSON.stringify(r.args ?? {})}`, ok: !/нельзя|отказ|ошибк|не вышло|false/i.test(JSON.stringify(r.result ?? '')), cost: 0 }))
    const reqs = tail('requests.log').map((r) => ({ time: String(r.time ?? ''), kind: 'request', text: `${String(r.model ?? '').replace(/:free$/, ' (бесплатно)')} · ${r.sec ?? '?'} с — ${r.q ?? ''}`, ok: !!r.ok, cost: Number(r.cost ?? 0) }))
    return [...acts, ...reqs].sort((a, b) => (a.time < b.time ? 1 : -1)).slice(0, 60)
  })
  ipcMain.on('capri:talk-state', (_e, st: { up?: boolean; mic?: string; voice?: boolean; cost?: number; mode?: number; vision?: boolean; rate?: string; blacklist?: string[] }) => {
    const perms = (st as { permissions?: Record<string, string> }).permissions
    if (perms && typeof perms === 'object') talkState.permissions = perms
    if (typeof st.vision === 'boolean') talkState.vision = st.vision
    if (typeof st.rate === 'string') talkState.rate = st.rate
    if (Array.isArray(st.blacklist)) talkState.blacklist = st.blacklist.map(String)
    if (typeof st.mode === 'number') setMode(st.mode) // СТОП перевёл её в «тихую»
    const gc = (st as { game_corner?: string }).game_corner
    if (typeof gc === 'string' && /^(br|bl|tl|tr)$/.test(gc) && gc !== appSettings.game_corner) {
      // в игре попросили пересесть — запоминаем угол
      appSettings.game_corner = gc
      saveAppSettings()
    }
    const b = st as { brain?: string; brain_now?: string; neural?: boolean; free_model?: string; free_error?: string; why_free?: string; tts_engine?: string; win_voice?: boolean }
    if (typeof b.brain === 'string') talkState.brain = b.brain
    if (typeof b.brain_now === 'string') talkState.brainNow = b.brain_now
    if (typeof b.neural === 'boolean') talkState.neural = b.neural
    if (typeof b.free_model === 'string') talkState.freeModel = b.free_model
    if (typeof b.free_error === 'string') talkState.freeError = b.free_error
    if (typeof b.why_free === 'string') talkState.whyFree = b.why_free
    if (typeof b.tts_engine === 'string') talkState.tts = b.tts_engine
    if (typeof b.win_voice === 'boolean') talkState.winVoice = b.win_voice
    const vs = st as { voice_main?: boolean; voice_free?: boolean; stt_device?: string; stt_now?: string }
    if (typeof vs.voice_main === 'boolean') talkState.voiceMain = vs.voice_main
    if (typeof vs.voice_free === 'boolean') talkState.voiceFree = vs.voice_free
    if (typeof vs.stt_device === 'string') talkState.stt = vs.stt_device
    if (typeof vs.stt_now === 'string') talkState.sttNow = vs.stt_now
    const fo = (st as { focus?: boolean }).focus
    if (typeof fo === 'boolean') talkState.focus = fo
    const br = st as { base_url?: string; llm_model?: string; today?: number; daily_limit?: number }
    if (typeof br.base_url === 'string') talkState.baseUrl = br.base_url
    if (typeof br.llm_model === 'string') talkState.llmModel = br.llm_model
    if (typeof br.today === 'number' && isFinite(br.today)) talkState.today = br.today
    if (typeof br.daily_limit === 'number' && isFinite(br.daily_limit)) talkState.dailyLimit = br.daily_limit
    const mc = st as { mics?: unknown; mic_device?: string; speakers?: boolean }
    if (Array.isArray(mc.mics)) talkState.mics = mc.mics.map(String)
    if (typeof mc.mic_device === 'string') talkState.micDevice = mc.mic_device
    if (typeof mc.speakers === 'boolean') talkState.speakers = mc.speakers
    const mv = (st as { mem_vec?: string }).mem_vec
    if (typeof mv === 'string') talkState.memVec = mv
    const sp = (st as { spoilers?: boolean }).spoilers
    if (typeof sp === 'boolean') talkState.spoilers = sp
    if (typeof st.up === 'boolean') talkState.up = st.up
    if (typeof (st as { key?: boolean }).key === 'boolean') talkState.key = !!(st as { key?: boolean }).key
    if (typeof st.mic === 'string') talkState.mic = st.mic
    if (typeof st.voice === 'boolean') talkState.voice = st.voice
    if (typeof st.cost === 'number' && isFinite(st.cost)) talkState.cost = st.cost
    rebuildTray()
  })
  ipcMain.on('capri:interactive', (_e, on: boolean) => overlay?.setIgnoreMouseEvents(!on, { forward: true }))
  ipcMain.on('capri:window-op', (_e, op: { kind: string; id: string }) => {
    if (op.kind === 'shake' && /^[0-9a-f]+$/.test(op.id)) shakeWindow(op.id)
  })

  // «слух»: звук системы (loopback) для танцев в бит. Видео-дорожку рендерер сразу останавливает.
  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((s) => cb({ video: s[0], audio: 'loopback' })).catch(() => cb({}))
  })

  createOverlay()
  createTray()
  startCore()
  if (firstEver) {
    saveAppSettings() // дальше уже не «первый раз»
    setTimeout(openGuide, 14000) // после появления под музыку
  }

  // курсор 30 раз в секунду — чтобы она следила за ним, даже когда мышь над другими окнами
  setInterval(() => {
    const d = capriDisplay()
    const p = screen.getCursorScreenPoint()
    send('capri:cursor', { x: p.x - d.bounds.x, y: p.y - d.bounds.y })
  }, 33)

  // края окон 4 раза в секунду
  const self = (): bigint => {
    const b = overlay?.getNativeWindowHandle()
    return b ? (b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0))) : 0n
  }
  let last = ''
  setInterval(() => {
    try {
      const list = platforms(self(), capriDisplay())
      const key = JSON.stringify(list)
      if (key !== last) {
        last = key
        send('capri:platforms', list)
        if (process.env['CAPRI_DEBUG']) console.log(`[capri] platforms ${list.length}: ${list.slice(0, 6).map((p) => `${p.x1}-${p.x2}@${p.y}`).join(' ')}`)
      }
    } catch (e) {
      console.error('platforms', e)
    }
  }, 250)

  // что происходит на ПК: активное окно, бездействие, процессор — 2 раза в секунду
  setInterval(() => {
    try {
      const ctx = readContext(capriDisplay(), self().toString(16))
      // для проверки разработчиком: «носитель за компьютером», даже если мышь никто не трогает
      if (process.env['CAPRI_TEST_IDLE']) ctx.idle = Number(process.env['CAPRI_TEST_IDLE']) || 0
      // то же: CAPRI_TEST_GAME_AT=«с-по» (мс от запуска) — делаем вид, что на весь экран открыта игра
      const tg = process.env['CAPRI_TEST_GAME_AT']
      if (tg) {
        const [from, to] = tg.split('-').map(Number)
        const t = Date.now() - bootAt
        const d = capriDisplay().bounds
        if (t >= from && t <= to) ctx.fg = { id: 'testgame', title: 'Test Game', exe: 'testgame.exe', l: 0, t: 0, r: d.width, b: d.height, full: true, zoomed: false }
      }
      send('capri:context', ctx)
    } catch (e) {
      console.error('context', e)
    }
  }, 500)

  // сменилось разрешение / масштаб / панель задач — окно и её «мир» подстраиваются
  screen.on('display-metrics-changed', () => {
    const b = capriDisplay().bounds
    overlay?.setBounds({ x: b.x, y: b.y, width: b.width, height: b.height })
    sendDisplay()
  })

  const busyKeys = registerHotkeys()
  if (busyKeys.length) console.warn('[capri] заняты другой программой, вернула стандартные:', busyKeys.join(', '))
  filmKeys()
  // флешки, зарядка, видеокарта, Konami-код → реакции на экране (настройки «Реакции на ПК» и «Пасхалки»)
  watchPc((e) => send('capri:pc', e), () => ({ pc: appSettings.pc_events !== false, eggs: appSettings.eggs !== false }))

  // Для проверки разработчиком: CAPRI_SNAP=<папка> сохраняет кадры самого оверлея (без содержимого экрана).
  const snapDir = process.env['CAPRI_SNAP']
  if (snapDir) {
    // CAPRI_MUTE — звук идёт как обычно (часы трека, микшер), но в колонки не выходит
    if (process.env['CAPRI_MUTE']) overlay?.webContents.setAudioMuted(true)
    // в проверках — строки [capri] из оверлея тоже в журнал
    overlay?.webContents.on('console-message', (e) => {
      if (e.message.startsWith('[capri]') || e.level === 'error') console.log(e.level === 'error' ? `[overlay error] ${e.message}` : e.message)
    })
    const times = (process.env['CAPRI_SNAP_AT'] ?? '3000,7200,9000,14000').split(',').map(Number)
    for (const ms of times) {
      setTimeout(async () => {
        const img = await overlay?.webContents.capturePage()
        if (img) writeFileSync(join(snapDir, `overlay_${ms}.png`), img.toPNG())
      }, ms)
    }
    const demo = process.env['CAPRI_DEMO']
    if (demo) demo.split(';').forEach((step) => {
      const i = step.indexOf(':')
      const cmd = step.slice(i + 1)
      // key:<текст> — для проверок: сохранить «ключ» так же, как окно настроек; результат — в журнал
      if (cmd.startsWith('key:')) {
        setTimeout(() => {
          const r = saveKey(cmd.slice(4))
          console.log(`[capri] проверка ключа: ${r.ok ? 'сохранён' : 'отказ — ' + r.why}`)
          if (r.ok) {
            coreRestarts = []
            core?.kill()
          }
        }, Number(step.slice(0, i)))
        return
      }
      // pc:{…} — поддельное событие ПК (флешка, зарядка, перегрев) для проверок
      setTimeout(() => (cmd.startsWith('pc:') ? send('capri:pc', JSON.parse(cmd.slice(3))) : send('capri:command', cmd)), Number(step.slice(0, i)))
    })
  }
})

app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => app.quit())

app.on('before-quit', () => {
  quitting = true
  core?.kill()
})
