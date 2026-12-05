import { describe, expect, it } from 'vitest'
import { costMicro, readGoblinRequest, systemFor } from '../relay/src/goblin'
import { homebrewText, lookUp, mentioned, questsText, type GoblinEntry, type GoblinMonster } from '../src/renderer/src/features/goblin/goblinContext'

const monster = (name: string, xp: number): GoblinMonster =>
  ({ name, type: 'dragon', index: name, crNumeric: 8, xp, cr: '8', traits: [], actions: [{ name: 'Bite', desc: 'Hits hard.' }], reactions: [], legendary_actions: [] }) as GoblinMonster

describe('goblin lookups', () => {
  it('finds whole names, the longest first, at most two', () => {
    const pool = [monster('Dragon', 100), monster('Young Green Dragon', 3900), monster('Rat', 10), monster('Ogre', 450)]
    expect(mentioned('Is a young green dragon fair?', pool).map((m) => m.name)).toEqual(['Young Green Dragon'])
    expect(mentioned('Pirates and ogres', pool)).toEqual([])
    expect(mentioned('rat, ogre and a dragon', pool).length).toBe(2)
  })

  it('adds the party and the app’s own difficulty', () => {
    const found = lookUp('young green dragon vs us', [monster('Young Green Dragon', 3900)], [5, 5, 5, 5], [])
    expect(found.monsters).toHaveLength(1)
    expect(found.context).toContain('levels 5, 5, 5, 5')
    expect(found.context).toContain('against this party: Hard')
  })
})

describe('goblin requests', () => {
  it('keeps the conversation ending on the DM’s question', () => {
    expect(readGoblinRequest({ turns: [] })).toBeTypeOf('string')
    expect(readGoblinRequest({ turns: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'yo' }] })).toBeTypeOf('string')
    const ok = readGoblinRequest({ mode: 'nonsense', turns: [{ role: 'assistant', text: 'x' }, { role: 'user', text: 'a'.repeat(5000) }], context: 3 })
    expect(ok).toEqual({ mode: 'ask', role: 'dm', turns: [{ role: 'user', text: 'a'.repeat(2000) }], context: '' })
  })

  it('prices Haiku 5.5 in millionths of a dollar', () => {
    expect(costMicro({ input_tokens: 2000, output_tokens: 300 })).toBe(350)
  })
})

describe('the player goblin', () => {
  it('is a player only when the app says so, and keeps monster secrets then', () => {
    const turns = [{ role: 'user', text: 'What now?' }]
    expect(readGoblinRequest({ turns })).toMatchObject({ role: 'dm' })
    expect(readGoblinRequest({ turns, role: 'player' })).toMatchObject({ role: 'player' })
    expect(systemFor({ role: 'player', mode: 'ask' })).toContain('Never give monster or creature information')
    expect(systemFor({ role: 'dm', mode: 'ask' })).not.toContain('PLAYER')
    for (const role of ['dm', 'player'] as const) expect(systemFor({ role, mode: 'stuck' })).toContain('Only help with Dungeons & Dragons')
  })

  it('reads only shown quests and shown hints, active ones first', () => {
    const text = questsText([
      { id: 'a', title: 'Old job', detail: '', status: 'done', shared: true },
      { id: 'b', title: 'Secret plot', detail: 'The mayor is a lich', status: 'active', shared: false },
      { id: 'c', title: 'Find the key', detail: 'In the crypt', status: 'active', shared: true, hints: [{ id: 'h1', text: 'Ask Mira', shown: true }, { id: 'h2', text: 'It is cursed', shown: false }] }
    ])
    expect(text.indexOf('Find the key')).toBeLessThan(text.indexOf('Old job'))
    expect(text).toContain('Ask Mira')
    expect(text).not.toContain('lich')
    expect(text).not.toContain('cursed')
    expect(questsText([])).toBe('')
  })
})

describe('the goblin and homebrew', () => {
  const entry = (name: string, kind: string, kindLabel: string): GoblinEntry => ({
    name,
    kind,
    kindLabel,
    packName: 'Grimwood',
    description: `${name} described.`,
    fields: [{ label: 'Hit die', value: 'd8' }],
    sections: []
  })
  const pool = [entry('Hexblade Knight', 'classes', 'Class'), entry('Bog Hag', 'monsters', 'Monster'), entry('Ember Lance', 'spells', 'Spell')]

  it('reads a named entry in full and lists the rest by name', () => {
    const text = homebrewText('What does Hexblade Knight get?', pool, false)
    expect(text).toContain('Homebrew class from "Grimwood": Hexblade Knight. Hit die: d8.')
    expect(text).toContain('Ember Lance (spell)')
    expect(text).toContain('Bog Hag')
  })

  it("never gives a player the packs' monsters", () => {
    const text = homebrewText('How tough is a Bog Hag?', pool, true)
    expect(text).not.toContain('Bog Hag')
    expect(text).toContain('Hexblade Knight (class)')
  })
})
