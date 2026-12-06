import { app, type BrowserWindow } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Database as DatabaseType } from 'better-sqlite3'
import * as relayClient from '@server/relay/relayClient'
import { getRelaySession } from './relayState'
import * as campaignService from '@server/services/campaignService'
import type { NoteRow } from '@server/repositories/noteRepo'
import type { FolderRow } from '@server/repositories/folderRepo'

// Campaigns deleted on this computer: never brought back from a synced copy, even one the relay still holds (an
// older relay without the delete, or one that was offline when the campaign was deleted).
function deletedPath(): string {
  return join(app.getPath('userData'), 'deleted-campaigns.json')
}

function deletedCampaigns(): Set<string> {
  try {
    return new Set(existsSync(deletedPath()) ? (JSON.parse(readFileSync(deletedPath(), 'utf-8')) as string[]) : [])
  } catch {
    return new Set()
  }
}

// Campaigns this device has swapped extras (battle maps, session decks...) with the account for. Until then a copy
// at the same version may still hold different extras (two devices that both had the campaign before extras
// synced), so the first exchange merges them instead of trusting the version.
function extrasSyncedPath(): string {
  return join(app.getPath('userData'), 'extras-synced-campaigns.json')
}
function extrasSynced(): Set<string> {
  try {
    return new Set(existsSync(extrasSyncedPath()) ? (JSON.parse(readFileSync(extrasSyncedPath(), 'utf-8')) as string[]) : [])
  } catch {
    return new Set()
  }
}
function markExtrasSynced(campaignId: string): void {
  const all = extrasSynced()
  if (all.has(campaignId)) return
  all.add(campaignId)
  try {
    writeFileSync(extrasSyncedPath(), JSON.stringify([...all]), 'utf-8')
  } catch {
    /* merged again next time: harmless */
  }
}

/** After a campaign's deleted: its synced copy goes from the relay, and it's remembered so it's never re-imported. */
export async function forgetCampaign(campaignId: string): Promise<void> {
  const pending = pushTimers.get(campaignId)
  if (pending) clearTimeout(pending)
  pushTimers.delete(campaignId)
  const deleted = deletedCampaigns()
  deleted.add(campaignId)
  try {
    writeFileSync(deletedPath(), JSON.stringify([...deleted]), 'utf-8')
  } catch {
    /* best-effort — the relay delete below still stops it coming back */
  }
  const session = getRelaySession()
  if (session) await relayClient.removeCampaignSnapshot(session.token, campaignId)
}

// Debounced per campaign, same shape as theme.ts's schedulePrefsPush — a
// burst of note/folder edits collapses into one push instead of one per
// keystroke-adjacent save.
const pushTimers = new Map<string, ReturnType<typeof setTimeout>>()

export function schedulePushCampaign(db: DatabaseType, campaignId: string, userId: string): void {
  const existing = pushTimers.get(campaignId)
  if (existing) clearTimeout(existing)
  pushTimers.set(
    campaignId,
    setTimeout(() => {
      pushTimers.delete(campaignId)
      void pushCampaignIfNewer(db, campaignId, userId)
    }, 1000)
  )
}

/** Fire-and-forget, soft-fails with no relay session. Never pushes before this campaign has ever had `touchCampaignContentVersion` called for it (a campaign with no content_version yet has nothing meaningful to compare or sync) and never pushes over a remote copy that's already at least as new. */
export async function pushCampaignIfNewer(db: DatabaseType, campaignId: string, userId: string): Promise<void> {
  const session = getRelaySession()
  if (!session) return

  const exported = campaignService.exportCampaignSnapshot(db, campaignId, userId)
  if (!exported.ok) return
  const localVersion = exported.data.campaignJson.contentVersion
  if (!localVersion) return

  // The account's list says how new each synced copy is without downloading any of them. A copy from before the
  // rest of the campaign synced (no extras) is pushed again even at the same version, so it gains them.
  const list = await relayClient.listCampaignSnapshots(session.token)
  if (!list.ok) return
  const remote = list.data.find((c) => c.campaignId === campaignId)
  let version = localVersion
  if (!extrasSynced().has(campaignId)) {
    // First exchange: take in what the account has, then push the merged copy as the newest.
    if (remote?.hasExtras) {
      const full = await relayClient.getCampaignSnapshot(session.token, campaignId)
      if (!full.ok) return
      campaignService.mergeCampaignExtras(db, campaignId, full.data.extras)
    }
    version = new Date().toISOString()
    db.prepare('UPDATE campaigns SET content_version = ? WHERE id = ?').run(version, campaignId)
    seenVersions.set(campaignId, version)
  } else if (remote && remote.updatedAt >= localVersion && remote.hasExtras) return

  const pushed = await relayClient.setCampaignSnapshot(session.token, campaignId, {
    name: exported.data.campaignJson.name,
    updatedAt: version,
    campaignJson: exported.data.campaignJson,
    notes: exported.data.notes,
    folders: exported.data.folders,
    extras: campaignService.exportCampaignExtras(db, campaignId)
  })
  if (pushed.ok) markExtrasSynced(campaignId)
}

/**
 * Pushes any of your campaigns that changed since last looked, every few seconds: a battle map, quest or world
 * map change marks its campaign changed in the database itself (hostDb.ts's triggers), not through a handler that
 * could schedule a push. The first look covers every campaign, so one that's never synced its extras gets them.
 */
