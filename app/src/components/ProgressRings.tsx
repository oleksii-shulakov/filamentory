/**
 * Two rings around the pulsing dot: inner = the photo being read now, outer = all photos together.
 * With a single photo both move together.
 */
export function ProgressRings({ photo, total, step = 0, size = 112 }: { photo: number; total: number; step?: number; size?: number }) {
  const ring = (r: number, value: number, cls: string, key?: number) => {
    const c = 2 * Math.PI * r
    const v = Math.min(1, Math.max(0, value))
    return (
      <>
        <circle className="ring-track" cx="60" cy="60" r={r} />
        <circle
          key={key}
          className={'ring-bar ' + cls}
          cx="60"
          cy="60"
          r={r}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          transform="rotate(-90 60 60)"
        />
      </>
    )
  }
  return (
    <div
      className="rings"
      style={{ width: size, height: size }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(total * 100)}
    >
      <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden>
        {ring(52, total, 'total')}
        {/* A new photo starts its ring from empty instead of sliding back. */}
        {ring(39, photo, 'photo', step)}
      </svg>
      <span className="pulse" />
    </div>
  )
}
