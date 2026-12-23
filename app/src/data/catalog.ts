/**
 * The Bambu Lab catalogue in use: a bundled snapshot (bambu-catalog.json, made by `npm run import:bambu`
 * from the Bambu Studio repository) or a newer one fetched in Settings and kept on the device.
 */
import bundled from './bambu-catalog.json'
import type { Catalog, CatalogColor, CatalogMaterial } from './bambuImport'
import { getMeta, setMeta } from './db'
import { t } from '../i18n'

export type { CatalogColor, CatalogMaterial }

let current: Catalog = bundled as Catalog
let byCode = new Map<string, CatalogColor>()
let bySku = new Map<string, CatalogColor>()
const index = () => {
  byCode = new Map(current.colors.map((c) => [c.code, c]))
  bySku = new Map(current.colors.filter((c) => c.sku).map((c) => [c.sku, c]))
}
index()

export const catalog = () => current

export function setCatalog(c: Catalog) {
  current = c
  index()
}

/** Use a catalogue saved earlier on this device, if it is newer than the bundled one. */
export async function loadStoredCatalog(): Promise<void> {
  const saved = await getMeta<Catalog | null>('catalog', null)
  // Older saved catalogues have no SKUs: keep the bundled one then.
  if (saved?.colors?.length && 'sku' in saved.colors[0] && saved.fetchedAt > current.fetchedAt) setCatalog(saved)
}

export async function storeCatalog(c: Catalog): Promise<void> {
  await setMeta('catalog', c)
  setCatalog(c)
}

export const materialNames = () => current.materials.map((m) => m.name)

export function materialInfo(name: string): CatalogMaterial | undefined {
  const n = name.trim().toLowerCase()
  return current.materials.find((m) => m.name.toLowerCase() === n)
}

/** Colours to suggest for a material line (all colours if the line is unknown). */
export function colorsFor(material: string): CatalogColor[] {
  const n = material.trim().toLowerCase()
  const same = current.colors.filter((c) => c.line.toLowerCase() === n)
  return same.length ? same : current.colors
}

export const colorByCode = (code: string) => byCode.get(code.trim())

/** Colour by the box SKU prefix, e.g. "A15-B0" (PLA Galaxy Purple). */
export const colorBySku = (sku: string) => bySku.get(sku.trim().toUpperCase())

/** Find a colour by name, preferring the given material line. */
export function findColor(material: string, name: string): CatalogColor | undefined {
  const n = name.trim().toLowerCase()
  if (!n) return undefined
  const m = material.trim().toLowerCase()
  return (
    current.colors.find((c) => c.line.toLowerCase() === m && c.name.toLowerCase() === n) ??
    current.colors.find((c) => c.name.toLowerCase() === n)
  )
}

export const defaultLocations = () => ['AMS Lite 1', 'AMS Lite 2', 'AMS Lite 3', 'AMS Lite 4', t('Сухобокс'), t('Полиця')]
