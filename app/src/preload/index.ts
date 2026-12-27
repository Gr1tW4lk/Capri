import { contextBridge, ipcRenderer } from 'electron'

const on = <T>(channel: string) => (fn: (data: T) => void) => {
  ipcRenderer.on(channel, (_e, data: T) => fn(data))
}

contextBridge.exposeInMainWorld('capri', {
  setInteractive: (v: boolean) => ipcRenderer.send('capri:interactive', v),
  windowOp: (kind: string, id: string) => ipcRenderer.send('capri:window-op', { kind, id }),
  grab: (r: { x: number; y: number; w: number; h: number }) => ipcRenderer.invoke('capri:grab', r) as Promise<string | null>,
  onCommand: on<string>('capri:command'),
  onCursor: on<{ x: number; y: number }>('capri:cursor'),
  onPlatforms: on<{ id: string; wx: number; x1: number; x2: number; y: number }[]>('capri:platforms'),
  onDisplay: on<{ width: number; height: number; floorY: number }>('capri:display'),
  onContext: on<unknown>('capri:context'),
  onCore: on<{ port: number; token: string } | null>('capri:core'),
  onChatInput: on<string>('capri:chat-input'),
  sendChat: (text: string) => ipcRenderer.send('capri:chat-send', text),
  closeChat: () => ipcRenderer.send('capri:chat-close'),
  talkState: (st: Record<string, unknown>) => ipcRenderer.send('capri:talk-state', st),
  onAppSettings: on<Record<string, unknown>>('capri:app-settings'),
  getAppSettings: () => ipcRenderer.invoke('capri:app-settings-get') as Promise<Record<string, unknown>>,
  greeted: () => ipcRenderer.send('capri:greeted'),
  getSettings: () => ipcRenderer.invoke('capri:settings-get') as Promise<Record<string, unknown>>,
  setSetting: (k: string, v: unknown) => ipcRenderer.send('capri:settings-set', k, v),
  closeSettings: () => ipcRenderer.send('capri:settings-close'),
  getMemory: () => ipcRenderer.invoke('capri:memory-get') as Promise<Record<string, unknown>>,
  forgetMemory: (what: number | 'all') => ipcRenderer.send('capri:memory-forget', what),
  // бонусы: перевод выделенного и события ПК
  copySelection: (keys: boolean) => ipcRenderer.invoke('capri:copy-selection', keys) as Promise<string>,
  clipboardWrite: (text: string) => ipcRenderer.send('capri:clipboard-write', text),
  onPc: on<Record<string, unknown>>('capri:pc'),
  getLog: () => ipcRenderer.invoke('capri:log-get') as Promise<Record<string, unknown>[]>,
  pickTrack: (what: 'pick' | 'clear') => ipcRenderer.invoke('capri:pick-track', what) as Promise<{ ok: boolean; name?: string; why?: string }>,
  saveKey: (key: string) => ipcRenderer.invoke('capri:save-key', key) as Promise<{ ok: boolean; why?: string }>,
  tug: (x: number, y: number) => ipcRenderer.invoke('capri:tug', x, y) as Promise<'done' | 'stopped'>
})
