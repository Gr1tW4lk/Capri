// Окно настроек (ТЗ 3.8), первая версия: голос, музыка, поведение, мозг, система.
// Значения живут в главном процессе (app.json) и в мозге (settings.json); ключ API в окно не возвращается никогда.
type S = Record<string, unknown>
type Fact = { id: number; kind: string; text: string; day: string }
type MemView = { facts?: Fact[]; diary?: { day: string; text: string }[]; relation?: string; hidden?: boolean }
type Api = {
  getSettings(): Promise<S>
  setSetting(k: string, v: unknown): void
  closeSettings(): void
  getMemory?(): Promise<MemView>
  forgetMemory?(what: number | 'all'): void
  saveKey?(key: string): Promise<{ ok: boolean; why?: string }>
  pickTrack?(what: 'pick' | 'clear'): Promise<{ ok: boolean; name?: string; why?: string }>
  getLog?(): Promise<{ time: string; kind: string; text: string; ok: boolean; cost: number }[]>
}
const api = (window as unknown as { capri?: Api }).capri

type Field =
  | { kind: 'switch'; key: string; title: string; hint?: string }
  | { kind: 'select'; key: string; title: string; hint?: string; options: [string, string][]; optionsFrom?: string }
  | { kind: 'button'; key: string; title: string; hint?: string; label: string; value: string }
  | { kind: 'range'; key: string; title: string; hint?: string; min: number; max: number; step: number; fmt: (v: number) => string }
  | { kind: 'info'; key: string; title: string; hint?: string; fmt: (v: unknown) => string }
  | { kind: 'text'; key: string; title: string; hint?: string; placeholder?: string }
  | { kind: 'secret'; key: string; title: string; hint?: string; placeholder?: string }

// голос Fish один — «Энергичная Девушка» (Fish Audio, автор VaRyA тарабрина); см. core/capri_core/config.py VOICE_ID
const FISH_VOICE = '«Энергичная девушка»'

