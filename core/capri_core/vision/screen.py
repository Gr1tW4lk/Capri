"""Окна и снимки экрана (Win32 через ctypes + mss).
Снимок живёт только в памяти: уменьшается до 1280 px по длинной стороне, JPEG, base64 → модели. На диск — никогда.
Личные окна (пароли, банки, приватный режим, чёрный список носителя) закрашиваются чёрным ДО отправки;
если личное окно активное — снимка нет вовсе."""
from __future__ import annotations

import base64
import ctypes
import io
import os
import re
from ctypes import wintypes
from dataclasses import dataclass

import numpy as np

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32
dwmapi = ctypes.windll.dwmapi
user32.GetForegroundWindow.restype = wintypes.HWND
kernel32.OpenProcess.restype = wintypes.HANDLE

# координаты окон и снимка — в физических пикселях (иначе при масштабе 125–150% всё съезжает)
try:
    user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))  # PER_MONITOR_AWARE_V2
except Exception:
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        pass

# всегда личное — по заголовку окна или программе (как у её гаджетов в лице, плюс приватный режим браузера и входы)
PRIVATE = re.compile(
    r"парол|password|bitwarden|1password|keepass|lastpass|dashlane|authenticator|банк|bank|сбер|тинькофф|т-банк|альфа|втб|"
    r"paypal|wallet|кошел|госуслуг|crypto|binance|bybit|metamask|ledger|приватн|private browsing|inprivate|incognito|инкогнито|"
    r"\bsign in\b|\blog ?in\b|\bвход\b|\bвойти\b|кабинет|\b2fa\b|код подтвержд",
    re.I,
)

LONG_SIDE = 1280
JPEG_Q = 70


@dataclass
class Win:
    hwnd: int
    title: str
    exe: str
    cls: str
    l: int
    t: int
    r: int
    b: int

    @property
    def key(self) -> str:
        return f"{self.exe}|{self.title}"

    @property
    def area(self) -> int:
        return max(0, self.r - self.l) * max(0, self.b - self.t)


_buf = ctypes.create_unicode_buffer(512)
_exe_cache: dict[int, str] = {}
SKIP_CLASSES = {"Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"}


def _exe(hwnd: int) -> str:
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    p = pid.value
    if not p:
        return ""
    if p in _exe_cache:
        return _exe_cache[p]
    name = ""
    h = kernel32.OpenProcess(0x1000, False, p)  # QUERY_LIMITED_INFORMATION
    if h:
        size = wintypes.DWORD(512)
        b = ctypes.create_unicode_buffer(512)
        if kernel32.QueryFullProcessImageNameW(h, 0, b, ctypes.byref(size)):
            name = os.path.basename(b.value).lower()
        kernel32.CloseHandle(h)
    if len(_exe_cache) > 500:
        _exe_cache.clear()
    _exe_cache[p] = name
    return name


def _rect(hwnd: int) -> tuple[int, int, int, int]:
    rc = wintypes.RECT()
    # рамка без невидимой тени (DWMWA_EXTENDED_FRAME_BOUNDS = 9)
    if dwmapi.DwmGetWindowAttribute(hwnd, 9, ctypes.byref(rc), ctypes.sizeof(rc)) != 0:
        user32.GetWindowRect(hwnd, ctypes.byref(rc))
    return rc.left, rc.top, rc.right, rc.bottom


def _info(hwnd: int) -> Win | None:
    n = user32.GetClassNameW(hwnd, _buf, 256)
    cls = _buf.value[:n]
    if cls in SKIP_CLASSES:
        return None
    n = user32.GetWindowTextW(hwnd, _buf, 511)
    title = _buf.value[:n]
    l, t, r, b = _rect(hwnd)
    return Win(int(hwnd), title, _exe(hwnd), cls, l, t, r, b)


def foreground() -> Win | None:
    h = user32.GetForegroundWindow()
    return _info(h) if h else None


def _cloaked(hwnd: int) -> bool:
    v = ctypes.c_int(0)
    return dwmapi.DwmGetWindowAttribute(hwnd, 14, ctypes.byref(v), ctypes.sizeof(v)) == 0 and v.value != 0


