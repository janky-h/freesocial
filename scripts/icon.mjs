import sharp from 'sharp'
import { readFileSync, writeFileSync } from 'node:fs'

// Generate macOS/Windows squircle app icon (1024x1024 with Apple HIG inset)
// and full-bleed 256x256 sidebar brand mark from the Nano Banana master artwork.
const source = 'build/icon-source.png'
const mask = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900" viewBox="0 0 900 900"><rect width="900" height="900" rx="214" fill="#fff"/></svg>`
)
const squircle = await sharp(source)
  .resize(900, 900, { fit: 'cover' })
  .composite([{ input: mask, blend: 'dest-in' }])
  .png()
  .toBuffer()

await sharp({
  create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
})
  .composite([{ input: squircle, left: 62, top: 62 }])
  .png()
  .toFile('build/icon.png')

await sharp(source)
  .resize(256, 256, { fit: 'cover' })
  .png()
  .toFile('src/renderer/src/freesocial-logo.png')

const { platforms } = JSON.parse(readFileSync('docs/FS-001/platforms.json', 'utf8'))
const icons = {}
for (const { id, logo } of platforms) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="-3 -3 30 30"><rect x="-3" y="-3" width="30" height="30" fill="white" rx="5"/><path d="${logo.path}" fill="${logo.color}" fill-rule="evenodd"/></svg>`
  const data = await sharp(Buffer.from(svg)).png().toBuffer()
  icons[id] = 'data:image/png;base64,' + data.toString('base64')
}
writeFileSync('src/main/platform-icons.json', JSON.stringify(icons, null, 2) + '\n')
