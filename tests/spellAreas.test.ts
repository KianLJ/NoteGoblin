import { describe, expect, it } from 'vitest'
import { inTemplate, tokensInTemplate, type MapTemplate, type MapToken } from '@shared/battleMap'
import { monsterSaveBonus } from '@shared/statblockRolls'

const shape = (kind: MapTemplate['kind'], sizeFt: number, toward = { x: 10, y: 0 }): MapTemplate => ({ id: 's', kind, origin: { x: 0, y: 0 }, toward, sizeFt })
const at = (x: number, y: number, size = 1): MapToken => ({ x, y, size })

describe('spell areas', () => {
  it('a 10 ft sphere covers centres within 2 squares', () => {
    const s = shape('sphere', 10)
    expect(inTemplate(s, 5, { x: 1.5, y: 0.5 })).toBe(true)
    expect(inTemplate(s, 5, { x: 1.5, y: 1.5 })).toBe(false)
    expect(inTemplate(s, 5, { x: 2.5, y: 0.5 })).toBe(false)
  })

  it('a cube runs from its corner toward the drag', () => {
    const s = shape('cube', 10, { x: -3, y: 3 })
    expect(inTemplate(s, 5, { x: -0.5, y: 1.5 })).toBe(true)
    expect(inTemplate(s, 5, { x: 0.5, y: 0.5 })).toBe(false)
    expect(inTemplate(s, 5, { x: -2.5, y: 0.5 })).toBe(false)
  })

  it('a line is 5 ft wide and its length long', () => {
    const s = shape('line', 30, { x: 10, y: 0.5 })
    const line = { ...s, origin: { x: 0, y: 0.5 } }
    expect(inTemplate(line, 5, { x: 5.5, y: 0.5 })).toBe(true)
    expect(inTemplate(line, 5, { x: 6.5, y: 0.5 })).toBe(false)
    expect(inTemplate(line, 5, { x: 2.5, y: 1.5 })).toBe(false)
  })

  it('a cone widens to its length at the far end', () => {
    const s = shape('cone', 15)
    expect(inTemplate(s, 5, { x: 2.5, y: 0.5 })).toBe(true)
    expect(inTemplate(s, 5, { x: 2.5, y: 1.5 })).toBe(false)
    expect(inTemplate(s, 5, { x: 0.5, y: 0.5 })).toBe(false)
    expect(inTemplate(s, 5, { x: -0.5, y: 0.5 })).toBe(false)
  })

  it('counts a token when any of its squares has its centre inside', () => {
    const tokens = { near: at(1, 0), far: at(5, 5), big: at(-3, -1, 2) }
    expect(tokensInTemplate({ tokens, feetPerCell: 5 }, shape('sphere', 10))).toEqual(['near', 'big'])
  })

  it("reads a monster's save from its saves line, else its score", () => {
    expect(monsterSaveBonus('Dex +5, Wis +3', 'wis', '10')).toBe(3)
    expect(monsterSaveBonus('Dexterity −1', 'dex', '18')).toBe(-1)
    expect(monsterSaveBonus('Dex +5', 'con', '14')).toBe(2)
    expect(monsterSaveBonus(undefined, 'str', undefined)).toBe(0)
  })
})
