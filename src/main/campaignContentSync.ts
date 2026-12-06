import { app, type BrowserWindow } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Database as DatabaseType } from 'better-sqlite3'
import * as relayClient from '@server/relay/relayClient'
import { getRelaySession } from './relayState'
import * as campaignService from '@server/services/campaignService'
import type { NoteRow } from '@server/repositories/noteRepo'
import type { FolderRow } from '@server/repositories/folderRepo'
import { UserRepo } from '@server/repositories/userRepo'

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

// Per campaign, the account copy's version this device last matched (pushed or pulled whole). A copy at any other
// version changed elsewhere since, and a campaign missing here (never synced from this device, or synced by a build
// before this was kept) may hold different things on each side: both get merged rather than one side winning.
function syncBasesPath(): string {
  return join(app.getPath('userData'), 'campaign-sync-bases.json')
}
function syncBases(): Record<string, string> {
  try {
    return existsSync(syncBasesPath()) ? (JSON.parse(readFileSync(syncBasesPath(), 'utf-8')) as Record<string, string>) : {}
  } catch {
    return {}
  }
}
function setSyncBase(campaignId: string, version: string): void {
  const all = syncBases()
  all[campaignId] = version
  try {
    writeFileSync(syncBasesPath(), JSON.stringify(all), 'utf-8')
  } catch {
    /* merged again next time: harmless */
  }
}

function rememberDeleted(campaignId: string): void {
  const deleted = deletedCampaigns()
  deleted.add(campaignId)
  try {
    writeFileSync(deletedPath(), JSON.stringify([...deleted]), 'utf-8')
  } catch {
    /* best-effort — the relay delete still stops it coming back */
  }
}

/**
 * Deletes here the campaigns you deleted on another device: ones this device has synced before (so the account had
 * them) that the account no longer lists. One never synced from here, or with a change of its own waiting to go up,
 * is kept.
 */
function dropDeletedElsewhere(db: DatabaseType, userId: string, onAccount: Array<{ campaignId: string }>, window: BrowserWindow): void {
  const listed = new Set(onAccount.map((c) => c.campaignId))
  const bases = syncBases()
  for (const { id } of campaignService.listDmCampaignVersions(db, userId)) {
    if (listed.has(id) || bases[id] === undefined || pushTimers.has(id)) continue
    if (!campaignService.deleteCampaign(db, id, userId).ok) continue
    rememberDeleted(id)
    seenVersions.delete(id)
    if (!window.isDestroyed()) window.webContents.send('campaign:removed', id)
  }
}

/** After a campaign's deleted: its synced copy goes from the relay, and it's remembered so it's never re-imported. */
export async function forgetCampaign(campaignId: string): Promise<void> {
  const pending = pushTimers.get(campaignId)
  if (pending) clearTimeout(pending)
  pushTimers.delete(campaignId)
  rememberDeleted(campaignId)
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
      pushCampaignIfNewer(db, campaignId, userId).catch((err) => console.error(`[NoteGoblin] Couldn't sync campaign ${campaignId}:`, err))
    }, 1000)
  )
}

