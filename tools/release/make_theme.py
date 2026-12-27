"""Своя тема появления Капри — для публичной сборки вместо «High Forever» (чужой трек раздавать нельзя, ТЗ раздел 10).

Всё синтезируется кодом, без сэмплов: неоновый синтвейв, ля минор, 110 BPM.
  0–6.8 с  «загрузка»: на каждую долю — пиксельный «блип» всё выше (под него на экране заполняется полоска),
           арпеджио открывается фильтром, подъём шума, дробь малого барабана, на последней доле — обрыв;
  6.8 с    дроп: удар, тарелка, бочка «четыре на пол», бас с «качелями» от бочки, широкий пэд и «чиповая» мелодия;
  конец    арпеджио и пэд, затухание.
Пишет assets/music/intro_theme.ogg и intro_theme.beats.json (доли, сильные доли, дроп — как у прежнего трека).

    tools/.venv/Scripts/python.exe tools/release/make_theme.py
"""
from __future__ import annotations

import json
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt, sosfilt_zi

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "assets" / "music"
FFMPEG = Path.home() / "AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.0.2-full_build/bin/ffmpeg.exe"

SR = 44100
BPM = 110.0
BEAT = 60 / BPM
BAR = 4 * BEAT
LEAD_IN = 0.25                 # тишина до первой доли, чтобы первый «блип» не съелся
INTRO_BARS = 3                 # 12 долей «загрузки»
NBARS = 14
DROP = LEAD_IN + INTRO_BARS * BAR
LEN = LEAD_IN + NBARS * BAR + 2.0
N = int(SR * LEN)
rng = np.random.default_rng(20261112)

NOTE = {"C": 0, "C#": 1, "D": 2, "D#": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "G#": 8, "A": 9, "A#": 10, "B": 11}


def m(s: str) -> int:
    return 12 * (int(s[-1]) + 1) + NOTE[s[:-1]]


def hz(n: float) -> float:
    return 440.0 * 2 ** ((n - 69) / 12)


def tb(beat: float) -> float:
    """доля от начала → секунды"""
    return LEAD_IN + beat * BEAT


# ---------------------------------------------------------------- фильтры и формы волны
def lp(x, f, order=2):
    return sosfilt(butter(order, min(f, SR * 0.45), "low", fs=SR, output="sos"), x)


def hp(x, f, order=2):
    return sosfilt(butter(order, f, "high", fs=SR, output="sos"), x)


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, min(hi, SR * 0.45)], "band", fs=SR, output="sos"), x)


def sweep(x, cut, kind="low", block=256):
    """фильтр с меняющейся частотой среза (cut — массив частот на каждый отсчёт)"""
    y = np.zeros_like(x)
    zi = None
    for i in range(0, len(x), block):
        f = float(np.clip(cut[min(i, len(cut) - 1)], 40, SR * 0.45))
        sos = butter(2, f, kind, fs=SR, output="sos")
        if zi is None:
            zi = sosfilt_zi(sos) * 0
        y[i:i + block], zi = sosfilt(sos, x[i:i + block], zi=zi)
    return y


def phase(f, n):
    f = np.broadcast_to(np.asarray(f, dtype=float), (n,))
    return np.cumsum(f / SR) + rng.random()


def saw(f, n):
    p = phase(f, n) % 1
    return 2 * p - 1


def square(f, n, duty=0.5):
    p = phase(f, n) % 1
    return np.where(p < duty, 1.0, -1.0)


def env(n, a=0.005, d=0.1, s=0.6, r=0.05, hold=None):
    """ADSR: hold — сколько секунд держать ноту до отпускания"""
    t = np.arange(n) / SR
    hold = (n / SR - r) if hold is None else hold
    e = np.where(t < a, t / max(a, 1e-4), s + (1 - s) * np.exp(-(t - a) / max(d, 1e-4)))
    rel = t > hold
    e[rel] *= np.exp(-(t[rel] - hold) / max(r, 1e-4) * 3)
    return e


