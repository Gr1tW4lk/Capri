// Её пиксельные гаджеты — свои, для игры с окружением. Каждый — по поводу, а не «просто так»:
//   Del-бластер     — стирает строчку текста на экране (ревнует к другому ИИ, скучно, мстит за тычки, глубокая ночь).
//                     Это только картинка на её слое: кусок экрана снимается в память и разлетается пикселями,
//                     через несколько секунд «Ctrl+Z-пылесос» возвращает всё на место. Ничего не ломается.
//                     Начал печатать / кликнул по дыре / сайт из «чёрного списка» — чинит сразу или не трогает вовсе.
//   Ctrl+Z-пылесос  — собирает осколки обратно (её «совесть»).
//   удочка          — закидывает крючок к курсору: подведи курсор к крючку — она «вылавливает» пиксельного жучка.
//   плёночная камера — щёлкает кусочек экрана на память: пиксельная карточка-полароид падает на «пол» и тает.
import type { Capri, Def } from './brain'
import { C32, Pixel, RAMP_HOT, RAMP_NEON, RAMP_PINK, Shatter, sprite, type Sprite } from './pixel'

type Rect = { x: number; y: number; w: number; h: number }
const rnd = (a: number, b: number): number => a + Math.random() * (b - a)
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)]
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v))

// ---------------------------------------------------------------- спрайты (смотрят вправо; клетка = её «пиксель»)
const BLASTER = sprite([
  '.....PPP.............',
  '..KKKKKKKKKKKKKKKK...',
  '.KRRRRRRRRRRRRRRRRKKK',
  'KRRWWRRRRRRRRRRRRRRbK',
  'KRRRRRRRRRRRRRRRRRRbK',
  'KrrrrrrrrrrrrrrrrrKKK',
  '.KKKGGKGGKGGKKKKKK...',
  '..KkkK...............',
  '..KkkK...............',
  '..KkkK...............',
  '...KK................'
])
const VACUUM = sprite([
  '..KKKKK...............',
  '.KGGGGGK..............',
  'KGGWGGGGK.............',
  'KGGGGGGGKKKKKKKKKKKK..',
  'KGgGGGgGkkkkkkkkkkkkKK',
  'KGgGGGgGKKKKKKKKKKKRRK',
  'KGGGGGGGK.........KRRK',
  '.KGGGGGK...........KK.',
  '..KkkK................',
  '..KkkK................',
  '...KK.................'
])
const CAMERA = sprite([
  '..KKKK..........',
  '.KRRRRK.........',
  'KKKKKKKKKKKKKKKK',
  'KRRRRRRRRRRRRRRK',
  'KRRKKKKKRRRWWRRK',
  'KRKKbBBKKRRRRRRK',
  'KRKbBWBBKRRRRRRK',
  'KRKBBBBBKRRRRRRK',
  'KRKKBBBKKRRRRRRK',
  'KRRKKKKKRRRRRRRK',
  'KKKKKKKKKKKKKKKK'
])
const HOOK = sprite(['..w', '..w', '..w', 'w.w', 'www'])
const BOBBER = sprite(['.W.', 'RRR', 'RWR', 'KKK'])
const BUG = sprite([
  '....GGGG....',
  '..GGGGGGGG.G',
  '.GGWKGGGGGGG',
  'GGGGGGGgGG.G',
  '..GgGGGgG...',
  '....g..g....'
])
type Grip = { s: Sprite; gx: number; gy: number; mx: number; my: number }
const G_BLASTER: Grip = { s: BLASTER, gx: 3, gy: 8, mx: 20, my: 3 }
const G_VACUUM: Grip = { s: VACUUM, gx: 3, gy: 9, mx: 21, my: 5 }
const G_CAMERA: Grip = { s: CAMERA, gx: 3, gy: 9, mx: 11, my: 5 }

// ---------------------------------------------------------------- приватность
/** окна, которые не снимаем никогда (пароли, банки, кошельки) */
// тот же список, что у мозга (core/capri_core/vision/screen.py) — меняешь тут, меняй и там
const PRIVATE =
  /парол|password|bitwarden|1password|keepass|lastpass|dashlane|authenticator|банк|bank|сбер|тинькофф|т-банк|альфа|втб|paypal|wallet|кошел|госуслуг|crypto|binance|bybit|metamask|ledger|приватн|private browsing|inprivate|incognito|инкогнито|\bsign in\b|\blog ?in\b|(^|[^а-яё])вход([^а-яё]|$)|(^|[^а-яё])войти([^а-яё]|$)|кабинет|\b2fa\b|код подтвержд/i
