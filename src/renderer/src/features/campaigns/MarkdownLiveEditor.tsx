import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { layerView, popupLayer } from '../../ui/popupLayer'
import { noteEditorMenu, pasteSpreadsheet, toggleWrap } from './noteEditorMenu'
import { TableWidget } from './tableWidget'
import { parseTable } from '../../markdownTable'
import { ContextMenu, type ContextMenuItem, type ContextMenuState } from '../../ui/ContextMenu'
import { fenceFor, hiddenBlockLabel, hiddenBlocks, type HiddenBlock } from '@shared/sessionDeck'
import { Compartment, EditorState, StateField, type Extension, type Range, type Text } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType, keymap } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { syntaxTree } from '@codemirror/language'
import { markdown } from '@codemirror/lang-markdown'
import { GFM } from '@lezer/markdown'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource
} from '@codemirror/autocomplete'
import { WIKILINK_PATTERN, wikilinkIsDouble, wikilinkTarget } from '../../wikilink'
import { resolveImageSrc } from '../../imageSrc'
import { renderNoteMarkdown } from '../../markdown'
import { formatCr } from '../../data/bestiary'
import { loadAllMonsters, saveMonster } from '../../data/packMonsters'
import { statblockToFencedBlock } from '../../statblock'
import { SFX_LIBRARY, findSfxCue, parseOneShotCodeSpan } from '../../data/sfxLibrary'
import { parseDiceCodeSpan, type DieSides } from '@shared/dice'
import type { Note } from '@shared/ipc'
import { DICE_ICON_SVG, SPEAKER_ICON_SVG } from '../../ui/iconMarkup'
import { goblinMarkRange, goblinMarks, removeGoblinMark, setGoblinMarks, type GoblinMarkRange } from './goblinMarks'

export interface TablePlayer {
  userId: string
  displayName: string
}

export interface MarkdownLiveEditorHandle {
  insertText: (text: string) => void
  focus: () => void
  hasFocus: () => boolean
  /** Replaces the whole document — for adopting an external update (e.g. someone else's edit arriving over a session), never called while the user is actively typing here. */
  setContent: (value: string) => void
  /** The note's text as it is in the editor now. */
  getText: () => string
  /** Underlines the goblin's finds (an empty list clears them). */
  setGoblinMarks: (marks: GoblinMarkRange[]) => void
  /** Puts `text` where a find's underline is and drops the underline. False if its words are gone. */
  applyGoblinMark: (id: string, text: string) => boolean
  dropGoblinMark: (id: string) => void
}

interface MarkdownLiveEditorProps {
  defaultValue: string
  /** For rewriting a relative (real vault file) image src to vault-asset:// — see resolveImageSrc. */
  campaignId: string
  /** Read via a ref rather than passed by value so a rebuild (triggered by typing/selection, not by this changing) always sees the latest set without needing its own dispatch pipeline. */
  knownTitlesRef: { current: Set<string> }
  /** Same ref pattern — feeds the note-link autocomplete popup with the current title list without a dispatch pipeline. */
  notesRef: { current: Note[] }
  onChange: (value: string) => void
  onWikilinkClick: (target: string) => void
  /** Right-click on a resolved wikilink — omit to leave right-click doing nothing special. */
  onWikilinkContextMenu?: (target: string, x: number, y: number) => void
  /** Clicked an inline `` `dice: 2d6 + 3` `` roll widget (see DiceRollWidget below) — same shape Preview mode's click handler parses out of the button's data attribute, just already-parsed here since the widget is built from the same data. */
  onDiceRoll?: (dice: { sides: DieSides; count: number; modifier: number }) => void
  /** Clicked an inline `` `oneshot: <cueId>` `` Sound Board widget (see OneShotWidget below) — same shape Preview mode's click handler reads off the button's data attribute. */
  onOneShotPlay?: (cueId: string) => void
  /** The campaign's players, for a hidden block's "who else sees it" (right-click) and its label. */
  players?: TablePlayer[]
  /** Who's reading: a hidden part just for them is labelled so (in the scene's own words, if it has them). */
  viewer?: { userId: string; label?: string }
  /** The note's own things to insert from the right-click menu (an image, a link to a note, a statblock). */
  insertMenu?: ContextMenuItem[]
  /** Blocks actual document edits at the CodeMirror level (no cursor, no typing, paste rejected) — not a CSS overlay, which only stops mouse-driven interaction and leaves keyboard input (e.g. Tab-focusing in) still able to "type" locally even though nothing would ever save. Reconfigurable live via a Compartment since editorUserIds can change while a note's already open. */
  readOnly?: boolean
  /** Clicked one of the goblin's underlines: its id, and where it is on screen. */
  onGoblinMark?: (id: string, rect: DOMRect) => void
}

const MAX_LINK_SUGGESTIONS = 20

/**
 * Fires once you're typing inside an unclosed `[…` on the current line
 * (`[` auto-closes to `[]` with the cursor placed between via
 * `closeBrackets()`, so this activates immediately). Lists notes whose
 * title contains what's typed so far; picking one finishes the link and
 * consumes the auto-inserted `]` that's already sitting right after the
 * cursor, so you don't end up with `[Title]]`.
 */
function noteLinkCompletionSource(notesRef: { current: Note[] }): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(/\[[^[\]\n]*/)
    if (!match) return null
    const query = match.text.slice(1).toLowerCase()
    const seen = new Set<string>()
    const options = notesRef.current
      .map((n) => n.title || 'Untitled')
      .filter((title) => {
        if (seen.has(title.toLowerCase())) return false
        seen.add(title.toLowerCase())
        return title.toLowerCase().includes(query)
      })
      .slice(0, MAX_LINK_SUGGESTIONS)
      .map((title) => ({
        label: title,
        apply(view: EditorView, _completion: unknown, from: number, to: number) {
          const hasClosingBracket = view.state.sliceDoc(to, to + 1) === ']'
          const end = hasClosingBracket ? to + 1 : to
          view.dispatch({
            changes: { from, to: end, insert: `${title}]` },
            selection: { anchor: from + title.length + 1 }
          })
        }
      }))
    if (options.length === 0) return null
    return { from: match.from + 1, options, filter: false }
  }
}

