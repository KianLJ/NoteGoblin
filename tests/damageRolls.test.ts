import { describe, expect, it } from 'vitest'
import { concentrationDc, isConcentrating, scaleDamage, statblockConSave } from '@shared/damageRolls'

describe('damage from a roll', () => {
  it('scales a rolled total: half rounds down, double, none', () => {
    expect(scaleDamage(13, 'full')).toBe(13)
    expect(scaleDamage(13, 'half')).toBe(6)
    expect(scaleDamage(1, 'half')).toBe(0)
    expect(scaleDamage(13, 'double')).toBe(26)
    expect(scaleDamage(13, 'none')).toBe(0)
    expect(scaleDamage(-3, 'full')).toBe(0)
  })

  it('asks a concentration save of DC 10 or half the damage', () => {
    expect(concentrationDc(1)).toBe(10)
    expect(concentrationDc(21)).toBe(10)
    expect(concentrationDc(22)).toBe(11)
    expect(concentrationDc(45)).toBe(22)
  })

  it('knows a concentrating status', () => {
    expect(isConcentrating(['Prone', 'Concentrating'])).toBe(true)
    expect(isConcentrating(['Prone'])).toBe(false)
  })

  it('reads a statblock Constitution save', () => {
    expect(statblockConSave('Dex +4, Con +5', '14 (+2)')).toBe(5)
    expect(statblockConSave('Wis +3', '14 (+2)')).toBe(2)
    expect(statblockConSave(undefined, '8 (−1)')).toBe(-1)
    expect(statblockConSave(undefined, '17')).toBe(3)
    expect(statblockConSave(undefined, undefined)).toBe(0)
  })
})
