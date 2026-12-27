"""Инструменты: запуск программ, Блокнот, файлы в «Документы\\Капри», напоминания.
Запуск — только ярлыки из меню «Пуск» и встроенные программы Windows: ни произвольных путей, ни команд, ни консолей.
Файлы — только создавать новые в своей папке: не затирает и не удаляет ничего (и не умеет)."""
from __future__ import annotations

import asyncio
import ctypes
import difflib
import os
import re
import subprocess
import time
from ctypes import wintypes
from pathlib import Path

from ..vision import screen
from .registry import Ctx, Stopped, Tool

user32 = ctypes.windll.user32
user32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPCWSTR]
user32.FindWindowExW.restype = wintypes.HWND
user32.FindWindowExW.argtypes = [wintypes.HWND, wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR]

# встроенное: как носитель может назвать → что запустить (через ShellExecute, без командной строки)
BUILTIN = {
    "блокнот": "notepad.exe", "notepad": "notepad.exe",
    "калькулятор": "calc.exe", "calculator": "calc.exe", "calc": "calc.exe",
    "paint": "mspaint.exe", "пейнт": "mspaint.exe", "паинт": "mspaint.exe", "рисовалка": "mspaint.exe",
    "проводник": "explorer.exe", "explorer": "explorer.exe",
    "ножницы": "SnippingTool.exe",
    "word": "winword", "ворд": "winword", "excel": "excel", "эксель": "excel", "powerpoint": "powerpnt", "поверпоинт": "powerpnt",
}
# не запускает никогда: консоли, реестр, системные оснастки, удаляторы
BLOCK = re.compile(r"cmd|powershell|pwsh|terminal|терминал|командн|консол|bash|wsl|regedit|реестр|mmc\b|gpedit|msconfig|uninstall|удал|деинстал|"
                   r"diskpart|format|defender|брандмауэр|firewall|антивирус|script|\.bat|\.ps1|\.vbs|wscript|cscript|mshta|rundll", re.I)


def docs_dir() -> Path:
    """её папка: Документы\\Капри (для проверок — CAPRI_DOCS)"""
    p = Path(os.getenv("CAPRI_DOCS") or (Path.home() / "Documents" / "Капри"))
    p.mkdir(parents=True, exist_ok=True)
    return p


def unique(path: Path) -> Path:
    """никогда не затираем: если имя занято — добавляем номер"""
    if not path.exists():
        return path
    for i in range(2, 1000):
        q = path.with_name(f"{path.stem} ({i}){path.suffix}")
        if not q.exists():
            return q
    raise FileExistsError(str(path))


def safe_name(name: str, default: str, exts: tuple[str, ...]) -> str:
    name = re.sub(r'[\\/:*?"<>|\r\n\t]+', " ", str(name or "")).strip(" .")[:60] or default
    stem, ext = os.path.splitext(name)
    return (stem or default) + (ext.lower() if ext.lower() in exts else exts[0])


def _start_menu() -> dict[str, str]:
    out: dict[str, str] = {}
    for base in (os.path.join(os.getenv("ProgramData", ""), r"Microsoft\Windows\Start Menu\Programs"),
                 os.path.join(os.getenv("APPDATA", ""), r"Microsoft\Windows\Start Menu\Programs")):
        for root, _dirs, files in os.walk(base):
            for f in files:
                if f.lower().endswith(".lnk"):
                    out.setdefault(f[:-4].lower(), os.path.join(root, f))
    return out


def _lnk_target(path: str) -> str:
    try:
        import pythoncom
        import win32com.client

        pythoncom.CoInitialize()
        try:
            return str(win32com.client.Dispatch("WScript.Shell").CreateShortcut(path).TargetPath or "")
        finally:
            pythoncom.CoUninitialize()
    except Exception:
        return ""


def resolve_app(name: str) -> tuple[str, str] | None:
    """(что запускать, как назвать) или None. Только встроенное и ярлыки «Пуска», без опасного."""
    q = re.sub(r"\s+", " ", str(name).lower().strip())
    if not q or BLOCK.search(q):
        return None
    if q in BUILTIN:
        return BUILTIN[q], q
    menu = _start_menu()
    hit = None
    if q in menu:
        hit = q
    else:
        subs = [k for k in menu if q in k]
        if subs:
            hit = min(subs, key=len)
        else:
            close = difflib.get_close_matches(q, list(menu), n=1, cutoff=0.72)
            hit = close[0] if close else None
    if not hit or BLOCK.search(hit):
        return None
    target = _lnk_target(menu[hit])
    if BLOCK.search(os.path.basename(target)):
        return None
    return menu[hit], hit


async def _ghost_to_front(ctx: Ctx, kind: str = "click", wait: float = 1.2) -> None:
    await asyncio.sleep(wait)
    w = screen.foreground()
    if w and w.area > 0:
        await ctx.ghost((w.l + w.r) / 2, w.t + min(120, (w.b - w.t) / 3), kind)


