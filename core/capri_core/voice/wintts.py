"""Бесплатный голос: речь самой Windows (SAPI5 — на русской Windows это «Microsoft Irina»). Без интернета, ключей и денег.
Звучит по-роботски; цифровая обработка на лице (хорус, биткраш) делает из этого «ИИ из чипа».
Нет русского голоса — она просто отвечает пузырём (Параметры Windows → Время и язык → Речь → добавить голос)."""
from __future__ import annotations

import io
import re
import wave

_HAS: bool | None = None
RATE = 22050


def _voice(sp):
    """русский голос, по возможности женский"""
    best = None
    for v in sp.GetVoices():
        try:
            lang = str(v.GetAttribute("Language")).lower()
            gender = str(v.GetAttribute("Gender")).lower()
        except Exception:
            continue
        if "419" in re.split(r"[;,\s]+", lang):
            if gender == "female":
                return v
            best = best or v
    return best


def available() -> bool:
    global _HAS
    if _HAS is None:
        try:
            import pythoncom
            import win32com.client

            pythoncom.CoInitialize()
            try:
                _HAS = _voice(win32com.client.Dispatch("SAPI.SpVoice")) is not None
            finally:
                pythoncom.CoUninitialize()
        except Exception:
            _HAS = False
    return bool(_HAS)


def synth(text: str, direction: str = "") -> bytes:
    """фраза → WAV (22 кГц, моно). Блокирует на время синтеза — вызывать в отдельном потоке."""
    import pythoncom
    import win32com.client

    text = re.sub(r"[<>&\[\]{}*_#]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    if not text:
        return b""
    # подача: чуть быстрее и выше обычного — она бодрая; шёпот, грусть и скука — медленнее и ниже
    d = direction.lower()
    rate, pitch = 2, 5
    if re.search(r"fast|excit|laugh|joy|shout", d):
        rate, pitch = 3, 7
    elif re.search(r"whisper|quiet|sad|bored|sleepy|drawn", d):
        rate, pitch = 0, 2
    pythoncom.CoInitialize()
    try:
        sp = win32com.client.Dispatch("SAPI.SpVoice")
        v = _voice(sp)
        if v is None:
            return b""
        sp.Voice = v
        st = win32com.client.Dispatch("SAPI.SpMemoryStream")
        st.Format.Type = 22  # SAFT22kHz16BitMono
        sp.AudioOutputStream = st
        sp.Speak(f'<pitch absmiddle="{pitch}"/><rate absspeed="{rate}"/>{text}', 8)  # 8 — текст с разметкой SAPI
        pcm = bytes(st.GetData())
    finally:
        pythoncom.CoUninitialize()
    if not pcm:
        return b""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(pcm)
    return buf.getvalue()
