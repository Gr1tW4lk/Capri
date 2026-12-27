"""Бесплатные нейросети для бесплатного режима: модели OpenRouter с ценой 0 (нужен только бесплатный ключ, без денег на счёте).
Каталог бесплатных моделей меняется каждый месяц, поэтому список не зашит: берём его с /models, оставляем годные для живого
разговора по-русски и сортируем. Модель не ответила (лимит, убрали, запрещена настройками аккаунта) — на время откладываем
и пробуем следующую. Все отказали или нет интернета — она отвечает по скрипту (brain/script.py)."""
from __future__ import annotations

import json
import math
import re
import time

import httpx

from ..config import DATA

CACHE = DATA / "free_models.json"
REFRESH_SEC = 12 * 3600
# если каталог получить не удалось: что обычно бывает бесплатным (первое живое и сработает)
SEED = ["google/gemma-4-31b-it:free", "meta-llama/llama-3.3-70b-instruct:free", "deepseek/deepseek-chat-v3.1:free",
        "qwen/qwen3-235b-a22b:free", "mistralai/mistral-small-3.2-24b-instruct:free", "openai/gpt-oss-120b:free"]
# семейства по тому, как они говорят по-русски и держат роль (больше — лучше)
# (проверено 12.11.2026: Nemotron 3.5 отвечает по-русски в её формате за ~2 с; Gemma 4 хороша, но часто перегружена)
FAMILY = [("gemini", 9), ("nemotron-3.5-super", 9), ("gemma-4-31b", 8), ("nemotron-3.5", 8), ("gpt-oss-120b", 8), ("llama-4", 8), ("llama-3.3-70b", 8),
          ("grok", 7), ("deepseek", 7), ("kimi", 7), ("glm", 7), ("qwen3", 7), ("gemma-4", 7), ("minimax", 6), ("qwen", 6), ("mistral", 6),
          ("gemma-3-27b", 6), ("nemotron", 5), ("gpt-oss", 5), ("gemma", 4), ("llama", 4), ("hermes", 4)]
SMALL = re.compile(r"(?<![\d.])(1|1\.5|2|3|4|7|8|9|12)b\b|nano|tiny|mini\b|small|lite|e2b|e4b|3n")
UNFIT = re.compile(r"think|reason|\br1\b|research|coder|code|devstral|guard|embed|rerank|tts|whisper|image|ocr|vision-only|router")


def score(m: dict) -> float:
    mid = str(m.get("id", "")).lower()
    fam = next((w for k, w in FAMILY if k in mid), 3)
    ctx = float(m.get("context_length") or 8000)
    return fam * 10 - (25 if SMALL.search(mid) else 0) - (45 if UNFIT.search(mid) else 0) + min(4.0, math.log2(max(ctx, 8000) / 8000))


def usable(m: dict) -> bool:
    """бесплатная текстовая модель с нормальным контекстом"""
    p = m.get("pricing") or {}
    try:
        free = float(p.get("prompt") or 0) == 0 and float(p.get("completion") or 0) == 0
    except (TypeError, ValueError):
        free = False
    arch = m.get("architecture") or {}
    out = arch.get("output_modalities") or ["text"]
    mid = str(m.get("id", ""))
    # «:free» — именно бесплатные чат-модели; с нулевой ценой без этой пометки бывают генераторы музыки и прочее не для разговора
    return bool(free and mid.endswith(":free") and "text" in out and (m.get("context_length") or 0) >= 8000 and not mid.startswith("openrouter/"))


class FreeModels:
    def __init__(self, settings: dict) -> None:
        self.s = settings
        self.list: list[str] = []
        self.ts = 0.0             # когда каталог обновляли (time.time)
        self.bad: dict[str, float] = {}   # модель → до какого момента не трогаем (time.monotonic)
        self.sticky = ""          # последняя ответившая — с неё и начинаем
        self.error = ""           # почему бесплатная нейросеть сейчас не отвечает (для настроек)
        self.day_block = 0.0      # дневной лимит бесплатных запросов исчерпан — до этого момента не пробуем вовсе
        try:
            d = json.loads(CACHE.read_text(encoding="utf-8"))
            self.list, self.ts = [str(x) for x in d.get("models", [])], float(d.get("ts", 0))
            self.sticky = str(d.get("sticky") or "")
        except (OSError, ValueError):
            pass

    def _save(self) -> None:
        try:
            CACHE.write_text(json.dumps({"ts": self.ts, "models": self.list, "sticky": self.sticky}, ensure_ascii=False, indent=1), encoding="utf-8")
        except OSError:
            pass

    async def refresh(self, client: httpx.AsyncClient, force: bool = False) -> None:
        if not force and self.list and time.time() - self.ts < REFRESH_SEC:
            return
        try:
            r = await client.get("/models", timeout=20)
            data = r.json().get("data", []) if r.status_code == 200 else []
        except (httpx.HTTPError, ValueError):
            data = []
        ms = sorted((m for m in data if isinstance(m, dict) and usable(m)), key=score, reverse=True)
        if ms:
            self.list, self.ts = [m["id"] for m in ms[:10]], time.time()
            if self.sticky and self.sticky not in self.list:
                self.sticky = ""          # модель убрали из бесплатных
            self._save()

    def candidates(self) -> list[str]:
        now = time.monotonic()
        if now < self.day_block:
            return []
        own = str(self.s.get("free_model") or "").strip()
        order = [own, self.sticky] + (self.list or SEED)
        out: list[str] = []
        for m in order:
            if m and m not in out and self.bad.get(m, 0) <= now:
                out.append(m)
        return out

    def ok(self, mid: str) -> None:
        self.error = ""
        if mid != self.sticky:
            self.sticky = mid
            self._save()              # после перезапуска начнёт с той, что отвечала

    def fail(self, mid: str, status: int, text: str) -> None:
        """лимит — отложить ненадолго; модель убрали или она запрещена настройками аккаунта — надолго"""
        t = text.lower()
        if status == 429 and re.search(r"per[- ]day|daily|free-models-per-day", t):
            # дневной лимит общий на все бесплатные модели — нет смысла перебирать остальные
            self.day_block = time.monotonic() + 3 * 3600
            self.error = "дневной лимит бесплатных запросов исчерпан"
            return
        if status == 429:
            sec = 600
        elif status in (400, 403, 404):
            sec = 12 * 3600
        elif status in (402, 401):
            sec = 3600
        else:
            sec = 300
        self.bad[mid] = time.monotonic() + sec
        if self.sticky == mid:
            self.sticky = ""
        if "data policy" in t or "privacy" in t:
            self.error = "в аккаунте OpenRouter запрещены бесплатные модели (Settings → Privacy)"
        elif status == 429:
            self.error = "бесплатные модели перегружены"
        elif status == 408:
            self.error = "модель отвечает слишком долго"
        elif status in (401, 402):
            self.error = "ключ не подходит"
        else:
            self.error = f"модель не отвечает ({status})"
