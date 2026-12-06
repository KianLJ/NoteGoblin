import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { getStoredFontScale } from '../../theme'
import { popupLayer } from '../../ui/popupLayer'
import { useAllMonsters } from '../../data/useAllMonsters'
import type { MarkdownLiveEditorHandle } from '../campaigns/MarkdownLiveEditor'
import { ProposalCard, type GoblinHooks } from './GoblinExtras'
import { lookUp } from './goblinContext'
import { KIND_LABEL, locate, readFindings, scanContext, type GoblinFinding } from './scanFindings'
import './goblin.css'

/** What a note needs to let the goblin read it: who's asking, and (for the DM) where its proposals land. */
export interface GoblinNoteOptions {
  role: 'dm' | 'player'
  hooks: GoblinHooks
  partyLevels: number[]
}

type ScanState = { kind: 'idle' } | { kind: 'busy' } | { kind: 'error'; message: string } | { kind: 'done'; findings: GoblinFinding[]; unplaced: string[] }

/**
 * The goblin's read of a note: `scan` sends it off (one of the day's questions), the finds come back as underlines in
 * the editor, and clicking one (or a find it couldn't place, from the bar) opens its card.
 */
export function useNoteScan(opts: {
  editor: RefObject<MarkdownLiveEditorHandle>
  goblin?: GoblinNoteOptions
  title: string
  scene?: string
  otherTitles: string[]
}): {
  scan: () => Promise<void>
  busy: boolean
  bar: JSX.Element | null
  popover: JSX.Element | null
  onMark: (id: string, rect: DOMRect) => void
} {
  const { monsters } = useAllMonsters()
  const [state, setState] = useState<ScanState>({ kind: 'idle' })
  const [open, setOpen] = useState<{ id: string; rect: DOMRect } | null>(null)
  const role = opts.goblin?.role ?? 'dm'

  async function scan(): Promise<void> {
    const editor = opts.editor.current
    if (!editor || state.kind === 'busy') return
    setOpen(null)
    editor.setGoblinMarks([])
    setState({ kind: 'busy' })
    const body = editor.getText()
    const context = scanContext({
      title: opts.title,
      body,
      role,
      scene: opts.scene,
      otherTitles: opts.otherTitles,
      lookup: role === 'dm' ? lookUp(body, monsters, opts.goblin?.partyLevels ?? []).context : undefined
    })
    const result = await window.goblin.relay.askGoblin({ mode: 'scan', role, turns: [{ role: 'user', text: 'Goblin, scan this note.' }], context })
    if (!result.ok) {
      setState({ kind: 'error', message: result.error })
      return
    }
    const findings = readFindings(result.data.proposals, role)
    // The note may have changed while the goblin read it: place the finds in the text as it is now.
    const now = opts.editor.current?.getText() ?? body
    const placed = findings.flatMap((f) => {
      const at = locate(now, f.quote)
      return at ? [{ id: f.id, ...at }] : []
    })
    opts.editor.current?.setGoblinMarks(placed)
    setState({ kind: 'done', findings, unplaced: findings.filter((f) => !placed.some((p) => p.id === f.id)).map((f) => f.id) })
  }

  function forget(id: string): void {
    opts.editor.current?.dropGoblinMark(id)
    setOpen(null)
    setState((s) => (s.kind === 'done' ? { ...s, findings: s.findings.filter((f) => f.id !== id), unplaced: s.unplaced.filter((u) => u !== id) } : s))
  }

  function clear(): void {
    opts.editor.current?.setGoblinMarks([])
    setOpen(null)
    setState({ kind: 'idle' })
  }

  const findings = state.kind === 'done' ? state.findings : []
  const finding = open ? findings.find((f) => f.id === open.id) : undefined

  let bar: JSX.Element | null = null
  if (state.kind === 'busy') {
    bar = (
      <div className="gb-scan-bar" role="status">
        <span className="gb-scan-bar-text">The goblin is sniffing through your note…</span>
      </div>
    )
  } else if (state.kind === 'error') {
    bar = (
      <div className="gb-scan-bar gb-scan-bar--error" role="alert">
        <span className="gb-scan-bar-text">{state.message}</span>
        <button type="button" className="gb-scan-bar-clear" onClick={clear}>
          OK
        </button>
      </div>
    )
  } else if (state.kind === 'done') {
    bar = (
      <div className="gb-scan-bar" role="status">
        <span className="gb-scan-bar-text">
          {findings.length === 0
            ? 'Goblin sniffed it all over. Nothing to flag, boss.'
            : `Goblin found ${findings.length} thing${findings.length === 1 ? '' : 's'}${findings.length > state.unplaced.length ? ': click the underlines' : ''}.`}
        </span>
        {state.unplaced.map((id) => {
          const f = findings.find((x) => x.id === id)
          return f ? (
            <button key={id} type="button" className="gb-scan-chip" title={f.quote} onClick={(e) => setOpen({ id, rect: e.currentTarget.getBoundingClientRect() })}>
              {KIND_LABEL[f.kind]}
            </button>
          ) : null
        })}
        <button type="button" className="gb-scan-bar-clear" onClick={clear}>
          Clear
        </button>
      </div>
    )
  }

  const popover =
    finding && open ? (
      <FindingCard
        finding={finding}
        rect={open.rect}
        goblin={opts.goblin}
        monsters={monsters}
        placed={state.kind === 'done' && !state.unplaced.includes(finding.id)}
        onApply={(text) => {
          if (opts.editor.current?.applyGoblinMark(finding.id, text)) forget(finding.id)
          else return 'Those words aren’t there any more.'
          return null
        }}
        onDismiss={() => forget(finding.id)}
        onClose={() => setOpen(null)}
      />
    ) : null

  return { scan, busy: state.kind === 'busy', bar, popover, onMark: (id, rect) => setOpen({ id, rect }) }
}