const seenVersions = new Map<string, string>()
export function startCampaignPushSweep(me: () => { db: DatabaseType; userId: string } | null): void {
  const sweep = (): void => {
    const current = getRelaySession() ? me() : null
    if (!current) return
    const rows = current.db
      .prepare('SELECT id, content_version FROM campaigns WHERE dm_user_id = ? AND content_version IS NOT NULL')
      .all(current.userId) as Array<{ id: string; content_version: string }>
    for (const row of rows) {
      if (seenVersions.get(row.id) === row.content_version) continue
      seenVersions.set(row.id, row.content_version)
      schedulePushCampaign(current.db, row.id, current.userId)
    }
  }
  setInterval(sweep, 5000)
}

function isNoteRow(value: unknown): value is NoteRow {
  return !!value && typeof value === 'object' && typeof (value as NoteRow).id === 'string' && typeof (value as NoteRow).updated_at === 'string'
}

function isFolderRow(value: unknown): value is FolderRow {
  return !!value && typeof value === 'object' && typeof (value as FolderRow).id === 'string' && typeof (value as FolderRow).updated_at === 'string'
}

/**
 * Fire-and-forget, soft-fails with no relay session or no remote snapshot
 * yet. Only replaces local content if the remote copy is strictly newer
 * than what's already here — an already-up-to-date (or ahead) local copy is
 * left untouched, the same timestamp-gated safety this stage was scoped
 * around from the start (see the plan's context on the theme-prefs bug).
 */
export async function pullCampaignIfNewer(
  db: DatabaseType,
  campaignId: string,
  userId: string,
  window: BrowserWindow
): Promise<void> {
  const session = getRelaySession()
  if (!session) return

  const exported = campaignService.exportCampaignSnapshot(db, campaignId, userId)
  const localVersion = (exported.ok && exported.data.campaignJson.contentVersion) || ''
  // Only downloads the copy (which can be megabytes of map pictures) once the list says it's newer.
  const list = await relayClient.listCampaignSnapshots(session.token)
  const summary = list.ok ? list.data.find((c) => c.campaignId === campaignId) : undefined
  if (!summary || summary.updatedAt <= localVersion) return

  const remote = await relayClient.getCampaignSnapshot(session.token, campaignId)
  if (!remote.ok || remote.data.updatedAt <= localVersion) return

  const notes = remote.data.notes.filter(isNoteRow)
  const folders = remote.data.folders.filter(isFolderRow)
  // Before this device's first exchange its own extras are merged with the account's, not replaced (see
  // pushCampaignIfNewer, which then pushes the merged copy).
  const firstExchange = !extrasSynced().has(campaignId)
  const result = campaignService.importCampaignSnapshot(db, campaignId, userId, {
    notes,
    folders,
    contentVersion: remote.data.updatedAt,
    extras: firstExchange ? undefined : remote.data.extras
  })
  if (firstExchange) campaignService.mergeCampaignExtras(db, campaignId, remote.data.extras)
  else seenVersions.set(campaignId, remote.data.updatedAt)
  if (result.ok && !window.isDestroyed()) {
    window.webContents.send('ws:campaign-changed', { sessionId: '', campaignId })
    window.webContents.send('campaign:synced', campaignId)
  }
}

function extractCreatedAt(campaignJson: unknown): string {
  if (campaignJson && typeof campaignJson === 'object' && typeof (campaignJson as { createdAt?: unknown }).createdAt === 'string') {
    return (campaignJson as { createdAt: string }).createdAt
  }
  return new Date().toISOString()
}

/**
 * Finds campaigns synced to the relay under this account that this device
 * has never seen before, creates a local shell for each (same id, so it's
 * recognized as the same campaign going forward — see
 * createCampaignShellWithId), and pulls its full content in immediately.
 * Called whenever the campaign list is opened (see registerIpc.ts's
 * `campaigns:list`) — awaited there, so a freshly-discovered campaign is
 * already present by the time the list is returned, no extra event/refetch
 * plumbing needed. Fire-and-forget-safe on its own (soft-fails with no
 * relay session), but callers that want the discovered campaign to show up
 * in the very next response should await it.
 */
export async function discoverAndSyncCampaigns(db: DatabaseType, userId: string, window: BrowserWindow): Promise<void> {
  const session = getRelaySession()
  if (!session) return

  const remoteList = await relayClient.listCampaignSnapshots(session.token)
  if (!remoteList.ok) return

  const deleted = deletedCampaigns()
  for (const summary of remoteList.data) {
    if (deleted.has(summary.campaignId)) continue
    const existing = campaignService.exportCampaignSnapshot(db, summary.campaignId, userId)
    // ok → already known locally, nothing to discover. status 403 → a row
    // with this id already exists locally under a different DM, which
    // shouldn't happen for our own account's synced campaigns — skip
    // defensively rather than risk colliding with someone else's data.
    if (existing.ok || (!existing.ok && existing.status === 403)) continue

    const remote = await relayClient.getCampaignSnapshot(session.token, summary.campaignId)
    if (!remote.ok) continue

    const created = campaignService.createCampaignShellWithId(
      db,
      summary.campaignId,
      remote.data.name,
      userId,
      extractCreatedAt(remote.data.campaignJson)
    )
    const notes = remote.data.notes.filter(isNoteRow)
    const folders = remote.data.folders.filter(isFolderRow)
    const imported = campaignService.importCampaignSnapshot(db, created.id, userId, {
      notes,
      folders,
      contentVersion: remote.data.updatedAt,
      extras: remote.data.extras
    })
    seenVersions.set(created.id, remote.data.updatedAt)
    if (imported.ok && remote.data.extras) markExtrasSynced(created.id)
    if (imported.ok && !window.isDestroyed()) {
      window.webContents.send('ws:campaign-changed', { sessionId: '', campaignId: created.id })
      window.webContents.send('campaign:synced', created.id)
    }
  }
}