async def app_launch(ctx: Ctx, a: dict) -> dict:
    found = await ctx.blocking(resolve_app, a["name"])
    if not found:
        return {"ok": False, "error": "не нашла такую программу среди установленных (или её нельзя запускать: консоли и системные штуки — не для меня)"}
    what, shown = found
    ctx.check()
    os.startfile(what)  # ShellExecute: без командной строки
    await _ghost_to_front(ctx)
    return {"launched": shown}


# ---------------------------------------------------------------- Блокнот: печатает по буквам, клавиатуру носителя не трогает
def _notepad_edit(pid: int, timeout: float = 6.0) -> int:
    end = time.time() + timeout
    while time.time() < end:
        for w in screen.windows():
            p = wintypes.DWORD()
            user32.GetWindowThreadProcessId(w.hwnd, ctypes.byref(p))
            if p.value == pid and w.cls == "Notepad":
                for cls in ("Edit", "RichEditD2DPT"):
                    e = user32.FindWindowExW(w.hwnd, None, cls, None)
                    if e:
                        return int(e)
        time.sleep(0.15)
    return 0


def _type_notepad(text: str, ctx: Ctx) -> dict:
    proc = subprocess.Popen(["notepad.exe"])
    edit = _notepad_edit(proc.pid)
    if not edit:
        return {"ok": False, "error": "Блокнот не открылся"}
    ctx.actions.state["notepad_pid"] = proc.pid
    rc = wintypes.RECT()
    n = 0
    for ch in text.replace("\r\n", "\n"):
        if ctx.cancel.is_set():
            raise Stopped()
        user32.SendMessageW(edit, 0x00C2, 1, "\r\n" if ch == "\n" else ch)  # EM_REPLACESEL — вставка в окно, не «нажатия клавиш»
        n += 1
        if n % 6 == 1:
            user32.GetWindowRect(edit, ctypes.byref(rc))
            ctx.ghost_threadsafe(rc.left + 60 + (n * 7) % max(80, (rc.right - rc.left) // 2), rc.top + 40 + min(rc.bottom - rc.top - 80, (n // 60) * 18), "type")
        time.sleep(0.05 if ch in ".!?…\n" else 0.016)
    return {"typed": n}


async def notepad_write(ctx: Ctx, a: dict) -> dict:
    return await ctx.blocking(_type_notepad, str(a["text"])[:4000], ctx)


async def file_create(ctx: Ctx, a: dict) -> dict:
    text = str(a["text"])[:20000]
    path = unique(docs_dir() / safe_name(a.get("name", ""), "записка", (".txt", ".md")))
    path.write_text(text, encoding="utf-8")
    return {"file": str(path)}


async def timer_set(ctx: Ctx, a: dict) -> dict:
    try:
        minutes = max(0.05, min(600.0, float(a["minutes"])))
    except (TypeError, ValueError):
        return {"ok": False, "error": "сколько минут?"}
    text = str(a.get("text") or "время вышло")[:200]

    async def later() -> None:
        await asyncio.sleep(minutes * 60)
        if ctx.actions.say:
            ctx.actions.say(text)

    t = asyncio.create_task(later())
    ctx.actions.state.setdefault("timers", []).append(t)
    return {"in_minutes": minutes, "text": text}


TOOLS = [
    Tool("app_launch", "apps", "Открыть программу",
         "Открыть установленную программу по названию (как в меню «Пуск»): «блокнот», «калькулятор», «word», «steam»… Консоли и системные оснастки не открываются.",
         {"name": {"type": "string", "description": "название программы"}}, app_launch, ["name"], detail=lambda a: f"программа: {a.get('name', '')}"),
    Tool("notepad_write", "office", "Написать в Блокноте",
         "Открыть Блокнот и напечатать в нём текст по буквам. Для короткой записки, списка, послания носителю. Текст сочини сама целиком.",
         {"text": {"type": "string", "description": "что напечатать (с переносами строк)"}}, notepad_write, ["text"], detail=lambda a: str(a.get("text", ""))[:120]),
    Tool("file_create", "files", "Создать файл в «Документы\\Капри»",
         "Создать новый текстовый файл в своей папке «Документы\\Капри». Существующие файлы не затираются.",
         {"name": {"type": "string", "description": "имя файла, например «список покупок.txt»"}, "text": {"type": "string"}}, file_create, ["text"],
         detail=lambda a: f"файл: {a.get('name', 'записка.txt')}"),
    Tool("timer_set", "media", "Поставить напоминание",
         "Поставить таймер: через сколько-то минут ты сама напомнишь носителю вслух. Работает, пока приложение запущено.",
         {"minutes": {"type": "number"}, "text": {"type": "string", "description": "о чём напомнить"}}, timer_set, ["minutes"],
         detail=lambda a: f"через {a.get('minutes')} мин: {a.get('text', '')}"),
]
