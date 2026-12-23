import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { CapacitorNfc, type NdefRecord, type NfcEvent } from '@capgo/capacitor-nfc'
import { t } from '../i18n'

/**
 * NFC in one place for every platform:
 * - iOS / Android app (Capacitor): @capgo/capacitor-nfc
 * - Android Chrome (PWA / browser): Web NFC (NDEFReader)
 * - iPhone Safari / desktop: not available → QR code fallback in the UI
 *
 * Tags carry a URL record such as  https://your-host/#spool=<id>  (or filamentory://open#spool=<id> in the app),
 * so a tapped sticker opens the spool even when the app isn't running.
 * The tag UID is also stored on the spool, which lets factory tags be linked too (Android reads the UID
 * of Bambu's own MIFARE Classic tags; iPhones can't read those at all).
 */

export type NfcMode = 'native' | 'web' | null

export interface TagRead {
  uid: string // hex, '' if unknown
  text: string | null // first URL/text record
}

declare global {
  interface Window {
    NDEFReader?: new () => WebNdefReader
  }
}
interface WebNdefRecord {
  recordType: string
  data?: DataView
  encoding?: string
}
interface WebNdefReader extends EventTarget {
  scan(opts?: { signal?: AbortSignal }): Promise<void>
  write(msg: { records: { recordType: string; data: string }[] }, opts?: { signal?: AbortSignal; overwrite?: boolean }): Promise<void>
  onreading: ((e: Event & { serialNumber: string; message: { records: WebNdefRecord[] } }) => void) | null
  onreadingerror: ((e: Event) => void) | null
}

export async function nfcMode(): Promise<NfcMode> {
  if (Capacitor.isNativePlatform()) {
    try {
      const { supported } = await CapacitorNfc.isSupported()
      return supported ? 'native' : null
    } catch {
      return null
    }
  }
  return typeof window !== 'undefined' && 'NDEFReader' in window ? 'web' : null
}

// ---- NDEF helpers -------------------------------------------------------

const URI_PREFIXES = ['', 'http://www.', 'https://www.', 'http://', 'https://']

function uriRecord(url: string): NdefRecord {
  let code = 0
  let rest = url
  for (let i = URI_PREFIXES.length - 1; i > 0; i--) {
    if (url.startsWith(URI_PREFIXES[i])) {
      code = i
      rest = url.slice(URI_PREFIXES[i].length)
      break
    }
  }
  return { tnf: 1, type: [0x55], id: [], payload: [code, ...new TextEncoder().encode(rest)] }
}

function decodeRecord(r: NdefRecord): string | null {
  if (r.tnf !== 1 || !r.type?.length) return null
  const t = String.fromCharCode(r.type[0])
  const bytes = new Uint8Array(r.payload ?? [])
  if (t === 'U') return (URI_PREFIXES[bytes[0]] ?? '') + new TextDecoder().decode(bytes.slice(1))
  if (t === 'T') {
    const langLen = bytes[0] & 0x3f
    return new TextDecoder().decode(bytes.slice(1 + langLen))
  }
  return null
}

const toHex = (bytes?: number[]) => (bytes ?? []).map((b) => (b & 0xff).toString(16).padStart(2, '0')).join(':')

// ---- read ---------------------------------------------------------------

export async function readTag(signal: AbortSignal): Promise<TagRead> {
  const mode = await nfcMode()
  if (mode === 'native') return nativeOnce(signal, null)
  if (mode === 'web') {
    const reader = new window.NDEFReader!()
    await reader.scan({ signal })
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      reader.onreadingerror = () => reject(new Error(t('Не вдалося прочитати мітку — спробуй ще раз')))
      reader.onreading = (e) => {
        let text: string | null = null
        for (const r of e.message.records) {
          if ((r.recordType === 'url' || r.recordType === 'text') && r.data) {
            text = new TextDecoder(r.encoding || 'utf-8').decode(r.data)
            break
          }
        }
        resolve({ uid: e.serialNumber || '', text })
      }
    })
  }
  throw new Error(t('NFC недоступний на цьому пристрої'))
}

// ---- write --------------------------------------------------------------

export async function writeTag(url: string, signal: AbortSignal): Promise<TagRead> {
  const mode = await nfcMode()
  if (mode === 'native') return nativeOnce(signal, url)
  if (mode === 'web') {
    const writer = new window.NDEFReader!()
    await writer.write({ records: [{ recordType: 'url', data: url }] }, { signal, overwrite: true })
    return { uid: '', text: url }
  }
  throw new Error(t('NFC недоступний на цьому пристрої'))
}

/** One native session: wait for a tag, optionally write to it, then stop. */
async function nativeOnce(signal: AbortSignal, writeUrl: string | null): Promise<TagRead> {
  let handle: PluginListenerHandle | null = null
  const cleanup = async () => {
    try { await handle?.remove() } catch { /* ignore */ }
    try { await CapacitorNfc.stopScanning() } catch { /* ignore */ }
  }
  try {
    const result = await new Promise<TagRead>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      CapacitorNfc.addListener('nfcEvent', async (e: NfcEvent) => {
        try {
          const uid = toHex(e.tag?.id)
          if (writeUrl) {
            await CapacitorNfc.write({ records: [uriRecord(writeUrl)], allowFormat: true })
            resolve({ uid, text: writeUrl })
          } else {
            const text = (e.tag?.ndefMessage ?? []).map(decodeRecord).find((x) => x) ?? null
            resolve({ uid, text })
          }
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)))
        }
      })
        .then((h) => (handle = h))
        .then(() =>
          CapacitorNfc.startScanning({
            invalidateAfterFirstRead: !writeUrl,
            alertMessage: writeUrl ? t('Піднеси телефон до наліпки, щоб записати') : t('Піднеси телефон до мітки котушки'),
          }),
        )
        .catch(reject)
    })
    return result
  } finally {
    await cleanup()
  }
}
