/**
 * A campaign's reputation tracker: where the party stands with the people and powers of the world — NPCs, factions,
 * guilds, temples, kingdoms — and general standing with no one in particular (renown, notoriety, a town's whispers),
 * each from −10 to +10 (or a range of the DM's own) with the history of what moved it. What each standing is called
 * (Hated … Exalted), and the range it runs over, the DM can change for the whole campaign, or for one tracker on its own. One JSON
 * document per campaign (campaign_reputation), written by the DM. Each entry is secret until the DM shows it; a
 * player gets the shown ones without the DM's secret notes, and only the history the DM marked as known.
 */

export const REP_KINDS = ['general', 'npc', 'faction', 'guild', 'temple', 'kingdom', 'other'] as const
export type RepKind = (typeof REP_KINDS)[number]

export const REP_KIND_LABEL: Record<RepKind, string> = {
  general: 'General',
  npc: 'NPC',
  faction: 'Faction',
  guild: 'Guild',
  temple: 'Temple',
  kingdom: 'Kingdom',
  other: 'Other'
}

export const MIN_STANDING = -10
export const MAX_STANDING = 10
/** How far a range of the DM's own can go, either way. */
export const REP_LIMIT = 1000

/** The lowest and highest a standing can be. */
export interface RepRange {
  min: number
  max: number
}

/** A named level of standing: it covers every standing from `from` up to the next level's. */
export interface RepTier {
  from: number
  label: string
}

/** What a standing means, from worst to best: the tier it's in is the one whose `from` it reaches. */
export const STANDING_TIERS: readonly RepTier[] = [
  { from: -10, label: 'Hated' },
  { from: -6, label: 'Hostile' },
  { from: -3, label: 'Unfriendly' },
  { from: 0, label: 'Neutral' },
  { from: 1, label: 'Friendly' },
  { from: 4, label: 'Honored' },
  { from: 7, label: 'Exalted' }
]

/** The name of `standing` among `tiers` (sorted, lowest first; the default levels if none are given). */
export function standingLabel(standing: number, tiers: readonly RepTier[] = STANDING_TIERS): string {
  let label = tiers[0]?.label ?? ''
  for (const t of tiers) if (standing >= t.from) label = t.label
  return label
}

/** The levels a tracker is named by: its own if it has some, else the campaign's, else the default ones. */
export function tiersFor(entry: Pick<RepEntry, 'tiers'>, doc: Pick<CampaignReputation, 'tiers'> | null | undefined): readonly RepTier[] {
  return entry.tiers ?? doc?.tiers ?? STANDING_TIERS
}

/**
 * The range a set of levels runs over: from where the lowest level starts up to `top` (the default +10), and never
 * below the start of the highest level.
 */
export function rangeOf(tiers: readonly RepTier[], top?: number): RepRange {
  const min = tiers[0]?.from ?? MIN_STANDING
  const last = tiers[tiers.length - 1]?.from ?? min
  return { min, max: Math.max(top ?? MAX_STANDING, last, min + 1) }
}

/** The range a tracker moves over: the one that goes with its levels (its own, the campaign's, or −10…+10). */
export function rangeFor(entry: Pick<RepEntry, 'tiers' | 'top'>, doc: Pick<CampaignReputation, 'tiers' | 'top'> | null | undefined): RepRange {
  if (entry.tiers) return rangeOf(entry.tiers, entry.top)
  if (doc?.tiers) return rangeOf(doc.tiers, doc.top)
  return { min: MIN_STANDING, max: MAX_STANDING }
}

/** A range's top as it can be trusted. */
export function normalizeTop(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isFinite(raw) ? clampTo(raw, -REP_LIMIT, REP_LIMIT) : undefined
}

const MAX_TIERS = 21
const MAX_TIER_LABEL = 40

/**
 * A list of levels as it can be trusted: each a whole number with a name, one per number, lowest first. The lowest
 * one's start is the bottom of the range, so every standing has a name. Undefined when there's nothing usable.
 */
export function normalizeTiers(raw: unknown): RepTier[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const byFrom = new Map<number, string>()
  for (const t of raw.slice(0, MAX_TIERS * 2)) {
    if (typeof t !== 'object' || t === null) continue
    const r = t as Record<string, unknown>
    const label = str(r.label, MAX_TIER_LABEL)
    if (!label || typeof r.from !== 'number' || !Number.isFinite(r.from)) continue
    const from = clampTo(r.from, -REP_LIMIT, REP_LIMIT)
    if (!byFrom.has(from)) byFrom.set(from, label)
  }
  const tiers = [...byFrom].sort((a, b) => a[0] - b[0]).slice(0, MAX_TIERS).map(([from, label]) => ({ from, label }))
  return tiers.length ? tiers : undefined
}

/** One change to a standing, and why. */
export interface RepChange {
  id: string
  /** When it happened (ISO). */
  at: string
  delta: number
  reason: string
  /** The party knows why (a player sees this change). */
  known: boolean
}

export interface RepEntry {
  id: string
  name: string
  kind: RepKind
  standing: number
  /** What the party knows of them. */
  description?: string
  /** The DM's own notes — never sent to a player. */
  secret?: string
  /** Who they answer to: another entry's id (an NPC in a faction, a faction in a kingdom). */
  partOf?: string
  /** A note to open with it, by title. */
  noteTitle?: string
  /** Players can see it. */
  shared: boolean
  history: RepChange[]
  /** Its own names for its levels (a "Notoriety" tracker: Unknown … Infamous), instead of the campaign's. */
  tiers?: RepTier[]
  /** With its own levels: the highest its standing goes (the lowest is where its lowest level starts). */
  top?: number
}

