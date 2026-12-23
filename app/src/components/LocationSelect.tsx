import { useEffect, useState } from 'react'
import { getLocations, renameLocation, saveLocations } from '../data/locations'
import { t } from '../i18n'

interface Props {
  value: string
  usage: Record<string, number> // place → number of spools there
  onChange: (v: string) => void
  notify: (m: string) => void
}

const NEW = '\u0000new'
const EDIT = '\u0000edit'

/** Dropdown of storage places, with adding, renaming and removing places in place. */
export function LocationSelect({ value, usage, onChange, notify }: Props) {
  const [list, setList] = useState<string[]>([])
  const [mode, setMode] = useState<'' | 'new' | 'edit'>('')
  const [draft, setDraft] = useState('')
  const [edits, setEdits] = useState<Record<string, string>>({})

  useEffect(() => {
    getLocations().then(setList)
  }, [])

  // Places used by spools but missing from the list still show up.
  const options = [...new Set([...list, ...Object.keys(usage), ...(value ? [value] : [])])].filter(Boolean)

  async function add() {
    const name = draft.trim()
    if (!name) return
    const next = [...list.filter((l) => l !== name), name]
    await saveLocations(next)
    setList(next)
    onChange(name)
    setDraft('')
    setMode('')
  }

  async function rename(from: string) {
    const to = (edits[from] ?? from).trim()
    if (!to || to === from) return
    const moved = await renameLocation(from, to)
    setList(await getLocations())
    if (value === from) onChange(to)
    setEdits(({ [from]: _drop, ...rest }) => rest)
    notify(moved ? t('Перейменовано, котушок перенесено: {n}', { n: moved }) : t('Перейменовано'))
  }

  async function remove(name: string) {
    const next = list.filter((l) => l !== name)
    await saveLocations(next)
    setList(next)
  }

  return (
    <div className="locsel">
      <select
        id="ed-location"
        value={mode === 'new' ? NEW : value}
        onChange={(e) => {
          const v = e.target.value
          if (v === NEW) setMode('new')
          else if (v === EDIT) setMode(mode === 'edit' ? '' : 'edit')
          else {
            setMode('')
            onChange(v)
          }
        }}
      >
        <option value="">{t('Без місця')}</option>
        {options.map((l) => (
          <option key={l} value={l}>{l}</option>
        ))}
        <option value={NEW}>{t('+ Нове місце…')}</option>
        <option value={EDIT}>{t('Редагувати список…')}</option>
      </select>

      {mode === 'new' && (
        <div className="row nowrap">
          <input
            id="loc-new"
            autoFocus
            placeholder={t('Напр. Сухобокс 2')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())}
          />
          <button type="button" onClick={add} disabled={!draft.trim()}>{t('Додати')}</button>
          <button type="button" className="ghost" onClick={() => setMode('')}>✕</button>
        </div>
      )}

      {mode === 'edit' && (
        <div className="locedit">
          {options.map((l) => {
            const used = usage[l] ?? 0
            const v = edits[l] ?? l
            return (
              <div key={l} className="row nowrap">
                <input
                  aria-label={t('Назва місця {l}', { l })}
                  value={v}
                  onChange={(e) => setEdits((p) => ({ ...p, [l]: e.target.value }))}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), rename(l))}
                />
                {v.trim() !== l && v.trim() ? (
                  <button type="button" onClick={() => rename(l)}>{t('Зберегти')}</button>
                ) : used ? (
                  <span className="muted small used">{t('{n} шт.', { n: used })}</span>
                ) : (
                  <button type="button" className="ghost danger" onClick={() => remove(l)} aria-label={t('Видалити {l}', { l })}>✕</button>
                )}
              </div>
            )
          })}
          <p className="muted small">{t('Перейменування переносить усі котушки на нове місце. Видалити можна лише порожнє місце.')}</p>
          <button type="button" className="ghost" onClick={() => setMode('')}>{t('Готово')}</button>
        </div>
      )}
    </div>
  )
}
