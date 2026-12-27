import { db, getMeta, setMeta } from '../data/db'
import { labelCrops } from './label'

/**
 * Opt-in (off by default): keep the labels cut out of scanned photos, so the person can send them
 * to improve recognition. Only the white labels are kept, straightened and grey, never the whole photo.
 * Nothing leaves the phone by itself: sending is the person's own share.
 */
export const MAX_SAMPLES = 200

let enabled: boolean | null = null

export async function collecting(): Promise<boolean> {
  if (enabled === null) enabled = await getMeta<boolean>('collectSamples', false)
  return enabled
}

export async function setCollecting(on: boolean) {
  enabled = on
  await setMeta('collectSamples', on)
}

/** Keep the labels on this picture, with what was read from it (the result helps tell right from wrong). */
export async function keepSamples(src: HTMLCanvasElement, result: string) {
  if (!(await collecting())) return
  const blobs = await labelCrops(src)
  if (!blobs.length) return
  const at = Date.now()
  await db.samples.bulkAdd(blobs.map((blob, i) => ({ id: `${at}-${i}-${Math.random().toString(36).slice(2, 6)}`, at, blob, result })))
  const n = await db.samples.count()
  if (n > MAX_SAMPLES) {
    const old = await db.samples.orderBy('at').limit(n - MAX_SAMPLES).primaryKeys()
    await db.samples.bulkDelete(old)
  }
}

export const sampleCount = () => db.samples.count()
export const clearSamples = () => db.samples.clear()

/** The kept labels as files for the share sheet (mail, AirDrop, Files…), with a small index of results. */
export async function sampleFiles(): Promise<File[]> {
  const all = await db.samples.orderBy('at').toArray()
  const files = all.map((s, i) => new File([s.blob], `label-${String(i + 1).padStart(3, '0')}.jpg`, { type: 'image/jpeg' }))
  const index = all.map((s, i) => `label-${String(i + 1).padStart(3, '0')}.jpg\t${new Date(s.at).toISOString()}\t${s.result}`).join('\n')
  files.push(new File([index], 'labels.tsv', { type: 'text/tab-separated-values' }))
  return files
}
