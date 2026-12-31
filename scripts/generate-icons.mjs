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
 * Mark: the official two-leaf Daily Pace logo (src/Brand.tsx /
 * src/welcome.css .welcome-mark), no text, on the cream page colour.
 * Rendered with 4x supersampling for smooth edges and encoded as PNG
 * by hand (zlib deflate + CRC32 chunks).
 *
 * Filenames carry a -v2 suffix so browsers and installed PWAs fetch
 * the new mark instead of serving the old placeholder from cache.
 */
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')

// Brand colours from src/theme.css.
const PAGE_CREAM = [0xe8, 0xeb, 0xe6] // --pace-page
const LEAF_DARK = [0x24, 0x5d, 0x3b] // --pace-leaf (left, shorter)
const LEAF_LIME = [0x9f, 0xe8, 0x70] // --pace-primary (right, taller)

// Geometry in unit space, mirroring .welcome-mark in src/welcome.css:
// a 2rem x 1.75rem box, columns 0.8fr / 1fr, 0.125rem gap, leaves
// bottom-aligned, left leaf 76% of the box height. The mark occupies
// 62.5% of the icon width so it stays clean at small sizes.
const MARK_WIDTH = 0.625
const MARK_HEIGHT = MARK_WIDTH * (1.75 / 2)
const GAP = MARK_WIDTH * (0.125 / 2)
const LEFT_WIDTH = ((MARK_WIDTH - GAP) * 0.8) / 1.8
const RIGHT_WIDTH = ((MARK_WIDTH - GAP) * 1) / 1.8
const LEFT_HEIGHT = MARK_HEIGHT * 0.76

/**
 * A CSS leaf: border-radius 100% on two opposite corners makes the
 * shape the intersection of two ellipse disks whose centres are the
 * other two corners. `flip` selects which diagonal the leaf points
 * along: the left leaf points top-left/bottom-right (radius
 * 0 100% 0 100%), the right leaf top-right/bottom-left
 * (radius 100% 0 100% 0).
 */
function insideLeaf(px, py, x, y, width, height, flip) {
  const centres = flip
    ? [
        [x + width, y + height],
        [x, y],
      ]
    : [
        [x, y + height],
        [x + width, y],
      ]
  return centres.every(
    ([cx, cy]) => ((px - cx) / width) ** 2 + ((py - cy) / height) ** 2 <= 1,
  )
}

/** Colour at unit point (u, v); `scale` shrinks the mark for maskable. */
function sample(u, v, scale) {
  const x = 0.5 + (u - 0.5) / scale
  const y = 0.5 + (v - 0.5) / scale
  const markX = (1 - MARK_WIDTH) / 2
  const markY = (1 - MARK_HEIGHT) / 2
  const leftY = markY + MARK_HEIGHT - LEFT_HEIGHT
  if (insideLeaf(x, y, markX, leftY, LEFT_WIDTH, LEFT_HEIGHT, false)) {
    return LEAF_DARK
  }
  const rightX = markX + LEFT_WIDTH + GAP
  if (insideLeaf(x, y, rightX, markY, RIGHT_WIDTH, MARK_HEIGHT, true)) {
    return LEAF_LIME
  }
  return PAGE_CREAM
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
  { file: 'icon-192-v2.png', size: 192, scale: 1 },
  { file: 'icon-512-v2.png', size: 512, scale: 1 },
  // Maskable: shrink the mark into the central 80% safe zone so
  // platform masks (circle, squircle) never clip the leaves.
  { file: 'icon-maskable-512-v2.png', size: 512, scale: 0.8 },
  { file: 'apple-touch-icon-v2.png', size: 180, scale: 1 },
]
for (const { file, size, scale } of icons) {
  writeFileSync(join(outDir, file), encodePng(size, render(size, scale)))
  console.log(`generated public/icons/${file} (${size}x${size})`)
}
