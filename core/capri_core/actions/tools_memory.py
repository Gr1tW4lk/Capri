"""Память как инструменты: запомнить, забыть, записать в свой журнал, что делала.
Запоминает только то, что стоит помнить долго. Секреты (пароли, номера карт, коды) не записывает никогда — отсекается здесь, в коде."""
from __future__ import annotations

import re

from .registry import Ctx, Tool

SECRET = re.compile(r"парол|password|пин-?код|\bpin\b|\bcvv\b|\bcvc\b|номер карт|код из смс|\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b|\b\d{3}-?\d{2}-?\d{4}\b", re.I)


def _mem(ctx: Ctx):
    return ctx.actions.state.get("memory")


async def memory_remember(ctx: Ctx, a: dict) -> dict:
    m = _mem(ctx)
    text = str(a["text"])
    if m is None:
        return {"ok": False, "error": "память выключена"}
    if SECRET.search(text):
        return {"ok": False, "error": "секреты (пароли, карты, коды) я не запоминаю — так безопаснее"}
    # по одному факту на запись: «забудь про чай» не должно стирать заодно имя
    parts = [p.strip() for p in re.split(r"(?<=[.!?;])\s+", text) if len(p.strip()) >= 6][:6] or [text]
    for part in parts:
        m.remember(part, str(a.get("kind") or "user"), "said", 2.0)
    return {"remembered": parts}


async def memory_forget(ctx: Ctx, a: dict) -> dict:
    m = _mem(ctx)
    if m is None:
        return {"ok": False, "error": "память выключена"}
    gone = m.forget_like(str(a["text"]))
    return {"forgot": gone} if gone else {"ok": False, "error": "ничего похожего не помню"}


async def journal_note(ctx: Ctx, a: dict) -> dict:
    m = _mem(ctx)
    if m is None:
        return {"ok": False, "error": "память выключена"}
    m.journal_add(str(a["text"]))
    return {"noted": True}


TOOLS = [
    Tool("memory_remember", "memory", "Запомнить",
         "Запомнить надолго что-то важное: о носителе (имя, вкусы, привычки, планы, важные даты) или своё мнение. Вызывай, когда он сам рассказал "
         "о себе что-то долговечное или попросил запомнить. Коротко, одной фразой: «Его зовут…», «Он любит…» — один факт на вызов. Мелочи и секреты не запоминай.",
         {"text": {"type": "string"}, "kind": {"type": "string", "enum": ["user", "opinion", "event"], "description": "user — о нём, opinion — твоё мнение, event — событие"}},
         memory_remember, ["text"], detail=lambda a: str(a.get("text", ""))[:120]),
    Tool("memory_forget", "memory", "Забыть",
         "Забыть то, что помнишь, если носитель попросил («забудь, что…»).", {"text": {"type": "string", "description": "что забыть"}},
         memory_forget, ["text"], detail=lambda a: str(a.get("text", ""))[:120]),
    Tool("journal_note", "memory", "Записать в свой журнал",
         "Записать одной-двумя фразами от первого лица, чем ты сама занималась и что об этом думаешь. По этим записям ты потом расскажешь носителю, "
         "что делала, пока его не было.", {"text": {"type": "string"}}, journal_note, ["text"]),
]
