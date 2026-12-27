// Библиотека анимаций. Позы — углы суставов в градусах (персонаж смотрит вправо):
//   руки: 0 — вниз, минус — вперёд/вверх (-90 вперёд, -180 вверх); предплечье минус — сгиб вперёд
//   ноги: бедро минус — вперёд; голень плюс — сгиб колена; ступня минус — носок вверх
//   t плюс — наклон вперёд, h плюс — кивок вперёд; y — сдвиг бёдер (плюс вниз); r — поворот всего тела
// Каждый ключ держится n кадров при 12 к/с («на двойках»). Между ключами проигрыватель сам вставляет
// промежуточный кадр и маленький «перелёт» (поза чуть проскакивает цель и садится) — движение живое, но рубленое, как у неё.
import type { Joint, Pose } from './rig'

export type Key = { p: Pose; n?: number; face?: string; hands?: [string, string] }
export type Clip = { keys: Key[]; loop: boolean; grounded: boolean; ease?: boolean }

const SWAP: [Joint, Joint][] = [['ual', 'uar'], ['fal', 'far'], ['hal', 'har'], ['thl', 'thr'], ['shl', 'shr'], ['ftl', 'ftr']]
export function mirrorPose(p: Pose): Pose {
  const o: Pose = { ...p }
  for (const [a, b] of SWAP) {
    o[a] = p[b]
    o[b] = p[a]
  }
  return o
}
const cyc = (half: Key[]): Key[] => [...half, ...half.map((k) => ({ ...k, p: mirrorPose(k.p) }))]

const STAND: Pose = { ual: 10, fal: -14, uar: -7, far: -18, thl: 6, thr: -9, shr: 10, ftr: -1, h: -2 }

