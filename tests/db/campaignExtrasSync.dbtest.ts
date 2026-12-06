import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getHostDb } from '../../src/server/db/hostDb'
import { initVaultConfig } from '../../src/server/files/vaultConfig'
import { UserRepo } from '../../src/server/repositories/userRepo'
import * as svc from '../../src/server/services/campaignService'

// A campaign's battle maps, quests and the rest travel with its notes between your devices
// (src/main/campaignContentSync.ts): exported as rows, imported over another copy, and any change marks the
// campaign changed so it's pushed.

const DM = 'dm-user'

describe('campaign extras sync', () => {
  const dir = mkdtempSync(join(tmpdir(), 'notegoblin-dbtest-'))
  initVaultConfig(dir)
  const db = getHostDb(dir)
  new UserRepo(db).ensureWithId(DM, 'The DM')
  const created = svc.createCampaign(db, DM, 'Sync Test')
  if (!created.ok) throw new Error(created.error)
  const campaignId = created.data.id
  const version = (): string | null => (db.prepare('SELECT content_version FROM campaigns WHERE id = ?').get(campaignId) as { content_version: string | null }).content_version

  it('a battle map change marks the campaign changed', () => {
    db.prepare('UPDATE campaigns SET content_version = NULL WHERE id = ?').run(campaignId)
    db.prepare('INSERT INTO campaign_battlemaps (campaign_id, map_json) VALUES (?, ?)').run(campaignId, '{"battles":["one"]}')
    expect(version()).not.toBeNull()
  })

  it('imports a pulled copy’s extras over this one, at the pulled version, ignoring unknown columns', () => {
    const extras = svc.exportCampaignExtras(db, campaignId)
    expect(extras.campaign_battlemaps).toHaveLength(1)
    const pulled = {
      ...extras,
      campaign_battlemaps: [{ campaign_id: 'someone-else', map_json: '{"battles":["two"]}', updated_at: '2026-01-01T00:00:00.000Z', bogus: 1 }]
    }
    const result = svc.importCampaignSnapshot(db, campaignId, DM, { notes: [], folders: [], contentVersion: '2026-02-02T00:00:00.000Z', extras: pulled })
    expect(result.ok).toBe(true)
    const rows = db.prepare('SELECT * FROM campaign_battlemaps WHERE campaign_id = ?').all(campaignId) as Array<{ map_json: string }>
    expect(rows.map((r) => r.map_json)).toEqual(['{"battles":["two"]}'])
    expect(version()).toBe('2026-02-02T00:00:00.000Z')
  })

  it('leaves tables alone that an older app’s copy doesn’t carry', () => {
    svc.importCampaignSnapshot(db, campaignId, DM, { notes: [], folders: [], contentVersion: '2026-03-03T00:00:00.000Z' })
    expect(db.prepare('SELECT COUNT(*) AS n FROM campaign_battlemaps WHERE campaign_id = ?').get(campaignId)).toEqual({ n: 1 })
  })
})