const MAX_ONESHOT_SUGGESTIONS = 20
const MAX_STATBLOCK_SUGGESTIONS = 20

/**
 * Fires the instant you type `OneShot: ` anywhere on the current line —
 * unlike noteLinkCompletionSource's `[` trigger (which auto-closes), this is
 * a plain literal phrase, so it matches the whole "OneShot: query" span
 * (case-insensitively) rather than just what's inside a delimiter. Picking a
 * cue replaces that whole span with the inline `` `oneshot: <cueId>` `` code
 * span markdown.ts's `codespan` renderer and OneShotWidget below both know
 * how to render as a play button.
 */
function oneShotCompletionSource(): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(/oneshot:\s*[^\n]*/i)
    if (!match) return null
    const query = match.text.slice(match.text.indexOf(':') + 1).trim().toLowerCase()
    const options: { label: string; cueId: string; categoryLabel: string }[] = []
    for (const category of SFX_LIBRARY) {
      for (const cue of category.cues) {
        if (cue.label.toLowerCase().includes(query)) options.push({ label: cue.label, cueId: cue.id, categoryLabel: category.label })
      }
    }
    if (options.length === 0) return null
    return {
      from: match.from,
      filter: false,
      options: options.slice(0, MAX_ONESHOT_SUGGESTIONS).map(({ label, cueId, categoryLabel }) => ({
        label,
        detail: categoryLabel,
        apply(view: EditorView, _completion: unknown, from: number, to: number) {
          const insert = `\`oneshot: ${cueId}\``
          view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length } })
        }
      }))
    }
  }
}

/**
 * Fires the instant you type `Statblock: ` anywhere on the current line —
 * same "plain literal phrase" trigger as oneShotCompletionSource above,
 * searching the full SRD roster plus this device's own custom monsters (see
 * customBestiary.ts). Picking one inserts the same fenced ```statblock```
 * block "Import from Codex" does (see NoteEditor.tsx's handleBestiaryPick),
 * just without leaving the keyboard to open that picker.
 */
function statblockCompletionSource(): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(/statblock:\s*[^\n]*/i)
    if (!match) return null
    const query = match.text.slice(match.text.indexOf(':') + 1).trim().toLowerCase()
    const seen = new Set<string>()
    const monsters = loadAllMonsters().filter((m) => {
      if (seen.has(m.index)) return false
      seen.add(m.index)
      return m.name.toLowerCase().includes(query)
    })
    if (monsters.length === 0) return null
    return {
      from: match.from,
      filter: false,
      options: monsters.slice(0, MAX_STATBLOCK_SUGGESTIONS).map((monster) => ({
        label: monster.name,
        detail: `CR ${formatCr(monster.crNumeric)}`,
        apply(view: EditorView, _completion: unknown, from: number, to: number) {
          const insert = `\n${statblockToFencedBlock(monster)}\n`
          view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length } })
        }
      }))
    }
  }
}

const WIKILINK_RE = new RegExp(WIKILINK_PATTERN, 'g')
const IMAGE_RE = /!\[([^\]]*)\]\(([^)\s]+)\)/g
const EMBED_IMAGE_RE = /!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g
const IMAGE_EXTENSION_RE = /\.(?:png|jpe?g|gif|svg|webp|bmp)$/i
/** Bare `data:` payload, valid image syntax or not — see the fallback pass below. */
const DATA_URI_RE = /data:[^\s)\]]{40,}/g

function selectionOverlaps(state: EditorState, from: number, to: number): boolean {
  return state.selection.ranges.some((r) => r.from <= to && r.to >= from)
}

/**
 * Shared by the Table and ```statblock cases below — block widgets must
 * start/end exactly on line boundaries, so this expands the syntax node's
 * range to the containing lines before deciding whether to reveal raw text
 * (selection overlap) or replace it with the rendered widget. Returns true
 * when the widget was actually applied, so the caller can (a) stop the tree
 * walk from descending into this node's children and (b) skip these same
 * lines in the per-line wikilink/image scan below — a nested decoration
 * inside an already-fully-replaced block range would collide with it
 * (CodeMirror doesn't allow overlapping replace decorations).
 */
function replaceBlockWithWidget(
  state: EditorState,
  doc: Text,
  ranges: Range<Decoration>[],
  nodeFrom: number,
  nodeTo: number,
  knownTitles: Set<string>,
  campaignId: string
): boolean {
  const from = doc.lineAt(nodeFrom).from
  const to = doc.lineAt(nodeTo).to
  if (selectionOverlaps(state, from, to)) return false
  const html = renderNoteMarkdown(doc.sliceString(from, to), knownTitles, campaignId)
  ranges.push(Decoration.replace({ widget: new BlockHtmlWidget(html), block: true }).range(from, to))
  return true
}

/** Renders `![alt](src)` as an actual `<img>` in place — unlike the text-level decorations above, an image has no "collapsed label" to show, so it's just replaced outright (raw syntax reappears when the selection is on that line, same reveal rule as everything else). */
class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string
  ) {
    super()
  }

  eq(other: ImageWidget): boolean {
    return other.src === this.src && other.alt === this.alt
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('span')
    wrap.className = 'cm-live-image'
    const img = document.createElement('img')
    img.src = this.src
    img.alt = this.alt
    wrap.appendChild(img)
    return wrap
  }

  ignoreEvent(): boolean {
    return false
  }
}

