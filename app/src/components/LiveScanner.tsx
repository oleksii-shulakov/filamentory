import { useEffect, useRef, useState } from 'react'
import { blankSpool, db, saveSpool, type Spool } from '../data/db'
import { colorByCode } from '../data/catalog'
import { productCode, readBarcode } from '../features/barcode'
import { openReader, readPicture, scanPhoto, type LabelGuess } from '../features/label'
import { parseSpoolId } from '../features/links'
import { t } from '../i18n'
import { beep } from '../features/sound'
import { keepSamples } from '../features/samples'
import { SaveWizard } from './SaveWizard'
import { LocationSelect } from './LocationSelect'
import { SpoolDisk } from './SpoolDisk'
import { PhotoProgress } from './ProgressRings'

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
  /** Read one of our NFC spool tags instead (only where NFC works). */
  onNfc?: () => void
}

/** Move mode: a spool of the catalogue found by scanning its box, and where it was. */
interface Move {
  spool: Spool
  from: string
}

/** Move mode: a box that is not in the catalogue (it can be added at the new place). */
interface Missing {
  key: string
  fields: Partial<Spool>
  count: number
}

/** The same box stays in view for a while: count it again only after it was out of sight this long. */
const AGAIN_MS = 4000
/** Turning a box over to its SKU side: a spool-or-refill answer this soon after counts for the same box. */
const PAIR_MS = 25000

/** Spool or refill is printed only in the SKU; until it is read, a box is "?" and can be completed. */
const keyOf = (f: Partial<Spool>) => `${f.colorCode}|${f.netWeight}|${f.refill === undefined ? '?' : f.refill ? 'r' : 's'}`

/** Move `n` boxes of the item `from` into an item with these fields (merging with one that already has them). */
function moveBoxes(list: Found[], from: string, fields: Partial<Spool>, n = 1): Found[] {
  const to = keyOf(fields)
  if (to === from) return list
  const out = list.map((x) => (x.key === from ? { ...x, count: x.count - n } : x))
  const i = out.findIndex((x) => x.key === to)
  if (i >= 0) out[i] = { ...out[i], count: out[i].count + n }
  else {
    const at = out.findIndex((x) => x.key === from)
    out.splice(at < 0 ? 0 : at, 0, { key: to, fields, count: n })
  }
  return out.filter((x) => x.count > 0)
}

/**
 * Continuous scanning, like a shop's hand scanner: point the camera at boxes one after another,
 * each recognised box beeps and lands in the list; save them all at once.
 * Everything runs on the phone: barcode reader + text reader on camera frames.
 */