/** Fire-and-forget, soft-fails with no relay session. Never pushes before this campaign has ever had `touchCampaignContentVersion` called for it (a campaign with no content_version yet has nothing meaningful to compare or sync). When the account's copy changed on another device since this one last matched it, that copy is merged in first rather than overwritten. */
export async function pushCampaignIfNewer(db: DatabaseType, campaignId: string, userId: string): Promise<void> {
  const session = getRelaySession()
  if (!session) return

  const exported = campaignService.exportCampaignSnapshot(db, campaignId, userId)
  if (!exported.ok) return
  const localVersion = exported.data.campaignJson.contentVersion
  if (!localVersion) return

  const list = await relayClient.listCampaignSnapshots(session.token)
  if (!list.ok) return
  const remote = list.data.find((c) => c.campaignId === campaignId)
  const base = syncBases()[campaignId]
  const remoteMoved = !!remote && remote.updatedAt !== base
  // Nothing new here and the account's copy is the one this device last matched (with its extras): nothing to send.
  if (!remoteMoved && remote?.hasExtras && localVersion === base) return
  if (remote && (remoteMoved || base === undefined)) {
    // Changed on another device too: keep what it added before sending this device's changes over it.
    const full = await relayClient.getCampaignSnapshot(session.token, campaignId)
    if (!full.ok) return
    const rows = localRows(db, userId, full.data)
    campaignService.mergeCampaignNotes(db, campaignId, rows.notes, rows.folders)
    campaignService.mergeCampaignExtras(db, campaignId, full.data.extras)
  }
  // Always past the account's copy, so other devices see it as newer whatever their clocks say.
  const version = new Date(Math.max(Date.now(), remote ? Date.parse(remote.updatedAt) + 1 : 0)).toISOString()
  campaignService.setCampaignContentVersion(db, campaignId, version)
  seenVersions.set(campaignId, version)

  const merged = campaignService.exportCampaignSnapshot(db, campaignId, userId)
  if (!merged.ok) return
  const pushed = await relayClient.setCampaignSnapshot(session.token, campaignId, {
    name: merged.data.campaignJson.name,
    updatedAt: version,
    campaignJson: merged.data.campaignJson,
    notes: merged.data.notes,
    folders: merged.data.folders,
    extras: campaignService.exportCampaignExtras(db, campaignId)
  })
  if (pushed.ok) setSyncBase(campaignId, version)
}

/**
 * Pushes any of your campaigns that changed since last looked, every few seconds: a battle map, quest or world
 * map change marks its campaign changed in the database itself (hostDb.ts's triggers), not through a handler that
 * could schedule a push. The first look covers every campaign, so one that's never synced its extras gets them.
 */
const seenVersions = new Map<string, string>()
const seenMarks = new Map<string, string>()
export function startCampaignPushSweep(me: () => { db: DatabaseType; userId: string } | null, window: BrowserWindow): void {
  let ticks = 0
  const sweep = (): void => {
    const current = getRelaySession() ? me() : null
    if (!current) return
    for (const row of campaignService.listDmCampaignVersions(current.db, current.userId)) {
      // A campaign kept as files: a battle map or deck change shows only in its extras, so it's marked changed here.
      const lastMark = seenMarks.get(row.id)
      seenMarks.set(row.id, row.extrasMark)
      const hasExtras = row.extrasMark.split('|').some((part) => !part.startsWith('0:'))
      if ((lastMark !== undefined && lastMark !== row.extrasMark) || (!row.contentVersion && hasExtras)) {
        row.contentVersion = new Date().toISOString()
        campaignService.setCampaignContentVersion(current.db, row.id, row.contentVersion)
      }
      if (!row.contentVersion || seenVersions.get(row.id) === row.contentVersion) continue
      seenVersions.set(row.id, row.contentVersion)
      schedulePushCampaign(current.db, row.id, current.userId)
    }
    // Every 30 seconds, take in what your other devices changed, so a campaign left open here doesn't fall behind.
    if (++ticks % 6 === 0) void pullAllChanged(current.db, current.userId, window)
  }
  setInterval(sweep, 5000)
}

async function pullAllChanged(db: DatabaseType, userId: string, window: BrowserWindow): Promise<void> {
  const session = getRelaySession()
  if (!session) return
  const list = await relayClient.listCampaignSnapshots(session.token)
  if (!list.ok) return
  dropDeletedElsewhere(db, userId, list.data, window)
  const bases = syncBases()
  const mine = new Set(campaignService.listDmCampaignVersions(db, userId).map((r) => r.id))
  for (const summary of list.data) {
    if (mine.has(summary.campaignId) && summary.updatedAt !== bases[summary.campaignId]) {
      await pullCampaignIfNewer(db, summary.campaignId, userId, window).catch((err) =>
        console.error(`[NoteGoblin] Couldn't take in campaign ${summary.campaignId}:`, err)
      )
    }
  }
}

