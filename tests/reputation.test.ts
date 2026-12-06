import { describe, expect, it } from 'vitest'
import { changeStanding, normalizeReputation, normalizeTiers, reputationForPlayer, standingLabel, tiersFor } from '../shared/reputation'

describe('the reputation tracker', () => {
  it('names a standing by its tier', () => {
    expect([-10, -6, -3, 0, 1, 4, 7, 10].map((n) => standingLabel(n))).toEqual(['Hated', 'Hostile', 'Unfriendly', 'Neutral', 'Friendly', 'Honored', 'Exalted', 'Exalted'])
    expect(standingLabel(-4)).toBe('Hostile')
  })

  it('keeps a standing within −10…+10, and notes only what actually moved', () => {
    const base = normalizeReputation({ entries: [{ id: 'a', name: 'The Harbourmaster', kind: 'npc', standing: 9 }] }).entries[0]
    const up = changeStanding(base, 5, 'Saved her ship', true, 'c1', '2026-01-01')
    expect(up.standing).toBe(10)
    expect(up.history).toEqual([{ id: 'c1', at: '2026-01-01', delta: 1, reason: 'Saved her ship', known: true }])
    expect(changeStanding(up, 1, 'more', true, 'c2', '')).toBe(up)
  })

  it('reads back only what makes sense, and never lets someone belong to their own member', () => {
    const doc = normalizeReputation({
      entries: [
        { id: 'k', name: 'Kingdom of Ash', kind: 'kingdom', standing: 99, partOf: 'f' },
        { id: 'f', name: 'The Ember Guard', kind: 'faction', partOf: 'k' },
        { id: 'n', name: '  ', kind: 'npc' },
        { id: 'x', name: 'Odd', kind: 'dragon', partOf: 'gone' }
      ]
    })
    expect(doc.entries.map((e) => [e.name, e.kind, e.standing])).toEqual([
      ['Kingdom of Ash', 'kingdom', 10],
      ['The Ember Guard', 'faction', 0],
      ['Odd', 'other', 0]
    ])
    // One link of the loop is cut, so it's a chain, not a circle.
    expect(doc.entries.filter((e) => e.partOf).length).toBe(1)
    expect(doc.entries[2].partOf).toBeUndefined()
  })

  it('players see only shown entries, without secrets or unknown history', () => {
    const doc = normalizeReputation({
      entries: [
        { id: 'k', name: 'Kingdom of Ash', kind: 'kingdom', shared: false },
        {
          id: 'f',
          name: 'The Ember Guard',
          kind: 'faction',
          shared: true,
          partOf: 'k',
          secret: 'Their captain is a doppelganger',
          history: [
            { id: 'h1', delta: 2, reason: 'Returned the banner', known: true },
            { id: 'h2', delta: -3, reason: 'Found out about the theft', known: false }
          ]
        }
      ]
    })
    const seen = reputationForPlayer(doc).entries
    expect(seen.map((e) => e.name)).toEqual(['The Ember Guard'])
    expect(seen[0]).not.toHaveProperty('secret')
    expect(seen[0]).not.toHaveProperty('partOf')
    expect(seen[0].history.map((h) => h.reason)).toEqual(['Returned the banner'])
  })
})

describe('custom levels of standing', () => {
  it('reads levels back sorted, one per number, the lowest stretched to −10', () => {
    expect(normalizeTiers([{ from: 5, label: 'Famous' }, { from: -2, label: 'Unknown' }, { from: 5, label: 'Dup' }, { from: 30, label: 'Legend' }, { from: 1, label: ' ' }])).toEqual([
      { from: -10, label: 'Unknown' },
      { from: 5, label: 'Famous' },
      { from: 10, label: 'Legend' }
    ])
    expect(normalizeTiers([])).toBeUndefined()
    expect(normalizeTiers('nope')).toBeUndefined()
  })

  it("names a tracker by its own levels, else the campaign's, else the default", () => {
    const campaign = { tiers: [{ from: -10, label: 'Outcast' }, { from: 0, label: 'Stranger' }, { from: 5, label: 'Hero' }] }
    const own = { tiers: [{ from: -10, label: 'Unknown' }, { from: 3, label: 'Whispered' }, { from: 8, label: 'Infamous' }] }
    expect(standingLabel(4, tiersFor(own, campaign))).toBe('Whispered')
    expect(standingLabel(6, tiersFor({}, campaign))).toBe('Hero')
    expect(standingLabel(-4, tiersFor({}, null))).toBe('Hostile')
  })

  it('keeps general trackers and both kinds of levels, and shows players the level names', () => {
    const doc = normalizeReputation({
      tiers: [{ from: -10, label: 'Outcast' }, { from: 0, label: 'Stranger' }],
      entries: [{ id: 'r', name: 'Renown', kind: 'general', standing: 3, shared: true, tiers: [{ from: -10, label: 'Unknown' }, { from: 2, label: 'Known' }] }]
    })
    expect(doc.entries[0].kind).toBe('general')
    expect(doc.entries[0].tiers?.[1]).toEqual({ from: 2, label: 'Known' })
    expect(reputationForPlayer(doc).tiers).toEqual(doc.tiers)
  })
})
