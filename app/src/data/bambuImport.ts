import { t } from '../i18n'
/**
 * Import of the official Bambu Lab filament catalogue from the Bambu Studio repository on GitHub
 * (resources/profiles/BBL/filament):
 *   - filaments_color_codes.json  every colour: 5-digit code from the label, name, hex, material
 *   - "Bambu … @base.json"        material profiles: temperatures, density (resolved through `inherits`)
 *
 * Used both by scripts/import-bambu.ts (bundles a snapshot into the app) and by Settings → "Оновити каталог"
 * (fetches the latest at runtime). Everything goes through `fetchText`, so it also works on a local checkout.
 */

export interface CatalogMaterial {
  id: string // Bambu filament_id, e.g. GFA00
  name: string // e.g. "PLA Basic"
  type: string // base polymer, e.g. "PLA"
  density?: number // g/cm³
  nozzle?: [number, number] // recommended nozzle range, °C
  bed?: number // hot/textured plate, °C
}

export interface CatalogColor {
  code: string // label code, e.g. "10300"
  sku: string // box SKU prefix, e.g. "A00-A0" (from "A00-A0-1.75-1000-SPL")
  materialId: string
  line: string // material name, e.g. "PLA Basic"
  name: string // English name as on the label
  hex: string // primary colour #RRGGBB
  hexes: string[] // all colours for gradient / multi-colour spools
  kind: 'solid' | 'gradient' | 'multi'
}

export interface Catalog {
  source: string
  fetchedAt: string
  materials: CatalogMaterial[]
  colors: CatalogColor[]
}

export const GITHUB_REPO = 'bambulab/BambuStudio'
export const GITHUB_DIR = 'resources/profiles/BBL/filament'
export const RAW_BASE = `https://raw.githubusercontent.com/${GITHUB_REPO}/master/${GITHUB_DIR}/`
export const LIST_URL = `https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_DIR}`

type FetchText = (file: string) => Promise<string>
type ListFiles = () => Promise<string[]>

const KIND: Record<string, CatalogColor['kind']> = { 单色: 'solid', 渐变色: 'gradient', 多拼色: 'multi' }
const rgb = (h: string) => '#' + h.replace('#', '').slice(0, 6).toUpperCase()
const first = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined
const num = (v: unknown) => {
  const n = parseFloat(first(v) ?? '')
  return isFinite(n) && n > 0 ? n : undefined
}

