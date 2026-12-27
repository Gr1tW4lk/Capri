"""Сколько потрачено сегодня (ТЗ 3.8–3.9): копится между перезапусками в %APPDATA%\\Capri\\spend.json, в полночь обнуляется.
Дневной лимит (настройки → Мозг): дошли — основной мозг отключается до завтра, она переходит в бесплатный режим."""
from __future__ import annotations

import json
import time

from ..config import DATA

FILE = DATA / "spend.json"


def _day() -> str:
    return time.strftime("%Y-%m-%d")


class Spend:
    def __init__(self) -> None:
        self.day = _day()
        self.spent = 0.0
        self.history: dict[str, float] = {}
        try:
            d = json.loads(FILE.read_text(encoding="utf-8"))
            self.history = {str(k): float(v) for k, v in (d.get("history") or {}).items()}
            if d.get("day") == self.day:
                self.spent = float(d.get("spent") or 0)
        except Exception:
            pass

    @property
    def today(self) -> float:
        self._roll()
        return self.spent

    def add(self, delta: float) -> None:
        if delta <= 0:
            return
        self._roll()
        self.spent += delta
        self._save()

    def _roll(self) -> bool:
        """наступил новый день — вчерашнее в историю (последние 30 дней), сегодня с нуля"""
        d = _day()
        if d == self.day:
            return False
        if self.spent:
            self.history[self.day] = round(self.spent, 5)
            self.history = dict(sorted(self.history.items())[-30:])
        self.day, self.spent = d, 0.0
        self._save()
        return True

    def _save(self) -> None:
        try:
            FILE.write_text(json.dumps({"day": self.day, "spent": round(self.spent, 6), "history": self.history}), encoding="utf-8")
        except Exception:
            pass
