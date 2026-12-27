"""Мозг: Haiku 5.5 через OpenRouter (OpenAI-совместимый API), потоком. В бесплатном режиме — бесплатные модели оттуда же (brain/free.py):
первая не ответила — берём следующую; не ответил никто — ошибка, и она говорит по скрипту.
Ответ в формате <e>…</e><a>…</a><v>…</v> текст <t>…</t> разбирается на ходу: шапка → сразу на лицо,
текст режется на фразы → каждую фразу сразу в синтез голоса. Соединение держим тёплым: так первое слово ~0.6 с, а не ~2 с."""
from __future__ import annotations

import asyncio
import json
import re
import time
from dataclasses import dataclass, field
from typing import AsyncIterator

import httpx

from ..config import DATA, api_key
from .free import FreeModels

TAG = re.compile(r"<(e|a|v)>(.*?)</\1>", re.S)
REQ_LOG = DATA / "requests.log"
SENT_END = re.compile(r"([.!?…]+[»\"')]*)(\s+|$)")


@dataclass
class Event:
    kind: str  # head | sentence | tool_start | tools | done | error
    data: dict = field(default_factory=dict)


class LLM:
    def __init__(self, settings: dict) -> None:
        self.s = settings
        self.client = httpx.AsyncClient(base_url=settings["base_url"], timeout=httpx.Timeout(60, connect=15),
                                        limits=httpx.Limits(max_keepalive_connections=4, keepalive_expiry=120))
        self.spent = 0.0
        self.last_warm = 0.0
        self.free = FreeModels(settings)
        self.is_free = lambda: False       # бесплатный режим? (подключает talk)
        self.paid_down = ""                # основной режим отвалился: «нет денег» / «ключ не подходит» — до смены настроек работаем бесплатно
        self.offline_until = 0.0           # сеть не отвечает — минуту не пробуем (говорит по скрипту)
        self.last_model = ""

    @staticmethod
    def _log(model: str, messages: list[dict], status: int, cost: float, sec: float) -> None:
        """журнал запросов к модели (ТЗ 5): когда, какая модель, удачно ли, сколько стоило и о чём (последняя реплика, без картинок).
        %APPDATA%\\Capri\\requests.log, больше 2 МБ — начинается заново (старый — requests.log.1)"""
        q = ""
        for m in reversed(messages):
            if m.get("role") == "user":
                c = m.get("content")
                if isinstance(c, list):
                    q = " ".join(str(x.get("text", "")) if x.get("type") == "text" else "[картинка]" for x in c if isinstance(x, dict))
                else:
                    q = str(c or "")
                break
        q = re.sub(r"\s+", " ", q).strip()
        try:
            if REQ_LOG.exists() and REQ_LOG.stat().st_size > 2_000_000:
                REQ_LOG.replace(REQ_LOG.with_suffix(".log.1"))
            with REQ_LOG.open("a", encoding="utf-8") as f:
                f.write(json.dumps({"time": time.strftime("%Y-%m-%d %H:%M:%S"), "model": model, "ok": status == 200, "status": status,
                                    "cost": round(cost, 6), "sec": round(sec, 1), "q": q[-160:]}, ensure_ascii=False) + "\n")
        except OSError:
            pass

    def set_base(self, url: str) -> None:
        """настройки → Мозг → «Адрес API»: новый клиент на новый адрес"""
        old = self.client
        self.client = httpx.AsyncClient(base_url=url, timeout=httpx.Timeout(60, connect=15),
                                        limits=httpx.Limits(max_keepalive_connections=4, keepalive_expiry=120))
        try:
            import asyncio
            asyncio.get_running_loop().create_task(old.aclose())
        except RuntimeError:
            pass

    def usable(self) -> bool:
        """нейросеть сейчас есть смысл спрашивать"""
        if not api_key() or time.monotonic() < self.offline_until:
            return False
        return bool(self.free.candidates()) if self.is_free() else True

    def _models(self) -> list[str]:
        return self.free.candidates()[:4] if self.is_free() else [self.s["model"]]

    def _failed(self, model: str, status: int, text: str, free: bool) -> None:
        if status == 0:
            self.offline_until = time.monotonic() + 60
        elif free:
            self.free.fail(model, status, text)
        elif status == 402:
            self.paid_down = "на ключе кончились деньги"
        elif status == 401:
            self.paid_down = "ключ не подходит"

    @staticmethod
    def _plain(messages: list[dict]) -> list[dict]:
        """бесплатным моделям — простые сообщения: без пометок кэша (это умеет только основная) и без картинок"""
        out = []
        for m in messages:
            c = m.get("content")
            if isinstance(c, list):
                c = "\n".join(str(x.get("text", "")) for x in c if isinstance(x, dict) and x.get("type") == "text")
            out.append({"role": m["role"], "content": c or ""})
        return out

    def headers(self) -> dict:
        return {"Authorization": f"Bearer {api_key()}", "HTTP-Referer": "https://github.com/capri-desktop", "X-Title": "Capri"}

    async def warm(self) -> None:
        """Поднять соединение заранее (носитель заговорил / открыл чат). Бесплатно: без токенов."""
        if time.monotonic() - self.last_warm < 15:
            return
        self.last_warm = time.monotonic()
        try:
            await self.client.get("/models", params={"limit": 1}, headers=self.headers())
        except Exception:
            pass

    async def stream(self, messages: list[dict], max_tokens: int = 350, tools: list[dict] | None = None) -> AsyncIterator[Event]:
        """Ответ потоком. В бесплатном режиме перебирает бесплатные модели, пока одна не заговорит."""
        free = self.is_free()
        if free:
            await self.free.refresh(self.client)
            messages, tools = self._plain(messages), None
        last = Event("error", {"status": 0, "text": "нет доступных моделей"})
        for model in self._models():
            spoke = False
            t0, c0, status = time.monotonic(), self.spent, 0
            for reasoning in ((True, False) if free else (True,)):
                retry = False
                async for ev in self._one(model, messages, max_tokens, tools, free, reasoning):
                    if ev.kind == "error" and not spoke:
                        last = ev
                        status = int(ev.data.get("status") or 0)
                        # бесплатная модель не понимает «не рассуждай» — пробуем её же без этого параметра
                        retry = free and reasoning and ev.data.get("status") == 400
                        break
                    spoke = True
                    yield ev
                if spoke or not retry:
                    break
            self._log(model, messages, 200 if spoke else status, self.spent - c0, time.monotonic() - t0)
            if spoke:
                self.last_model = model
                if free:
                    self.free.ok(model)
                return
            self._failed(model, int(last.data.get("status") or 0), str(last.data.get("text", "")), free)
            if last.data.get("status") == 0:
                break   # нет сети — другие модели не помогут
        yield last

    async def _one(self, model: str, messages: list[dict], max_tokens: int, tools: list[dict] | None, free: bool, reasoning: bool) -> AsyncIterator[Event]:
        body = {"model": model, "messages": messages, "max_tokens": max_tokens if not free else max(max_tokens, 500), "stream": True,
                "temperature": 0.9, "usage": {"include": True}}
        if reasoning:
            body["reasoning"] = {"enabled": False}
        if tools:
            body["tools"] = tools
        calls: dict[int, dict] = {}  # вызовы инструментов приходят кусочками: собираем по номеру
        buf = ""  # всё, что пришло
        emitted = 0  # сколько символов реплики уже отдано фразами
        head_sent = False
        self.last_warm = time.monotonic()
        try:
            # бесплатные модели бывают очень медленными: 20 с тишины — и берём следующую
            async with self.client.stream("POST", "/chat/completions", json=body, headers=self.headers(),
                                          timeout=httpx.Timeout(20, connect=10) if free else httpx.USE_CLIENT_DEFAULT) as r:
                if r.status_code != 200:
                    txt = (await r.aread()).decode("utf-8", "replace")[:300]
                    yield Event("error", {"status": r.status_code, "text": txt})
                    return
                async for line in r.aiter_lines():
                    if not line.startswith("data: ") or line == "data: [DONE]":
                        continue
                    try:
                        d = json.loads(line[6:])
                    except json.JSONDecodeError:
                        continue
                    if d.get("error") and not buf and not calls:
                        # поставщик отказал уже внутри потока (лимит, перегрузка)
                        e = d["error"] if isinstance(d["error"], dict) else {"message": str(d["error"])}
                        yield Event("error", {"status": int(e.get("code") or 500) if str(e.get("code") or "").isdigit() else 500, "text": str(e.get("message", ""))[:300]})
                        return
                    if d.get("usage"):
                        self.spent += float(d["usage"].get("cost") or 0)
                    for ch in d.get("choices", []):
                        for tc in ch.get("delta", {}).get("tool_calls") or []:
                            if not calls:
                                # модель взялась за дело: пусть договорит начатую фразу сейчас, а не когда допишет аргументы
                                yield Event("tool_start")
                            c = calls.setdefault(int(tc.get("index", 0)), {"id": "", "name": "", "args": ""})
                            c["id"] = tc.get("id") or c["id"]
                            fn = tc.get("function") or {}
                            c["name"] = fn.get("name") or c["name"]
                            c["args"] += fn.get("arguments") or ""
                        piece = ch.get("delta", {}).get("content") or ""
                        if not piece:
                            continue
                        buf += piece
                        if not head_sent:
                            end = self._head_end(buf)
                            if end is None:
                                continue  # шапка ещё не дописана
                            head = {m.group(1): m.group(2).strip() for m in TAG.finditer(buf[:end])}
                            head_sent = True
                            yield Event("head", {"emotion": head.get("e", ""), "anim": head.get("a", ""), "voice": head.get("v", "")})
                        speech = self._speech(buf)
                        while True:
                            m = SENT_END.search(speech, emitted)
                            if not m:
                                break
                            sent = speech[emitted : m.end(1)].strip()
                            emitted = m.end()
                            if sent:
                                yield Event("sentence", {"text": sent})
        except httpx.TimeoutException as e:
            # соединение есть, а ответа нет — это про модель, а не про сеть (в основном режиме — как раньше: «связь глючит»)
            yield Event("error", {"status": 408 if free and not isinstance(e, httpx.ConnectTimeout) else 0, "text": f"таймаут: {type(e).__name__}"})
            return
        except httpx.HTTPError as e:
            yield Event("error", {"status": 0, "text": str(e)})
            return
        if free and not buf.strip():
            yield Event("error", {"status": 204, "text": "модель промолчала"})
            return
        if not head_sent:
            yield Event("head", {"emotion": "", "anim": "", "voice": ""})
        speech = self._speech(buf)
        tail = speech[emitted:].strip()
        if tail:
            yield Event("sentence", {"text": tail})
        thought = re.search(r"<t>(.*?)(</t>|$)", buf, re.S)
        if calls:
            out = []
            for i in sorted(calls):
                c = calls[i]
                try:
                    args = json.loads(c["args"]) if c["args"].strip() else {}
                except json.JSONDecodeError:
                    args = {}
                if c["name"]:
                    out.append({"id": c["id"] or f"call_{i}", "name": c["name"], "args": args if isinstance(args, dict) else {}, "raw": c["args"] or "{}"})
            if out:
                yield Event("tools", {"calls": out})
        yield Event("done", {"raw": buf, "say": speech.strip(), "thought": thought.group(1).strip() if thought else ""})

    async def complete(self, messages: list[dict], max_tokens: int = 700, temperature: float = 0.5) -> str:
        """один ответ целиком (без потока и без голоса) — для разбора дня в память"""
        free = self.is_free()
        if free:
            await self.free.refresh(self.client)
            messages = self._plain(messages)
        for model in self._models():
            body = {"model": model, "messages": messages, "max_tokens": max_tokens, "temperature": temperature, "usage": {"include": True}}
            if not free:
                body["reasoning"] = {"enabled": False}
            t0 = time.monotonic()
            try:
                r = await self.client.post("/chat/completions", json=body, headers=self.headers(),
                                           timeout=httpx.Timeout(45, connect=10) if free else httpx.USE_CLIENT_DEFAULT)
                if r.status_code != 200:
                    self._failed(model, r.status_code, r.text[:300], free)
                    self._log(model, messages, r.status_code, 0, time.monotonic() - t0)
                    continue
                d = r.json()
                cost = float((d.get("usage") or {}).get("cost") or 0)
                self.spent += cost
                self._log(model, messages, 200, cost, time.monotonic() - t0)
                text = str(d["choices"][0]["message"].get("content") or "")
                if text.strip():
                    if free:
                        self.free.ok(model)
                    self.last_model = model
                    return text
            except httpx.TimeoutException:
                if not free:
                    return ""
                self.free.fail(model, 408, "таймаут")
                continue
            except httpx.HTTPError:
                self.offline_until = time.monotonic() + 60
                return ""
            except (KeyError, IndexError, ValueError):
                continue
        return ""

    @staticmethod
    def _head_end(buf: str) -> int | None:
        """Где кончается шапка из тегов <e><a><v>. None — ещё не ясно."""
        s = buf.lstrip()
        lead = len(buf) - len(s)
        if not s:
            return None
        if not s.startswith("<"):
            return lead  # модель забыла шапку — говорим как есть
        pos = 0
        while True:
            m = re.match(r"\s*<(e|a|v)>(.*?)</\1>", s[pos:], re.S)
            if not m:
                rest = s[pos:].lstrip()
                if rest.startswith("<") and not rest.startswith("<t>"):
                    return None if len(rest) < 40 else lead + pos  # незакрытый тег — ждём
                return lead + pos if rest else None
            pos += m.end()

    @staticmethod
    def _speech(buf: str) -> str:
        """Текст реплики без шапки и без мысли <t>."""
        start = LLM._head_end(buf) or 0
        body = buf[start:]
        t = body.find("<t>")
        if t >= 0:
            body = body[:t]
        return re.sub(r"<[^>]*$", "", body)  # недописанный тег в конце

    async def close(self) -> None:
        await self.client.aclose()
