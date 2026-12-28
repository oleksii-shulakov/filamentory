import { catalog, colorByCode, colorBySku, materialNames } from '../data/catalog'
import { readBarcode, type BarcodeHit } from './barcode'
import { findLabels, type LabelRect } from './labelFinder'

export interface LabelGuess {
  brand?: string
  material?: string
  colorName?: string
  colorCode?: string
  hex?: string
  netWeight?: number
  refill?: boolean
  sku?: string
  /** What identified the filament: box SKU, 5-digit colour code, or names only. */
  matchedBy?: 'sku' | 'code' | 'name'
  /** A colour code whose material is also printed on the label. */
  confirmed?: boolean
  rawText: string
}

// OCR often confuses letters and digits; fix them only where the SKU format expects digits.
const digitsOnly = (s: string) => s.toUpperCase().replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2')

/**
 * Box SKU, e.g. "SKU: A15-B0-1.75-1000-SPL": material A15 (Bambu id GFA15), colour B0, Ø1.75, 1000 g,
 * SPL = with spool; SPLFREE (spool-free) or REF = refill. Tolerates OCR noise: spaces, wrong dashes, O↔0, I↔1, B↔8.
 */
/** OCR often reads letters as look-alike digits (B→8, S→5…); undo that where a letter must be. */
const letterOnly = (c: string) => ({ '8': 'B', '5': 'S', '0': 'O', '1': 'I', '2': 'Z', '6': 'G', '4': 'A' })[c] ?? c.toUpperCase()

export function parseSku(text: string): Pick<LabelGuess, 'sku' | 'netWeight' | 'refill'> | null {
  const re = /([A-Z0-9])\s?([0-9OQDILS|]{2})\s?[-–—_.~]\s?([A-Z0-9])\s?([0-9OQDIL|]{1,2})\s?[-–—_.~]\s?1\s?[.,]\s?7\d(?:\s?[-–—_.~]\s?([0-9OQDILS|]{3,4}))?(?:\s?[-–—_.~]\s?(SPL\s?FR[E3]{1,2}|SPLF\w*|SPL|REF\w*|SP|RE))?/gi
  for (const m of text.matchAll(re)) {
    const sku = `${letterOnly(m[1])}${digitsOnly(m[2])}-${letterOnly(m[3])}${digitsOnly(m[4])}`
    if (!colorBySku(sku)) continue
    const out: Pick<LabelGuess, 'sku' | 'netWeight' | 'refill'> = { sku }
    const w = m[5] ? parseInt(digitsOnly(m[5]), 10) : NaN
    if (w >= 100 && w <= 5000) out.netWeight = w
    if (m[6]) out.refill = /^RE|F/i.test(m[6])
    return out
  }
  return null
}

const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9+]/g, '')

/**
 * Turn OCR text from a spool / box label into spool fields by matching against the Bambu catalogue.
 * Pure function: easy to unit-test and to reuse with native OCR (Apple Vision / ML Kit) later.
 */