/** свой чёрный список носителя (слова из заголовка или имени программы) — из настроек */
export const privacy = { extra: [] as string[] }
export function privateWindow(title: string, exe: string): boolean {
  if (PRIVATE.test(title) || /keepass|bitwarden|1password|lastpass/i.test(exe)) return true
  const low = `${title} ${exe}`.toLowerCase()
  return privacy.extra.some((x) => x && low.includes(x))
}

// ---------------------------------------------------------------- значок «смотрю на экран»
const EYE = sprite([
  '...KKKKKKK...',
  '.KKWWWWWWWKK.',
  'KWWWWGGGWWWWK',
  'KWWWGGKGGWWWK',
  'KWWWWGGGWWWWK',
  '.KKWWWWWWWKK.',
  '...KKKKKKK...'
])
const EYE_SHUT = sprite([
  '.............',
  '.............',
  'KKKKKKKKKKKKK',
  'KGGGGGGGGGGGK',
  'KKKKKKKKKKKKK',
  '.............',
  '.............'
])
/** Пока она смотрит на экран, над головой — маленький пиксельный глаз (честный знак: «сейчас смотрю»). */
export function showEye(c: Capri, on: boolean): void {
  const pix = c.pix
  if (!pix) return
  if (!on) {
    pix.drop('eye')
    return
  }
  const born = pix.tick
  pix.hold('eye', (p) => {
    if (!c.visible) return
    const [hx, hy] = c.headTop()
    const age = p.tick - born
    // открывается за пару кадров, изредка моргает
    const shut = age < 2 || age % 34 === 30
    const s = shut ? EYE_SHUT : EYE
    const x = p.cell(hx) - 6
    const y = p.cell(hy) - 12 - (age < 4 ? 4 - age : 0)
    p.sprite(s, x, y)
    if (!shut && age % 12 < 6) p.glint(x + 14, y - 1, 1, C32.G)
  })
}

// ---------------------------------------------------------------- держит гаджет в руке
function handPx(c: Capri): [number, number] {
  return c.screen(...c.rig.handPoint('r'))
}
function holdGadget(c: Capri, g: Grip, id = 'gadget'): void {
  c.pix?.hold(id, (pix) => {
    if (!c.visible) return
    const [hx, hy] = handPx(c)
    const flip = c.rig.facing < 0
    pix.sprite(g.s, pix.cell(hx) - (flip ? g.s.w - 1 - g.gx : g.gx), pix.cell(hy) - g.gy, flip)
  })
}
function muzzle(c: Capri, g: Grip): [number, number] {
  const [hx, hy] = handPx(c)
  const P = c.pix?.P ?? 3
  return [hx + (g.mx - g.gx) * P * c.rig.facing, hy + (g.my - g.gy) * P]
}

// ---------------------------------------------------------------- где на экране текст
/**
 * Ищет строчку текста в снимке окна: строки, где много резких перепадов яркости (буквы), и в них —
 * сплошной участок. Без распознавания букв: ей не надо читать, ей надо попасть.
 */
