import { useMemo, useState } from 'react'
import { blankSpool, saveSpool, type Spool } from '../data/db'
import { t } from '../i18n'

/** One scanned box: what was read, plus the two answers. */
interface Unit {
  fields: Partial<Spool>
  refill: boolean | undefined
  opened: boolean
}

interface Props {
  items: { key: string; fields: Partial<Spool>; count: number }[]
  location: string
  onDone: (saved: number) => void
  onBack: () => void
}

const toSpool = (u: Unit, location: string) =>
  blankSpool({ ...u.fields, refill: u.refill ?? false, status: u.opened ? 'open' : 'sealed', location })

/**
 * A small window after scanning: save at once, or check each box with two taps — new or opened, spool or refill.
 * Everything else (how much is left, notes…) stays in the spool card.
 */
export function SaveWizard({ items, location, onDone, onBack }: Props) {
  const [units, setUnits] = useState<Unit[]>(() =>
    items.flatMap((it) => Array.from({ length: it.count }, () => ({ fields: it.fields, refill: it.fields.refill, opened: false }))),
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
      <div className="overlay wz-center" role="dialog" aria-modal="true" aria-label={t('Зберегти котушки')}>
        <div className="wz-mini">
          <div className="wz-row">
            <b>{t('Зберегти {n}', { n })}</b>
            <button className="ghost icon" onClick={onBack} aria-label={t('Назад до сканування')}>✕</button>
          </div>
          {unknown > 0 && <p className="wz-note">↻ {t('Для {k} не відомо, котушка чи рефіл.', { k: unknown })}</p>}
          <button className="primary" onClick={() => setStep(0)}>{t('Перевірити кожну')}</button>
          <button onClick={save} disabled={busy}>{t('Зберегти як нові')}</button>
        </div>
      </div>
    )

  const u = units[step]
  const last = step === n - 1
  return (
    <div className="overlay wz-center" role="dialog" aria-modal="true" aria-label={t('Перевірка котушок')}>
      <div className="wz-mini">
        <div className="wz-row">
          <span className="wz-disc" style={{ background: u.fields.hex }} />
          <span className="wz-name">
            <b>{u.fields.colorName}</b>
            <small className="muted">{u.fields.material}</small>
          </span>
          <small className="muted">{step + 1}/{n}</small>
        </div>
        <div className="wz-seg" role="radiogroup" aria-label={t('Стан')}>
          <button role="radio" aria-checked={!u.opened} className={!u.opened ? 'on' : ''} onClick={() => set({ opened: false })}>
            {t('Нова')}
          </button>
          <button role="radio" aria-checked={u.opened} className={u.opened ? 'on' : ''} onClick={() => set({ opened: true })}>
            {t('Відкрита')}
          </button>
        </div>
        <div className={'wz-seg' + (u.refill === undefined ? ' ask' : '')} role="radiogroup" aria-label={t('Що в коробці?')}>
          <button role="radio" aria-checked={u.refill === false} className={u.refill === false ? 'on' : ''} onClick={() => set({ refill: false })}>
            {t('Котушка')}
          </button>
          <button role="radio" aria-checked={u.refill === true} className={u.refill === true ? 'on' : ''} onClick={() => set({ refill: true })}>
            {t('Рефіл')}
          </button>
        </div>
        <div className="wz-row">
          <button className="ghost" onClick={save} disabled={busy}>{t('Пропустити решту')}</button>
          {last ? (
            <button className="primary" onClick={save} disabled={busy}>{t('Зберегти')}</button>
          ) : (
            <button className="primary" onClick={() => setStep(step + 1)}>{t('Далі')} →</button>
          )}
        </div>
      </div>
    </div>
  )
}
