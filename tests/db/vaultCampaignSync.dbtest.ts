import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

// A campaign kept as files (local file storage) syncs with your account like one kept in the database: its version
// lives in its campaign.json, not the campaigns table (src/main/campaignContentSync.ts).

const userData = mkdtempSync(join(tmpdir(), 'notegoblin-vaultsync-'))
vi.mock('electron', () => ({ app: { getPath: () => userData } }))
vi.mock('../../src/main/relayState', () => ({ getRelaySession: () => ({ token: 't' }) }))

type Stored = { name: string; updatedAt: string; campaignJson: unknown; notes: unknown[]; folders: unknown[]; extras?: Record<string, unknown[]> }
const account = new Map<string, Stored>()
vi.mock('../../src/server/relay/relayClient', () => ({
  listCampaignSnapshots: async () => ({
    ok: true,
    data: [...account].map(([campaignId, s]) => ({ campaignId, name: s.name, updatedAt: s.updatedAt, hasExtras: !!s.extras }))
  }),
  getCampaignSnapshot: async (_t: string, id: string) => {
    const s = account.get(id)
    return s ? { ok: true, data: structuredClone(s) } : { ok: false, status: 404, error: 'Not found' }
  },
  setCampaignSnapshot: async (_t: string, id: string, s: Stored) => {
    account.set(id, structuredClone(s))
    return { ok: true, data: { ok: true } }
  },
  removeCampaignSnapshot: async () => ({ ok: true, data: { ok: true } })
}))

const { getHostDb } = await import('../../src/server/db/hostDb')
const { initVaultConfig, setVaultPath } = await import('../../src/server/files/vaultConfig')
const { UserRepo } = await import('../../src/server/repositories/userRepo')
const svc = await import('../../src/server/services/campaignService')
const sync = await import('../../src/main/campaignContentSync')

const DM = 'vault-dm'

describe('file-storage campaign sync', () => {
  initVaultConfig(userData)
  setVaultPath(mkdtempSync(join(tmpdir(), 'notegoblin-vault-')))
  afterAll(() => setVaultPath(null))
  const db = getHostDb(mkdtempSync(join(tmpdir(), 'notegoblin-vaultdb-')))
  new UserRepo(db).ensureWithId(DM, 'Vault DM')
  const created = svc.createCampaign(db, DM, 'Vault Campaign')
  if (!created.ok) throw new Error(created.error)
  const campaignId = created.data.id
  const decks = (): string[] =>
    (db.prepare('SELECT title FROM session_decks WHERE campaign_id = ? ORDER BY title').all(campaignId) as Array<{ title: string }>).map((d) => d.title)
  const window = { isDestroyed: () => false, webContents: { send: vi.fn() } } as never

  it('pushes a session deck made here, and a later one', async () => {
    vi.useFakeTimers()
    sync.startCampaignPushSweep(() => ({ db, userId: DM }), window)
    db.prepare("INSERT INTO session_decks (id, campaign_id, title) VALUES ('here', ?, 'Made here')").run(campaignId)
    await vi.advanceTimersByTimeAsync(7000)
    expect(account.get(campaignId)?.extras?.session_decks?.map((d) => (d as { title: string }).title)).toEqual(['Made here'])
    db.prepare("INSERT INTO session_decks (id, campaign_id, title) VALUES ('later', ?, 'Later here')").run(campaignId)
    await vi.advanceTimersByTimeAsync(7000)
    vi.useRealTimers()
    const stored = account.get(campaignId)
    expect(stored?.extras?.session_decks?.map((d) => (d as { title: string }).title).sort()).toEqual(['Later here', 'Made here'])
  })

  it('pulls a session deck made on another device', async () => {
    const stored = account.get(campaignId)!
    stored.extras!.session_decks.push({ id: 'there', campaign_id: campaignId, title: 'Made there', scenes_json: '[]', updated_at: '2030-01-01T00:00:00.000Z' })
    stored.updatedAt = '2030-01-01T00:00:00.000Z'
    await sync.pullCampaignIfNewer(db, campaignId, DM, window)
    expect(decks()).toEqual(['Later here', 'Made here', 'Made there'])
  })
})

describe('a campaign from another device', () => {
  it('comes in although that device knows you, and its players, by other ids', async () => {
    setVaultPath(null)
    const db = getHostDb(mkdtempSync(join(tmpdir(), 'notegoblin-otherdb-')))
    const me = 'me-here'
    new UserRepo(db).ensureWithId(me, 'Me Here')
    const at = '2031-01-01T00:00:00.000Z'
    const row = { campaign_id: 'x', visibility: 'shared', created_at: at, updated_at: at }
    account.set('from-elsewhere', {
      name: 'From Elsewhere',
      updatedAt: at,
      campaignJson: { dmUserId: 'me-there', createdAt: at },
      folders: [
        { ...row, id: 'child', name: 'Child', author_user_id: 'me-there', parent_folder_id: 'parent' },
        { ...row, id: 'parent', name: 'Parent', author_user_id: 'me-there', parent_folder_id: null }
      ],
      notes: [
        { ...row, id: 'n1', title: 'Mine', body_markdown: '', folder_id: 'child', author_user_id: 'me-there', editor_user_ids: '[]', pinned: 0, scene_deck_id: null },
        { ...row, id: 'n2', title: 'A player’s', body_markdown: '', folder_id: null, author_user_id: 'a-player', editor_user_ids: '[]', pinned: 0, scene_deck_id: null }
      ],
      extras: { session_decks: [] }
    })
    await sync.discoverAndSyncCampaigns(db, me, { isDestroyed: () => false, webContents: { send: vi.fn() } } as never)
    const notes = db.prepare("SELECT id, author_user_id FROM notes WHERE campaign_id = 'from-elsewhere' ORDER BY id").all()
    expect(notes).toEqual([
      { id: 'n1', author_user_id: me },
      { id: 'n2', author_user_id: 'a-player' }
    ])
  })
})
