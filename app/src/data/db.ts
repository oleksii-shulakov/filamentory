import Dexie, { type Table } from 'dexie'
import { t } from '../i18n'

export type SpoolStatus = 'sealed' | 'open' | 'empty'

/**
 * One spool of filament. The same shape is stored locally (IndexedDB),
 * sent to the sync server and exported to backups.
 * `updatedAt` (ms) drives last-writer-wins merging; `deleted` is a soft delete
 * so removals can be synced too.
 */
export interface Spool {
  id: string
  brand: string
  material: string
  colorName: string
  colorCode: string // Bambu colour code from the label, e.g. 10300 ('' if unknown)
  hex: string
  netWeight: number // g of filament on a full spool
  remaining: number // g left (estimate)
  spoolWeight: number // g of the empty spool (tare) for weighing
  location: string
  status: SpoolStatus
  refill: boolean
  driedAt: string // yyyy-mm-dd or ''
  notes: string
  tagUid: string // NFC tag UID linked to this spool ('' if none)
  barcode: string // EAN/UPC from the box ('' if none); a known barcode identifies the next spool instantly
  createdAt: number
  updatedAt: number
  deleted: 0 | 1
  dirty: 0 | 1 // 1 = changed locally since the last sync
}

export interface Meta {
  key: string
  value: unknown
}

/** A label cut out of a scanned photo, kept only when the person turned that on (see features/samples). */
export interface Sample {
  id: string
  at: number
  blob: Blob
  result: string
}

class FilamentDB extends Dexie {
  spools!: Table<Spool, string>
  meta!: Table<Meta, string>
  samples!: Table<Sample, string>
  constructor() {
    super('filament-catalog')
    this.version(1).stores({
      spools: 'id, updatedAt, dirty, deleted, location, material, tagUid',
      meta: 'key',
    })
    this.version(2).stores({
      spools: 'id, updatedAt, dirty, deleted, location, material, tagUid, barcode',
    })
    this.version(3).stores({ samples: 'id, at' })
  }
}

export const db = new FilamentDB()

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

export function blankSpool(partial: Partial<Spool> = {}): Spool {
  const now = Date.now()
  return {
    id: newId(),
    brand: 'Bambu Lab',
    material: 'PLA Basic',
    colorName: '',
    colorCode: '',
    hex: '#9aa0a6',
    netWeight: 1000,
    remaining: 1000,
    spoolWeight: 250,
    location: '',
    status: 'sealed',
    refill: false,
    driedAt: '',
    notes: '',
    tagUid: '',
    barcode: '',
    createdAt: now,
    updatedAt: now,
    deleted: 0,
    dirty: 1,
    ...partial,
  }
}

/** Save a spool locally and mark it for the next sync. */
export async function saveSpool(s: Spool): Promise<void> {
  await db.spools.put({ ...s, updatedAt: Date.now(), dirty: 1 })
}

export async function softDelete(id: string): Promise<void> {
  await db.spools.update(id, { deleted: 1, updatedAt: Date.now(), dirty: 1 })
}

export async function restore(id: string): Promise<void> {
  await db.spools.update(id, { deleted: 0, updatedAt: Date.now(), dirty: 1 })
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key)
  return row ? (row.value as T) : fallback
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value })
}

export function percent(s: Pick<Spool, 'remaining' | 'netWeight'>): number {
  if (!s.netWeight) return 0
  return Math.max(0, Math.min(100, Math.round((s.remaining / s.netWeight) * 100)))
}

/** Backup: plain JSON of every spool, deleted ones excluded. */
export async function exportJson(): Promise<string> {
  const rows = await db.spools.where('deleted').equals(0).toArray()
  const clean = rows.map(({ dirty: _d, ...r }) => r)
  return JSON.stringify({ app: 'filament-catalog', version: 1, exportedAt: new Date().toISOString(), spools: clean }, null, 2)
}

/** Import a backup; newer records win, so importing twice is harmless. */
export async function importJson(text: string): Promise<number> {
  const data = JSON.parse(text)
  const list: Partial<Spool>[] = Array.isArray(data) ? data : data.spools
  if (!Array.isArray(list)) throw new Error(t('Невідомий формат файлу'))
  let n = 0
  await db.transaction('rw', db.spools, async () => {
    for (const raw of list) {
      if (!raw || typeof raw.id !== 'string') continue
      const incoming = blankSpool({ ...raw, dirty: 1 } as Partial<Spool>)
      const existing = await db.spools.get(incoming.id)
      if (!existing || existing.updatedAt < incoming.updatedAt) {
        await db.spools.put(incoming)
        n++
      }
    }
  })
  return n
}
