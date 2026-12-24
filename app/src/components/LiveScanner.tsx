import { useEffect, useRef, useState } from 'react'
import { blankSpool, db, saveSpool, type Spool } from '../data/db'
import { colorByCode } from '../data/catalog'
import { productCode, readBarcode } from '../features/barcode'
import { openReader, readPicture, type LabelGuess } from '../features/label'
import { parseSpoolId } from '../features/links'
import { t } from '../i18n'
import { LocationSelect } from './LocationSelect'
import { SpoolDisk } from './SpoolDisk'

/** One kind of filament found while scanning, and how many boxes of it. */
interface Found {
  key: string
  fields: Partial<Spool>
  count: number
}

interface Props {
  usage: Record<string, number>
  notify: (m: string) => void
  /** Our own QR code seen: open that spool. */
  onOpenSpool: (id: string) => void
  onClose: () => void
  /** Pick photos from the library (or take one) instead of scanning live. */
  onPickPhotos: () => void
}

/** The same box stays in view for a while: count it again only after it was out of sight this long. */
const AGAIN_MS = 4000

/**
 * Continuous scanning, like a shop's hand scanner: point the camera at boxes one after another,
 * each recognised box beeps and lands in the list; save them all at once.
 * Everything runs on the phone: barcode reader + text reader on camera frames.
 */
