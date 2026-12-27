# Сборка Капри 0.7.0

Если хочется просто запустить Капри, скачайте [готовый установщик для Windows x64](https://github.com/Gr1tW4lk/Capri/releases/latest).

## Среда разработки

Для сборки нужны Windows x64, Git, Node.js 24 с npm, Python 3.12 и uv. Выполняйте команды в PowerShell из корня свежей копии проекта. На первом запуске понадобится интернет для загрузки зависимостей.

```powershell
git clone https://github.com/Gr1tW4lk/Capri.git
Set-Location Capri
uv venv core\.venv --python 3.12
uv pip install --python core\.venv\Scripts\python.exe -r core\requirements-windows.txt
npm.cmd --prefix app ci
npm.cmd --prefix app run typecheck
npm.cmd --prefix app run build
```

Файл `core/requirements-windows.txt` содержит версии из окружения для сборки под Windows, включая FastEmbed, UI Automation и компоненты WinRT. Для запуска готовых спрайтов и музыки генераторы не нужны.

## Запуск

```powershell
.\core\.venv\Scripts\python.exe -m compileall -q core\capri_core
& '.\Запустить Капри.cmd'
```

Если меняли интерфейс, сначала повторите `npm.cmd --prefix app run build`. Для разработки с автоматической перезагрузкой есть `npm.cmd --prefix app run dev`.

Ключ для запуска не требуется. Если нужен отдельный профиль для тестов, до запуска задайте переменную `$env:CAPRI_DATA = Join-Path $PWD '.cache\test-profile'`. Настройки, журнал и память будут храниться там.

## Установщик

```powershell
.\core\.venv\Scripts\python.exe tools\release\build.py
```

Скрипт собирает Python-процесс с помощью PyInstaller, затем интерфейс и установщик NSIS. При первом запуске electron-builder может загрузить дополнительные инструменты. Готовый файл для этой версии — `dist\Kapri-Setup-0.7.0.exe`. Для проверки собранного процесса без установки используйте встроенную диагностику.

```powershell
.\dist\win-unpacked\resources\core\capri-core.exe --selfcheck
```

Проверка распознавания использует локальный кэш моделей. Если модель ещё не загрузилась, этот пункт диагностики может сообщить об отсутствии файлов. При обычном запуске приложение запрашивает модель автоматически.

## Структура

- [app/src](../app/src) — интерфейс, меню у часов, окно чата и отрисовка персонажа.
- [core/capri_core](../core/capri_core) — команды, память, голос, обработка экрана и действия.
- [assets](../assets) — значки и музыкальная тема.
- [tools/model/fable](../tools/model/fable) — исходные рисунки в коде и экспорт частей модели.
- [tools/release](../tools/release) — сборка установщика и генератор музыкальной темы.
