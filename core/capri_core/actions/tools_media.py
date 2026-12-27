"""Музыка и громкость: кнопки проигрывателя через Windows (SMTC) и системная громкость (как клавиши на клавиатуре)."""
from __future__ import annotations

import asyncio
import ctypes

from .registry import Ctx, Tool

VK = {"up": 0xAF, "down": 0xAE, "mute": 0xAD}


async def media_control(ctx: Ctx, a: dict) -> dict:
    action = str(a.get("action", "play_pause"))
    try:
        from winrt.windows.media.control import GlobalSystemMediaTransportControlsSessionManager as M

        m = await M.request_async()
        cur = m.get_current_session()
    except Exception as e:
        return {"ok": False, "error": f"не достучалась до проигрывателя: {type(e).__name__}"}
    if not cur:
        return {"ok": False, "error": "сейчас ничего не играет"}
    if action == "next":
        ok = await cur.try_skip_next_async()
    elif action in ("prev", "previous"):
        ok = await cur.try_skip_previous_async()
    elif action == "pause":
        ok = await cur.try_pause_async()
    elif action == "play":
        ok = await cur.try_play_async()
    else:
        ok = await cur.try_toggle_play_pause_async()
    return {"done": action} if ok else {"ok": False, "error": "проигрыватель не послушался"}


async def volume_change(ctx: Ctx, a: dict) -> dict:
    d = str(a.get("direction", "up"))
    if d not in VK:
        return {"ok": False, "error": "громче, тише или выключить звук?"}
    steps = 1 if d == "mute" else max(1, min(25, int(a.get("steps") or 5)))  # шаг — 2 %
    for _ in range(steps):
        ctx.check()
        ctypes.windll.user32.keybd_event(VK[d], 0, 0, 0)
        ctypes.windll.user32.keybd_event(VK[d], 0, 2, 0)
        await asyncio.sleep(0.02)
    return {"volume": d, "steps": steps}


TOOLS = [
    Tool("media_control", "media", "Управлять музыкой",
         "Кнопки проигрывателя того, что сейчас играет в системе: пауза/продолжить, следующий, предыдущий трек.",
         {"action": {"type": "string", "enum": ["play_pause", "next", "prev", "pause", "play"]}}, media_control, ["action"],
         detail=lambda a: str(a.get("action", ""))),
    Tool("volume_change", "media", "Изменить громкость",
         "Сделать звук системы громче или тише (шаг — 2 %) или выключить/включить звук.",
         {"direction": {"type": "string", "enum": ["up", "down", "mute"]}, "steps": {"type": "integer", "description": "сколько шагов по 2 %, по умолчанию 5"}},
         volume_change, ["direction"], detail=lambda a: f"{a.get('direction')} ×{a.get('steps', 5)}"),
]