export interface CampaignReputation {
  entries: RepEntry[]
  /** The campaign's own names for the levels, instead of Hated … Exalted. */
  tiers?: RepTier[]
  /** With the campaign's own levels: the highest a standing goes. */
  top?: number
}

const MAX_ENTRIES = 500
const MAX_HISTORY = 100
const MAX_NAME = 120
const MAX_TEXT = 2000

const clampTo = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(n)))
const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

/** A tracker as it can be trusted. */
export function normalizeReputation(raw: unknown): CampaignReputation {
  const docTiers = normalizeTiers((raw as { tiers?: unknown })?.tiers)
  const docTop = docTiers ? normalizeTop((raw as { top?: unknown })?.top) : undefined
  const list = (raw as { entries?: unknown })?.entries
  const entries: RepEntry[] = []
  for (const x of Array.isArray(list) ? list.slice(0, MAX_ENTRIES) : []) {
    if (typeof x !== 'object' || x === null) continue
    const r = x as Record<string, unknown>
    const name = str(r.name, MAX_NAME)
    if (typeof r.id !== 'string' || !r.id || !name) continue
    const history: RepChange[] = []
    for (const h of Array.isArray(r.history) ? r.history.slice(-MAX_HISTORY) : []) {
      if (typeof h !== 'object' || h === null) continue
      const c = h as Record<string, unknown>
      if (typeof c.id !== 'string' || typeof c.delta !== 'number' || !Number.isFinite(c.delta)) continue
      history.push({ id: c.id.slice(0, 64), at: typeof c.at === 'string' ? c.at.slice(0, 40) : '', delta: clampTo(c.delta, -2 * REP_LIMIT, 2 * REP_LIMIT), reason: str(c.reason, MAX_NAME * 2) ?? '', known: c.known === true })
    }
    const entry: RepEntry = {
      id: r.id.slice(0, 64),
      name,
      kind: (REP_KINDS as readonly string[]).includes(r.kind as string) ? (r.kind as RepKind) : 'other',
      standing: typeof r.standing === 'number' && Number.isFinite(r.standing) ? r.standing : 0,
      shared: r.shared === true,
      history
    }
    const description = str(r.description, MAX_TEXT)
    if (description) entry.description = description
    const secret = str(r.secret, MAX_TEXT)
    if (secret) entry.secret = secret
    if (typeof r.partOf === 'string' && r.partOf && r.partOf !== entry.id) entry.partOf = r.partOf.slice(0, 64)
    const noteTitle = str(r.noteTitle, MAX_NAME * 2)
    if (noteTitle) entry.noteTitle = noteTitle
    const tiers = normalizeTiers(r.tiers)
    if (tiers) entry.tiers = tiers
    const top = tiers ? normalizeTop(r.top) : undefined
    if (top !== undefined) entry.top = top
    const range = rangeFor(entry, { tiers: docTiers, top: docTop })
    entry.standing = clampTo(entry.standing, range.min, range.max)
    entries.push(entry)
  }
  // Who answers to whom, without loops (a faction can't be part of its own member).
  const byId = new Map(entries.map((e) => [e.id, e]))
  for (const e of entries) {
    const seen = new Set([e.id])
    let up = e.partOf ? byId.get(e.partOf) : undefined
    while (up) {
      if (seen.has(up.id)) {
        delete e.partOf
        break
      }
      seen.add(up.id)
      up = up.partOf ? byId.get(up.partOf) : undefined
    }
    if (e.partOf && !byId.has(e.partOf)) delete e.partOf
  }
  if (!docTiers) return { entries }
  return docTop === undefined ? { entries, tiers: docTiers } : { entries, tiers: docTiers, top: docTop }
}

/** Moves a standing by `delta` (kept within its range), noting why; the change is known to the party if `known`. */
export function changeStanding(entry: RepEntry, delta: number, reason: string, known: boolean, id: string, at: string, range: RepRange = { min: MIN_STANDING, max: MAX_STANDING }): RepEntry {
  const standing = clampTo(entry.standing + delta, range.min, range.max)
  const moved = standing - entry.standing
  if (!moved) return entry
  return { ...entry, standing, history: [...entry.history, { id, at, delta: moved, reason: reason.trim().slice(0, MAX_NAME * 2), known }].slice(-MAX_HISTORY) }
}

/**
 * What a player is sent: the shown entries, without the DM's secret notes or the history the party doesn't know of —
 * and pointing only at shown entries above them.
 */
export function reputationForPlayer(doc: CampaignReputation): CampaignReputation {
  const shown = new Set(doc.entries.filter((e) => e.shared).map((e) => e.id))
  return {
    // The level names aren't secret: the party sees where they stand in the DM's words.
    ...(doc.tiers ? { tiers: doc.tiers } : {}),
    ...(doc.top !== undefined ? { top: doc.top } : {}),
    entries: doc.entries
      .filter((e) => e.shared)
      .map((e) => {
        const out: RepEntry = { ...e, history: e.history.filter((h) => h.known) }
        delete out.secret
        if (out.partOf && !shown.has(out.partOf)) delete out.partOf
        return out
      })
  }
}
