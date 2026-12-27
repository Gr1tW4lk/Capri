"""Сборка установщика Капри: мозг (PyInstaller) + лицо (electron-vite) → «Капри Setup.exe» (electron-builder, NSIS).

    tools/.venv/Scripts/python.exe tools/release/build.py            # публичная сборка: без чужой музыки и без ключей
    tools/.venv/Scripts/python.exe tools/release/build.py --personal # своя: с треком «High Forever» (не выкладывать!)
    ... --skip-core   # мозг уже собран — только лицо и установщик

Мозг собирается в отдельном окружении core/.venv-build — без библиотек CUDA (2 ГБ): у подписчиков речь распознаёт
лёгкая модель на процессоре. Ключ OpenRouter в сборку не попадает никогда: .env не копируется, файлы проверяются в конце.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CORE = ROOT / "core"
APP = ROOT / "app"
DIST = ROOT / "dist"
BVENV = CORE / ".venv-build"
BPY = BVENV / "Scripts" / "python.exe"
DEV_PY = CORE / ".venv" / "Scripts" / "python.exe"
NPX = "npx.cmd"
PUBLIC_MUSIC = "intro_theme"          # своя тема появления (tools/release/make_theme.py) — её можно раздавать
PERSONAL_MUSIC = "intro_high_forever"  # трек автора: только для себя (ТЗ, раздел 10)

# что мозгу нужно в сборке; nvidia-* (видеокарта) — нет
SKIP = re.compile(r"^(nvidia-|capri-core|pyinstaller)", re.I)


def run(cmd: list[str], cwd: Path, env: dict | None = None) -> None:
    print("›", " ".join(str(c) for c in cmd), flush=True)
    subprocess.run([str(c) for c in cmd], cwd=cwd, env=env, check=True)


def build_venv() -> None:
    if not BPY.exists():
        run(["uv", "venv", str(BVENV), "--python", "3.12"], CORE)
    # те же версии, что в рабочем окружении мозга, — берутся из кэша uv, без новых скачиваний
    frozen = subprocess.run(["uv", "pip", "freeze", "--python", str(DEV_PY)], capture_output=True, text=True, check=True).stdout
    reqs = [l for l in frozen.splitlines() if l.strip() and not l.startswith(("-e", "#")) and not SKIP.match(l)]
    req = CORE / "build" / "requirements.txt"
    req.parent.mkdir(exist_ok=True)
    req.write_text("\n".join(reqs + ["pyinstaller>=6.11"]) + "\n", encoding="utf-8")
    run(["uv", "pip", "install", "--python", str(BPY), "-r", str(req)], CORE)


def build_core() -> Path:
    build_venv()
    out = CORE / "build" / "dist"
    run([BPY, "-m", "PyInstaller", "launch.py", "--name", "capri-core", "--onedir", "--console", "--noconfirm", "--clean",
         "--distpath", out, "--workpath", CORE / "build" / "work", "--specpath", CORE / "build",
         "--paths", CORE,
         "--collect-submodules", "capri_core",
         "--collect-all", "playwright",
         "--collect-data", "faster_whisper",
         "--collect-binaries", "ctranslate2",
         "--collect-all", "sounddevice",
         "--collect-all", "fastembed",
         "--collect-submodules", "uiautomation",
         "--collect-submodules", "winrt",
         "--hidden-import", "win32com.client", "--hidden-import", "pythoncom",
         "--exclude-module", "tkinter", "--exclude-module", "nvidia",
         ], CORE)
    exe = out / "capri-core" / "capri-core.exe"
    if not exe.exists():
        sys.exit("мозг не собрался")
    return exe.parent


def builder_config(core_dir: Path, personal: bool) -> Path:
    music_out = [] if personal else [f"!music/{PERSONAL_MUSIC}*"]
    cfg = {
        "appId": "ru.capri.companion",
        "productName": "Капри",
        "executableName": "Capri",
        "copyright": "Капри — фан-проект",
        "directories": {"output": str(DIST), "buildResources": "build"},
        "files": ["out/**", "package.json"],
        "asarUnpack": ["node_modules/koffi/**"],
        "extraResources": [
            {"from": str(ROOT / "assets"), "to": "assets", "filter": ["**/*", *music_out]},
            {"from": str(core_dir), "to": "core", "filter": ["**/*"]},
        ],
        "win": {"target": [{"target": "nsis", "arch": ["x64"]}], "icon": str(ROOT / "assets" / "capri" / "icon_256.png"),
               "signAndEditExecutable": True},
        "nsis": {
            "oneClick": False, "perMachine": False, "allowToChangeInstallationDirectory": True,
            "createDesktopShortcut": True, "createStartMenuShortcut": True, "shortcutName": "Капри",
            "installerLanguages": ["ru_RU"], "language": "1049", "deleteAppDataOnUninstall": False,
            "artifactName": "Kapri-Setup-${version}" + ("-personal" if personal else "") + ".${ext}",
        },
        "npmRebuild": False,
        # Electron — уже установленный в app/node_modules, без повторного скачивания
        "electronDist": str(APP / "node_modules" / "electron" / "dist"),
    }
    p = APP / "build" / "builder.json"
    p.parent.mkdir(exist_ok=True)
    p.write_text(json.dumps(cfg, ensure_ascii=False, indent=1), encoding="utf-8")
    return p


def check(personal: bool) -> None:
    """в сборку не должно попасть: .env, ключи, чужая музыка, кадры аниме"""
    unpacked = DIST / "win-unpacked"
    bad = []
    for f in unpacked.rglob("*"):
        if not f.is_file():
            continue
        n = f.name.lower()
        if n == ".env" or n == "key.bin" or (not personal and PERSONAL_MUSIC in n) or "серии" in str(f).lower():
            bad.append(str(f))
            continue
        if f.stat().st_size < 30_000_000 and f.suffix.lower() in ("", ".json", ".txt", ".js", ".py", ".pyc", ".cfg", ".ini", ".env", ".toml", ".yml", ".html", ".asar"):
            if b"sk-or-v1-" in f.read_bytes():
                bad.append(f"{f} (похоже на ключ)")
    if bad:
        print("\n".join(bad))
        sys.exit("В сборку попало лишнее — установщик не выкладывать!")
    print("проверка: ключей, .env и чужой музыки в сборке нет")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--personal", action="store_true")
    ap.add_argument("--skip-core", action="store_true")
    ap.add_argument("--dir", action="store_true", help="только папка dist/win-unpacked, без установщика (для проверок)")
    a = ap.parse_args()
    if not a.personal and not (ROOT / "assets" / "music" / f"{PUBLIC_MUSIC}.ogg").exists():
        sys.exit("нет своей темы появления: tools/release/make_theme.py")
    core_dir = CORE / "build" / "dist" / "capri-core"
    if not a.skip_core or not core_dir.exists():
        core_dir = build_core()
    run([NPX, "electron-vite", "build"], APP)
    if (DIST / "win-unpacked").exists():
        shutil.rmtree(DIST / "win-unpacked")
    env = dict(os.environ, CSC_IDENTITY_AUTO_DISCOVERY="false")  # подписи кода нет — не ищем сертификаты
    run([NPX, "electron-builder", "--win", "--x64", *(["--dir"] if a.dir else []), "--config", builder_config(core_dir, a.personal)], APP, env)
    check(a.personal)
    for f in sorted(DIST.glob("*.exe")):
        print(f"готово: {f}  {f.stat().st_size / 1e6:.0f} МБ")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
