/**
 * Barcode / QR reading from a photo, fully on-device: zxing-wasm (ZXing C++), loaded only when used.
 * Finds the box barcode on filament boxes (Bambu prints the EAN as Code 128) and our own spool QR codes,
 * and reports where it is, so the SKU line printed under it can be read precisely.
 */
export interface Point {
  x: number
  y: number
}
export interface BarcodeHit {
  text: string
  format: string
  /** Rotation of the barcode in the photo, degrees clockwise (text on the label is usually turned the same way). */
  orientation: number
  /** Corners in the coordinates of the image that was scanned. */
  box: { topLeft: Point; topRight: Point; bottomRight: Point; bottomLeft: Point }
}

let ready: Promise<typeof import('zxing-wasm/reader')> | null = null
function zxing() {
  if (!ready) {
    ready = import('zxing-wasm/reader').then((m) => {
      const dir = new URL('ocr/', document.baseURI).href // bundled by scripts/copy-ocr.mjs → works offline
      m.prepareZXingModule({ overrides: { locateFile: (path: string) => dir + path }, fireImmediately: true })
      return m
    })
  }
  return ready
}

export async function readBarcode(image: ImageData): Promise<BarcodeHit | null> {
  const { readBarcodes } = await zxing()
  const found = await readBarcodes(image, {
    tryHarder: true,
    tryRotate: true,
    formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39', 'QRCode', 'DataMatrix'],
    maxNumberOfSymbols: 4,
  })
  // Prefer our own QR (opens the spool), then any valid product barcode.
  const ok = found.filter((r) => r.isValid && r.text)
  const pick = ok.find((r) => r.format === 'QRCode') ?? ok[0]
  return pick ? { text: pick.text, format: pick.format, orientation: pick.orientation, box: pick.position } : null
}

/** Product number (EAN/UPC digits, even when printed as Code 128) from a scan, '' otherwise. */
export function productCode(hit: BarcodeHit | null): string {
  if (!hit || hit.format === 'QRCode' || hit.format === 'DataMatrix') return ''
  return /^\d{8,14}$/.test(hit.text) ? hit.text : ''
}