export const CLIPS: Record<string, Clip> = {
  stand: { loop: true, grounded: true, keys: [{ p: STAND, n: 6 }] },

  // ходьба: контакт → опускание → проход → подъём, потом зеркально
  walk: {
    loop: true, grounded: true, keys: cyc([
      { p: { thr: -26, shr: 4, ftr: -8, thl: 24, shl: 16, ftl: 12, ual: -22, fal: -18, uar: 20, far: -8, t: 4 }, n: 1 },
      { p: { thr: -16, shr: 12, thl: 16, shl: 30, ftl: 8, ual: -12, fal: -14, uar: 12, far: -8, t: 5, y: 3 }, n: 1 },
      { p: { thr: 2, shr: 4, thl: -6, shl: 52, ftl: 6, ual: 0, fal: -10, uar: 0, far: -10, t: 4 }, n: 1 },
      { p: { thr: 14, shr: 2, ftr: 4, thl: -20, shl: 34, ftl: -4, ual: 12, fal: -10, uar: -12, far: -12, t: 3, y: -3 }, n: 1 }
    ])
  },
  sneak: {
    loop: true, grounded: true, keys: cyc([
      { p: { thr: -30, shr: 40, thl: 20, shl: 50, t: 24, h: -14, ual: -70, fal: -60, uar: -60, far: -70, y: 6 }, n: 2 },
      { p: { thr: -6, shr: 60, thl: -10, shl: 70, t: 26, h: -14, ual: -66, fal: -64, uar: -64, far: -66, y: 8 }, n: 2 }
    ])
  },
  // бег: сильный наклон, согнутые руки
  run: {
    loop: true, grounded: true, keys: cyc([
      { p: { thr: -52, shr: 28, ftr: -8, thl: 38, shl: 64, ftl: 20, ual: -64, fal: -72, uar: 52, far: -64, t: 18, h: -8 }, n: 1 },
      { p: { thr: -26, shr: 66, thl: 8, shl: 96, ual: -22, fal: -80, uar: 24, far: -80, t: 20, h: -8, y: -8 }, n: 1 },
      { p: { thr: 12, shr: 92, thl: -56, shl: 40, ual: 44, fal: -64, uar: -56, far: -72, t: 18, h: -8 }, n: 1 }
    ])
  },
  jumpCrouch: { loop: false, grounded: true, keys: [{ p: { thl: -50, shl: 96, ftl: -6, thr: -44, shr: 90, ftr: -6, t: 24, h: 10, ual: 42, fal: -26, uar: 36, far: -30, sy: 0.94 }, n: 2, face: 'focus' }] },
  jumpUp: { loop: true, grounded: false, keys: [{ p: { thl: 26, shl: 18, ftl: 22, thr: -78, shr: 112, uar: -104, far: -14, ual: 62, fal: 26, t: 12, h: -12 }, n: 3, face: 'joy' }] },
  // прежний прыжок «руки вверх» — для радости
  jumpJoy: { loop: true, grounded: false, keys: [{ p: { thl: -20, shl: 40, thr: -64, shr: 92, ual: -165, fal: -8, uar: -150, far: -24, t: -8, h: -10 }, n: 3, face: 'joy' }] },
  jumpDown: { loop: true, grounded: false, keys: [{ p: { thl: -12, shl: 22, thr: -10, shr: 34, ual: -120, fal: -20, uar: -108, far: -20, t: 2 }, n: 3, face: 'surprised' }] },
  land: { loop: false, grounded: true, keys: [{ p: { thl: -46, shl: 88, thr: -40, shr: 84, t: 20, ual: 50, fal: -20, uar: 44, far: -20, sy: 0.9, sx: 1.08 }, n: 2 }, { p: { ...STAND, t: 6 }, n: 2 }] },
  fall: {
    loop: true, grounded: false, keys: [
      { p: { ual: -150, fal: -40, uar: -130, far: 30, thl: -20, shl: 40, thr: 10, shr: 30, t: -6, h: -10 }, n: 2, face: 'shock' },
      { p: { ual: -120, fal: 30, uar: -160, far: -40, thl: 10, shl: 30, thr: -25, shr: 46, t: -2, h: -6 }, n: 2, face: 'shock' }
    ]
  },
  // сидит на краю окна, болтает ногами (y — бёдра чуть выше края)
  sit: {
    loop: true, grounded: false, keys: [
      { p: { y: 150, t: -6, thl: -84, shl: 70, thr: -92, shr: 92, ftl: -6, ftr: -4, ual: 28, fal: -30, uar: 24, far: -36 }, n: 3 },
      { p: { y: 150, t: -6, thl: -84, shl: 92, thr: -92, shr: 70, ftl: -4, ftr: -6, ual: 28, fal: -30, uar: 24, far: -36 }, n: 3 }
    ]
  },
  sitChill: { loop: true, grounded: false, keys: [{ p: { y: 150, t: -14, h: -10, thl: -84, shl: 84, thr: -60, shr: 20, ual: 60, fal: -10, uar: 56, far: -16 }, n: 8 }] },
  // лежит на животе, болтает ногами
  lie: {
    loop: true, grounded: false, keys: [
      { p: { r: 90, y: 166, h: -84, t: 0, ual: -150, fal: -70, uar: -140, far: -80, thl: 0, shl: 100, thr: 0, shr: 60 }, n: 3 },
      { p: { r: 90, y: 166, h: -80, t: 0, ual: -150, fal: -70, uar: -140, far: -80, thl: 0, shl: 60, thr: 0, shr: 100 }, n: 3 }
    ]
  },
  sleep: {
    loop: true, grounded: false, keys: [
      { p: { y: 70, t: 28, h: 26, thl: -92, shl: 122, thr: -80, shr: 116, ual: -40, fal: -100, uar: -32, far: -110 }, n: 10, face: 'asleep' },
      { p: { y: 64, t: 26, h: 22, thl: -92, shl: 122, thr: -80, shr: 116, ual: -40, fal: -100, uar: -32, far: -110 }, n: 10, face: 'asleep' }
    ]
  },
  sulk: { loop: true, grounded: false, keys: [{ p: { y: 148, thl: -120, shl: 150, thr: -114, shr: 146, t: 22, h: 24, ual: -72, fal: -60, uar: -62, far: -70 }, n: 8, face: 'sad' }] },
  stretch: {
    loop: false, grounded: true, keys: [
      { p: { ...STAND, ual: -150, fal: -30, uar: -150, far: -30, h: -6 }, n: 3, face: 'closed' as never },
      { p: { ual: 176, fal: 4, uar: -178, far: -4, t: -9, h: -14, ftl: 18, ftr: 18, y: -5 }, n: 8, face: 'yawn' },
      { p: { ual: 150, fal: 10, uar: -150, far: -10, t: -4, h: -6 }, n: 3, face: 'cat' },
      { p: STAND, n: 2, face: 'neutral' }
    ]
  },
  // приседает с кулачками — «готова к игре»
  ready: { loop: true, grounded: true, keys: [{ p: { thl: -30, shl: 56, thr: -24, shr: 50, t: 14, ual: -40, fal: -100, uar: -36, far: -100, y: 2 }, n: 2 }, { p: { thl: -30, shl: 56, thr: -24, shr: 50, t: 14, ual: -40, fal: -100, uar: -36, far: -100, y: -4 }, n: 2 }] },
  cheer: {
    loop: true, grounded: true, keys: [
      { p: { ...STAND, uar: -176, far: -4, ual: 20, fal: -40, y: -14, ftl: 16, ftr: 16 }, n: 2, hands: ['fist', 'fist'], face: 'joy' },
      { p: { ...STAND, uar: -120, far: -64, ual: 20, fal: -40 }, n: 2, hands: ['fist', 'fist'], face: 'happy' }
    ]
  },
  laugh: {
    loop: true, grounded: true, keys: [
      { p: { ...STAND, t: -12, h: -16, ual: -32, fal: -92, uar: -22, far: -100 }, n: 2, face: 'happy' },
      { p: { ...STAND, t: 6, h: 6, ual: -32, fal: -92, uar: -22, far: -100 }, n: 2, face: 'joy' }
    ]
  },
  shy: { loop: true, grounded: true, keys: [{ p: { h: 16, t: 4, ual: 34, fal: -44, uar: -32, far: 44, thl: 6, thr: -12, shr: 22, ftr: -22 }, n: 4, face: 'shy' }, { p: { h: 12, t: 2, ual: 34, fal: -44, uar: -32, far: 44, thl: 6, thr: -12, shr: 26, ftr: -10 }, n: 4, face: 'shy' }] },
  handsHips: { loop: true, grounded: true, keys: [{ p: { ual: 38, fal: -84, uar: -38, far: 84, thl: 8, thr: -10, h: -4 }, n: 6, face: 'grumpy', hands: ['fist', 'fist'] }] },
  footTap: {
    loop: true, grounded: true, keys: [
      { p: { ual: 38, fal: -84, uar: -38, far: 84, thl: 8, thr: -16, ftr: -18, h: 6 }, n: 2, face: 'bored', hands: ['fist', 'fist'] },
      { p: { ual: 38, fal: -84, uar: -38, far: 84, thl: 8, thr: -16, ftr: 0, h: 6 }, n: 2, face: 'bored', hands: ['fist', 'fist'] }
    ]
  },
  stomp: {
    loop: false, grounded: true, keys: [
      { p: { ...STAND, thr: -46, shr: 60, ftr: -10, ual: 22, uar: -24, t: 8 }, n: 2, face: 'angry', hands: ['fist', 'fist'] },
      { p: { ...STAND, thr: -4, shr: 4, ual: 22, uar: -24, t: 10, sy: 0.95 }, n: 3, face: 'angry', hands: ['fist', 'fist'] },
      { p: { ...STAND, thl: -46, shl: 60, ual: 22, uar: -24, t: 8 }, n: 2, face: 'angry', hands: ['fist', 'fist'] },
      { p: { ...STAND, ual: 22, uar: -24, t: 10, sy: 0.95 }, n: 3, face: 'angry', hands: ['fist', 'fist'] }
    ]
  },
  dizzy: {
    loop: true, grounded: true, keys: [
      { p: { ...STAND, h: 14, t: 6, x: 4, ual: 30, uar: -30 }, n: 2, face: 'dizzy' },
      { p: { ...STAND, h: -12, t: -6, x: -4, ual: 20, uar: -40, thl: 12, thr: -14 }, n: 2, face: 'dizzy' }
    ]
  },
  // висит в руке курсора (схватили за голову), болтает ногами
  dangle: {
    loop: true, grounded: false, keys: [
      { p: { ual: 24, fal: 12, uar: -22, far: -12, thl: 14, shl: 34, thr: -18, shr: 10, h: -6 }, n: 2 },
      { p: { ual: 18, fal: 18, uar: -28, far: -6, thl: -16, shl: 10, thr: 14, shr: 34, h: -2 }, n: 2 }
    ]
  },
  tumble: { loop: true, grounded: false, keys: [{ p: { ual: -128, fal: -10, uar: -116, far: -20, thl: -32, shl: 30, thr: 30, shr: 26 }, n: 2, face: 'shock' }] },
  splat: { loop: false, grounded: false, keys: [{ p: { r: 90, y: 168, h: -70, ual: -170, uar: -175, thl: 6, thr: -6, sy: 0.9 }, n: 8, face: 'knocked' }] },
  getUp: {
    loop: false, grounded: true, keys: [
      { p: { thl: -96, shl: 140, thr: -60, shr: 130, t: 40, ual: -60, fal: -20, uar: -40, far: -30, h: 20 }, n: 3, face: 'dizzy' },
      { p: { thl: -40, shl: 80, thr: -34, shr: 70, t: 20, ual: 10, uar: -10 }, n: 2, face: 'grumpy' },
      { p: STAND, n: 2, face: 'neutral' }
    ]
  },
  // висит в воздухе по-турецки и печатает на голографической клавиатуре
  hack: {
    loop: true, grounded: false, keys: [
      { p: { y: 36, t: 8, h: 8, thl: -82, shl: 132, thr: -72, shr: 126, ual: -72, fal: -36, uar: -62, far: -44 }, n: 1, face: 'focus' },
      { p: { y: 36, t: 8, h: 8, thl: -82, shl: 132, thr: -72, shr: 126, ual: -66, fal: -46, uar: -68, far: -34 }, n: 1, face: 'focus' },
      { p: { y: 37, t: 8, h: 7, thl: -82, shl: 132, thr: -72, shr: 126, ual: -74, fal: -30, uar: -60, far: -48 }, n: 1, face: 'focus' }
    ]
  },
  stargaze: { loop: true, grounded: true, keys: [{ p: { ...STAND, h: -32, t: -10, uar: -122, far: -132, ual: 10 }, n: 10, face: 'wide' }] },
  wave: {
    loop: true, grounded: true, keys: [
      { p: { ...STAND, uar: -152, far: -26, h: -6 }, n: 2, face: 'happy' },
      { p: { ...STAND, uar: -158, far: -66, h: -4 }, n: 2, face: 'happy' }
    ]
  },
  think: { loop: true, grounded: true, keys: [{ p: { ...STAND, uar: -36, far: -148, har: 20, h: 10, ual: 30, fal: -80 }, n: 8, face: 'focus', hands: ['fist', 'fist'] }] },
  shrug: { loop: false, grounded: true, keys: [{ p: { ...STAND, ual: 36, fal: 118, uar: -36, far: -118, h: -12, y: -2 }, n: 10, face: 'smug' }] },
  peace: { loop: false, grounded: true, keys: [{ p: { ...STAND, uar: -150, far: -64, h: 10, t: -4, thr: -14, shr: 24 }, n: 12, face: 'playful', hands: ['open', 'peace'] }] },
  highfiveReady: { loop: true, grounded: true, keys: [{ p: { ...STAND, uar: -158, far: -14, t: -4, h: -8 }, n: 3, face: 'happy' }, { p: { ...STAND, uar: -160, far: -20, t: -4, h: -6, y: -2 }, n: 3, face: 'happy' }] },
  highfive: { loop: false, grounded: true, keys: [{ p: { ...STAND, uar: -168, far: -4, t: -8, h: -10, y: -10 }, n: 4, face: 'joy' }, { p: STAND, n: 2, face: 'happy' }] },
  pounce: { loop: true, grounded: false, keys: [{ p: { ual: -92, fal: -4, uar: -84, far: 0, t: 34, h: -10, thl: 24, shl: 44, thr: 34, shr: 54 }, n: 2, face: 'joy', hands: ['open', 'open'] }] },
  peek: { loop: true, grounded: true, keys: [{ p: { ...STAND, t: 30, h: 14, uar: -66, far: -30, ual: 10 }, n: 6, face: 'playful' }, { p: { ...STAND, t: 34, h: 18, uar: -70, far: -40, ual: 10 }, n: 6, face: 'smug' }] },
  sneeze: {
    loop: false, grounded: true, keys: [
      { p: { ...STAND, h: -18, t: -10, uar: -60, far: -100 }, n: 3, face: { eyes: 'closed', mouth: 'wavy' } as never },
      { p: { ...STAND, h: -24, t: -14, uar: -60, far: -100 }, n: 3, face: { eyes: 'closed', mouth: 'open' } as never },
      { p: { ...STAND, h: 22, t: 18, uar: 0, far: 0, y: 4 }, n: 3, face: 'knocked' },
      { p: STAND, n: 3, face: 'dizzy' }
    ]
  },
  // переносит вес с ноги на ногу
  idleShift: {
    loop: false, grounded: true, keys: [
      { p: { ...STAND, thl: -6, shl: 10, thr: 6, shr: 0, ftr: 0, t: -2, h: 3, x: -3, ual: 4, uar: -12 }, n: 9 },
      { p: STAND, n: 3 }
    ]
  },
  // поправляет прядь у виска
  idleHair: {
    loop: false, grounded: true, keys: [
      { p: { ...STAND, uar: -128, far: -118, har: -20, h: 8, t: 2 }, n: 3, face: 'content' },
      { p: { ...STAND, uar: -136, far: -104, har: 10, h: 5, t: 2 }, n: 3, face: 'content' },
      { p: { ...STAND, uar: -128, far: -118, har: -20, h: 8, t: 2 }, n: 3, face: 'content' },
      { p: STAND, n: 3 }
    ]
  },
  // разглядывает свою ладонь, шевелит пальцами
  idleHand: {
    loop: false, grounded: true, keys: [
      { p: { ...STAND, uar: -58, far: -96, har: -30, h: 12 }, n: 4, face: 'focus' },
      { p: { ...STAND, uar: -58, far: -96, har: 20, h: 12 }, n: 2, face: 'focus', hands: ['open', 'fist'] },
      { p: { ...STAND, uar: -58, far: -96, har: -30, h: 12 }, n: 3, face: 'playful' },
      { p: STAND, n: 3 }
    ]
  },
  // встаёт на носочки и тянется посмотреть вдаль
  idleTiptoe: {
    loop: false, grounded: true, keys: [
      { p: { ...STAND, ftl: 22, ftr: 22, shr: 0, thr: -4, t: -5, h: -12, uar: -140, far: -120, y: -3 }, n: 8, face: 'wide' },
      { p: { ...STAND, t: 3, y: 2 }, n: 2 },
      { p: STAND, n: 2 }
    ]
  },
  lookAround: {
    loop: false, grounded: true, keys: [
      { p: { ...STAND, h: -10 }, n: 6, face: 'neutral' },
      { p: { ...STAND, h: 12, t: 2 }, n: 6, face: 'sus' as never },
      { p: { ...STAND, h: 0 }, n: 3, face: 'neutral' }
    ]
  },
  // держит свой штекер и крутит кабель как лассо (кончик кабеля тянется к руке)
  lasso: {
    loop: true, grounded: true, keys: [
      { p: { ...STAND, uar: -168, far: -20, ual: 20, fal: -30 }, n: 2, face: 'playful' },
      { p: { ...STAND, uar: -160, far: -46, ual: 20, fal: -30 }, n: 2, face: 'happy' }
    ]
  },
  // висит на краю окна на руках (кисти у края), болтает ногами
  hang: {
    loop: true, grounded: false, keys: [
      { p: { y: 192, ual: 176, fal: 2, uar: -176, far: -2, thl: -14, shl: 30, thr: 10, shr: 20, h: -10 }, n: 3, face: 'focus' },
      { p: { y: 192, ual: 178, fal: 0, uar: -178, far: 0, thl: 10, shl: 20, thr: -16, shr: 34, h: -8, x: 2 }, n: 3, face: 'focus' }
    ]
  },
  // подтягивается и забирается на край
  pullUp: {
    loop: false, grounded: false, keys: [
      { p: { y: 150, ual: 150, fal: 40, uar: -150, far: -40, thl: -30, shl: 60, thr: -10, shr: 40, t: 10, h: -14 }, n: 2, face: 'angry' },
      { p: { y: 90, ual: 70, fal: 60, uar: -70, far: -60, thl: -70, shl: 100, thr: -40, shr: 80, t: 24, h: -6 }, n: 2, face: 'focus' },
      { p: { y: 40, ual: 30, fal: -30, uar: -30, far: -30, thl: -60, shl: 110, thr: -70, shr: 120, t: 26 }, n: 2, face: 'focus' }
    ]
  },
  // стучит «в экран» — по стеклу перед тобой
  knock: {
    loop: true, grounded: true, keys: [
      { p: { ...STAND, uar: -96, far: -70, t: 4, h: 4 }, n: 2, face: 'neutral', hands: ['open', 'fist'] },
      { p: { ...STAND, uar: -86, far: -30, t: 8, h: 6 }, n: 1, face: 'focus', hands: ['open', 'fist'] },
      { p: { ...STAND, uar: -96, far: -70, t: 4, h: 4 }, n: 2, face: 'neutral', hands: ['open', 'fist'] },
      { p: { ...STAND, uar: -86, far: -30, t: 8, h: 6 }, n: 1, face: 'focus', hands: ['open', 'fist'] },
      { p: { ...STAND, uar: -20, far: -40, h: -8 }, n: 6, face: 'playful' }
    ]
  },
  // рисует в воздухе неоновым пальцем
  draw: {
    loop: true, grounded: true, keys: [
      { p: { ...STAND, uar: -120, far: -20, t: 2, h: -8 }, n: 2, face: 'focus', hands: ['open', 'point'] },
      { p: { ...STAND, uar: -140, far: -40, t: 0, h: -12 }, n: 2, face: 'focus', hands: ['open', 'point'] },
      { p: { ...STAND, uar: -100, far: -60, t: 4, h: -4 }, n: 2, face: 'playful', hands: ['open', 'point'] },
      { p: { ...STAND, uar: -130, far: -10, t: 2, h: -10 }, n: 2, face: 'focus', hands: ['open', 'point'] }
    ]
  },
  // обмахивается — жарко (процессор кипит)
  fan: {
    loop: true, grounded: true, keys: [
      { p: { ...STAND, uar: -150, far: -110, h: 8, t: -2 }, n: 1, face: { eyes: 'closed', mouth: 'wavy' } as never },
      { p: { ...STAND, uar: -130, far: -140, h: 8, t: -2 }, n: 1, face: { eyes: 'closed', mouth: 'wavy' } as never }
    ]
  },
  // зажимает уши — громко
  coverEars: {
    loop: true, grounded: true, keys: [
      { p: { ...STAND, ual: -150, fal: -150, uar: -150, far: -150, h: 10, t: 6, thl: 10, thr: -12, y: 4 }, n: 3, face: { eyes: 'x', mouth: 'teeth' } as never, hands: ['fist', 'fist'] },
      { p: { ...STAND, ual: -150, fal: -150, uar: -150, far: -150, h: -6, t: 4, thl: 10, thr: -12, y: 4 }, n: 3, face: { eyes: 'x', mouth: 'teeth' } as never, hands: ['fist', 'fist'] }
    ]
  },
  // присела на край окна и втыкает кабель
  plugIn: {
    loop: true, grounded: true, keys: [
      { p: { thl: -60, shl: 120, thr: -50, shr: 110, t: 30, h: 14, uar: -40, far: -30, ual: 20, fal: -40 }, n: 3, face: 'focus' },
      { p: { thl: -60, shl: 120, thr: -50, shr: 110, t: 32, h: 16, uar: -30, far: -20, ual: 20, fal: -40, y: 2 }, n: 3, face: 'smug' }
    ]
  },
  // показывает пальцем (угол руки досчитывается к цели)
  point: { loop: true, grounded: true, keys: [{ p: { ...STAND, uar: -90, far: 0, h: -4 }, n: 6, hands: ['open', 'point'] }] },
  // сидит на курсоре как на насесте
  ride: {
    loop: true, grounded: false, keys: [
      { p: { y: 150, t: -4, thl: -80, shl: 74, thr: -88, shr: 96, ual: 40, fal: -40, uar: -150, far: -20 }, n: 3, face: 'joy' },
      { p: { y: 150, t: -4, thl: -80, shl: 96, thr: -88, shr: 74, ual: 40, fal: -40, uar: -158, far: -50 }, n: 3, face: 'happy' }
    ]
  },
  // танцы
  dance1: {
    loop: true, grounded: true, keys: [
      { p: { x: -7, t: -6, h: -9, ual: -150, fal: -30, uar: 30, far: -60, thl: 10, shl: 20, thr: -14, y: 4 }, n: 2, face: 'happy' },
      { p: { x: 0, y: -6, ual: -60, fal: -80, uar: -60, far: -80 }, n: 2, face: 'joy' },
      { p: { x: 7, t: 6, h: 9, uar: -150, far: -30, ual: 30, fal: -60, thr: -10, shr: 20, thl: 14, y: 4 }, n: 2, face: 'happy' },
      { p: { x: 0, y: -6, ual: -60, fal: -80, uar: -60, far: -80 }, n: 2, face: 'joy' }
    ]
  },
  dance2: {
    loop: true, grounded: true, keys: [
      { p: { ual: -90, fal: -90, uar: 0, far: 0, h: 10, thl: 6, thr: -6 }, n: 3, face: 'focus' },
      { p: { ual: 0, fal: 0, uar: -90, far: 90, h: -10, thl: 6, thr: -6 }, n: 3, face: 'focus' },
      { p: { ual: -90, fal: 90, uar: -90, far: -90, t: 6, thl: -20, shl: 40, thr: 6 }, n: 3, face: 'smug' },
      { p: { ual: 20, fal: -120, uar: -20, far: -120, t: -6, thr: -20, shr: 40, thl: 6 }, n: 3, face: 'focus' }
    ]
  },
  dance3: {
    loop: true, grounded: true, keys: [
      { p: { ...STAND, sx: 1, ual: -40, uar: -40 }, n: 2, face: 'happy' },
      { p: { ...STAND, sx: 0.35, ual: -100, uar: -100, y: -6 }, n: 1, face: 'happy' },
      { p: { ...STAND, sx: -0.35, ual: -150, uar: -150, y: -8 }, n: 1, face: 'joy' },
      { p: { ...STAND, sx: -1, ual: -100, uar: -100, y: -4 }, n: 1, face: 'joy' },
      { p: { ...STAND, sx: -0.35, ual: -40, uar: -40, y: -6 }, n: 1, face: 'joy' },
      { p: { ...STAND, sx: 0.35, ual: -20, uar: -20 }, n: 1, face: 'happy' },
      { p: { ...STAND, sx: 1, uar: -150, far: -64, h: 10, thr: -14, shr: 24 }, n: 6, face: 'playful', hands: ['open', 'peace'] }
    ]
  }
}

