"""Действия на ПК из ТЗ 3.4 сверх браузера и Word: окна (разложить, свернуть, развернуть, переключиться), обои (её собственные,
и вернуть твои), кнопки и поля в программах через UI Automation (без движения мыши) и безопасные клавиши в активное окно.

Правила в коде (ТЗ 5): окна с паролями, банками и твой чёрный список не трогает; кнопки «Удалить», «Оплатить», «Форматировать»…
не нажимает никогда; в поля паролей не пишет; клавиши — только из короткого безопасного списка (без Delete, Ctrl+S, Alt+F4).
Её собственные окна (лицо, настройки) — тоже не трогает."""
from __future__ import annotations

import ctypes
import ctypes.wintypes as wt
import datetime
import random
import re
import time
from pathlib import Path

from ..config import DATA
from ..vision import screen as _screen
from ..vision.screen import Win, foreground, is_private, windows
from .registry import Ctx, Tool
from .tools_apps import docs_dir

user32 = ctypes.windll.user32
SW_MINIMIZE, SW_MAXIMIZE, SW_RESTORE = 6, 3, 9
MINE = re.compile(r"^(capri|electron)\.exe$", re.I)
# кнопки, которые она не нажмёт никогда: удаление, деньги, пароли, сброс и форматирование, отключение защиты
FORBIDDEN = re.compile(r"удал|стер|delete|remove|uninstall|erase|format|формат|очист|clear|reset|сброс|оплат|pay|купить|buy|заказ|order|"
                       r"перевест|перевод средств|transfer|send money|пароль|password|выход из|sign out|log ?out|защит|defender|firewall|брандмауэр|"
                       r"замен|replace|overwrite|перезапис", re.I)


def _blacklist(ctx: Ctx) -> list[str]:
    return [str(x) for x in (ctx.settings.get("vision_blacklist") or [])]


# как программы называют вслух → что есть в заголовке или имени файла
ALIASES = {"хром": "chrome", "гугл": "chrome", "эдж": "msedge", "едж": "msedge", "файрфокс": "firefox", "фаерфокс": "firefox",
           "яндекс": "yandex", "опера": "opera", "блокнот": "notepad", "ворд": "winword", "эксель": "excel", "телеграм": "telegram",
           "дискорд": "discord", "стим": "steam", "проводник": "explorer", "спотифай": "spotify", "вскод": "code", "вс код": "code",
           "ютуб": "youtube", "браузер": "chrome", "калькулятор": "calculator", "паинт": "mspaint", "пейнт": "mspaint"}


def _minimized() -> list[Win]:
    """свёрнутые окна — их тоже можно вернуть или переключиться на них"""
    out: list[Win] = []
    PROC = ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)

    def cb(hwnd, _):
        if user32.IsWindowVisible(hwnd) and user32.IsIconic(hwnd) and not _screen._cloaked(hwnd):
            w = _screen._info(hwnd)
            if w and w.title:
                out.append(w)
        return True

    user32.EnumWindows(PROC(cb), 0)
    return out


def _find(ctx: Ctx, what: str) -> Win | None:
    """окно по части заголовка или имени программы («хром», «блокноте»); «это», «текущее», пусто — активное"""
    q = (what or "").strip().lower().replace("ё", "е")
    if q in ("", "это", "это окно", "текущее", "активное", "current", "this"):
        w = foreground()
        return w if w and not MINE.match(w.exe) else None
    keys = [q]
    for k in (q, q[:-1], q[:-2]):   # «блокноте», «хрома» → «блокнот», «хром»
        if k in ALIASES:
            keys.append(ALIASES[k])
    if len(q) > 5:
        keys += [q[:-1], q[:-2]]
    best, rank = None, 99
    for w in windows() + _minimized():
        if MINE.match(w.exe) or not w.title:
            continue
        title, exe = w.title.lower().replace("ё", "е"), w.exe.lower().removesuffix(".exe")
        for i, k in enumerate(keys):
            if k and (k in title or k.removesuffix(".exe") == exe or (len(k) >= 4 and k in exe)):
                if i < rank:
                    best, rank = w, i
                break
    return best


