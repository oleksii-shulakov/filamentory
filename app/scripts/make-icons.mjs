// Renders the PWA icons (public/icon-192.png, public/icon-512.png) from public/icon.svg.
// Runs before dev/build, so the PNGs never need to be stored in git.
import { existsSync } from 'node:fs'
import sharp from 'sharp'

for (const size of [192, 512]) {
  const out = `public/icon-${size}.png`
  if (existsSync(out) && !process.argv.includes('--force')) continue
  await sharp('public/icon.svg', { density: 384 }).resize(size, size).png().toFile(out)
  console.log('icon:', out)
}