const ANGLES: readonly Joint[] = ['t', 'h', 'ual', 'fal', 'hal', 'uar', 'far', 'har', 'thl', 'shl', 'ftl', 'thr', 'shr', 'ftr']
const MOVES = ['x', 'y', 'r'] as const
const SCALES = ['sx', 'sy'] as const

/** Промежуточная поза: углы — по короткой дуге, k может быть чуть больше 1 («перелёт», не больше 5°). */
export function mixPose(a: Pose, b: Pose, k: number, joints = true, moves = true): Pose {
  const o: Pose = { ...b }
  if (joints)
    for (const j of ANGLES) {
      const from = a[j] ?? 0
      const d = ((((b[j] ?? 0) - from + 540) % 360) + 360) % 360 - 180
      if (!d) continue
      const over = k > 1 ? Math.max(-5, Math.min(5, d * (k - 1))) : 0
      o[j] = from + d * Math.min(1, k) + over
    }
  if (moves) {
    const kk = Math.min(1, k)
    for (const m of MOVES) {
      const from = a[m] ?? 0
      const to = b[m] ?? 0
      if (from !== to) o[m] = from + (to - from) * kk
    }
    for (const m of SCALES) {
      const from = a[m] ?? 1
      const to = b[m] ?? 1
      // через ноль (разворот в танце) не сглаживаем — иначе фигурка «схлопнется» в линию на лишний кадр
      if (from !== to && from * to > 0) o[m] = from + (to - from) * kk
    }
  }
  return o
}

