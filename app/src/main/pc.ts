// Бонусы (ТЗ 3.10) со стороны Windows: скопировать выделенное для перевода, флешки и диски, зарядка, перегрев видеокарты,
// Konami-код. Всё локально; клавиатура не записывается — проверяются только стрелки, B и A, и только «нажата ли сейчас».
import koffi from 'koffi'
import { clipboard, ClipboardItem, powerMonitor } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const user32 = koffi.load('user32.dll')
const kernel32 = koffi.load('kernel32.dll')
const GetAsyncKeyState = user32.func('int16_t __stdcall GetAsyncKeyState(int vKey)')
const keybd_event = user32.func('void __stdcall keybd_event(uint8_t bVk, uint8_t bScan, uint32_t dwFlags, uintptr_t dwExtraInfo)')
const GetClipboardSequenceNumber = user32.func('uint32_t __stdcall GetClipboardSequenceNumber()')
const GetLogicalDrives = kernel32.func('uint32_t __stdcall GetLogicalDrives()')
const POINT = koffi.struct('CAPRI_POINT', { x: 'int32', y: 'int32' })
const GetCursorPos = user32.func('bool __stdcall GetCursorPos(_Out_ CAPRI_POINT *p)')
const SetCursorPos = user32.func('bool __stdcall SetCursorPos(int x, int y)')
const GetDriveTypeW = kernel32.func('uint32_t __stdcall GetDriveTypeW(str16 root)')

const VK = { ctrl: 0x11, alt: 0x12, shift: 0x10, c: 0x43, left: 0x25, up: 0x26, right: 0x27, down: 0x28, a: 0x41, b: 0x42 }
const KEYUP = 2
const down = (vk: number): boolean => (Number(GetAsyncKeyState(vk)) & 0x8000) !== 0
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export type PcEvent =
  | { kind: 'usb'; on: boolean; drive: string; type: string }
  | { kind: 'power'; ac: boolean }
  | { kind: 'gpuHot'; temp: number }
  | { kind: 'konami' }

/** снимок буфера обмена (Electron 45: асинхронный API) — все форматы, прочитанные сразу, чтобы вернуть их после Ctrl+C */
async function snapshot(): Promise<Record<string, Blob>[]> {
  const out: Record<string, Blob>[] = []
  try {
    for (const it of await clipboard.read()) {
      const rec: Record<string, Blob> = {}
      for (const t of it.types) {
        try {
          const v = await it.getType(t)
          if (v instanceof Blob) rec[t] = v
        } catch {
          /* формат не читается — пропускаем */
        }
      }
      if (Object.keys(rec).length) out.push(rec)
    }
  } catch {
    /* буфер занят другой программой */
  }
  return out
}

/**
 * Выделенный текст: Ctrl+C в активное окно → текст → буфер обмена возвращается как был (все форматы, что удалось прочитать).
 * hotVk — буква хоткея: ждём, пока её и Alt отпустят, иначе окно получит Ctrl+Alt+C.
 * keys=false — клавиш не нажимаем, берём то, что уже в буфере (в консоли Ctrl+C без выделения прервал бы программу).
 */
export async function copySelection(hotVk: number, keys: boolean): Promise<string> {
  if (!keys) return (await clipboard.readText()).trim()
  for (let i = 0; i < 60 && (down(VK.alt) || down(hotVk) || down(VK.shift)); i++) await sleep(20)
  const saved = await snapshot()
  const seq = Number(GetClipboardSequenceNumber())
  const ctrlHeld = down(VK.ctrl)
  if (!ctrlHeld) keybd_event(VK.ctrl, 0, 0, 0)
  keybd_event(VK.c, 0, 0, 0)
  keybd_event(VK.c, 0, KEYUP, 0)
  if (!ctrlHeld) keybd_event(VK.ctrl, 0, KEYUP, 0)
  let changed = false
  for (let i = 0; i < 30 && !changed; i++) {
    await sleep(20)
    changed = Number(GetClipboardSequenceNumber()) !== seq
  }
  if (!changed) return '' // ничего не выделено (или окно не умеет копировать)
  await sleep(40) // программа могла дописывать другие форматы
  const text = (await clipboard.readText()).trim()
  try {
    if (saved.length) await clipboard.write(saved.map((r) => new ClipboardItem(r)))
    else clipboard.clear()
  } catch {
    /* не вернули — в буфере останется выделенный текст; не страшно */
  }
  return text
}