/** Parse filaments_color_codes.json. */
export function parseColors(json: string): CatalogColor[] {
  const data = JSON.parse(json)
  const rows: Record<string, unknown>[] = Array.isArray(data) ? data : data.data
  const out: CatalogColor[] = []
  for (const r of rows ?? []) {
    const names = (r.fila_color_name ?? {}) as Record<string, string>
    const hexes = ((r.fila_color as string[]) ?? []).filter((h) => /^#?[0-9a-f]{6}/i.test(h)).map(rgb)
    const code = String(r.fila_color_code ?? '')
    const line = String(r.fila_type ?? '')
    if (!code || !line || !hexes.length) continue
    const materialId = String(r.fila_id ?? '')
    out.push({
      code,
      sku: r.color_code ? `${materialId.replace(/^GF/, '')}-${String(r.color_code)}` : '',
      materialId,
      line,
      name: names.en || Object.values(names)[0] || code,
      hex: hexes[0],
      hexes,
      kind: KIND[String(r.fila_color_type)] ?? 'solid',
    })
  }
  return out
}

/** Read "Bambu … @base.json" profiles, following `inherits` for temperatures and density. */
async function readMaterials(fetchText: FetchText, files: string[]): Promise<CatalogMaterial[]> {
  const cache = new Map<string, Record<string, unknown> | null>()
  const load = async (name: string) => {
    if (!cache.has(name)) {
      try {
        cache.set(name, JSON.parse(await fetchText(name + '.json')))
      } catch {
        cache.set(name, null)
      }
    }
    return cache.get(name) ?? null
  }
  const resolve = async (name: string, depth = 0): Promise<Record<string, unknown>> => {
    const p = await load(name)
    if (!p || depth > 8) return {}
    const parent = typeof p.inherits === 'string' && p.inherits ? await resolve(p.inherits, depth + 1) : {}
    return { ...parent, ...p }
  }

  const bases = files.filter((f) => /^Bambu .+ @base\.json$/.test(f)).map((f) => f.replace(/\.json$/, ''))
  const out: CatalogMaterial[] = []
  for (const b of bases) {
    const p = await resolve(b)
    const id = first(p.filament_id)
    if (!id) continue
    const lo = num(p.nozzle_temperature_range_low)
    const hi = num(p.nozzle_temperature_range_high)
    out.push({
      id,
      name: b.replace(/^Bambu /, '').replace(/ @base$/, ''),
      type: first(p.filament_type) ?? '',
      density: num(p.filament_density),
      nozzle: lo && hi ? [lo, hi] : undefined,
      bed: num(p.textured_plate_temp) ?? num(p.hot_plate_temp),
    })
  }
  return out
}

export async function importCatalog(opts: { fetchText: FetchText; listFiles?: ListFiles; source: string }): Promise<Catalog> {
  const colors = parseColors(await opts.fetchText('filaments_color_codes.json'))
  if (!colors.length) throw new Error(t('У файлі кольорів нічого не знайдено'))

  // Profile file names come from the directory listing; without it (API limit, offline mirror) they are
  // derived from the material names, which matches Bambu's naming ("Support for PLA/PETG" → "Bambu Support For PLA-PETG @base").
  let files: string[] = []
  try {
    files = opts.listFiles ? await opts.listFiles() : []
  } catch {
    files = []
  }
  if (!files.length) {
    const guesses = new Set<string>()
    for (const line of new Set(colors.map((c) => c.line))) {
      const base = line.replace(/\//g, '-')
      const spaced = line.replace(/\//g, ' ')
      for (const v of [base, base.replace(/\bfor\b/, 'For'), spaced.replace(/\bfor\b/, 'For'), base.replace(/ \(/, '('), base.replace(/ /g, '-')])
        guesses.add(`Bambu ${v} @base.json`)
    }
    files = [...guesses]
  }
  let materials: CatalogMaterial[] = []
  try {
    materials = await readMaterials(opts.fetchText, files)
  } catch {
    materials = [] // colours are the essential part; profiles are a bonus
  }
  // Material names follow the colour file ("Support for PLA/PETG"), profiles fill in details by filament id.
  const byId = new Map(materials.map((m) => [m.id, m]))
  const seen = new Map<string, CatalogMaterial>()
  for (const c of colors) {
    if (seen.has(c.line)) continue
    const m = byId.get(c.materialId)
    seen.set(c.line, { ...(m ?? { type: c.line.split(/[\s-]/)[0] }), id: c.materialId, name: c.line })
  }
  for (const m of materials) if (![...seen.values()].some((s) => s.id === m.id)) seen.set(m.name, m)

  return {
    source: opts.source,
    fetchedAt: new Date().toISOString(),
    materials: [...seen.values()].sort((a, b) => a.name.localeCompare(b.name)),
    colors,
  }
}

/** Runtime import straight from GitHub (raw files + one directory listing via the public API). */
export function importFromGitHub(): Promise<Catalog> {
  return importCatalog({
    source: `github.com/${GITHUB_REPO}`,
    fetchText: async (file) => {
      const r = await fetch(RAW_BASE + encodeURIComponent(file))
      if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`)
      return r.text()
    },
    listFiles: async () => {
      const r = await fetch(LIST_URL)
      if (!r.ok) throw new Error('GitHub API: HTTP ' + r.status)
      return ((await r.json()) as { name: string }[]).map((f) => f.name)
    },
  })
}