def windows() -> list[Win]:
    """Видимые окна верхнего уровня, сверху вниз по глубине."""
    out: list[Win] = []
    PROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def cb(hwnd, _):
        if user32.IsWindowVisible(hwnd) and not user32.IsIconic(hwnd) and not _cloaked(hwnd):
            w = _info(hwnd)
            if w and w.area > 0:
                out.append(w)
        return True

    user32.EnumWindows(PROC(cb), 0)
    return out


def is_private(w: Win | None, extra: list[str] | tuple[str, ...] = ()) -> bool:
    if not w:
        return False
    s = f"{w.title} {w.exe}"
    if PRIVATE.search(s):
        return True
    low = s.lower()
    return any(x and x.lower() in low for x in extra)


def _monitor_for(s, w: Win | None) -> dict:
    mons = s.monitors[1:] or [s.monitors[0]]
    if w:
        cx, cy = (w.l + w.r) // 2, (w.t + w.b) // 2
        for m in mons:
            if m["left"] <= cx < m["left"] + m["width"] and m["top"] <= cy < m["top"] + m["height"]:
                return m
    for m in mons:
        if m.get("is_primary"):
            return m
    return mons[0]


def snapshot(extra: list[str] | tuple[str, ...] = ()) -> tuple[str | None, str, Win | None]:
    """(jpeg base64 | None, почему нет, активное окно). Монитор — тот, где активное окно."""
    import mss
    from PIL import Image, ImageDraw

    fg = foreground()
    if is_private(fg, extra):
        return None, "private", fg
    fake = os.getenv("CAPRI_FAKE_SCREEN")
    if fake:  # проверка разработчиком: «видит» картинку из файла, настоящий экран не снимается
        img = Image.open(fake).convert("RGB")
        img.thumbnail((LONG_SIDE, LONG_SIDE), Image.BILINEAR)
        b = io.BytesIO()
        img.save(b, "JPEG", quality=JPEG_Q)
        return base64.b64encode(b.getvalue()).decode(), "", fg
    with mss.MSS() as s:
        mon = _monitor_for(s, fg)
        g = s.grab(mon)
    img = Image.frombytes("RGB", g.size, g.bgra, "raw", "BGRX")
    # чёрный кадр поверх личных окон (даже если они не активные, но видны)
    d = ImageDraw.Draw(img)
    ox, oy = mon["left"], mon["top"]
    for w in windows():
        if is_private(w, extra):
            d.rectangle([w.l - ox, w.t - oy, w.r - ox, w.b - oy], fill=(0, 0, 0))
    img.thumbnail((LONG_SIDE, LONG_SIDE), Image.BILINEAR)
    b = io.BytesIO()
    img.save(b, "JPEG", quality=JPEG_Q)
    return base64.b64encode(b.getvalue()).decode(), "", fg


def thumb(w: Win | None) -> np.ndarray | None:
    """Крошечный серый кадр активного окна (48×27) — чтобы заметить, что на экране что-то сильно поменялось."""
    import mss
    from PIL import Image

    if not w or w.area < 200 * 150:
        return None
    with mss.MSS() as s:
        mon = _monitor_for(s, w)
        l = max(w.l, mon["left"])
        t = max(w.t, mon["top"])
        r = min(w.r, mon["left"] + mon["width"])
        b = min(w.b, mon["top"] + mon["height"])
        if r - l < 100 or b - t < 80:
            return None
        g = s.grab({"left": l, "top": t, "width": r - l, "height": b - t})
    img = Image.frombytes("RGB", g.size, g.bgra, "raw", "BGRX").convert("L").resize((48, 27), Image.BOX)
    return np.asarray(img, dtype=np.float32)


def changed(a: np.ndarray | None, b: np.ndarray | None) -> float:
    """Доля «клеток», которые заметно поменялись (0..1)."""
    if a is None or b is None or a.shape != b.shape:
        return 0.0
    return float((np.abs(a - b) > 14).mean())
