import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
const hash = createHash('sha256')
for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' }).sort()) {
  if (/\.(ts|tsx|html|css|png)$/.test(file)) hash.update(file).update(readFileSync('src/' + file))
}
for (const name of ['platforms', 'providers', 'local-agents'])
  hash.update(readFileSync('docs/FS-001/' + name + '.json'))
const define = { __BUILD__: JSON.stringify(hash.digest('hex').slice(0, 12)) }
export default defineConfig({
  main: { define, build: { externalizeDeps: false, rollupOptions: { output: { format: 'es' } } } },
  preload: { build: { rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: { define, plugins: [react(), tailwind()] }
})
