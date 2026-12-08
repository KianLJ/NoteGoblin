/**
 * The session log: what happened at the table each time the DM hosted — when, who came (and as whom), the session
 * decks shown, the fights run and everyone's dice. Recorded on the DM's computer as it happens (sessionHost.ts), one
 * JSON document per hosted session per campaign (campaign_session_logs). Everyone at the table reads the shared part;
 * a player sees only their own dice (sessionLogForPlayer).
 */

import type { DiceRollLogEntry } from './dice'
import type { InitiativeState } from './encounter'

/** One stretch of someone at the table: a player who drops and comes back has two. */
export interface SessionLogStint {
  userId: string
  name: string
  /** The characters they played while here, in the order they picked them. */
  characters: string[]
  joinedAt: string
  /** Null while they're still here. */
  leftAt: string | null
}

export interface SessionLogDeck {
  deckId: string
  title: string
  /** The scenes shown, by their place in the deck. */
  scenes: number[]
}

export interface SessionLogFight {
  startedAt: string
  /** Null while it's still going. */
  endedAt: string | null
  rounds: number
  /** The monsters the party saw, by name, once each (one never revealed isn't here). */
  foes: string[]
  /** Party members who dropped to 0 hit points. */
  downed: string[]
  /** Foes brought down to 0 hit points. */
  defeated: string[]
}

export interface SessionLogDice {
  name: string
  rolls: number
  nat20s: number
  nat1s: number
  /** The total of their damage rolls. */
  damage: number
}

export interface SessionLog {
  id: string
  startedAt: string
  /** Null while the session's still going (or the app closed mid-session and it hasn't been closed off yet). */
  endedAt: string | null
  /** When it last changed: what a session the app never closed properly ends at. */
  lastAt: string
  attendance: SessionLogStint[]
  decks: SessionLogDeck[]
  fights: SessionLogFight[]
  /** By user id; the DM's own rolls too. */
  dice: Record<string, SessionLogDice>
}

export function newSessionLog(id: string, at: string): SessionLog {
  return { id, startedAt: at, endedAt: null, lastAt: at, attendance: [], decks: [], fights: [], dice: {} }
}

/** Whether there's anything in it worth keeping: hosting with nobody there and nothing done isn't a session. */
export function sessionLogHasContent(log: SessionLog): boolean {
  return log.attendance.length > 0 || log.decks.length > 0 || log.fights.length > 0 || Object.keys(log.dice).length > 0
}

const openStint = (log: SessionLog, userId: string): SessionLogStint | undefined => log.attendance.find((s) => s.userId === userId && !s.leftAt)

/** Someone sits down at the table. Already here (the DM's connection came back): nothing changes. */
export function logJoin(log: SessionLog, userId: string, name: string, character: string | null, at: string): void {
  log.lastAt = at
  if (openStint(log, userId)) return logCharacter(log, userId, character)
  log.attendance.push({ userId, name, characters: character ? [character] : [], joinedAt: at, leftAt: null })
}

export function logLeave(log: SessionLog, userId: string, at: string): void {
  const stint = openStint(log, userId)
  if (stint) stint.leftAt = log.lastAt = at
}

export function logCharacter(log: SessionLog, userId: string, character: string | null): void {
  const stint = openStint(log, userId)
  if (stint && character && !stint.characters.includes(character)) stint.characters.push(character)
}

/** A scene of a session deck put up for the table. */
export function logScene(log: SessionLog, deckId: string, title: string, sceneIndex: number, at: string): void {
  log.lastAt = at
  let deck = log.decks.find((d) => d.deckId === deckId)
  if (!deck) log.decks.push((deck = { deckId, title, scenes: [] }))
  if (title) deck.title = title
  if (sceneIndex >= 0 && !deck.scenes.includes(sceneIndex)) deck.scenes.push(sceneIndex)
}

/**
 * The initiative tracker as it now stands. A fight runs from the first turn to the tracker being reset or emptied;
 * while it runs, the rounds, the foes shown and whoever drops to 0 are noted.
 */
export function logInitiative(log: SessionLog, state: InitiativeState, at: string): void {
  const last = log.fights[log.fights.length - 1]
  let fight = last && !last.endedAt ? last : undefined
  const running = state.turnIndex >= 0 && state.combatants.length > 0
  if (!running) {
    if (fight) fight.endedAt = log.lastAt = at
    return
  }
  log.lastAt = at
  if (!fight) log.fights.push((fight = { startedAt: at, endedAt: null, rounds: 1, foes: [], downed: [], defeated: [] }))
  fight.rounds = Math.max(fight.rounds, state.round)
  for (const c of state.combatants) {
    if (c.test) continue
    const foe = c.kind === 'monster' || (c.kind === 'vehicle' && !c.party)
    if (foe && !c.hidden && !fight.foes.includes(c.name)) fight.foes.push(c.name)
    if (c.currentHp > 0) continue
    const list = foe ? fight.defeated : fight.downed
    if (!list.includes(c.name) && (!foe || !c.hidden)) list.push(c.name)
  }
}

/** Which of a roll's d20 faces counted: the kept one with advantage or disadvantage, every d20 otherwise. */
function countedD20s(entry: DiceRollLogEntry): number[] {
  const faces: number[] = []
  for (const g of entry.groups ?? []) {
    if (g.sides !== 20) continue
    if (entry.advantage && entry.advantage !== 'normal' && g.results.length === 2) faces.push(entry.advantage === 'disadvantage' ? Math.min(...g.results) : Math.max(...g.results))
    else faces.push(...g.results)
  }
  return faces
}

