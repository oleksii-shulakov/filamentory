import { catalog, colorByCode, colorBySku, materialNames } from '../data/catalog'
import { readBarcode, type BarcodeHit } from './barcode'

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
  rawText: string
}

// OCR often confuses letters and digits; fix them only where the SKU format expects digits.
const digitsOnly = (s: string) => s.toUpperCase().replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2')

/**
 * Box SKU, e.g. "SKU: A15-B0-1.75-1000-SPL": material A15 (Bambu id GFA15), colour B0, Ø1.75, 1000 g,
 * SPL = with spool / REF = refill. Tolerates OCR noise: spaces, wrong dashes, O↔0, I↔1, B↔8.
 */
/** OCR often reads letters as look-alike digits (B→8, S→5…); undo that where a letter must be. */
const letterOnly = (c: string) => ({ '8': 'B', '5': 'S', '0': 'O', '1': 'I', '2': 'Z', '6': 'G', '4': 'A' })[c] ?? c.toUpperCase()

export function parseSku(text: string): Pick<LabelGuess, 'sku' | 'netWeight' | 'refill'> | null {
  const re = /([A-Z0-9])\s?([0-9OQDILS|]{2})\s?[-–—_.]\s?([A-Z0-9])\s?([0-9OQDIL|])\s?[-–—_.]\s?1\s?[.,]\s?75(?:\s?[-–—_.]\s?([0-9OQDILS|]{3,4}))?(?:\s?[-–—_.]\s?(SPL|REF|SP|RE))?/gi
  for (const m of text.matchAll(re)) {
    const sku = `${letterOnly(m[1])}${digitsOnly(m[2])}-${letterOnly(m[3])}${digitsOnly(m[4])}`
    if (!colorBySku(sku)) continue
    const out: Pick<LabelGuess, 'sku' | 'netWeight' | 'refill'> = { sku }
    const w = m[5] ? parseInt(digitsOnly(m[5]), 10) : NaN
    if (w >= 100 && w <= 5000) out.netWeight = w
    if (m[6]) out.refill = /^RE/i.test(m[6])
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
  if (sku) {
    const c = colorBySku(sku.sku!)!
    Object.assign(guess, sku, { brand: 'Bambu Lab', material: c.line, colorName: c.name, colorCode: c.code, hex: c.hex, matchedBy: 'sku' })
    return guess
  }

  // Next best: the 5-digit Bambu colour code from the spool label.
  for (const m of text.matchAll(/(?<!\d)(\d{5})(?!\d)/g)) {
    const c = colorByCode(m[1])
    if (c) {
      Object.assign(guess, { brand: 'Bambu Lab', material: c.line, colorName: c.name, colorCode: c.code, hex: c.hex, matchedBy: 'code' })
      return guess
    }
  }

  // Longest material name found wins ("PLA Silk+" over "PLA").
  const mats = materialNames().sort((a, b) => squash(b).length - squash(a).length)
  for (const m of mats) {
    if (flat.includes(squash(m))) {
      guess.material = m
      break
    }
  }
  if (!guess.material) {
    for (const m of ['PETG', 'PLA', 'ABS', 'ASA', 'TPU', 'PC']) if (flat.includes(m)) { guess.material = m; break }
  }

  // Colour: longest catalogue name present in the text, preferring the detected material line.
  const candidates = catalog()
    .colors.filter((c) => flat.includes(squash(c.name)))
    .sort((a, b) => {
      const pa = a.line === guess.material ? 1 : 0
      const pb = b.line === guess.material ? 1 : 0
      return squash(b.name).length - squash(a.name).length || pb - pa
    })
  if (candidates.length) {
    const top = candidates[0]
    const pick = candidates.find((c) => c.name === top.name && c.line === guess.material) ?? top
    guess.colorName = pick.name
    guess.hex = pick.hex
    if (pick.line === guess.material) guess.colorCode = pick.code
  }
  if (guess.material || guess.colorName) guess.matchedBy = 'name'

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

function grayscale(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = src.width
  c.height = src.height
  const ctx = c.getContext('2d')!
  ctx.filter = 'grayscale(1) contrast(1.3)'
  ctx.drawImage(src, 0, 0)
  return c
}

export interface ScanResult {
  guess: LabelGuess
  barcode: BarcodeHit | null
}

/**
 * Everything a photo of a spool or box can tell, on-device:
 * 1. barcode (and our own spool QR) with zxing-wasm;
 * 2. the SKU line under the barcode, read precisely as one line of text;
 * 3. otherwise OCR of the whole photo (sparse text) → 5-digit colour code or names.
 */
export async function scanPhoto(file: Blob, onProgress?: (p: number) => void): Promise<ScanResult> {
  const canvas = await toCanvas(file)
  const image = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  const barcode = await readBarcode(image).catch(() => null)
  onProgress?.(0.1)
  if (barcode?.format === 'QRCode') return { guess: { rawText: '' }, barcode }

  const { createWorker, PSM } = await import('tesseract.js')
  const ocrDir = new URL('ocr/', document.baseURI).href // bundled by scripts/copy-ocr.mjs → works offline
  let stage = 0
  const worker = await createWorker('eng', 1, {
    workerPath: ocrDir + 'worker.min.js',
    corePath: ocrDir,
    langPath: ocrDir.replace(/\/$/, ''),
    gzip: true,
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress?.(0.1 + (stage === 0 ? 0.3 : 0.6) * m.progress + (stage === 0 ? 0 : 0.3))
    },
  })
  try {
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
        const text = (await worker.recognize(stripUnder(canvas, box))).data.text
        stripText = [stripText, text].filter(Boolean).join('\n')
        const hit = parseLabel(text)
        if (hit.matchedBy === 'sku') return { guess: { ...hit, rawText: text.trim() }, barcode }
      }
    }
    stage = 1
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, tessedit_char_whitelist: '' })
    const full = (await worker.recognize(grayscale(canvas))).data.text
    const guess = parseLabel([stripText, full].join('\n'))
    return { guess, barcode }
  } finally {
    await worker.terminate()
  }
}
