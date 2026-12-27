// Видимые окна Windows → «платформы» (открытые участки верхних краёв окон) для героини.
import koffi from 'koffi'
import { screen, type Display } from 'electron'

export type Platform = { id: string; wx: number; x1: number; x2: number; y: number; wr: number; wb: number }

const user32 = koffi.load('user32.dll')
const dwmapi = koffi.load('dwmapi.dll')
const RECT = koffi.struct('CAPRI_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' })
const EnumProc = koffi.proto('int __stdcall CapriEnumProc(void *hwnd, intptr_t lparam)')
const EnumWindows = user32.func('int __stdcall EnumWindows(CapriEnumProc *cb, intptr_t lparam)')
const IsWindowVisible = user32.func('int __stdcall IsWindowVisible(void *hwnd)')
const IsIconic = user32.func('int __stdcall IsIconic(void *hwnd)')
const GetWindowLongW = user32.func('int32 __stdcall GetWindowLongW(void *hwnd, int index)')
const GetWindowTextLengthW = user32.func('int __stdcall GetWindowTextLengthW(void *hwnd)')
const GetClassNameW = user32.func('int __stdcall GetClassNameW(void *hwnd, void *buf, int max)')
const DwmRect = dwmapi.func('int32 __stdcall DwmGetWindowAttribute(void *hwnd, uint32 attr, _Out_ CAPRI_RECT *rect, uint32 size)')
const DwmInt = dwmapi.func('int32 __stdcall DwmGetWindowAttribute(void *hwnd, uint32 attr, _Out_ int32 *value, uint32 size)')
void EnumProc

const SKIP_CLASSES = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'NotifyIconOverflowWindow', 'TaskListThumbnailWnd', 'Windows.UI.Core.CoreWindow', 'ApplicationFrameWindow_Ghost'])
const GWL_EXSTYLE = -20
const WS_EX_TOOLWINDOW = 0x80
const WS_EX_NOACTIVATE = 0x08000000
const DWMWA_EXTENDED_FRAME_BOUNDS = 9
const DWMWA_CLOAKED = 14

type Win = { id: string; l: number; t: number; r: number; b: number }

function listWindows(self: bigint): Win[] {
  const out: Win[] = []
  const cls = Buffer.alloc(512)
  EnumWindows((hwnd: unknown) => {
    try {
      const addr = koffi.address(hwnd) as bigint
      if (addr === self) return 1
      if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return 1
      const ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as number
      if (ex & WS_EX_TOOLWINDOW || ex & WS_EX_NOACTIVATE) return 1
      if ((GetWindowTextLengthW(hwnd) as number) === 0) return 1
      const n = GetClassNameW(hwnd, cls, 255) as number
      if (SKIP_CLASSES.has(cls.toString('utf16le', 0, n * 2))) return 1
      const cloaked = [0]
      DwmInt(hwnd, DWMWA_CLOAKED, cloaked, 4)
      if (cloaked[0]) return 1
      const rc = { left: 0, top: 0, right: 0, bottom: 0 }
      if (DwmRect(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, rc, 16) !== 0) return 1
      if (rc.right - rc.left < 120 || rc.bottom - rc.top < 60) return 1
      out.push({ id: addr.toString(16), l: rc.left, t: rc.top, r: rc.right, b: rc.bottom })
    } catch {
      /* окно исчезло между вызовами */
    }
    return 1
  }, 0)
  return out
}

/** Открытые (ничем не закрытые сверху) участки верхних краёв окон, в координатах оверлея (DIP). */
export function platforms(self: bigint, display: Display): Platform[] {
  const wins = listWindows(self).map((w) => {
    const d = screen.screenToDipRect(null, { x: w.l, y: w.t, width: w.r - w.l, height: w.b - w.t })
    return { id: w.id, l: d.x - display.bounds.x, t: d.y - display.bounds.y, r: d.x + d.width - display.bounds.x, b: d.y + d.height - display.bounds.y }
  })
  const res: Platform[] = []
  const W = display.bounds.width
  for (let i = 0; i < wins.length; i++) {
    const w = wins[i]
    if (w.t < 60 || w.t > display.workArea.height - 40) continue
    let segs: [number, number][] = [[Math.max(0, w.l), Math.min(W, w.r)]]
    for (let j = 0; j < i && segs.length; j++) {
      const o = wins[j] // окна выше по Z-порядку закрывают край
      if (o.t - 2 <= w.t && o.b >= w.t) {
        segs = segs.flatMap(([a, b]): [number, number][] => {
          if (o.r <= a || o.l >= b) return [[a, b]]
          const parts: [number, number][] = []
          if (o.l > a) parts.push([a, o.l])
          if (o.r < b) parts.push([o.r, b])
          return parts
        })
      }
    }
    for (const [a, b] of segs) if (b - a >= 70) res.push({ id: w.id, wx: w.l, x1: a, x2: b, y: w.t, wr: w.r, wb: w.b })
  }
  return res
}
