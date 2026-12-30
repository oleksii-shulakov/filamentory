import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Capacitor } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import { blankSpool, db, percent, restore, saveSpool, softDelete, type Spool } from './data/db'
import { colorByCode, loadStoredCatalog } from './data/catalog'
import { getSyncSettings, syncNow } from './data/sync'
import { SpoolDisk } from './components/SpoolDisk'
import { LiveScanner } from './components/LiveScanner'
import { SaveWizard } from './components/SaveWizard'
import { SpoolEditor } from './components/SpoolEditor'
import { ProgressRings } from './components/ProgressRings'
import { Settings } from './components/Settings'
import { Sheet } from './components/Sheet'
import { photoCanvas, release, scanPhoto } from './features/label'
import { collecting, keepSamples } from './features/samples'
import { productCode } from './features/barcode'
import { beep, unlockSound } from './features/sound'
import { nfcMode, readTag, type NfcMode, type TagRead } from './features/nfc'
import { parseSpoolId } from './features/links'
import { t, useLang } from './i18n'

type Sort = 'color' | 'left' | 'material' | 'location' | 'new'
const SORTS: [Sort, string][] = [
  ['location', 'За місцем'],
  ['color', 'За кольором'],
  ['left', 'За залишком'],
  ['material', 'За матеріалом'],
  ['new', 'Нові спершу'],
]
const LOW = 20

function hue(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return 999
  const n = parseInt(m[1], 16)
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  if (d < 0.12) return 400 + (1 - max) * 100 // greys, white → black, at the end
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h *= 60
  return h < 0 ? h + 360 : h
}

interface Editing {
  spool: Spool
  isNew: boolean
  ocrText?: string
  /** What recognition found, shown when this spool comes up in the editor. */
  note?: string
  /** Identified exactly (SKU, colour code or a known barcode), not just guessed by name. */
  exact?: boolean
  /** Product barcode seen in the photo (even if not yet proven to be this filament's). */
  ean?: string
  /** "2 / 5" when several photos were opened at once. */
  step?: string
  /** Recognition was not sure: shown on top of the editor until the person checks the filament. */
  check?: string
  /** Spool or refill was read (SKU) or known (barcode seen before), not just the default. */
  refillKnown?: boolean
}