/** Renders an inline `` `dice: 2d6 + 3` `` code span as a clickable roll button, matching markdown.ts's Preview-mode `codespan` renderer exactly (same label, same emoji) so Write and Preview never look different for this. Clicking is handled by the `mousedown` handler below via `onDiceRoll` — the widget itself just displays; it doesn't roll on its own. */
class DiceRollWidget extends WidgetType {
  constructor(
    readonly dice: { sides: DieSides; count: number; modifier: number },
    readonly label: string
  ) {
    super()
  }

  eq(other: DiceRollWidget): boolean {
    return other.label === this.label
  }

  toDOM(): HTMLElement {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'gb-dice-roll'
    btn.dataset.diceRoll = JSON.stringify(this.dice)
    btn.title = 'Click to roll'
    btn.innerHTML = DICE_ICON_SVG
    btn.append(this.label)
    return btn
  }

  ignoreEvent(): boolean {
    return false
  }
}

/** Renders an inline `` `oneshot: <cueId>` `` code span as a clickable Sound Board play button, matching markdown.ts's Preview-mode `codespan` renderer exactly (same label, same icon) so Write and Preview never look different for this. Clicking is handled by the `mousedown` handler below via `onOneShotPlay` — the widget itself just displays. */
class OneShotWidget extends WidgetType {
  constructor(
    readonly cueId: string,
    readonly label: string
  ) {
    super()
  }

  eq(other: OneShotWidget): boolean {
    return other.cueId === this.cueId && other.label === this.label
  }

  toDOM(): HTMLElement {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'gb-oneshot-play'
    btn.dataset.oneshotCue = this.cueId
    btn.title = 'Click to play'
    btn.innerHTML = SPEAKER_ICON_SVG
    btn.append(this.label)
    return btn
  }

  ignoreEvent(): boolean {
    return false
  }
}

/** Renders a ```statblock fenced block or a GFM table as the same rendered HTML the Preview pane shows (via renderNoteMarkdown, so statblock cards/tables — and any wikilinks inside a table cell — stay in perfect sync with Preview) instead of raw source, while the cursor/selection is elsewhere on it. Raw syntax reappears on click, same reveal rule as everything else in this file. */
class BlockHtmlWidget extends WidgetType {
  constructor(readonly html: string) {
    super()
  }

  eq(other: BlockHtmlWidget): boolean {
    return other.html === this.html
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'gb-markdown cm-live-block'
    wrap.innerHTML = this.html
    return wrap
  }

  ignoreEvent(): boolean {
    return false
  }
}

/**
 * Obsidian-style "Live Preview": formatting (headers, bold, italic,
 * [[wikilinks]] and [single-bracket] links) renders inline while the
 * document stays a single plain markdown string underneath — the marker
 * characters (`#`, `**`, brackets) are hidden via zero-width replace
 * decorations UNLESS the current selection overlaps that range, in which
 * case the raw syntax shows so you can edit it directly. Rebuilt from the
 * syntax tree (for headers/emphasis) plus a manual wikilink scan (not part
 * of standard markdown, lezer's parser doesn't know about it — see
 * wikilink.ts) on every doc/selection change.
 */
