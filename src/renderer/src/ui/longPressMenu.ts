/**
 * Long press = right-click, app-wide, on touch screens. Every menu in the app
 * opens from a `contextmenu` event, which Safari on iPad and iPhone never
 * fires. A finger held still for HOLD_MS fires one at that spot instead, so
 * every existing menu works without touching it.
 *
 * Left alone: text fields and editors (a long press selects text there), and
 * empty canvas, which has its own long press for the radial menu. Where the
 * browser also fires its own right-click on a long press (Android, Windows),
 * that one is swallowed so the menu doesn't open twice.
 *
 * On something draggable (a note, an initiative row, a header tab), the long
 * press picks it up instead: move the finger to drag it (see touchDrag), or
 * lift it without moving for the menu.
 */
import { beginTouchDrag, endTouchDrag, moveTouchDrag } from './touchDrag'

const HOLD_MS = 450
const SLOP_PX = 10
const SKIP = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], .cm-editor, .gb-radial'

function skip(el: Element): boolean {
  if (el.closest(SKIP)) return true
  // Empty canvas only: boxes on the canvas still get the long press.
  return !!el.closest('.gb-canvas') && !el.closest('.gb-canvas-node, .gb-phone-box-body')
}

export function installLongPressMenu(): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let start = { x: 0, y: 0 }
  // When our right-click opened a menu: the browser's own (if any) and the tap's click that follow are ours to swallow.
  let firedAt = 0
  // A draggable thing under the finger; once held, `armed` (lift for the menu, move to drag) then `dragging`.
  let dragSrc: Element | null = null
  let armed = false
  let dragging = false
  let touchedAt = 0

  const cancel = (): void => {
    clearTimeout(timer)
    timer = undefined
  }

  const disarm = (): void => {
    dragSrc?.classList.remove('gb-drag-armed')
    dragSrc = null
    armed = false
    dragging = false
  }

  function openMenu(target: Element, t: { screenX: number; screenY: number }): void {
    const menu = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      composed: true,
      button: 2,
      clientX: start.x,
      clientY: start.y,
      screenX: t.screenX,
      screenY: t.screenY
    })
    target.dispatchEvent(menu)
    if (!menu.defaultPrevented) return
    firedAt = Date.now()
    // The text the finger rested on gets selected about now; the menu is what was wanted.
    window.getSelection()?.removeAllRanges()
    setTimeout(() => window.getSelection()?.removeAllRanges(), 60)
  }

  document.addEventListener(
    'touchstart',
    (e) => {
      cancel()
      touchedAt = Date.now()
      // A second finger puts a picked-up thing back.
      if (dragging) endTouchDrag(start, false)
      disarm()
      if (e.touches.length !== 1) return
      const target = e.target as Element
      if (!(target instanceof Element) || skip(target)) return
      const t = e.touches[0]
      start = { x: t.clientX, y: t.clientY }
      dragSrc = target.closest('[draggable="true"]')
      timer = setTimeout(() => {
        timer = undefined
        if (!dragSrc) return openMenu(target, t)
        armed = true
        dragSrc.classList.add('gb-drag-armed')
        navigator.vibrate?.(10)
      }, HOLD_MS)
    },
    { passive: true, capture: true }
  )

  document.addEventListener(
    'touchmove',
    (e) => {
      const t = e.touches[0]
      if (armed && dragSrc && t) {
        // Held, then moved: it's a drag, not a scroll.
        if (e.cancelable) e.preventDefault()
        const at = { x: t.clientX, y: t.clientY }
        if (!dragging && Math.hypot(at.x - start.x, at.y - start.y) > SLOP_PX) {
          dragging = beginTouchDrag(dragSrc, start)
          if (!dragging) disarm()
        }
        if (dragging) moveTouchDrag(at)
        return
      }
      if (!timer) return
      if (e.touches.length !== 1 || Math.hypot(t.clientX - start.x, t.clientY - start.y) > SLOP_PX) {
        cancel()
        dragSrc = null
      }
    },
    { passive: false, capture: true }
  )

  const end = (e: TouchEvent): void => {
    cancel()
    if (armed && dragSrc) {
      const t = e.changedTouches[0]
      const at = t ? { x: t.clientX, y: t.clientY } : start
      if (dragging) {
        endTouchDrag(at, e.type === 'touchend')
        firedAt = Date.now()
      } else if (e.type === 'touchend' && t) openMenu(e.target as Element, t)
      disarm()
    }
    dragSrc = null
    // No click (and no mouse events) from lifting the finger that opened the menu.
    if (Date.now() - firedAt < 1500 && e.cancelable) e.preventDefault()
  }
  document.addEventListener('touchend', end, { passive: false, capture: true })
  document.addEventListener('touchcancel', end, { capture: true })

  // The browser's own touch drag (Android, iPad) would race ours: a finger's drags are ours alone.
  window.addEventListener(
    'dragstart',
    (e) => {
      if (e.isTrusted && Date.now() - touchedAt < 2000 && dragSrc) e.preventDefault()
    },
    true
  )

  window.addEventListener(
    'contextmenu',
    (e) => {
      if (!e.isTrusted) return
      // On something draggable the held finger decides (menu on lift, or a drag), not the browser.
      if (dragSrc && Date.now() - touchedAt < 2000) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      // The browser's own long-press right-click: it beat our timer (then ours stands down) or follows ours (swallowed).
      if (timer) cancel()
      else if (Date.now() - firedAt < 1500) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
    true
  )
}
