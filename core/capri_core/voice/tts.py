"""Голос: Fish Audio через OpenRouter /audio/speech, потоком (первые байты ~0.75 с при тёплом соединении).
Частые фразы кэшируются на диск и дальше играют бесплатно и мгновенно."""
from __future__ import annotations

import hashlib
import time
from typing import AsyncIterator

import httpx

from ..config import VOICE_CACHE, api_key


class TTS:
    def __init__(self, settings: dict) -> None:
        self.s = settings
        self.client = httpx.AsyncClient(base_url="https://openrouter.ai/api/v1",  # голос Fish — всегда через OpenRouter
                                        timeout=httpx.Timeout(60, connect=15),
                                        limits=httpx.Limits(max_keepalive_connections=4, keepalive_expiry=120))
        self.chars = 0  # сколько символов озвучено за сессию (для счётчика денег)
        self.paid_chars = 0
        self.free_blocked_until = 0.0  # бесплатная модель упёрлась в лимит (20 в минуту) — минуту идём через платную

    def _key(self, text: str, direction: str) -> str:
        raw = f"{self.s['tts_model']}|{self.s['voice']}|{direction}|{text}"
        return hashlib.sha1(raw.encode("utf-8")).hexdigest()

    def cached(self, text: str, direction: str = "") -> bytes | None:
        p = VOICE_CACHE / f"{self._key(text, direction)}.mp3"
        return p.read_bytes() if p.exists() else None

    async def stream(self, text: str, direction: str = "", cache: bool = False) -> AsyncIterator[bytes]:
        """mp3 кусками. direction — подача голоса (английские слова в скобках, их понимает Fish)."""
        hit = self.cached(text, direction)
        if hit:
            yield hit
            return
        inp = f"[{direction}] {text}" if direction else text
        body = {"model": self.s["tts_model"], "input": inp, "voice": self.s["voice"], "response_format": "mp3"}
        h = {"Authorization": f"Bearer {api_key()}"}
        got = bytearray()
        for model in (self.s["tts_model"], self.s.get("tts_fallback")):
            if not model:
                continue
            if model.endswith(":free") and time.monotonic() < self.free_blocked_until:
                continue
            body["model"] = model
            try:
                async with self.client.stream("POST", "/audio/speech", json=body, headers=h) as r:
                    if r.status_code != 200 or not r.headers.get("content-type", "").startswith("audio"):
                        await r.aread()
                        if r.status_code == 429 and model.endswith(":free"):
                            self.free_blocked_until = time.monotonic() + 60
                        continue  # бесплатная модель упёрлась в лимит или кончилась — пробуем запасную
                    async for chunk in r.aiter_bytes():
                        got += chunk
                        yield chunk
                self.chars += len(text)
                if not model.endswith(":free"):
                    self.paid_chars += len(text)
                break
            except httpx.HTTPError:
                continue
        if cache and got:
            (VOICE_CACHE / f"{self._key(text, direction)}.mp3").write_bytes(bytes(got))

    async def warm(self) -> None:
        try:
            await self.client.get("/models", params={"limit": 1}, headers={"Authorization": f"Bearer {api_key()}"})
        except Exception:
            pass

    async def close(self) -> None:
        await self.client.aclose()