/** Проигрыватель: основной клип + клип-«верх» (руки и голова поверх). */
export class Player {
  name = 'stand'
  clip: Clip = CLIPS.stand
  private i = 0
  private f = 0
  done = false
  overlay: Clip | null = null
  private oi = 0
  private of = 0
  /** последняя показанная поза и откуда идём к текущему ключу */
  private shown: Pose | null = null
  private from: Pose | null = null
  private fromGrounded = true
  private tk = 0
  private fresh = true
  /** false — старое поведение: позы щёлкают без промежуточных кадров */
  smooth = true

  play(name: string, restart = false): void {
    if (!restart && name === this.name) return
    this.name = name
    this.clip = CLIPS[name] ?? CLIPS.stand
    this.i = 0
    this.f = 0
    this.done = false
    this.keyChanged(true)
  }

  private keyChanged(newClip: boolean): void {
    this.from = this.shown
    this.tk = 0
    this.fresh = newClip
  }

  /** Режим «в бит»: ключи переключаются не по таймеру, а по ударам музыки (beat()). */
  beatMode = false
  private beatPending = false
  beat(): void {
    this.beatPending = true
  }

  playOverlay(name: string | null): void {
    this.overlay = name ? CLIPS[name] ?? null : null
    this.oi = 0
    this.of = 0
  }

