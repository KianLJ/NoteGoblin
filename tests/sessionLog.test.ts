import { describe, expect, it } from 'vitest'
import type { DiceRollLogEntry } from '../shared/dice'
import { emptyCombatant, type Combatant, type InitiativeState } from '../shared/encounter'
import {
  endSessionLog,
  logCharacter,
  logInitiative,
  logJoin,
  logLeave,
  logRoll,
  logScene,
  newSessionLog,
  normalizeSessionLog,
  sessionLogForPlayer,
  sessionLogHasContent,
  sessionLogTotals
} from '../shared/sessionLog'

const at = (min: number): string => new Date(Date.UTC(2026, 0, 1, 19, min)).toISOString()

function roll(rollerId: string, faces: number[], extra: Partial<DiceRollLogEntry> = {}): DiceRollLogEntry {
  return { id: Math.random().toString(), rollerId, rollerName: rollerId.toUpperCase(), formula: 'd20', groups: [{ sides: 20, results: faces }], modifier: 0, total: faces[0], private: false, createdAt: at(0), ...extra }
}

const fighter = (c: Partial<Combatant> & Pick<Combatant, 'id' | 'name' | 'kind'>): Combatant => ({ initiative: 10, maxHp: 10, currentHp: 10, ac: 12, ...emptyCombatant(), ...c })
const state = (round: number, turnIndex: number, combatants: Combatant[]): InitiativeState => ({ round, turnIndex, combatants, deathSavesPrivate: false, dismembermentEnabled: false })

describe('session log', () => {
  it('keeps one stint while someone stays, and a new one when they come back', () => {
    const log = newSessionLog('s', at(0))
    expect(sessionLogHasContent(log)).toBe(false)
    logJoin(log, 'u1', 'Ann', null, at(1))
    logCharacter(log, 'u1', 'Brakka')
    logJoin(log, 'u1', 'Ann', 'Brakka', at(2)) // the DM's connection came back: still the same stint
    logLeave(log, 'u1', at(30))
    logJoin(log, 'u1', 'Ann', 'Mira', at(40))
    endSessionLog(log, at(60))
    expect(log.attendance).toEqual([
      { userId: 'u1', name: 'Ann', characters: ['Brakka'], joinedAt: at(1), leftAt: at(30) },
      { userId: 'u1', name: 'Ann', characters: ['Mira'], joinedAt: at(40), leftAt: at(60) }
    ])
    expect(log.endedAt).toBe(at(60))
  })

  it('notes each deck once, with the scenes shown', () => {
    const log = newSessionLog('s', at(0))
    logScene(log, 'd1', 'The Mine', 0, at(1))
    logScene(log, 'd1', 'The Mine', 2, at(2))
    logScene(log, 'd1', 'The Mine', 0, at(3))
    expect(log.decks).toEqual([{ deckId: 'd1', title: 'The Mine', scenes: [0, 2] }])
  })

  it('runs a fight from the first turn to a reset, noting foes seen and who went down', () => {
    const log = newSessionLog('s', at(0))
    const goblin = fighter({ id: 'g', name: 'Goblin', kind: 'monster' })
    const lurker = fighter({ id: 'l', name: 'Lurker', kind: 'monster', hidden: true })
    const ann = fighter({ id: 'a', name: 'Brakka', kind: 'player', userId: 'u1' })
    logInitiative(log, state(1, -1, [goblin, ann]), at(1)) // set up, not started
    expect(log.fights).toEqual([])
    logInitiative(log, state(1, 0, [goblin, lurker, ann]), at(2))
    logInitiative(log, state(3, 1, [{ ...goblin, currentHp: 0 }, { ...lurker, currentHp: 0 }, { ...ann, currentHp: 0 }]), at(5))
    logInitiative(log, state(1, -1, []), at(9))
    expect(log.fights).toEqual([{ startedAt: at(2), endedAt: at(9), rounds: 3, foes: ['Goblin'], downed: ['Brakka'], defeated: ['Goblin'] }])
  })

  it('counts rolls, kept natural 20s and 1s, and damage', () => {
    const log = newSessionLog('s', at(0))
    logRoll(log, roll('u1', [20]), at(1))
    logRoll(log, roll('u1', [20, 1], { advantage: 'disadvantage' }), at(2)) // kept the 1
    logRoll(log, roll('u1', [5]), at(3))
    logRoll(log, { ...roll('u1', []), groups: [{ sides: 6, results: [4, 3] }], total: 9, damage: true }, at(4))
    logRoll(log, { ...roll('u1', []), groups: null, total: null, private: true }, at(5))
    expect(log.dice.u1).toEqual({ name: 'U1', rolls: 5, nat20s: 1, nat1s: 1, damage: 9 })
  })

  it('shows a player only their own dice', () => {
    const log = newSessionLog('s', at(0))
    logRoll(log, roll('u1', [3]), at(1))
    logRoll(log, roll('u2', [4]), at(1))
    expect(Object.keys(sessionLogForPlayer(log, 'u2').dice)).toEqual(['u2'])
  })

  it('adds up every session', () => {
    const a = newSessionLog('a', at(0))
    logJoin(a, 'u1', 'Ann', 'Brakka', at(0))
    logRoll(a, roll('u1', [20]), at(1))
    logInitiative(a, state(2, 0, [fighter({ id: 'g', name: 'Goblin', kind: 'monster', currentHp: 0 })]), at(2))
    endSessionLog(a, at(90))
    const b = newSessionLog('b', at(0))
    logJoin(b, 'u1', 'Ann', 'Brakka', at(0))
    logJoin(b, 'u2', 'Bo', null, at(0))
    logRoll(b, roll('u1', [1]), at(1))
    const totals = sessionLogTotals([a, b])
    expect(totals).toMatchObject({ sessions: 2, minutes: 91, fights: 1, rounds: 2, defeated: 1 })
    expect(totals.players.map((p) => [p.userId, p.sessions, p.rolls, p.nat20s, p.nat1s])).toEqual([
      ['u1', 2, 2, 1, 1],
      ['u2', 1, 0, 0, 0]
    ])
  })

  it('reads back only a real log', () => {
    expect(normalizeSessionLog({ id: 'x' })).toBeNull()
    const log = newSessionLog('s', at(0))
    logJoin(log, 'u1', 'Ann', 'Brakka', at(1))
    expect(normalizeSessionLog(JSON.parse(JSON.stringify(log)))).toEqual(log)
    expect(normalizeSessionLog({ ...log, attendance: ['junk', { userId: 'u' }], dice: { u: { rolls: -3 } } })).toMatchObject({ attendance: [], dice: { u: { rolls: 0 } } })
  })
})