/** A roll made at the table. A private roll counts as a roll, but its numbers never reach the DM's computer. */
export function logRoll(log: SessionLog, entry: DiceRollLogEntry, at: string): void {
  if (!entry.rollerId) return
  log.lastAt = at
  const d = (log.dice[entry.rollerId] ??= { name: entry.rollerName, rolls: 0, nat20s: 0, nat1s: 0, damage: 0 })
  d.name = entry.rollerName || d.name
  d.rolls++
  const faces = countedD20s(entry)
  d.nat20s += faces.filter((f) => f === 20).length
  d.nat1s += faces.filter((f) => f === 1).length
  if (entry.damage && typeof entry.total === 'number' && entry.total > 0) d.damage += entry.total
}

/** The session's over: everyone still here leaves, and a fight still going ends, then. */
export function endSessionLog(log: SessionLog, at: string): void {
  for (const s of log.attendance) if (!s.leftAt) s.leftAt = at
  for (const f of log.fights) if (!f.endedAt) f.endedAt = at
  log.endedAt = log.lastAt = at
}

/** What a player may read: everything shared, and only their own dice. */
export function sessionLogForPlayer(log: SessionLog, userId: string): SessionLog {
  return { ...log, dice: log.dice[userId] ? { [userId]: log.dice[userId] } : {} }
}

/** Whole minutes from one time to another (none if either's unreadable). */
export function minutesBetween(from: string, to: string | null): number {
  const ms = Date.parse(to ?? '') - Date.parse(from)
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms / 60_000) : 0
}

export interface SessionLogTotals {
  sessions: number
  minutes: number
  fights: number
  rounds: number
  defeated: number
  /** By user id, most sessions first. */
  players: Array<SessionLogDice & { userId: string; sessions: number }>
}

/** Totals across every session: time played, fights, and each person's attendance and dice. */
export function sessionLogTotals(logs: SessionLog[]): SessionLogTotals {
  const players = new Map<string, SessionLogTotals['players'][number]>()
  const player = (userId: string, name: string): SessionLogTotals['players'][number] => {
    let p = players.get(userId)
    if (!p) players.set(userId, (p = { userId, name, sessions: 0, rolls: 0, nat20s: 0, nat1s: 0, damage: 0 }))
    return p
  }
  const totals: SessionLogTotals = { sessions: logs.length, minutes: 0, fights: 0, rounds: 0, defeated: 0, players: [] }
  for (const log of logs) {
    totals.minutes += minutesBetween(log.startedAt, log.endedAt ?? log.lastAt)
    totals.fights += log.fights.length
    for (const f of log.fights) {
      totals.rounds += f.rounds
      totals.defeated += f.defeated.length
    }
    for (const id of new Set(log.attendance.map((s) => s.userId))) player(id, log.attendance.find((s) => s.userId === id)!.name).sessions++
    for (const [id, d] of Object.entries(log.dice)) {
      const p = player(id, d.name)
      p.rolls += d.rolls
      p.nat20s += d.nat20s
      p.nat1s += d.nat1s
      p.damage += d.damage
    }
  }
  totals.players = [...players.values()].sort((a, b) => b.sessions - a.sessions || b.rolls - a.rolls || a.name.localeCompare(b.name))
  return totals
}

const MAX_LIST = 200
const text = (v: unknown, max = 120): string => (typeof v === 'string' ? v.slice(0, max) : '')
const time = (v: unknown): string | null => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v.slice(0, 40) : null)
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)
const names = (v: unknown): string[] => (Array.isArray(v) ? v.slice(0, MAX_LIST).map((x) => text(x)).filter(Boolean) : [])
const list = (v: unknown): Array<Record<string, unknown>> =>
  Array.isArray(v) ? (v.slice(0, MAX_LIST).filter((x) => typeof x === 'object' && x !== null) as Array<Record<string, unknown>>) : []

/** A stored (or synced) log as it can be trusted; null if it isn't one. */
export function normalizeSessionLog(raw: unknown): SessionLog | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  const startedAt = time(r.startedAt)
  if (typeof r.id !== 'string' || !r.id || !startedAt) return null
  const dice: Record<string, SessionLogDice> = {}
  if (typeof r.dice === 'object' && r.dice !== null) {
    for (const [id, x] of Object.entries(r.dice as Record<string, unknown>).slice(0, MAX_LIST)) {
      if (typeof x !== 'object' || x === null) continue
      const d = x as Record<string, unknown>
      dice[id.slice(0, 128)] = { name: text(d.name), rolls: count(d.rolls), nat20s: count(d.nat20s), nat1s: count(d.nat1s), damage: count(d.damage) }
    }
  }
  return {
    id: r.id.slice(0, 128),
    startedAt,
    endedAt: time(r.endedAt),
    lastAt: time(r.lastAt) ?? startedAt,
    attendance: list(r.attendance).flatMap((s) => {
      const joinedAt = time(s.joinedAt)
      return typeof s.userId === 'string' && joinedAt ? [{ userId: s.userId.slice(0, 128), name: text(s.name), characters: names(s.characters), joinedAt, leftAt: time(s.leftAt) }] : []
    }),
    decks: list(r.decks).flatMap((d) =>
      typeof d.deckId === 'string' ? [{ deckId: d.deckId.slice(0, 128), title: text(d.title), scenes: Array.isArray(d.scenes) ? d.scenes.slice(0, MAX_LIST).filter((n): n is number => Number.isInteger(n) && n >= 0) : [] }] : []
    ),
    fights: list(r.fights).flatMap((f) => {
      const at = time(f.startedAt)
      return at ? [{ startedAt: at, endedAt: time(f.endedAt), rounds: Math.max(1, count(f.rounds)), foes: names(f.foes), downed: names(f.downed), defeated: names(f.defeated) }] : []
    }),
    dice
  }
}
