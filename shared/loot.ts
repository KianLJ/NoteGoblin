/**
 * Loot rolls: treasure for a fight, scaled to its monsters, for the DM to look over and send to the party stash
 * (shared/stash.ts). The numbers here are NoteGoblin's own, not any book's tables: coins worth roughly a tenth of the
 * fight's XP in gold, split across coins by tier, and a few chances at an item drawn from what the Codex has.
 */

import type { CodexRef } from './codexRef'

export type LootRarity = 'common' | 'uncommon' | 'rare' | 'very rare' | 'legendary'
export type LootTier = 1 | 2 | 3 | 4

/** An item the roll can hand out. No rarity: ordinary gear. */
export interface LootChoice extends CodexRef {
  rarity?: LootRarity
}

export interface LootMonster {
  cr: number
  xp: number
}

export interface LootRoll {
  tier: LootTier
  /** Coins by currency id (cp, sp, gp, pp). */
  coins: Record<string, number>
  items: LootChoice[]
}

export const LOOT_TIER_LABELS: Record<LootTier, string> = { 1: 'Small fry', 2: 'Seasoned foes', 3: 'Mighty foes', 4: 'Legends' }

/** The rarity a Codex rarity text starts with ("Uncommon (+1), Rare (+2)…" is uncommon); none for "varies", artifacts and the like. */
export function readRarity(text: string | undefined): LootRarity | undefined {
  const t = (text ?? '').trim().toLowerCase()
  return (['very rare', 'uncommon', 'common', 'rare', 'legendary'] as const).find((r) => t === r || t.startsWith(`${r} `) || t.startsWith(`${r},`) || t.startsWith(`${r}(`))
}

/** How grand the fight's treasure is, by its toughest monster. */
export function lootTier(monsters: LootMonster[]): LootTier {
  const top = Math.max(0, ...monsters.map((m) => m.cr))
  return top <= 4 ? 1 : top <= 10 ? 2 : top <= 16 ? 3 : 4
}

/** A stand-in monster for a haul with no fight behind it. */
export const TIER_STAND_IN: Record<LootTier, LootMonster> = { 1: { cr: 2, xp: 450 }, 2: { cr: 7, xp: 2900 }, 3: { cr: 13, xp: 10000 }, 4: { cr: 19, xp: 22000 } }

// What share of the coins' worth comes as each coin, by tier.
const COIN_SHARES: Record<LootTier, Array<[coin: string, share: number, perGp: number]>> = {
  1: [['cp', 0.15, 100], ['sp', 0.35, 10], ['gp', 0.5, 1]],
  2: [['sp', 0.2, 10], ['gp', 0.7, 1], ['pp', 0.1, 0.1]],
  3: [['gp', 0.6, 1], ['pp', 0.4, 0.1]],
  4: [['gp', 0.4, 1], ['pp', 0.6, 0.1]]
}

// Of an item found: the chance it's magic rather than ordinary gear, then how rare, by tier.
const MAGIC_CHANCE: Record<LootTier, number> = { 1: 0.4, 2: 0.6, 3: 0.75, 4: 0.9 }
const RARITY_WEIGHTS: Record<LootTier, Array<[LootRarity, number]>> = {
  1: [['common', 50], ['uncommon', 45], ['rare', 5]],
  2: [['common', 15], ['uncommon', 50], ['rare', 30], ['very rare', 5]],
  3: [['uncommon', 25], ['rare', 45], ['very rare', 25], ['legendary', 5]],
  4: [['rare', 30], ['very rare', 45], ['legendary', 25]]
}
const ITEM_CHANCE = 0.45

const pick = <T>(list: T[], rand: () => number): T | undefined => list[Math.floor(rand() * list.length)]

function weighted<T>(table: Array<[T, number]>, rand: () => number): T {
  let r = rand() * table.reduce((s, [, w]) => s + w, 0)
  for (const [v, w] of table) if ((r -= w) < 0) return v
  return table[table.length - 1][0]
}

/** One item for a tier: magic of a rarity the tier rolls (any magic item if the Codex has none that rare), or gear. */
export function rollLootItem(tier: LootTier, catalog: LootChoice[], rand: () => number = Math.random): LootChoice | undefined {
  const magic = catalog.filter((c) => c.rarity)
  const gear = catalog.filter((c) => !c.rarity)
  if (magic.length && (rand() < MAGIC_CHANCE[tier] || !gear.length)) {
    const rarity = weighted(RARITY_WEIGHTS[tier], rand)
    const ofRarity = magic.filter((c) => c.rarity === rarity)
    return pick(ofRarity.length ? ofRarity : magic, rand)
  }
  return pick(gear, rand)
}

/** The coins for a fight: about a tenth of its XP in gold (half to one and a half times that), split by tier. */
export function rollLootCoins(monsters: LootMonster[], rand: () => number = Math.random): Record<string, number> {
  const tier = lootTier(monsters)
  const worth = monsters.reduce((s, m) => s + (Math.max(0, m.xp) / 10) * (0.5 + rand()), 0)
  const coins: Record<string, number> = {}
  for (const [coin, share, perGp] of COIN_SHARES[tier]) {
    const n = Math.floor(worth * share * perGp)
    if (n > 0) coins[coin] = n
  }
  // Even a rat's nest has something in it.
  if (!Object.keys(coins).length && monsters.length) coins.cp = 1 + Math.floor(rand() * 10)
  return coins
}

/** Treasure for a fight: its coins, and one chance at an item for every three monsters (at least one). */
export function rollLoot(monsters: LootMonster[], catalog: LootChoice[], rand: () => number = Math.random): LootRoll {
  const tier = lootTier(monsters)
  const items: LootChoice[] = []
  const chances = monsters.length ? 1 + Math.floor(monsters.length / 3) : 0
  for (let i = 0; i < chances; i++) {
    if (rand() >= ITEM_CHANCE) continue
    const item = rollLootItem(tier, catalog, rand)
    if (item) items.push(item)
  }
  return { tier, coins: rollLootCoins(monsters, rand), items }
}