function findTextLine(img: HTMLImageElement, win: Rect, skipTop: number, prefer: [number, number] | null): Rect | null {
  const k = Math.min(1, 900 / img.naturalWidth)
  const w = Math.max(1, Math.round(img.naturalWidth * k))
  const h = Math.max(1, Math.round(img.naturalHeight * k))
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const g = cv.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0, w, h)
  const d = g.getImageData(0, 0, w, h).data
  const L = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) L[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11
  const sx = w / win.w // px снимка на DIP
  const y0 = Math.round((skipTop + 8) * sx)
  const y1 = h - Math.round(16 * sx)
  const edge = (x: number, y: number): boolean => Math.abs(L[y * w + x] - L[y * w + x - 1]) > 38
  const rows: number[] = []
  for (let y = 0; y < h; y++) {
    let n = 0
    if (y >= y0 && y < y1) for (let x = 1; x < w; x++) if (edge(x, y)) n++
    rows.push(n / w)
  }
  // строки текста: подряд идущие ряды с перепадами
  const lines: [number, number][] = []
  let s = -1
  for (let y = y0; y < y1; y++) {
    const on = rows[y] > 0.025
    if (on && s < 0) s = y
    if ((!on || y === y1 - 1) && s >= 0) {
      const hh = (y - s) / sx
      if (hh >= 9 && hh <= 46) lines.push([s, y])
      s = -1
    }
  }
  if (!lines.length) return null
  const cands: Rect[] = []
  for (const [a, b] of lines) {
    const cols: boolean[] = []
    for (let x = 1; x < w; x++) {
      let on = false
      for (let y = a; y < b && !on; y++) on = edge(x, y)
      cols.push(on)
    }
    // сплошные участки с разрывами не больше ~22 DIP
    const gap = 22 * sx
    let st = -1
    let last = -1
    for (let x = 0; x <= cols.length; x++) {
      const on = x < cols.length && cols[x]
      if (on) {
        if (st < 0) st = x
        last = x
      } else if (st >= 0 && x - last > gap) {
        const ww = (last - st) / sx
        if (ww >= 110) cands.push({ x: win.x + st / sx, y: win.y + a / sx, w: Math.min(ww, 460), h: (b - a) / sx })
        st = -1
      }
    }
  }
  if (!cands.length) return null
  const [px, py] = prefer ?? [win.x + win.w / 2, win.y + win.h / 2]
  cands.sort((p, q) => Math.hypot(p.x + p.w / 2 - px, p.y - py) - Math.hypot(q.x + q.w / 2 - px, q.y - py))
  const r = pick(cands.slice(0, 3))
  return { x: Math.round(r.x - 4), y: Math.round(r.y - 4), w: Math.round(r.w + 8), h: Math.round(r.h + 8) }
}

async function cropImage(img: HTMLImageElement, win: Rect, r: Rect): Promise<HTMLCanvasElement> {
  const k = img.naturalWidth / win.w
  const cv = document.createElement('canvas')
  cv.width = Math.max(1, Math.round(r.w * k))
  cv.height = Math.max(1, Math.round(r.h * k))
  cv.getContext('2d')!.drawImage(img, (r.x - win.x) * k, (r.y - win.y) * k, r.w * k, r.h * k, 0, 0, cv.width, cv.height)
  return cv
}

// ---------------------------------------------------------------- реплики (свои)
const ERASE: Record<string, { start: string[]; done: string[]; fix: string[] }> = {
  ai: {
    start: ['Ещё один ИИ? Я тут главная!', 'Это что, конкурент? Сейчас поправлю.', 'Изменяешь мне с чат-ботом?!'],
    done: ['Видишь? Он даже не сопротивлялся.', 'Вот так. Пиши лучше мне.'],
    fix: ['Ладно-ладно, верну. Но я лучше.', 'Ctrl+Z. Ревную, но не вредничаю.']
  },
  bored: {
    start: ['Скукота. Устрою-ка тут маленький разнос!', 'Спорим, эта строчка красиво рассыплется?'],
    done: ['Ха! Пиксели летят!', 'Красота же.'],
    fix: ['Всё-всё, собираю обратно.', 'Ctrl+Z! Как новенькое.']
  },
  revenge: {
    start: ['Ах так? Тогда держи!', 'Тыкаешь меня? А я — твой текст!'],
    done: ['Квиты.', 'Нечего было тыкать.'],
    fix: ['Ладно, мир. Возвращаю.', 'Ctrl+Z. Но я всё запомнила.']
  },
  night: {
    start: ['Уже ночь. Буквы закрываются!', 'Всё, хватит читать. Спать!'],
    done: ['Видишь? Даже текст устал.', 'Иди спать, а?'],
    fix: ['Ладно, дочитай. Но потом спать.', 'Возвращаю. Последний абзац — и в кровать.']
  }
}
const ERASE_EMO: Record<string, string> = { ai: 'angry', bored: 'playful', revenge: 'grumpy', night: 'sleepy' }

