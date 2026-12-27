// Перевод выделенного (Ctrl+Alt+Y, ТЗ 3.10): карточка в её стиле рядом с курсором — что выделено, перевод, «Скопировать», крестик.
// Ловит мышь сама (data-ui). Сама прячется через 10–40 с (дольше — для длинного текста), пока над ней курсор — не прячется.
type Result = { text: string; err: string; to: string; by: string }

export class TransCard {
  private el: HTMLDivElement
  private src: HTMLDivElement
  private out: HTMLDivElement
  private dir: HTMLSpanElement
  private by: HTMLSpanElement
  private copyBtn: HTMLButtonElement
  private id = 0
  private hideAt = 0
  private hovered = false
  private at: [number, number] = [0, 0]
  private result = ''

  constructor(private copy: (text: string) => void) {
    const el = document.createElement('div')
    el.className = 'trans hidden'
    el.dataset.ui = '1'
    el.innerHTML = `<div class="trans-card">
      <div class="trans-head"><span class="trans-tag">Капри переводит</span><span class="trans-dir"></span><button class="trans-x" title="Закрыть">×</button></div>
      <div class="trans-src"></div><div class="trans-out"></div>
      <div class="trans-foot"><button class="trans-copy">Скопировать</button><span class="trans-by"></span></div></div>`
    document.body.appendChild(el)
    this.el = el
    const q = <T extends Element>(s: string): T => el.querySelector(s) as T
    this.src = q('.trans-src')
    this.out = q('.trans-out')
    this.dir = q('.trans-dir')
    this.by = q('.trans-by')
    this.copyBtn = q('.trans-copy')
    el.addEventListener('mousedown', (e) => {
      const b = (e.target as Element).closest('button')
      if (!b) return
      e.stopPropagation()
      if (b === this.copyBtn && this.result) {
        this.copy(this.result)
        this.copyBtn.textContent = 'Скопировано!'
        this.hideAt = Math.max(this.hideAt, performance.now() + 4000)
      } else if (b.classList.contains('trans-x')) this.hide()
    })
    el.addEventListener('mouseenter', () => (this.hovered = true))
    el.addEventListener('mouseleave', () => (this.hovered = false))
  }

  get open(): boolean {
    return !this.el.classList.contains('hidden')
  }

  /** выделенное ушло на перевод: показываем карточку сразу, перевод — «печатается» */
  begin(id: number, text: string, at: [number, number]): void {
    this.id = id
    this.at = at
    this.result = ''
    this.src.textContent = text.length > 240 ? `${text.slice(0, 240)}…` : text
    this.out.textContent = ''
    this.out.className = 'trans-out wait'
    this.dir.textContent = ''
    this.by.textContent = ''
    this.copyBtn.textContent = 'Скопировать'
    this.copyBtn.style.display = 'none'
    this.hideAt = performance.now() + 60000
    this.el.classList.remove('hidden')
  }

  done(id: number, r: Result): void {
    if (id !== this.id || !this.open) return
    if (r.err) {
      this.out.className = 'trans-out err'
      this.out.textContent = r.err
      this.hideAt = performance.now() + 9000
      return
    }
    this.result = r.text
    this.out.className = 'trans-out'
    this.out.textContent = r.text
    this.dir.textContent = r.to === 'en' ? 'RU → EN' : '→ RU'
    this.by.textContent = r.by ? `перевела ${r.by}` : ''
    this.copyBtn.style.display = ''
    this.hideAt = performance.now() + Math.min(40000, Math.max(10000, 8000 + r.text.length * 60))
  }

  hide(): void {
    this.el.classList.add('hidden')
    this.hovered = false
  }

  /** рядом с курсором (где было выделение), в пределах экрана; прячется сама, когда прочитано */
  update(W: number, H: number): void {
    if (!this.open) return
    if (!this.hovered && performance.now() > this.hideAt) {
      this.hide()
      return
    }
    const w = this.el.offsetWidth
    const h = this.el.offsetHeight
    let x = this.at[0] + 18
    let y = this.at[1] + 22
    if (x + w > W - 12) x = this.at[0] - w - 18
    if (y + h > H - 56) y = this.at[1] - h - 22
    this.el.style.left = `${Math.round(Math.max(12, Math.min(W - w - 12, x)))}px`
    this.el.style.top = `${Math.round(Math.max(12, Math.min(H - h - 56, y)))}px`
  }
}
