import { useEffect } from 'react'
import { getStoredFontScale } from '../theme'
import { popupLayer } from './popupLayer'
import './appTooltips.css'

const DELAY_MS = 450
/** Moving from one tooltip straight to the next shows it at once, like a menu bar. */
const WARM_MS = 400
const GAP = 8

/**
 * The app's own hover tooltips in place of the browser's: any element with a `title` shows it in a styled bubble
 * (the app's colours, the font you picked) instead of the system's grey box. The title moves to a data attribute
 * while the pointer is over the element, so the system one never appears, and goes back when it leaves.
 * Inside a `data-tip-below` element the bubble goes under rather than over.
 */
export function useAppTooltips(): void {
  useEffect(() => {
    let tip: HTMLDivElement | null = null
    let current: HTMLElement | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let hiddenAt = 0

    function bubble(): HTMLDivElement {
      if (!tip || !tip.isConnected) {
        tip = document.createElement('div')
        tip.className = 'gb-tip'
        tip.setAttribute('role', 'tooltip')
        popupLayer().appendChild(tip)
      }
      return tip
    }

    function show(el: HTMLElement): void {
      const text = el.dataset.gbTitle
      if (!text || !el.isConnected) return
      const t = bubble()
      t.textContent = text
      t.classList.remove('gb-tip--on', 'gb-tip--below')
      // Positions are in the font-scale box's own pixels (see App.tsx's ScaledApp).
      const scale = getStoredFontScale()
      const r = el.getBoundingClientRect()
      const w = t.offsetWidth
      const h = t.offsetHeight
      const viewW = window.innerWidth / scale
      let top = r.top / scale - h - GAP
      // `data-tip-below` (on it or around it) keeps what's above in view, like the planner's hour markers.
      if (top < 4 || el.closest('[data-tip-below]')) {
        top = r.bottom / scale + GAP
        t.classList.add('gb-tip--below')
      }
      const left = Math.min(Math.max(4, (r.left + r.width / 2) / scale - w / 2), viewW - w - 4)
      t.style.top = `${top}px`
      t.style.left = `${left}px`
      // The arrow points at the element even when the bubble was pushed in from an edge.
      t.style.setProperty('--tip-arrow', `${Math.min(Math.max(10, (r.left + r.width / 2) / scale - left), w - 10)}px`)
      requestAnimationFrame(() => t.classList.add('gb-tip--on'))
    }

    function hide(): void {
      if (timer) clearTimeout(timer)
      timer = null
      if (tip?.classList.contains('gb-tip--on')) hiddenAt = Date.now()
      tip?.classList.remove('gb-tip--on')
    }

    /** Lets go of the element: its title goes back (unless the app has set a new one meanwhile). */
    function release(): void {
      hide()
      if (current && !current.hasAttribute('title') && current.dataset.gbTitle) current.setAttribute('title', current.dataset.gbTitle)
      if (current) delete current.dataset.gbTitle
      current = null
    }

    function onOver(e: PointerEvent): void {
      if (e.pointerType === 'touch') return
      const el = (e.target as Element | null)?.closest<HTMLElement>('[title], [data-gb-title]')
      if (el === current) return
      release()
      if (!el) return
      const title = el.getAttribute('title')
      if (title !== null) {
        if (!title.trim()) return
        el.dataset.gbTitle = title
        el.removeAttribute('title')
      }
      current = el
      timer = setTimeout(() => { timer = null; show(el) }, Date.now() - hiddenAt < WARM_MS ? 0 : DELAY_MS)
    }

    /** Like the system tooltip, it waits for the pointer to rest: moving restarts the wait, so sweeping past things shows nothing. */
    function onMove(e: PointerEvent): void {
      if (!current || !timer || e.pointerType === 'touch') return
      const el = current
      clearTimeout(timer)
      timer = setTimeout(() => { timer = null; show(el) }, Date.now() - hiddenAt < WARM_MS ? 0 : DELAY_MS)
    }

    function onOut(e: PointerEvent): void {
      if (current && !(e.relatedTarget instanceof Node && current.contains(e.relatedTarget))) release()
    }

    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerout', onOut)
    document.addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('keydown', hide, true)
    document.addEventListener('wheel', hide, { capture: true, passive: true })
    window.addEventListener('blur', release)
    return () => {
      release()
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerout', onOut)
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('keydown', hide, true)
      document.removeEventListener('wheel', hide, { capture: true })
      window.removeEventListener('blur', release)
      tip?.remove()
    }
  }, [])
}
