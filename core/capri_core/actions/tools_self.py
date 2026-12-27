"""Она сама на экране: пересесть в другой угол (в игре она сидит плашкой «на связи»), подойти, станцевать, присесть на корты,
включить и снять режим фокуса (помодоро). Это её собственный слой — чужих окон не касается, поэтому разрешения не спрашивает."""
from __future__ import annotations

from .registry import Ctx, Tool

CORNERS = ["next", "tl", "tr", "bl", "br", "left", "right", "up", "down", "hide", "show"]
DO = {"come": "come", "dance": "dance", "squat": "scene:gopnik", "focus": "focus", "focus_off": "focus:off", "vibe": "vibe"}


async def face_corner(ctx: Ctx, a: dict) -> dict:
    to = str(a.get("to") or "next")
    to = to if to in CORNERS else "next"
    await ctx.actions.send({"t": "corner", "to": to})
    return {"moved": to}


async def face_do(ctx: Ctx, a: dict) -> dict:
    what = str(a.get("what") or "")
    if what not in DO:
        return {"ok": False, "error": "так я не умею"}
    cmd = DO[what]
    if what == "focus":
        try:
            mins = int(min(120, max(5, round(float(a.get("minutes") or 25)))))
        except (TypeError, ValueError):
            mins = 25
        cmd = f"focus:{mins}"
    await ctx.actions.send({"t": "cmd", "cmd": cmd})
    return {"done": what}


TOOLS = [
    Tool("face_corner", "self", "Пересесть в другой угол",
         "В игре на весь экран ты сидишь небольшой плашкой «на связи» в углу. Носитель говорит, что ты загораживаешь или мешаешь, просит "
         "пересесть, спрятаться или вернуться — вызови это. next — следующий угол; tl/tr/bl/br — конкретный (t — верх, b — низ, l — лево, r — право); "
         "left/right/up/down — сдвинуться в сторону; hide — спрятаться совсем; show — вернуться.",
         {"to": {"type": "string", "enum": CORNERS}}, face_corner, ["to"]),
    Tool("face_do", "self", "Подойти, станцевать, присесть, режим фокуса",
         "Сделать что-то самой на экране: come — подбежать к курсору носителя («иди сюда»); dance — станцевать; squat — крупно присесть на корты; "
         "focus — режим фокуса (помодоро): таймер работы (minutes, по умолчанию 25), потом перерыв 5 минут; ты охраняешь его время и "
         "гонишь с ютуба и игр; focus_off — снять режим фокуса; vibe — вайб-момент: включить музыку и станцевать (носитель что-то закончил, праздник).",
         {"what": {"type": "string", "enum": list(DO)}, "minutes": {"type": "number"}}, face_do, ["what"]),
]