function buildDecorations(state: EditorState, knownTitles: Set<string>, campaignId: string, onMenu: { current: (menu: ContextMenuState | null) => void }): DecorationSet {
  const doc = state.doc
  const tree = syntaxTree(state)
  const ranges: Range<Decoration>[] = []
  // Line ranges fully consumed by a Table/statblock widget — excluded from
  // the per-line wikilink/image scan below (see replaceBlockWithWidget).
  const hiddenBlockRanges: Array<[number, number]> = []

  tree.iterate({
    enter(node) {
      const headingMatch = /^ATXHeading([1-6])$/.exec(node.name)
      if (headingMatch) {
        const level = headingMatch[1]
        const line = doc.lineAt(node.from)
        ranges.push(Decoration.line({ class: `cm-live-h${level}` }).range(line.from))
        if (!selectionOverlaps(state, line.from, line.to)) {
          const markNode = node.node.getChild('HeaderMark')
          if (markNode) {
            let end = markNode.to
            if (doc.sliceString(end, end + 1) === ' ') end += 1
            if (markNode.from < end) ranges.push(Decoration.replace({}).range(markNode.from, end))
          }
        }
        return
      }
      if (node.name === 'StrongEmphasis' || node.name === 'Emphasis') {
        const cls = node.name === 'StrongEmphasis' ? 'cm-live-bold' : 'cm-live-italic'
        ranges.push(Decoration.mark({ class: cls }).range(node.from, node.to))
        if (!selectionOverlaps(state, node.from, node.to)) {
          for (const mark of node.node.getChildren('EmphasisMark')) {
            ranges.push(Decoration.replace({}).range(mark.from, mark.to))
          }
        }
        return
      }
      // A ```statblock fenced block or a GFM table — same widget, same
      // reveal-on-selection rule as images above, rendered via the exact
      // same renderNoteMarkdown Preview uses so it never drifts out of sync.
      if (node.name === 'Table') {
        const from = doc.lineAt(node.from).from
        const to = doc.lineAt(node.to).to
        // A table you edit in place (tableWidget.ts) — never back to raw text, wherever the cursor is.
        const text = doc.sliceString(from, to)
        if (parseTable(text)) {
          const html = renderNoteMarkdown(text, knownTitles, campaignId)
          ranges.push(Decoration.replace({ widget: new TableWidget(text, html, state.facet(EditorView.editable), onMenu), block: true }).range(from, to))
          hiddenBlockRanges.push([from, to])
          return false
        }
        const applied = replaceBlockWithWidget(state, doc, ranges, node.from, node.to, knownTitles, campaignId)
        if (applied) {
          hiddenBlockRanges.push([from, to])
          return false
        }
        return
      }
      if (node.name === 'FencedCode') {
        const infoNode = node.node.getChild('CodeInfo')
        const lang = infoNode ? doc.sliceString(infoNode.from, infoNode.to).trim().toLowerCase() : ''
        if (lang === 'statblock') {
          const from = doc.lineAt(node.from).from
          const to = doc.lineAt(node.to).to
          const applied = replaceBlockWithWidget(state, doc, ranges, node.from, node.to, knownTitles, campaignId)
          if (applied) {
            hiddenBlockRanges.push([from, to])
            return false
          }
        }
        return
      }
      // An inline `` `dice: 2d6 + 3` `` code span — same reveal-on-selection
      // rule as everything else, rendered via the exact same
      // parseDiceCodeSpan Preview mode's `codespan` renderer uses (see
      // markdown.ts) so Write and Preview never disagree about what counts
      // as a valid roll.
      if (node.name === 'InlineCode') {
        const marks = node.node.getChildren('CodeMark')
        if (marks.length === 2) {
          const text = doc.sliceString(marks[0].to, marks[1].from)
          const dice = parseDiceCodeSpan(text)
          if (dice && !selectionOverlaps(state, node.from, node.to)) {
            const label = text.trim().replace(/^dice:\s*/i, '')
            ranges.push(Decoration.replace({ widget: new DiceRollWidget(dice, label) }).range(node.from, node.to))
          } else {
            const cueId = parseOneShotCodeSpan(text)
            if (cueId && !selectionOverlaps(state, node.from, node.to)) {
              ranges.push(Decoration.replace({ widget: new OneShotWidget(cueId, findSfxCue(cueId)!.label) }).range(node.from, node.to))
            }
          }
        }
        return false
      }
    }
  })

  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i)
    if (hiddenBlockRanges.some(([from, to]) => line.from >= from && line.to <= to)) continue
    // Obsidian's embed syntax — `![[image.png]]` — scanned first so its span
    // can be excluded from the wikilink scan below, which would otherwise
    // match the `[[image.png]]` half on its own (a wikilink match doesn't
    // care what precedes it) and render a broken link to a note literally
    // titled "image.png" instead of the image.
    const embedImageSpans: Array<[number, number]> = []
    EMBED_IMAGE_RE.lastIndex = 0
    let embedMatch: RegExpExecArray | null
    while ((embedMatch = EMBED_IMAGE_RE.exec(line.text))) {
      const target = embedMatch[1].trim()
      if (!IMAGE_EXTENSION_RE.test(target)) continue
      const from = line.from + embedMatch.index
      const to = from + embedMatch[0].length
      embedImageSpans.push([from, to])
      if (selectionOverlaps(state, from, to)) continue
      ranges.push(Decoration.replace({ widget: new ImageWidget(resolveImageSrc(campaignId, target), target) }).range(from, to))
    }

    WIKILINK_RE.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = WIKILINK_RE.exec(line.text))) {
      const from = line.from + match.index
      const to = from + match[0].length
      if (embedImageSpans.some(([s, e]) => from < e && to > s)) continue
      if (selectionOverlaps(state, from, to)) continue
      const target = wikilinkTarget(match)
      const isDouble = wikilinkIsDouble(match)
      const bracketLen = isDouble ? 2 : 1
      const rawTarget = isDouble ? match[1] : match[3]
      const rawAliasPresent = (isDouble ? match[2] : match[4]) !== undefined
      const labelStart = from + bracketLen + (rawAliasPresent ? rawTarget.length + 1 : 0)
      const labelEnd = to - bracketLen
      const resolved = knownTitles.has(target.toLowerCase())
      if (from < labelStart) ranges.push(Decoration.replace({}).range(from, labelStart))
      ranges.push(
        Decoration.mark({
          class: resolved ? 'cm-live-wikilink' : 'cm-live-wikilink cm-live-wikilink--broken',
          attributes: { 'data-wikilink': target }
        }).range(labelStart, labelEnd)
      )
      if (labelEnd < to) ranges.push(Decoration.replace({}).range(labelEnd, to))
    }

    IMAGE_RE.lastIndex = 0
    let imageMatch: RegExpExecArray | null
    const imageSpansOnLine: Array<[number, number]> = []
    while ((imageMatch = IMAGE_RE.exec(line.text))) {
      const from = line.from + imageMatch.index
      const to = from + imageMatch[0].length
      imageSpansOnLine.push([from, to])
      const alt = imageMatch[1]
      const src = imageMatch[2]
      // "![alt]" — the visible part even while editing this line.
      const altTextEnd = from + 2 + alt.length + 1
      // The `(src)` portion is always hidden, focused or not: it's a data:
      // URI that can run to hundreds of KB of base64, not something anyone
      // hand-edits, and showing it inline was flooding the line with text.
      if (altTextEnd < to) ranges.push(Decoration.replace({}).range(altTextEnd, to))
      if (selectionOverlaps(state, from, to)) {
        // Focused: leave "![alt]" as plain editable text so the alt text
        // itself can still be changed.
        continue
      }
      ranges.push(Decoration.replace({ widget: new ImageWidget(resolveImageSrc(campaignId, src), alt) }).range(from, altTextEnd))
    }

    // Fallback for a broken image tag — e.g. one of the brackets around
    // "![alt]" got deleted mid-edit, so IMAGE_RE above no longer matches.
    // Still hide any bare data: URI payload on the line even without valid
    // syntax around it; otherwise the full base64 payload (which can run to
    // hundreds of KB) gets dumped onto the screen as an unreadable wall of
    // text until the syntax is fixed.
    DATA_URI_RE.lastIndex = 0
    let dataMatch: RegExpExecArray | null
    while ((dataMatch = DATA_URI_RE.exec(line.text))) {
      const from = line.from + dataMatch.index
      const to = from + dataMatch[0].length
      if (imageSpansOnLine.some(([s, e]) => from < e && to > s)) continue
      ranges.push(Decoration.replace({}).range(from, to))
    }
  }

  return Decoration.set(ranges, true)
}

