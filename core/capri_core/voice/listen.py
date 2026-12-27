"""Слух: микрофон → детектор речи (Silero VAD, ONNX из faster-whisper) → распознавание (faster-whisper на видеокарте).
Всё локально; звук не сохраняется и никуда не отправляется.
Режимы: ptt — пока держишь Ctrl+Alt+T; name — слушает всегда, отвечает на «Капри»; без имени — пока идёт разговор
(она думает или говорит и 10 с после того, как замолчала): такие реплики помечены «может, не ей», и мозг сам решает, ответить или промолчать
(носитель мог говорить зрителям). Пауза посреди фразы до ~1 с — ещё та же фраза; кусок после паузы мозг склеит с предыдущим.
Перебивание: заговорил, пока она говорит, — она приглушает голос и слушает; говоришь дольше ~1.4 с, «стоп» или её имя — замолкает."""
from __future__ import annotations

import ctypes
import glob
import os
import queue
import re
import site
import sys
import threading
import time
from typing import Callable

import numpy as np

SR = 16000
BLOCK = 512  # 32 мс
WAKE = re.compile(r"\b(капри|капре|капри́|копри|кэпри|капр[иеыяю]\w*|kapri|capri)\b[,.!?]?\s*", re.I)
# частые «галлюцинации» распознавания на тишине и шуме
# подсказка — контекст, а не фраза: Whisper «проглатывает» речь, совпадающую с подсказкой (проверено: «Капри, привет»)
PROMPT = "Разговор с Капри, неоновой девушкой из компьютера."
END_PAUSE = 1.0     # столько тишины — конец фразы (было 0.7 — паузы «подумать» резали фразу пополам)
BARGE_SEC = 1.4     # столько говоришь поверх неё — она замолкает и слушает (короткое «ага» не перебивает)
REPLY_WINDOW = 10.0  # столько секунд после того, как она замолчала, можно отвечать без имени
JUNK = re.compile(r"^(продолжение следует|субтитры|спасибо за просмотр|редактор субтитров|подписывайтесь|ставьте лайки|\.+|…)", re.I)


def _cuda_dlls() -> None:
    """faster-whisper на видеокарте: подложить DLL из pip-пакетов nvidia-* (без установки CUDA в систему)."""
    for sp in set(sys.path + site.getsitepackages()):
        for d in glob.glob(os.path.join(sp, "nvidia", "*", "bin")):
            try:
                os.add_dll_directory(d)
            except OSError:
                pass
            os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")


class _Vad:
    """Вероятность речи по последнему кусочку звука. Silero (ONNX), если есть; иначе — по громкости с порогом шума."""

    def __init__(self, log: Callable[..., None]) -> None:
        self.model = None
        try:
            from faster_whisper.vad import get_vad_model

            self.model = get_vad_model()
        except Exception as e:
            log("VAD: Silero недоступен, детектор по громкости:", e)
        self.floor = 0.004

    def prob(self, window: np.ndarray) -> float:
        if self.model is not None:
            try:
                out = np.asarray(self.model(window.astype(np.float32))).reshape(-1)
                if out.size:
                    return float(out[-3:].mean())
            except Exception:
                self.model = None
        rms = float(np.sqrt(np.mean(window[-BLOCK * 3 :] ** 2)) + 1e-9)
        self.floor = min(self.floor * 1.002 + 1e-6, rms) if rms < self.floor * 3 else self.floor * 1.0005
        return float(np.clip((rms / max(self.floor, 1e-4) - 2.5) / 4, 0, 1))


STOPW = re.compile(r"\b(стоп|хватит|замолчи|тихо|подожди|стой)\b", re.I)


def input_devices() -> list[str]:
    """микрофоны (вход) того же звукового API, что и микрофон Windows по умолчанию — для выбора в настройках"""
    import sounddevice as sd

    try:
        ha = sd.query_devices(sd.default.device[0])["hostapi"]
    except Exception:
        ha = 0
    names = []
    for d in sd.query_devices():
        if d["max_input_channels"] > 0 and d["hostapi"] == ha and d["name"] not in names:
            names.append(d["name"])
    return names[:20]


