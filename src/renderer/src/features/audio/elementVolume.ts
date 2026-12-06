/**
 * Volume for a looping music/ambience element that also works on iPhone and
 * iPad. Safari there ignores HTMLMediaElement.volume (it always reads back
 * 1), so crossfades and the volume slider did nothing in the web app. On
 * those browsers each element is routed through a Web Audio GainNode
 * instead; everywhere else `.volume` is used as before.
 */
const probe = new Audio()
probe.volume = 0.5
const VOLUME_WORKS = probe.volume === 0.5

let ctx: AudioContext | null = null
const gains = new WeakMap<HTMLMediaElement, GainNode>()

function context(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext()
    // Safari starts (and after a phone call or backgrounding, leaves) the
    // context suspended until a tap — resume it on the next one.
    const wake = (): void => {
      if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => {})
    }
    for (const type of ['pointerdown', 'touchend', 'keydown']) document.addEventListener(type, wake, true)
  }
  if (ctx.state !== 'running') void ctx.resume().catch(() => {})
  return ctx
}

function gainFor(el: HTMLMediaElement): GainNode {
  let gain = gains.get(el)
  if (!gain) {
    const audio = context()
    gain = audio.createGain()
    audio.createMediaElementSource(el).connect(gain).connect(audio.destination)
    gains.set(el, gain)
  }
  return gain
}

export function setElementVolume(el: HTMLMediaElement, volume: number): void {
  const v = Math.min(1, Math.max(0, volume))
  if (VOLUME_WORKS) el.volume = v
  else gainFor(el).gain.value = v
}

export function getElementVolume(el: HTMLMediaElement): number {
  return VOLUME_WORKS ? el.volume : gainFor(el).gain.value
}

/** Disconnects a finished element's gain so a discarded track doesn't stay in the audio graph. */
export function releaseElement(el: HTMLMediaElement): void {
  const gain = gains.get(el)
  if (!gain) return
  gain.disconnect()
  gains.delete(el)
}
