import { useRef, useState } from 'react'
import type { Note } from '@shared/ipc'
import { Modal } from '../../ui/Modal'
import { Button } from '../../ui/Button'
import { useLastTruthy } from '../../ui/useLastTruthy'
import { backlinksTo, renameLinks } from '../../wikilink'

interface PendingRename {
  oldTitle: string
  newTitle: string
  linking: Note[]
}

/**
 * Renaming a note other notes link to: `offer` asks whether those links should follow the new title, and `dialog`
 * is the question. Only notes `canEdit` allows are counted and changed.
 */
export function useLinkRename(
  notes: Note[] | null | undefined,
  save: (noteId: string, patch: { bodyMarkdown: string }) => unknown,
  canEdit: (note: Note) => boolean = () => true
): { offer: (noteId: string, oldTitle: string, newTitle: string) => void; dialog: JSX.Element } {
  const [pending, setPending] = useState<PendingRename | null>(null)
  const shown = useLastTruthy(pending)
  const notesRef = useRef(notes)
  notesRef.current = notes

  function offer(noteId: string, oldTitle: string, newTitle: string): void {
    if (!oldTitle.trim() || !newTitle.trim() || oldTitle.trim().toLowerCase() === newTitle.trim().toLowerCase()) return
    const linking = backlinksTo(notesRef.current ?? [], { id: noteId, title: oldTitle }).filter(canEdit)
    if (linking.length) setPending({ oldTitle: oldTitle.trim(), newTitle: newTitle.trim(), linking })
  }

  function update(): void {
    if (!pending) return
    // The bodies as they are now, not as they were when the question came up.
    const latest = notesRef.current ?? []
    for (const n of pending.linking) {
      const body = latest.find((x) => x.id === n.id)?.bodyMarkdown ?? n.bodyMarkdown
      const r = renameLinks(body, pending.oldTitle, pending.newTitle)
      if (r.count) save(n.id, { bodyMarkdown: r.body })
    }
    setPending(null)
  }

  const names = shown?.linking.map((n) => `“${n.title || 'Untitled'}”`) ?? []
  const dialog = (
    <Modal open={pending !== null} onClose={() => setPending(null)} width={400}>
      <h2 style={{ margin: '0 0 var(--space-2)', fontFamily: 'var(--font-display)', fontSize: 18 }}>Update links?</h2>
      <p style={{ fontSize: 13, color: 'var(--text-primary)', margin: '0 0 var(--space-4)', lineHeight: 1.5 }}>
        {names.length === 1 ? `${names[0]} links` : `${names.length} notes link`} to “{shown?.oldTitle}”
        {names.length > 1 && names.length <= 5 ? ` (${names.join(', ')})` : ''}. Change {names.length === 1 ? 'that link' : 'those links'} to “{shown?.newTitle}”?
      </p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
        <Button variant="secondary" onClick={() => setPending(null)}>
          Leave them
        </Button>
        <Button variant="primary" onClick={update} autoFocus>
          Update links
        </Button>
      </div>
    </Modal>
  )
  return { offer, dialog }
}
