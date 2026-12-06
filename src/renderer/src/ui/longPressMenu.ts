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
 */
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

  const cancel = (): void => {
    clearTimeout(timer)
    timer = undefined
  }

  document.addEventListener(
    'touchstart',
    (e) => {
      cancel()
      if (e.touches.length !== 1) return
      const target = e.target as Element
      if (!(target instanceof Element) || skip(target)) return
      const t = e.touches[0]
      start = { x: t.clientX, y: t.clientY }
      timer = setTimeout(() => {
        timer = undefined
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
      }, HOLD_MS)
    },
    { passive: true, capture: true }
  )

  document.addEventListener(
    'touchmove',
    (e) => {
      if (!timer) return
      const t = e.touches[0]
      if (e.touches.length !== 1 || Math.hypot(t.clientX - start.x, t.clientY - start.y) > SLOP_PX) cancel()
    },
    { passive: true, capture: true }
  )

  const end = (e: TouchEvent): void => {
    cancel()
    // No click (and no mouse events) from lifting the finger that opened the menu.
    if (Date.now() - firedAt < 1500 && e.cancelable) e.preventDefault()
  }
  document.addEventListener('touchend', end, { passive: false, capture: true })
  document.addEventListener('touchcancel', () => cancel(), { capture: true })

  window.addEventListener(
    'contextmenu',
    (e) => {
      if (!e.isTrusted) return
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
