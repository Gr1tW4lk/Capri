// Режим фокуса — помодоро (ТЗ 3.10): работа N минут → перерыв 5 (каждый четвёртый — 15) → снова работа.
// Табличка-таймер свисает с верхнего края экрана; что она при этом говорит и как гонит с ютуба — в overlay.ts.
export type FocusEvent = 'break' | 'work'

const DISTRACT = /youtube|youtu\.be|twitch|tiktok|vk\.com|вконтакте|instagram|reddit|pikabu|пикабу|9gag|rutube|кинопоиск|netflix|shorts|дзен|dzen/i

export class Focus {
  phase: 'off' | 'work' | 'break' = 'off'
  /** сколько «помидоров» доработано до конца */
  done = 0
  /** сколько раз сбегал на ютуб и в игры */
  escapes = 0
  workMin = 25
  private endsAt = 0
  private el: HTMLDivElement
  private ph: HTMLSpanElement
  private t: HTMLSpanElement
  private r: HTMLSpanElement
  private lastText = ''

  constructor() {
    const el = document.createElement('div')
    el.className = 'focus hidden'
    el.innerHTML = '<div class="focus-dot"></div><span class="focus-ph">Фокус</span><span class="focus-t">25:00</span><span class="focus-r"></span>'
    document.body.appendChild(el)
    this.el = el
    this.ph = el.querySelector('.focus-ph') as HTMLSpanElement
    this.t = el.querySelector('.focus-t') as HTMLSpanElement
    this.r = el.querySelector('.focus-r') as HTMLSpanElement
  }

  get on(): boolean {
    return this.phase !== 'off'
  }
  /** минут до конца текущей части (округлённо вверх) */
  get minutesLeft(): number {
    return Math.max(1, Math.ceil((this.endsAt - Date.now()) / 60000))
  }

  start(min = 25): void {
    this.workMin = Math.max(5, Math.min(120, Math.round(min)))
    this.done = 0
    this.escapes = 0
    this.begin('work')
    this.el.classList.remove('hidden')
  }

  stop(): void {
    this.phase = 'off'
    this.el.classList.add('hidden')
  }

  /** окно — то, от чего она гонит: видео, игра, ютуб и соцсети по заголовку */
  distracting(category: string, title: string): boolean {
    return category === 'video' || category === 'game' || DISTRACT.test(title)
  }

  /** табличка «трясётся» — она заметила, что ты сбежал */
  nag(): void {
    this.escapes++
    this.el.classList.remove('nag')
    void this.el.offsetWidth
    this.el.classList.add('nag')
  }

  /** раз в кадр: время вышло — смена части (событие наружу) */
  update(): FocusEvent | null {
    if (this.phase === 'off') return null
    const left = this.endsAt - Date.now()
    let ev: FocusEvent | null = null
    if (left <= 0) {
      if (this.phase === 'work') {
        this.done++
        this.begin('break')
        ev = 'break'
      } else {
        this.begin('work')
        ev = 'work'
      }
    }
    const s = Math.max(0, Math.ceil((this.endsAt - Date.now()) / 1000))
    const text = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
    if (text !== this.lastText) {
      this.lastText = text
      this.t.textContent = text
      this.r.textContent = '●'.repeat(this.done % 4) + '○'.repeat(4 - (this.done % 4))
    }
    return ev
  }

  /** долгий перерыв — после каждого четвёртого помидора */
  get longBreak(): boolean {
    return this.phase === 'break' && this.done > 0 && this.done % 4 === 0
  }

  private begin(p: 'work' | 'break'): void {
    this.phase = p
    const min = p === 'work' ? this.workMin : this.done > 0 && this.done % 4 === 0 ? 15 : 5
    this.endsAt = Date.now() + min * 60000
    this.el.classList.toggle('break', p === 'break')
    this.ph.textContent = p === 'work' ? 'Фокус' : 'Перерыв'
    this.lastText = ''
  }

  /** для проверок: «перемотать» до конца текущей части */
  skip(): void {
    this.endsAt = Date.now()
  }
}
