/**
 * Drag and drop by finger, for the app's `draggable` lists (notes, initiative,
 * header tabs, props, ability scores). Touch screens don't run HTML drag and
 * drop reliably, so the long press in longPressMenu hands the finger here and
 * this plays the same dragstart / dragenter / dragover / drop / dragend events
 * the mouse would, so every list's own drop code works unchanged.
 */

type Pt = { x: number; y: number }

interface Session {
  src: Element
  dt: ReturnType<typeof transfer>
  ghost: HTMLElement
  grab: Pt
  over: Element | null
  allowed: boolean
}

let s: Session | null = null

/** What a drop reads: the text the drag set, by type. No files: a finger only drags the app's own things. */
function transfer() {
  const data = new Map<string, string>()
  return {
    dropEffect: 'move' as string,
    effectAllowed: 'all' as string,
    files: [] as File[],
    items: [] as DataTransferItem[],
    get types(): string[] {
      return [...data.keys()]
    },
    setData: (type: string, value: string): void => void data.set(type, value),
    getData: (type: string): string => data.get(type) ?? '',
    clearData: (type?: string): void => (type ? void data.delete(type) : data.clear()),
    setDragImage: (): void => {}
  }
}

function fire(el: Element, type: string, at: Pt, related: Element | null = null): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true, composed: true })
  const v = (value: unknown): PropertyDescriptor => ({ value })
  Object.defineProperties(ev, {
    dataTransfer: v(s?.dt),
    clientX: v(at.x),
    clientY: v(at.y),
    pageX: v(at.x + scrollX),
    pageY: v(at.y + scrollY),
    screenX: v(at.x),
    screenY: v(at.y),
    button: v(0),
    buttons: v(1),
    relatedTarget: v(related)
  })
  el.dispatchEvent(ev)
  return ev
}

/** Starts dragging `src` from where the finger is. False if its list said no. */
export function beginTouchDrag(src: Element, at: Pt): boolean {
  const r = src.getBoundingClientRect()
  const ghost = src.cloneNode(true) as HTMLElement
  ghost.removeAttribute('id')
  Object.assign(ghost.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: `${r.width}px`,
    height: `${r.height}px`,
    margin: '0',
    boxSizing: 'border-box',
    pointerEvents: 'none',
    opacity: '0.85',
    zIndex: '10000',
    boxShadow: 'var(--shadow-lg)',
    background: 'var(--bg-surface)',
    borderRadius: '8px'
  })
  s = { src, dt: transfer(), ghost, grab: { x: at.x - r.left, y: at.y - r.top }, over: null, allowed: false }
  if (fire(src, 'dragstart', at).defaultPrevented) {
    s = null
    return false
  }
  document.body.appendChild(ghost)
  moveTouchDrag(at)
  return true
}

export function moveTouchDrag(at: Pt): void {
  if (!s) return
  s.ghost.style.transform = `translate(${at.x - s.grab.x}px, ${at.y - s.grab.y}px)`
  fire(s.src, 'drag', at)
  const el = document.elementFromPoint(at.x, at.y)
  if (el !== s.over) {
    if (s.over) fire(s.over, 'dragleave', at, el)
    if (el) fire(el, 'dragenter', at, s.over)
    s.over = el
  }
  // A list says it takes the drop by cancelling dragover, as with a mouse.
  s.allowed = !!el && fire(el, 'dragover', at).defaultPrevented
  if (el) edgeScroll(el, at)
}

/** Lets go: dropped where the finger is (if that list takes it), or put back. */
export function endTouchDrag(at: Pt, drop: boolean): void {
  if (!s) return
  const { src, over, allowed, ghost } = s
  if (over && drop && allowed) fire(over, 'drop', at)
  else if (over) fire(over, 'dragleave', at)
  fire(src, 'dragend', at)
  ghost.remove()
  s = null
}

/** Near the top or bottom of a scrolling list, it scrolls, so a long list can be dragged along. */
function edgeScroll(el: Element, at: Pt): void {
  for (let p: Element | null = el; p; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight + 1 || !/(auto|scroll)/.test(getComputedStyle(p).overflowY)) continue
    const r = p.getBoundingClientRect()
    const edge = Math.min(40, r.height / 4)
    if (at.y < r.top + edge) p.scrollTop -= 10
    else if (at.y > r.bottom - edge) p.scrollTop += 10
    return
  }
}
