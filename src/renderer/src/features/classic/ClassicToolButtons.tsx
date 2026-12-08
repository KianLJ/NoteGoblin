import { useEffect, useRef, useState, type ReactNode } from 'react'
import { TOOL_META, type ToolKind } from '@shared/canvasTools'
import { TOOL_ICONS } from '../canvas/toolIcons'

/** The canvas tools the classic screens have no sidebar tab for, opened from header buttons instead. */
export type ClassicToolKind = Extract<ToolKind, 'quests' | 'reputation' | 'worldmap' | 'sessionlog' | 'timer' | 'browser'>

const openers = new Set<(kind: ClassicToolKind) => void>()

/** Opens one of these tools from elsewhere (a quest notice's "Open quests", the world map's links). */
export function openClassicTool(kind: string): void {
  openers.forEach((open) => open(kind as ClassicToolKind))
}

/**
 * Header buttons, one per tool given, each dropping its tool down under the
 * header at the size it has on the canvas. A tool stays mounted once opened
 * (hidden while closed) so a page in the browser or a map's view survives
 * closing it.
 */
export function ClassicToolButtons({ tools }: { tools: Partial<Record<ClassicToolKind, ReactNode>> }): JSX.Element {
  const kinds = (Object.keys(tools) as ClassicToolKind[]).filter((k) => tools[k] !== undefined)
  const [open, setOpen] = useState<ClassicToolKind | null>(null)
  const [mounted, setMounted] = useState<Set<ClassicToolKind>>(new Set())
  const ref = useRef<HTMLDivElement>(null)

  function show(kind: ClassicToolKind | null): void {
    setOpen(kind)
    if (kind) setMounted((m) => (m.has(kind) ? m : new Set(m).add(kind)))
  }

  useEffect(() => {
    const opener = (kind: ClassicToolKind): void => {
      if (kinds.includes(kind)) show(kind)
    }
    openers.add(opener)
    return () => {
      openers.delete(opener)
    }
  })

  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent): void {
      const target = e.target as Element
      // Same as HeaderPopover: menus a panel opens live in the popup layer, outside this box.
      if (ref.current?.contains(target) || target.closest?.('#gb-popup-layer, .gb-modal-backdrop')) return
      setOpen(null)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  return (
    <div ref={ref} style={{ display: 'contents' }}>
      {kinds.map((kind) => (
        <button
          key={kind}
          type="button"
          className="gb-topbtn"
          title={TOOL_META[kind].title}
          aria-label={TOOL_META[kind].title}
          aria-pressed={open === kind}
          onClick={() => show(open === kind ? null : kind)}
        >
          {TOOL_ICONS[kind]}
        </button>
      ))}
      {kinds
        .filter((kind) => mounted.has(kind))
        .map((kind) => (
          <div
            key={kind}
            className="gb-card gb-header-pop"
            style={{
              position: 'fixed',
              top: 45,
              right: 12,
              width: `min(${TOOL_META[kind].w}px, calc(100vw - 24px))`,
              height: `min(${TOOL_META[kind].h}px, calc(100vh - 57px))`,
              zIndex: 20,
              display: open === kind ? 'flex' : 'none',
              flexDirection: 'column',
              overflow: 'hidden'
            }}
          >
            {/* A container like a canvas box, for tools sized by its width (the timer's big clock). */}
            <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', containerType: 'inline-size' }}>{tools[kind]}</div>
          </div>
        ))}
    </div>
  )
}