function livePreviewExtension(
  knownTitlesRef: { current: Set<string> },
  campaignId: string,
  onMenu: { current: (menu: ContextMenuState | null) => void },
  onWikilinkClick: (target: string) => void,
  onWikilinkContextMenu?: (target: string, x: number, y: number) => void,
  onDiceRoll?: (dice: { sides: DieSides; count: number; modifier: number }) => void,
  onOneShotPlay?: (cueId: string) => void
): Extension[] {
  // A StateField, not a ViewPlugin — CodeMirror only allows block-level
  // decorations (the Table/statblock widgets from replaceBlockWithWidget)
  // to come from a state field; a plugin-provided decoration set throws
  // "Block decorations may not be specified via plugins" the instant one
  // shows up, which took the whole editor down (both edit and read mode,
  // since the crash happened on every keystroke touching the live preview).
  const field = StateField.define<DecorationSet>({
    create(state) {
      return buildDecorations(state, knownTitlesRef.current, campaignId, onMenu)
    },
    update(_value, tr) {
      return buildDecorations(tr.state, knownTitlesRef.current, campaignId, onMenu)
    },
    provide: (f) => EditorView.decorations.from(f)
  })
  const clickHandler = EditorView.domEventHandlers({
    mousedown(event, view) {
      const diceBtn = (event.target as HTMLElement).closest<HTMLElement>('[data-dice-roll]')
      if (diceBtn) {
        event.preventDefault()
        try {
          onDiceRoll?.(JSON.parse(diceBtn.dataset.diceRoll ?? '{}'))
        } catch {
          /* malformed dice-roll JSON — nothing sensible to roll */
        }
        return true
      }
      const oneShotBtn = (event.target as HTMLElement).closest<HTMLElement>('[data-oneshot-cue]')
      if (oneShotBtn) {
        event.preventDefault()
        onOneShotPlay?.(oneShotBtn.dataset.oneshotCue as string)
        return true
      }
      const saveBtn = (event.target as HTMLElement).closest<HTMLElement>('[data-save-statblock]')
      if (saveBtn) {
        event.preventDefault()
        try {
          const data = JSON.parse(saveBtn.dataset.saveStatblock ?? '{}')
          saveBtn.textContent = 'Saving…'
          void saveMonster(data).then((saved) => {
            saveBtn.textContent = `Saved: ${saved.name}`
          })
        } catch {
          /* malformed statblock JSON — nothing sensible to save */
        }
        return true
      }
      const el = (event.target as HTMLElement).closest<HTMLElement>('[data-wikilink]')
      if (!el) return false
      // Clicking a rendered (collapsed) wikilink navigates, matching the
      // read-only Preview pane — since it's only rendered collapsed when the
      // selection isn't already on it, this never fires while you're mid-edit.
      event.preventDefault()
      onWikilinkClick(el.dataset.wikilink as string)
      view.focus()
      return true
    },
    contextmenu(event) {
      const el = (event.target as HTMLElement).closest<HTMLElement>('[data-wikilink]')
      if (!el || !onWikilinkContextMenu) return false
      event.preventDefault()
      onWikilinkContextMenu(el.dataset.wikilink as string, event.clientX, event.clientY)
      return true
    }
  })
  return [field, clickHandler, imagePasteHandler, imageDropHandler]
}

// --- Hidden (::) blocks: marked out while you write, and Hide / Unhide on right-click ---

/**
 * Every `::` hidden block marked out: its lines tinted, its opening fence
 * labelled with who else sees it (and the raw `@id`s there kept out of
 * sight — the label names them). Rebuilt on every change, and when the
 * player list arrives (an empty dispatch), since the names come from it.
 */
type Viewer = { userId: string; label?: string } | undefined

function hiddenBlockField(playersRef: { current: TablePlayer[] }, viewerRef: { current: Viewer }): StateField<DecorationSet> {
  return StateField.define<DecorationSet>({
    create: (state) => hiddenDecorations(state.doc, playersRef.current, viewerRef.current),
    update: (_value, tr) => hiddenDecorations(tr.state.doc, playersRef.current, viewerRef.current),
    provide: (f) => EditorView.decorations.from(f)
  })
}

function hiddenDecorations(doc: Text, players: TablePlayer[], viewer: Viewer): DecorationSet {
  const lines = doc.toString().split('\n')
  const ranges: Range<Decoration>[] = []
  const nameOf = (id: string): string | undefined => players.find((p) => p.userId === id)?.displayName
  for (const b of hiddenBlocks(lines)) {
    const last = b.close ?? lines.length - 1
    for (let i = b.open; i <= last; i++) {
      const line = doc.line(i + 1)
      if (i === b.open) {
        ranges.push(Decoration.line({ class: 'cm-hidden-line cm-hidden-open', attributes: { 'data-label': hiddenBlockLabel(b.audience, nameOf, viewer) } }).range(line.from))
        const ids = line.text.indexOf('@')
        if (ids >= 0) ranges.push(Decoration.replace({}).range(line.from + ids, line.to))
      } else {
        ranges.push(Decoration.line({ class: i === b.close ? 'cm-hidden-line cm-hidden-close' : 'cm-hidden-line' }).range(line.from))
      }
    }
  }
  return Decoration.set(ranges, true)
}

/** The hidden block the cursor's in, if any. */
function blockAt(view: EditorView): HiddenBlock | undefined {
  const lines = view.state.doc.toString().split('\n')
  const n = view.state.doc.lineAt(view.state.selection.main.head).number - 1
  return hiddenBlocks(lines).find((b) => n >= b.open && n <= (b.close ?? lines.length - 1))
}

