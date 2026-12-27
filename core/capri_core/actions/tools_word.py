"""Word через COM: новый документ, печать по буквам (видно на экране), сохранение в «Документы\\Капри».
Чужие документы не трогает: работает только со своим, который сама создала в этой просьбе/сеансе."""
from __future__ import annotations

import ctypes
import random
import time
from ctypes import wintypes

from .registry import Ctx, Stopped, Tool
from .tools_apps import docs_dir, safe_name, unique

user32 = ctypes.windll.user32
WD_HEADING1, WD_NORMAL, WD_DOCX = -2, -1, 16


def _com():
    import pythoncom
    import win32com.client

    return pythoncom, win32com.client


def _app(client):
    """уже открытый Word носителя (его документы остаются как есть) или новый"""
    try:
        return client.GetActiveObject("Word.Application")
    except Exception:
        return client.Dispatch("Word.Application")


def _caret(win, rng) -> tuple[int, int] | None:
    """где на экране курсор ввода (физические пиксели)"""
    try:
        l, t, w, h = win.GetPoint(0, 0, 0, 0, rng)[-4:]
        return int(l), int(t + h / 2)
    except Exception:
        try:
            rc = wintypes.RECT()
            user32.GetWindowRect(int(win.Hwnd), ctypes.byref(rc))
            return (rc.left + rc.right) // 2, rc.top + (rc.bottom - rc.top) // 3
        except Exception:
            return None


def _write(text: str, title: str, ctx: Ctx) -> dict:
    pythoncom, client = _com()
    pythoncom.CoInitialize()
    try:
        app = _app(client)
        app.Visible = True
        doc = app.Documents.Add()
        ctx.actions.state["word_doc"] = doc.Name
        try:
            app.Activate()
        except Exception:
            pass
        win = app.ActiveWindow
        sel = app.Selection
        if title:
            try:
                sel.Style = doc.Styles(WD_HEADING1)
            except Exception:
                pass
            for ch in title[:120]:
                if ctx.cancel.is_set():
                    raise Stopped()
                sel.TypeText(ch)
                time.sleep(0.03)
            sel.TypeParagraph()
            try:
                sel.Style = doc.Styles(WD_NORMAL)
            except Exception:
                pass
        n = 0
        for ch in text.replace("\r\n", "\n"):
            if ctx.cancel.is_set():
                raise Stopped()
            if ch == "\n":
                sel.TypeParagraph()
            else:
                sel.TypeText(ch)
            n += 1
            if n % 5 == 1:
                p = _caret(win, sel.Range)
                if p:
                    ctx.ghost_threadsafe(p[0], p[1], "type")
            # человеческий ритм: пауза на знаках и между строк
            time.sleep(0.12 if ch == "\n" else 0.07 if ch in ".!?…,;:" else 0.018 + random.random() * 0.022)
        return {"typed": n, "document": doc.Name, "hint": "документ открыт и не сохранён; сохранить — word_save"}
    finally:
        pythoncom.CoUninitialize()


def _save(name: str, ctx: Ctx) -> dict:
    mine = ctx.actions.state.get("word_doc")
    if not mine:
        return {"ok": False, "error": "я ещё ничего не писала в Word в этот раз — сохранять нечего"}
    pythoncom, client = _com()
    pythoncom.CoInitialize()
    try:
        app = client.GetActiveObject("Word.Application")
        doc = next((d for d in app.Documents if d.Name == mine), None)
        if doc is None:
            return {"ok": False, "error": "мой документ уже закрыт"}
        path = unique(docs_dir() / safe_name(name, "текст Капри", (".docx",)))
        doc.SaveAs2(str(path), WD_DOCX)
        ctx.actions.state["word_doc"] = doc.Name
        return {"saved": str(path)}
    finally:
        pythoncom.CoUninitialize()


async def word_write(ctx: Ctx, a: dict) -> dict:
    return await ctx.blocking(_write, str(a["text"])[:6000], str(a.get("title") or ""), ctx)


async def word_save(ctx: Ctx, a: dict) -> dict:
    return await ctx.blocking(_save, str(a.get("name") or ""), ctx)


TOOLS = [
    Tool("word_write", "office", "Написать в Word",
         "Открыть новый документ Word и напечатать в нём текст по буквам — носитель видит, как ты пишешь. Для стиха, письма, дневника, рассказа. "
         "Текст сочини сама целиком и передай в text; необязательный заголовок — в title.",
         {"text": {"type": "string", "description": "весь текст, с переносами строк"}, "title": {"type": "string", "description": "заголовок (необязательно)"}},
         word_write, ["text"], detail=lambda a: (str(a.get("title") or "") + " " + str(a.get("text", "")))[:120]),
    Tool("word_save", "files", "Сохранить документ Word",
         "Сохранить документ, который ты только что написала в Word, в папку «Документы\\Капри». Чужие файлы не затираются.",
         {"name": {"type": "string", "description": "имя файла без пути"}}, word_save, [], detail=lambda a: f"файл: {a.get('name', 'текст Капри')}.docx"),
]
