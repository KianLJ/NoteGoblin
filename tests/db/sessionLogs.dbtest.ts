import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getHostDb } from '../../src/server/db/hostDb'
import { initVaultConfig } from '../../src/server/files/vaultConfig'
import { UserRepo } from '../../src/server/repositories/userRepo'
import * as svc from '../../src/server/services/campaignService'
import { logJoin, logRoll, newSessionLog } from '../../shared/sessionLog'

// The session log the DM's app writes while hosting: read back by the table, closed off if the app quit
// mid-session, and carried to the DM's other devices with the rest of the campaign.

describe('session logs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'notegoblin-dbtest-'))
  initVaultConfig(dir)
  const db = getHostDb(dir)
  new UserRepo(db).ensureWithId('dm', 'The DM')
  new UserRepo(db).ensureWithId('p1', 'Ann')
  const created = svc.createCampaign(db, 'dm', 'Log Test')
  if (!created.ok) throw new Error(created.error)
  const campaignId = created.data.id
  svc.joinCampaign(db, campaignId, 'p1')

  const log = newSessionLog('s1', '2026-01-01T19:00:00.000Z')
  logJoin(log, 'p1', 'Ann', 'Brakka', '2026-01-01T19:05:00.000Z')
  const roll = { id: 'r', formula: 'd20', groups: [{ sides: 20 as const, results: [20] }], modifier: 0, total: 20, private: false, createdAt: '' }
  logRoll(log, { ...roll, rollerId: 'p1', rollerName: 'Ann' }, '2026-01-01T19:10:00.000Z')
  logRoll(log, { ...roll, rollerId: 'dm', rollerName: 'The DM' }, '2026-01-01T19:20:00.000Z')

  it('closes off a session the app never finished, at the last thing that happened', () => {
    svc.saveSessionLog(db, campaignId, log)
    svc.closeOpenSessionLogs(db)
    const dm = svc.getSessionLogs(db, campaignId, 'dm')
    expect(dm.ok && dm.data[0]).toMatchObject({ id: 's1', endedAt: '2026-01-01T19:20:00.000Z', attendance: [{ leftAt: '2026-01-01T19:20:00.000Z' }] })
  })

  it('shows the DM everyone’s dice and a player only their own', () => {
    const dm = svc.getSessionLogs(db, campaignId, 'dm')
    const player = svc.getSessionLogs(db, campaignId, 'p1')
    expect(dm.ok && Object.keys(dm.data[0].dice).sort()).toEqual(['dm', 'p1'])
    expect(player.ok && Object.keys(player.data[0].dice)).toEqual(['p1'])
    expect(svc.getSessionLogs(db, campaignId, 'stranger').ok).toBe(false)
  })

  it('travels with the campaign’s other synced tables', () => {
    expect(svc.exportCampaignExtras(db, campaignId).campaign_session_logs).toHaveLength(1)
  })
})
