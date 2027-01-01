import sharp from 'sharp'
await sharp('build/mark.svg').png().toFile('build/icon.png')

import { readFileSync, writeFileSync } from 'node:fs'
const { platforms } = JSON.parse(readFileSync('docs/FS-001/platforms.json', 'utf8'))
const icons = {}
for (const { id, logo } of platforms) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="-3 -3 30 30"><rect x="-3" y="-3" width="30" height="30" fill="white" rx="5"/><path d="${logo.path}" fill="${logo.color}" fill-rule="evenodd"/></svg>`
  const data = await sharp(Buffer.from(svg)).png().toBuffer()
  icons[id] = 'data:image/png;base64,' + data.toString('base64')
}
writeFileSync('src/main/platform-icons.json', JSON.stringify(icons, null, 2) + '\n')