  /** Шаг 12 к/с. Возвращает текущую позу, лицо и руки. */
  step(): { pose: Pose; face?: string | object; hands?: [string, string]; grounded: boolean } {
    const c = this.clip
    const k = c.keys[this.i]
    const n = k.n ?? 2
    let pose: Pose = { ...k.p }
    // промежуточный кадр: к ключу, который держится 2+ кадра (или к первому ключу нового клипа), подходим в два приёма
    if (this.smooth && this.from && !this.beatMode) {
      const sameGround = this.fromGrounded === c.grounded
      const bigTurn = Math.abs((this.from.r ?? 0) - (k.p.r ?? 0)) > 50 // легла / встала — без «полулёжа»
      let b = 1
      if (this.fresh ? this.tk === 0 : n >= 2 && this.tk === 0) b = n >= 3 || this.fresh ? 0.6 : 0.72
      else if (n >= 3 && this.tk === 1 && !this.fresh) b = 1.08
      if (b !== 1 && !bigTurn) pose = mixPose(this.from, k.p, b, true, !this.fresh || sameGround)
    }
    this.tk++
    this.shown = pose
    this.fromGrounded = c.grounded
    const out = { pose: { ...pose }, face: k.face as string | object | undefined, hands: k.hands, grounded: c.grounded }
    const advance = this.beatMode ? this.beatPending : ++this.f >= n
    this.beatPending = false
    if (advance) {
      this.f = 0
      if (this.i + 1 < c.keys.length) {
        this.i++
        this.keyChanged(false)
      } else if (c.loop) {
        if (c.keys.length > 1) {
          this.i = 0
          this.keyChanged(false)
        }
      } else this.done = true
    }
    if (this.overlay) {
      const o = this.overlay.keys[this.oi]
      for (const j of ['h', 'ual', 'fal', 'hal', 'uar', 'far', 'har'] as const) if (o.p[j] !== undefined) out.pose[j] = o.p[j]
      if (o.face) out.face = o.face as string
      if (o.hands) out.hands = o.hands
      if (++this.of >= (o.n ?? 2)) {
        this.of = 0
        this.oi = (this.oi + 1) % this.overlay.keys.length
      }
    }
    return out
  }
}