/**
 * Another device's notes and folders as this one's: each device knows you by its own user id, so whatever the other
 * device's DM wrote becomes yours here, and any other author (a player) gets a user row, which the database insists on.
 * Folders come parents first, for the same reason.
 */
function localRows(
  db: DatabaseType,
  userId: string,
  data: { campaignJson: unknown; notes: unknown[]; folders: unknown[] }
): { notes: NoteRow[]; folders: FolderRow[] } {
  const remoteDm = (data.campaignJson as { dmUserId?: unknown } | null)?.dmUserId
  const users = new UserRepo(db)
  const own = <T extends { author_user_id: string }>(row: T): T => {
    if (!row.author_user_id || row.author_user_id === remoteDm) return { ...row, author_user_id: userId }
    if (row.author_user_id !== userId) users.ensureWithId(row.author_user_id, `Player ${row.author_user_id.slice(0, 4)}`)
    return row
  }
  const folders = data.folders.filter(isFolderRow).map(own)
  const byId = new Map(folders.map((f) => [f.id, f]))
  const depth = (f: FolderRow, seen = 0): number => (f.parent_folder_id && byId.has(f.parent_folder_id) && seen < 50 ? 1 + depth(byId.get(f.parent_folder_id)!, seen + 1) : 0)
  folders.sort((a, b) => depth(a) - depth(b))
  return { notes: data.notes.filter(isNoteRow).map(own), folders }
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
  if (!exported.ok) return
  const localVersion = exported.data.campaignJson.contentVersion ?? ''
  const base = syncBases()[campaignId]
  // Only downloads the copy (which can be megabytes of map pictures) once the list says it changed elsewhere.
  const list = await relayClient.listCampaignSnapshots(session.token)
  const summary = list.ok ? list.data.find((c) => c.campaignId === campaignId) : undefined
  if (!summary || summary.updatedAt === base || (base === undefined && summary.updatedAt <= localVersion)) return

  const remote = await relayClient.getCampaignSnapshot(session.token, campaignId)
  if (!remote.ok) return
  const { notes, folders } = localRows(db, userId, remote.data)

  if (base === undefined || localVersion !== base) {
    // Changed here too (or never matched): keep both sides, then send the merged copy back.
    campaignService.mergeCampaignNotes(db, campaignId, notes, folders)
    campaignService.mergeCampaignExtras(db, campaignId, remote.data.extras)
    schedulePushCampaign(db, campaignId, userId)
  } else {
    const result = campaignService.importCampaignSnapshot(db, campaignId, userId, {
      notes,
      folders,
      contentVersion: remote.data.updatedAt,
      extras: remote.data.extras
    })
    if (!result.ok) return
    seenVersions.set(campaignId, remote.data.updatedAt)
    setSyncBase(campaignId, remote.data.updatedAt)
  }
  if (!window.isDestroyed()) {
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
  dropDeletedElsewhere(db, userId, remoteList.data, window)

  const deleted = deletedCampaigns()
  for (const summary of remoteList.data) {
    if (deleted.has(summary.campaignId)) continue
    // One campaign that won't come in never stops the rest, or the campaign list.
    try {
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
      const { notes, folders } = localRows(db, userId, remote.data)
      const imported = campaignService.importCampaignSnapshot(db, created.id, userId, {
        notes,
        folders,
        contentVersion: remote.data.updatedAt,
        extras: remote.data.extras
      })
      seenVersions.set(created.id, remote.data.updatedAt)
      if (imported.ok && remote.data.extras) setSyncBase(created.id, remote.data.updatedAt)
      if (imported.ok && !window.isDestroyed()) {
        window.webContents.send('ws:campaign-changed', { sessionId: '', campaignId: created.id })
        window.webContents.send('campaign:synced', created.id)
      }
    } catch (err) {
      console.error(`[NoteGoblin] Couldn't bring in campaign ${summary.campaignId}:`, err)
    }
  }
}