# ---------------------------------------------------------------- инструменты
def kick(vel=1.0, n_sec=0.45, punch=1.0):
    n = int(SR * n_sec)
    t = np.arange(n) / SR
    f = 44 + 120 * punch * np.exp(-t / 0.028) + 18 * np.exp(-t / 0.2)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.17)
    click = hp(rng.standard_normal(n), 2500) * np.exp(-t / 0.0025) * 0.35
    return vel * np.tanh(1.8 * (body + click)) * 0.9


def clap(vel=1.0, bright=1.0):
    n = int(SR * 0.4)
    t = np.arange(n) / SR
    e = np.zeros(n)
    for k, d in enumerate((0.0, 0.009, 0.019)):
        on = t >= d
        e[on] += np.exp(-(t[on] - d) / 0.007) * (0.55 if k < 2 else 1.0)
    on = t >= 0.019
    e[on] += 0.45 * np.exp(-(t[on] - 0.019) / 0.11)
    x = bp(rng.standard_normal(n), 800 * bright, 7000 * bright) * e
    tone = np.sin(2 * np.pi * 185 * bright * t) * np.exp(-t / 0.045) * 0.35
    return vel * (x * 0.9 + tone)


def hat(vel=1.0, dec=0.032):
    n = int(SR * 0.15)
    t = np.arange(n) / SR
    return vel * hp(rng.standard_normal(n), 7500, 4) * np.exp(-t / dec) * 0.8


def crash(vel=1.0):
    n = int(SR * 2.4)
    t = np.arange(n) / SR
    x = hp(rng.standard_normal(n), 3800, 2) * (np.exp(-t / 0.75) * 0.8 + 0.2 * np.exp(-t / 0.05))
    return vel * x * 0.55


def supersaw(notes, n, cents=(-24, -14, -6, 0, 6, 14, 24)):
    x = np.zeros(n)
    for note in notes:
        for c in cents:
            x += saw(hz(note + c / 100), n)
    return x / (len(notes) * len(cents)) * 2.2


def chip(x, hold=3, bits=6):
    """«ИИ из чипа»: грубее по времени и по уровню"""
    y = np.repeat(x[::hold], hold)[: len(x)]
    q = 2 ** (bits - 1)
    return np.round(y * q) / q


def blip(note, vel=1.0, strong=False):
    n = int(SR * (0.16 if strong else 0.09))
    t = np.arange(n) / SR
    f = hz(note) * (1 + 0.5 * np.exp(-t / 0.006))
    x = 0.6 * square(f, n, 0.25) + 0.4 * np.sin(2 * np.pi * np.cumsum(f) / SR)
    x = chip(x, 2, 5) * np.exp(-t / (0.05 if strong else 0.028))
    if strong:
        x += hp(rng.standard_normal(n), 5000) * np.exp(-t / 0.01) * 0.25
    return vel * x


# ---------------------------------------------------------------- партитура
CHORDS_INTRO = [["A3", "C4", "E4"], ["F3", "A3", "C4"], ["G3", "B3", "D4"]]
CHORDS = [["A3", "C4", "E4"], ["F3", "A3", "C4"], ["C4", "E4", "G4"], ["G3", "B3", "D4"]]
ROOTS = {"A": "A1", "F": "F1", "C": "C2", "G": "G1"}

# мелодия: (восьмая в такте, нота, длина в восьмых) — по аккордам Am F C G
HOOK = [
    [(0, "E5", 2), (2, "A5", 1), (3, "G5", 1), (4, "E5", 2), (6, "D5", 1), (7, "E5", 1)],
    [(0, "C5", 3), (3, "A4", 1), (4, "C5", 2), (6, "D5", 2)],
    [(0, "E5", 2), (2, "G5", 1), (3, "E5", 1), (4, "C5", 2), (6, "D5", 1), (7, "E5", 1)],
    [(0, "D5", 3), (3, "B4", 1), (4, "D5", 2), (6, "G5", 2)],
]
HOOK_B = [
    [(0, "A5", 2), (2, "G5", 1), (3, "E5", 1), (4, "G5", 2), (6, "A5", 1), (7, "C6", 1)],
    [(0, "A5", 3), (3, "F5", 1), (4, "E5", 2), (6, "C5", 2)],
    [(0, "E5", 2), (2, "G5", 1), (3, "C6", 1), (4, "B5", 2), (6, "G5", 1), (7, "E5", 1)],
    [(0, "D5", 2), (2, "B4", 2), (4, "G5", 4)],
]
LOAD = ["A4", "C5", "D5", "E5", "G5", "A5", "C6", "D6", "E6", "G6", "A6", "C7"]  # 12 долей «загрузки» — всё выше

