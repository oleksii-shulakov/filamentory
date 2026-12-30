import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { Sheet } from './Sheet'
import { SpoolDisk } from './SpoolDisk'
import { FilamentPicker } from './FilamentPicker'
import { MaterialSelect } from './MaterialSelect'
import { LocationSelect } from './LocationSelect'
import { percent, type Spool, type SpoolStatus } from '../data/db'
import { colorByCode, findColor, materialInfo } from '../data/catalog'
import { nfcMode, readTag, writeTag, type NfcMode } from '../features/nfc'
import { spoolLink } from '../features/links'
import { t } from '../i18n'

interface Props {
  initial: Spool
  isNew: boolean
  usage: Record<string, number>
  ocrText?: string
  /** "2 / 5" while going through several photos. */
  step?: string
  /** Recognition was not sure: a warning on top until the person picks the filament themselves. */
  check?: string
  onSave: (s: Spool) => Promise<void>
  onDelete: (s: Spool) => void
  onClose: () => void
  notify: (msg: string) => void
}

/** Local date as yyyy-mm-dd (not UTC). */
const today = () => new Date().toLocaleDateString('sv')

const STATUS: [SpoolStatus, string][] = [
  ['sealed', 'Запакована'],
  ['open', 'Відкрита'],
  ['empty', 'Закінчилась'],
]