const CARD_WIDTH = 300

/** One find's card, by its underline: the tip, and its fix or proposal to approve. */
function FindingCard({
  finding,
  rect,
  goblin,
  monsters,
  placed,
  onApply,
  onDismiss,
  onClose
}: {
  finding: GoblinFinding
  rect: DOMRect
  goblin?: GoblinNoteOptions
  monsters: ReturnType<typeof useAllMonsters>['monsters']
  placed: boolean
  onApply: (text: string) => string | null
  onDismiss: () => void
  onClose: () => void
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    function onDown(e: PointerEvent): void {
      const t = e.target as Element | null
      if (ref.current?.contains(t) || t?.closest('[data-goblin-mark], .gb-scan-chip')) return
      onClose()
    }
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  // In the font-scale box's own pixels, like the app's other popups; above the words if there's no room below.
  const scale = getStoredFontScale()
  const left = Math.min(Math.max(8, rect.left / scale), window.innerWidth / scale - CARD_WIDTH - 8)
  const below = rect.bottom / scale + 280 < window.innerHeight / scale
  const style = below ? { left, top: rect.bottom / scale + 6 } : { left, top: rect.top / scale - 6, transform: 'translateY(-100%)' }

  return createPortal(
    <div ref={ref} className="gb-card gb-scan-pop" style={{ ...style, width: CARD_WIDTH }} role="dialog" aria-label="The goblin’s find">
      <span className="gb-gob-proposal-kind">{KIND_LABEL[finding.kind]}</span>
      {!placed && <q className="gb-scan-quote">{finding.quote}</q>}
      <p className="gb-scan-tip">{finding.tip}</p>
      {finding.replacement && placed && (
        <p className="gb-scan-fix">
          Change to <strong>{finding.replacement}</strong>
        </p>
      )}
      {finding.proposal && goblin && <ProposalCard proposal={finding.proposal} hooks={goblin.hooks} monsters={monsters} partyLevels={goblin.partyLevels} />}
      {error && <p className="gb-gob-proposal-error">{error}</p>}
      <div className="gb-scan-actions">
        {finding.replacement && placed && (
          <button type="button" className="gb-gob-card-open" onClick={() => setError(onApply(finding.replacement!))}>
            Apply
          </button>
        )}
        <button type="button" className="gb-scan-dismiss" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    </div>,
    popupLayer()
  )
}
