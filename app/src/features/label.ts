import { catalog, colorByCode, materialNames } from '../data/catalog'

export interface LabelGuess {
  brand?: string
  material?: string
  colorName?: string
  colorCode?: string
  hex?: string
  netWeight?: number
  rawText: string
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

  // Best case: the 5-digit Bambu colour code printed on the label identifies material and colour exactly.
  for (const m of text.matchAll(/(?<!\d)(\d{5})(?!\d)/g)) {
    const c = colorByCode(m[1])
    if (c) {
      Object.assign(guess, { brand: 'Bambu Lab', material: c.line, colorName: c.name, colorCode: c.code, hex: c.hex })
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

  return guess
}

/** Downscale a photo before OCR: faster and usually more accurate. */
async function prepare(file: Blob): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file)
    const max = 1600
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k)
    c.height = Math.round(bmp.height * k)
    const ctx = c.getContext('2d')!
    ctx.filter = 'grayscale(1) contrast(1.3)'
    ctx.drawImage(bmp, 0, 0, c.width, c.height)
    return await new Promise((res) => c.toBlob((b) => res(b ?? file), 'image/jpeg', 0.9))
  } catch {
    return file
  }
}

/** On-device OCR (tesseract.js, loaded only when first used). */
export async function readLabel(file: Blob, onProgress?: (p: number) => void): Promise<LabelGuess> {
  const { createWorker } = await import('tesseract.js')
  const ocrDir = new URL('ocr/', document.baseURI).href // bundled by scripts/copy-ocr.mjs → works offline
  const worker = await createWorker('eng', 1, {
    workerPath: ocrDir + 'worker.min.js',
    corePath: ocrDir,
    langPath: ocrDir.replace(/\/$/, ''),
    gzip: true,
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress?.(m.progress)
    },
  })
  try {
    const img = await prepare(file)
    const { data } = await worker.recognize(img)
    return parseLabel(data.text)
  } finally {
    await worker.terminate()
  }
}