export function LiveScanner({ usage, notify, onOpenSpool, onClose, onPickPhotos, onNfc }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const [items, setItems] = useState<Found[]>([])
  const [status, setStatus] = useState(t('Запускаю камеру…'))
  const [flash, setFlash] = useState<{ text: string; hex: string } | null>(null)
  const [location, setLocation] = useState('')
  const [torch, setTorch] = useState<null | boolean>(null) // null: this camera has no torch
  const [tips, setTips] = useState(false)
  const [wizard, setWizard] = useState(false)
  const hold = useRef(false) // the scanner rests while the save wizard is open
  // Move mode: scan boxes you are carrying to another place; the spools already in the catalogue change place.
  const [mode, setMode] = useState<'add' | 'move'>('add')
  const [moves, setMoves] = useState<Move[]>([])
  const [missing, setMissing] = useState<Missing[]>([])
  const [addMissing, setAddMissing] = useState(false) // moving, not adding: off unless the person ticks it
  const modeRef = useRef(mode)
  const target = useRef(location)
  const taken = useRef(new Set<string>()) // spools already picked in this move
  const pick = useRef<(key: string, fields: Partial<Spool>, id?: string) => Promise<void>>(async () => {})
  const pics = useRef<HTMLInputElement>(null)
  const [photoAt, setPhotoAt] = useState<{ p: number; i: number; n: number } | null>(null) // move mode: photos being read
  // Move mode by photos: how many were read, and the ones not recognised (shown in the list with their picture).
  const [shots, setShots] = useState({ n: 0, ok: 0 })
  const [unread, setUnread] = useState<{ id: number; url: string; label: string }[]>([])
  const [cam, setCam] = useState(true) // off once photos are used: the camera is not needed then
  useEffect(() => {
    modeRef.current = mode
    target.current = location
  })
  const track = useRef<MediaStreamTrack | null>(null)
  const open = useRef(onOpenSpool)
  useEffect(() => {
    open.current = onOpenSpool
  })

  useEffect(() => {
    let stop = false
    let stream: MediaStream | null = null
    let worker: Awaited<ReturnType<typeof openReader>> | null = null
    const lastSeen = new Map<string, number>() // key → time it was last recognised
    // A slow phone may read the same box only every few seconds: count it again only once it really left the
    // frame — another box was seen since, or at least two frames showed nothing.
    let empty = 0 // frames read with nothing recognised
    let lastKey = ''
    const emptyAt = new Map<string, number>()
    const knownEan = new Map<string, Partial<Spool> & { key: string }>() // box barcode → filament, learnt while scanning
    const frame = document.createElement('canvas')

    const pending = new Map<string, { at: number; ean: string }>() // "?" boxes waiting for their SKU side
    /** Returns true when this was a new box (or completed one): worth a sample. */
    const found = (f: Partial<Spool> & { key: string }, ean = ''): boolean => {
      const now = Date.now()
      const prev = lastSeen.get(f.key)
      const left = lastKey !== f.key || empty - (emptyAt.get(f.key) ?? 0) >= 2
      lastSeen.set(f.key, now)
      emptyAt.set(f.key, empty)
      lastKey = f.key
      const waiting = pending.get(f.key)
      if (waiting && ean && !waiting.ean) waiting.ean = ean // the barcode read on a later frame of the same side
      if (prev && (now - prev < AGAIN_MS || !left)) return false // still the same box in view
      const { key, ...fields } = f
      if (modeRef.current === 'move') {
        void pickForMove(key, fields)
        return true
      }

      // The SKU side of a box whose barcode side was just counted: complete that box instead of adding one.
      if (fields.refill !== undefined) {
        const open = keyOf({ ...fields, refill: undefined })
        const p = pending.get(open)
        if (p && now - p.at < PAIR_MS) {
          pending.delete(open)
          const done = { ...fields, ...(p.ean ? { barcode: p.ean } : {}) }
          // Its barcode now says spool or refill too: next time the barcode alone is enough.
          if (p.ean) knownEan.set(p.ean, { key, ...done })
          setItems((list) => moveBoxes(list, open, done))
          beep(1)
          setFlash({ text: `${fields.colorName} · ${fields.refill ? t('рефіл') : t('котушка')}`, hex: fields.hex ?? '#9aa0a6' })
          setTimeout(() => setFlash(null), 1200)
          return true
        }
      } else pending.set(key, { at: now, ean })

      setItems((list) => {
        const i = list.findIndex((x) => x.key === key)
        if (i < 0) return [{ key, fields, count: 1 }, ...list]
        const copy = [...list]
        copy[i] = { ...copy[i], count: copy[i].count + 1 }
        return copy
      })
      beep(2)
      setFlash({ text: `${fields.material} · ${fields.colorName}`, hex: fields.hex ?? '#9aa0a6' })
      setTimeout(() => setFlash(null), 1200)
      return true
    }

    /** Move mode: the catalogue spool behind a scanned box (not already picked, not already at the new place). */
    async function pickForMove(key: string, fields: Partial<Spool>, id?: string) {
      const all = await db.spools.filter((x) => !x.deleted).toArray()
      const fits = (x: Spool) =>
        id
          ? x.id === id
          : (!!fields.barcode && x.barcode === fields.barcode) ||
            (x.colorCode === fields.colorCode &&
              (x.netWeight || 1000) === (fields.netWeight || 1000) &&
              (fields.refill === undefined || !!x.refill === fields.refill))
      const free = all.filter((x) => fits(x) && !taken.current.has(x.id) && x.location !== target.current)
      // Boxes carried together usually come from one place: prefer the place of the last picked spool, then full ones.
      const lastFrom = [...taken.current].length ? all.find((x) => x.id === [...taken.current].at(-1))?.location : undefined
      free.sort((a, b) => Number(b.location === lastFrom) - Number(a.location === lastFrom) || b.remaining - a.remaining)
      const pick = free[0]
      if (pick) {
        taken.current.add(pick.id)
        setMoves((list) => [{ spool: pick, from: pick.location }, ...list])
        beep(2)
        setFlash({ text: `${pick.colorName} · ${pick.location || t('Без місця')} →`, hex: pick.hex || '#9aa0a6' })
      } else if (id) {
        beep(1)
        setFlash({ text: t('Ця котушка вже тут'), hex: '#9aa0a6' })
      } else if (all.some((x) => fits(x))) {
        // In the catalogue, but already picked in this move or already at the new place: nothing to do.
        beep(1)
        setFlash({ text: `${fields.colorName} · ${t('вже переміщено')}`, hex: fields.hex ?? '#9aa0a6' })
      } else {
        setMissing((list) => {
          const i = list.findIndex((x) => x.key === key)
          if (i < 0) return [{ key, fields, count: 1 }, ...list]
          const copy = [...list]
          copy[i] = { ...copy[i], count: copy[i].count + 1 }
          return copy
        })
        beep(1)
        setFlash({ text: `${fields.colorName} · ${t('немає в каталозі')}`, hex: fields.hex ?? '#9aa0a6' })
      }
      setTimeout(() => setFlash(null), 1200)
    }
    pick.current = pickForMove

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
        if (!v.videoWidth || hold.current) {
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
        if (own && modeRef.current === 'move') {
          // Our QR label names the exact spool: move that one.
          const k = 'id:' + own
          const prevSeen = lastSeen.get(k)
          lastSeen.set(k, Date.now())
          if (!prevSeen || Date.now() - prevSeen > AGAIN_MS) await pickForMove(k, {}, own)
          await sleep(150)
          continue
        }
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
          // Opt-in samples: the labels of each newly counted box (the frame is still this one while we wait).
          if (found(f, ean)) await keepSamples(frame, `live ${guess.matchedBy} ${f.colorCode}${f.refill === undefined ? '' : f.refill ? ' refill' : ' spool'}`).catch(() => {})
        } else empty++
        await sleep(60)
      }
    }
    run()

    return () => {
      stop = true
      stream?.getTracks().forEach((x) => x.stop())
      worker?.terminate()
      frame.width = frame.height = 0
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
  const toAdd = missing.reduce((n, x) => n + x.count, 0)
  const moving = moves.length + (addMissing ? toAdd : 0)
  const busy = items.length > 0 || moves.length > 0 || missing.length > 0 || shots.n > 0

  async function moveAll() {
    hold.current = true
    const where = location
    for (const m of moves) await saveSpool({ ...m.spool, location: where })
    if (addMissing)
      for (const x of missing)
        for (let i = 0; i < x.count; i++) await saveSpool(blankSpool({ ...x.fields, refill: x.fields.refill ?? false, location: where }))
    notify(t('Переміщено в «{place}»: {n}', { place: where || t('Без місця'), n: moving }))
    onClose()
  }

  /** Move mode by photos: each photo is one box; the camera rests meanwhile, the list stays. */
  async function movePhotos(files: File[]) {
    if (!files.length) return
    // Photos instead of the camera: turn it off (no scanning, no battery), it can be turned back on.
    hold.current = true
    setCam(false)
    if (track.current) track.current.enabled = false
    const base = shots.n
    try {
      for (let i = 0; i < files.length; i++) {
        setPhotoAt({ p: 0, i, n: files.length })
        const bad = () => {
          const url = URL.createObjectURL(files[i])
          setUnread((l) => [...l, { id: base + i, url, label: t('Фото {i}', { i: base + i + 1 }) }])
          setShots((x) => ({ ...x, n: x.n + 1 }))
        }
        const { barcode: hit, guess } = await scanPhoto(files[i], (p) => setPhotoAt((o) => ({ p: o && o.i === i ? Math.max(o.p, p) : p, i, n: files.length }))).catch(() => ({ barcode: null, guess: null }))
        const own = parseSpoolId(hit?.text)
        if (own) {
          await pick.current('id:' + own, {}, own)
          setShots((x) => ({ n: x.n + 1, ok: x.ok + 1 }))
          continue
        }
        const ean = productCode(hit)
        let f = guess ? toFields(guess, ean) : null
        if (!f && ean) {
          // Only the barcode was read: a saved spool with the same box barcode tells the filament.
          const twin = await db.spools.where('barcode').equals(ean).first()
          const c = twin?.colorCode ? colorByCode(twin.colorCode) : undefined
          if (c && twin) f = { ...fromCatalog(c.code, twin.refill, twin.netWeight), barcode: ean }
        }
        if (!f) {
          bad()
          continue
        }
        const { key, ...fields } = f
        // A neighbouring box's barcode may be in the photo: match by the barcode only when it was proven by the SKU.
        await pick.current(key, guess?.matchedBy === 'sku' || !guess?.colorCode ? fields : { ...fields, barcode: '' })
        setShots((x) => ({ n: x.n + 1, ok: x.ok + 1 }))
      }
    } finally {
      setPhotoAt(null)
    }
  }

  function cameraOn() {
    if (track.current) track.current.enabled = true
    setCam(true)
    hold.current = false
  }
  useEffect(() => () => unread.forEach((x) => URL.revokeObjectURL(x.url)), []) // eslint-disable-line react-hooks/exhaustive-deps

  const unmove = (id: string) => {
    taken.current.delete(id)
    setMoves((list) => list.filter((m) => m.spool.id !== id))
  }
  const unsure = items.some((x) => x.fields.refill === undefined)

  /** The person answers "spool or refill" for boxes whose SKU side was not scanned. */
  const settle = (key: string, refill: boolean) =>
    setItems((list) => {
      const it = list.find((x) => x.key === key)
      return it ? moveBoxes(list, key, { ...it.fields, refill }, it.count) : list
    })

  function saveAll() {
    hold.current = true
    setWizard(true)
  }

  const change = (key: string, d: number) =>
    setItems((list) => list.map((x) => (x.key === key ? { ...x, count: x.count + d } : x)).filter((x) => x.count > 0))

  return (
    <div className={cam ? 'scanner' : 'scanner cam-off'} role="dialog" aria-label={t('Сканер')}>
      <video ref={video} playsInline muted autoPlay />
      <div className="scan-frame" aria-hidden />
      {photoAt && <PhotoProgress p={photoAt.p} i={photoAt.i} n={photoAt.n} />}
      <header className="scan-top">
        <button className="ghost" onClick={onClose} aria-label={t('Закрити')}>✕</button>
        <span className="scan-status" role="status">{cam ? status : t('Камера вимкнена')}</span>
        {/* Hidden once boxes are scanned: switching to photos would drop the unsaved list. */}
        {!busy && mode === 'add' && (
          <button className="ghost scan-photos" onClick={onPickPhotos} aria-label={t('Вибрати фото з альбому')}>
            🖼 {t('Фото')}
          </button>
        )}
        {!cam && !photoAt && (
          <button className="ghost scan-photos" onClick={cameraOn} aria-label={t('Увімкнути камеру')}>
            📷 {t('Камера')}
          </button>
        )}
        {mode === 'move' && !photoAt && (
          <button className="ghost scan-photos" onClick={() => pics.current?.click()} aria-label={t('Перемістити за фото з альбому')}>
            🖼 {t('Фото')}
          </button>
        )}
        <input ref={pics} type="file" accept="image/*" multiple hidden onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          void movePhotos(files)
        }} />
        {onNfc && !busy && mode === 'add' && (
          <button className="ghost scan-photos" onClick={onNfc} aria-label={t('Зчитати NFC-мітку котушки')}>
            NFC
          </button>
        )}
        <button className="ghost" onClick={() => setTips((x) => !x)} aria-label={t('Як сканувати')} aria-expanded={tips}>?</button>
        {torch !== null && (
          <button className={torch ? 'primary' : 'ghost'} onClick={toggleTorch} aria-label={t('Ліхтарик')}>
            🔦
          </button>
        )}
      </header>
      {tips && (
        <div className="scan-tips" role="note">
          <b>{t('Як сканувати')}</b>
          <ul>
            <li>{t('Наведи на штрихкод або білу етикетку з кодом кольору. «Пік-пік» — котушку розпізнано точно.')}</li>
            <li>{t('Котушка чи рефіл, Bambu Lab пише лише в артикулі (SKU): …-SPL — з котушкою, …-SPLFREE — рефіл.')}</li>
            <li>{t('На коробках з котушкою SKU під штрихкодом. На рефілах — на іншому боці етикетки: поверни коробку, і запис уточниться.')}</li>
            <li>{t("Після цього штрихкод запам'ятовується: такі ж коробки далі розпізнаються одразу.")}</li>
            <li>{t('«Перемістити»: вибери нове місце й скануй коробки, які переносиш, камерою або кнопкою «Фото» (одне фото — одна коробка). Котушки з каталогу змінять місце, відсутні в каталозі додаються, лише якщо поставиш галочку.')}</li>
          </ul>
          <button className="ghost" onClick={() => setTips(false)}>{t('Зрозуміло')}</button>
        </div>
      )}
      {flash && (
        <div className="scan-flash" style={{ borderColor: flash.hex }}>
          ✓ {flash.text}
        </div>
      )}
      <footer className="scan-bottom">
        {!busy && (
          <div className="scan-mode" role="radiogroup" aria-label={t('Що робити')}>
            <button role="radio" aria-checked={mode === 'add'} className={mode === 'add' ? 'on' : ''} onClick={() => setMode('add')}>
              {t('Додати')}
            </button>
            <button role="radio" aria-checked={mode === 'move'} className={mode === 'move' ? 'on' : ''} onClick={() => setMode('move')}>
              {t('Перемістити')}
            </button>
          </div>
        )}
        {mode === 'move' && !location && <p className="scan-hint">→ {t('Вибери нижче, куди переносиш, і скануй коробки.')}</p>}
        {shots.n > 0 && (
          <p className="scan-sum" role="status">
            {t('Фото: {n} · розпізнано {ok}', { n: shots.n, ok: shots.ok })}
            {shots.n > shots.ok && <b> · {t('не розпізнано {n}', { n: shots.n - shots.ok })}</b>}
          </p>
        )}
        {(moves.length > 0 || missing.length > 0 || unread.length > 0) && (
          <ul className="scan-list">
            {moves.map((m) => (
              <li key={m.spool.id}>
                <SpoolDisk hex={m.spool.hex || '#9aa0a6'} pct={Math.round((100 * m.spool.remaining) / (m.spool.netWeight || 1000))} size={30} />
                <span className="grow">
                  <b>{m.spool.colorName}</b>
                  <span className="muted small"> · {m.from || t('Без місця')} → {location || '…'}</span>
                </span>
                <button className="ghost" onClick={() => unmove(m.spool.id)} aria-label={t('Прибрати')}>✕</button>
              </li>
            ))}
            {missing.map((x) => (
              <li key={'n' + x.key} className="scan-missing">
                <SpoolDisk hex={x.fields.hex ?? '#9aa0a6'} pct={100} size={30} />
                <span className="grow">
                  <b>{x.fields.colorName}</b>
                  <span className="muted small"> · {t('немає в каталозі')}{x.count > 1 ? ` ×${x.count}` : ''}</span>
                </span>
                <button className="ghost" onClick={() => setMissing((l) => l.filter((y) => y.key !== x.key))} aria-label={t('Прибрати')}>✕</button>
              </li>
            ))}
            {unread.map((x) => (
              <li key={'u' + x.id} className="scan-missing scan-unread">
                <img src={x.url} alt="" />
                <span className="grow">
                  <b>{x.label}</b>
                  <span className="muted small"> · {t('не розпізнано — не переміщено')}</span>
                </span>
                <button className="ghost" onClick={() => { URL.revokeObjectURL(x.url); setUnread((l) => l.filter((y) => y.id !== x.id)) }} aria-label={t('Прибрати')}>✕</button>
              </li>
            ))}
          </ul>
        )}
        {missing.length > 0 && (
          <label className="scan-check">
            <input type="checkbox" checked={addMissing} onChange={(e) => setAddMissing(e.target.checked)} />
            <span>{t('Додати відсутні ({n}) у нове місце', { n: toAdd })}</span>
          </label>
        )}
        {unsure && <p className="scan-hint">↻ {t('Котушка чи рефіл? Поверни коробку стороною з SKU або вибери нижче.')}</p>}
        {items.length > 0 && (
          <ul className="scan-list">
            {items.map((it) => (
              <li key={it.key}>
                <SpoolDisk hex={it.fields.hex ?? '#9aa0a6'} pct={100} size={30} />
                <span className="grow">
                  <b>{it.fields.colorName}</b>
                  <span className="muted small"> · {it.fields.material}{it.fields.refill ? ' · ' + t('рефіл') : ''}</span>
                  {it.fields.refill === undefined && (
                    <span className="scan-ask">
                      <button className="ghost small" onClick={() => settle(it.key, false)}>{t('котушка')}</button>
                      <button className="ghost small" onClick={() => settle(it.key, true)}>{t('рефіл')}</button>
                    </span>
                  )}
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
          {mode === 'add' ? (
            <button className="primary" disabled={!total || wizard} onClick={saveAll}>
              {t('Зберегти')} {total || ''}
            </button>
          ) : (
            <button className="primary" disabled={!moving || !location} onClick={moveAll}>
              {t('Перемістити')} {moving || ''}
            </button>
          )}
        </div>
      </footer>
      {wizard && (
        <SaveWizard
          items={items}
          location={location}
          onBack={() => {
            hold.current = false
            setWizard(false)
          }}
          onDone={(n) => {
            notify(t('Додано котушок: {n}', { n }))
            onClose()
          }}
        />
      )}
    </div>
  )
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function fromCatalog(code: string, refill?: boolean, netWeight?: number): Partial<Spool> & { key: string } {
  const c = colorByCode(code)!
  const w = netWeight || 1000
  return {
    key: keyOf({ colorCode: c.code, netWeight: w, refill }),
    brand: 'Bambu Lab',
    material: c.line,
    colorName: c.name,
    colorCode: c.code,
    hex: c.hex,
    refill,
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
