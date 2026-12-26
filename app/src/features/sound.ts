/**
 * Short "scanner" beep. iPhone (Safari and the app's WebView) only lets a page make sound once it has
 * been started from a tap, so unlockSound() must be called directly in a click handler (Scan, Photo).
 * Note: on iPhone the ring/silent switch mutes web sound — then only the on-screen flash remains.
 */
let ctx: AudioContext | null = null

export function unlockSound() {
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
    void ctx.resume()
    // A silent blip inside the tap is what actually unlocks audio on iOS.
    const b = ctx.createBuffer(1, 1, 22050)
    const s = ctx.createBufferSource()
    s.buffer = b
    s.connect(ctx.destination)
    s.start(0)
  } catch {
    ctx = null
  }
}

export function beep(times = 1) {
  navigator.vibrate?.(60) // Android; iPhone has no web vibration
  if (!ctx) return
  void ctx.resume()
  for (let i = 0; i < times; i++) {
    const t = ctx.currentTime + i * 0.16
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = 'square'
    o.frequency.value = 2200
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11)
    o.connect(g).connect(ctx.destination)
    o.start(t)
    o.stop(t + 0.12)
  }
}
