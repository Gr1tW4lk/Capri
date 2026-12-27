"""Пути, ключ и настройки мозга. Настройки лежат в %APPDATA%\\Capri\\settings.json (окно настроек — позже)."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from dotenv import load_dotenv

# собранная программа (установщик): мозг — capri-core.exe, ключ приходит только от приложения (окно настроек), .env не читается
FROZEN = bool(getattr(sys, "frozen", False))
ROOT = Path(sys.executable).resolve().parent if FROZEN else Path(__file__).resolve().parents[2]
# для проверок: CAPRI_DATA=<папка> — настройки, память и журнал живут там, настоящие не трогаются
DATA = Path(os.getenv("CAPRI_DATA") or (Path(os.getenv("APPDATA", str(ROOT))) / "Capri"))
DATA.mkdir(parents=True, exist_ok=True)
VOICE_CACHE = DATA / "voice_cache"
VOICE_CACHE.mkdir(exist_ok=True)

if not FROZEN:
    load_dotenv(ROOT / ".env")

DEFAULTS: dict = {
    # мозг: любой OpenAI-совместимый адрес (OpenRouter, российский агрегатор, свой сервер) и модель на нём.
    # Голос Fish и бесплатные модели — только через OpenRouter.
    "base_url": "https://openrouter.ai/api/v1",
    "daily_limit": 0.0,      # лимит трат в день, $ (0 — без лимита): дошли — до завтра бесплатный режим
    "model": "anthropic/claude-haiku-5.5",
    # голос: Fish через OpenRouter. Бесплатная модель живёт до 30.11.2026, потом — s2.1-pro.
    "tts_model": "fish-audio/s2.1-pro-free:free",
    "tts_fallback": "fish-audio/s2.1-pro",
    "voice": "09f3f59b50254dc29f419fde998fd474",  # единственный голос основного режима (VOICE_ID ниже)
    "voice_on": True,          # общий выключатель (трей)
    # голос по режимам мозга: выключишь — в этом режиме отвечает только пузырём
    "voice_main": True,        # основной режим (Fish)
    "voice_free": True,        # бесплатный режим (голос Windows)
    # микрофон: ptt — держишь Ctrl+Alt+T; name — слушает всегда, отвечает на «Капри»; off — выключен
    "mic_mode": "name",
    "mic_device": "",        # микрофон по имени; пусто — как в Windows
    "spoilers": False,       # можно ли пересказывать концовки (настройки → Поведение)
    "speakers": False,       # у носителя колонки, а не гарнитура: её голос не принимаем за его речь (эхо)
    "follow_up_sec": 25,
    "stt_model": "large-v3-turbo",
    "history_turns": 16,
    # зрение: смотреть на экран по поводу; частота реплик rare/normal/often; чёрный список (слова из заголовка/программы)
    "vision_on": True,
    "comment_rate": "normal",
    "vision_blacklist": [],
    # самостоятельность: 0 — сон, 1 — тихая, 2 — живая (сама занимается делами, пока тебя нет), 3 — хаос
    "autonomy_mode": 2,
    # мозг: main — основной (платная модель выше); free — бесплатный: бесплатная нейросеть OpenRouter (нужен только бесплатный ключ),
    # а без ключа, без интернета или когда упёрлись в лимит — ответы по скрипту (brain/script.py)
    "brain": "main",
    "free_model": "",        # своя бесплатная модель; пусто — подбирается сама (brain/free.py)
    # голос: auto — в основном режиме Fish, в бесплатном — голос Windows; fish | windows — всегда так
    "tts_engine": "auto",
}

# Голос Fish — один (15.11.2026: носитель попросил оставить один вместо шести на выбор).
# Fish Audio, публичный голос из библиотеки: «Энергичная Девушка», автор на Fish Audio — VaRyA тарабрина,
# https://fish.audio/m/09f3f59b50254dc29f419fde998fd474 (данные библиотеки: reference/voices_fish_ru.json)
VOICE_ID = "09f3f59b50254dc29f419fde998fd474"


def api_key() -> str:
    return os.getenv("OPENROUTER_API_KEY", "").strip()


def load_settings() -> dict:
    p = DATA / "settings.json"
    s = dict(DEFAULTS)
    if p.exists():
        try:
            s.update(json.loads(p.read_text(encoding="utf-8")))
        except Exception:
            pass
    # голос Fish один: что бы ни лежало в settings.json (раньше было 6 на выбор) — этот
    s["voice"] = VOICE_ID
    return s


def save_settings(s: dict) -> None:
    (DATA / "settings.json").write_text(json.dumps(s, ensure_ascii=False, indent=1), encoding="utf-8")
