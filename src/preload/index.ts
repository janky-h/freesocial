import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge } from '../shared/api'
import type { Event } from '../shared/types'
const bridge: Bridge = {
  call: (op, data) => ipcRenderer.invoke('social:call', { v: 1, op, data }),
  on: (fn) => {
    const receive = (_: unknown, e: Event) => fn(e)
    ipcRenderer.on('social:event', receive)
    return () => {
      ipcRenderer.off('social:event', receive)
    }
  },
  respondConfirm: (id, accepted) => ipcRenderer.send('social:confirm-reply', id, accepted),
  cancel: (jobId?: string) => ipcRenderer.send('social:cancel', jobId),
  dirty: (flag) => ipcRenderer.send('social:dirty', flag),
  close: () => ipcRenderer.send('social:close')
}
contextBridge.exposeInMainWorld('social', bridge)
if (typeof document !== 'undefined') {
  const mark = () => {
    if (document.documentElement) document.documentElement.dataset.platform = process.platform
  }
  if (document.documentElement) mark()
  else window.addEventListener('DOMContentLoaded', mark, { once: true })
}
