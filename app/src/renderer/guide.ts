// Инструкция для подписчиков: вкладки слева, содержимое — в guide.html.
const nav = document.getElementById('nav')!
const secs = [...document.querySelectorAll<HTMLElement>('#pages section')]
secs.forEach((s, i) => {
  const b = document.createElement('button')
  b.textContent = s.dataset.title ?? ''
  const show = (): void => {
    nav.querySelectorAll('button').forEach((x) => x.classList.remove('on'))
    secs.forEach((x) => x.classList.remove('on'))
    b.classList.add('on')
    s.classList.add('on')
  }
  b.onclick = show
  nav.appendChild(b)
  if (i === 0) show()
})
document.getElementById('close')!.onclick = () => window.close()
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.close()
})
export {}