// ================================================================ занятия-гаджеты
export const GADGET_ACTS: Record<string, Def> = {
  // ---------- Del-бластер + Ctrl+Z-пылесос
  gadgetErase: {
    enter(c, a) {
      a.dur = 40
      a.d.reason = a.d.reason ?? 'bored'
      a.d.phase = 'look'
      const fg = c.senses?.ctx.fg
      if (!c.pix || !c.grab || !fg || fg.full || privateWindow(fg.title, fg.exe)) {
        a.d.phase = 'abort'
        return
      }
      a.d.win = { x: Math.max(0, fg.l), y: Math.max(0, fg.t), w: Math.min(c.world_width(), fg.r) - Math.max(0, fg.l), h: Math.min(c.world_height(), fg.b) - Math.max(0, fg.t) } as Rect
      c.faceTo((fg.l + fg.r) / 2)
      c.player.play('think', true)
      const lines = ERASE[a.d.reason]
      c.showFace(ERASE_EMO[a.d.reason], 2.5, 0.8)
      c.say(pick(lines.start))
      // снимок окна — в памяти, на диск не пишется
      const browser = c.senses?.category === 'browser' || c.senses?.category === 'ai' || c.senses?.category === 'video'
      void c.grab(a.d.win).then((img) => {
        if (!img || c.act !== a) return
        const pref: [number, number] | null = a.d.reason === 'revenge' ? [c.cursor.x, c.cursor.y] : null
        const r = findTextLine(img, a.d.win, browser ? 96 : 34, pref)
        if (!r) {
          a.d.phase = 'abort'
          return
        }
        a.d.target = r
        void cropImage(img, a.d.win, r).then((cv) => (a.d.piece = cv))
      })
    },
    update(c, a, dt) {
      const pix = c.pix
      if (!pix) return true
      const st = c.senses?.state
      switch (a.d.phase) {
        case 'abort':
          c.say(pick(['Хм, тут нечего стирать.', 'Ладно, живи пока.']))
          return true
        case 'look':
          if (a.d.piece && a.t > 0.9) {
            a.d.phase = 'aim'
            a.d.t0 = a.t
            const r = a.d.target as Rect
            a.d.pointAt = [r.x + r.w / 2, r.y + r.h / 2]
            c.player.play('point', true)
            holdGadget(c, G_BLASTER)
          }
          if (a.t > 6) a.d.phase = 'abort'
          return
        case 'aim':
          if (a.t - a.d.t0 > 0.55) {
            const r = a.d.target as Rect
            const [mx, my] = muzzle(c, G_BLASTER)
            const hx = r.x + r.w * rnd(0.35, 0.65)
            const hy = r.y + r.h / 2
            pix.beam(mx, my, hx, hy, 0.28, 3)
            pix.flash(mx, my, 4)
            pix.burst(mx, my, 6, RAMP_HOT, 160)
            a.d.hit = [hx, hy]
            a.d.phase = 'fire'
            a.d.t0 = a.t
            c.glitch(2)
          }
          return
        case 'fire':
          if (a.t - a.d.t0 > 0.22) {
            const r = a.d.target as Rect
            const [hx, hy] = a.d.hit
            a.d.shatter = new Shatter(pix, a.d.piece, r.x, r.y, r.w, r.h, hx, hy, c.world_floor().y - 2)
            pix.add(a.d.shatter)
            pix.flash(hx, hy, 8)
            pix.ring(hx, hy, Math.max(40, r.h * 1.6), 0.32)
            pix.burst(hx, hy, 18, RAMP_HOT, 340)
            c.fx.sfxText(hx, hy - 30, pick(['DEL!', 'ВЖУХ!', 'БАХ!']))
            a.d.phase = 'gloat'
            a.d.t0 = a.t
            c.player.play('laugh', true)
            pix.drop('gadget')
          }
          return
        case 'gloat': {
          const r = a.d.target as Rect
          // не мешаем работать: начал печатать или кликнул по «дыре» — чиним сразу
          c.hot = {
            ...r,
            click: () => {
              c.say(pick(['Ай, ладно-ладно! Чиню!', 'Поняла, поняла. Возвращаю.']))
              a.d.early = true
            }
          }
          if (a.t - a.d.t0 > 1.3 && !a.d.saidDone) {
            a.d.saidDone = true
            c.say(pick(ERASE[a.d.reason].done))
          }
          if (st === 'typing' && !a.d.early) {
            a.d.early = true
            c.say(pick(['Ой, ты работаешь? Всё, чиню!', 'Пишешь? Ладно-ладно, возвращаю!']))
          }
          if (a.d.early || a.t - a.d.t0 > rnd(7, 9)) {
            a.d.phase = 'repair'
            a.d.t0 = a.t
            c.hot = null
            a.d.pointAt = [r.x + r.w / 2, r.y + r.h / 2]
            c.player.play('point', true)
            holdGadget(c, G_VACUUM)
            if (!a.d.early) c.say(pick(ERASE[a.d.reason].fix))
          }
          return
        }
        case 'repair': {
          const sh = a.d.shatter as Shatter
          if (a.t - a.d.t0 > 0.35 && !sh.restoring) {
            sh.restore()
            const [mx, my] = muzzle(c, G_VACUUM)
            pix.burst(mx, my, 10, RAMP_NEON, 120, { grav: -60 })
            c.fx.sfxText(sh.cx, sh.cy - 30, 'Ctrl+Z')
          }
          if (sh.restoring && a.t - a.d.t0 > 1.6) {
            pix.sparkle(sh.cx, sh.cy, 7, 50)
            pix.drop('gadget')
            a.d.pointAt = undefined
            c.player.play('peace', true)
            c.showFace('content', 2, 0.6)
            a.d.phase = 'end'
            a.d.t0 = a.t
          }
          return
        }
        case 'end':
          return a.t - a.d.t0 > 1.2
      }
    },
    exit(c, a) {
      c.pix?.drop('gadget')
      c.hot = null
      ;(a.d.shatter as Shatter | undefined)?.restore() // прервали (схватили, сцена) — всё равно возвращаем экран
    }
  },

  // ---------- удочка
  gadgetFish: {
    enter(c, a) {
      a.dur = 14
      a.d.phase = 'cast'
      a.d.t0 = 0
      c.faceTo(c.cursor.x)
      c.player.play('point', true)
      c.say(pick(['Порыбачим? Подведи курсор к крючку!', 'Ловлю баги. Поможешь?', 'Тсс… клюёт?']))
      c.showFace('playful', 2, 0.7)
      a.d.hook = handPx(c)
      a.d.spot = [c.cursor.x + rnd(-40, 40), c.cursor.y + rnd(30, 70)]
      a.d.near = 0
      c.pix?.hold('rod', (pix) => drawRod(c, a, pix))
    },
    update(c, a, dt) {
      const pix = c.pix
      if (!pix) return true
      const [hx, hy] = a.d.hook as [number, number]
      const [tx, ty] = a.d.spot as [number, number]
      const rodTip = rodTipPx(c)
      a.d.pointAt = [tx, ty]
      if (a.d.phase === 'cast') {
        // крючок летит дугой
        const k = clamp(a.t / 0.6, 0, 1)
        const fx = rodTip[0] + (tx - rodTip[0]) * k
        const fy = rodTip[1] + (ty - rodTip[1]) * k - Math.sin(k * Math.PI) * 120
        a.d.hook = [fx, fy]
        if (k >= 1) {
          a.d.phase = 'wait'
          pix.burst(tx, ty, 6, RAMP_NEON, 80, { grav: 100 })
        }
        return
      }
      if (a.d.phase === 'wait') {
        // крючок покачивается; цель медленно ползёт за курсором (но не прилипает к нему)
        a.d.spot = [tx + (c.cursor.x + 30 - tx) * 0.008, ty + (c.cursor.y + 50 - ty) * 0.008]
        a.d.hook = [tx + Math.sin(a.t * 3) * 4, ty + Math.sin(a.t * 2.3) * 3]
        const d = Math.hypot(c.cursor.x - hx, c.cursor.y - hy)
        a.d.near = d < 26 ? a.d.near + dt : 0
        if (a.d.near > 0.25) {
          a.d.phase = 'catch'
          a.d.t0 = a.t
          pix.flash(hx, hy, 5)
          pix.burst(hx, hy, 14, RAMP_NEON, 220)
          c.fx.sfxText(hx, hy - 24, 'КЛЮЁТ!')
          c.showFace('joy', 2.5, 0.9)
          c.player.play('cheer', true)
        } else if (a.t > 9) {
          a.d.phase = 'miss'
          a.d.t0 = a.t
          c.say(pick(['Не клюёт… Скучные у тебя баги.', 'Эх. Рыба сегодня не в настроении.']))
          c.showFace('bored', 2, 0.6)
        }
        return
      }
      if (a.d.phase === 'catch' || a.d.phase === 'miss') {
        // сматывает: крючок (с добычей) летит к ней
        const k = clamp((a.t - a.d.t0) / 0.7, 0, 1)
        const [sx, sy] = a.d.from ?? (a.d.from = [hx, hy])
        a.d.hook = [sx + (rodTip[0] - sx) * k, sy + (rodTip[1] - sy) * k - Math.sin(k * Math.PI) * 80]
        if (k >= 1 && !a.d.landed) {
          a.d.landed = true
          if (a.d.phase === 'catch') {
            pix.sparkle(rodTip[0], rodTip[1], 8, 30)
            c.say(pick(['Поймала баг! Хорошо, что не в твоём коде.', 'Ура! Жирный баг. Отпущу его в корзину.', 'Есть! Команда мечты.']))
            c.mood.happy = clamp(c.mood.happy + 0.15, -1, 1)
            c.mood.social = Math.max(0, c.mood.social - 0.3)
          }
        }
        return a.t - a.d.t0 > 2.4
      }
    },
    exit(c) {
      c.pix?.drop('rod')
    }
  },

  // ---------- плёночная камера
  gadgetPhoto: {
    enter(c, a) {
      a.dur = 12
      a.d.phase = 'aim'
      const fg = c.senses?.ctx.fg
      const cx = clamp(c.cursor.x, 200, c.world_width() - 200)
      const cy = clamp(c.cursor.y, 140, c.world_height() - 200)
      a.d.rect = { x: Math.round(cx - 180), y: Math.round(cy - 110), w: 360, h: 220 } as Rect
      if (!c.pix || !c.grab || (fg && privateWindow(fg.title, fg.exe))) {
        a.d.phase = 'abort'
        return
      }
      c.faceTo(cx)
      c.player.play('point', true)
      a.d.pointAt = [cx, cy]
      holdGadget(c, G_CAMERA)
      c.say(pick(['Замри! Сниму на память.', 'Улыбочку! Это в мой дневник.', 'Красиво у тебя. Щёлк!']))
      c.showFace('happy', 2, 0.7)
      void c.grab(a.d.rect).then((img) => {
        if (img && c.act === a) a.d.img = img
      })
    },
    update(c, a) {
      const pix = c.pix
      if (!pix) return true
      if (a.d.phase === 'abort') return true
      if (a.d.phase === 'aim' && a.d.img && a.t > 0.9) {
        const [mx, my] = muzzle(c, G_CAMERA)
        c.fx.flash(0.28, 140)
        pix.flash(mx, my, 7)
        pix.ring(mx, my, 50, 0.3, RAMP_NEON)
        c.fx.sfxText(mx, my - 26, 'ЩЁЛК!')
        a.d.photo = new Polaroid(pix, a.d.img, mx, my, c.rig.facing, c.world_floor().y)
        pix.add(a.d.photo)
        a.d.phase = 'shot'
        a.d.t0 = a.t
        pix.drop('gadget')
        c.player.play('peace', true)
        c.mood.happy = Math.min(1, c.mood.happy + 0.1)
        const p = a.d.photo as Polaroid
        c.hot = { x: p.x, y: p.y, w: p.w, h: p.h, click: () => { p.fade(); c.say('Ладно, уберу. Но в дневник запишу!') } }
      }
      if (a.d.phase === 'shot') {
        const p = a.d.photo as Polaroid
        if (c.hot) Object.assign(c.hot, { x: p.x, y: p.y, w: p.w, h: p.h })
        if (a.t - a.d.t0 > 1.2 && !a.d.said) {
          a.d.said = true
          c.say(pick(['На память!', 'Отличный кадр. Повешу в своей комнате… то есть в памяти.']))
        }
        return a.t - a.d.t0 > 3.5
      }
      if (a.t > 6) return true
    },
    exit(c) {
      c.pix?.drop('gadget')
      c.hot = null
    }
  }
}