L = {k: np.zeros(N) for k in ("kick", "clap", "hat", "bass", "pad", "arp", "lead", "fx", "blip", "crash")}
PAN: dict[str, list[tuple[int, np.ndarray, float]]] = {"hat": []}
hits: list[dict] = []


def put(bus: str, sec: float, x: np.ndarray) -> None:
    i = int(sec * SR)
    if i >= N:
        return
    j = min(N, i + len(x))
    L[bus][i:j] += x[: j - i]


def chord_at(bar: int) -> list[str]:
    return CHORDS_INTRO[bar] if bar < INTRO_BARS else CHORDS[(bar - INTRO_BARS) % 4]


# «загрузка»: блипы на долях
for b in range(12):
    put("blip", tb(b), blip(m(LOAD[b]), 0.8 + 0.2 * (b / 11), strong=b % 4 == 0))

# пэд: целые такты, в «загрузке» тише
for bar in range(NBARS):
    notes = [m(x) for x in chord_at(bar)]
    notes += [notes[0] + 12]
    n = int(SR * (BAR + 0.5))
    x = supersaw(notes, n) * env(n, a=0.25 if bar else 0.9, d=0.6, s=0.8, r=0.35, hold=BAR)
    put("pad", tb(bar * 4), x * (0.9 if bar < INTRO_BARS else 1.0))

# арпеджио шестнадцатыми по нотам аккорда
pattern = [0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1, 0, 2, 4, 6]
for bar in range(NBARS):
    base = [m(x) for x in chord_at(bar)]
    tones = base + [n + 12 for n in base] + [base[0] + 24]
    for k in range(16):
        n = int(SR * BEAT / 4 * 1.6)
        t = np.arange(n) / SR
        note = tones[pattern[k] % len(tones)]
        x = square(hz(note), n, 0.3) * np.exp(-t / 0.085)
        acc = (1.0 if k % 4 == 0 else 0.7) * (1.5 if bar < INTRO_BARS else 1.0)   # в «загрузке» арпеджио — главное
        put("arp", tb(bar * 4 + k / 4), x * acc)

# бас восьмыми: корень и октава, «качается» от бочки
for bar in range(INTRO_BARS, NBARS):
    root = m(ROOTS[chord_at(bar)[0][0]])
    for k in range(8):
        n = int(SR * BEAT / 2)
        t = np.arange(n) / SR
        note = root + (12 if k % 2 else 0)
        f = hz(note)
        x = 0.65 * saw(f, n) + 0.35 * square(f * 0.5, n)
        x = lp(x, 1100 if k % 2 else 520) * env(n, a=0.003, d=0.12, s=0.55, r=0.03)   # октава — ярче
        x += 0.55 * np.sin(2 * np.pi * np.cumsum(np.full(n, f)) / SR) * env(n, a=0.003, d=0.2, s=0.7, r=0.03)
        put("bass", tb(bar * 4 + k / 2), x)

# барабаны после дропа: бочка «четыре на пол», хлопок на 2 и 4, хэты на слабые восьмые (в конце — шестнадцатые)
last_drum_bar = NBARS - 2
for bar in range(INTRO_BARS, last_drum_bar + 1):
    for q in range(4):
        beat = bar * 4 + q
        put("kick", tb(beat), kick(1.0))
        hits.append({"t": round(tb(beat), 3), "s": 1.0 if q == 0 else 0.85})
        if q in (1, 3):
            put("clap", tb(beat), clap(0.9))
            hits.append({"t": round(tb(beat), 3), "s": 0.7})
        put("hat", tb(beat + 0.5), hat(0.9))
        if bar >= INTRO_BARS + 4:
            put("hat", tb(beat + 0.25), hat(0.35, 0.02))
            put("hat", tb(beat + 0.75), hat(0.35, 0.02))
