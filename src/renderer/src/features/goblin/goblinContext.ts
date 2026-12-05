import { SPELLS, spellLevelLabel, type CompendiumSpell } from '@shared/compendium'
import { computeEncounterDifficulty, DIFFICULTY_LABELS } from '@shared/encounter'
import type { Quest } from '@shared/quests'

interface StatblockEntry {
  name: string
  desc: string
}
/** The parts of a bestiary monster (data/bestiary.ts) the goblin reads; kept apart so the tests can load this file. */
export interface GoblinMonster {
  name: string
  size?: string
  type: string
  cr?: string
  crNumeric: number
  xp: number
  ac?: string
  hp?: string
  speed?: string
  traits: StatblockEntry[]
  actions: StatblockEntry[]
  bonus_actions?: StatblockEntry[]
  reactions: StatblockEntry[]
  legendary_actions: StatblockEntry[]
}

const MAX_MATCHES = 2
const MAX_ENTRY = 1500
const MAX_NOTE = 6000

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The things in `pool` named in `text`: longest names first (so "Young Green Dragon" beats "Dragon"), whole words
 * only, the first of each name (the pool's own order says which wins), at most two.
 */
export function mentioned<T extends { name: string }>(text: string, pool: T[]): T[] {
  const lower = text.toLowerCase()
  const seen = new Set<string>()
  const byLength = pool.filter((item) => item.name.length >= 3).sort((a, b) => b.name.length - a.name.length)
  const found: T[] = []
  for (const item of byLength) {
    const name = item.name.toLowerCase()
    if (seen.has(name)) continue
    seen.add(name)
    if (found.some((f) => f.name.toLowerCase().includes(name))) continue
    if (!new RegExp(`(^|[^a-z])${escape(name)}($|[^a-z])`).test(lower)) continue
    found.push(item)
    if (found.length === MAX_MATCHES) break
  }
  return found
}

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n)}…` : s)
const entries = (label: string, list: StatblockEntry[] | undefined): string =>
  list?.length ? `${label}: ${list.map((e) => `${e.name}. ${e.desc}`).join(' ')}` : ''

export function monsterText(m: GoblinMonster, partyLevels: number[]): string {
  const head = `Monster: ${m.name} (${[m.size, m.type].filter(Boolean).join(' ')}), CR ${m.cr ?? m.crNumeric} (${m.xp} XP), AC ${m.ac ?? '?'}, HP ${m.hp ?? '?'}, speed ${m.speed ?? '?'}.`
  const body = [entries('Traits', m.traits), entries('Actions', m.actions), entries('Bonus actions', m.bonus_actions), entries('Reactions', m.reactions), entries('Legendary actions', m.legendary_actions)]
    .filter(Boolean)
    .join(' ')
  let balance = ''
  if (partyLevels.length) {
    const d = computeEncounterDifficulty(partyLevels, [m.xp])
    balance = ` One of it against this party: ${DIFFICULTY_LABELS[d.difficulty]} (2014 DMG XP method; party thresholds: medium ${d.partyThresholds.medium}, hard ${d.partyThresholds.hard}, deadly ${d.partyThresholds.deadly} XP).`
  }
  return clip(`${head}${balance} ${body}`, MAX_ENTRY)
}

export function spellText(s: CompendiumSpell): string {
  const tags = [s.concentration && 'concentration', s.ritual && 'ritual'].filter(Boolean).join(', ')
  const head = `Spell: ${s.name} (${spellLevelLabel(s.level)} ${s.school}${tags ? `, ${tags}` : ''}). Casting time ${s.castingTime}; range ${s.range}; components ${s.components}; duration ${s.duration}.`
  return clip(`${head} ${s.description}${s.higherLevel ? ` At higher levels: ${s.higherLevel}` : ''}`, MAX_ENTRY)
}

/** A homebrew pack entry as the Codex shows it (shared/content/codexContent.ts's CodexEntry), the parts the goblin reads. */
export interface GoblinEntry {
  name: string
  kind: string
  kindLabel: string
  packName: string
  description: string
  fields: Array<{ label: string; value: string }>
  sections: Array<{ title: string; items: Array<{ name: string; description: string; meta?: string }> }>
}

export function entryText(e: GoblinEntry): string {
  const fields = e.fields.map((f) => `${f.label}: ${f.value}`).join('; ')
  const sections = e.sections
    .map((s) => `${s.title}: ${s.items.map((i) => `${i.name}${i.meta ? ` (${i.meta})` : ''}${i.description ? `. ${i.description}` : ''}`).join(' ')}`)
    .join(' ')
  return clip(`Homebrew ${e.kindLabel.toLowerCase()} from "${e.packName}": ${e.name}.${fields ? ` ${fields}.` : ''} ${e.description} ${sections}`.trim(), MAX_ENTRY)
}

/**
 * The homebrew in play for the goblin: the entries the question names in full, then a short list of the rest by
 * name, so it knows they exist. A player's goblin never gets the packs' monsters.
 */
export function homebrewText(question: string, pool: GoblinEntry[], player: boolean): string {
  const usable = player ? pool.filter((e) => e.kind !== 'monsters') : pool
  if (!usable.length) return ''
  const named = mentioned(question, usable)
  const others = usable.filter((e) => !named.includes(e))
  const list = clip(others.map((e) => `${e.name} (${e.kindLabel.toLowerCase()})`).join(', '), 1500)
  return [...named.map(entryText), others.length ? `Other homebrew in play (ask about it by name): ${list}` : ''].filter(Boolean).join('\n\n')
}

export interface GoblinLookup<M extends GoblinMonster = GoblinMonster> {
  context: string
  /** The creatures the question named, to show as cards under the reply. */
  monsters: M[]
}

/** What the app knows that helps answer `question`: the party's levels, and the monsters and spells it names. */
export function lookUp<M extends GoblinMonster>(question: string, monsters: M[], partyLevels: number[], spells: CompendiumSpell[] = SPELLS): GoblinLookup<M> {
  const foundMonsters = mentioned(question, monsters)
  const foundSpells = mentioned(question, spells)
  const lines = [
    partyLevels.length ? `The party: ${partyLevels.length} characters, levels ${partyLevels.join(', ')}.` : '',
    ...foundMonsters.map((m) => monsterText(m, partyLevels)),
    ...foundSpells.map(spellText)
  ].filter(Boolean)
  return { context: lines.join('\n\n'), monsters: foundMonsters }
}

/** The open note for "Stuck?": its title, and its end (where the DM is most likely writing). */
export function noteText(title: string, body: string, whose: 'DM' | 'player' = 'DM'): string {
  const text = body.length > MAX_NOTE ? `…${body.slice(-MAX_NOTE)}` : body
  return `The ${whose}'s open note, "${title || 'Untitled'}":\n${text.trim() || '(empty so far)'}`
}

/**
 * A player's quests for the goblin: only what the party's been shown (the shared ones and their shown hints — the
 * host already sends a player no more, this is belt and braces), active ones first.
 */
export function questsText(quests: Quest[]): string {
  const known = quests.filter((q) => q.shared).sort((a, b) => Number(a.status !== 'active') - Number(b.status !== 'active'))
  if (!known.length) return ''
  const lines = known.slice(0, 20).map((q) => {
    const hints = (q.hints ?? []).filter((h) => h.shown).map((h) => `  - ${h.text}`)
    return [`- ${q.title} (${q.status})${q.giver ? `, from ${q.giver}` : ''}${q.detail ? `: ${q.detail}` : ''}`, ...hints].join('\n')
  })
  return `The party's quests:\n${lines.join('\n')}`
}