// ---------------------------------------------------------------- удочка: удилище, леска, крючок, поплавок, добыча
function rodTipPx(c: Capri): [number, number] {
  const [hx, hy] = handPx(c)
  return [hx + 70 * c.rig.facing, hy - 70]
}
function drawRod(c: Capri, a: { d: Record<string, unknown> }, pix: Pixel): void {
  if (!c.visible) return
  const [hx, hy] = handPx(c)
  const [tx, ty] = rodTipPx(c)
  pix.line(pix.cell(hx), pix.cell(hy), pix.cell(tx), pix.cell(ty), C32.K, 2)
  pix.line(pix.cell(hx), pix.cell(hy), pix.cell(tx), pix.cell(ty), C32.w, 1)
  pix.rect(pix.cell(hx) - 1, pix.cell(hy) - 1, 3, 3, C32.G)
  const [kx, ky] = a.d.hook as [number, number]
  // леска провисает
  const n = 12
  let px = pix.cell(tx)
  let py = pix.cell(ty)
  for (let i = 1; i <= n; i++) {
    const k = i / n
    const x = tx + (kx - tx) * k
    const y = ty + (ky - ty) * k + Math.sin(k * Math.PI) * 18
    const cx = pix.cell(x)
    const cy = pix.cell(y)
    pix.line(px, py, cx, cy, C32.b, 1, 0.8)
    px = cx
    py = cy
  }
  pix.sprite(BOBBER, pix.cell(kx) - 1, pix.cell(ky) - 9)
  pix.sprite(HOOK, pix.cell(kx) - 2, pix.cell(ky) - 4)
  if (a.d.phase === 'catch' || (a.d.landed && a.d.phase === 'catch')) pix.sprite(BUG, pix.cell(kx) - 6, pix.cell(ky) + 1, c.rig.facing > 0)
}

