import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { getStoredFontScale } from '../../theme'
import { popupLayer } from '../../ui/popupLayer'
import type { ContextMenuItem } from '../../ui/ContextMenu'
import { playUi } from '../audio/uiSounds'
import './radialMenu.css'

/** The middle: pointing inside it picks nothing. */
const HUB = 34
const INNER_MIN = 124
/** The space between the inner ring and a submenu's outer one. */
const RING_GAP = 4
/** A label's box: never narrower than this, and wider labels than the widest wrap onto a second line. */
const LABEL_MIN = 64
const LABEL_MAX = 96
/** Room round a label inside its slice, across it and along it. */
const LABEL_PAD = 16
/** A slice's least depth, from its inner edge to its outer one: room for the icon over two lines of label. */
const DEPTH_MIN = 84
const LABEL_FONT = '11px'

let measurer: CanvasRenderingContext2D | null = null
/** How wide `text` is in the menu's label font, in pixels. */
function textWidth(text: string): number {
  measurer ??= document.createElement('canvas').getContext('2d')
  if (!measurer) return text.length * 6.5
  measurer.font = `${LABEL_FONT} ${getComputedStyle(popupLayer()).fontFamily}`
  return measurer.measureText(text).width
}

/** How big a ring's slices must be for all of `items`' labels to fit: the label box's width, and each slice's room along and across. */
interface Fit {
  label: number
  spacing: number
  depth: number
}
function fitLabels(items: ContextMenuItem[]): Fit {
  // A label over LABEL_MAX wraps, so then its longest word is what has to fit on a line.
  const widest = Math.max(0, ...items.map((item) => textWidth(item.label)))
  const longestWord = Math.max(0, ...items.flatMap((item) => item.label.split(/\s+/).map(textWidth)))
  const label = Math.ceil(Math.min(Math.max(LABEL_MIN, widest, longestWord), Math.max(LABEL_MAX, longestWord)))
  return { label, spacing: label + LABEL_PAD, depth: Math.max(DEPTH_MIN, label + LABEL_PAD) }
}
/** The thin gap between neighbouring slices, in pixels. */
const SEAM = 1.5
const CLOSE_MS = 170
const TAU = 2 * Math.PI

export interface RadialMenuState {
  /** Where it opens, in window (client) pixels. */
  x: number
  y: number
  items: ContextMenuItem[]
}

/** A ring of slices: `count` of them, `step` radians wide each, the first centred on `first`. */
interface Ring {
  first: number
  step: number
  count: number
  r1: number
  r2: number
}

/** The inner ring: all the way round, the first slice straight up, and wide enough that every slice fits its label. */
function innerRing(count: number, fit: Fit): Ring {
  const r2 = Math.max(INNER_MIN, HUB + 6 + fit.depth, Math.ceil((count * fit.spacing) / TAU + fit.depth / 2))
  return { first: -Math.PI / 2, step: TAU / Math.max(1, count), count, r1: r2 - fit.depth, r2 }
}

/** A submenu's ring, outside the inner one: an arc centred on its item's direction, or all the way round if it needs it. */
function outerRing(count: number, inner: Ring, around: number, fit: Fit): Ring {
  const r1 = inner.r2 + RING_GAP
  const r2 = r1 + fit.depth
  const step = Math.min(TAU / Math.max(1, count), fit.spacing / ((r1 + r2) / 2))
  return { first: around - (step * (count - 1)) / 2, step, count, r1, r2 }
}

const mid = (ring: Ring, i: number): number => ring.first + ring.step * i

/** Which slice of `ring` the direction `a` falls in, or -1 when it's off the end of an arc. */
function sliceAt(ring: Ring, a: number): number {
  const off = (((a - (ring.first - ring.step / 2)) % TAU) + TAU) % TAU
  const i = Math.floor(off / ring.step)
  return i < ring.count ? i : -1
}

/** An SVG path for slice `i` of `ring`, centred on (0, 0). */
function slicePath(ring: Ring, i: number): string {
  const sweep = Math.min(ring.step, TAU - 0.001)
  const a0 = mid(ring, i) - sweep / 2
  const a1 = a0 + sweep
  const { r1, r2 } = ring
  const p = (a: number, r: number): string => `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`
  const large = sweep - (2 * SEAM) / r2 > Math.PI ? 1 : 0
  const o0 = a0 + SEAM / r2
  const o1 = a1 - SEAM / r2
  const i0 = a0 + SEAM / r1
  const i1 = a1 - SEAM / r1
  return `M${p(i0, r1)}L${p(o0, r2)}A${r2} ${r2} 0 ${large} 1 ${p(o1, r2)}L${p(i1, r1)}A${r1} ${r1} 0 ${large} 0 ${p(i0, r1)}Z`
}

