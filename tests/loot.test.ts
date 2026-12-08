import { describe, expect, it } from 'vitest'
import { lootTier, readRarity, rollLoot, rollLootCoins, rollLootItem, type LootChoice } from '../shared/loot'

/** A repeatable stand-in for Math.random. */
function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}
const always = (v: number) => (): number => v

const catalog: LootChoice[] = [
  { kind: 'equipment', id: 'rope', name: 'Rope' },
  { kind: 'magicItem', id: 'potion', name: 'Potion', rarity: 'common' },
  { kind: 'magicItem', id: 'cloak', name: 'Cloak', rarity: 'uncommon' },
  { kind: 'magicItem', id: 'sword', name: 'Sword', rarity: 'legendary' }
]

describe('loot rolls', () => {
  it('reads a rarity from the Codex’s wording', () => {
    expect(readRarity('Very Rare')).toBe('very rare')
    expect(readRarity('Uncommon (+1), Rare (+2), or Very Rare (+3)')).toBe('uncommon')
    expect(readRarity('Rare (Silver or Brass), Very Rare (Bronze)')).toBe('rare')
    expect(readRarity('Rarity Varies')).toBeUndefined()
    expect(readRarity('Artifact')).toBeUndefined()
  })

  it('grades the treasure by the toughest monster', () => {
    expect(lootTier([{ cr: 0.25, xp: 50 }])).toBe(1)
    expect(lootTier([{ cr: 1, xp: 200 }, { cr: 8, xp: 3900 }])).toBe(2)
    expect(lootTier([{ cr: 20, xp: 25000 }])).toBe(4)
  })

  it('pays coins scaled to the fight’s XP', () => {
    // Middle of the range: a tenth of 1000 XP is 100 gp, split 15/35/50 for tier 1.
    expect(rollLootCoins([{ cr: 3, xp: 700 }, { cr: 1, xp: 300 }], always(0.5))).toEqual({ cp: 1500, sp: 350, gp: 50 })
    expect(rollLootCoins([{ cr: 20, xp: 25000 }], always(0.5))).toEqual({ gp: 1000, pp: 150 })
    expect(rollLootCoins([], always(0.5))).toEqual({})
  })

  it('draws magic items of the tier’s rarities, or gear', () => {
    expect(rollLootItem(1, catalog, always(0))?.id).toBe('potion')
    expect(rollLootItem(4, catalog, always(0.95))?.id).toBe('rope')
    // Tier 4 rolls very rare, which isn't there: any magic item instead.
    expect(rollLootItem(4, catalog.filter((c) => c.id !== 'sword' && c.id !== 'rope'), always(0.5))?.rarity).toBeDefined()
    expect(rollLootItem(1, [], always(0))).toBeUndefined()
  })

  it('rolls the same loot from the same seed', () => {
    const fight = Array.from({ length: 7 }, () => ({ cr: 2, xp: 450 }))
    const a = rollLoot(fight, catalog, seeded(42))
    expect(rollLoot(fight, catalog, seeded(42))).toEqual(a)
    expect(a.tier).toBe(1)
    expect(a.items.length).toBeLessThanOrEqual(3)
    expect(rollLoot([], catalog, seeded(1))).toEqual({ tier: 1, coins: {}, items: [] })
  })
})
