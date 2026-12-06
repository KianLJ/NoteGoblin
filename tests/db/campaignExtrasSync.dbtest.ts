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

  it('a first merge keeps both devices’ session decks, and the newer copy of a row both have', () => {
    db.prepare("INSERT INTO session_decks (id, campaign_id, title, updated_at) VALUES ('mine', ?, 'Made here', '2026-05-01T00:00:00.000Z')").run(campaignId)
    db.prepare("INSERT INTO session_decks (id, campaign_id, title, updated_at) VALUES ('both', ?, 'Old title', '2026-05-01T00:00:00.000Z')").run(campaignId)
    svc.mergeCampaignExtras(db, campaignId, {
      session_decks: [
        { id: 'theirs', campaign_id: campaignId, title: 'Made there', scenes_json: '[]', updated_at: '2026-05-02T00:00:00.000Z' },
        { id: 'both', campaign_id: campaignId, title: 'New title', scenes_json: '[]', updated_at: '2026-05-03T00:00:00.000Z' },
        { id: 'mine', campaign_id: campaignId, title: 'Older there', scenes_json: '[]', updated_at: '2026-04-01T00:00:00.000Z' }
      ]
    })
    const decks = db.prepare('SELECT id, title FROM session_decks WHERE campaign_id = ? ORDER BY id').all(campaignId)
    expect(decks).toEqual([
      { id: 'both', title: 'New title' },
      { id: 'mine', title: 'Made here' },
      { id: 'theirs', title: 'Made there' }
    ])
  })

  it('merging another device’s notes adds theirs, keeps mine, and takes the newer of a note both changed', () => {
    const note = (id: string, title: string, updatedAt: string) => ({
      id,
      campaign_id: campaignId,
      author_user_id: DM,
      title,
      body_markdown: '',
      visibility: 'dm',
      folder_id: null,
      editor_user_ids: '[]',
      pinned: 0,
      scene_deck_id: null,
      created_at: '2026-06-01T00:00:00.000Z',
      updated_at: updatedAt
    })
    const insert = db.prepare(
      'INSERT INTO notes (id, campaign_id, author_user_id, title, body_markdown, visibility, editor_user_ids, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    insert.run('n-mine', campaignId, DM, 'Mine', '', 'dm', '[]', 0, '2026-06-01T00:00:00.000Z', '2026-06-05T00:00:00.000Z')
    insert.run('n-both', campaignId, DM, 'Old', '', 'dm', '[]', 0, '2026-06-01T00:00:00.000Z', '2026-06-02T00:00:00.000Z')
    svc.mergeCampaignNotes(
      db,
      campaignId,
      [note('n-theirs', 'Theirs', '2026-06-03T00:00:00.000Z'), note('n-both', 'New', '2026-06-04T00:00:00.000Z'), note('n-mine', 'Stale', '2026-06-01T00:00:00.000Z')] as never,
      []
    )
    const titles = db.prepare("SELECT id, title FROM notes WHERE campaign_id = ? AND id LIKE 'n-%' ORDER BY id").all(campaignId)
    expect(titles).toEqual([
      { id: 'n-both', title: 'New' },
      { id: 'n-mine', title: 'Mine' },
      { id: 'n-theirs', title: 'Theirs' }
    ])
  })
})
