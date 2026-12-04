import { describe, expect, it } from 'vitest'
import { emptyCharacterSheet, withoutPrivateNotes, type CharacterNote } from '@shared/dnd5e'
import { normalizeWithOwnPacks } from '@shared/content/sheet'
import { srdPack } from '@shared/content/srd'

const note: CharacterNote = { id: 'n1', title: 'Suspects', bodyMarkdown: 'The innkeeper.', folderId: null, pinned: false, createdAt: 'x', updatedAt: 'x' }

describe('private notes kept in the character', () => {
  it('survive saving the sheet', () => {
    const sheet = normalizeWithOwnPacks({ ...emptyCharacterSheet(), privateNotes: [note], privateFolders: [] }, [srdPack()])
    expect(sheet.privateNotes).toEqual([note])
  })

  it('never go to the table', () => {
    const shared = withoutPrivateNotes({ ...emptyCharacterSheet(), privateNotes: [note], privateFolders: [] })
    expect('privateNotes' in shared).toBe(false)
    expect('privateFolders' in shared).toBe(false)
  })
})