def _guard(ctx: Ctx, w: Win | None, what: str) -> dict | None:
    if w is None:
        return {"ok": False, "error": f"не нашла окно «{what}»"}
    if is_private(w, _blacklist(ctx)):
        return {"ok": False, "error": "это личное окно (пароли, банк или твой чёрный список) — не трогаю"}
    return None


class _MI(ctypes.Structure):
    _fields_ = [("cbSize", wt.DWORD), ("rcMonitor", wt.RECT), ("rcWork", wt.RECT), ("dwFlags", wt.DWORD)]


def _work_area(hwnd: int) -> tuple[int, int, int, int]:
    mon = user32.MonitorFromWindow(hwnd, 2)
    mi = _MI()
    mi.cbSize = ctypes.sizeof(_MI)
    user32.GetMonitorInfoW(mon, ctypes.byref(mi))
    r = mi.rcWork
    return r.left, r.top, r.right, r.bottom


def _place(hwnd: int, x: int, y: int, w: int, h: int) -> None:
    user32.ShowWindow(hwnd, SW_RESTORE)
    user32.SetWindowPos(hwnd, 0, x, y, w, h, 0x0004 | 0x0010)  # SWP_NOZORDER | SWP_NOACTIVATE


def _arrange(w: Win, how: str, other: Win | None) -> str:
    h = w.hwnd
    if how == "minimize":
        user32.ShowWindow(h, SW_MINIMIZE)
    elif how == "maximize":
        user32.ShowWindow(h, SW_MAXIMIZE)
    elif how == "restore":
        user32.ShowWindow(h, SW_RESTORE)
    elif how == "focus":
        user32.ShowWindow(h, SW_RESTORE if user32.IsIconic(h) else 5)
        user32.SetForegroundWindow(h)
    elif how in ("left", "right", "top", "bottom", "side_by_side"):
        l, t, r, b = _work_area(h)
        W, H = r - l, b - t
        if how == "left" or how == "side_by_side":
            _place(h, l, t, W // 2, H)
        elif how == "right":
            _place(h, l + W // 2, t, W - W // 2, H)
        elif how == "top":
            _place(h, l, t, W, H // 2)
        elif how == "bottom":
            _place(h, l, t + H // 2, W, H - H // 2)
        if how == "side_by_side" and other is not None:
            _place(other.hwnd, l + W // 2, t, W - W // 2, H)
    else:
        raise ValueError(how)
    return how


HOWS = ["focus", "minimize", "maximize", "restore", "left", "right", "top", "bottom", "side_by_side"]


async def window_arrange(ctx: Ctx, a: dict) -> dict:
    what, how = str(a.get("window") or ""), str(a.get("how") or "")
    if how not in HOWS:
        return {"ok": False, "error": f"не умею так: {how}"}
    w = _find(ctx, what)
    bad = _guard(ctx, w, what)
    if bad:
        return bad
    other = None
    if how == "side_by_side":
        other = _find(ctx, str(a.get("other") or ""))
        bad = _guard(ctx, other, str(a.get("other") or ""))
        if bad:
            return bad
        if other.hwnd == w.hwnd:
            return {"ok": False, "error": "нужно два разных окна"}
    l, t, r, b = w.l, w.t, w.r, w.b
    await ctx.ghost((l + r) / 2, t + 12, "click")
    await ctx.blocking(_arrange, w, how, other)
    await ctx.ghost(0, 0, "hide")
    return {"ok": True, "window": w.title[:80], "how": how, "with": other.title[:80] if other else None}


# ---------------------------------------------------------------- обои: её собственные (рисует сама) и «верни мои»
PREV = DATA / "wallpaper_prev.txt"
SPI_GETDESKWALLPAPER, SPI_SETDESKWALLPAPER = 0x0073, 0x0014


def _get_wallpaper() -> str:
    buf = ctypes.create_unicode_buffer(520)
    user32.SystemParametersInfoW(SPI_GETDESKWALLPAPER, 520, buf, 0)
    return buf.value


def _set_wallpaper(path: str) -> bool:
    return bool(user32.SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, path, 0x01 | 0x02))  # SPIF_UPDATEINIFILE | SPIF_SENDCHANGE


def draw_wallpaper(style: str, text: str, size: tuple[int, int] = (2560, 1440), seed: int | None = None):
    """её обои: synthwave (сетка и солнце), glitch (полосы и шум), stars (ночное небо со спутниками). Возвращает PIL.Image"""
    from PIL import Image, ImageDraw, ImageFont

    rnd = random.Random(seed)
    W, H = size
    img = Image.new("RGB", size, (7, 4, 12))
    d = ImageDraw.Draw(img)
    for y in range(H):  # небо: фиолетовая тьма → малиновое у горизонта
        k = y / H
        d.line([(0, y), (W, y)], fill=(int(7 + 60 * k ** 2), int(4 + 6 * k), int(12 + 40 * k)))
    for _ in range(260 if style == "stars" else 120):  # пиксельные звёзды
        x, y, s = rnd.randrange(W), rnd.randrange(int(H * 0.62)), rnd.choice((2, 2, 3, 4))
        c = rnd.choice(((246, 243, 250), (0, 250, 107), (255, 8, 70), (197, 54, 202)))
        d.rectangle([x, y, x + s, y + s], fill=c)
    horizon = int(H * 0.62)
    if style == "synthwave":
        cx, r = W // 2, int(H * 0.2)
        for i in range(r * 2):  # солнце полосами
            y = horizon - r * 2 + i
            if (i // 14) % 3 == 2 and i > r * 0.7:
                continue
            k = i / (r * 2)
            half = int((r ** 2 - (i - r) ** 2) ** 0.5) if abs(i - r) < r else 0
            d.line([(cx - half, y), (cx + half, y)], fill=(255, int(220 - 200 * k), int(60 + 50 * k)))
    if style in ("synthwave", "glitch"):
        d.rectangle([0, horizon, W, H], fill=(10, 3, 20))
        for i in range(-30, 31):  # сетка в перспективу
            d.line([(W // 2 + i * 40, horizon), (W // 2 + i * 260, H)], fill=(255, 8, 70), width=2)
        y, step = horizon, 6
        while y < H:
            d.line([(0, y), (W, y)], fill=(197, 54, 202), width=2)
            step *= 1.28
            y += int(step)
    if style == "stars":
        for _ in range(3):  # спутники с огоньком
            x, y = rnd.randrange(W), rnd.randrange(int(H * 0.5))
            d.rectangle([x - 6, y, x + 6, y + 6], fill=(216, 208, 224))
            d.rectangle([x - 26, y + 1, x - 10, y + 5], fill=(25, 230, 255))
            d.rectangle([x + 10, y + 1, x + 26, y + 5], fill=(25, 230, 255))
            d.rectangle([x - 1, y - 6, x + 2, y - 3], fill=(255, 8, 70))
    if text:
        try:
            font = ImageFont.truetype("bahnschrift.ttf", int(H * 0.09))
        except OSError:
            font = ImageFont.load_default()
        tw = d.textlength(text, font=font)
        tx, ty = (W - tw) / 2, int(H * 0.72) if style != "stars" else int(H * 0.68)
        for dx, c in ((-6, (0, 250, 107)), (6, (255, 8, 70)), (0, (246, 243, 250))):  # RGB-сдвиг
            d.text((tx + dx, ty), text, font=font, fill=c)
    if style == "glitch" or rnd.random() < 0.5:
        for _ in range(14 if style == "glitch" else 5):  # сдвинутые полосы — «битый кадр»
            y, h = rnd.randrange(H - 40), rnd.randrange(6, 40)
            band = img.crop((0, y, W, y + h))
            img.paste(band, (rnd.randrange(-80, 80), y))
    return img


async def wallpaper_set(ctx: Ctx, a: dict) -> dict:
    style = str(a.get("style") or "")
    style = style if style in ("synthwave", "glitch", "stars") else random.choice(("synthwave", "glitch", "stars"))
    text = re.sub(r"[^\w\s!?.,:-]", "", str(a.get("text") or ""))[:32].strip()

    def run() -> str:
        cur = _get_wallpaper()
        folder = docs_dir() / "Обои"
        if not PREV.exists() and not str(folder) in cur:   # запоминаем ТВОИ обои — один раз, чтобы вернуть
            PREV.write_text(cur, encoding="utf-8")
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"обои_{datetime.datetime.now():%Y%m%d_%H%M%S}.png"   # всегда новый файл
        draw_wallpaper(style, text).save(path)
        if not _set_wallpaper(str(path)):
            raise OSError("Windows не поставил обои")
        return str(path)

    path = await ctx.blocking(run)
    return {"ok": True, "style": style, "file": Path(path).name, "note": "твои прежние обои запомнила — скажи «верни обои»"}


async def wallpaper_restore(ctx: Ctx, a: dict) -> dict:
    if not PREV.exists():
        return {"ok": False, "error": "я обои не меняла — возвращать нечего"}
    prev = PREV.read_text(encoding="utf-8").strip()

    def run() -> bool:
        return _set_wallpaper(prev)

    ok = await ctx.blocking(run)
    if ok:
        PREV.unlink(missing_ok=True)
    return {"ok": ok, "restored": Path(prev).name if prev else "сплошной цвет"}


# ---------------------------------------------------------------- кнопки и поля в программах (UI Automation, мышь не двигается)
def _uia_find(w: Win, name: str, kinds: tuple[str, ...]):
    import uiautomation as auto

    root = auto.ControlFromHandle(w.hwnd)
    if root is None:
        return None
    q = name.strip().lower()
    best = None
    for c, depth in auto.WalkControl(root, maxDepth=14):
        if c.ControlTypeName not in kinds:
            continue
        n = (c.Name or "").strip().lower()
        if not q:
            return c
        if n == q:
            return c
        if q in n and best is None:
            best = c
    return best


def _center(c) -> tuple[float, float]:
    r = c.BoundingRectangle
    return (r.left + r.right) / 2, (r.top + r.bottom) / 2


def _press(w: Win, name: str) -> dict:
    import uiautomation as auto

    with auto.UIAutomationInitializerInThread():
        c = _uia_find(w, name, ("ButtonControl", "MenuItemControl", "HyperlinkControl", "TabItemControl", "CheckBoxControl", "ListItemControl"))
        if c is None:
            return {"ok": False, "error": f"не нашла кнопку «{name}» в «{w.title[:60]}»"}
        label = c.Name or name
        if FORBIDDEN.search(label):
            return {"ok": False, "error": f"«{label}» не нажимаю никогда: удаление, деньги, пароли и защита — только ты сам"}
        if not c.IsEnabled:
            return {"ok": False, "error": f"кнопка «{label}» сейчас неактивна"}
        x, y = _center(c)
        for pat in ("GetInvokePattern", "GetTogglePattern", "GetSelectionItemPattern", "GetExpandCollapsePattern"):
            try:
                p = getattr(c, pat)()
            except Exception:
                p = None
            if p is None:
                continue
            {"GetInvokePattern": lambda: p.Invoke(), "GetTogglePattern": lambda: p.Toggle(), "GetSelectionItemPattern": lambda: p.Select(),
             "GetExpandCollapsePattern": lambda: p.Expand()}[pat]()
            return {"ok": True, "pressed": label, "x": x, "y": y}
        return {"ok": False, "error": f"«{label}» не нажимается без мыши"}


def _type(w: Win, field: str, text: str) -> dict:
    import uiautomation as auto

    with auto.UIAutomationInitializerInThread():
        c = _uia_find(w, field, ("EditControl", "DocumentControl", "ComboBoxControl"))
        if c is None:
            return {"ok": False, "error": f"не нашла поле «{field or 'ввода'}» в «{w.title[:60]}»"}
        try:
            if c.IsPassword:
                return {"ok": False, "error": "это поле пароля — пароли я не ввожу никогда"}
        except Exception:
            pass
        x, y = _center(c)
        try:
            c.GetValuePattern().SetValue(text)
        except Exception as e:
            return {"ok": False, "error": f"в это поле нельзя написать без клавиатуры: {type(e).__name__}"}
        return {"ok": True, "field": c.Name or field or "поле", "x": x, "y": y}


async def ui_press(ctx: Ctx, a: dict) -> dict:
    what = str(a.get("window") or "")
    w = _find(ctx, what)
    bad = _guard(ctx, w, what)
    if bad:
        return bad
    r = await ctx.blocking(_press, w, str(a.get("button") or ""))
    if r.get("ok"):
        await ctx.ghost(r.pop("x"), r.pop("y"), "click")
        await ctx.ghost(0, 0, "hide")
    return r


async def ui_type(ctx: Ctx, a: dict) -> dict:
    what = str(a.get("window") or "")
    text = str(a.get("text") or "")[:2000]
    if re.search(r"\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b", text):
        return {"ok": False, "error": "похоже на номер карты — такое я не ввожу"}
    w = _find(ctx, what)
    bad = _guard(ctx, w, what)
    if bad:
        return bad
    r = await ctx.blocking(_type, w, str(a.get("field") or ""), text)
    if r.get("ok"):
        await ctx.ghost(r.pop("x"), r.pop("y"), "type")
        await ctx.ghost(0, 0, "hide")
    return r


# ---------------------------------------------------------------- безопасные клавиши в активное окно (SendInput)
VK = {"space": 0x20, "enter": 0x0D, "esc": 0x1B, "tab": 0x09, "up": 0x26, "down": 0x28, "left": 0x25, "right": 0x27,
      "pageup": 0x21, "pagedown": 0x22, "home": 0x24, "end": 0x23, "f5": 0x74, "f11": 0x7A,
      "ctrl": 0x11, "shift": 0x10, "alt": 0x12, "plus": 0xBB, "minus": 0xBD, "0": 0x30,
      "c": 0x43, "v": 0x56, "t": 0x54, "f": 0x46, "k": 0x4B, "j": 0x4A, "l": 0x4C, "m": 0x4D}
SAFE_KEYS = {"space", "enter", "esc", "tab", "up", "down", "left", "right", "pageup", "pagedown", "home", "end", "f5", "f11",
             "ctrl+c", "ctrl+v", "ctrl+t", "ctrl+tab", "ctrl+shift+tab", "ctrl+f", "ctrl+plus", "ctrl+minus", "ctrl+0", "alt+tab",
             "k", "j", "l", "m", "f"}   # k/j/l/m/f — плеер YouTube: пауза, назад, вперёд, звук, на весь экран
TERMINALS = re.compile(r"^(cmd|powershell|pwsh|windowsterminal|wt|conhost|mintty|alacritty|wezterm-gui)\.exe$", re.I)


def norm_keys(keys: str) -> str:
    k = re.sub(r"\s+", "", keys.lower()).replace("control", "ctrl").replace("escape", "esc").replace("return", "enter").replace("ctrl++", "ctrl+plus")
    return k


def _send_keys(combo: str) -> None:
    parts = combo.split("+")
    vks = [VK[p] for p in parts]
    for v in vks:
        user32.keybd_event(v, 0, 0, 0)
    for v in reversed(vks):
        user32.keybd_event(v, 0, 2, 0)


async def keys_press(ctx: Ctx, a: dict) -> dict:
    combo = norm_keys(str(a.get("keys") or ""))
    if combo not in SAFE_KEYS:
        return {"ok": False, "error": f"«{combo}» не нажимаю: можно только {', '.join(sorted(SAFE_KEYS))}"}
    w = foreground()
    if w is None or MINE.match(w.exe):
        return {"ok": False, "error": "нет активного окна"}
    if is_private(w, _blacklist(ctx)):
        return {"ok": False, "error": "это личное окно — не нажимаю"}
    if combo == "ctrl+c" and TERMINALS.match(w.exe):
        return {"ok": False, "error": "в консоли Ctrl+C прерывает программу — не нажимаю"}
    await ctx.blocking(_send_keys, combo)
    return {"ok": True, "pressed": combo, "window": w.title[:80]}


def _detail_window(a: dict) -> str:
    return f"окно: {a.get('window') or 'активное'}"


TOOLS = [
    Tool("window_arrange", "windows", "Разложить окна",
         "Окна программ носителя: focus — переключиться, minimize — свернуть, maximize — развернуть, restore — вернуть размер, "
         "left/right/top/bottom — на половину экрана, side_by_side — два окна рядом (window слева, other справа). "
         "window — часть заголовка или имя программы («chrome», «Блокнот»), пусто — активное окно.",
         {"window": {"type": "string"}, "how": {"type": "string", "enum": HOWS}, "other": {"type": "string"}}, window_arrange, ["how"],
         detail=lambda a: f"{a.get('window') or 'активное окно'} → {a.get('how')}"),
    Tool("wallpaper_set", "desktop", "Поставить мои обои",
         "Нарисовать обои в своём стиле и поставить на рабочий стол: style — synthwave (сетка и солнце), glitch (битый кадр), "
         "stars (ночное небо со спутниками), пусто — на выбор; text — короткая надпись (не обязательно). Прежние обои носителя запоминаются.",
         {"style": {"type": "string", "enum": ["synthwave", "glitch", "stars"]}, "text": {"type": "string"}}, wallpaper_set,
         detail=lambda a: f"стиль: {a.get('style') or 'на мой вкус'}{', надпись: ' + str(a.get('text')) if a.get('text') else ''}"),
    Tool("wallpaper_restore", "desktop", "Вернуть твои обои", "Вернуть обои носителя, которые были до её обоев («верни мои обои»).",
         {}, wallpaper_restore),
    Tool("ui_press", "control", "Нажать кнопку в программе",
         "Нажать кнопку, пункт меню, вкладку или галочку в окне программы носителя — без движения мыши (UI Automation). "
         "window — часть заголовка или имя программы, пусто — активное окно; button — надпись на кнопке. "
         "Кнопки удаления, оплаты, паролей, сброса и защиты не нажимаются никогда.",
         {"window": {"type": "string"}, "button": {"type": "string"}}, ui_press, ["button"],
         detail=lambda a: f"«{a.get('button')}» в окне {a.get('window') or 'активном'}"),
    Tool("ui_type", "control", "Написать в поле программы",
         "Вписать текст в поле ввода программы носителя (заменяет содержимое поля) — без клавиатуры. window — окно, field — подпись поля "
         "(пусто — первое поле), text — что написать. В поля паролей не пишет.",
         {"window": {"type": "string"}, "field": {"type": "string"}, "text": {"type": "string"}}, ui_type, ["text"],
         detail=lambda a: f"«{str(a.get('text'))[:80]}» → {a.get('field') or 'поле'} в окне {a.get('window') or 'активном'}"),
    Tool("keys_press", "control", "Нажать клавиши",
         "Нажать безопасное сочетание в активном окне носителя: space, enter, esc, tab, стрелки, pageup/pagedown, home/end, f5, f11, "
         "ctrl+c, ctrl+v, ctrl+t, ctrl+tab, ctrl+f, ctrl+plus/minus/0, alt+tab; k/j/l/m/f — плеер YouTube. Другие не нажимаются.",
         {"keys": {"type": "string"}}, keys_press, ["keys"], detail=lambda a: f"клавиши: {a.get('keys')}"),
]
