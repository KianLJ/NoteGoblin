/**
 * Where menus and dialogs render (App.tsx's #gb-popup-layer). A
 * `position: fixed` element inside the workspace canvas would be anchored to
 * the canvas's zoomed layer instead of the window; rendered here it sits
 * above everything, still inside the font-scale box its maths expects.
 */
export function popupLayer(): HTMLElement {
  return document.getElementById('gb-popup-layer') ?? document.body
}

/**
 * A screen point (client pixels, as events and getBoundingClientRect give) in the popup layer's own units, for a
 * `position: fixed` element in it. Measured from the font-scale box itself, not assumed to sit at the window's
 * corner: on iPad and iPhone, Safari scrolls the whole page to keep the caret above the keyboard, moving that box.
 */
export function layerPoint(x: number, y: number): { x: number; y: number } {
  const box = (popupLayer().parentElement ?? document.documentElement).getBoundingClientRect()
  const scale = box.width / (popupLayer().parentElement?.offsetWidth || box.width) || 1
  return { x: (x - box.left) / scale, y: (y - box.top) / scale }
}

/** The part of the screen that's showing (above the iPad keyboard, say), in the popup layer's units. */
export function layerView(): { left: number; top: number; right: number; bottom: number } {
  const vv = window.visualViewport
  const left = vv?.offsetLeft ?? 0
  const top = vv?.offsetTop ?? 0
  const a = layerPoint(left, top)
  const b = layerPoint(left + (vv?.width ?? window.innerWidth), top + (vv?.height ?? window.innerHeight))
  return { left: a.x, top: a.y, right: b.x, bottom: b.y }
}
