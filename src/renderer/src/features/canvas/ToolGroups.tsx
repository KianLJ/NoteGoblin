import { playUi } from '../audio/uiSounds'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { TOOL_META, type ToolGroup, type ToolKind } from '@shared/canvasTools'
import { useFriends } from '../friends/useFriends'

/** Which tool's icon stands for each group on its button. */
const GROUP_ICON: Record<ToolGroup['id'], ToolKind> = {
  campaign: 'worldmap',
  table: 'initiative',
  sound: 'music',
  lookup: 'codex',
  social: 'friends'
}

interface ToolGroupsProps {
  groups: ToolGroup[]
  icons: Record<ToolKind, ReactNode>
  isOpen: (kind: ToolKind) => boolean
  onOpen: (kind: ToolKind) => void
  onClose: (kind: ToolKind) => void
  /** The phone's bar: icons only, and the menu spans the screen above the bar. */
  compact?: boolean
}

/**
 * The bottom bar's tools, in a few named groups (TOOL_GROUPS). A group's button pops up its tools: click one to open
 * it (or bring it into view), × to close an open one. Once a menu is up, moving to the next group's button switches
 * to its menu, like a menu bar; arrow keys move through them and Escape shuts the menu.
 */
export function ToolGroups({ groups, icons, isOpen, onOpen, onClose, compact = false }: ToolGroupsProps): JSX.Element {
  const [openId, setOpenId] = useState<ToolGroup['id'] | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const { friends, incomingRequests } = useFriends()
  const online = friends.filter((f) => f.online).length

  useEffect(() => {
    if (!openId) return
    const away = (e: PointerEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpenId(null)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [openId])

  const hint = (kind: ToolKind): string | null => {
    if (kind !== 'friends') return null
    if (incomingRequests.length) return `${incomingRequests.length} request${incomingRequests.length === 1 ? '' : 's'}`
    return online ? `${online} online` : null
  }

  function focusGroup(index: number): void {
    const next = groups[(index + groups.length) % groups.length]
    setOpenId(next.id)
    rootRef.current?.querySelector<HTMLButtonElement>(`[data-group="${next.id}"]`)?.focus()
  }

  function onKey(e: React.KeyboardEvent, index: number): void {
    if (e.key === 'Escape') {
      setOpenId(null)
      rootRef.current?.querySelector<HTMLButtonElement>(`[data-group="${groups[index].id}"]`)?.focus()
    } else if (e.key === 'ArrowRight') focusGroup(index + 1)
    else if (e.key === 'ArrowLeft') focusGroup(index - 1)
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      const rows = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>('.gb-tg-row') ?? [])]
      if (!openId) {
        setOpenId(groups[index].id)
        return
      }
      const at = rows.indexOf(document.activeElement as HTMLButtonElement)
      const step = e.key === 'ArrowDown' ? 1 : -1
      rows[at === -1 ? (step === 1 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length]?.focus()
    }
  }

  return (
    <div ref={rootRef} className={compact ? 'gb-tg gb-tg--compact' : 'gb-tg'} role="group" aria-label="Tools">
      {groups.map((group, index) => {
        const opened = group.tools.filter(isOpen).length
        const badge = group.tools.includes('friends') ? incomingRequests.length : 0
        const shown = openId === group.id
        return (
          <div key={group.id} className="gb-tg-group" onKeyDown={(e) => onKey(e, index)}>
            <button
              type="button"
              data-group={group.id}
              className={shown ? 'gb-tg-btn gb-tg-btn--on' : 'gb-tg-btn'}
              data-kind={GROUP_ICON[group.id]}
              aria-haspopup="menu"
              aria-expanded={shown}
              aria-label={compact ? group.label : undefined}
              onClick={() => {
                if (!shown) playUi('menu')
                setOpenId(shown ? null : group.id)
              }}
              onPointerEnter={() => openId && openId !== group.id && setOpenId(group.id)}
            >
              <span className="gb-tg-icon">{icons[GROUP_ICON[group.id]]}</span>
              {!compact && <span className="gb-tg-label">{group.label}</span>}
              {opened > 0 && (
                <span className="gb-tg-dots" aria-label={`${opened} open`}>
                  {Array.from({ length: Math.min(opened, 3) }, (_, i) => (
                    <i key={i} />
                  ))}
                </span>
              )}
              {badge > 0 && <span className="gb-tg-badge">{badge}</span>}
            </button>
            {shown && (
              <div className="gb-tg-menu" role="menu" aria-label={group.label}>
                <div className="gb-tg-menu-title">{group.label}</div>
                {group.tools.map((kind) => {
                  const open = isOpen(kind)
                  const extra = hint(kind)
                  return (
                    <div key={kind} className={open ? 'gb-tg-item gb-tg-item--open' : 'gb-tg-item'} data-kind={kind}>
                      <button
                        type="button"
                        role="menuitem"
                        className="gb-tg-row"
                        onClick={() => {
                          onOpen(kind)
                          setOpenId(null)
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault()
                          if (open) onClose(kind)
                        }}
                      >
                        <span className="gb-tg-row-icon">{icons[kind]}</span>
                        <span className="gb-tg-row-name">{TOOL_META[kind].title}</span>
                        {extra && <span className="gb-tg-row-hint">{extra}</span>}
                        {open && !extra && <span className="gb-tg-row-hint">Open</span>}
                      </button>
                      {open && (
                        <button type="button" className="gb-tg-close" aria-label={`Close ${TOOL_META[kind].title}`} title="Close" onClick={() => onClose(kind)}>
                          <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
                            <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                          </svg>
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
