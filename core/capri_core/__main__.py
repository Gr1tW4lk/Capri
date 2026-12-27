"""Точка входа мозга. Запускает Electron (с портом и токеном в окружении): python -m capri_core
Отдельно для проверки: python -m capri_core --say "привет" — один ответ в консоль (без лица)."""
from __future__ import annotations

import argparse
import asyncio
import os
import sys
import threading
import time

from .bridge.server import Bridge
from .brain.talk import Talk
from .config import api_key, load_settings, save_settings
from .vision.eyes import Eyes
from .actions.registry import GROUPS, MODES, Actions
from .actions import tools_apps, tools_media, tools_memory, tools_pc, tools_self, tools_web, tools_word
from .voice import wintts
from .brain.life import Life
from .memory.store import Memory
from .brain.spend import Spend


def log(*a: object) -> None:
    print("[core]", *a, flush=True)


def watch_parent() -> None:
    """Приложение (Electron) закрылось или упало — мозг выходит сам и отпускает микрофон."""
    pid = int(os.getenv("CAPRI_PARENT_PID", "0") or 0)
    if not pid or os.name != "nt":
        return
    import ctypes

    k32 = ctypes.windll.kernel32
    h = k32.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
    if not h:
        return

    def loop() -> None:
        while True:
            if k32.WaitForSingleObject(h, 2000) == 0:  # WAIT_OBJECT_0 — родитель завершился
                log("приложение закрылось — выхожу")
                os._exit(0)

    threading.Thread(target=loop, daemon=True).start()