export function parseLabel(text: string): LabelGuess {
  const guess: LabelGuess = { rawText: text }
  const flat = squash(text)
  if (!flat) return guess

  if (flat.includes('BAMBU')) guess.brand = 'Bambu Lab'

  // Net weight: "1 kg", "1.0KG", "0.5 kg", "250 g", "1000g".
  const kg = text.match(/(\d+(?:[.,]\d+)?)\s*kg/i)
  const g = text.match(/(\d{3,4})\s*g\b/i)
  if (kg) guess.netWeight = Math.round(parseFloat(kg[1].replace(',', '.')) * 1000)
  else if (g) guess.netWeight = parseInt(g[1], 10)
  if (guess.netWeight && (guess.netWeight < 100 || guess.netWeight > 5000)) delete guess.netWeight

  // Best case: the box SKU (printed under the barcode) identifies material and colour exactly.
  const sku = parseSku(text)
  const saysRefill = /\bREFILL\b|SPOOL[\s-]?FREE|WITHOUT\s+SPOOL/i.test(text)
  // The round badge on the side label of a spool box reads "With Spool".
  const saysSpool = !saysRefill && /\bWITH\s*SPOOL\b/i.test(text)
  if (sku) {
    if (sku.refill === undefined && saysRefill) sku.refill = true
    if (sku.refill === undefined && saysSpool) sku.refill = false
    const c = colorBySku(sku.sku!)!
    Object.assign(guess, sku, { brand: 'Bambu Lab', material: c.line, colorName: c.name, colorCode: c.code, hex: c.hex, matchedBy: 'sku' })
    return guess
  }

  const words = new Set(text.toUpperCase().split(/[^A-Z0-9+]+/).filter(Boolean))
  /** All words of a name present as separate words in the text (in any order: labels split "PLA" / "Silk+"). */
  const hasWords = (name: string) => name.toUpperCase().split(/[^A-Z0-9+]+/).filter(Boolean).every((w) => words.has(w))
  const lineNames = materialNames().sort((a, b) => squash(b).length - squash(a).length)
  const line = lineNames.find(hasWords)

  // Next best: the 5-digit Bambu colour code from the spool label. Other numbers can look like one,
  // so a code whose material is also printed on the label wins.
  const codes = [...text.matchAll(/(?<!\d)(\d{5})(?!\d)/g)].map((m) => colorByCode(m[1])).filter((c) => !!c)
  const code = codes.find((c) => c.line === line) ?? codes[0]
  if (code) {
    Object.assign(guess, { brand: 'Bambu Lab', material: code.line, colorName: code.name, colorCode: code.code, hex: code.hex, matchedBy: 'code' })
    // Confirmed: the material printed on the label is this code's material (one misread digit can land on another filament).
    guess.confirmed = code.line === line
    if (saysRefill) guess.refill = true
    else if (saysSpool) guess.refill = false
    return guess
  }

  // Otherwise names, as whole words only (OCR noise is full of short letter runs like "RED").
  if (line) guess.material = line
  else for (const m of ['PETG', 'PLA', 'ABS', 'ASA', 'TPU', 'PC']) if (words.has(m)) { guess.material = m; break }

  // Colour: longest catalogue name present, preferring the detected material line.
  const candidates = catalog()
    .colors.filter((c) => hasWords(c.name))
    .sort((a, b) => squash(b.name).length - squash(a.name).length || (b.line === guess.material ? 1 : 0) - (a.line === guess.material ? 1 : 0))
  if (candidates.length) {
    const top = candidates[0]
    const pick = candidates.find((c) => c.name === top.name && c.line === guess.material) ?? top
    guess.colorName = pick.name
    guess.hex = pick.hex
    if (pick.line === guess.material) guess.colorCode = pick.code
  }
  // A colour name alone in noise is not a recognition; with the material printed next to it, it is.
  if (guess.material && (line || guess.colorName)) guess.matchedBy = 'name'
  if (saysRefill && guess.matchedBy) guess.refill = true
  else if (saysSpool && guess.matchedBy) guess.refill = false

  return guess
}

/** Photo → canvas (EXIF rotation applied), at most `max` px on the long side. */
async function toCanvas(file: Blob, max = 2400): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c
}

/**
 * The strip right under a barcode, straightened and enlarged — where Bambu prints "SKU: A15-B0-1.75-1000-SPL".
 * Works for tilted or sideways barcodes: the strip follows the barcode's own axes.
 */
function stripUnder(src: HTMLCanvasElement, box: BarcodeHit['box'], scale = 3): HTMLCanvasElement {
  const { topLeft: tl, topRight: tr, bottomLeft: bl } = box
  const len = Math.hypot(tr.x - tl.x, tr.y - tl.y) || 1
  const barH = Math.hypot(bl.x - tl.x, bl.y - tl.y) || len * 0.25
  const u = { x: (tr.x - tl.x) / len, y: (tr.y - tl.y) / len } // along the barcode
  const v = { x: -u.y, y: u.x } // perpendicular, pointing below it
  const pad = len * 0.2
  const w = len + pad * 2
  const h = Math.max(barH * 0.55, 24)
  const origin = { x: bl.x - u.x * pad + v.x * barH * 0.03, y: bl.y - u.y * pad + v.y * barH * 0.03 }
  const out = document.createElement('canvas')
  out.width = Math.round(w * scale)
  out.height = Math.round(h * scale)
  const ctx = out.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.filter = 'grayscale(1) contrast(1.4)'
  const e = -(u.x * origin.x + u.y * origin.y)
  const f = -(v.x * origin.x + v.y * origin.y)
  ctx.setTransform(u.x * scale, v.x * scale, u.y * scale, v.y * scale, e * scale, f * scale)
  ctx.drawImage(src, 0, 0)
  return out
}

