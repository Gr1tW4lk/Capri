# Авторы и компоненты

**Капри** — бесплатное фанатское приложение для Windows от **ФРУТЗИ** ([Gr1tW4lk](https://github.com/Gr1tW4lk)).

[YouTube](https://www.youtube.com/@Frutz1i) · [Telegram](https://t.me/cort1cal)

## Персонаж и звук

- Графика Капри, позы, реакции, реплики и звуковые эффекты созданы для проекта. [Генератор модели](tools/model/fable) и [анимации](app/src/renderer/character/anims.ts) лежат в репозитории.
- В установщике звучит оригинальная [тема появления Капри](tools/release/make_theme.py). В настройках можно выбрать собственный трек.
- Для локальных ответов используются голоса Windows. Для онлайн-озвучки выбран голос [«Энергичная Девушка»](https://fish.audio/m/09f3f59b50254dc29f419fde998fd474) из библиотеки Fish Audio. Автор голоса на платформе — VaRyA тарабрина.

## Технологии

- Интерфейс и сборка — Electron, TypeScript, electron-vite, electron-builder и Koffi. Версии пакетов указаны в [package-lock.json](app/package-lock.json).
- Распознавание речи — faster-whisper, CTranslate2 и Silero VAD. Поиск по памяти — FastEmbed и многоязычная MiniLM.
- Работа с Windows, браузером и звуком — pywin32, UI Automation, Playwright, MSS и sounddevice. [Список зависимостей для Windows](core/requirements-windows.txt).
- Подключение к языковым моделям и облачному голосу доступно через OpenRouter. Для языковой модели можно настроить другой совместимый API.

Приложение можно бесплатно скачать и использовать на своём компьютере. Сторонние библиотеки, модели и онлайн-сервисы распространяются и работают на условиях их авторов. В папке установленного приложения находятся уведомления Electron и Chromium.
