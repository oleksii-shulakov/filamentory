import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { catalog, type CatalogColor } from '../data/catalog'
import { t } from '../i18n'

interface Props {
  material: string
  colorName: string
  colorCode: string
  hex: string
  onPick: (c: CatalogColor) => void
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+а-яіїєґ]+/gi, ' ').trim()

/** Swatch for one catalogue colour; gradients and multi-colour spools show all their colours. */
function Swatch({ c, size = 22 }: { c: Pick<CatalogColor, 'hexes' | 'kind' | 'hex'>; size?: number }) {
  const hexes = c.hexes?.length ? c.hexes : [c.hex]
  const bg =
    hexes.length < 2
      ? hexes[0]
      : c.kind === 'gradient'
        ? `linear-gradient(135deg, ${hexes.join(', ')})`
        : `conic-gradient(${hexes.map((h, i) => `${h} ${(i * 100) / hexes.length}% ${((i + 1) * 100) / hexes.length}%`).join(', ')})`
  return <span className="swatch" style={{ background: bg, width: size, height: size }} aria-hidden="true" />
}

/**
 * Searchable dropdown of every Bambu Lab filament in the catalogue.
 * Search matches material, colour name and label code, word by word ("matte red", "10100", "petg hf blue").
 */
export function FilamentPicker({ material, colorName, colorCode, hex, onPick }: Props) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [line, setLine] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  const all = catalog().colors
  const lines = useMemo(() => [...new Set(all.map((c) => c.line))], [all])

  const results = useMemo(() => {
    const words = norm(q).split(' ').filter(Boolean)
    return all.filter((c) => {
      if (line && c.line !== line) return false
      if (!words.length) return true
      const hay = norm(`${c.line} ${c.name} ${c.code}`)
      return words.every((w) => hay.includes(w))
    })
  }, [all, q, line])

  const groups = useMemo(() => {
    const m = new Map<string, CatalogColor[]>()
    for (const c of results) m.set(c.line, [...(m.get(c.line) ?? []), c])
    return [...m]
  }, [results])

  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 0)
  }, [open])
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  function choose(c: CatalogColor) {
    onPick(c)
    setOpen(false)
    setQ('')
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(a + 1, results.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (results[active]) choose(results[active])
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      setOpen(false)
    }
  }

  let i = -1
  return (
    <div className="picker">
      <button type="button" className="picker-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Swatch c={{ hex, hexes: [hex], kind: 'solid' }} size={28} />
        <span className="picker-cur">
          <b>{colorName || t('Вибрати філамент')}</b>
          <span className="muted">{[material, colorCode].filter(Boolean).join(' · ') || t('{n} кольорів Bambu Lab', { n: all.length })}</span>
        </span>
        <span className="picker-caret" aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>

      {open && (
        <div className="picker-panel" onKeyDown={onKey}>
          <input
            ref={input}
            id="pick-q"
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls="pick-list"
            placeholder={t('Пошук: колір, матеріал або код')}
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setActive(0)
            }}
          />
          <select id="pick-line" value={line} onChange={(e) => {
            setLine(e.target.value)
            setActive(0)
          }} aria-label={t('Матеріал')}>
            <option value="">{t('Усі матеріали ({n})', { n: all.length })}</option>
            {lines.map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>
          <div className="picker-list" id="pick-list" role="listbox" ref={list}>
            {results.length === 0 && <p className="muted center small">{t('Нічого не знайдено')}</p>}
            {groups.map(([g, items]) => (
              <div key={g} role="group" aria-label={g}>
                <div className="picker-group">{g} <span>{items.length}</span></div>
                {items.map((c) => {
                  i++
                  const idx = i
                  const selected = c.code === colorCode
                  return (
                    <button
                      type="button"
                      key={c.code}
                      data-i={idx}
                      role="option"
                      aria-selected={selected}
                      className={'picker-row' + (idx === active ? ' active' : '') + (selected ? ' sel' : '')}
                      onMouseEnter={() => setActive(idx)}
                      onClick={() => choose(c)}
                    >
                      <Swatch c={c} />
                      <span className="picker-name">{c.name}</span>
                      <span className="picker-code">{c.code}</span>
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
