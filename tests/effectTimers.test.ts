import { describe, expect, it } from 'vitest'
import { effectTimerText, makeEffectTimer, tickEffectTimers, withEffectTimer } from '@shared/effectTimers'
import { emptyCombatant, emptyInitiativeState, type Combatant, type InitiativeState } from '@shared/encounter'

const c = (id: string, extra: Partial<Combatant> = {}): Combatant => ({ id, name: id, kind: 'monster', initiative: 10, maxHp: 10, currentHp: 10, ac: 12, ...emptyCombatant(), ...extra })
const fight = (...combatants: Combatant[]): InitiativeState => ({ ...emptyInitiativeState(), turnIndex: 0, combatants })

/** Runs turns in the order given (ended, started) and gives back the final state and every notice. */
function play(state: InitiativeState, turns: [string, string][]): { state: InitiativeState; wornOff: string[] } {
  const wornOff: string[] = []
  for (const [ended, started] of turns) {
    const r = tickEffectTimers(state, ended, started)
    state = r.state
    wornOff.push(...r.wornOff.map((w) => `${w.effect} on ${w.name}`))
  }
  return { state, wornOff }
}

describe('condition timers', () => {
  it('a length in rounds ends at the start of the same turn that many rounds later', () => {
    const timer = makeEffectTimer('Stunned', 'goblin', { kind: 'rounds', rounds: 1 }, 'wizard')!
    const start = fight(c('wizard'), c('goblin', { statusEffects: ['Stunned', 'Prone'], effectTimers: [timer] }))
    const mid = play(start, [['wizard', 'goblin']])
    expect(mid.state.combatants[1].statusEffects).toEqual(['Stunned', 'Prone'])
    const end = play(mid.state, [['goblin', 'wizard']])
    expect(end.wornOff).toEqual(['Stunned on goblin'])
    expect(end.state.combatants[1].statusEffects).toEqual(['Prone'])
    expect(end.state.combatants[1].effectTimers).toEqual([])
  })

  it('"until the end of its next turn" skips the end of the turn it was put on in', () => {
    const own = makeEffectTimer('Dodging', 'goblin', { kind: 'endOfNextTurn' }, 'goblin')!
    const other = makeEffectTimer('Frightened', 'goblin', { kind: 'endOfNextTurn' }, 'wizard')!
    expect(own.turns).toBe(2)
    expect(other.turns).toBe(1)
    const start = fight(c('wizard'), c('goblin', { statusEffects: ['Dodging', 'Frightened'], effectTimers: [own, other] }))
    const r = play(start, [['wizard', 'goblin'], ['goblin', 'wizard']])
    expect(r.wornOff).toEqual(['Frightened on goblin'])
    expect(play(r.state, [['wizard', 'goblin'], ['goblin', 'wizard']]).wornOff).toEqual(['Dodging on goblin'])
  })

  it('"until the start of someone\'s next turn" ends when their turn starts', () => {
    const timer = makeEffectTimer('Restrained', 'goblin', { kind: 'startOfNextTurn', whoId: 'cleric' }, 'wizard')!
    const start = fight(c('wizard'), c('goblin', { statusEffects: ['Restrained'], effectTimers: [timer] }), c('cleric'))
    expect(play(start, [['wizard', 'goblin']]).wornOff).toEqual([])
    expect(play(start, [['wizard', 'goblin'], ['goblin', 'cleric']]).wornOff).toEqual(['Restrained on goblin'])
  })

  it('until removed has no timer, and an old fight with no timers is left as it is', () => {
    expect(makeEffectTimer('Prone', 'goblin', { kind: 'untilRemoved' }, 'wizard')).toBeNull()
    const old = fight(c('wizard'), c('goblin', { statusEffects: ['Prone'] }))
    expect(tickEffectTimers(old, 'wizard', 'goblin').state).toBe(old)
  })

  it('going back a turn winds the count back', () => {
    const timer = makeEffectTimer('Stunned', 'goblin', { kind: 'rounds', rounds: 2 }, 'wizard')!
    const start = fight(c('wizard'), c('goblin', { statusEffects: ['Stunned'], effectTimers: [timer] }))
    const on = play(start, [['wizard', 'goblin'], ['goblin', 'wizard']]).state
    expect(on.combatants[1].effectTimers![0].turns).toBe(1)
    const back = tickEffectTimers(on, 'goblin', 'wizard', 1).state
    expect(back.combatants[1].effectTimers![0].turns).toBe(2)
  })

  it('drops the timer of an effect taken off some other way, and swaps a timer when the effect is put on again', () => {
    const timer = makeEffectTimer('Poisoned', 'goblin', { kind: 'rounds', rounds: 10 }, 'wizard')!
    const r = tickEffectTimers(fight(c('wizard'), c('goblin', { effectTimers: [timer] })), 'goblin', 'wizard')
    expect(r.wornOff).toEqual([])
    expect(r.state.combatants[1].effectTimers).toEqual([])
    expect(withEffectTimer([timer], 'Poisoned', null)).toEqual([])
    expect(withEffectTimer([timer], 'Poisoned', { ...timer, turns: 3 })).toEqual([{ ...timer, turns: 3 }])
  })

  it('reads well on the chip', () => {
    const names = (id: string): string | undefined => ({ cleric: 'Aria' })[id]
    expect(effectTimerText(makeEffectTimer('X', 'g', { kind: 'rounds', rounds: 1 }, 'w')!, 'g', names)).toBe('1 round left')
    expect(effectTimerText(makeEffectTimer('X', 'g', { kind: 'rounds', rounds: 10 }, 'w')!, 'g', names)).toBe('10 rounds left')
    expect(effectTimerText(makeEffectTimer('X', 'g', { kind: 'endOfNextTurn' }, 'w')!, 'g', names)).toBe('until the end of its turn')
    expect(effectTimerText(makeEffectTimer('X', 'g', { kind: 'endOfNextTurn' }, 'g')!, 'g', names)).toBe('until the end of its next turn')
    expect(effectTimerText(makeEffectTimer('X', 'g', { kind: 'startOfNextTurn', whoId: 'cleric' }, 'w')!, 'g', names)).toBe("until the start of Aria's turn")
    expect(effectTimerText(makeEffectTimer('X', 'g', { kind: 'startOfNextTurn', whoId: 'hidden' }, 'w')!, 'g', names)).toBe('until the start of a turn')
  })
})
