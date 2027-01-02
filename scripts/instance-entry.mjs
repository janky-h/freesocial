import { app } from 'electron'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
const [, , dir, marker, entry] = process.argv
app.setPath('userData', dir)
app.on('browser-window-created', (_event, w) => {
  process.on('message', (msg) => {
    if (msg === 'hide') {
      w.hide()
      if (w.isVisible()) throw new Error('owner was not hidden')
      app.once('second-instance', () => {
        writeFileSync(marker + '.notified', 'second launch')
        const timer = setInterval(() => {
          if (!w.isVisible() || w.isMinimized()) return
          clearInterval(timer)
          writeFileSync(marker + '.shown', 'restored')
        }, 50)
        timer.unref()
      })
      writeFileSync(marker + '.hidden', 'hidden')
    }
  })
  w.once('ready-to-show', () => writeFileSync(marker, 'ready'))
})
process.on('message', (msg) => {
  if (msg === 'quit') app.quit()
})
await import(pathToFileURL(entry).href)
