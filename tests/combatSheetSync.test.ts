import { describe, expect, it } from 'vitest'
import { conditionsKey, fightConditionsForSheet, fightSheetConditions, readSheetFromFight, sheetConditionsInFight, takeEcho, withSheetConditions } from '../shared/encounter'

describe('hit points between the fight and a player’s sheet', () => {
  it('knows its own changes coming back, so they don’t put the fight back', () => {
    // The DM typed 15: 1 then 15 went to the sheet.
    expect(takeEcho([1, 15], 1)).toEqual([15])
    expect(takeEcho([15], 15)).toEqual([])
    // An echo that overtook an earlier one settles both.
    expect(takeEcho([1, 15], 15)).toEqual([])
  })

  it('takes the player’s own change as news', () => {
    expect(takeEcho([1, 15], 9)).toBeNull()
    expect(takeEcho([], 20)).toBeNull()
  })
})

describe('conditions and death saves between the fight and a player’s sheet', () => {
  it('names the sheet’s conditions as the fight does, and back', () => {
    const fight = sheetConditionsInFight([{ id: 'poisoned' }, { id: 'homebrew-hexed' }], 2)
    expect(fight).toEqual(['Poisoned', 'Exhaustion 2'])
    expect(fightConditionsForSheet(['Prone', 'Concentrating', 'Exhaustion 1'], [{ id: 'poisoned' }, { id: 'homebrew-hexed' }])).toEqual({
      activeConditions: [{ id: 'homebrew-hexed' }, { id: 'prone' }],
      exhaustionLevel: 1
    })
  })

  it('keeps the fight’s own statuses when the sheet’s conditions come in', () => {
    expect(withSheetConditions(['Concentrating', 'Prone'], ['Poisoned'])).toEqual(['Concentrating', 'Poisoned'])
    expect(conditionsKey(fightSheetConditions(['Poisoned', 'Concentrating', 'prone']))).toBe(conditionsKey(['Prone', 'Poisoned']))
  })

  it('takes only well-formed changes from the DM', () => {
    expect(readSheetFromFight({ currentHp: 12, tempHp: -3, deathSaves: { successes: 1, failures: 2 }, activeConditions: [{ id: 'prone' }, 'x'], extra: 1 })).toEqual({
      currentHp: 12,
      deathSaves: { successes: 1, failures: 2 },
      activeConditions: [{ id: 'prone' }]
    })
  })
})
