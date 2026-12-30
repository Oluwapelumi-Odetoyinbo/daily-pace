#!/usr/bin/env node
/*
 * Generates the PWA PNG icons into public/icons/ at build time.
 *
 * The icons are deliberately not committed: the repository push route
 * only accepts UTF-8 text files, so the mark is drawn here from code
 * (matching public/favicon.svg) and public/icons/ is gitignored.
 * Wired as prebuild/predev in package.json; Vercel therefore generates
 * them on every deploy.
 *
 * Mark: three ascending lime bars and a cream dot (the "pace" steps) on
 * deep green. No text. Rendered with 4x supersampling for smooth edges
 * and encoded as PNG by hand (zlib deflate + CRC32 chunks).
 */
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')

const DEEP_GREEN = [0x17, 0x2e, 0x20]
const LIME = [0x9f, 0xe8, 0x70]
const LIME_LIGHT = [0xcd, 0xff, 0xad]
const CREAM = [0xf5, 0xfa, 0xef]

// Geometry in unit space, mirroring favicon.svg (512 viewBox).
const BASELINE = 379 / 512
const BARS = [
  { x: 118 / 512, height: 123 / 512, color: LIME },
  { x: 223 / 512, height: 184 / 512, color: LIME_LIGHT },
  { x: 328 / 512, height: 246 / 512, color: LIME },
]
const BAR_WIDTH = 66 / 512
const DOT = { cx: 361 / 512, cy: 82 / 512, r: 23 / 512 }

function roundedRectDistance(px, py, x, y, width, height, radius) {
  const dx = Math.max(x + radius - px, 0, px - (x + width - radius))
  const dy = Math.max(y + radius - py, 0, py - (y + height - radius))
  return Math.hypot(dx, dy) - radius
}

/** Colour at unit point (u, v); `scale` shrinks the mark for maskable. */
function sample(u, v, scale) {
  const x = 0.5 + (u - 0.5) / scale
  const y = 0.5 + (v - 0.5) / scale
  const dotDistance = Math.hypot(x - DOT.cx, y - DOT.cy) - DOT.r
  if (dotDistance <= 0) return CREAM
  for (const bar of BARS) {
    const top = BASELINE - bar.height
    if (roundedRectDistance(x, y, bar.x, top, BAR_WIDTH, bar.height, BAR_WIDTH / 2) <= 0) {
      return bar.color
    }
  }
  return DEEP_GREEN
}

function render(size, scale) {
  const supersample = 4
  const pixels = Buffer.alloc(size * size * 3)
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      let r = 0
      let g = 0
      let b = 0
      for (let sy = 0; sy < supersample; sy += 1) {
        for (let sx = 0; sx < supersample; sx += 1) {
          const u = (col + (sx + 0.5) / supersample) / size
          const v = (row + (sy + 0.5) / supersample) / size
          const [sr, sg, sb] = sample(u, v, scale)
          r += sr
          g += sg
          b += sb
        }
      }
      const count = supersample * supersample
      const offset = (row * size + col) * 3
      pixels[offset] = Math.round(r / count)
      pixels[offset + 1] = Math.round(g / count)
      pixels[offset + 2] = Math.round(b / count)
    }
  }
  return pixels
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function encodePng(size, pixels) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // colour type: truecolour RGB
  const scanlines = Buffer.alloc(size * (size * 3 + 1))
  for (let row = 0; row < size; row += 1) {
    scanlines[row * (size * 3 + 1)] = 0 // filter: none
    pixels.copy(scanlines, row * (size * 3 + 1) + 1, row * size * 3, (row + 1) * size * 3)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(scanlines, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

mkdirSync(outDir, { recursive: true })
const icons = [
  { file: 'icon-192.png', size: 192, scale: 1 },
  { file: 'icon-512.png', size: 512, scale: 1 },
  // Maskable: keep the mark inside the central safe zone.
  { file: 'icon-maskable-512.png', size: 512, scale: 0.8 },
  { file: 'apple-touch-icon.png', size: 180, scale: 1 },
]
for (const { file, size, scale } of icons) {
  writeFileSync(join(outDir, file), encodePng(size, render(size, scale)))
  console.log(`generated public/icons/${file} (${size}x${size})`)
}
