import { getStoredSfxEnabled, getStoredSfxVolume, getStoredUiClicksEnabled } from './soundSettings'

/**
 * The interface's own small sounds: a soft tick on clicks, a pluck when a box or dialog opens, a lower one when it
 * closes, and a pop when a menu opens. Made on the fly with the Web Audio API (no sound files), at the UI sounds
 * volume, and off with the UI sounds switch or the "Clicks and menus" one.
 */
export type UiSound = 'click' | 'open' | 'close' | 'menu'

/** Each sound: notes (start → end frequency, in Hz) played one after another, how long each lasts, and how loud. */
const SOUNDS: Record<UiSound, { notes: Array<[number, number]>; ms: number; gain: number; type: OscillatorType }> = {
  click: { notes: [[1700, 1100]], ms: 28, gain: 0.07, type: 'triangle' },
  menu: { notes: [[820, 1240]], ms: 70, gain: 0.08, type: 'sine' },
  open: { notes: [[523, 560], [784, 820]], ms: 75, gain: 0.09, type: 'triangle' },
  close: { notes: [[700, 640], [466, 420]], ms: 70, gain: 0.07, type: 'triangle' }
}

let ctx: AudioContext | null = null
let lastAt = 0
let lastKind: UiSound | null = null

export function playUi(kind: UiSound): void {
  if (!getStoredSfxEnabled() || !getStoredUiClicksEnabled()) return
  const now = performance.now()
  // A click that opened a menu or a box already made its own sound.
  if (kind === 'click' && lastKind !== 'click' && now - lastAt < 80) return
  lastAt = now
  lastKind = kind
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const sound = SOUNDS[kind]
    // A little wobble in pitch (about ±6%), length and loudness each time, so repeats don't sound stamped out.
    const pitch = 1 + (Math.random() - 0.5) * 0.12
    const ms = sound.ms * (1 + (Math.random() - 0.5) * 0.2)
    const volume = getStoredSfxVolume() * sound.gain * (0.85 + Math.random() * 0.3)
    let t = ctx.currentTime
    for (const [from, to] of sound.notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = sound.type
      osc.frequency.setValueAtTime(from * pitch, t)
      osc.frequency.exponentialRampToValueAtTime(to * pitch, t + ms / 1000)
      // A quick rise and a soft tail, so it never clicks itself.
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), t + 0.006)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t)
      osc.stop(t + ms / 1000 + 0.02)
      t += (ms * 0.8) / 1000
    }
  } catch {
    /* no Web Audio here — a missing tick is never worth an error */
  }
}

const CLICKABLE = 'button, [role="button"], [role="menuitem"], [role="tab"], a[href], summary, input[type="checkbox"], input[type="radio"], select'

/** A soft tick for every click on something clickable, anywhere in the app. Call once. */
export function listenForClicks(): () => void {
  function onClick(e: MouseEvent): void {
    const el = (e.target as Element | null)?.closest(CLICKABLE)
    if (el && !(el as HTMLButtonElement).disabled) playUi('click')
  }
  document.addEventListener('click', onClick)
  return () => document.removeEventListener('click', onClick)
}
