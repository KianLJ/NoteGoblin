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

/** A character as the goblin reads it: worked out by the app (deriveSheet) and boiled down to what matters at the table. */
export interface GoblinCharacter {
  name: string
  species: string
  classes: Array<{ name: string; level: number; subclass?: string }>
  hp: { current: number; max: number; temp: number }
  ac: number
  /** Spell level → slots. */
  slots: Record<number, { total: number; used: number }>
  spells: Array<{ name: string; level: number }>
  features: string[]
  conditions: string[]
}

/** A player's own character, in full enough to answer "what can I do this turn?". */
export function characterText(c: GoblinCharacter): string {
  const classes = c.classes.map((x) => `${x.name}${x.subclass ? ` (${x.subclass})` : ''} ${x.level}`).join(' / ')
  const slots = Object.entries(c.slots)
    .filter(([, s]) => s.total > 0)
    .map(([level, s]) => `level ${level}: ${s.total - s.used} of ${s.total} left`)
    .join(', ')
  const spells = [...c.spells].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)).map((s) => (s.level ? `${s.name} (${s.level})` : `${s.name} (cantrip)`))
  return clip(
    [
      `The player's character: ${c.name || 'Unnamed'}, ${c.species ? `${c.species} ` : ''}${classes || 'no class yet'}. HP ${c.hp.current}/${c.hp.max}${c.hp.temp ? ` (+${c.hp.temp} temporary)` : ''}, AC ${c.ac}.`,
      c.conditions.length ? `Conditions: ${c.conditions.join(', ')}.` : '',
      slots ? `Spell slots: ${slots}.` : '',
      spells.length ? `Spells: ${spells.join(', ')}.` : '',
      c.features.length ? `Features: ${c.features.join(', ')}.` : ''
    ]
      .filter(Boolean)
      .join(' '),
    2500
  )
}

/** The party for the DM: one line each. */
export function partyText(party: GoblinCharacter[]): string {
  if (!party.length) return ''
  return `The party:\n${party.map((c) => `- ${c.name || 'Unnamed'}: ${c.species} ${c.classes.map((x) => `${x.name} ${x.level}`).join('/')}, HP ${c.hp.current}/${c.hp.max}, AC ${c.ac}${c.conditions.length ? `, ${c.conditions.join(', ')}` : ''}`).join('\n')}`
}

/** The parts of the initiative tracker (shared/encounter.ts) the goblin reads. */
export interface GoblinCombat {
  round: number
  turnIndex: number
  combatants: Array<{ name: string; kind: string; currentHp: number; maxHp: number; ac: number; monsterIndex?: string; statusEffects: string[] }>
}

/** A fight in progress, for the DM: who's in it in turn order, how they're doing, and the statblock of whoever's turn it is. */
export function combatText<M extends GoblinMonster & { index?: string }>(combat: GoblinCombat, monsters: M[], partyLevels: number[]): string {
  if (!combat.combatants.length) return ''
  const turn = combat.combatants[combat.turnIndex]
  const lines = combat.combatants.map(
    (c, i) => `${i === combat.turnIndex ? '▶ ' : ''}${c.name} (${c.kind}) HP ${c.currentHp}/${c.maxHp}, AC ${c.ac}${c.statusEffects.length ? `, ${c.statusEffects.join(', ')}` : ''}`
  )
  const acting = turn?.monsterIndex ? monsters.find((m) => m.index === turn.monsterIndex) : undefined
  return [`A fight is on, round ${combat.round}. In turn order (▶ is whose turn it is):\n${lines.join('\n')}`, acting ? monsterText(acting, partyLevels) : ''].filter(Boolean).join('\n\n')
}

/** Asking for a fight to be built. */
export const wantsFight = (question: string): boolean => /\b(encounter|fight|battle|ambush|combat|skirmish|monsters? for)\b/i.test(question)

/**
 * Creatures the goblin may build a fight from: the bestiary (homebrew included) within reach of the party's level,
 * as many as fit, a spread of challenge ratings. Names it must use as written.
 */
export function candidatesText<M extends GoblinMonster>(monsters: M[], partyLevels: number[]): string {
  const avg = partyLevels.length ? partyLevels.reduce((a, b) => a + b, 0) / partyLevels.length : 3
  const fit = monsters.filter((m) => m.crNumeric >= Math.min(0.125, avg / 8) && m.crNumeric <= avg + 3)
  // Spread over the range rather than the first of the alphabet.
  const step = Math.max(1, Math.ceil(fit.length / 80))
  const picked = [...fit].sort((a, b) => a.crNumeric - b.crNumeric || a.name.localeCompare(b.name)).filter((_, i) => i % step === 0)
  if (!picked.length) return ''
  return clip(`Creatures to build a fight from (use these names exactly): ${picked.map((m) => `${m.name} (CR ${m.cr ?? m.crNumeric}, ${m.type})`).join('; ')}`, 4000)
}

/** Dice written in a reply ("8d6", "1d20 + 5"), at most three, for its Roll buttons. */
export function diceIn(text: string): Array<{ label: string; count: number; sides: number; modifier: number }> {
  const out: Array<{ label: string; count: number; sides: number; modifier: number }> = []
  for (const m of text.matchAll(/\b(\d{0,2})d(4|6|8|10|12|20|100)\b(?:\s*([+-])\s*(\d{1,2})\b)?/gi)) {
    const count = Math.min(40, Math.max(1, Number(m[1] || 1)))
    const modifier = m[3] ? (m[3] === '-' ? -1 : 1) * Number(m[4]) : 0
    const label = `${count}d${m[2]}${modifier ? `${modifier > 0 ? '+' : '−'}${Math.abs(modifier)}` : ''}`
    if (!out.some((d) => d.label === label)) out.push({ label, count, sides: Number(m[2]), modifier })
    if (out.length === 3) break
  }
  return out
}
