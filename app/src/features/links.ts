import { Capacitor } from '@capacitor/core'
import { getMeta } from '../data/db'

export const APP_SCHEME = 'filamentory'

/** Base of links written to NFC stickers and QR codes. Configurable in Settings. */
export async function linkBase(): Promise<string> {
  const custom = await getMeta<string>('linkBase', '')
  if (custom) return custom
  if (Capacitor.isNativePlatform()) return `${APP_SCHEME}://open`
  return location.origin + location.pathname
}

export async function spoolLink(id: string): Promise<string> {
  return `${await linkBase()}#spool=${id}`
}

/** Extract a spool id from a link, tag text or hash. */
export function parseSpoolId(text: string | null | undefined): string | null {
  if (!text) return null
  const m = text.match(/spool[=/:]([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z-]{6,40})/i)
  return m ? m[1].toLowerCase() : null
}
