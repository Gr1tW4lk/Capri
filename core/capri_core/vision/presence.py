"""Что она знает о носителе без нейросети: созвон (микрофон занят другой программой), режим фокуса Windows,
презентация/полноэкранное приложение, что играет в системе (SMTC: трек, видео). Всё локально."""
from __future__ import annotations

import ctypes
import winreg
from dataclasses import dataclass

MIC_KEY = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone"
# свои — не в счёт (её слух — это python, лицо — electron)
SELF = ("python", "electron", "capri")
# запись экрана и стримы держат микрофон, но это не созвон: носитель снимает видео (NVIDIA ShadowPlay — nvcontainer,
# OBS, Xbox Game Bar, Bandicam, Medal, ShareX…) — а она в кадре
RECORDERS = ("nvcontainer", "nvidia share", "nvsphelper", "obs64", "obs32", "obs.exe", "streamlabs", "xsplit", "bandicam", "medal",
             "sharex", "gamebar", "xboxgamebar", "broadcastdvr", "action_x64", "camtasia", "fraps", "dxtory", "geforce", "radeon", "amdrsserv",
             "rundll32")  # rundll32 — «Проверка микрофона» в настройках звука Windows


def is_recorder(exe: str) -> bool:
    return any(r in exe.lower() for r in RECORDERS)


def mic_users() -> list[str]:
    """Программы, которые прямо сейчас держат микрофон (кроме неё самой): созвон или запись видео (см. is_recorder)."""
    out: list[str] = []
    for sub in ("", "\\NonPackaged"):
        try:
            k = winreg.OpenKey(winreg.HKEY_CURRENT_USER, MIC_KEY + sub)
        except OSError:
            continue
        i = 0
        while True:
            try:
                name = winreg.EnumKey(k, i)
            except OSError:
                break
            i += 1
            if name == "NonPackaged":
                continue
            try:
                kk = winreg.OpenKey(k, name)
                start, _ = winreg.QueryValueEx(kk, "LastUsedTimeStart")
                stop, _ = winreg.QueryValueEx(kk, "LastUsedTimeStop")
            except OSError:
                continue
            exe = name.split("#")[-1].lower()
            if start and stop == 0 and not any(s in exe for s in SELF):
                out.append(exe)
    return out


def focus_assist() -> int:
    """Режим «Не беспокоить»/фокусировка: 0 — выкл, 1 — только приоритет, 2 — только будильники, -1 — неизвестно."""
    try:
        name = ctypes.c_ulonglong(0x0D83063EA3BF1C75)  # WNF_SHEL_QUIETHOURS_ACTIVE_PROFILE_CHANGED
        stamp = ctypes.c_ulong(0)
        buf = ctypes.c_int(-1)
        size = ctypes.c_ulong(4)
        r = ctypes.windll.ntdll.NtQueryWnfStateData(ctypes.byref(name), None, None, ctypes.byref(stamp), ctypes.byref(buf), ctypes.byref(size))
        return buf.value if r == 0 else -1
    except Exception:
        return -1


def notification_state() -> int:
    """SHQueryUserNotificationState: 2 — полноэкранное, 3 — игра D3D, 4 — презентация, 5 — обычный режим."""
    st = ctypes.c_int(0)
    try:
        ctypes.windll.shell32.SHQueryUserNotificationState(ctypes.byref(st))
    except Exception:
        return 0
    return st.value


@dataclass
class Track:
    app: str = ""
    title: str = ""
    artist: str = ""
    playing: bool = False

    @property
    def key(self) -> str:
        return f"{self.artist}|{self.title}".lower()

    def label(self) -> str:
        if not self.title:
            return ""
        return f"{self.artist} — {self.title}" if self.artist else self.title


class Media:
    """Что играет в системе (Spotify, Яндекс Музыка, YouTube в браузере…) через Windows SMTC."""

    def __init__(self, log) -> None:
        self.log = log
        self.mgr = None
        self.fails = 0
        self.broken = False

    async def now(self) -> Track | None:
        if self.broken:
            return None
        try:
            if self.mgr is None:
                from winrt.windows.media.control import GlobalSystemMediaTransportControlsSessionManager as M

                self.mgr = await M.request_async()
            cur = self.mgr.get_current_session()
            if not cur:
                return Track()
            info = cur.get_playback_info()
            p = await cur.try_get_media_properties_async()
            app = (cur.source_app_user_model_id or "").split("!")[-1].lower()
            self.fails = 0
            return Track(app=app, title=(p.title or "").strip()[:120], artist=(p.artist or "").strip()[:80], playing=int(info.playback_status) == 4)
        except Exception as e:  # нет WinRT / сессия пропала — пробуем ещё, после 5 неудач подряд живём без этого
            self.mgr = None
            self.fails += 1
            if self.fails >= 5:
                self.log("медиа: не читается:", type(e).__name__)
                self.broken = True
            return None