export function SpoolEditor({ initial, isNew, usage, ocrText, step, check, onSave, onDelete, onClose, notify }: Props) {
  const [checkMsg, setCheckMsg] = useState(check)
  const [s, setS] = useState<Spool>(initial)
  const [saved, setSaved] = useState(!isNew)
  const [gross, setGross] = useState('')
  const [nfc, setNfc] = useState<NfcMode>(null)
  const [nfcBusy, setNfcBusy] = useState<'' | 'write' | 'link'>('')
  const [qr, setQr] = useState('')
  const [link, setLink] = useState('')
  const hexTouched = useRef(!isNew)
  const abort = useRef<AbortController | null>(null)

  const set = <K extends keyof Spool>(k: K, v: Spool[K]) => setS((p) => ({ ...p, [k]: v }))
  const pct = percent(s)

  useEffect(() => {
    nfcMode().then(setNfc)
    return () => abort.current?.abort()
  }, [])

  useEffect(() => {
    let live = true
    spoolLink(s.id).then(async (url) => {
      if (!live) return
      setLink(url)
      setQr(await QRCode.toDataURL(url, { margin: 1, width: 220, errorCorrectionLevel: 'M' }))
    })
    return () => { live = false }
  }, [s.id])

  const info = materialInfo(s.material)

  // A filament chosen from the catalogue (picker, label code or recognised label) fixes material, brand, colour
  // and shade; they change only through the picker, or after unlinking it from the catalogue.
  const locked = !!s.colorCode && !!colorByCode(s.colorCode)

  /** Typed colour: a 5-digit label code picks the catalogue filament, a known name suggests the shade. */
  function pickColor(value: string) {
    const byCode = /^\d{5}$/.test(value.trim()) ? colorByCode(value) : undefined
    if (byCode) {
      hexTouched.current = false
      setS((p) => ({ ...p, colorName: byCode.name, colorCode: byCode.code, material: byCode.line, hex: byCode.hex, brand: 'Bambu Lab' }))
      return
    }
    const c = findColor(s.material, value)
    setS((p) => ({ ...p, colorName: value, colorCode: '', hex: c && !hexTouched.current ? c.hex : p.hex }))
  }

  function pickMaterial(value: string) {
    setS((p) => ({ ...p, material: value, colorCode: '' }))
  }

  function unlink() {
    setS((p) => ({ ...p, colorCode: '' }))
  }

  function setPct(p: number) {
    set('remaining', Math.round((s.netWeight * p) / 100))
    if (p === 0) set('status', 'empty')
    else if (s.status === 'empty') set('status', 'open')
    else if (p < 100 && s.status === 'sealed') set('status', 'open')
  }

  function applyWeigh() {
    const g = parseFloat(gross.replace(',', '.'))
    if (!isFinite(g)) return
    const rem = Math.max(0, Math.round(g - s.spoolWeight))
    set('remaining', Math.min(rem, s.netWeight))
    if (s.status === 'sealed' && rem < s.netWeight) set('status', 'open')
    setGross('')
    notify(t('Залишок: {g} г', { g: Math.min(rem, s.netWeight) }))
  }

  async function save(close = true) {
    const clean = { ...s, colorName: s.colorName.trim(), location: s.location.trim(), brand: s.brand.trim() }
    await onSave(clean)
    setSaved(true)
    if (close) onClose()
  }

  async function nfcWrite() {
    if (!saved) await save(false)
    abort.current?.abort()
    const ac = (abort.current = new AbortController())
    setNfcBusy('write')
    try {
      const res = await writeTag(link, ac.signal)
      const next = res.uid ? { ...s, tagUid: res.uid } : s
      setS(next)
      await onSave(next)
      notify(t('Мітку записано'))
    } catch (e) {
      if ((e as Error).name !== 'AbortError') notify((e as Error).message || t('Не вдалося записати'))
    } finally {
      setNfcBusy('')
    }
  }

  async function nfcLink() {
    abort.current?.abort()
    const ac = (abort.current = new AbortController())
    setNfcBusy('link')
    try {
      const res = await readTag(ac.signal)
      if (!res.uid) throw new Error(t('Мітка не повідомила свій номер'))
      set('tagUid', res.uid)
      notify(t('Мітку прив’язано — не забудь зберегти'))
    } catch (e) {
      if ((e as Error).name !== 'AbortError') notify((e as Error).message || t('Не вдалося прочитати'))
    } finally {
      setNfcBusy('')
    }
  }

  function cancelNfc() {
    abort.current?.abort()
    setNfcBusy('')
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link)
      notify(t('Посилання скопійовано'))
    } catch {
      notify(t('Не вдалося скопіювати'))
    }
  }

  const name = isNew ? t('Нова котушка') : s.colorName || t('Котушка')
  const title = step ? `${name} · ${step}` : name

  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <>
          {!isNew && (
            <button className="ghost danger" onClick={() => onDelete(s)}>
              {t('Видалити')}
            </button>
          )}
          <span className="grow" />
          <button className="ghost" onClick={onClose}>{t('Скасувати')}</button>
          <button className="primary" onClick={() => save()}>{t('Зберегти')}</button>
        </>
      }
    >
      {checkMsg && (
        <p className="verify" role="alert">
          <span aria-hidden>⚠︎</span> {checkMsg}
        </p>
      )}
      <div className="field">
        <span>{t('Філамент')}</span>
        <FilamentPicker
          material={s.material}
          colorName={s.colorName}
          colorCode={s.colorCode}
          hex={s.hex}
          onPick={(c) => {
            setCheckMsg(undefined) // the person chose it themselves
            hexTouched.current = false
            setS((p) => ({ ...p, brand: 'Bambu Lab', material: c.line, colorName: c.name, colorCode: c.code, hex: c.hex }))
          }}
        />
      </div>

      <div className="ed-top">
        <SpoolDisk hex={s.hex} pct={pct} size={112} />
        <div className="ed-top-text">
          <div className="big">{pct}%</div>
          <div className="muted">{t('{r} г з {n} г', { r: s.remaining, n: s.netWeight })}</div>
          <div className="quick">
            {[100, 75, 50, 25, 10, 0].map((p) => (
              <button key={p} className={'chip' + (pct === p ? ' on' : '')} onClick={() => setPct(p)}>
                {p}%
              </button>
            ))}
          </div>
        </div>
      </div>

      <label className="field">
        <span>{t('Залишок, %')}</span>
        <input id="ed-pct" type="range" min={0} max={100} value={pct} onChange={(e) => setPct(+e.target.value)} />
      </label>

      <div className="weigh">
        <label className="field">
          <span>{t('Зважити: вага котушки з філаментом, г')}</span>
          <input id="ed-gross" inputMode="decimal" value={gross} placeholder={t('наприклад 742')} onChange={(e) => setGross(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && applyWeigh()} />
        </label>
        <button onClick={applyWeigh} disabled={!gross}>{t('Порахувати')}</button>
      </div>

      {locked && (
        <p className="lockline">
          <span>{t('З каталогу Bambu Lab: матеріал і колір змінюються через «Філамент».')}</span>
          <button type="button" className="ghost" onClick={unlink}>{t('Відв’язати від каталогу')}</button>
        </p>
      )}

      <div className="grid2">
        <div className="field">
          <span>{t('Матеріал')}</span>
          <MaterialSelect value={s.material} onChange={pickMaterial} disabled={locked} />
        </div>
        <label className="field">
          <span>{t('Виробник')}</span>
          <input id="ed-brand" disabled={locked} value={s.brand} onChange={(e) => set('brand', e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Колір')}</span>
          <input id="ed-color" disabled={locked} value={s.colorName} placeholder={t('назва або код 10100')} onChange={(e) => pickColor(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Відтінок')}</span>
          <span className="hexrow">
            {/* iOS draws the native colour well oddly: show our own swatch and lay the (invisible) picker over it */}
            <span className="hexswatch" style={{ background: /^#[0-9a-f]{6}$/i.test(s.hex) ? s.hex : '#9aa0a6' }}>
            <input
              id="ed-hex"
              disabled={locked}
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(s.hex) ? s.hex : '#9aa0a6'}
              onChange={(e) => {
                hexTouched.current = true
                set('hex', e.target.value)
              }}
            />
            </span>
            <code>{s.hex.toUpperCase()}</code>
          </span>
        </label>
        <div className="field">
          <span>{t('Місце')}</span>
          <LocationSelect value={s.location} usage={usage} onChange={(v) => set('location', v)} notify={notify} />
        </div>
        <label className="field">
          <span>{t('Стан')}</span>
          <select id="ed-status" value={s.status} onChange={(e) => set('status', e.target.value as SpoolStatus)}>
            {STATUS.map(([v, l]) => (
              <option key={v} value={v}>{t(l)}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('Нетто, г')}</span>
          <input id="ed-net" inputMode="numeric" value={s.netWeight} onChange={(e) => set('netWeight', Math.max(0, parseInt(e.target.value || '0', 10)))} />
        </label>
        <label className="field">
          <span>{t('Порожня котушка, г')}</span>
          <input id="ed-tare" inputMode="numeric" value={s.spoolWeight} onChange={(e) => set('spoolWeight', Math.max(0, parseInt(e.target.value || '0', 10)))} />
        </label>
        <div className="field span2">
          <span>{t('Сушив')}</span>
          <span className="daterow">
            <input
              id="ed-dried"
              type="date"
              value={s.driedAt}
              max={today()}
              onChange={(e) => set('driedAt', e.target.value)}
              onInput={(e) => set('driedAt', (e.target as HTMLInputElement).value)}
            />
            {s.driedAt ? (
              <button type="button" className="ghost" onClick={() => set('driedAt', '')} aria-label={t('Очистити дату')}>✕</button>
            ) : (
              <button type="button" className="ghost" onClick={() => set('driedAt', today())}>{t('Сьогодні')}</button>
            )}
          </span>
        </div>
        <label className="field check span2">
          <input id="ed-refill" type="checkbox" checked={s.refill} onChange={(e) => set('refill', e.target.checked)} />
          <span>{t('Рефіл (без котушки)')}</span>
        </label>
      </div>

      {(info || s.colorCode) && (
        <p className="matinfo">
          {s.colorCode && <span>{t('Код кольору')} <b>{s.colorCode}</b></span>}
          {info?.nozzle && <span>{t('Сопло {a}–{b} °C', { a: info.nozzle[0], b: info.nozzle[1] })}</span>}
          {info?.bed && <span>{t('Стіл {t} °C', { t: info.bed })}</span>}
          {info?.density && <span>{t('{d} г/см³', { d: info.density })}</span>}
        </p>
      )}

      <label className="field">
        <span>{t('Нотатки')}</span>
        <textarea id="ed-notes" rows={2} value={s.notes} onChange={(e) => set('notes', e.target.value)} />
      </label>

      <section className="tagbox">
        <h3>{t('Мітка на котушці')}</h3>
        <p className="muted">
          {s.tagUid ? <>{t('Прив’язана мітка')} <code>{s.tagUid}</code>. </> : null}
          {t('Наклей NFC-наліпку NTAG213/215 і запиши на неї посилання. Торкнешся телефоном — відкриється ця котушка.')}
        </p>
        {nfc ? (
          nfcBusy ? (
            <div className="nfc-wait">
              <span className="pulse" /> {t('Піднеси телефон до наліпки…')}
              <button className="ghost" onClick={cancelNfc}>{t('Скасувати')}</button>
            </div>
          ) : (
            <div className="row">
              <button onClick={nfcWrite}>{t('Записати NFC-наліпку')}</button>
              <button className="ghost" onClick={nfcLink}>{t('Прив’язати наявну мітку')}</button>
            </div>
          )
        ) : (
          <p className="muted small">{t('NFC тут недоступний (iPhone у браузері або комп’ютер). Працює в додатку на iOS/Android і в Chrome на Android. Поки що — QR-код:')}</p>
        )}
        <div className="qr">
          {qr && <img src={qr} alt={t('QR-код котушки')} width={132} height={132} />}
          <div>
            <div className="muted small">{t('Посилання для мітки або QR')}</div>
            <code className="link">{link}</code>
            <button className="ghost" onClick={copyLink}>{t('Копіювати')}</button>
          </div>
        </div>
      </section>

      {ocrText && (
        <details className="ocr">
          <summary>{t('Розпізнаний текст етикетки')}</summary>
          <pre>{ocrText}</pre>
        </details>
      )}

    </Sheet>
  )
}
