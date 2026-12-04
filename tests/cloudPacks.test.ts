import { describe, expect, it } from 'vitest'
import { planPackSync } from '@shared/cloudPacks'

describe('planPackSync', () => {
  it('pulls newer or missing packs, pushes newer or local-only ones', () => {
    const plan = planPackSync(
      [
        { id: 'same', updatedAt: '2026-01-01' },
        { id: 'older', updatedAt: '2026-01-01' },
        { id: 'newer', updatedAt: '2026-03-01' },
        { id: 'onlyHere', updatedAt: '2026-01-01' }
      ],
      [
        { id: 'same', updatedAt: '2026-01-01' },
        { id: 'older', updatedAt: '2026-02-01' },
        { id: 'newer', updatedAt: '2026-02-01' },
        { id: 'onlyThere', updatedAt: '2026-01-01' }
      ]
    )
    expect(plan).toEqual({ pull: ['older', 'onlyThere'], push: ['newer', 'onlyHere'], removeLocal: [] })
  })

  it('removes a pack deleted elsewhere, unless it changed here since', () => {
    const plan = planPackSync(
      [
        { id: 'gone', updatedAt: '2026-01-01' },
        { id: 'editedAfter', updatedAt: '2026-05-01' }
      ],
      [
        { id: 'gone', updatedAt: '2026-02-01', deleted: true },
        { id: 'editedAfter', updatedAt: '2026-02-01', deleted: true },
        { id: 'neverHere', updatedAt: '2026-02-01', deleted: true }
      ]
    )
    expect(plan).toEqual({ pull: [], push: ['editedAfter'], removeLocal: ['gone'] })
  })
})