# хэты в последнем такте «загрузки» + дробь хлопков, ускоряется к дропу
for k in range(8):
    put("hat", tb(8 + k / 2 + 0.5), hat(0.45 + 0.05 * k))
roll = [8 + k / 2 for k in range(4)] + [10 + k / 4 for k in range(4)] + [11 + k / 8 for k in range(7)]
for i, b in enumerate(roll):
    put("clap", tb(b), clap(0.25 + 0.6 * i / len(roll), 1.0 + 0.5 * i / len(roll)))

# мелодия с дропа: 8 тактов (основной мотив, потом вариация)
for i in range(8):
    bar = INTRO_BARS + i
    phrase = (HOOK if i < 4 else HOOK_B)[i % 4]
    for step, note, length in phrase:
        n = int(SR * (length * BEAT / 2 + 0.12))
        t = np.arange(n) / SR
        f0 = hz(m(note))
        vib = 1 + 0.009 * np.sin(2 * np.pi * 5.6 * t) * np.clip((t - 0.12) / 0.2, 0, 1)
        x = 0.55 * square(f0 * vib, n, 0.5) + 0.45 * saw(f0 * vib * 1.003, n)
        x = 0.55 * x + 0.45 * chip(x, 3, 6)
        x = lp(x, 5200) * env(n, a=0.006, d=0.18, s=0.72, r=0.08, hold=length * BEAT / 2 - 0.02)
        put("lead", tb(bar * 4 + step / 2), x)

# эффекты: подъём шума и тона к дропу, удар на дропе, «спуск» после
rise_from, rise_to = tb(4.0), DROP - BEAT / 8
n = int(SR * (rise_to - rise_from))
t = np.arange(n) / SR
u = t / t[-1]
noise = sweep(rng.standard_normal(n), 300 * (30 ** u), "low") * (u ** 2) * 0.55
tone = np.sin(2 * np.pi * np.cumsum(180 * (7 ** u)) / SR) * (u ** 3) * 0.18
put("fx", rise_from, noise + tone)
n = int(SR * 2.2)
t = np.arange(n) / SR
boom = np.sin(2 * np.pi * np.cumsum(38 + 60 * np.exp(-t / 0.05)) / SR) * np.exp(-t / 0.6) * 0.9
put("fx", DROP, boom)
put("kick", DROP, kick(1.15, 0.6, 1.4))
put("crash", DROP, crash(1.0))
put("crash", tb(INTRO_BARS * 4 + 16), crash(0.6))  # вторая тарелка — на вариации мотива
n = int(SR * BAR)
t = np.arange(n) / SR
u = t / t[-1]
put("fx", DROP, sweep(rng.standard_normal(n), 9000 * (0.02 ** u), "low") * (1 - u) ** 2 * 0.3)
hits.insert(0, {"t": round(DROP, 3), "s": 1.0})

# ---------------------------------------------------------------- микс
time_ = np.arange(N) / SR
# «качели»: пэд и бас приседают от каждой бочки
duck = np.ones(N)
for h in hits:
    i = int(h["t"] * SR)
    k = np.arange(N - i) / SR
    duck[i:] = np.minimum(duck[i:], 1 - 0.65 * np.exp(-k / 0.11))
L["pad"] *= duck
L["bass"] *= 0.35 + 0.65 * duck
# пэд и арпеджио в «загрузке» открываются фильтром
open_ = np.clip((time_ - LEAD_IN) / (DROP - LEAD_IN), 0, 1)
L["arp"] = sweep(L["arp"], np.where(time_ < DROP, 350 * (14 ** open_), 4200), "low")
L["pad"] = sweep(L["pad"], np.where(time_ < DROP, 300 * (8 ** open_), 2600), "low")
# обрыв перед дропом: на последнюю тридцать вторую всё замолкает, кроме подъёма
gap = (time_ >= DROP - BEAT / 8) & (time_ < DROP)
for k in ("pad", "arp", "blip", "hat", "clap"):
    L[k][gap] *= 0.0


