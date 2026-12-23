import { useMemo, useState } from 'react'
import { catalog } from '../data/catalog'
import { t } from '../i18n'

const OTHER = '\u0000other'

/** Material dropdown from the Bambu catalogue, grouped by polymer, with "Інший…" for anything else. */
export function MaterialSelect({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const groups = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const mat of catalog().materials) {
      const g = /^support/i.test(mat.name) || mat.name === 'PVA' ? 'Підтримки' : (mat.type || mat.name).split(/[-\s]/)[0].replace(/^PA\d+$/, 'PA')
      m.set(g, [...(m.get(g) ?? []), mat.name])
    }
    return [...m].sort((a, b) => (a[0] === 'Підтримки' ? 1 : b[0] === 'Підтримки' ? -1 : a[0].localeCompare(b[0])))
  }, [])
  const known = groups.some(([, names]) => names.includes(value))
  const [forceCustom, setForceCustom] = useState(false)
  const custom = !known && (forceCustom || !!value)
  const setCustom = setForceCustom

  return (
    <div className="locsel">
      <select
        id="ed-material"
        disabled={disabled}
        value={custom ? OTHER : value}
        onChange={(e) => {
          if (e.target.value === OTHER) {
            setCustom(true)
            onChange('')
          } else {
            setCustom(false)
            onChange(e.target.value)
          }
        }}
      >
        {!value && !custom && <option value="">{t('Вибери матеріал')}</option>}
        {groups.map(([g, names]) => (
          <optgroup key={g} label={t(g)}>
            {names.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </optgroup>
        ))}
        <option value={OTHER}>{t('Інший…')}</option>
      </select>
      {custom && (
        <input id="ed-material-custom" autoFocus={forceCustom} placeholder={t('Напр. eSUN PLA+')} value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  )
}
