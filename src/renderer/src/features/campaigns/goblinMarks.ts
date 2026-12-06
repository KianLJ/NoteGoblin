import { StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view'

/** One of the goblin's finds in the note, by where it sits in the text. */
export interface GoblinMarkRange {
  id: string
  from: number
  to: number
}

/** Replaces every goblin underline in the note (an empty list clears them). */
export const setGoblinMarks = StateEffect.define<GoblinMarkRange[]>()
/** Takes one underline away (dismissed, or its fix applied). */
export const removeGoblinMark = StateEffect.define<string>()

function markFor(id: string): Decoration {
  return Decoration.mark({ class: 'cm-goblin-mark', attributes: { 'data-goblin-mark': id }, goblinId: id })
}

/** The underlines, which move with the text as it's edited (and go if their words are deleted). */
export const goblinMarkField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    marks = marks.map(tr.changes)
    for (const effect of tr.effects) {
      if (effect.is(setGoblinMarks)) {
        const len = tr.state.doc.length
        const ranges = effect.value
          .filter((m) => m.from < m.to && m.to <= len)
          .sort((a, b) => a.from - b.from)
          .map((m) => markFor(m.id).range(m.from, m.to))
        marks = Decoration.set(ranges, true)
      } else if (effect.is(removeGoblinMark)) {
        marks = marks.update({ filter: (_from, _to, value) => value.spec.goblinId !== effect.value })
      }
    }
    return marks
  },
  provide: (field) => EditorView.decorations.from(field)
})

/** Where an underline is now, or null once it's gone. */
export function goblinMarkRange(view: EditorView, id: string): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null
  view.state.field(goblinMarkField).between(0, view.state.doc.length, (from, to, value) => {
    if (value.spec.goblinId === id) {
      found = { from, to }
      return false
    }
    return undefined
  })
  return found
}

/** The underlines plus a click on one, which hands its id and where it is on screen to `onClick`. */
export function goblinMarks(onClick: { current: ((id: string, rect: DOMRect) => void) | undefined }): Extension {
  return [
    goblinMarkField,
    EditorView.domEventHandlers({
      mousedown(event) {
        const el = (event.target as Element | null)?.closest<HTMLElement>('[data-goblin-mark]')
        if (!el || !onClick.current || event.button !== 0) return false
        onClick.current(el.dataset.goblinMark!, el.getBoundingClientRect())
        return false
      }
    }),
    EditorView.theme({
      '.cm-goblin-mark': {
        textDecoration: 'underline dotted 2px',
        textDecorationColor: 'color-mix(in srgb, var(--moss-400) 70%, var(--text-primary))',
        textUnderlineOffset: '3px',
        background: 'color-mix(in srgb, var(--moss-400) 18%, transparent)',
        borderRadius: '2px',
        cursor: 'pointer'
      }
    })
  ]
}