def _device_index(sd, name: str):
    """микрофон по имени (тот же API, что у устройства по умолчанию); не нашёлся — по умолчанию"""
    if not name:
        return None
    try:
        ha = sd.query_devices(sd.default.device[0])["hostapi"]
        for i, d in enumerate(sd.query_devices()):
            if d["max_input_channels"] > 0 and d["hostapi"] == ha and d["name"] == name:
                return i
    except Exception:
        pass
    return None


LIGHT = "small"   # лёгкая модель для ПК без видеокарты: ~460 МБ, int8 на процессоре, фраза — 1–2 с на 4 ядрах


def _has_gpu() -> bool:
    try:
        import ctranslate2

        return ctranslate2.get_cuda_device_count() > 0
    except Exception:
        return False


class _Stt:
    """device: auto — видеокарта, если есть; gpu — видеокарта (не вышло — всё равно процессор); cpu — лёгкая модель на процессоре"""

    def __init__(self, model: str, log: Callable[..., None], device: str = "auto") -> None:
        _cuda_dlls()
        from faster_whisper import WhisperModel

        self.device = device if device in ("gpu", "cpu") else "auto"
        self.m = None
        if self.device == "gpu" or (self.device == "auto" and _has_gpu()):
            try:
                m = WhisperModel(model, device="cuda", compute_type="float16")
                # пробный прогон: библиотеки CUDA (cuBLAS, cuDNN) грузятся только при первом расчёте —
                # в установщике их нет, и без этой проверки слух упал бы на первой же фразе
                self._warm(m)
                self.m = m
                self.where = f"{model} · видеокарта"
            except Exception as e:
                log("распознавание на видеокарте не запустилось, беру лёгкую модель на процессоре:", e)
        if self.m is None:
            self.m = WhisperModel(LIGHT, device="cpu", compute_type="int8", cpu_threads=min(4, os.cpu_count() or 4))
            self.where = f"{LIGHT} · процессор"
            self._warm(self.m)

    @staticmethod
    def _warm(m) -> None:
        """прогрев (первый вызов медленный); сегменты считаются лениво — их надо перебрать"""
        segs, _ = m.transcribe(np.zeros(SR, dtype=np.float32), language="ru", beam_size=1, without_timestamps=True)
        list(segs)

    def __call__(self, audio: np.ndarray) -> str:
        segs, _ = self.m.transcribe(audio, language="ru", beam_size=1, vad_filter=False, condition_on_previous_text=False,
                                    initial_prompt=PROMPT, without_timestamps=True)
        return " ".join(s.text.strip() for s in segs).strip()


def _keys_down(*vks: int) -> bool:
    u = ctypes.windll.user32
    return all(u.GetAsyncKeyState(vk) & 0x8000 for vk in vks)


VK_CTRL, VK_ALT, VK_T = 0x11, 0x12, 0x54
_VK_NAMES = {"control": 0x11, "ctrl": 0x11, "alt": 0x12, "shift": 0x10, "super": 0x5B, "meta": 0x5B, "space": 0x20, "tab": 0x09,
             "enter": 0x0D, "return": 0x0D, "capslock": 0x14, "backquote": 0xC0, "`": 0xC0}


def ptt_vks(accel: str) -> tuple[int, ...]:
    """«рация» из настроек (как у Electron: Control+Alt+T) → коды клавиш Windows; непонятное — Ctrl+Alt+T"""
    out = []
    for part in (accel or "").replace(" ", "").split("+"):
        k = part.lower()
        if k in _VK_NAMES:
            out.append(_VK_NAMES[k])
        elif len(k) == 1 and k.isalnum() and k.isascii():
            out.append(ord(k.upper()))
        elif k.startswith("f") and k[1:].isdigit() and 1 <= int(k[1:]) <= 24:
            out.append(0x6F + int(k[1:]))
        else:
            return (VK_CTRL, VK_ALT, VK_T)
    return tuple(out) or (VK_CTRL, VK_ALT, VK_T)