/** Wraps the selected lines in `::` fences — the whole lines, since a hidden block is lines of its own. `audience`: players who may still see it. */
function hideSelection(view: EditorView, audience: string[] = []): void {
  const { doc, selection } = view.state
  const sel = selection.main
  const first = doc.lineAt(sel.from)
  // A selection ending at the very start of a line doesn't take that line in.
  const last = doc.lineAt(sel.to > sel.from && doc.lineAt(sel.to).from === sel.to ? sel.to - 1 : sel.to)
  view.dispatch({ changes: [{ from: first.from, insert: `${fenceFor(audience)}\n` }, { from: last.to, insert: '\n::' }] })
  view.focus()
}

/** Takes away the `::` fences around the block the cursor's in, leaving its text shown to everyone. */
function unhideAt(view: EditorView): void {
  const block = blockAt(view)
  if (!block) return
  const { doc } = view.state
  const open = doc.line(block.open + 1)
  const changes = [{ from: open.from, to: Math.min(open.to + 1, doc.length) }]
  if (block.close !== null) {
    const close = doc.line(block.close + 1)
    changes.push({ from: close.from - 1, to: close.to })
  }
  view.dispatch({ changes })
  view.focus()
}

/** Changes who else may see the block the cursor's in, by rewriting its opening fence. */
function setAudienceAt(view: EditorView, audience: string[]): void {
  const block = blockAt(view)
  if (!block) return
  const open = view.state.doc.line(block.open + 1)
  view.dispatch({ changes: { from: open.from, to: open.to, insert: fenceFor(audience) } })
}

/**
 * Right-click anywhere in a note: the editor's own menu (noteEditorMenu.ts) — cut, copy, paste, formatting and
 * inserts. On a selection it starts with Hide (from everyone, or picking players who may still see it); inside a
 * hidden block, with who else sees it, and Unhide. Clicking outside the selection puts the cursor there first, so
 * an insert lands where you clicked. `onMenu` shows the app's own menu.
 */
function editorMenuHandler(
  onMenu: { current: (menu: ContextMenuState | null) => void },
  playersRef: { current: TablePlayer[] },
  insertRef: { current: ContextMenuItem[] }
): Extension {
  return EditorView.domEventHandlers({
    contextmenu(event, view) {
      event.preventDefault()
      const editable = view.state.facet(EditorView.editable)
      const at = view.posAtCoords({ x: event.clientX, y: event.clientY })
      if (at !== null && !view.state.selection.ranges.some((r) => r.from <= at && at <= r.to && !r.empty)) {
        view.dispatch({ selection: { anchor: at } })
      }
      const block = editable ? blockAt(view) : undefined
      const hasSelection = !view.state.selection.main.empty
      const players = playersRef.current
      const noPlayers = [{ label: 'No players in this campaign yet' }]
      const top: ContextMenuItem[] = !editable
        ? []
        : block
          ? [
              {
                label: 'Who else can see it',
                submenu: players.length
                  ? players.map((p) => {
                      const on = block.audience.includes(p.userId)
                      return {
                        label: `${on ? '✓' : ' '}  ${p.displayName}`,
                        onSelect: () => setAudienceAt(view, on ? block.audience.filter((id) => id !== p.userId) : [...block.audience, p.userId])
                      }
                    })
                  : noPlayers
              },
              { label: 'Unhide — show to everyone', onSelect: () => unhideAt(view) }
            ]
          : hasSelection
            ? [
                { label: 'Hide from other players', onSelect: () => hideSelection(view) },
                { label: 'Hide, but let one player see it', submenu: players.length ? players.map((p) => ({ label: p.displayName, onSelect: () => hideSelection(view, [p.userId]) })) : noPlayers }
              ]
            : []
      onMenu.current({ x: event.clientX, y: event.clientY, items: noteEditorMenu(view, { editable, insert: insertRef.current, top }) })
      return true
    }
  })
}

const MAX_PASTED_IMAGE_BYTES = 8 * 1024 * 1024

/** Reads an image file as a data: URI, resolving to its markdown (`![alt](data:...)`) or null if it's over the size cap. */
function readImageMarkdown(file: File): Promise<string | null> {
  if (file.size > MAX_PASTED_IMAGE_BYTES) {
    console.error(`"${file.name}" is too large (max 8 MB) — try a smaller image, or insert it as a file instead.`)
    return Promise.resolve(null)
  }
  const alt = file.name.replace(/\.[^.]+$/, '') || 'Pasted image'
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = reader.result
      resolve(typeof dataUrl === 'string' ? `![${alt}](${dataUrl})` : null)
    }
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(file)
  })
}

/** Inserts one dropped/pasted image's markdown at `pos` — the current selection if `pos` is undefined. */
async function insertImageFile(view: EditorView, file: File, pos?: number): Promise<void> {
  const insert = await readImageMarkdown(file)
  if (insert === null) return
  if (pos === undefined) {
    view.dispatch(view.state.replaceSelection(insert))
  } else {
    view.dispatch({ changes: { from: pos, insert }, selection: { anchor: pos + insert.length } })
  }
}

/** Inserts several dropped files' markdown one after another, each on its own line, starting at `pos` — sequential (not parallel) so each insert's position accounts for the ones before it instead of racing to the same stale offset. */
async function insertImageFiles(view: EditorView, files: File[], pos: number): Promise<void> {
  let at = pos
  for (const file of files) {
    const markdown = await readImageMarkdown(file)
    if (markdown === null) continue
    const insert = at === pos ? markdown : `\n${markdown}`
    view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length } })
    at += insert.length
  }
}

/**
 * Without this, pasting an actual image (e.g. a screenshot) falls through
 * to the browser's default paste handling, which — since a textarea/
 * contenteditable has no idea what to do with binary image data — was
 * dumping some text representation of it straight into the note instead of
 * embedding it properly. Intercepts image clipboard data specifically and
 * inserts real `![Pasted image](data:...)` markdown, same as the toolbar's
 * file-picker path.
 */
