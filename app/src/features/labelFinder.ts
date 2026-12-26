/**
 * Finds white labels on a photo: Bambu boxes carry a long white label on brown cardboard,
 * and the barcode sticker is white too. Works on a small copy of the photo (fast), returns
 * each label as a rotated rectangle in the photo's own coordinates, long side first.
 */
export interface LabelRect {
  /** Centre, photo pixels. */
  cx: number
  cy: number
  /** Direction of the long side, radians (0 = along x). */
  angle: number
  /** Long and short side, photo pixels. */
  long: number
  short: number
  /** How sure we are this is a label: filled, elongated, big. */
  score: number
}

interface Img {
  data: Uint8ClampedArray
  width: number
  height: number
}

/** `img` should be small (≈400 px on the long side); `scale` maps its pixels back to the photo. */
export function findLabels(img: Img, scale = 1, max = 3): LabelRect[] {
  const { data, width: w, height: h } = img
  const n = w * h

  // 1. White = bright and colourless. Brightness is relative: photos in a dim room are grey, not white.
  const val = new Uint8Array(n)
  const sat = new Float32Array(n)
  const hist = new Uint32Array(256)
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b)
    val[i] = mx
    sat[i] = mx ? (mx - mn) / mx : 0
    hist[mx]++
  }
  let acc = 0, p97 = 255
  for (let v = 255; v >= 0; v--) {
    acc += hist[v]
    if (acc > n * 0.03) { p97 = v; break }
  }
  // Several passes: a loose one (dim photos) and stricter ones that split a label from a white wall or table next to it.
  const out: LabelRect[] = []
  for (const [vk, sk, split] of [
    [0.72, 0.2, 0],
    [0.86, 0.12, 0],
    [0.72, 0.2, 3],
  ] as const) {
    const minV = Math.max(110, p97 * vk)
    let mask: Uint8Array = new Uint8Array(n)
    for (let i = 0; i < n; i++) mask[i] = val[i] >= minV && sat[i] < sk ? 1 : 0
    // Close the holes the printed text leaves (dilate, then erode)…
    mask = erode(dilate(mask, w, h, 2), w, h, 2)
    // …and optionally cut thin bridges to neighbouring white areas (erode, then dilate back).
    if (split) mask = dilate(erode(mask, w, h, split), w, h, split)
    for (const r of components(mask, w, h, scale)) if (!out.some((o) => same(o, r))) out.push(r)
  }
  return out.sort((p, q) => q.score - p.score).slice(0, max)
}

/** Two rectangles describing the same label. */
function same(a: LabelRect, b: LabelRect): boolean {
  const d = Math.hypot(a.cx - b.cx, a.cy - b.cy)
  return d < Math.min(a.short, b.short) * 0.5 && Math.abs(a.long - b.long) < Math.max(a.long, b.long) * 0.25
}

/** Connected white areas → rotated rectangles from their moments. */
function components(mask: Uint8Array, w: number, h: number, scale: number): LabelRect[] {
  const n = w * h
  const seen = new Uint8Array(n)
  const stack = new Int32Array(n)
  const out: LabelRect[] = []
  const minArea = n * 0.01
  for (let start = 0; start < n; start++) {
    if (!mask[start] || seen[start]) continue
    let top = 0, area = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0
    let touches = 0
    stack[top++] = start
    seen[start] = 1
    const pts: number[] = []
    while (top) {
      const p = stack[--top]
      const x = p % w, y = (p / w) | 0
      area++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y
      pts.push(p)
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touches++
      if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[top++] = p - 1 }
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[top++] = p + 1 }
      if (y > 0 && mask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[top++] = p - w }
      if (y < h - 1 && mask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[top++] = p + w }
    }
    if (area < minArea) continue
    const mx = sx / area, my = sy / area
    const cxx = sxx / area - mx * mx, cyy = syy / area - my * my, cxy = sxy / area - mx * my
    const angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy)
    const ux = Math.cos(angle), uy = Math.sin(angle)
    // Extents along both axes (robust: ignore the outermost 1% — stray specks).
    const a: number[] = [], b: number[] = []
    for (const p of pts) {
      const dx = (p % w) - mx, dy = ((p / w) | 0) - my
      a.push(dx * ux + dy * uy)
      b.push(-dx * uy + dy * ux)
    }
    a.sort((p, q) => p - q)
    b.sort((p, q) => p - q)
    const q = (arr: number[], f: number) => arr[Math.min(arr.length - 1, Math.max(0, Math.round(f * (arr.length - 1))))]
    const a0 = q(a, 0.005), a1 = q(a, 0.995), b0 = q(b, 0.005), b1 = q(b, 0.995)
    const long = a1 - a0 + 1, short = b1 - b0 + 1
    const fill = area / (long * short)
    const aspect = long / short
    // Labels are filled rectangles (rounded ends lose a little), clearly longer than wide,
    // and rarely cut by the photo's edge along most of their outline.
    if (fill < 0.55 || aspect < 1.6) continue
    const edge = touches / Math.sqrt(area)
    const score = area * fill * Math.min(aspect, 6) / (1 + edge)
    // Centre of the extents (not of the mass: text holes shift it).
    const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2
    out.push({
      cx: (mx + ca * ux - cb * uy) * scale,
      cy: (my + ca * uy + cb * ux) * scale,
      angle,
      long: long * scale,
      short: short * scale,
      score,
    })
  }
  return out
}

function dilate(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  return morph(m, w, h, r, 1)
}
function erode(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  return morph(m, w, h, r, 0)
}
/** Square-window morphology, separable: rows then columns. `want` 1 = dilate, 0 = erode. */
function morph(m: Uint8Array, w: number, h: number, r: number, want: 0 | 1): Uint8Array {
  const tmp = new Uint8Array(m.length)
  const out = new Uint8Array(m.length)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let hit = want ? 0 : 1
      for (let k = -r; k <= r && hit !== want; k++) {
        const xx = x + k
        const v = xx < 0 || xx >= w ? 1 - want : m[y * w + xx]
        if (v === want) hit = want
      }
      tmp[y * w + x] = hit
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let hit = want ? 0 : 1
      for (let k = -r; k <= r && hit !== want; k++) {
        const yy = y + k
        const v = yy < 0 || yy >= h ? 1 - want : tmp[yy * w + x]
        if (v === want) hit = want
      }
      out[y * w + x] = hit
    }
  return out
}