/**
 * The canvas's hold-right-click menu: the same things as the right-click menu, as slices of a ring round the pointer.
 * The slice the pointer points towards is the one picked, however far out it is, so there's no gap to miss. An item
 * with a submenu (Add ▸) fans its items out on an outer ring when you point at it. Letting go of the button picks the
 * pointed-at slice, as does clicking one; Escape, or a click away from the ring, closes it.
 */
export function RadialMenu({ menu, onClose }: { menu: RadialMenuState; onClose: () => void }): JSX.Element {
  // Closing shrinks everything back into the pointer before it goes (radialMenu.css), however it was closed.
  const [closing, setClosing] = useState(false)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const closingRef = useRef(false)
  const close = useRef(() => {
    if (closingRef.current) return
    closingRef.current = true
    setClosing(true)
    setTimeout(() => onCloseRef.current(), CLOSE_MS)
  }).current
  const [sub, setSub] = useState<number | null>(null)
  const [hover, setHover] = useState<{ ring: 'in' | 'out'; i: number } | null>(null)

  const innerFit = fitLabels(menu.items)
  const inner = innerRing(menu.items.length, innerFit)
  const subItems = sub !== null ? (menu.items[sub]?.submenu ?? []) : []
  const outerFit = fitLabels(subItems)
  const outer = sub !== null && subItems.length ? outerRing(subItems.length, inner, mid(inner, sub), outerFit) : null

  // Kept inside the window (in the font-scale box's own pixels), with room for any submenu's ring.
  const scale = getStoredFontScale()
  const reach = Math.max(inner.r2, ...menu.items.map((item) => (item.submenu?.length ? inner.r2 + RING_GAP + fitLabels(item.submenu).depth : 0))) + 4
  // A window too small for the whole thing (a phone on its side) gets it shrunk to fit, rather than cut off.
  const fit = Math.min(1, window.innerWidth / scale / 2 / reach, window.innerHeight / scale / 2 / reach)
  const cx = Math.min(Math.max(reach * fit, menu.x / scale), window.innerWidth / scale - reach * fit)
  const cy = Math.min(Math.max(reach * fit, menu.y / scale), window.innerHeight / scale - reach * fit)

  // The listeners below read the latest layout through this.
  const live = useRef({ inner, outer, sub, cx, cy, scale, fit, hover })
  live.current = { inner, outer, sub, cx, cy, scale, fit, hover }

  function pick(item: ContextMenuItem | undefined): void {
    // Once only: a tap on a touch screen is a release and then a click.
    if (!item?.onSelect || closingRef.current) return
    playUi('click')
    close()
    item.onSelect()
  }

  /** Point at a slice (by pointer or keyboard focus): an item with a submenu opens it, any other closes the open one. */
  const pointAt = useRef((h: { ring: 'in' | 'out'; i: number } | null) => {
    const prev = live.current.hover
    if (prev?.ring === h?.ring && prev?.i === h?.i) return
    setHover(h)
    if (h?.ring === 'in') setSub(menu.items[h.i]?.submenu?.length ? h.i : null)
  }).current

  useEffect(() => {
    playUi('open')
    /** The slice in the direction of a window point, and how far out that point is. */
    function hitAt(clientX: number, clientY: number): { hit: { ring: 'in' | 'out'; i: number } | null; d: number } {
      const { inner, outer, cx, cy, scale, fit } = live.current
      const dx = (clientX / scale - cx) / fit
      const dy = (clientY / scale - cy) / fit
      const d = Math.hypot(dx, dy)
      if (d < HUB) return { hit: null, d }
      const a = Math.atan2(dy, dx)
      if (outer && d > inner.r2) {
        const i = sliceAt(outer, a)
        if (i >= 0) return { hit: { ring: 'out', i }, d }
      }
      return { hit: { ring: 'in', i: sliceAt(inner, a) }, d }
    }
    const itemOf = (h: { ring: 'in' | 'out'; i: number } | null): ContextMenuItem | undefined => {
      if (!h) return undefined
      const { sub } = live.current
      return h.ring === 'in' ? menu.items[h.i] : menu.items[sub ?? -1]?.submenu?.[h.i]
    }
    function onMove(e: PointerEvent): void {
      if (!closingRef.current) pointAt(hitAt(e.clientX, e.clientY).hit)
    }
    function onDown(e: PointerEvent): void {
      const { inner, outer } = live.current
      // A press away from the ring closes it; one on it picks on release (right button, finger) or click.
      if (hitAt(e.clientX, e.clientY).d > (outer ?? inner).r2 + 12) close()
    }
    function onUp(e: PointerEvent): void {
      // Holding the right button (or a finger, after a long press) and letting go picks the pointed-at slice.
      if (e.button !== 2 && e.pointerType !== 'touch') return
      const h = hitAt(e.clientX, e.clientY).hit
      pointAt(h)
      pick(itemOf(h))
    }
    function onClick(e: MouseEvent): void {
      const { inner, outer } = live.current
      const { hit, d } = hitAt(e.clientX, e.clientY)
      if (d <= (outer ?? inner).r2 + 12) pick(itemOf(hit))
    }
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('pointermove', onMove, true)
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointerup', onUp, true)
    document.addEventListener('click', onClick, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointermove', onMove, true)
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointerup', onUp, true)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', close)
    }
  }, [close, menu, pointAt])

  const hoverItem = hover?.ring === 'in' ? menu.items[hover.i] : hover ? subItems[hover.i] : undefined

  const slices = (ring: Ring, items: ContextMenuItem[], which: 'in' | 'out'): JSX.Element => {
    const size = ring.r2 * 2 + 4
    return (
      <svg
        className={`gb-radial-ring${which === 'out' ? ' gb-radial-ring--outer' : ''}`}
        width={size}
        height={size}
        viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
        aria-hidden
      >
        {items.map((item, i) => {
          const on = hover?.ring === which && hover.i === i
          const open = which === 'in' && sub === i
          return (
            <path
              key={i}
              d={slicePath(ring, i)}
              data-kind={item.kind}
              className={`gb-radial-slice${on ? ' gb-radial-slice--hover' : ''}${open ? ' gb-radial-slice--open' : ''}${item.danger ? ' gb-radial-slice--danger' : ''}`}
            />
          )
        })}
      </svg>
    )
  }

  // The slices' icons and labels: buttons too, so the menu can be reached with Tab and picked with Enter.
  const labels = (ring: Ring, fit: Fit, items: ContextMenuItem[], which: 'in' | 'out', from = { x: 0, y: 0 }): JSX.Element[] =>
    items.map((item, i) => {
      const a = mid(ring, i)
      const r = (ring.r1 + ring.r2) / 2
      const on = hover?.ring === which && hover.i === i
      return (
        <button
          key={`${which}${which === 'out' ? sub : ''}-${i}`}
          type="button"
          role="menuitem"
          tabIndex={0}
          className={`gb-radial-item${on ? ' gb-radial-item--hover' : ''}${item.danger ? ' gb-radial-item--danger' : ''}`}
          data-kind={item.kind}
          style={{ '--x': `${Math.round(Math.cos(a) * r)}px`, '--y': `${Math.round(Math.sin(a) * r)}px`, '--fx': `${from.x}px`, '--fy': `${from.y}px`, '--i': i, '--w': `${fit.label}px` } as CSSProperties}
          aria-haspopup={item.submenu ? 'menu' : undefined}
          onFocus={() => pointAt({ ring: which, i })}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            if (!item.submenu) pick(item)
          }}
        >
          <span className="gb-radial-icon">{item.icon ?? <span className="gb-radial-dot" />}</span>
          <span className="gb-radial-label">{item.label}</span>
        </button>
      )
    })

  const subFrom = sub !== null ? { x: Math.round(Math.cos(mid(inner, sub)) * inner.r2), y: Math.round(Math.sin(mid(inner, sub)) * inner.r2) } : undefined

  return createPortal(
    <div
      className={closing ? 'gb-radial gb-radial--closing' : 'gb-radial'}
      style={{ left: cx, top: cy, scale: fit < 1 ? String(fit) : undefined }}
      role="menu"
      aria-label="Canvas menu"
      onContextMenu={(e) => e.preventDefault()}
    >
      {outer && slices(outer, subItems, 'out')}
      {slices(inner, menu.items, 'in')}
      <span className="gb-radial-hub" aria-hidden>
        {hoverItem?.label ?? ''}
      </span>
      {labels(inner, innerFit, menu.items, 'in')}
      {outer && labels(outer, outerFit, subItems, 'out', subFrom)}
    </div>,
    popupLayer()
  )
}
