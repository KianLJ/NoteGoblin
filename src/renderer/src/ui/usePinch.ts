import { useEffect, useRef, type RefObject } from 'react'

type Pt = { x: number; y: number }

export interface PinchHandlers {
  /** Two fingers are down: drop whatever the first finger was doing. */
  onStart: () => void
  /**
   * The fingers moved. `factor` is how far apart they are now over at the start;
   * `from` and `to` are their midpoints then and now, in the element's own
   * (unscaled) pixels from its top left.
   */
  onPinch: (factor: number, from: Pt, to: Pt) => void
}

/**
 * Two-finger pinch and pan on a touch screen, for a view that draws its own
 * zoom (with `touch-action: none`, so the browser does nothing). The fingers'
 * events stop here once the pinch starts, so the view's own one-finger drags
 * never see them.
 */
export function usePinch(ref: RefObject<HTMLElement | SVGSVGElement | null>, handlers: PinchHandlers): void {
  const live = useRef(handlers)
  live.current = handlers
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const fingers = new Map<number, Pt>()
    let start: { d: number; m: Pt } | null = null
    const local = (p: Pt): Pt => {
      const r = el.getBoundingClientRect()
      // The app is scaled as a whole: client pixels over the element's own.
      const s = r.width / ((el as HTMLElement).offsetWidth || el.clientWidth || r.width) || 1
      return { x: (p.x - r.left) / s, y: (p.y - r.top) / s }
    }
    const frame = (): { d: number; m: Pt } => {
      const [a, b] = [...fingers.values()].map(local)
      return { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
    }
    const down = (e: PointerEvent): void => {
      if (e.pointerType !== 'touch') return
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (fingers.size !== 2) return
      e.stopPropagation()
      live.current.onStart()
      start = frame()
    }
    const move = (e: PointerEvent): void => {
      if (!fingers.has(e.pointerId)) return
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (!start || fingers.size < 2) return
      e.stopPropagation()
      const now = frame()
      live.current.onPinch(now.d / start.d, start.m, now.m)
    }
    const up = (e: PointerEvent): void => {
      if (!fingers.delete(e.pointerId)) return
      if (start) e.stopPropagation()
      // Either finger lifting ends it; the one left doesn't start a drag.
      if (fingers.size < 2) start = null
    }
    el.addEventListener('pointerdown', down as EventListener)
    el.addEventListener('pointermove', move as EventListener)
    el.addEventListener('pointerup', up as EventListener)
    el.addEventListener('pointercancel', up as EventListener)
    return () => {
      el.removeEventListener('pointerdown', down as EventListener)
      el.removeEventListener('pointermove', move as EventListener)
      el.removeEventListener('pointerup', up as EventListener)
      el.removeEventListener('pointercancel', up as EventListener)
    }
  }, [ref])
}