const imagePasteHandler = EditorView.domEventHandlers({
  paste(event, view) {
    if (!view.contentDOM.isContentEditable) return false
    // Cells from a spreadsheet become a table. First: Excel puts a picture of the cells on the clipboard too.
    if (pasteSpreadsheet(view, event.clipboardData?.getData('text/plain') ?? '')) {
      event.preventDefault()
      return true
    }
    const items = event.clipboardData?.items
    if (!items) return false
    const imageItem = Array.from(items).find((item) => item.type.startsWith('image/'))
    if (!imageItem) return false
    const file = imageItem.getAsFile()
    if (!file) return false
    event.preventDefault()
    void insertImageFile(view, file)
    return true
  }
})

/** Dragging an image file (from the OS file explorer, a browser, etc.) onto the editor embeds it at the drop position, same markdown as paste/the toolbar's file picker. */
const imageDropHandler = EditorView.domEventHandlers({
  dragover(event) {
    if (!Array.from(event.dataTransfer?.types ?? []).includes('Files')) return false
    event.preventDefault()
    return false
  },
  drop(event, view) {
    if (!view.contentDOM.isContentEditable) return false
    const files = Array.from(event.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'))
    if (files.length === 0) return false
    event.preventDefault()
    const coords = view.posAtCoords({ x: event.clientX, y: event.clientY })
    const pos = coords ?? view.state.selection.main.head
    void insertImageFiles(view, files, pos)
    return true
  }
})

/**
 * Text selected with a finger: where the Format button goes (just under the selection's end, in screen pixels), or
 * null. A long press in the editor has to stay the phone's own text selection, so on a touch screen this button is
 * how the right-click menu (formatting, hiding, inserting) opens instead.
 */
function touchSelectionTracker(onPlace: { current: (at: { x: number; y: number } | null) => void }): Extension {
  let touch = false
  const place = (view: EditorView): void => {
    const sel = view.state.selection.main
    const c = touch && !sel.empty && document.activeElement === view.contentDOM ? view.coordsAtPos(sel.to) : null
    onPlace.current(c ? { x: c.left, y: c.bottom } : null)
  }
  return [
    EditorView.domEventHandlers({
      pointerdown(event) {
        touch = event.pointerType === 'touch'
        return false
      },
      blur(_event, view) {
        // A tap on the button itself blurs nothing (it keeps focus); anything else that takes focus hides it.
        setTimeout(() => place(view), 0)
        return false
      }
    }),
    EditorView.updateListener.of((u) => {
      if (u.selectionSet || u.focusChanged || u.geometryChanged || u.viewportChanged) place(u.view)
    })
  ]
}

export const MarkdownLiveEditor = forwardRef<MarkdownLiveEditorHandle, MarkdownLiveEditorProps>(
  function MarkdownLiveEditor(
    { defaultValue, campaignId, knownTitlesRef, notesRef, onChange, onWikilinkClick, onWikilinkContextMenu, onDiceRoll, onOneShotPlay, players, viewer, readOnly, insertMenu, onGoblinMark },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null)
    const viewRef = useRef<EditorView | null>(null)
    const readOnlyCompartment = useRef(new Compartment()).current
    const [menu, setMenu] = useState<ContextMenuState | null>(null)
    const setMenuRef = useRef(setMenu)
    const [formatAt, setFormatAt] = useState<{ x: number; y: number } | null>(null)
    const setFormatAtRef = useRef(setFormatAt)
    const formatAtRef = useRef(formatAt)
    formatAtRef.current = formatAt
    const formatBtnRef = useRef<HTMLButtonElement>(null)
    const formatShown = !!formatAt && !menu
    useEffect(() => {
      const btn = formatBtnRef.current
      if (!btn) return
      // Acts the moment a finger lands: by the end of a tap iOS may have moved the selection, and the tap's own click
      // would land on the menu that just opened under it. (Native listeners: React's touchstart can't preventDefault.)
      const open = (e: Event): void => {
        e.preventDefault()
        const view = viewRef.current
        const at = formatAtRef.current
        if (!view || !at) return
        view.contentDOM.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y - 4 }))
        // Out of the note, so iOS closes its own Cut/Copy/Paste bar over the menu; the editor keeps the selection the menu acts on.
        view.contentDOM.blur()
      }
      btn.addEventListener('touchstart', open, { passive: false })
      btn.addEventListener('mousedown', open)
      return () => {
        btn.removeEventListener('touchstart', open)
        btn.removeEventListener('mousedown', open)
      }
    }, [formatShown])
    // The keyboard opening or closing moves that corner.
    const [, relayout] = useState(0)
    useEffect(() => {
      const vv = window.visualViewport
      if (!formatShown || !vv) return
      const bump = (): void => relayout((n) => n + 1)
      vv.addEventListener('resize', bump)
      vv.addEventListener('scroll', bump)
      return () => {
        vv.removeEventListener('resize', bump)
        vv.removeEventListener('scroll', bump)
      }
    }, [formatShown])
    const playersRef = useRef<TablePlayer[]>(players ?? [])
    const viewerRef = useRef<Viewer>(viewer)
    const insertMenuRef = useRef<ContextMenuItem[]>(insertMenu ?? [])
    insertMenuRef.current = insertMenu ?? []
    const onGoblinMarkRef = useRef(onGoblinMark)
    onGoblinMarkRef.current = onGoblinMark

    useEffect(() => {
      if (!containerRef.current) return
      const view = new EditorView({
        state: EditorState.create({
          doc: defaultValue,
          extensions: [
            readOnlyCompartment.of(EditorView.editable.of(!readOnly)),
            history(),
            closeBrackets(),
            autocompletion({ override: [noteLinkCompletionSource(notesRef), oneShotCompletionSource(), statblockCompletionSource()] }),
            keymap.of([...closeBracketsKeymap, ...completionKeymap, ...defaultKeymap, ...historyKeymap]),
            markdown({ extensions: [GFM] }),
            EditorView.lineWrapping,
            livePreviewExtension(knownTitlesRef, campaignId, setMenuRef, onWikilinkClick, onWikilinkContextMenu, onDiceRoll, onOneShotPlay),
            hiddenBlockField(playersRef, viewerRef),
            editorMenuHandler(setMenuRef, playersRef, insertMenuRef),
            touchSelectionTracker(setFormatAtRef),
            goblinMarks(onGoblinMarkRef),
            keymap.of([
              { key: 'Mod-b', run: (view) => toggleWrap(view, '**') },
              { key: 'Mod-i', run: (view) => toggleWrap(view, '*') }
            ]),
            EditorView.updateListener.of((update) => {
              if (update.docChanged) onChange(update.state.doc.toString())
            }),
            EditorView.theme({
              '&': { height: '100%', fontSize: '14px', color: 'var(--text-primary)', backgroundColor: 'transparent' },
              '&.cm-focused': { outline: 'none' },
              '.cm-content': { fontFamily: 'var(--font-body)', lineHeight: '1.7', padding: 0, caretColor: 'var(--text-primary)' },
              '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text-primary)' },
              '.cm-scroller': { fontFamily: 'var(--font-body)', overflow: 'auto' },
              '.cm-gutters': { display: 'none' },
              '.cm-line': { padding: 0 },
              // Hidden (::) blocks: tinted, with a rule down the side and a label on the opening line.
              '.cm-line.cm-hidden-line': {
                paddingLeft: '10px',
                borderLeft: '3px solid color-mix(in srgb, var(--accent) 65%, transparent)',
                background: 'color-mix(in srgb, var(--accent) 8%, transparent)'
              },
              '.cm-line.cm-hidden-open, .cm-line.cm-hidden-close': { color: 'var(--text-muted)' },
              '.cm-line.cm-hidden-open::after': {
                content: 'attr(data-label)',
                marginLeft: '8px',
                fontSize: '11px',
                fontWeight: '700',
                letterSpacing: '0.03em',
                textTransform: 'uppercase',
                color: 'var(--accent-hover)'
              },
              '.cm-tooltip.cm-tooltip-autocomplete': {
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                boxShadow: 'var(--shadow-md)',
                overflow: 'hidden'
              },
              '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-body)', fontSize: '13px' },
              '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { color: 'var(--text-primary)', padding: '4px 8px' },
              '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
                background: 'var(--accent-subtle)',
                color: 'var(--accent-hover)'
              }
            })
          ]
        }),
        parent: containerRef.current
      })
      viewRef.current = view
      return () => {
        view.destroy()
        viewRef.current = null
      }
      // Only ever constructed once per mount — the parent remounts this
      // whole component (key={note.id}) when switching notes, same as the
      // old textarea did.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // The player list arrives after the editor's made: labels redraw with their names.
    useEffect(() => {
      playersRef.current = players ?? []
      viewerRef.current = viewer
      viewRef.current?.dispatch({})
    }, [players, viewer])

    // readOnly CAN change without a remount — e.g. the author grants you
    // edit access via the party sidebar while you already have the note
    // open — so reconfigure the live view instead of only reading it once.
    useEffect(() => {
      const view = viewRef.current
      if (!view) return
      view.dispatch({ effects: readOnlyCompartment.reconfigure(EditorView.editable.of(!readOnly)) })
    }, [readOnly, readOnlyCompartment])

    useImperativeHandle(ref, () => ({
      insertText(text: string) {
        const view = viewRef.current
        if (!view) return
        view.dispatch(view.state.replaceSelection(text))
        view.focus()
      },
      focus() {
        viewRef.current?.focus()
      },
      hasFocus() {
        return viewRef.current?.hasFocus ?? false
      },
      setContent(value: string) {
        const view = viewRef.current
        if (!view) return
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } })
      },
      getText() {
        return viewRef.current?.state.doc.toString() ?? ''
      },
      setGoblinMarks(marks: GoblinMarkRange[]) {
        viewRef.current?.dispatch({ effects: setGoblinMarks.of(marks) })
      },
      applyGoblinMark(id: string, text: string) {
        const view = viewRef.current
        const range = view && goblinMarkRange(view, id)
        if (!view || !range) return false
        view.dispatch({ changes: { from: range.from, to: range.to, insert: text }, effects: removeGoblinMark.of(id) })
        return true
      },
      dropGoblinMark(id: string) {
        viewRef.current?.dispatch({ effects: removeGoblinMark.of(id) })
      }
    }))

    return (
      <>
        <div
          ref={containerRef}
          style={{ height: '100%', overflow: 'auto' }}
          onScroll={() => {
            const view = viewRef.current
            const sel = view?.state.selection.main
            const c = formatAt && view && sel && !sel.empty ? view.coordsAtPos(sel.to) : null
            if (formatAt) setFormatAt(c ? { x: c.left, y: c.bottom } : null)
          }}
        />
        <ContextMenu state={menu} onClose={() => setMenu(null)} />
        {formatAt &&
          formatShown &&
          createPortal(
            <button
              ref={formatBtnRef}
              type="button"
              className="gb-btn gb-btn--primary gb-format-btn"
              style={{
                // The bottom-right corner of what's showing (above the keyboard), not beside the selection: iOS puts its
                // own Cut/Copy/Paste bar just above or below a selection, where it would cover the button.
                position: 'fixed',
                left: layerView().right - 16,
                top: layerView().bottom - 16,
                transform: 'translate(-100%, -100%)',
                zIndex: 60,
                minHeight: 44,
                padding: '0 18px',
                boxShadow: 'var(--shadow-lg)'
              }}
            >
              Format
            </button>,
            popupLayer()
          )}
      </>
    )
  }
)