async def run(port: int, token: str) -> None:
    s = load_settings()
    bridge = Bridge(port, token)
    talk = Talk(s, bridge.send)
    eyes = Eyes(s, talk, bridge.send, log)
    actions = Actions(s, bridge.send, log)
    actions.add(*tools_apps.TOOLS, *tools_word.TOOLS, *tools_web.TOOLS, *tools_media.TOOLS, *tools_memory.TOOLS, *tools_self.TOOLS, *tools_pc.TOOLS)
    actions.say = talk.announce
    talk.actions = actions
    memory = Memory()
    from .memory.vectors import Embedder
    embedder = Embedder(log)
    memory.use_embedder(embedder)   # поиск по смыслу: модель грузится в фоне, когда есть что вспоминать
    actions.state["memory"] = memory
    talk.memory = memory
    life = Life(s, talk, memory, bridge.send, log)
    spend = Spend()
    loop = asyncio.get_running_loop()
    listener = None

    mics_cache: list[str] = []

    def mic_names() -> list[str]:
        if not mics_cache:
            try:
                from .voice.listen import input_devices
                mics_cache.extend(input_devices())
            except Exception:
                pass
        return mics_cache

    def hello() -> dict:
        return {"t": "hello", "voice": bool(s.get("voice_on")), "mic": s.get("mic_mode"), "key": bool(api_key()), "cost": talk.cost(),
                "vision_on": bool(s.get("vision_on")), "comment_rate": s.get("comment_rate"), "vision_blacklist": eyes.blacklist(),
                "permissions": actions.permissions(), "autonomy_mode": life.setting(),
                "news": len(memory.journal_untold()) if life.remembering() else 0,   # сколько ей есть что рассказать
                # мозг: что выбрано и что работает на самом деле (нет ключа / кончились деньги — сама уходит в бесплатный)
                "brain": s.get("brain"), "brain_now": talk.brain(), "neural": talk.llm.usable(), "why_free": talk.llm.paid_down,
                "free_model": (talk.llm.free.candidates() or [""])[0] if api_key() else "", "free_error": talk.llm.free.error,
                "tts_engine": s.get("tts_engine"), "tts_now": talk.tts_engine(), "win_voice": wintts.available(),
                "voice_main": s.get("voice_main") is not False, "voice_free": s.get("voice_free") is not False,
                "stt_device": s.get("stt_device", "auto"), "stt_now": listener.stt.where if listener else "",
                # мозг: адрес и модель, потрачено сегодня и дневной лимит
                "mics": mic_names(), "mic_device": s.get("mic_device", ""), "speakers": bool(s.get("speakers")), "spoilers": bool(s.get("spoilers")),
                "mem_vec": embedder.state,
                "base_url": s.get("base_url"), "llm_model": s.get("model"), "today": round(spend.today, 5),
                "daily_limit": float(s.get("daily_limit") or 0)}

    async def on_connect() -> None:
        await bridge.send(hello())
        asyncio.create_task(talk.warm())

    async def brain_changed() -> None:
        await bridge.send(hello())

    talk.on_change = brain_changed

    async def free_catalog() -> None:
        """список бесплатных моделей — заранее, чтобы первый ответ в бесплатном режиме не ждал"""
        if api_key():
            await talk.llm.free.refresh(talk.llm.client)
            await bridge.send(hello())

    async def on_message(m: dict) -> None:
        t = m.get("t")
        if t == "chat":
            await talk.user(m.get("text", ""), "chat")
        elif t == "ctx":
            talk.ctx = {k: m.get(k) for k in ("time", "state", "category", "title", "music", "sound", "emotion", "act", "busy", "autonomy", "quiet_hours")}
        elif t == "returned":  # носитель вернулся — есть что рассказать?
            spoke = await talk.welcome_back(float(m.get("away_sec") or 0))
            await bridge.send({"t": "welcome", "spoke": spoke})
        elif t == "memory":  # настройки → Память: забыть запись или всё
            what = m.get("forget")
            if what == "all":
                memory.forget_all()
                talk.history.clear()   # и из короткой памяти разговора — иначе «забыла», а в ответе всё равно всплывёт
                log("память очищена носителем")
            elif isinstance(what, int) and not isinstance(what, bool):
                memory.forget(what)
        elif t == "translate":  # Ctrl+Alt+Y — перевести выделенное карточкой
            async def tr(rid, text: str) -> None:
                r = await talk.translate(text)
                await bridge.send({"t": "translated", "id": rid, "cost": talk.cost(), **r})

            asyncio.create_task(tr(m.get("id"), str(m.get("text") or "")))
        elif t == "look":  # лицо: «скучно — загляну ему через плечо»
            asyncio.create_task(eyes.curious())
        elif t == "speaking":
            talk.speaking = bool(m.get("on"))
            if not talk.speaking:
                talk.reply_until = max(talk.reply_until, time.monotonic() + 10)  # замолчала — 10 с можно отвечать без имени
            if listener:
                listener.her_speaking = talk.speaking
                if not talk.speaking:
                    listener.her_stopped_at = time.monotonic()
        elif t == "sample":  # настройки → Голос → «Прослушать»
            await talk.sample(str(m.get("engine") or ""))
        elif t == "stop":
            await talk.stop("user")
        elif t == "confirm_reply":  # кнопка «Да» / «Нет» на карточке
            actions.answer(bool(m.get("ok")), m.get("id"))
        elif t == "perm":  # настройки → Разрешения: группа и режим
            g, mode = m.get("group"), m.get("mode")
            if g in GROUPS and mode in MODES:
                s.setdefault("permissions", {})[g] = mode
                save_settings(s)
                await bridge.send(hello())
        elif t == "warm":
            await talk.warm()
        elif t == "settings":
            # голос Fish один (config.VOICE_ID) — «voice» из настроек больше не меняется
            for k in ("mic_mode", "voice_on", "tts_model", "vision_on", "comment_rate", "vision_blacklist", "autonomy_mode",
                      "brain", "tts_engine", "free_model", "voice_main", "voice_free", "stt_device", "mic_device", "speakers", "spoilers", "ptt_key"):
                if k in m:
                    s[k] = m[k]
            # мозг: свой адрес API и модель, дневной лимит трат
            if "base_url" in m:
                url = str(m["base_url"] or "").strip().rstrip("/") or "https://openrouter.ai/api/v1"
                if url.startswith(("https://", "http://127.0.0.1", "http://localhost")) and url != s.get("base_url"):
                    s["base_url"] = url
                    talk.llm.set_base(url)
                    talk.llm.paid_down = ""
            if "llm_model" in m:
                mdl = str(m["llm_model"] or "").strip()
                s["model"] = mdl[:120] if mdl else "anthropic/claude-haiku-5.5"
            if "daily_limit" in m:
                try:
                    s["daily_limit"] = max(0.0, round(float(str(m["daily_limit"]).replace(",", ".") or 0), 4))
                except ValueError:
                    s["daily_limit"] = 0.0
                if talk.llm.paid_down.startswith("дневной лимит"):
                    talk.llm.paid_down = ""      # лимит подняли — пробуем снова (проверка ниже вернёт, если всё ещё много)
            for k in ("voice_on", "voice_main", "voice_free"):
                s[k] = s.get(k) is not False and s.get(k) not in (0, "0", "false")
            if s.get("brain") not in ("main", "free"):
                s["brain"] = "main"
            if s.get("tts_engine") not in ("auto", "fish", "windows"):
                s["tts_engine"] = "auto"
            for k in ("speakers", "spoilers"):
                s[k] = s.get(k) is True or s.get(k) in (1, "1", "true")
            if "mic_device" in m and listener:
                listener.reopen = True       # другой микрофон — переоткрыть поток
            if s.get("stt_device") not in ("auto", "gpu", "cpu"):
                s["stt_device"] = "auto"
            if "stt_device" in m and listener:
                dev = s["stt_device"]

                def switch() -> None:
                    listener.set_device(dev)
                    asyncio.run_coroutine_threadsafe(bridge.send(hello()), loop)

                threading.Thread(target=switch, daemon=True).start()
            if "brain" in m:
                talk.llm.paid_down = ""          # носитель сам выбрал режим — пробуем основной заново
                talk.llm.offline_until = 0.0
                asyncio.create_task(free_catalog())
            if s.get("comment_rate") not in ("rare", "normal", "often"):
                s["comment_rate"] = "normal"
            s["autonomy_mode"] = life.setting()   # 0–3, мусор → 2
            if not isinstance(s.get("vision_blacklist"), list):
                s["vision_blacklist"] = eyes.blacklist()
            save_settings(s)
            if listener:
                listener.mode = s["mic_mode"]
            elif s.get("mic_mode") != "off":
                ensure_listener()  # микрофон был выключен при запуске — поднимаем слух сейчас
            await bridge.send(hello())

    bridge.on_message = on_message
    bridge.on_connect = on_connect

    # слух: микрофон → VAD → распознавание (модель грузится в фоне, сервер готов сразу)
    starting = threading.Lock()

    def start_listener() -> None:
        nonlocal listener
        if s.get("mic_mode") == "off" or listener is not None or not starting.acquire(blocking=False):
            return
        try:
            _start_listener()
        finally:
            starting.release()

    def ensure_listener() -> None:
        threading.Thread(target=start_listener, daemon=True).start()

    def _start_listener() -> None:
        nonlocal listener
        try:
            from .voice.listen import Listener
        except Exception as e:  # нет библиотек голоса — работаем без микрофона
            log("слух выключен:", e)
            return

        def post(coro_fn, *args):
            asyncio.run_coroutine_threadsafe(coro_fn(*args), loop)

        try:
            listener = Listener(s, talk, post, lambda m: post(bridge.send, m), log)
            listener.start()
            post(bridge.send, hello())   # «сейчас слушает: …» — в настройки
        except Exception as e:
            log("микрофон не запустился:", e)

    ensure_listener()
    asyncio.create_task(talk.prepare_fillers())
    asyncio.create_task(eyes.run())
    asyncio.create_task(life.run())
    asyncio.create_task(free_catalog())

    async def spend_watch() -> None:
        """траты сессии → «потрачено сегодня» (между перезапусками); дошли до дневного лимита — бесплатный режим до завтра"""
        last = talk.cost()
        while True:
            await asyncio.sleep(5)
            c = talk.cost()
            if c > last:
                spend.add(c - last)
            last = c
            limit = float(s.get("daily_limit") or 0)
            over = limit > 0 and spend.today >= limit
            if over and not talk.llm.paid_down:
                talk.llm.paid_down = f"дневной лимит ${limit:g} исчерпан"
                log("дневной лимит исчерпан — бесплатный режим до завтра")
                await bridge.send(hello())
            elif not over and talk.llm.paid_down.startswith("дневной лимит"):
                talk.llm.paid_down = ""   # новый день или лимит подняли
                await bridge.send(hello())

    asyncio.create_task(spend_watch())
    log(f"ready port={port}")
    await bridge.run()