def delay(x, sec, fb, n_taps=6):
    d = int(sec * SR)
    y = x.copy()
    for k in range(1, n_taps):
        y[d * k:] += x[: N - d * k] * fb ** k
    return y


def reverb_ir(seed, sec=1.6):
    r = np.random.default_rng(seed)
    n = int(SR * sec)
    t = np.arange(n) / SR
    return lp(r.standard_normal(n) * np.exp(-t / 0.42), 6000) * 0.012


# стерео: середина — бочка, бас, хлопок, мелодия; арпеджио «пинг-понгом»; хэты и пэд — шире
dot8 = BEAT * 0.75
arp_l = L["arp"] + 0.0
arp_r = np.zeros(N)
d = int(dot8 * SR)
arp_r[d:] += L["arp"][:-d] * 0.55
arp_l[2 * d:] += L["arp"][: -2 * d] * 0.32
lead = delay(L["lead"], dot8, 0.28)

mix = {
    "kick": 0.85, "clap": 0.42, "hat": 0.16, "bass": 0.36, "pad": 0.2, "lead": 0.32, "fx": 0.4, "blip": 0.62, "crash": 0.22,
}
center = sum(L[k] * v for k, v in mix.items() if k not in ("pad", "hat", "lead")) + lead * mix["lead"]
left = center + arp_l * 0.17 + L["pad"] * mix["pad"] * 1.1 + L["hat"] * mix["hat"] * 0.7
right = center + arp_r * 0.17 + L["pad"] * mix["pad"] * 0.9 + L["hat"] * mix["hat"] * 1.0
right[: N - 220] += L["pad"][220:] * mix["pad"] * 0.25   # ширина пэда
send = L["pad"] * 0.5 + lead * 0.6 + L["clap"] * 0.5 + L["blip"] * 0.6 + L["arp"] * 0.3
left += fftconvolve(send, reverb_ir(1))[:N]
right += fftconvolve(send, reverb_ir(2))[:N]

st = np.stack([left, right])
st = np.stack([hp(c, 28) for c in st])
# затухание: последние два такта и хвост
fade_from = tb((NBARS - 2) * 4)
st *= np.clip(1 - (time_ - fade_from) / (LEN - 0.4 - fade_from), 0, 1) ** 1.6
st = np.tanh(1.25 * st / np.max(np.abs(st))) / np.tanh(1.25)
st *= 0.64 / np.max(np.abs(st))   # ≈ −14 LUFS, как у прежнего трека: громкость в настройках значит то же самое
# хвост, в котором почти тишина, отрезаем
loud = np.where(np.max(np.abs(st), axis=0) > 0.003)[0]
end = min(N, loud[-1] + int(0.2 * SR))
st = st[:, :end]
dur = end / SR

# ---------------------------------------------------------------- файлы
OUT.mkdir(parents=True, exist_ok=True)
wav = OUT / "_intro_theme.wav"
with wave.open(str(wav), "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((st.T * 32767).astype(np.int16).tobytes())
ogg = OUT / "intro_theme.ogg"
subprocess.run([str(FFMPEG), "-y", "-loglevel", "error", "-i", str(wav), "-c:a", "libvorbis", "-q:a", "5", str(ogg)], check=True)
wav.unlink()

beats = [round(tb(b), 3) for b in range(int((dur - LEAD_IN) / BEAT) + 1)]
rms = np.sqrt(np.convolve(np.mean(st ** 2, axis=0), np.ones(SR // 20) / (SR // 20), "same"))[:: SR // 20]
meta = {
    "source": "Тема Капри — синтезирована кодом (tools/release/make_theme.py), можно раздавать",
    "tempo_bpm": BPM,
    "beats": beats,
    "downbeats": [b for i, b in enumerate(beats) if i % 4 == 0],
    "hits": sorted(hits, key=lambda h: h["t"]),
    "drop": round(DROP, 3),
    "energy_20hz": [round(float(v), 3) for v in rms / rms.max()],
    "duration": round(dur, 2),
}
(OUT / "intro_theme.beats.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8")
print(f"тема: {dur:.1f} с, дроп на {DROP:.2f} с, {ogg.stat().st_size // 1024} КБ → {ogg}")
