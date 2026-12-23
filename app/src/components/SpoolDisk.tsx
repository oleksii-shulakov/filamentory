/** A spool drawn from above: filament colour as a disk, a ring showing how much is left. */
export function SpoolDisk({ hex, pct, size = 92 }: { hex: string; pct: number; size?: number }) {
  const r = 42
  const c = 2 * Math.PI * r
  const safe = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#9aa0a6'
  const id = 'g' + safe.slice(1)
  return (
    <svg className="disk" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id={id} cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.25" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r={r} className="disk-track" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray={`${(c * pct) / 100} ${c}`}
        transform="rotate(-90 50 50)"
        className={pct < 20 ? 'disk-low' : undefined}
      />
      <circle cx="50" cy="50" r="34" fill={safe} className="disk-fill" />
      <circle cx="50" cy="50" r="34" fill={`url(#${id})`} />
      <circle cx="50" cy="50" r="10" className="disk-hub" />
    </svg>
  )
}
