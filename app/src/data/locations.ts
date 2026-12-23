import { db, getMeta, saveSpool, setMeta } from './db'
import { defaultLocations } from './catalog'

/** Storage places the user keeps a list of (Settings-free, edited right from the spool form). */
export async function getLocations(): Promise<string[]> {
  return getMeta<string[]>('locations', defaultLocations())
}

export async function saveLocations(list: string[]): Promise<void> {
  const clean = [...new Set(list.map((l) => l.trim()).filter(Boolean))]
  await setMeta('locations', clean)
}

/** Rename a place everywhere: in the list and on every spool stored there. Returns how many spools moved. */
export async function renameLocation(from: string, to: string): Promise<number> {
  const name = to.trim()
  if (!name || name === from) return 0
  const list = await getLocations()
  await saveLocations(list.map((l) => (l === from ? name : l)))
  const spools = await db.spools.where('location').equals(from).toArray()
  for (const s of spools) await saveSpool({ ...s, location: name })
  return spools.length
}
