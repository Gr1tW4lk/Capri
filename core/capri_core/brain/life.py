"""Жизнь без носителя (ТЗ 3.5): когда его нет — она сама находит себе дело, а потом рассказывает («пока тебя не было, я…»).
И «сон»: разбирает прошедшие разговоры в долгую память и дневник.

Режимы самостоятельности (настройки, трей):
  0 — сон: только отвечает, когда позовёшь;   1 — тихая: гуляет, сама ничего не открывает;
  2 — живая (по умолчанию): пока тебя нет, занимается своими делами в своём браузере и Word;
  3 — хаос: то же, и ещё изредка шалит при тебе (включит трек в своём браузере, оставит записку) — когда ты не занят.
В режимах 0–2 свои дела на ПК — только пока носителя нет за компьютером: открывать окна поверх его работы она сама не станет."""
from __future__ import annotations

import asyncio
import os
import time
from typing import Awaitable, Callable

from ..config import api_key

FIRST = float(os.getenv("CAPRI_LIFE_FIRST", "240"))    # сколько его должно не быть до первого дела, с
GAP = float(os.getenv("CAPRI_LIFE_GAP", "480"))        # пауза между делами, с
PER_ABSENCE = 5                                         # дел за одну отлучку
PER_DAY = 30
SLEEP_AFTER = float(os.getenv("CAPRI_LIFE_SLEEP", "180"))   # его нет столько — можно «поспать» (разобрать день)
PRANK_GAP = float(os.getenv("CAPRI_LIFE_PRANK", "1200"))    # «хаос»: пауза между шалостями при нём, с


class Life:
    def __init__(self, settings: dict, talk, memory, send: Callable[[dict], Awaitable[None]], log: Callable[..., None]) -> None:
        self.s = settings
        self.talk = talk
        self.memory = memory
        self.send = send
        self.log = log
        self.away_since = 0.0
        self.last_hobby = -1e9   # «давно»: часы идут от включения ПК, после перезагрузки они маленькие
        self.done_now = 0          # дел за текущую отлучку
        self.day = ""
        self.done_today = 0
        self.last_sleep = -1e9
        self.started = time.monotonic()
        self.last_prank = self.started   # первая шалость — не сразу после запуска

    def setting(self) -> int:
        """режим из настроек, 0–3"""
        try:
            m = int(self.s.get("autonomy_mode", 2))
        except (TypeError, ValueError):
            m = 2
        return max(0, min(3, m))

    def mode(self) -> int:
        m = self.setting()
        if self.talk.ctx.get("autonomy") == "quiet":   # лицо уже в тихом режиме (СТОП), а настройка ещё не дошла
            m = min(m, 1)
        return m

    def _occupied(self) -> bool:
        """мышь он не трогает, но компьютер занят: идёт фильм или музыка, созвон, игра или презентация на весь экран.
        Открывать своё окно со своим роликом поверх этого она не станет."""
        if self.talk.ctx.get("sound") or self.talk.ctx.get("music"):
            return True
        eyes = self.talk.eyes
        if eyes is None:
            return False
        track = getattr(eyes, "track", None)
        return bool(eyes.call or (track is not None and track.playing) or eyes.attention() != "away")

    def remembering(self) -> bool:
        a = self.talk.actions
        return self.memory is not None and (a is None or a.mode("memory") != "deny")

    async def run(self) -> None:
        while True:
            await asyncio.sleep(2.5)
            try:
                await self._tick()
            except Exception as e:  # её досуг не должен ронять мозг
                self.log("жизнь:", type(e).__name__, e)

    async def _tick(self) -> None:
        now = time.monotonic()
        ctx = self.talk.ctx
        if not ctx:
            return
        away = ctx.get("state") == "away"
        if away and not self.away_since:
            self.away_since = now
            self.done_now = 0
        if not away:
            self.away_since = 0.0
        day = time.strftime("%Y-%m-%d")
        if day != self.day:
            self.day, self.done_today = day, 0
        if self.talk.busy() or ctx.get("busy") and not away:
            return
        gone = now - self.away_since if self.away_since else 0.0

        # «сон»: разобрать накопившиеся разговоры — когда его нет или при запуске остались вчерашние
        if self.remembering() and now - self.last_sleep > 600:
            pend = self.memory.pending(200)
            old = bool(pend) and time.time() - pend[0]["ts"] > 6 * 3600
            if len(pend) >= 4 and (gone > SLEEP_AFTER or (old and now - self.started > 60) or len(pend) >= 60):
                self.last_sleep = now
                await self.talk.consolidate()
                return

        # «хаос»: он за компьютером и ничем не занят — редкая безобидная шалость вслух
        if self.mode() == 3 and not away and now - self.last_prank > PRANK_GAP and self.done_today < PER_DAY:
            eyes = self.talk.eyes
            free = ctx.get("state") in ("mousing", "reading") and (eyes is None or eyes.attention() == "free")
            if free:
                self.last_prank = now
                self.done_today += 1
                await self.talk.prank()
                return

        # своё дело — только в «живом» режиме и только пока его нет
        if self.mode() < 2 or not self.remembering() or gone < FIRST:
            return
        if now - self.last_hobby < GAP or self.done_now >= PER_ABSENCE or self.done_today >= PER_DAY:
            return
        if self._occupied():
            return
        self.last_hobby = now
        self.done_now += 1
        self.done_today += 1
        before = len(self.memory.journal_untold())
        await self.talk.free_time(gone / 60)
        n = len(self.memory.journal_untold())
        if n > before:
            await self.send({"t": "news", "n": n})   # лицо знает: ей есть что рассказать, когда он вернётся