/** Grey, contrasted copy turned `deg` degrees clockwise (0/90/180/270). */
function upright(src: HTMLCanvasElement, deg: number): HTMLCanvasElement {
  const side = deg % 180 !== 0
  const c = document.createElement('canvas')
  c.width = side ? src.height : src.width
  c.height = side ? src.width : src.height
  const ctx = c.getContext('2d')!
  ctx.filter = 'grayscale(1) contrast(1.3)'
  ctx.translate(c.width / 2, c.height / 2)
  ctx.rotate((deg * Math.PI) / 180)
  ctx.drawImage(src, -src.width / 2, -src.height / 2)
  return c
}

/** iPhone Safari has a small budget for all canvases together and frees them late: give the memory back now. */
export function release(c: HTMLCanvasElement) {
  c.width = 0
  c.height = 0
}

/** White labels on the photo, found on a small copy. */
function labelsOn(src: HTMLCanvasElement): LabelRect[] {
  const k = 400 / Math.max(src.width, src.height)
  const c = document.createElement('canvas')
  c.width = Math.round(src.width * k)
  c.height = Math.round(src.height * k)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(src, 0, 0, c.width, c.height)
  const found = findLabels(ctx.getImageData(0, 0, c.width, c.height), src.width / c.width, 2)
  release(c)
  return found
}

/**
 * One label cut out of the photo: straightened so its long side runs left→right (`flip` turns it upside down),
 * with a margin, and enlarged so the small print is big enough to read.
 */
function cutLabel(src: HTMLCanvasElement, r: LabelRect, flip: boolean): HTMLCanvasElement {
  const long = r.long * 1.12
  const short = r.short * 1.3
  const scale = Math.min(3, Math.max(1, 700 / short), 3200 / long)
  const c = document.createElement('canvas')
  c.width = Math.round(long * scale)
  c.height = Math.round(short * scale)
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.filter = 'grayscale(1) contrast(1.3)'
  ctx.translate(c.width / 2, c.height / 2)
  ctx.scale(scale, scale)
  ctx.rotate(-r.angle + (flip ? Math.PI : 0))
  ctx.translate(-r.cx, -r.cy)
  ctx.drawImage(src, 0, 0)
  return c
}

/** The white labels of a picture as small grey JPEGs (for the opt-in recognition samples). Never the whole picture. */
export async function labelCrops(src: HTMLCanvasElement): Promise<Blob[]> {
  const out: Blob[] = []
  for (const r of labelsOn(src)) {
    const cut = cutLabel(src, r, false)
    const k = Math.min(1, 1600 / Math.max(cut.width, cut.height))
    const c = document.createElement('canvas')
    c.width = Math.round(cut.width * k)
    c.height = Math.round(cut.height * k)
    c.getContext('2d')!.drawImage(cut, 0, 0, c.width, c.height)
    release(cut)
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.8))
    release(c)
    if (b) out.push(b)
  }
  return out
}

/** A photo file as a canvas (EXIF-rotated, at most 2400 px). */
export const photoCanvas = (file: Blob) => toCanvas(file)


const exact = (g: LabelGuess) => g.matchedBy === 'sku' || (g.matchedBy === 'code' && !!g.confirmed)
/** Unconfirmed colour code beats names; names beat nothing. */
const rank = (g: LabelGuess) => (exact(g) ? 3 : g.matchedBy === 'code' ? 2 : g.matchedBy ? 1 : 0)

export interface ScanResult {
  guess: LabelGuess
  barcode: BarcodeHit | null
}

type Worker = Awaited<ReturnType<typeof import('tesseract.js').createWorker>>

/** A text reader (Tesseract, bundled → offline). Keep one open while scanning live; close it when done. */
export async function openReader(onProgress?: (p: number) => void): Promise<Worker> {
  const { createWorker } = await import('tesseract.js')
  const ocrDir = new URL('ocr/', document.baseURI).href // bundled by scripts/copy-ocr.mjs → works offline
  return createWorker('eng', 1, {
    workerPath: ocrDir + 'worker.min.js',
    corePath: ocrDir,
    langPath: ocrDir.replace(/\/$/, ''),
    gzip: true,
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress?.(m.progress)
    },
  })
}