class Listener(threading.Thread):
    def __init__(self, settings: dict, talk, post: Callable, send: Callable[[dict], None], log: Callable[..., None]) -> None:
        super().__init__(daemon=True)
        self.s = settings
        self.talk = talk
        self.post = post
        self.send = send
        self.log = log
        self.mode = settings.get("mic_mode", "name")
        self.her_speaking = False
        self.her_stopped_at = -1e9   # когда она замолчала (хвост эха из колонок)
        self.reopen = False          # сменили микрофон — переоткрыть поток
        self.q: queue.Queue = queue.Queue()
        self.vad = _Vad(log)
        self.stt = _Stt(settings.get("stt_model", "large-v3-turbo"), log, settings.get("stt_device", "auto"))
        self._switching = threading.Lock()
        log("слух готов:", self.stt.where, "| режим:", self.mode)

    def set_device(self, device: str) -> None:
        """настройки → Голос → «Распознавание речи»: новую модель грузим в фоне, старая слушает, пока новая не готова"""
        if device == self.stt.device or not self._switching.acquire(blocking=False):
            return
        try:
            new = _Stt(self.s.get("stt_model", "large-v3-turbo"), self.log, device)
            self.stt = new
            self.log("слух переключён:", new.where)
        except Exception as e:
            self.log("не вышло переключить распознавание:", e)
        finally:
            self._switching.release()

    def _cb(self, indata, frames, t, status) -> None:  # поток звука
        self.q.put(indata[:, 0].copy())

    def run(self) -> None:
        """Микрофон открыт, только пока режим не «выключен» (иначе Windows честно показывает «микрофон занят»).
        Гарнитуру выдернули / устройство пропало — не умираем молча, а пробуем снова."""
        import sounddevice as sd

        while True:
            if self.mode == "off":
                time.sleep(0.3)
                continue
            try:
                while not self.q.empty():
                    self.q.get_nowait()
                self._listen(sd)
                if self.reopen:
                    self.reopen = False
                    self.log("микрофон: переключаюсь на", self.s.get("mic_device") or "микрофон Windows по умолчанию")
                else:
                    self.log("микрофон отпущен (режим «выключен»)")
            except Exception as e:
                self.log("микрофон отвалился, пробую снова через 3 с:", type(e).__name__, e)
                self.send({"t": "hear", "on": False})
                time.sleep(3)
                try:  # PortAudio видит новые устройства только после перезапуска
                    sd._terminate()
                    sd._initialize()
                except Exception:
                    pass

    def _listen(self, sd) -> None:
        ring = np.zeros(SR, dtype=np.float32)  # последняя секунда
        pre = []  # до-запись 0.4 с (начало фразы)
        rec: list[np.ndarray] = []
        speaking = False
        quiet_for = 0.0
        speech_for = 0.0
        voiced = 0.0
        barged = False
        over = False  # фраза началась, когда она говорила (ответ поверх неё)
        ducked = False
        n = 0
        ptt_was = False
        empty = 0
        with sd.InputStream(samplerate=SR, channels=1, dtype="float32", blocksize=BLOCK, callback=self._cb,
                            device=_device_index(sd, str(self.s.get("mic_device") or ""))):
            while True:
                try:
                    blk = self.q.get(timeout=1)
                except queue.Empty:
                    if self.mode == "off":
                        return
                    empty += 1
                    if empty >= 5:
                        raise RuntimeError("звук с микрофона не идёт")
                    continue
                empty = 0
                if self.reopen:
                    return
                if self.mode == "off":
                    if speaking:
                        self.send({"t": "hear", "on": False})
                    return
                ring = np.concatenate([ring[len(blk) :], blk])
                n += 1
                ptt = _keys_down(*ptt_vks(str(self.s.get("ptt_key") or "Control+Alt+T")))
                if self.mode == "ptt":
                    if ptt and not ptt_was:
                        rec = list(pre)
                        speaking = True
                        self.send({"t": "hear", "on": True})
                        self.post(self.talk.warm)
                        if self.her_speaking:
                            self.post(self.talk.stop, "barge")
                    ptt_was = ptt
                    if speaking:
                        rec.append(blk)
                        if not ptt:
                            speaking = False
                            self._finish(rec, force=True)
                            rec = []
                    pre = (pre + [blk])[-12:]
                    continue
                # режим «по имени»: детектор речи на последних ~0.6 с, раз в 2 блока
                if n % 2 == 0:
                    p = self.vad.prob(ring[-int(SR * 0.6) :])
                else:
                    p = None
                pre = (pre + [blk])[-12:]
                if not speaking:
                    if p is not None and p > 0.55:
                        speaking = True
                        rec = list(pre)
                        quiet_for = 0.0
                        speech_for = 0.0
                        voiced = 0.0
                        barged = False
                        over = self.her_speaking
                        self.send({"t": "hear", "on": True})
                        self.post(self.talk.warm)
                        # говоришь поверх неё (гарнитура) — она приглушает голос и слушает; с колонками так нельзя — это может быть её же голос
                        if self.her_speaking and not self.s.get("speakers"):
                            ducked = True
                            self.send({"t": "duck", "on": True})
                    continue
                rec.append(blk)
                dt = len(blk) / SR
                if p is not None:
                    quiet_for = quiet_for + 2 * dt if p < 0.35 else 0.0
                    if p >= 0.5:
                        voiced += 2 * dt  # только время, когда правда звучит голос (не паузы после слов)
                speech_for += dt
                # перебивание: говоришь поверх неё дольше BARGE_SEC (по чистому голосу) — замолкает; короткие «ага», «угу» не в счёт.
                # Раньше считалось вместе с паузой после слов — и любое «ага» обрывало её. С колонками так нельзя — там «Капри, стоп»
                if self.her_speaking and not barged and not self.s.get("speakers") and voiced > BARGE_SEC:
                    barged = True
                    self.post(self.talk.stop, "barge")
                if quiet_for > END_PAUSE or speech_for > 20:
                    speaking = False
                    if ducked:
                        ducked = False
                        self.send({"t": "duck", "on": False})
                    self._finish(rec, force=False, over=over)
                    rec = []

    def _finish(self, rec: list[np.ndarray], force: bool, over: bool = False) -> None:
        self.send({"t": "hear", "on": False})
        audio = np.concatenate(rec) if rec else np.zeros(0, dtype=np.float32)
        if len(audio) < SR * 0.35:
            return
        threading.Thread(target=self._recognize, args=(audio, force, over), daemon=True).start()

    def in_talk(self, over: bool = False) -> bool:
        """идёт разговор: она думает или говорит, или замолчала меньше REPLY_WINDOW назад — можно без имени"""
        now = time.monotonic()
        return (over or self.her_speaking or now - self.her_stopped_at < REPLY_WINDOW
                or now < getattr(self.talk, "reply_until", 0.0) or bool(getattr(self.talk, "thinking", lambda: False)()))

    def _recognize(self, audio: np.ndarray, force: bool, over: bool = False) -> None:
        t0 = time.monotonic()
        try:
            text = self.stt(audio)
        except Exception as e:
            self.log("распознавание упало:", e)
            return
        text = text.strip()
        if not text or JUNK.match(text) or len(re.sub(r"\W", "", text)) < 2:
            return
        # колонки: пока она говорит и секунду после — слышим её же; принимаем только «стоп» и не её слова
        if self.s.get("speakers") and not force:
            echo_time = self.her_speaking or time.monotonic() - self.her_stopped_at < 1.2
            if (echo_time and not STOPW.search(text)) or self.talk.echo_of_me(text):
                self.log(f"похоже на моё эхо, пропускаю: «{text}»")
                return
        # «стоп», «хватит», «подожди» — замолкает сразу, кому бы это ни было сказано
        if self.her_speaking and STOPW.search(text):
            self.post(self.talk.stop, "barge")
        named = force or bool(WAKE.search(text))
        maybe = not named and self.in_talk(over)
        self.log(f"услышала за {time.monotonic() - t0:.2f}s: «{text}»" + ("" if named else " (может, мне)" if maybe else " (не мне)"))
        if named:
            self.post(self.talk.user, text, "voice")
        elif maybe:
            self.post(self.talk.user, text, "voice", True)
