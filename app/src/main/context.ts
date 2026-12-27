// «Органы чувств» героини на стороне Windows: активное окно и программа, бездействие, загрузка процессора,
// полноэкранный режим, прямоугольники окон. Плюс безопасные игривые действия с окнами (лёгкая тряска).
// Заголовки окон никуда не отправляются — только в рендерер на этом же ПК, чтобы понять, что ты делаешь.
import koffi from 'koffi'
import { cpus } from 'node:os'
import { basename } from 'node:path'
import { screen, type Display } from 'electron'

const user32 = koffi.load('user32.dll')
const kernel32 = koffi.load('kernel32.dll')
const dwmapi = koffi.load('dwmapi.dll')

koffi.struct('CAPRI_LII', { cbSize: 'uint32', dwTime: 'uint32' })
koffi.struct('CAPRI_RC', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' })
const GetLastInputInfo = user32.func('int __stdcall GetLastInputInfo(_Inout_ CAPRI_LII *plii)')
const GetTickCount = kernel32.func('uint32 __stdcall GetTickCount()')
const GetForegroundWindow = user32.func('intptr_t __stdcall GetForegroundWindow()')
const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(intptr_t hwnd, void *buf, int max)')
const GetClassNameW = user32.func('int __stdcall GetClassNameW(intptr_t hwnd, void *buf, int max)')
const GetWindowThreadProcessId = user32.func('uint32 __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32 *pid)')
const OpenProcess = kernel32.func('intptr_t __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)')
const QueryFullProcessImageNameW = kernel32.func('int __stdcall QueryFullProcessImageNameW(intptr_t h, uint32 flags, void *buf, _Inout_ uint32 *size)')
const CloseHandle = kernel32.func('int __stdcall CloseHandle(intptr_t h)')
const IsZoomed = user32.func('int __stdcall IsZoomed(intptr_t hwnd)')
const IsWindow = user32.func('int __stdcall IsWindow(intptr_t hwnd)')
const GetWindowRect = user32.func('int __stdcall GetWindowRect(intptr_t hwnd, _Out_ CAPRI_RC *rect)')
const SetWindowPos = user32.func('int __stdcall SetWindowPos(intptr_t hwnd, intptr_t after, int x, int y, int cx, int cy, uint32 flags)')
const DwmRect = dwmapi.func('int32 __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32 attr, _Out_ CAPRI_RC *rect, uint32 size)')

export type Fg = { id: string; title: string; exe: string; l: number; t: number; r: number; b: number; full: boolean; zoomed: boolean }
export type Context = { fg: Fg | null; idle: number; cpu: number }

const buf = Buffer.alloc(1024)
const exeCache = new Map<number, string>()

function exeOf(hwnd: number | bigint): string {
  const pid = [0]
  GetWindowThreadProcessId(hwnd, pid)
  const p = pid[0] as number
  if (!p) return ''
  const cached = exeCache.get(p)
  if (cached !== undefined) return cached
  let name = ''
  const h = OpenProcess(0x1000, 0, p) as number | bigint
  if (h) {
    const size = [512]
    if (QueryFullProcessImageNameW(h, 0, buf, size)) name = basename(buf.toString('utf16le', 0, (size[0] as number) * 2)).toLowerCase()
    CloseHandle(h)
  }
  if (exeCache.size > 400) exeCache.clear()
  exeCache.set(p, name)
  return name
}

let prevCpu = cpus()
function cpuLoad(): number {
  const now = cpus()
  let idle = 0
  let total = 0
  now.forEach((c, i) => {
    const p = prevCpu[i]
    if (!p) return
    const t = (Object.values(c.times) as number[]).reduce((a, b) => a + b, 0) - (Object.values(p.times) as number[]).reduce((a, b) => a + b, 0)
    total += t
    idle += c.times.idle - p.times.idle
  })
  prevCpu = now
  return total > 0 ? 1 - idle / total : 0
}

export function readContext(display: Display, selfId: string): Context {
  const lii = { cbSize: 8, dwTime: 0 }
  GetLastInputInfo(lii)
  const idle = ((GetTickCount() as number) - lii.dwTime) >>> 0
  const cpu = cpuLoad()
  const h = GetForegroundWindow() as number | bigint
  let fg: Fg | null = null
  if (h) {
    const id = BigInt(h).toString(16)
    const n = GetClassNameW(h, buf, 255) as number
    const cls = buf.toString('utf16le', 0, n * 2)
    if (id !== selfId && cls !== 'Progman' && cls !== 'WorkerW' && cls !== 'Shell_TrayWnd') {
      const tl = GetWindowTextW(h, buf, 500) as number
      const title = buf.toString('utf16le', 0, tl * 2)
      const rc = { left: 0, top: 0, right: 0, bottom: 0 }
      if (DwmRect(h, 9, rc, 16) !== 0) GetWindowRect(h, rc)
      const d = screen.screenToDipRect(null, { x: rc.left, y: rc.top, width: rc.right - rc.left, height: rc.bottom - rc.top })
      const l = d.x - display.bounds.x
      const t = d.y - display.bounds.y
      const r = l + d.width
      const b = t + d.height
      const full = l <= 0 && t <= 0 && r >= display.bounds.width && b >= display.bounds.height
      fg = { id, title, exe: exeOf(h), l, t, r, b, full, zoomed: !!IsZoomed(h) }
    }
  }
  return { fg, idle, cpu }
}

/** Лёгкая тряска окна (как будто она по нему стукнула). Развёрнутые и полноэкранные не трогаем. */
export function shakeWindow(id: string): void {
  const h = BigInt(`0x${id}`)
  if (!IsWindow(h) || IsZoomed(h)) return
  const rc = { left: 0, top: 0, right: 0, bottom: 0 }
  if (!GetWindowRect(h, rc)) return
  const offs = [7, -7, 5, -5, 3, -3, 0]
  const FLAGS = 0x0001 | 0x0004 | 0x0010 // NOSIZE | NOZORDER | NOACTIVATE
  offs.forEach((o, i) => setTimeout(() => SetWindowPos(h, 0, rc.left + o, rc.top, 0, 0, FLAGS), i * 40))
}