const PAGES: { id: string; title: string; fields: Field[]; note?: string; custom?: (sec: HTMLElement) => void }[] = [
  {
    id: 'voice',
    title: 'Голос',
    fields: [
      { kind: 'select', key: 'mic_mode', title: 'Микрофон', hint: 'Как она тебя слушает', options: [['name', 'Слушать, отвечать на «Капри»'], ['ptt', 'Рация: держи Ctrl+Alt+T'], ['off', 'Выключен']] },
      { kind: 'select', key: 'mic_device', title: 'Какой микрофон', hint: 'Список — из Windows', options: [['', 'Как в Windows (по умолчанию)']], optionsFrom: 'mics' },
      { kind: 'switch', key: 'speakers', title: 'У меня колонки, а не гарнитура', hint: 'Не примет свой голос за твой. Перебить — «Капри, стоп»' },
      { kind: 'select', key: 'stt_device', title: 'Распознавание речи', hint: 'Без видеокарты — лёгкая модель на процессоре', options: [['auto', 'Авто — видеокарта, если есть'], ['gpu', 'Точное — на видеокарте'], ['cpu', 'Лёгкое — на процессоре']] },
      { kind: 'info', key: 'stt_now', title: 'Сейчас слушает', fmt: (v) => String(v || 'микрофон выключен или ещё грузится') },
      { kind: 'switch', key: 'voice_main', title: 'Голос в основном режиме', hint: 'Fish, платно. Выключишь — в основном режиме отвечает только пузырём' },
      { kind: 'switch', key: 'voice_free', title: 'Голос в бесплатном режиме', hint: 'Голос Windows, без интернета. Выключишь — в бесплатном режиме только пузырь' },
      { kind: 'switch', key: 'voice_on', title: 'Звук голоса вообще', hint: 'Общий выключатель, как «Её голос» в трее' },
      { kind: 'select', key: 'tts_engine', title: 'Чем говорит', hint: 'Авто: в основном режиме — Fish, в бесплатном — голос Windows (звучит попроще)', options: [['auto', 'Авто — по режиму'], ['fish', 'Всегда Fish (платно)'], ['windows', 'Всегда голос Windows']] },
      { kind: 'info', key: 'win_voice', title: 'Русский голос Windows', fmt: (v) => (v ? 'есть' : 'не найден — в бесплатном режиме будет только пузырь') },
      { kind: 'info', key: 'voice_fish_name', title: 'Голос Fish', fmt: () => FISH_VOICE },
      { kind: 'button', key: 'voice_sample', title: 'Прослушать', hint: 'Короткая фраза — даже если голос сейчас выключен', label: 'Голос Fish', value: 'fish' },
      { kind: 'button', key: 'voice_sample', title: '', label: 'Голос Windows', value: 'windows' },
      { kind: 'range', key: 'voice_volume', title: 'Громкость голоса', min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
      { kind: 'range', key: 'voice_fx', title: 'Цифровая обработка', hint: 'Хорус и «битый» звук — ИИ из чипа', min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` }
    ],
    note: 'Речь распознаётся у тебя на компьютере: звук никуда не отправляется и не сохраняется. Лёгкая модель (при первом включении скачивается один раз, ~460 МБ) понимает чуть хуже и отвечает на полсекунды дольше, зато работает на любом ПК.'
  },
  {
    id: 'music',
    title: 'Музыка и звук',
    fields: [
      { kind: 'switch', key: 'music', title: 'Музыка при появлении', hint: 'Выключишь — появляется без музыки' },
      { kind: 'switch', key: 'intro_every', title: 'Под музыку при каждом запуске', hint: 'Выключено — только при первом запуске за день. Ctrl+Alt+R — всегда' },
      { kind: 'select', key: 'intro_track', title: 'Трек появления', hint: 'Свой трек — если выбран', options: [['auto', 'Свой трек, если есть'], ['theme', 'Тема Капри']] },
      { kind: 'info', key: 'intro_file', title: 'Свой трек', fmt: (v) => String(v || 'не выбран — играет тема Капри') },
      { kind: 'button', key: 'pick_track', title: '', label: 'Выбрать файл…', value: 'pick' },
      { kind: 'button', key: 'pick_track', title: '', label: 'Убрать свой трек', value: 'clear' },
      { kind: 'button', key: 'play_entrance', title: 'Проверить', hint: 'Появится под музыку, как по Ctrl+Alt+R', label: 'Показать появление', value: '1' },
      { kind: 'range', key: 'music_volume', title: 'Громкость музыки', hint: '100% — так же громко, как её голос на 100%', min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
      { kind: 'switch', key: 'sfx', title: 'Звуковые эффекты', hint: 'Глитчи, щелчки, «бип» в пузыре — тихо и коротко' },
      { kind: 'range', key: 'sfx_volume', title: 'Громкость эффектов', min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` }
    ],
    note: 'Громкость выравнивается сама: любой трек, её голос (Fish и Windows) и эффекты звучат на одном уровне, а пока она говорит, музыка чуть тише. Свой трек (mp3, ogg, m4a, wav, flac) копируется в %APPDATA%\\Capri\\music — доли и дроп она найдёт сама; играет первые ~30 секунд. Тема Капри написана кодом специально для неё — её можно показывать в роликах и стримах; чужую музыку YouTube может пометить Content ID.'
  },
  {
    id: 'look',
    title: 'Внешний вид',
    fields: [
      { kind: 'select', key: 'model', title: 'Моделька', hint: 'Сменишь — она появится заново', options: [['fable', 'Новая — нарисована Fable 5.2'], ['opus', 'Прежняя — от Opus 5.5']] },
      { kind: 'range', key: 'size', title: 'Размер', min: 0.8, max: 1.3, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
      { kind: 'range', key: 'glitch', title: 'Сила глитчей', hint: 'Для слабых ПК и если мигание раздражает', min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
      { kind: 'range', key: 'speed', title: 'Скорость', hint: 'Как быстро ходит и бегает', min: 0.6, max: 1.5, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
      { kind: 'switch', key: 'ghost_cursor', title: 'Призрачный курсор', hint: 'Малиновая стрелка, которой она «делает» действия' },
      { kind: 'select', key: 'display', title: 'Монитор', hint: 'На каком экране она живёт', options: [], optionsFrom: 'displays' }
    ],
    note: 'Обе модельки в приложении — можно переключать и сравнивать. Характер, голос и анимации у них общие.'
  },
  {
    id: 'behavior',
    title: 'Поведение',
    fields: [
      {
        kind: 'select',
        key: 'autonomy_mode',
        title: 'Самостоятельность',
        hint: 'Сколько она делает сама. СТОП переводит в «Тихую»',
        options: [['0', 'Сон'], ['1', 'Тихая'], ['2', 'Живая'], ['3', 'Хаос']]
      },
      { kind: 'switch', key: 'chaos', title: 'Шалости', hint: 'Стирает строчки (и возвращает), трясёт окна. В «Хаосе» — всегда' },
      { kind: 'switch', key: 'tug', title: 'Тянуть курсор в «Хаосе»', hint: 'Изредка утаскивает твой курсор к себе. Двинешь мышь — сразу отпускает' },
      { kind: 'switch', key: 'scenes', title: 'Большие сцены', hint: 'Крупно в углу, окно с лицом, выглядывания' },
      { kind: 'switch', key: 'game_mode', title: 'Игровой режим', hint: 'В игре на весь экран остаётся на связи — плашка с лицом в углу. Выключишь — прячется' },
      { kind: 'switch', key: 'quiet_hours', title: 'Тихие часы', hint: 'В это время — без голоса и звуков, сама ничего не затевает, отвечает пузырём' },
      { kind: 'select', key: 'quiet_from', title: 'Тихо с', options: [['0', '00:00'], ['1', '01:00'], ['2', '02:00'], ['3', '03:00'], ['4', '04:00'], ['5', '05:00'], ['6', '06:00'], ['7', '07:00'], ['8', '08:00'], ['9', '09:00'], ['10', '10:00'], ['11', '11:00'], ['12', '12:00'], ['13', '13:00'], ['14', '14:00'], ['15', '15:00'], ['16', '16:00'], ['17', '17:00'], ['18', '18:00'], ['19', '19:00'], ['20', '20:00'], ['21', '21:00'], ['22', '22:00'], ['23', '23:00']] },
      { kind: 'select', key: 'quiet_to', title: 'Тихо до', options: [['0', '00:00'], ['1', '01:00'], ['2', '02:00'], ['3', '03:00'], ['4', '04:00'], ['5', '05:00'], ['6', '06:00'], ['7', '07:00'], ['8', '08:00'], ['9', '09:00'], ['10', '10:00'], ['11', '11:00'], ['12', '12:00'], ['13', '13:00'], ['14', '14:00'], ['15', '15:00'], ['16', '16:00'], ['17', '17:00'], ['18', '18:00'], ['19', '19:00'], ['20', '20:00'], ['21', '21:00'], ['22', '22:00'], ['23', '23:00']] },
      { kind: 'switch', key: 'spoilers', title: 'Спойлеры', hint: 'Выключено — не пересказывает концовки фильмов, сериалов и игр' },
      { kind: 'switch', key: 'pc_events', title: 'Реакции на ПК', hint: 'Флешка, зарядка, наушники, перегрев видеокарты, садится батарея' },
      { kind: 'switch', key: 'eggs', title: 'Пасхалки', hint: 'Konami-код, особые даты, спутник ночью' },
      { kind: 'select', key: 'game_corner', title: 'Угол в игре', hint: 'Или скажи «Капри, поменяй угол» · Ctrl+Alt+G', options: [['br', 'Правый нижний'], ['bl', 'Левый нижний'], ['tl', 'Левый верхний'], ['tr', 'Правый верхний']] }
    ],
    note: 'Сон — дремлет и только отвечает, когда позовёшь. Тихая — гуляет, почти не говорит, на экран сама не смотрит и ничего не открывает. Живая — комментирует, а пока тебя нет за компьютером, занимается своими делами в своём браузере и Word, потом рассказывает. Хаос — то же, проказничает чаще и изредка шалит при тебе: включит трек в своём браузере, оставит записку.'
  },
  {
    id: 'privacy',
    title: 'Зрение',
    fields: [
      { kind: 'switch', key: 'vision_on', title: 'Смотрит на экран', hint: 'Выключишь — знает только название окна. Ctrl+Alt+B' },
      { kind: 'select', key: 'comment_rate', title: 'Как часто говорит об увиденном', hint: 'Когда ты занят — вдвое реже и только пузырём', options: [['rare', 'Редко · до 4 раз в час'], ['normal', 'Обычно · до 10 раз в час'], ['often', 'Часто · до 20 раз в час']] },
      { kind: 'text', key: 'vision_blacklist', title: 'Чёрный список', hint: 'Слова из заголовка окна или имя программы, через запятую', placeholder: 'telegram, почта, работа.xlsx' }
    ],
    note: 'Снимок экрана уменьшается, уходит модели и нигде не сохраняется. Пока она смотрит — над ней значок-глаз. Окна с паролями, банками, входом в аккаунты и приватный режим браузера закрашиваются чёрным всегда; если такое окно активно — снимка нет вовсе. В играх, на полном экране и после СТОП не смотрит.'
  },
  {
    id: 'perms',
    title: 'Разрешения',
    fields: (
      [
        ['apps', 'Запускать программы', 'Только из меню «Пуск». Консоли и системные оснастки — никогда'],
        ['web', 'Открывать сайты', 'В её собственном браузере, не в твоём'],
        ['office', 'Писать в Word и Блокноте', 'Печатает по буквам в новом документе'],
        ['files', 'Создавать файлы', 'Только новые, в «Документы\\Капри»'],
        ['media', 'Музыка, громкость, напоминания', ''],
        ['windows', 'Двигать и раскладывать окна', 'Свернуть, развернуть, на полэкрана, два рядом'],
        ['desktop', 'Менять обои', 'Рисует свои; «верни обои» — вернёт твои'],
        ['control', 'Нажимать кнопки и клавиши в программах', 'Без движения мыши. «Удалить», «Оплатить» и пароли — никогда'],
        ['as_user', 'Писать и удалять на сайтах от твоего имени', 'Только там, где ты сам вошёл. Всегда спрашивает — «можно» не бывает']
      ] as [string, string, string][]
    ).map(([g, title, hint]): Field => ({ kind: 'select', key: `perm_${g}`, title, hint: hint || undefined, options: g === 'as_user' ? [['ask', 'Спросить'], ['deny', 'Нельзя']] : [['allow', 'Можно'], ['ask', 'Спросить'], ['deny', 'Нельзя']] })),
    note: 'Чего она не умеет вообще и чему её не уговорить: удалять что-либо, запускать консоль и скачанные программы, вводить пароли и платить, отключать защиту Windows. СТОП — Ctrl+Alt+Esc: обрывает любое действие на полуслове. Журнал её действий: %APPDATA%\\Capri\\actions.log.'
  },
  {
    id: 'memory',
    title: 'Память',
    fields: [
      { kind: 'switch', key: 'memory_on', title: 'Помнит тебя', hint: 'Выключишь — ничего нового не запоминает и своими делами не занимается' },
      { kind: 'info', key: 'mem_vec', title: 'Поиск по смыслу', fmt: (v) => ({ ready: 'работает', loading: 'загружается (первый раз — скачивает ~220 МБ)', failed: 'не загрузился — ищет по словам', off: 'включится, когда она что-то запомнит' } as Record<string, string>)[String(v)] ?? '—' }
    ],
    custom: memoryBlock,
    note: 'Вся память лежит только на этом компьютере: %APPDATA%\\Capri\\memory.db. Пароли, номера карт и коды она не запоминает никогда — это отсекается в коде. Дневник она ещё дописывает в «Документы\\Капри\\Дневник Капри.txt» — этот файл «Забыть всё» не трогает.'
  },
  {
    id: 'brain',
    title: 'Мозг',
    fields: [
      { kind: 'select', key: 'brain', title: 'Режим', hint: 'Нет ключа или кончились деньги — сама перейдёт в бесплатный', options: [['main', 'Основной — Haiku 5.5 (платно)'], ['free', 'Бесплатный']] },
      { kind: 'info', key: 'brain_info', title: 'Сейчас отвечает', fmt: (v) => String(v || '—') },
      { kind: 'info', key: 'key', title: 'Ключ OpenRouter', hint: 'Сюда не показывается никогда', fmt: (v) => (v ? 'есть' : 'нет') },
      { kind: 'secret', key: 'api_key', title: 'Новый ключ', hint: 'Вставь и нажми «Сохранить» (или Enter). Хранится зашифрованным средствами Windows', placeholder: 'sk-or-…' },
      { kind: 'info', key: 'cost', title: 'Потрачено за сеанс', fmt: (v) => `$${Number(v || 0).toFixed(4)}` },
      { kind: 'info', key: 'today', title: 'Потрачено сегодня', fmt: (v) => `$${Number(v || 0).toFixed(4)}` },
      { kind: 'text', key: 'daily_limit', title: 'Лимит в день, $', hint: '0 — без лимита. Дошла — до завтра бесплатный режим', placeholder: '0' },
      { kind: 'text', key: 'base_url', title: 'Адрес API', hint: 'OpenRouter, российский агрегатор или любой OpenAI-совместимый. Голос Fish и бесплатные модели — только через OpenRouter', placeholder: 'https://openrouter.ai/api/v1' },
      { kind: 'text', key: 'llm_model', title: 'Модель', hint: 'Как она называется у провайдера', placeholder: 'anthropic/claude-haiku-5.5' }
    ],
    note: 'Бесплатный режим. Команды — «открой блокнот», «включи на ютубе котиков», «таймер на пять минут», «запомни, что…», «поменяй угол» — выполняются по скрипту, без нейросети. Разговор ведёт бесплатная нейросеть OpenRouter: нужен только бесплатный ключ (openrouter.ai → Keys), деньги на счёте не нужны; модель подбирается сама, перегружена — берётся следующая. Нет ключа, нет интернета или кончился дневной лимит — отвечает заготовленными фразами. Экран в бесплатном режиме она не видит: снимки бесплатным нейросетям не отправляются.'
  },
  {
    id: 'system',
    title: 'Система',
    fields: [
      { kind: 'switch', key: 'autostart', title: 'Запускать вместе с Windows' },
      { kind: 'switch', key: 'film_mode', title: 'Режим съёмки', hint: 'Для ролика: крупные пузыри, номера по хоткеям; ключ, траты, чёрный список и память здесь и в трее скрыты' },
      { kind: 'info', key: 'film_keys', title: 'Номера', fmt: (v) => String(v || '') },
      { kind: 'button', key: 'restart_core', title: 'Мозг', hint: 'Если она задумалась насовсем', label: 'Перезапустить', value: '1' },
      { kind: 'button', key: 'open_folder', title: 'Её папка', hint: 'Память, настройки, журналы — %APPDATA%\\Capri', label: 'Открыть', value: '1' }
    ],
    custom: systemBlock,
    note: 'Хоткеи по умолчанию: Ctrl+Alt+Space — написать ей · Ctrl+Alt+T (держать) — сказать · Ctrl+Alt+H — спрятать · Ctrl+Alt+B — не смотреть на экран · Ctrl+Alt+G — в игре пересесть в другой угол · Ctrl+Alt+Y — перевести выделенное · Ctrl+Alt+F — фокус (помодоро) · Ctrl+Alt+R — появиться заново · Ctrl+Alt+Esc — СТОП.'
  }
]

const nav = document.getElementById('nav')!
const pages = document.getElementById('pages')!
let state: S = {}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}

function render(): void {
  nav.innerHTML = ''
  pages.innerHTML = ''
  PAGES.forEach((p, i) => {
    const b = el('button', i === 0 ? 'on' : '', p.title)
    const sec = el('section', i === 0 ? 'on' : '')
    b.onclick = () => {
      nav.querySelectorAll('button').forEach((x) => x.classList.remove('on'))
      pages.querySelectorAll('section').forEach((x) => x.classList.remove('on'))
      b.classList.add('on')
      sec.classList.add('on')
    }
    nav.appendChild(b)
    sec.appendChild(el('h2', '', p.title))
    for (const f of p.fields) sec.appendChild(row(f))
    p.custom?.(sec)
    if (p.note) sec.appendChild(el('div', 'note', p.note))
    pages.appendChild(sec)
  })
}

// ---------- страница «Система»: свои хоткеи и журнал её действий и запросов к модели
function accelFromEvent(e: KeyboardEvent): string {
  const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean) as string[]
  const c = e.code
  const key = /^Key[A-Z]$/.test(c) ? c.slice(3) : /^Digit\d$/.test(c) ? c.slice(5) : /^F\d{1,2}$/.test(c) ? c : ({ Space: 'Space', Escape: 'Escape', Tab: 'Tab', Enter: 'Enter', Backquote: 'Backquote' } as Record<string, string>)[c]
  if (!key) return ''
  if (!mods.length && !/^F\d/.test(key)) return '' // одна буква без Ctrl/Alt — нельзя: мешала бы печатать
  return [...mods, key].join('+')
}
const pretty = (a: string): string => a.replace(/Control/g, 'Ctrl').replace('Escape', 'Esc')
function systemBlock(sec: HTMLElement): void {
  const hk = el('div', 'mem')
  hk.appendChild(el('h3', '', 'Хоткеи'))
  const list = (state.hotkeys as { id: string; label: string; accel: string; def: string }[] | undefined) ?? []
  for (const h of list) {
    const r = el('div', 'row')
    const l = el('div', 'l')
    l.appendChild(el('b', '', h.label))
    if (h.accel !== h.def) l.appendChild(el('span', '', `по умолчанию ${pretty(h.def)}`))
    r.appendChild(l)
    const inp = el('input', 'txt key')
    inp.type = 'text'
    inp.readOnly = true
    inp.value = pretty(h.accel)
    inp.title = 'Кликни и нажми новое сочетание. Backspace — вернуть стандартное'
    inp.onkeydown = (e) => {
      e.preventDefault()
      if (e.key === 'Backspace' || e.key === 'Delete') {
        api?.setSetting('hotkey', { id: h.id, accel: '' })
        inp.value = pretty(h.def)
        window.setTimeout(() => void refresh(), 400)
        return
      }
      const acc = accelFromEvent(e)
      if (!acc) return
      inp.value = pretty(acc)
      api?.setSetting('hotkey', { id: h.id, accel: acc })
      window.setTimeout(() => void refresh(), 400) // занято другой программой — вернётся старое
    }
    r.appendChild(inp)
    hk.appendChild(r)
  }
  sec.appendChild(hk)
  const box = el('div', 'mem')
  box.appendChild(el('h3', '', 'Журнал — что она делала и о чём спрашивала модель'))
  const rows = el('div', 'log')
  box.appendChild(rows)
  sec.appendChild(box)
  const load = (): void => {
    void api?.getLog?.().then((items) => {
      rows.innerHTML = ''
      if (!items.length) {
        rows.appendChild(el('div', 'empty', 'Пока пусто.'))
        return
      }
      for (const it of items) {
        const r = el('div', `fact ${it.ok ? '' : 'bad'}`)
        r.appendChild(el('span', 'd', it.time.slice(5, 16).replace('-', '.')))
        r.appendChild(el('span', 'k', it.kind === 'action' ? 'действие' : 'модель'))
        r.appendChild(el('span', 't', state.film_mode && it.kind === 'request' ? 'скрыто · режим съёмки' : it.text))
        if (it.cost) r.appendChild(el('span', 'd', `$${it.cost.toFixed(5)}`))
        rows.appendChild(r)
      }
    })
  }
  load()
  window.setInterval(() => {
    if (sec.classList.contains('on')) load()
  }, 5000)
}

// ---------- страница «Память»: что она помнит, удалить одно или всё
const KIND_TITLES: [string, string][] = [['user', 'О тебе'], ['opinion', 'Её мнения'], ['event', 'События'], ['did', 'Что делала']]
function memoryBlock(sec: HTMLElement): void {
  const box = el('div', 'mem')
  sec.appendChild(box)
  let armed = 0
  const draw = (v: MemView): void => {
    box.innerHTML = ''
    const facts = v.facts ?? []
    const diary = v.diary ?? []
    if (v.hidden) {
      box.appendChild(el('div', 'empty', 'Скрыто: включён режим съёмки. Выключить — Настройки → Система.'))
      return
    }
    if (v.relation) box.appendChild(el('div', 'rel', v.relation))
    if (!facts.length && !diary.length) {
      box.appendChild(el('div', 'empty', 'Пока пусто. Расскажи ей о себе — имя, что любишь, — или попроси: «Капри, запомни…»'))
      return
    }
    for (const [kind, title] of KIND_TITLES) {
      const list = facts.filter((f) => f.kind === kind)
      if (!list.length) continue
      box.appendChild(el('h3', '', title))
      for (const f of list) {
        const r = el('div', 'fact')
        r.appendChild(el('span', 't', f.text))
        r.appendChild(el('span', 'd', f.day))
        const x = el('button', 'del', '×')
        x.title = 'Забыть это'
        x.onclick = () => {
          api?.forgetMemory?.(f.id)
          r.remove()
          window.setTimeout(load, 700)
        }
        r.appendChild(x)
        box.appendChild(r)
      }
    }
    if (diary.length) {
      box.appendChild(el('h3', '', 'Её дневник'))
      for (const d of diary) {
        const r = el('div', 'diary')
        r.appendChild(el('span', 'd', d.day.split('-').reverse().join('.')))
        r.appendChild(el('p', '', d.text))
        box.appendChild(r)
      }
    }
    const all = el('button', 'btn', 'Забыть всё')
    all.onclick = () => {
      // два нажатия: это навсегда
      if (Date.now() - armed > 4000) {
        armed = Date.now()
        all.textContent = 'Точно? Это навсегда — нажми ещё раз'
        all.classList.add('hot')
        window.setTimeout(() => {
          // передумал — кнопка остывает сама
          if (Date.now() - armed < 4000) return
          all.textContent = 'Забыть всё'
          all.classList.remove('hot')
        }, 4100)
        return
      }
      api?.forgetMemory?.('all')
      draw({ relation: v.relation })
      window.setTimeout(load, 700)
    }
    box.appendChild(all)
  }
  let lastJson = ''
  const load = (): void => {
    void api?.getMemory?.().then((v) => {
      const j = JSON.stringify(v)
      if (j === lastJson || Date.now() - armed < 4000) return // не перерисовываем под рукой
      lastJson = j
      draw(v)
    })
  }
  load()
  window.setInterval(() => {
    if (sec.classList.contains('on')) load()
  }, 3000)
}

// в режиме съёмки окно может попасть в кадр: это не показываем
const FILM_HIDDEN = new Set(['key', 'api_key', 'cost', 'today', 'daily_limit', 'base_url', 'vision_blacklist'])

function row(f: Field): HTMLElement {
  const r = el('div', f.key === 'film_keys' ? 'row wide' : 'row')
  const l = el('div', 'l')
  l.appendChild(el('b', '', f.title))
  if (f.hint) l.appendChild(el('span', '', f.hint))
  r.appendChild(l)
  const v = state[f.key]
  if (f.key === 'film_keys' && !state.film_mode) r.classList.add('off')
  if (state.film_mode && FILM_HIDDEN.has(f.key)) {
    r.appendChild(el('span', 'val hush', 'скрыто · режим съёмки'))
    return r
  }
  if (f.kind === 'switch') {
    const sw = el('div', `sw${v ? ' on' : ''}`)
    sw.onclick = () => {
      const nv = !sw.classList.contains('on')
      sw.classList.toggle('on', nv)
      state[f.key] = nv
      api?.setSetting(f.key, nv)
      if (f.key === 'film_mode') window.setTimeout(() => void refresh(), 300) // спрятать / показать личное
    }
    r.appendChild(sw)
  } else if (f.kind === 'button') {
    const b = el('button', 'btn small', f.label)
    b.onclick = () => {
      b.classList.add('hot')
      window.setTimeout(() => b.classList.remove('hot'), 900)
      if (f.key === 'pick_track') {
        // свой трек появления: окно выбора файла в главном процессе, потом — обновить «Свой трек»
        void api?.pickTrack?.(f.value === 'clear' ? 'clear' : 'pick').then((res) => {
          if (res.why) window.alert(`Трек не добавился: ${res.why}`)
          if (res.ok) void refresh()
        })
        return
      }
      api?.setSetting(f.key, f.value)
    }
    r.appendChild(b)
  } else if (f.kind === 'select') {
    const s = el('select')
    // список из состояния: строки или пары [значение, подпись]
    const extra = f.optionsFrom && Array.isArray(state[f.optionsFrom]) ? (state[f.optionsFrom] as unknown[]).map((x): [string, string] => (Array.isArray(x) ? [String(x[0]), String(x[1])] : [String(x), String(x)])) : []
    for (const [val, label] of [...f.options, ...extra]) {
      const o = el('option', '', label)
      o.value = val
      if (val === v) o.selected = true
      s.appendChild(o)
    }
    s.onchange = () => {
      api?.setSetting(f.key, s.value)
      // «сейчас отвечает» / «сейчас слушает» обновятся (модель распознавания грузится дольше)
      if (f.key === 'brain' || f.key === 'tts_engine') window.setTimeout(() => void refresh(), 1500)
      if (f.key === 'stt_device') window.setTimeout(() => void refresh(), 8000)
    }
    r.appendChild(s)
  } else if (f.kind === 'range') {
    const wrap = el('div')
    wrap.style.display = 'flex'
    wrap.style.gap = '12px'
    wrap.style.alignItems = 'center'
    const inp = el('input')
    inp.type = 'range'
    inp.min = String(f.min)
    inp.max = String(f.max)
    inp.step = String(f.step)
    inp.value = String(v ?? f.max)
    const out = el('span', 'val', f.fmt(Number(inp.value)))
    inp.oninput = () => (out.textContent = f.fmt(Number(inp.value)))
    inp.onchange = () => api?.setSetting(f.key, Number(inp.value))
    wrap.append(inp, out)
    r.appendChild(wrap)
  } else if (f.kind === 'secret') {
    // ключ: значение сюда не приходит и после сохранения стирается из поля
    const inp = el('input', 'txt')
    inp.type = 'password'
    inp.spellcheck = false
    inp.autocomplete = 'off'
    inp.placeholder = f.placeholder ?? ''
    const status = el('div', 'keystat')
    const save = (): void => {
      const v = inp.value.trim()
      if (!v) {
        status.className = 'keystat bad'
        status.textContent = 'Сначала вставь ключ в поле'
        return
      }
      status.className = 'keystat'
      status.textContent = 'Сохраняю…'
      void api?.saveKey?.(v).then((res) => {
        if (res.ok) {
          inp.value = ''
          status.className = 'keystat ok'
          status.textContent = 'Ключ сохранён ✓ Мозг перезапускается — через несколько секунд она ответит по-настоящему'
          window.setTimeout(() => void refresh(), 7000)
        } else {
          status.className = 'keystat bad'
          status.textContent = `Не сохранился: ${res.why ?? 'неизвестная ошибка'}`
        }
      })
    }
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') save()
    }
    const box = el('div', 'keybox')
    const btn = el('button', 'btn small', 'Сохранить')
    btn.onclick = save
    const line = el('div', 'keyline')
    line.append(inp, btn)
    box.append(line, status)
    r.appendChild(box)
  } else if (f.kind === 'text') {
    const inp = el('input', 'txt')
    inp.type = 'text'
    inp.spellcheck = false
    inp.placeholder = f.placeholder ?? ''
    inp.value = String(v ?? '')
    inp.onchange = () => api?.setSetting(f.key, inp.value)
    r.appendChild(inp)
  } else {
    r.appendChild(el('span', 'val', f.fmt(v)))
  }
  return r
}

document.getElementById('close')!.onclick = () => api?.closeSettings()
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api?.closeSettings()
})
/** перечитать значения (после смены ключа или режима) и перерисовать, оставшись на той же странице */
async function refresh(): Promise<void> {
  const at = [...nav.querySelectorAll('button')].findIndex((b) => b.classList.contains('on'))
  state = (await api?.getSettings()) ?? {}
  render()
  if (at > 0) (nav.querySelectorAll('button')[at] as HTMLButtonElement | undefined)?.click()
}
void refresh()

export {}
