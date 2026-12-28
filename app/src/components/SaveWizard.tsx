import { useMemo, useState } from 'react'
import { blankSpool, saveSpool, type Spool } from '../data/db'
import { t } from '../i18n'

/** One scanned box: what was read, plus what the person tells about it. */
interface Unit {
  fields: Partial<Spool>
  refill: boolean | undefined
  open: boolean
  pct: number
}

interface Props {
  items: { key: string; fields: Partial<Spool>; count: number }[]
  location: string
  onDone: (saved: number) => void
  onBack: () => void
}

const toSpool = (u: Unit, location: string) =>
  blankSpool({
    ...u.fields,
    refill: u.refill ?? false,
    status: !u.open ? 'sealed' : u.pct === 0 ? 'empty' : 'open',
    remaining: Math.round(((u.fields.netWeight ?? 1000) * (u.open ? u.pct : 100)) / 100),
    location,
  })

/**
 * After scanning: save at once, or walk through the boxes one by one (spool or refill, sealed or opened and how
 * much is left). The walk can be left at any point: the rest is saved as scanned.
 */
export function SaveWizard({ items, location, onDone, onBack }: Props) {
  const [units, setUnits] = useState<Unit[]>(() =>
    items.flatMap((it) => Array.from({ length: it.count }, () => ({ fields: it.fields, refill: it.fields.refill, open: false, pct: 100 }))),
  )
  const [step, setStep] = useState(-1) // -1: the choice; 0…n-1: a box
  const [busy, setBusy] = useState(false)
  const n = units.length
  const unknown = useMemo(() => units.filter((u) => u.refill === undefined).length, [units])

  const set = (patch: Partial<Unit>) => setUnits((list) => list.map((u, i) => (i === step ? { ...u, ...patch } : u)))

  async function save() {
    setBusy(true)
    for (const u of units) await saveSpool(toSpool(u, location))
    onDone(n)
  }

  if (step < 0)
    return (
      <div className="overlay" role="dialog" aria-modal="true" aria-label={t('Зберегти котушки')}>
        <div className="sheet wizard">
          <div className="sheet-head">
            <h2>{t('Зберегти {n}', { n })}</h2>
          </div>
          <div className="sheet-body">
            <p>{t('Можна швидко пройтися по кожній коробці: котушка чи рефіл, нова чи вже відкрита і скільки лишилось.')}</p>
            {unknown > 0 && (
              <p className="wz-note">
                ↻ {t('Для {k} не відомо, котушка це чи рефіл. Без перевірки їх буде збережено як «з котушкою».', { k: unknown })}
              </p>
            )}
          </div>
          <div className="sheet-foot wz-choice">
            <button className="primary" onClick={() => setStep(0)}>{t('Пройтися по кожній')}</button>
            <button onClick={save} disabled={busy}>{t('Зберегти як нові')}</button>
            <button className="ghost" onClick={onBack}>{t('Назад до сканування')}</button>
          </div>
        </div>
      </div>
    )

  const u = units[step]
  const last = step === n - 1
  const grams = Math.round(((u.fields.netWeight ?? 1000) * (u.open ? u.pct : 100)) / 100)
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={t('Перевірка котушок')}>
      <div className="sheet wizard">
        <div className="sheet-head">
          <h2>
            {step + 1} <span className="muted">/ {n}</span>
          </h2>
          <button className="ghost" onClick={save} disabled={busy}>{t('Пропустити решту')}</button>
        </div>
        <div className="wz-dots" aria-hidden="true">
          {units.map((x, i) => (
            <span key={i} className={i === step ? 'on' : i < step ? 'done' : ''} style={{ background: i <= step ? x.fields.hex : undefined }} />
          ))}
        </div>
        <div className="sheet-body">
          <div className="wz-spool">
            <span className="wz-disc" style={{ background: u.fields.hex }} />
            <div>
              <b>{u.fields.colorName}</b>
              <div className="muted small">
                {u.fields.material}
                {u.fields.colorCode ? ` · ${u.fields.colorCode}` : ''} · {u.fields.netWeight ?? 1000} g
              </div>
            </div>
          </div>

          <div className="wz-q">
            <span>{t('Що в коробці?')}</span>
            <div className="wz-seg" role="radiogroup">
              <button role="radio" aria-checked={u.refill === false} className={u.refill === false ? 'on' : ''} onClick={() => set({ refill: false })}>
                {t('З котушкою')}
              </button>
              <button role="radio" aria-checked={u.refill === true} className={u.refill === true ? 'on' : ''} onClick={() => set({ refill: true })}>
                {t('Рефіл')}
              </button>
            </div>
            {u.refill === undefined && <small className="wz-note">↻ {t('SKU не прочитано: вибери вручну (на рефілі артикул закінчується на SPLFREE).')}</small>}
          </div>

          <div className="wz-q">
            <span>{t('Стан')}</span>
            <div className="wz-seg" role="radiogroup">
              <button role="radio" aria-checked={!u.open} className={!u.open ? 'on' : ''} onClick={() => set({ open: false, pct: 100 })}>
                {t('Запакована')}
              </button>
              <button role="radio" aria-checked={u.open} className={u.open ? 'on' : ''} onClick={() => set({ open: true, pct: u.pct === 100 ? 75 : u.pct })}>
                {t('Відкрита')}
              </button>
            </div>
          </div>

          {u.open && (
            <div className="wz-q">
              <span>
                {t('Залишок')}: <b>{u.pct}%</b> <span className="muted">· {grams} g</span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={u.pct}
                onChange={(e) => set({ pct: +e.target.value })}
                aria-label={t('Залишок, %')}
              />
              <div className="quick">
                {[90, 75, 50, 25, 10, 0].map((p) => (
                  <button key={p} className={'chip' + (u.pct === p ? ' on' : '')} onClick={() => set({ pct: p })}>
                    {p}%
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="sheet-foot">
          <button className="ghost" onClick={() => setStep(step - 1)}>{step === 0 ? t('Назад') : '←'}</button>
          <span className="grow" />
          {last ? (
            <button className="primary" onClick={save} disabled={busy}>{t('Зберегти {n}', { n })}</button>
          ) : (
            <button className="primary" onClick={() => setStep(step + 1)}>{t('Далі')} →</button>
          )}
        </div>
      </div>
    </div>
  )
}