/**
 * «Хаос»: она ненадолго тянет твой курсор к себе (ТЗ 3.5). Физические пиксели экрана.
 * Любое твоё движение мышью — курсор сдвинулся не туда, куда его ставила она, — сразу отпускает: 'stopped'.
 */
export async function tugCursor(toX: number, toY: number, ms = 900): Promise<'done' | 'stopped'> {
  const p = { x: 0, y: 0 }
  if (!GetCursorPos(p)) return 'stopped'
  const sx = p.x
  const sy = p.y
  let lx = sx
  let ly = sy
  const steps = 24
  for (let i = 1; i <= steps; i++) {
    await sleep(ms / steps)
    const now = { x: 0, y: 0 }
    GetCursorPos(now)
    if (Math.abs(now.x - lx) > 3 || Math.abs(now.y - ly) > 3) return 'stopped' // носитель взялся за мышь — отпускаем
    const k = i / steps
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
    lx = Math.round(sx + (toX - sx) * e)
    ly = Math.round(sy + (toY - sy) * e)
    SetCursorPos(lx, ly)
  }
  return 'done'
}

const DRIVE_TYPES: Record<number, string> = { 2: 'флешка', 3: 'диск', 5: 'оптический диск' }
const NVSMI = join(process.env['SystemRoot'] || 'C:\\Windows', 'System32', 'nvidia-smi.exe')

/** следить за ПК: флешки и диски, зарядка, видеокарта, Konami-код. enabled() — настройки «Реакции на ПК» и «Пасхалки» */
export function watchPc(emit: (e: PcEvent) => void, enabled: () => { pc: boolean; eggs: boolean }): void {
  // флешки и диски: появилась / пропала буква диска (сетевые — не считаем)
  let drives = Number(GetLogicalDrives())
  setInterval(() => {
    const now = Number(GetLogicalDrives())
    if (now === drives) return
    const added = now & ~drives
    const removed = drives & ~now
    drives = now
    if (!enabled().pc) return
    for (let i = 0; i < 26; i++) {
      const L = String.fromCharCode(65 + i)
      if (added & (1 << i)) {
        const type = DRIVE_TYPES[Number(GetDriveTypeW(`${L}:\\`))]
        if (type) emit({ kind: 'usb', on: true, drive: L, type })
      } else if (removed & (1 << i)) emit({ kind: 'usb', on: false, drive: L, type: 'диск' })
    }
  }, 2000)

  // зарядка (на ноутбуке): воткнули / выдернули
  powerMonitor.on('on-ac', () => enabled().pc && emit({ kind: 'power', ac: true }))
  powerMonitor.on('on-battery', () => enabled().pc && emit({ kind: 'power', ac: false }))

  // видеокарта NVIDIA: температура раз в 30 с (nvidia-smi идёт с драйвером); перегрев — от 83°, снова «можно» — ниже 75°
  if (existsSync(NVSMI)) {
    let hot = false
    setInterval(() => {
      if (!enabled().pc) return
      execFile(NVSMI, ['--query-gpu=temperature.gpu', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 5000 }, (err, out) => {
        const t = err ? NaN : parseInt(String(out).split(/\r?\n/)[0], 10)
        if (!Number.isFinite(t)) return
        if (!hot && t >= 83) {
          hot = true
          emit({ kind: 'gpuHot', temp: t })
        } else if (hot && t < 75) hot = false
      })
    }, 30000)
  }

  // Konami-код ↑↑↓↓←→←→BA: смотрим только на эти шесть клавиш, нажатия нигде не сохраняются
  const CODE = [VK.up, VK.up, VK.down, VK.down, VK.left, VK.right, VK.left, VK.right, VK.b, VK.a]
  const keys = [VK.up, VK.down, VK.left, VK.right, VK.b, VK.a]
  const was = new Map<number, boolean>()
  let pos = 0
  let lastAt = 0
  setInterval(() => {
    if (!enabled().eggs) return
    for (const k of keys) {
      const d = down(k)
      if (d && !was.get(k)) {
        const now = Date.now()
        if (now - lastAt > 2500) pos = 0 // код набирают подряд
        lastAt = now
        // совпало — дальше; лишняя «↑» после «↑↑» — всё ещё «↑↑»; любая другая ошибка — сначала
        if (k === CODE[pos]) pos++
        else if (k === VK.up) pos = pos === 2 ? 2 : 1
        else pos = 0
        if (pos === CODE.length) {
          pos = 0
          emit({ kind: 'konami' })
        }
      }
      was.set(k, d)
    }
  }, 30)
}