export function LiveScanner({ usage, notify, onOpenSpool, onClose, onPickPhotos }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const [items, setItems] = useState<Found[]>([])
  const [status, setStatus] = useState(t('Запускаю камеру…'))
  const [flash, setFlash] = useState<{ text: string; hex: string } | null>(null)
  const [location, setLocation] = useState('')
  const [torch, setTorch] = useState<null | boolean>(null) // null: this camera has no torch
  const [saving, setSaving] = useState(false)
  const track = useRef<MediaStreamTrack | null>(null)
  const audio = useRef<AudioContext | null>(null)
  const open = useRef(onOpenSpool)
  useEffect(() => {
    open.current = onOpenSpool
  })

  useEffect(() => {
    let stop = false
    let stream: MediaStream | null = null
    let worker: Awaited<ReturnType<typeof openReader>> | null = null
    const lastSeen = new Map<string, number>() // key → time it was last recognised
    const knownEan = new Map<string, Partial<Spool> & { key: string }>() // box barcode → filament, learnt while scanning
    const frame = document.createElement('canvas')

    // The page was opened by a tap, so sound may start now (iOS needs that).
    try {
      audio.current = new AudioContext()
    } catch {
      audio.current = null
    }

    const beep = () => {
      navigator.vibrate?.(60)
      const ctx = audio.current
      if (!ctx) return
      ctx.resume().catch(() => {})
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = 1800
      g.gain.setValueAtTime(0.25, ctx.currentTime)
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12)
      o.connect(g).connect(ctx.destination)
      o.start()
      o.stop(ctx.currentTime + 0.13)
    }

    const found = (f: Partial<Spool> & { key: string }) => {
      const now = Date.now()
      const prev = lastSeen.get(f.key)
      lastSeen.set(f.key, now)
      if (prev && now - prev < AGAIN_MS) return // still the same box in view
      const { key, ...fields } = f
      setItems((list) => {
        const i = list.findIndex((x) => x.key === key)
        if (i < 0) return [{ key, fields, count: 1 }, ...list]
        const copy = [...list]
        copy[i] = { ...copy[i], count: copy[i].count + 1 }
        return copy
      })
      beep()
      setFlash({ text: `${fields.material} · ${fields.colorName}`, hex: fields.hex ?? '#9aa0a6' })
      setTimeout(() => setFlash(null), 1200)
    }

    async function run() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        })
      } catch (e) {
        setStatus(t('Немає доступу до камери: ') + (e as Error).message)
        return
      }
      if (stop) return stream.getTracks().forEach((x) => x.stop())
      const v = video.current!
      v.srcObject = stream
      await v.play().catch(() => {})
      track.current = stream.getVideoTracks()[0] ?? null
      const caps = (track.current?.getCapabilities?.() ?? {}) as { torch?: boolean }
      if (caps.torch) setTorch(false)

      setStatus(t('Готую розпізнавання…'))
      worker = await openReader()
      if (stop) return
      setStatus(t('Наведи на етикетку або штрихкод'))

      while (!stop) {
        if (!v.videoWidth) {
          await sleep(100)
          continue
        }
        frame.width = v.videoWidth
        frame.height = v.videoHeight
        const ctx = frame.getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(v, 0, 0)
        const hit = await readBarcode(ctx.getImageData(0, 0, frame.width, frame.height)).catch(() => null)
        if (stop) break

        const own = parseSpoolId(hit?.text)
        if (own) {
          stop = true
          open.current(own)
          break
        }

        // A box barcode already identified (in this scan, or on a saved spool): instant.
        const ean = productCode(hit)
        let known = ean ? knownEan.get(ean) : undefined
        if (ean && !known) {
          const twin = await db.spools.where('barcode').equals(ean).first()
          const c = twin?.colorCode ? colorByCode(twin.colorCode) : undefined
          if (c && twin) {
            known = { ...fromCatalog(c.code, twin.refill, twin.netWeight), barcode: ean }
            knownEan.set(ean, known)
          }
        }
        if (known) {
          found(known)
          await sleep(120)
          continue
        }

        // Otherwise read the text: SKU under the barcode, or the colour code on the white label.
        const { guess } = await readPicture(frame, worker, { barcode: hit })
        if (stop) break
        const f = toFields(guess, ean)
        if (f) {
          if (ean && guess.matchedBy === 'sku') knownEan.set(ean, f)
          found(f)
        }
        await sleep(60)
      }
    }
    run()

    return () => {
      stop = true
      stream?.getTracks().forEach((x) => x.stop())
      worker?.terminate()
      frame.width = frame.height = 0
      audio.current?.close().catch(() => {})
    }
  }, [])

  async function toggleTorch() {
    const on = !torch
    try {
      await track.current?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] })
      setTorch(on)
    } catch {
      setTorch(null)
    }
  }

  const total = items.reduce((n, x) => n + x.count, 0)

  async function saveAll() {
    setSaving(true)
    for (const it of items)
      for (let i = 0; i < it.count; i++) await saveSpool(blankSpool({ ...it.fields, location }))
    notify(t('Додано котушок: {n}', { n: total }))
    onClose()
  }

  const change = (key: string, d: number) =>
    setItems((list) => list.map((x) => (x.key === key ? { ...x, count: x.count + d } : x)).filter((x) => x.count > 0))

  return (
    <div className="scanner" role="dialog" aria-label={t('Сканер')}>
      <video ref={video} playsInline muted autoPlay />
      <div className="scan-frame" aria-hidden />
      <header className="scan-top">
        <button className="ghost" onClick={onClose} aria-label={t('Закрити')}>✕</button>
        <span className="scan-status" role="status">{status}</span>
        {/* Hidden once boxes are scanned: switching to photos would drop the unsaved list. */}
        {items.length === 0 && (
          <button className="ghost scan-photos" onClick={onPickPhotos} aria-label={t('Вибрати фото з альбому')}>
            🖼 {t('Фото')}
          </button>
        )}
        {torch !== null && (
          <button className={torch ? 'primary' : 'ghost'} onClick={toggleTorch} aria-label={t('Ліхтарик')}>
            🔦
          </button>
        )}
      </header>
      {flash && (
        <div className="scan-flash" style={{ borderColor: flash.hex }}>
          ✓ {flash.text}
        </div>
      )}
      <footer className="scan-bottom">
        {items.length > 0 && (
          <ul className="scan-list">
            {items.map((it) => (
              <li key={it.key}>
                <SpoolDisk hex={it.fields.hex ?? '#9aa0a6'} pct={100} size={30} />
                <span className="grow">
                  <b>{it.fields.colorName}</b>
                  <span className="muted small"> · {it.fields.material}{it.fields.refill ? ' · ' + t('рефіл') : ''}</span>
                </span>
                <button className="ghost" onClick={() => change(it.key, -1)} aria-label={t('Менше')}>−</button>
                <b>{it.count}</b>
                <button className="ghost" onClick={() => change(it.key, 1)} aria-label={t('Більше')}>+</button>
              </li>
            ))}
          </ul>
        )}
        <div className="scan-actions">
          <span className="grow">
            <LocationSelect value={location} usage={usage} onChange={setLocation} notify={notify} />
          </span>
          <button className="primary" disabled={!total || saving} onClick={saveAll}>
            {t('Зберегти')} {total || ''}
          </button>
        </div>
      </footer>
    </div>
  )
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function fromCatalog(code: string, refill?: boolean, netWeight?: number): Partial<Spool> & { key: string } {
  const c = colorByCode(code)!
  const w = netWeight || 1000
  return {
    key: `${c.code}|${refill ? 'r' : 's'}|${w}`,
    brand: 'Bambu Lab',
    material: c.line,
    colorName: c.name,
    colorCode: c.code,
    hex: c.hex,
    refill: !!refill,
    netWeight: w,
    remaining: w,
  }
}

/** Only exact recognitions count in live mode: a beep must mean "this is right". */
function toFields(g: LabelGuess, ean: string): (Partial<Spool> & { key: string }) | null {
  const sure = g.matchedBy === 'sku' || (g.matchedBy === 'code' && g.confirmed)
  if (!sure || !g.colorCode || !colorByCode(g.colorCode)) return null
  return { ...fromCatalog(g.colorCode, g.refill, g.netWeight), ...(g.matchedBy === 'sku' && ean ? { barcode: ean } : {}) }
}
