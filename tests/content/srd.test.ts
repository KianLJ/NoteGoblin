import { describe, expect, it } from 'vitest'
import { buildSrdPackInput, srdPack } from '@shared/content/srd'
import { validatePack } from '@shared/content/validate'

describe('SRD 5.2.1 pack', () => {
  it('passes validatePack with no issues', () => {
    const result = validatePack(buildSrdPackInput())
    expect(result.issues).toEqual([])
    expect(result.ok).toBe(true)
  })

  it('covers every legacy entry', () => {
    const pack = srdPack()
    expect(pack.classes).toHaveLength(12)
    expect(pack.subclasses).toHaveLength(12)
    expect(pack.species).toHaveLength(9)
    expect(pack.backgrounds).toHaveLength(4)
    // 17 legacy feats, with Magic Initiate as three (Cleric, Druid, Wizard).
    expect(pack.feats).toHaveLength(19)
    // SRD 5.2.1 (scripts/srd-import.mjs): 339 spells; 237 pieces of equipment and 366 magic items, the variants the
    // sheet's item effects use and the few 5.2.1 dropped kept.
    expect(pack.spells).toHaveLength(339)
    expect(pack.items).toHaveLength(237 + 366)
  })
})
