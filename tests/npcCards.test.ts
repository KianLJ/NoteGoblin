import { describe, expect, it } from 'vitest'
import { readGoblinRequest, systemFor } from '../relay/src/goblin'
import { fillFromGoblin, findNpcByName, npcPlayerMarkdown, type Npc, type NpcDraft } from '../src/renderer/src/data/npcs'

const npc: Npc = {
  id: 'n1',
  name: 'Durna Ashgrip',
  race: 'Dwarf',
  occupation: 'Smith',
  notes: 'Private DM notes.',
  portraitDataUrl: null,
  createdAt: '2026-12-08T00:00:00.000Z',
  hook: 'Owes the thieves’ guild more than she can pay.',
  voice: 'Gravelly, mutters into her beard.',
  wants: 'To clear her debt before her son finds out.',
  secrets: 'She forged the duke’s seal.',
  foundAt: 'The Anvil Row forge',
  links: ['The Thieves’ Guild']
}

describe('NPC cards', () => {
  it('finds an NPC by name for a [[link]], ignoring case and spaces', () => {
    expect(findNpcByName([npc], ' durna ashgrip ')?.id).toBe('n1')
    expect(findNpcByName([npc], 'Durna')).toBeUndefined()
    expect(findNpcByName([npc], '')).toBeUndefined()
  })

  it('never shows players the secrets or private notes', () => {
    const md = npcPlayerMarkdown(npc)
    expect(md).toContain('Gravelly')
    expect(md).toContain('Anvil Row')
    expect(md).not.toContain('forged')
    expect(md).not.toContain('Private DM notes')
    expect(md).not.toContain('clear her debt')
  })

  it('fills only the empty fields from the goblin’s draft, checked', () => {
    const draft: NpcDraft = { name: 'Durna', race: 'Dwarf', occupation: '', notes: '', portraitDataUrl: null, hook: 'Mine' }
    const filled = fillFromGoblin(draft, [{ tool: 'draft_npc', input: { name: 'Other', race: 'dwarf', occupation: 'Smith', hook: 'Theirs', voice: 'v'.repeat(900), wants: 'Coin', secrets: 7, foundAt: 'Forge' } }])
    expect(filled).toMatchObject({ name: 'Durna', race: 'Dwarf', occupation: 'Smith', hook: 'Mine', wants: 'Coin', secrets: '', foundAt: 'Forge' })
    expect(filled?.voice).toHaveLength(400)
    expect(fillFromGoblin(draft, [{ tool: 'draft_note', input: {} }])).toBeNull()
    expect(fillFromGoblin(draft, undefined)).toBeNull()
  })

  it('lets only the DM have the goblin draft one', () => {
    const turns = [{ role: 'user', text: 'a nervous dwarf smith who owes the thieves’ guild' }]
    expect(readGoblinRequest({ mode: 'npc', role: 'player', turns })).toBeTypeOf('string')
    const ask = readGoblinRequest({ mode: 'npc', role: 'dm', turns })
    expect(typeof ask === 'object' && ask.mode).toBe('npc')
    expect(systemFor({ mode: 'npc', role: 'dm' })).toContain('draft_npc')
  })
})