/**
 * Reads one picture (photo or camera frame), on-device:
 * 1. barcode (and our own spool QR), unless the caller already has it;
 * 2. the SKU line under the barcode, read precisely as one line of text;
 * 3. the white labels, cut out and straightened → 5-digit colour code or names;
 * 4. with `thorough`, the whole picture turned every way (slow; for photos, not for live frames).
 */
export async function readPicture(
  canvas: HTMLCanvasElement,
  worker: Worker,
  opts: { thorough?: boolean; barcode?: BarcodeHit | null; onStage?: (n: number) => void } = {},
): Promise<ScanResult> {
  const { PSM } = await import('tesseract.js')
  let stage = 0
  const step = () => opts.onStage?.((stage = Math.min(stage + 1, 4)))
  const barcode =
    opts.barcode !== undefined
      ? opts.barcode
      : await readBarcode(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)).catch(() => null)
  if (barcode?.format === 'QRCode') return { guess: { rawText: '' }, barcode }

  let stripText = ''
  if (barcode) {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_LINE,
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.,: ',
    })
    // The barcode's corners may come back turned around (photo upside down / sideways), so try both sides.
    const b = barcode.box
    const turned = { topLeft: b.bottomRight, topRight: b.bottomLeft, bottomRight: b.topLeft, bottomLeft: b.topRight }
    for (const box of [b, turned]) {
      const strip = stripUnder(canvas, box)
      const text = (await worker.recognize(strip)).data.text
      release(strip)
      stripText = [stripText, text].filter(Boolean).join('\n')
      const hit = parseLabel(text)
      if (hit.matchedBy === 'sku') return { guess: { ...hit, rawText: text.trim() }, barcode }
    }
  }
  step()
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, tessedit_char_whitelist: '' })
  let best: LabelGuess = parseLabel(stripText)
  const keep = (guess: LabelGuess, text: string) => {
    if (rank(guess) > rank(best)) best = guess
    else if (!best.matchedBy && text.trim().length > best.rawText.trim().length) best = guess
  }

  // The white labels: cut out, straightened, enlarged. Smaller and sharper than the whole photo,
  // and the label's long side tells how it is turned, so at most two tries per label.
  for (const r of labelsOn(canvas)) {
    for (const flip of [false, true]) {
      const cut = cutLabel(canvas, r, flip)
      const text = (await worker.recognize(cut)).data.text
      release(cut)
      const guess = parseLabel([stripText, text].join('\n'))
      if (exact(guess)) return { guess, barcode }
      keep(guess, text)
      step()
    }
  }
  if (!opts.thorough) return { guess: best, barcode }

  // Labels are often photographed sideways and the label may not stand out (white background):
  // the whole photo, as the barcode is turned, upright, sideways both ways, upside down.
  const turns = [0, 270, 90, 180]
  if (barcode?.orientation) turns.unshift((360 - (((barcode.orientation % 360) + 360) % 360)) % 360)
  const tried = new Set<number>()
  for (const deg of turns) {
    if (tried.has(deg)) continue
    tried.add(deg)
    const turned = upright(canvas, deg)
    const full = (await worker.recognize(turned)).data.text
    release(turned)
    const guess = parseLabel([stripText, full].join('\n'))
    if (exact(guess)) return { guess, barcode }
    keep(guess, full)
    step()
  }
  return { guess: best, barcode }
}

/** A photo (camera or library): everything `readPicture` can find, trying hard. */
export async function scanPhoto(file: Blob, onProgress?: (p: number) => void): Promise<ScanResult> {
  const canvas = await toCanvas(file)
  let stage = 0
  const worker = await openReader((p) => onProgress?.(Math.min(0.99, 0.1 + 0.18 * (stage + p))))
  try {
    onProgress?.(0.1)
    return await readPicture(canvas, worker, { thorough: true, onStage: (n) => (stage = n) })
  } finally {
    release(canvas)
    await worker.terminate()
  }
}