export default function App() {
  useLang()
  const spools = useLiveQuery(() => db.spools.where('deleted').equals(0).toArray(), [])
  const [q, setQ] = useState('')
  const [material, setMaterial] = useState('')
  const [location, setLocation] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [showEmpty, setShowEmpty] = useState(false)
  const [sort, setSort] = useState<Sort>('location')
  // Editors to show one after another (several photos at once); the first one is open.
  const [queue, setQueue] = useState<Editing[]>([])
  // Exactly recognised new spools from photos: the small save window, then the full card for the rest.
  const [quick, setQuick] = useState<{ sure: Editing[]; rest: Editing[] } | null>(null)
  const [scanning, setScanning] = useState(false)
  // Selection mode for bulk actions: ids of chosen spools (null = not selecting).
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const pressTimer = useRef<number>(0)
  const longPressed = useRef(false)
  const editing = queue[0] ?? null
  const [settings, setSettings] = useState(false)
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null)
  const [ocr, setOcr] = useState<{ p: number; i: number; n: number } | null>(null)
  const [nfc, setNfc] = useState<NfcMode>(null)
  const [nfcScan, setNfcScan] = useState<null | 'wait' | TagRead>(null)
  const nfcAbort = useRef<AbortController | null>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const pendingId = useRef<string | null>(null)
  const toastTimer = useRef<number>(0)
  const syncTimer = useRef<number>(0)

  const notify = useCallback((msg: string, undo?: () => void) => {
    clearTimeout(toastTimer.current)
    setToast({ msg, undo })
    toastTimer.current = window.setTimeout(() => setToast(null), undo ? 6000 : 3000)
  }, [])
  /** Open one editor; null closes the current one and moves to the next photo, if any. */
  const setEditing = (e: Editing | null) => {
    if (e) return setQueue([e])
    const next = queue[1]
    setQueue((q) => q.slice(1))
    if (next) say(next)
  }
  /** Tell what recognition found for the photo now on screen. */
  // Unsure results get a warning inside the editor instead of a passing toast.
  const say = (e: Editing) => e.note && !e.check && notify(e.step ? `${e.step} · ${e.note}` : e.note)

  // Background sync shortly after changes, only when a server is configured.
  const syncSoon = useCallback(() => {
    clearTimeout(syncTimer.current)
    syncTimer.current = window.setTimeout(async () => {
      const { serverUrl } = await getSyncSettings()
      if (serverUrl) syncNow().catch(() => {})
    }, 2500)
  }, [])

  useEffect(() => {
    loadStoredCatalog().catch(() => {})
    nfcMode().then(setNfc)
    syncSoon()
    const onOnline = () => syncSoon()
    addEventListener('online', onOnline)
    return () => removeEventListener('online', onOnline)
  }, [syncSoon])

  // Deep links: #spool=<id> in the browser, filamentory://open#spool=<id> in the app.
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const fromHash = () => {
      const id = parseSpoolId(location_hash())
      if (id) pendingId.current = id
      setTick((t) => t + 1)
    }
    fromHash()
    addEventListener('hashchange', fromHash)
    let remove: (() => void) | undefined
    if (Capacitor.isNativePlatform()) {
      CapApp.addListener('appUrlOpen', (e) => {
        const id = parseSpoolId(e.url)
        if (id) pendingId.current = id
        setTick((t) => t + 1)
      }).then((h) => (remove = () => h.remove()))
    }
    return () => {
      removeEventListener('hashchange', fromHash)
      remove?.()
    }
  }, [])
  useEffect(() => {
    const id = pendingId.current
    if (!id || !spools) return
    pendingId.current = null
    const found = spools.find((s) => s.id === id)
    if (found) setQueue([{ spool: found, isNew: false }])
    else notify(t('Котушку з цієї мітки не знайдено на цьому пристрої'))
    history.replaceState(null, '', location_path())
  }, [spools, tick, notify])

  const all = useMemo(() => spools ?? [], [spools])
  const materials = useMemo(
    () => [...new Set(all.filter((s) => showEmpty || s.status !== 'empty').map((s) => s.material).filter(Boolean))].sort(),
    [all, showEmpty],
  )
  const usage = useMemo(() => {
    const u: Record<string, number> = {}
    for (const s of all) if (s.location) u[s.location] = (u[s.location] ?? 0) + 1
    return u
  }, [all])
  const usedLocations = useMemo(() => [...new Set(all.map((s) => s.location).filter(Boolean))].sort(), [all])

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const list = all.filter((s) => {
      if (!showEmpty && s.status === 'empty') return false
      if (material && s.material !== material) return false
      if (location && s.location !== location) return false
      if (lowOnly && percent(s) >= LOW) return false
      if (needle && ![s.colorName, s.material, s.brand, s.location, s.notes].join(' ').toLowerCase().includes(needle)) return false
      return true
    })
    const by: Record<Sort, (a: Spool, b: Spool) => number> = {
      color: (a, b) => hue(a.hex) - hue(b.hex),
      left: (a, b) => percent(a) - percent(b),
      material: (a, b) => a.material.localeCompare(b.material) || hue(a.hex) - hue(b.hex),
      location: (a, b) => (a.location || '\uffff').localeCompare(b.location || '\uffff') || hue(a.hex) - hue(b.hex),
      new: (a, b) => b.createdAt - a.createdAt,
    }
    return list.sort(by[sort])
  }, [all, q, material, location, lowOnly, showEmpty, sort])

  const groups = useMemo(() => {
    if (sort !== 'location' && sort !== 'material') return [{ key: '', items: visible }]
    const map = new Map<string, Spool[]>()
    for (const s of visible) {
      const k = (sort === 'location' ? s.location : s.material) || t('Без місця')
      map.set(k, [...(map.get(k) ?? []), s])
    }
    return [...map].map(([key, items]) => ({ key, items }))
  }, [visible, sort])

  const active = all.filter((s) => s.status !== 'empty')
  const kg = active.reduce((t, s) => t + s.remaining, 0) / 1000
  const lowCount = active.filter((s) => percent(s) < LOW).length

  async function onSave(s: Spool) {
    await saveSpool(s)
    syncSoon()
  }

  function onDelete(s: Spool) {
    softDelete(s.id).then(syncSoon)
    setEditing(null)
    notify(t('«{name}» видалено', { name: s.colorName || s.material }), () => restore(s.id).then(syncSoon))
  }

  /** One photo → an editor entry (a recognised new spool, or an existing one by its own QR code). */
  async function recognise(file: File, onProgress: (p: number) => void): Promise<Editing> {
    try {
      // Barcode first, then the SKU line under it, then the whole photo as text.
      const { barcode: hit, guess: g } = await scanPhoto(file, onProgress)

      // Our own spool QR code: open that spool.
      const linked = parseSpoolId(hit?.text)
      const own = linked ? all.find((s) => s.id === linked) : undefined
      if (own) return { spool: own, isNew: false }

      // A box barcode seen before on another spool identifies the filament even when the text is unreadable.
      const ean = productCode(hit)
      const twin = ean ? await db.spools.where('barcode').equals(ean).first() : undefined
      const fromTwin = !g.matchedBy || g.matchedBy === 'name' ? (twin?.colorCode ? colorByCode(twin.colorCode) : undefined) : undefined

      const spool = blankSpool({
        brand: fromTwin ? 'Bambu Lab' : (g.brand ?? 'Bambu Lab'),
        material: fromTwin?.line ?? g.material ?? 'PLA Basic',
        colorName: fromTwin?.name ?? g.colorName ?? '',
        colorCode: fromTwin?.code ?? g.colorCode ?? '',
        hex: fromTwin?.hex ?? g.hex ?? '#9aa0a6',
        // Only a barcode proven to belong to this filament (SKU under it, or already known) is remembered:
        // a neighbouring box's barcode may be in the same photo.
        barcode: g.matchedBy === 'sku' || fromTwin ? ean : '',
        ...(g.refill !== undefined ? { refill: g.refill } : {}),
        ...(g.netWeight ? { netWeight: g.netWeight, remaining: g.netWeight } : {}),
      })
      const how = fromTwin ? 'barcode' : g.matchedBy
      // Opt-in: keep the labels of this photo (cut out, never the whole photo) to improve recognition.
      if (await collecting()) {
        const c = await photoCanvas(file)
        await keepSamples(c, `photo ${how ?? 'none'} ${spool.colorCode}${g.refill === undefined ? '' : g.refill ? ' refill' : ' spool'}`).catch(() => {})
        release(c)
      }
      return {
        refillKnown: g.refill !== undefined || (!!fromTwin && !!twin),
        spool,
        isNew: true,
        exact: how === 'sku' || how === 'barcode' || (how === 'code' && !!g.confirmed),
        check:
          how === 'sku' || how === 'barcode' || (how === 'code' && g.confirmed) ? undefined
          : how === 'code' ? t('Код кольору прочитано, але матеріал на етикетці не підтвердився. Перевір філамент.')
          : how === 'name' ? t('Розпізнано лише за назвою, без коду. Перевір матеріал і колір.')
          : t('Етикетку не розпізнано. Заповни дані вручну.'),
        ean,
        ocrText: [hit ? `${hit.format}: ${hit.text}` : '', g.rawText.trim()].filter(Boolean).join('\n\n'),
        note:
          how === 'sku' ? t('Розпізнано за артикулом — перевір і збережи')
          : how === 'barcode' ? t('Розпізнано за штрихкодом — перевір і збережи')
          : how === 'code' ? t('Розпізнано за кодом кольору — перевір і збережи')
          : how === 'name' ? t('Розпізнано за назвою — перевір колір і збережи')
          : t('Не вдалося розпізнати — заповни вручну'),
      }
    } catch (e) {
      const msg = t('Помилка розпізнавання: ') + (e as Error).message
      return { spool: blankSpool(), isNew: true, note: msg, check: msg }
    }
  }

  /** One or many photos (camera or photo library): recognise all, then review them one by one. */
  async function onPhotos(files: File[]) {
    if (!files.length) return
    const n = files.length
    const found: Editing[] = []
    try {
      for (let i = 0; i < n; i++) {
        setOcr({ p: 0, i, n })
        const e = await recognise(files[i], (p) => setOcr((o) => ({ p: o && o.i === i ? Math.max(o.p, p) : p, i, n })))
        // The same spool twice (own QR on several photos) is shown once.
        if (!e.isNew && found.some((f) => f.spool.id === e.spool.id)) continue
        found.push(e)
      }
    } finally {
      setOcr(null)
    }
    // Photos of the same box (same barcode): one exact match identifies the others too.
    const exact = new Map(found.filter((e) => e.spool.barcode).map((e) => [e.spool.barcode, e.spool]))
    for (const e of found) {
      const best = !e.exact && e.isNew && e.ean ? exact.get(e.ean) : undefined
      if (!best) continue
      const { brand, material, colorName, colorCode, hex, refill, netWeight, remaining } = best
      Object.assign(e.spool, { brand, material, colorName, colorCode, hex, refill, netWeight, remaining, barcode: e.ean })
      e.exact = true
      e.check = undefined
      e.note = t('Розпізнано за штрихкодом — перевір і збережи')
    }
    // Two sides of one refill box: the barcode side gives the colour, the SKU side (often without a barcode) says refill.
    for (const sku of found.filter((e) => e.isNew && e.exact && e.refillKnown && !e.ean)) {
      const other = found.find((e) => e !== sku && e.isNew && e.exact && !e.refillKnown && e.spool.colorCode === sku.spool.colorCode)
      if (!other) continue
      other.spool.refill = sku.spool.refill
      other.refillKnown = true
      // That barcode now also tells spool or refill.
      if (other.ean) other.spool.barcode = other.ean
      other.note = t('Дві сторони однієї коробки: колір за штрихкодом, котушка чи рефіл за SKU')
      found.splice(found.indexOf(sku), 1)
    }
    // Spool or refill not seen: say so (the SKU is on the other side of a refill's label).
    for (const e of found)
      if (e.isNew && e.exact && !e.refillKnown) e.note = `${e.note} · ${t('котушка чи рефіл — перевір: SKU на іншому боці етикетки')}`
    if (found.some((e) => e.exact)) beep(2) // pip-pip when something was recognised exactly
    // Sure new spools go to the small window (new or opened, spool or refill); the rest open the full card.
    const sure = found.filter((e) => e.isNew && e.exact && !e.check)
    const rest = found.filter((e) => !sure.includes(e))
    if (sure.length) setQuick({ sure, rest })
    else openCards(rest)
  }

  function openCards(list: Editing[]) {
    const m = list.length
    const steps = list.map((e, i) => (m > 1 ? { ...e, step: `${i + 1} / ${m}` } : e))
    setQueue(steps)
    if (steps[0]) say(steps[0])
  }


  async function startNfc() {
    nfcAbort.current?.abort()
    const ac = (nfcAbort.current = new AbortController())
    setNfcScan('wait')
    try {
      const res = await readTag(ac.signal)
      const id = parseSpoolId(res.text)
      const byId = id ? all.find((s) => s.id === id) : undefined
      const byUid = res.uid ? all.find((s) => s.tagUid === res.uid) : undefined
      const hit = byId ?? byUid
      if (hit) {
        setNfcScan(null)
        setEditing({ spool: hit, isNew: false })
      } else setNfcScan(res)
    } catch (e) {
      setNfcScan(null)
      if ((e as Error).name !== 'AbortError') notify((e as Error).message || t('Не вдалося прочитати мітку'))
    }
  }

  function togglePick(id: string) {
    setPicked((cur) => {
      const next = new Set(cur ?? [])
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  /** Long press on a card starts selecting, with that card chosen. */
  function pressStart(id: string) {
    longPressed.current = false
    clearTimeout(pressTimer.current)
    pressTimer.current = window.setTimeout(() => {
      longPressed.current = true
      navigator.vibrate?.(30)
      setPicked((cur) => new Set([...(cur ?? []), id]))
    }, 500)
  }
  const pressEnd = () => clearTimeout(pressTimer.current)

  async function deletePicked() {
    const ids = [...(picked ?? [])]
    if (!ids.length) return
    await Promise.all(ids.map((id) => softDelete(id)))
    syncSoon()
    setPicked(null)
    notify(t('Видалено котушок: {n}', { n: ids.length }), () => Promise.all(ids.map((id) => restore(id))).then(syncSoon))
  }

  function closeNfc() {
    nfcAbort.current?.abort()
    setNfcScan(null)
  }

  return (
    <div className="app">
      <header className="top">
        <div className="top-in">
          <div className="brand">
            <h1>Filamentory</h1>
            <button className="icon on-dark" onClick={() => setSettings(true)} aria-label={t('Налаштування')}>⚙︎</button>
          </div>
          <dl className="stats">
            <div><dt>{t('Котушок')}</dt><dd>{active.length}</dd></div>
            <div><dt>{t('Залишок')}</dt><dd>{kg.toFixed(1)} {t('кг')}</dd></div>
            <div className={lowCount ? 'warn' : ''}><dt>{t('Закінчуються')}</dt><dd>{lowCount}</dd></div>
          </dl>
          <div className="strip" aria-hidden="true">
            {active.slice().sort((a, b) => hue(a.hex) - hue(b.hex)).map((s) => (
              <span key={s.id} style={{ background: s.hex, flexGrow: Math.max(1, percent(s)) }} />
            ))}
          </div>
        </div>
      </header>

      <div className="tools">
        <input id="f-q" type="search" placeholder={t('Пошук: колір, матеріал, місце…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="scroll chips">
          <button className={'chip' + (!material ? ' on' : '')} onClick={() => setMaterial('')}>{t('Усі')}</button>
          {materials.map((m) => (
            <button key={m} className={'chip' + (material === m ? ' on' : '')} onClick={() => setMaterial(material === m ? '' : m)}>{m}</button>
          ))}
        </div>
        <div className="row wrap">
          <select id="f-loc" value={location} onChange={(e) => setLocation(e.target.value)} aria-label={t('Місце')}>
            <option value="">{t('Усі місця')}</option>
            {usedLocations.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          <select id="f-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={t('Сортування')}>
            {SORTS.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
          </select>
          <label className="toggle"><input id="f-low" type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> {t('Мало')}</label>
          <label className="toggle"><input id="f-empty" type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} /> {t('Порожні')}</label>
          {visible.length > 0 && (
            <button className={'chip' + (picked ? ' on' : '')} onClick={() => setPicked(picked ? null : new Set())}>
              {picked ? t('Готово') : t('Вибрати')}
            </button>
          )}
        </div>
      </div>

      <main className="list">
        {spools === undefined ? (
          <p className="muted center">{t('Завантаження…')}</p>
        ) : all.length === 0 ? (
          <div className="empty">
            <SpoolDisk hex="#00AE42" pct={70} size={120} />
            <h2>{t('Каталог порожній')}</h2>
            <p className="muted">{t('Сфотографуй етикетку котушки або додай вручну. Усе зберігається на цьому пристрої.')}</p>
          </div>
        ) : visible.length === 0 ? (
          <p className="muted center">{t('Нічого не знайдено за цими фільтрами.')}</p>
        ) : (
          groups.map((g) => (
            <section key={g.key || 'all'} className="group">
              {g.key && <h2 className="group-h">{g.key} <span>{g.items.length}</span></h2>}
              <div className="cards">
                {g.items.map((s) => {
                  const p = percent(s)
                  return (
                    <button
                      key={s.id}
                      className={'card' + (s.status === 'empty' ? ' gone' : '') + (picked?.has(s.id) ? ' sel' : '')}
                      aria-pressed={picked ? picked.has(s.id) : undefined}
                      onPointerDown={() => pressStart(s.id)}
                      onPointerUp={pressEnd}
                      onPointerLeave={pressEnd}
                      onPointerCancel={pressEnd}
                      onContextMenu={(e) => picked !== null || longPressed.current ? e.preventDefault() : undefined}
                      onClick={() => {
                        if (longPressed.current) return void (longPressed.current = false)
                        if (picked) togglePick(s.id)
                        else setEditing({ spool: s, isNew: false })
                      }}
                    >
                      {picked && <span className="tick" aria-hidden>{picked.has(s.id) ? '✓' : ''}</span>}
                      <SpoolDisk hex={s.hex} pct={p} />
                      <span className="c-name">{s.colorName || t('Без назви')}</span>
                      <span className="c-mat">{s.material}{s.brand && s.brand !== 'Bambu Lab' ? ' · ' + s.brand : ''}{s.colorCode ? ' · ' + s.colorCode : ''}</span>
                      <span className={'c-left' + (p < LOW ? ' low' : '')}>{p}% · {s.remaining} {t('г')}</span>
                      {sort !== 'location' && s.location && <span className="c-loc">{s.location}</span>}
                      {s.status === 'sealed' && <span className="badge">{t('нова')}</span>}
                    </button>
                  )
                })}
              </div>
            </section>
          ))
        )}
      </main>

      {picked ? (
        <nav className="actions">
          <button onClick={() => setPicked(null)}>{t('Скасувати')}</button>
          <button onClick={() => setPicked(picked.size === visible.length ? new Set() : new Set(visible.map((x) => x.id)))}>
            {picked.size === visible.length ? t('Зняти всі') : t('Усі ({n})', { n: visible.length })}
          </button>
          <button className="danger" disabled={!picked.size} onClick={deletePicked}>
            {t('Видалити')} {picked.size || ''}
          </button>
        </nav>
      ) : (
      <nav className="actions">
        <button className="primary" onClick={() => { unlockSound(); setScanning(true) }} aria-label={t('Сканувати камерою або вибрати фото')}>{t('Скан')}</button>
        <button onClick={() => setEditing({ spool: blankSpool(), isNew: true })} aria-label={t('Додати вручну')}>{t('Вручну')}</button>
        {/* No `capture`: the phone offers camera or photo library; several photos can be picked at once. */}
        <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          onPhotos(files)
        }} />
      </nav>
      )}

      {ocr !== null && (
        <div className="overlay">
          <div className="busy">
            <ProgressRings photo={ocr.p} total={(ocr.i + ocr.p) / ocr.n} step={ocr.i} />
            {ocr.n > 1 && <p className="muted small">{t('Фото {i} з {n}', { i: ocr.i + 1, n: ocr.n })}</p>}
            <p>{t('Читаю етикетку… {p}%', { p: Math.round(ocr.p * 100) })}</p>
            {ocr.n > 1 && (
              <p className="small legend">
                <span className="dot photo" /> {t('це фото')} {Math.round(ocr.p * 100)}%
                <span className="dot total" /> {t('усього')} {Math.round(((ocr.i + ocr.p) / ocr.n) * 100)}%
              </p>
            )}
            <p className="muted small">{t('Перший раз завантажується модуль розпізнавання.')}</p>
          </div>
        </div>
      )}

      {nfcScan && (
        <Sheet title="NFC" onClose={closeNfc}>
          {nfcScan === 'wait' ? (
            <div className="nfc-wait big-wait">
              <span className="pulse" /> {t('Піднеси телефон до мітки на котушці…')}
            </div>
          ) : (
            <div className="set">
              <p>{t('Ця мітка ще не прив’язана до жодної котушки.')}</p>
              {nfcScan.uid && <p className="muted small">{t('Номер мітки:')} <code>{nfcScan.uid}</code></p>}
              <div className="row">
                <button className="primary" onClick={() => {
                  const s = blankSpool({ tagUid: nfcScan.uid })
                  setNfcScan(null)
                  setEditing({ spool: s, isNew: true })
                }}>{t('Нова котушка з цією міткою')}</button>
                <button className="ghost" onClick={startNfc}>{t('Сканувати ще')}</button>
              </div>
            </div>
          )}
        </Sheet>
      )}

      {scanning && (
        <LiveScanner
          usage={usage}
          notify={notify}
          onClose={() => setScanning(false)}
          onNfc={
            nfc
              ? () => {
                  setScanning(false)
                  startNfc()
                }
              : undefined
          }
          onPickPhotos={() => {
            // Opening the picker right from the tap (iOS allows it only then); the scanner closes behind it.
            unlockSound()
            gallery.current?.click()
            setScanning(false)
          }}
          onOpenSpool={(id) => {
            setScanning(false)
            const own = all.find((x) => x.id === id)
            if (own) setQueue([{ spool: own, isNew: false }])
            else notify(t('Цієї котушки немає в каталозі'))
          }}
        />
      )}
      {editing && (
        <SpoolEditor
          key={editing.spool.id}
          initial={editing.spool}
          isNew={editing.isNew}
          ocrText={editing.ocrText}
          step={editing.step}
          check={editing.check}
          usage={usage}
          onSave={onSave}
          onDelete={onDelete}
          onClose={() => setEditing(null)}
          notify={notify}
        />
      )}

      {quick && (
        <SaveWizard
          items={quick.sure.map((e) => ({ key: e.spool.id, fields: e.spool, count: 1 }))}
          location=""
          onBack={() => {
            // ✕: check them in the full card instead
            const all = [...quick.sure, ...quick.rest]
            setQuick(null)
            openCards(all)
          }}
          onDone={(n) => {
            notify(t('Додано котушок: {n}', { n }))
            const rest = quick.rest
            setQuick(null)
            openCards(rest)
          }}
        />
      )}
      {settings && <Settings onClose={() => setSettings(false)} notify={notify} />}

      {toast && (
        <div className="toast" role="status">
          <span>{toast.msg}</span>
          {toast.undo && (
            <button onClick={() => { toast.undo?.(); setToast(null) }}>{t('Повернути')}</button>
          )}
        </div>
      )}
    </div>
  )
}

const location_hash = () => window.location.hash
const location_path = () => window.location.pathname + window.location.search
