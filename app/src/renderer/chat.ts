// Окно чата: пишешь ей текстом — она отвечает голосом и пузырём (Enter — отправить, Esc — закрыть).
type ChatApi = { sendChat(text: string): void; closeChat(): void }
const api = (window as unknown as { capri?: ChatApi }).capri
const input = document.getElementById('t') as HTMLInputElement

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && input.value.trim()) {
    api?.sendChat(input.value.trim())
    input.value = ''
  } else if (e.key === 'Escape') {
    input.value = ''
    api?.closeChat()
  }
})
window.addEventListener('focus', () => input.focus())

export {}