// ---------------------------------------------------------------- полароид
class Polaroid {
  x: number
  y: number
  w: number
  h: number
  private cells: Uint32Array
  private iw: number
  private ih: number
  private vx: number
  private vy: number
  private t = 0
  private out = -1
  constructor(private pix: Pixel, img: HTMLImageElement, x: number, y: number, dir: number, private floor: number) {
    const P = pix.P
    this.iw = Math.round(120 / P)
    this.ih = Math.round(74 / P)
    const cv = document.createElement('canvas')
    cv.width = this.iw
    cv.height = this.ih
    const g = cv.getContext('2d', { willReadFrequently: true })!
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, 0, 0, this.iw, this.ih)
    this.cells = new Uint32Array(g.getImageData(0, 0, this.iw, this.ih).data.buffer.slice(0))
    for (let i = 0; i < this.cells.length; i++) this.cells[i] |= 0xff000000
    this.w = (this.iw + 4) * P
    this.h = (this.ih + 10) * P
    this.x = x - this.w / 2
    this.y = y - this.h / 2
    this.vx = dir * rnd(120, 200)
    this.vy = -rnd(320, 420)
  }
  fade(): void {
    if (this.out < 0) this.out = this.t
  }
  update(dt: number): boolean {
    this.t += dt
    this.vy += 1100 * dt
    this.x += this.vx * dt
    this.y += this.vy * dt
    if (this.y + this.h > this.floor) {
      this.y = this.floor - this.h
      this.vy = -this.vy * 0.25
      this.vx *= 0.5
      if (Math.abs(this.vy) < 50) this.vy = 0
    }
    if (this.t > 9) this.fade()
    return this.out < 0 || this.t - this.out < 0.7
  }
  draw(pix: Pixel): void {
    const a = this.out < 0 ? 1 : 1 - (this.t - this.out) / 0.7
    const x = pix.cell(this.x)
    const y = pix.cell(this.y)
    const W = this.iw + 4
    const H = this.ih + 10
    pix.rect(x + 1, y + 1, W, H, C32.P, a) // жёсткая фиолетовая тень, как у её карточек
    pix.rect(x, y, W, H, C32.W, a)
    for (let yy = 0; yy < this.ih; yy++) for (let xx = 0; xx < this.iw; xx++) pix.dot(x + 2 + xx, y + 2 + yy, this.cells[yy * this.iw + xx], a)
    // подпись маркером
    pix.line(x + 3, y + H - 4, x + 3 + Math.round(W * 0.45), y + H - 5, C32.R, 1, a)
    pix.glint(x + W - 5, y + H - 4, 1, C32.G, a)
  }
}

export const RAMPS = { RAMP_HOT, RAMP_NEON, RAMP_PINK }