async def say_once(text: str) -> None:
    s = load_settings()
    s["voice_on"] = False

    async def send(m: dict) -> None:
        if m["t"] in ("say", "line", "done", "error"):
            print(m, flush=True)

    talk = Talk(s, send)
    t0 = time.time()
    await talk.user(text, "chat")
    await talk.task
    print(f"{time.time() - t0:.2f}s, spent ${talk.cost()}")


async def look_once(reason: str) -> None:
    """Проверка зрения без лица: снимок экрана → её реакция в консоль."""
    s = load_settings()
    s["voice_on"] = False

    async def send(m: dict) -> None:
        if m["t"] in ("say", "line", "done", "error", "mood", "looking"):
            print(m, flush=True)

    talk = Talk(s, send)
    eyes = Eyes(s, talk, send, log)
    talk.ctx = {"state": "mousing", "time": time.strftime("%H:%M")}
    t0 = time.time()
    if reason == "asked":
        await talk.user("Капри, глянь, что у меня тут?", "chat")
    else:
        ok = await eyes.look(reason, "free")
        print("взгляд:", ok)
    if talk.task:
        await talk.task
    print(f"{time.time() - t0:.2f}s, spent ${talk.cost()}")


def selfcheck() -> dict:
    """capri-core.exe --selfcheck: всё ли на месте (для сборки и для разбора «у меня не работает»). Микрофон и экран не открываются."""
    out: dict = {}

    def probe(name: str, fn) -> None:
        t0 = time.time()
        try:
            out[name] = f"ok {fn()} ({time.time() - t0:.1f}s)".replace(" None", "")
        except Exception as e:
            out[name] = f"НЕТ: {type(e).__name__}: {e}"[:300]

    probe("vad", lambda: type(__import__("faster_whisper.vad", fromlist=["get_vad_model"]).get_vad_model()).__name__)
    probe("ctranslate2", lambda: __import__("ctranslate2").__version__)
    probe("gpu", lambda: __import__("ctranslate2").get_cuda_device_count())
    probe("sounddevice", lambda: len(__import__("sounddevice").query_devices()))
    probe("win_voice", wintts.available)
    probe("word_com", lambda: bool(__import__("win32com.client", fromlist=["Dispatch"])))
    probe("smtc", lambda: bool(__import__("winrt.windows.media.control", fromlist=["x"])))
    probe("screen", lambda: bool(__import__("mss")))

    def pw() -> str:
        from playwright._impl._driver import compute_driver_executable
        exe = compute_driver_executable()
        exe = exe[0] if isinstance(exe, tuple) else exe
        if not os.path.exists(exe):
            raise FileNotFoundError(exe)
        return os.path.basename(exe)

    probe("browser_driver", pw)
    probe("ui_automation", lambda: __import__("uiautomation").GetRootControl().ClassName or "рабочий стол")
    probe("embeddings", lambda: __import__("fastembed").TextEmbedding.__name__)

    def stt() -> str:
        # только из кэша: самопроверка ничего не скачивает (модель скачается при первом включении микрофона)
        os.environ["HF_HUB_OFFLINE"] = "1"
        from .voice.listen import _Stt
        s = load_settings()
        return _Stt(s.get("stt_model", "large-v3-turbo"), log, s.get("stt_device", "auto")).where

    probe("stt", stt)
    out["key"] = "есть" if api_key() else "нет (бесплатный режим)"
    return out


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--say", default="")
    ap.add_argument("--look", default="", help="window | change | curious | asked")
    ap.add_argument("--selfcheck", action="store_true")
    args = ap.parse_args()
    if args.selfcheck:
        import json

        print(json.dumps(selfcheck(), ensure_ascii=False, indent=1))
        return 0
    if args.look:
        asyncio.run(look_once(args.look))
        return 0
    if args.say:
        asyncio.run(say_once(args.say))
        return 0
    port = int(os.getenv("CAPRI_PORT", "47821"))
    token = os.getenv("CAPRI_TOKEN", "dev")
    if not api_key():
        log("нет ключа OpenRouter — бесплатный режим: отвечаю по скрипту")
    watch_parent()
    try:
        asyncio.run(run(port, token))
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
