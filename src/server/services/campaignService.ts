import type { Database as DatabaseType } from 'better-sqlite3'
import { CampaignRepo, type CampaignRole, type CampaignRow } from '../repositories/campaignRepo'
import { NoteRepo, type NoteRow } from '../repositories/noteRepo'
import { FolderRepo, type FolderRow } from '../repositories/folderRepo'
import { MessageRepo, type MessageRow } from '../repositories/messageRepo'
import { CalendarRepo, type CalendarRow } from '../repositories/calendarRepo'
import { VehiclesRepo } from '../repositories/vehiclesRepo'
import { normalizeQuests, questsForPlayer, type CampaignQuests } from '@shared/quests'
import { applyStashChange, normalizeStash, type CampaignStash } from '@shared/stash'
import { endSessionLog, normalizeSessionLog, sessionLogForPlayer, type SessionLog } from '@shared/sessionLog'
import { normalizeReputation, reputationForPlayer, type CampaignReputation } from '@shared/reputation'
import { mapsForPlayer, normalizeMaps, type CampaignMaps, type WorldMapDoc } from '@shared/worldMap'
import { imageIdOf } from '@shared/battleMap'
import { randomUUID } from 'node:crypto'
import { campaignVehiclesSchema, vehiclesForPlayer, type CampaignVehicles } from '@shared/vehicles'
import { normalizeBattleLibrary, type BattleLibrary } from '@shared/battleMap'
import { CampaignPackRepo, type EnabledPack } from '../repositories/packRepo'
import { dependents, enableProblems } from '@shared/content/packFiles'
import { contentPackSchema } from '@shared/content/schema'
import { SessionDeckRepo, type SessionDeckRow } from '../repositories/sessionDeckRepo'
import { UserRepo } from '../repositories/userRepo'
import { applyBoardChange, normalizeBoards, type BoardActor, type CampaignBoards } from '@shared/boards'
import { mergeHiddenBlocks, sceneVisibleTo, stripDmAsides, unmarkHiddenBlocks, type SessionScene, readScene } from '@shared/sessionDeck'
import { getVaultPath } from '../files/vaultConfig'
import { CampaignFileRepo, NoteFileRepo, FolderFileRepo } from '../files/vaultStore'
import {
  defaultCalendarConfig,
  generateWeatherSeed,
  SEASON_CLIMATE_PRESETS,
  type CalendarConfig,
  type CalendarWeekday,
  type CalendarMonth,
  type CalendarLeapRule,
  type CalendarEra,
  type CalendarDate,
  type CalendarSeason,
  type CalendarLocation,
  type CalendarClimate,
  type CalendarLocationClimateOverride,
  type CalendarDayNote,
  type CalendarMoon,
  type CalendarEvent, eventOccursOnDate } from '@shared/calendar'

/**
 * Campaign/note logic shared by two callers: the host's HTTP API (for remote
 * players, only reachable while hosting is on) and the main process's direct
 * in-process path (for the DM working on their own table, which shouldn't
 * require the network server to be running at all). Both operate on the same
 * host SQLite file, so nothing needs to sync between them.
 */

/**
 * Campaigns/notes/folders switch to file-backed storage the moment a vault
 * folder is configured (see vaultConfig.ts) — everything below stays
 * unaware of which one it's actually talking to, since CampaignFileRepo/
 * NoteFileRepo/FolderFileRepo return rows shaped exactly like their SQLite
 * counterparts. The one exception is the active-campaign pointer
 * (host_state) and users, which always stay in SQLite regardless of vault
 * mode — see getActiveCampaign/setActiveCampaign/joinActiveCampaign below,
 * which use `db`'s own CampaignRepo directly for that pointer rather than
 * going through makeCampaignRepo.
 */
interface CampaignRepoLike {
  list(): CampaignRow[]
  findById(id: string): CampaignRow | undefined
  create(name: string, dmUserId: string, existingId?: string, createdAt?: string): CampaignRow
  update(id: string, name: string): CampaignRow | undefined
  remove(id: string): void
  addMember(campaignId: string, userId: string, role: CampaignRole): void
  getRole(campaignId: string, userId: string): CampaignRole | null
  listMembers(campaignId: string): Array<{ userId: string; role: CampaignRole }>
  touchContentVersion(id: string, timestamp: string): void
}

interface NoteRepoLike {
  listVisibleTo(campaignId: string, userId: string): NoteRow[]
  listAll(campaignId: string): NoteRow[]
  findById(id: string): NoteRow | undefined
  create(input: {
    campaignId: string
    authorUserId: string
    title: string
    bodyMarkdown: string
    visibility: NoteRow['visibility']
    folderId: string | null
    sceneDeckId?: string | null
  }): NoteRow
  update(
    id: string,
    input: {
      title?: string
      bodyMarkdown?: string
      folderId?: string | null
      visibility?: NoteRow['visibility']
      editorUserIds?: string[]
      pinned?: boolean
    }
  ): NoteRow | undefined
  upsertWithId(
    id: string,
    input: {
      campaignId: string
      authorUserId: string
      title: string
      bodyMarkdown: string
      visibility: NoteRow['visibility']
      folderId: string | null
      editorUserIds: string[]
      pinned: boolean
      sceneDeckId: string | null
      createdAt: string
      updatedAt: string
    }
  ): NoteRow
  remove(id: string): void
}

interface FolderRepoLike {
  listVisibleTo(campaignId: string, userId: string): FolderRow[]
  listAll(campaignId: string): FolderRow[]
  findById(id: string): FolderRow | undefined
  create(input: {
    campaignId: string
    authorUserId: string
    name: string
    parentFolderId: string | null
    visibility: FolderRow['visibility']
  }): FolderRow
  update(id: string, input: { name?: string; parentFolderId?: string | null }): FolderRow | undefined
  upsertWithId(
    id: string,
    input: {
      campaignId: string
      authorUserId: string
      name: string
      parentFolderId: string | null
      visibility: FolderRow['visibility']
      createdAt: string
      updatedAt: string
    }
  ): FolderRow
  setVisibilityCascade(rootId: string, visibility: FolderRow['visibility']): void
  remove(id: string): void
}

function makeCampaignRepo(db: DatabaseType): CampaignRepoLike {
  return getVaultPath() ? new CampaignFileRepo() : new CampaignRepo(db)
}

function makeNoteRepo(db: DatabaseType): NoteRepoLike {
  return getVaultPath() ? new NoteFileRepo() : new NoteRepo(db)
}

function makeFolderRepo(db: DatabaseType): FolderRepoLike {
  return getVaultPath() ? new FolderFileRepo() : new FolderRepo(db)
}

export interface CampaignJson {
  id: string
  name: string
  dmUserId: string
  dmDisplayName: string
  createdAt: string
  myRole: 'dm' | 'player' | null
}

export interface NoteJson {
  /** A scene's own label for a player's hidden parts (see SessionScene.hiddenLabel). */
  hiddenLabel?: string
  id: string
  campaignId: string
  authorUserId: string
  authorDisplayName: string
  title: string
  bodyMarkdown: string
  visibility: 'dm' | 'shared' | 'private'
  folderId: string | null
  /** userIds (besides the author) allowed to edit this note's title/body — granted by the author only. */
  editorUserIds: string[]
  pinned: boolean
  /** Set only when this note is actually a session-deck scene (see shared/sessionDeck.ts) — hides it from the normal note sidebar tree client-side. */
  sceneDeckId: string | null
  createdAt: string
  updatedAt: string
}

export interface FolderJson {
  id: string
  campaignId: string
  authorUserId: string
  authorDisplayName: string
  name: string
  parentFolderId: string | null
  visibility: 'dm' | 'shared' | 'private'
  createdAt: string
  updatedAt: string
}

export interface MessageJson {
  id: string
  campaignId: string
  channel: 'party' | 'whisper'
  senderUserId: string
  senderDisplayName: string
  /** Only set for a 'whisper' — the other side of the DM<->one-player thread. Null for 'party'. */
  recipientUserId: string | null
  body: string
  createdAt: string
}

export type ServiceResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

function toCampaignJson(
  userRepo: UserRepo,
  campaignRepo: CampaignRepoLike,
  row: CampaignRow,
  viewerUserId: string
): CampaignJson {
  const dm = userRepo.findById(row.dm_user_id)
  return {
    id: row.id,
    name: row.name,
    dmUserId: row.dm_user_id,
    dmDisplayName: dm?.display_name ?? 'Unknown',
    createdAt: row.created_at,
    myRole: campaignRepo.getRole(row.id, viewerUserId)
  }
}

function parseEditorUserIds(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/**
 * `canSeeHidden`: the viewer is the note's author or the DM. Anyone else
 * (`viewerId`) gets the note with the `::` hidden blocks they aren't named on
 * taken out (see shared/sessionDeck.ts), on every read path that can return
 * this row.
 */
function toNoteJson(userRepo: UserRepo, row: NoteRow, canSeeHidden: boolean, viewerId?: string, scene?: SessionScene): NoteJson {
  const author = userRepo.findById(row.author_user_id)
  // A scene can have players' own hidden parts read as plain text, or labelled its own way.
  const body = canSeeHidden ? row.body_markdown : stripDmAsides(row.body_markdown, viewerId)
  return {
    ...(scene?.hiddenLabel && !canSeeHidden ? { hiddenLabel: scene.hiddenLabel } : {}),
    id: row.id,
    campaignId: row.campaign_id,
    authorUserId: row.author_user_id,
    authorDisplayName: author?.display_name ?? 'Unknown',
    title: row.title,
    bodyMarkdown: !canSeeHidden && scene?.hiddenNotice === false ? unmarkHiddenBlocks(body) : body,
    visibility: row.visibility,
    folderId: row.folder_id,
    editorUserIds: parseEditorUserIds(row.editor_user_ids),
    pinned: !!row.pinned,
    sceneDeckId: row.scene_deck_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function toMessageJson(userRepo: UserRepo, row: MessageRow): MessageJson {
  const sender = userRepo.findById(row.sender_user_id)
  return {
    id: row.id,
    campaignId: row.campaign_id,
    channel: row.channel,
    senderUserId: row.sender_user_id,
    senderDisplayName: sender?.display_name ?? 'Unknown',
    recipientUserId: row.recipient_user_id,
    body: row.body,
    createdAt: row.created_at
  }
}

function toFolderJson(userRepo: UserRepo, row: FolderRow): FolderJson {
  const author = userRepo.findById(row.author_user_id)
  return {
    id: row.id,
    campaignId: row.campaign_id,
    authorUserId: row.author_user_id,
    authorDisplayName: author?.display_name ?? 'Unknown',
    name: row.name,
    parentFolderId: row.parent_folder_id,
    visibility: row.visibility,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/** A note/folder's folderId must point at a real folder in the same campaign with matching visibility — otherwise a 'dm' note could hide inside a 'shared' folder (or vice versa) and leak across the visibility boundary. */
function validateFolderId(
  folderRepo: FolderRepoLike,
  campaignId: string,
  visibility: 'dm' | 'shared' | 'private',
  folderId: string | null
): { error: string } | { ok: true } {
  if (folderId === null) return { ok: true }
  const folder = folderRepo.findById(folderId)
  if (!folder || folder.campaign_id !== campaignId) return { error: 'Folder not found.' }
  if (folder.visibility !== visibility) return { error: 'A note can only live in a folder of the same visibility.' }
  return { ok: true }
}

/** Walks up from `startFolderId` through parent_folder_id — true if `candidateId` is `startFolderId` itself or any ancestor of it. Used to stop a folder being dragged into its own subtree. */
function isSelfOrDescendant(folderRepo: FolderRepoLike, candidateId: string, startFolderId: string): boolean {
  let current: string | null = startFolderId
  while (current) {
    if (current === candidateId) return true
    current = folderRepo.findById(current)?.parent_folder_id ?? null
  }
  return false
}

export function listCampaigns(db: DatabaseType, viewerUserId: string): ServiceResult<CampaignJson[]> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const rows = campaignRepo.list()
  return { ok: true, data: rows.map((row) => toCampaignJson(userRepo, campaignRepo, row, viewerUserId)) }
}

export function createCampaign(
  db: DatabaseType,
  dmUserId: string,
  name: string
): ServiceResult<CampaignJson> {
  if (typeof name !== 'string' || name.trim().length < 2) {
    return { ok: false, status: 400, error: 'Give your campaign a name (2+ characters).' }
  }
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const row = campaignRepo.create(name.trim(), dmUserId)
  return { ok: true, data: toCampaignJson(userRepo, campaignRepo, row, dmUserId) }
}

/** Only the DM (campaign owner) can rename their own campaign. */
export function renameCampaign(
  db: DatabaseType,
  campaignId: string,
  userId: string,
  name: string
): ServiceResult<CampaignJson> {
  if (typeof name !== 'string' || name.trim().length < 2) {
    return { ok: false, status: 400, error: 'Give your campaign a name (2+ characters).' }
  }
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const row = campaignRepo.findById(campaignId)
  if (!row) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (row.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can rename this campaign.' }
  const updated = campaignRepo.update(campaignId, name.trim())
  if (!updated) return { ok: false, status: 404, error: 'Campaign not found.' }
  return { ok: true, data: toCampaignJson(userRepo, campaignRepo, updated, userId) }
}

/** Only the DM (campaign owner) can delete their own campaign — irreversible, everything in it (notes, folders, characters, messages, initiative) goes with it. The client is expected to have already confirmed with the user. */
export function deleteCampaign(db: DatabaseType, campaignId: string, userId: string): ServiceResult<void> {
  const campaignRepo = makeCampaignRepo(db)
  const row = campaignRepo.findById(campaignId)
  if (!row) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (row.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can delete this campaign.' }
  campaignRepo.remove(campaignId)
  // Characters/initiative/messages always stay in SQLite regardless of vault
  // mode (see the file-storage note atop this file) — in SQLite mode the
  // campaigns row's own ON DELETE CASCADE already cleaned these up, so this
  // is a harmless no-op there; in vault mode campaignRepo.remove() only
  // deleted the vault folder, so this is the only place these actually get
  // cleaned up.
  db.prepare('DELETE FROM characters WHERE campaign_id = ?').run(campaignId)
  db.prepare('DELETE FROM initiative_entries WHERE campaign_id = ?').run(campaignId)
  db.prepare('DELETE FROM messages WHERE campaign_id = ?').run(campaignId)
  db.prepare('DELETE FROM campaign_calendars WHERE campaign_id = ?').run(campaignId)
  new VehiclesRepo(db).remove(campaignId)
  db.prepare('DELETE FROM campaign_quests WHERE campaign_id = ?').run(campaignId)
  db.prepare('DELETE FROM campaign_stash WHERE campaign_id = ?').run(campaignId)
  db.prepare('DELETE FROM campaign_session_logs WHERE campaign_id = ?').run(campaignId)
  db.prepare('DELETE FROM campaign_reputation WHERE campaign_id = ?').run(campaignId)
  db.prepare('DELETE FROM campaign_maps WHERE campaign_id = ?').run(campaignId)
  db.prepare('DELETE FROM campaign_map_images WHERE campaign_id = ?').run(campaignId)
  db.prepare('DELETE FROM campaign_battlemaps WHERE campaign_id = ?').run(campaignId)
  new CampaignPackRepo(db).removeAll(campaignId)
  db.prepare('DELETE FROM session_decks WHERE campaign_id = ?').run(campaignId)
  return { ok: true, data: undefined }
}

export function joinCampaign(
  db: DatabaseType,
  campaignId: string,
  userId: string
): ServiceResult<CampaignJson> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const row = campaignRepo.findById(campaignId)
  if (!row) return { ok: false, status: 404, error: 'Campaign not found.' }
  campaignRepo.addMember(row.id, userId, 'player')
  return { ok: true, data: toCampaignJson(userRepo, campaignRepo, row, userId) }
}

/** Whatever campaign the DM currently has open — `null` if they haven't opened one (or aren't hosting anything yet). Not membership-gated: this is the discovery step a connecting player uses *before* they're necessarily a member of anything. The active-campaign pointer itself (host_state) always stays in SQLite regardless of vault mode — it's local app state, not campaign content — so it goes through `db`'s own CampaignRepo directly rather than makeCampaignRepo. */
export function getActiveCampaign(db: DatabaseType, viewerUserId: string): ServiceResult<CampaignJson | null> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const activeId = new CampaignRepo(db).getActiveCampaignId()
  if (!activeId) return { ok: true, data: null }
  const row = campaignRepo.findById(activeId)
  if (!row) return { ok: true, data: null }
  return { ok: true, data: toCampaignJson(userRepo, campaignRepo, row, viewerUserId) }
}

/** Only the DM (campaign owner) decides what "the table" currently is — this is what the CampaignSwitcher calls whenever the DM's own active campaign changes. */
export function setActiveCampaign(
  db: DatabaseType,
  campaignId: string,
  userId: string
): ServiceResult<CampaignJson> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const row = campaignRepo.findById(campaignId)
  if (!row) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (row.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can set the active campaign.' }
  new CampaignRepo(db).setActiveCampaignId(row.id)
  return { ok: true, data: toCampaignJson(userRepo, campaignRepo, row, userId) }
}

/** A connecting player's one-step join — auto-adds them to whatever campaign the DM currently has active, instead of making them pick one from a list. */
export function joinActiveCampaign(db: DatabaseType, userId: string): ServiceResult<CampaignJson> {
  const activeId = new CampaignRepo(db).getActiveCampaignId()
  if (!activeId) return { ok: false, status: 404, error: "The DM hasn't started a session yet." }
  return joinCampaign(db, activeId, userId)
}

/**
 * Full, unredacted snapshot of a campaign's own notes/folders/metadata for
 * cross-device sync (see src/main/campaignContentSync.ts) — DM-only, and
 * deliberately bypasses listVisibleTo/toNoteJson's viewer-scoped redaction:
 * syncing your own campaign to your own other device needs every row
 * exactly as stored, not what one particular viewer would be shown.
 */
export interface CampaignContentSnapshot {
  campaignJson: { id: string; name: string; dmUserId: string; createdAt: string; contentVersion: string | null }
  notes: NoteRow[]
  folders: FolderRow[]
}

export function exportCampaignSnapshot(db: DatabaseType, campaignId: string, userId: string): ServiceResult<CampaignContentSnapshot> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can sync this campaign.' }
  const noteRepo = makeNoteRepo(db)
  const folderRepo = makeFolderRepo(db)
  return {
    ok: true,
    data: {
      campaignJson: {
        id: campaign.id,
        name: campaign.name,
        dmUserId: campaign.dm_user_id,
        createdAt: campaign.created_at,
        contentVersion: campaign.content_version
      },
      notes: noteRepo.listAll(campaign.id),
      folders: folderRepo.listAll(campaign.id)
    }
  }
}

/**
 * The rest of a campaign besides its notes and folders, synced alongside them (src/main/campaignContentSync.ts):
 * every per-campaign table, as raw rows. A change to any of them marks the campaign changed (hostDb.ts's triggers).
 */
export const CAMPAIGN_EXTRA_TABLES = [
  'campaign_battlemaps',
  'campaign_quests',
  'campaign_stash',
  'campaign_session_logs',
  'campaign_boards',
  'campaign_reputation',
  'campaign_maps',
  'campaign_map_images',
  'campaign_vehicles',
  'campaign_calendars',
  'campaign_packs',
  'session_decks'
] as const

export type CampaignExtras = Partial<Record<(typeof CAMPAIGN_EXTRA_TABLES)[number], Array<Record<string, unknown>>>>

export function exportCampaignExtras(db: DatabaseType, campaignId: string): CampaignExtras {
  const extras: CampaignExtras = {}
  for (const table of CAMPAIGN_EXTRA_TABLES) {
    extras[table] = db.prepare(`SELECT * FROM ${table} WHERE campaign_id = ?`).all(campaignId) as Array<Record<string, unknown>>
  }
  return extras
}

/**
 * Your campaigns' content versions, wherever they're kept. A campaign kept as files has no row in `campaigns`, so its
 * version is in its campaign.json; extrasMark (files only) changes whenever its battle maps, session decks and the
 * rest change, which the database's change triggers can't report for it.
 */
export function listDmCampaignVersions(db: DatabaseType, userId: string): Array<{ id: string; contentVersion: string | null; extrasMark: string }> {
  const files = !!getVaultPath()
  return makeCampaignRepo(db)
    .list()
    .filter((c) => c.dm_user_id === userId)
    .map((c) => ({ id: c.id, contentVersion: c.content_version, extrasMark: files ? extrasMark(db, c.id) : '' }))
}

function extrasMark(db: DatabaseType, campaignId: string): string {
  return CAMPAIGN_EXTRA_TABLES.map((table) => {
    const hasUpdatedAt = (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some((c) => c.name === 'updated_at')
    const row = db.prepare(`SELECT COUNT(*) AS n${hasUpdatedAt ? ', MAX(updated_at) AS at' : ''} FROM ${table} WHERE campaign_id = ?`).get(campaignId) as {
      n: number
      at?: string | null
    }
    return `${row.n}:${row.at ?? ''}`
  }).join('|')
}

/** Sets a campaign's content version wherever it's kept. */
export function setCampaignContentVersion(db: DatabaseType, campaignId: string, version: string): void {
  makeCampaignRepo(db).touchContentVersion(campaignId, version)
}

/** Replaces each table the pulled extras carry; a table they don't mention (an older app's push) is left alone. */
function importCampaignExtras(db: DatabaseType, campaignId: string, extras: unknown): void {
  if (!extras || typeof extras !== 'object') return
  for (const table of CAMPAIGN_EXTRA_TABLES) {
    const rows = (extras as Record<string, unknown>)[table]
    if (!Array.isArray(rows)) continue
    // Only this table's real columns: the rows come back from the relay, so nothing else goes into the SQL.
    const columns = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name))
    db.prepare(`DELETE FROM ${table} WHERE campaign_id = ?`).run(campaignId)
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue
      const entries = Object.entries({ ...(row as Record<string, unknown>), campaign_id: campaignId }).filter(([k]) => columns.has(k))
      db.prepare(`INSERT OR REPLACE INTO ${table} (${entries.map(([k]) => k).join(', ')}) VALUES (${entries.map(() => '?').join(', ')})`).run(
        ...entries.map(([, v]) => v)
      )
    }
  }
}

/**
 * A device's first sync of a campaign's extras when the account already has some: both copies kept, row by row
 * (a session deck only one side has survives), and where both have the same row the newer one wins (the account's
 * copy if the table has no updated_at). Nothing local is deleted. Marks the campaign changed (the triggers).
 */
export function mergeCampaignExtras(db: DatabaseType, campaignId: string, extras: unknown): void {
  if (!extras || typeof extras !== 'object') return
  db.transaction(() => {
    for (const table of CAMPAIGN_EXTRA_TABLES) {
      const rows = (extras as Record<string, unknown>)[table]
      if (!Array.isArray(rows)) continue
      const info = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string; pk: number }>
      const columns = new Set(info.map((c) => c.name))
      const keys = info.filter((c) => c.pk > 0).map((c) => c.name)
      for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue
        const row: Record<string, unknown> = { ...(raw as Record<string, unknown>), campaign_id: campaignId }
        const local = db.prepare(`SELECT * FROM ${table} WHERE ${keys.map((k) => `${k} = ?`).join(' AND ')}`).get(...keys.map((k) => row[k])) as
          | Record<string, unknown>
          | undefined
        if (local && columns.has('updated_at') && String(local.updated_at ?? '') >= String(row.updated_at ?? '')) continue
        const entries = Object.entries(row).filter(([k]) => columns.has(k))
        db.prepare(`INSERT OR REPLACE INTO ${table} (${entries.map(([k]) => k).join(', ')}) VALUES (${entries.map(() => '?').join(', ')})`).run(
          ...entries.map(([, v]) => v)
        )
      }
    }
  })()
}

/** Brings in another device's notes and folders beside this one's: missing ones are added, and where both have one the newer wins. Nothing is removed. */
export function mergeCampaignNotes(db: DatabaseType, campaignId: string, notes: NoteRow[], folders: FolderRow[]): void {
  const noteRepo = makeNoteRepo(db)
  const folderRepo = makeFolderRepo(db)
  for (const folder of folders) {
    const local = folderRepo.findById(folder.id)
    if (local && (local.campaign_id !== campaignId || local.updated_at >= folder.updated_at)) continue
    folderRepo.upsertWithId(folder.id, {
      campaignId,
      authorUserId: folder.author_user_id,
      name: folder.name,
      parentFolderId: folder.parent_folder_id,
      visibility: folder.visibility,
      createdAt: folder.created_at,
      updatedAt: folder.updated_at
    })
  }
  for (const note of notes) {
    const local = noteRepo.findById(note.id)
    if (local && (local.campaign_id !== campaignId || local.updated_at >= note.updated_at)) continue
    noteRepo.upsertWithId(note.id, {
      campaignId,
      authorUserId: note.author_user_id,
      title: note.title,
      bodyMarkdown: note.body_markdown,
      visibility: note.visibility,
      folderId: note.folder_id,
      editorUserIds: JSON.parse(note.editor_user_ids || '[]'),
      pinned: !!note.pinned,
      sceneDeckId: note.scene_deck_id,
      createdAt: note.created_at,
      updatedAt: note.updated_at
    })
  }
}

/**
 * Reconciles local notes/folders for a campaign to exactly match a pulled
 * snapshot: upserts everything present remotely (preserving ids and
 * timestamps from the snapshot, not stamping "now"), then deletes any local
 * note/folder for this campaign that isn't in the snapshot — a full
 * replace, not a merge, since the snapshot is meant to represent the
 * complete state as of `updatedAt` (see campaignContentSync.ts's timestamp
 * gate, which only calls this when the snapshot is confirmed newer). Same
 * DM-only gate as exportCampaignSnapshot.
 */
export function importCampaignSnapshot(
  db: DatabaseType,
  campaignId: string,
  userId: string,
  snapshot: { notes: NoteRow[]; folders: FolderRow[]; contentVersion: string; extras?: unknown }
): ServiceResult<void> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can sync this campaign.' }
  const noteRepo = makeNoteRepo(db)
  const folderRepo = makeFolderRepo(db)

  const remoteFolderIds = new Set(snapshot.folders.map((f) => f.id))
  const remoteNoteIds = new Set(snapshot.notes.map((n) => n.id))

  for (const folder of snapshot.folders) {
    folderRepo.upsertWithId(folder.id, {
      campaignId: campaign.id,
      authorUserId: folder.author_user_id,
      name: folder.name,
      parentFolderId: folder.parent_folder_id,
      visibility: folder.visibility,
      createdAt: folder.created_at,
      updatedAt: folder.updated_at
    })
  }
  for (const note of snapshot.notes) {
    noteRepo.upsertWithId(note.id, {
      campaignId: campaign.id,
      authorUserId: note.author_user_id,
      title: note.title,
      bodyMarkdown: note.body_markdown,
      visibility: note.visibility,
      folderId: note.folder_id,
      editorUserIds: JSON.parse(note.editor_user_ids || '[]'),
      pinned: !!note.pinned,
      sceneDeckId: note.scene_deck_id,
      createdAt: note.created_at,
      updatedAt: note.updated_at
    })
  }

  for (const existing of folderRepo.listAll(campaign.id)) {
    if (!remoteFolderIds.has(existing.id)) folderRepo.remove(existing.id)
  }
  for (const existing of noteRepo.listAll(campaign.id)) {
    if (!remoteNoteIds.has(existing.id)) noteRepo.remove(existing.id)
  }

  // Before the version below, which the extras' change triggers would otherwise move past the pulled one.
  db.transaction(() => importCampaignExtras(db, campaign.id, snapshot.extras))()
  campaignRepo.touchContentVersion(campaign.id, snapshot.contentVersion)
  return { ok: true, data: undefined }
}

/**
 * Creates a local shell for a campaign this device has never seen before,
 * at the SAME id/name/dmUserId/createdAt it already has on the relay — used
 * to "discover" a campaign synced from another device (see
 * campaignContentSync.ts's discoverAndSyncCampaigns), so its notes/folders
 * can then be pulled into somewhere that actually exists locally. Only ever
 * called for an id confirmed not to exist locally yet; no-op-safe collision
 * handling isn't attempted here since the caller already checked.
 */
export function createCampaignShellWithId(
  db: DatabaseType,
  id: string,
  name: string,
  dmUserId: string,
  createdAt: string
): CampaignRow {
  return makeCampaignRepo(db).create(name, dmUserId, id, createdAt)
}

/**
 * Marks a campaign's content as having just changed, for cross-device sync
 * version comparisons (see src/main/campaignContentSync.ts) — called from
 * registerIpc.ts right after any local (DM's own, non-session) note/folder
 * mutation succeeds. Deliberately not baked into createNote/updateNote/etc.
 * themselves: those also run for connected players during a live session
 * (via sessionHost's dispatch), and player-made edits during a live session
 * don't yet trigger a sync push in this pass — a known limitation, not a
 * bug, since a live session is a different, already-real-time code path
 * that this stage's occasional-visit sync isn't meant to duplicate.
 */
export function touchCampaignContentVersion(db: DatabaseType, campaignId: string): void {
  makeCampaignRepo(db).touchContentVersion(campaignId, new Date().toISOString())
}

export function listNotes(
  db: DatabaseType,
  campaignId: string,
  userId: string,
  /** Read as a player even if `userId` is the DM: the dev build's DM self-joined as a player (see sessionHost's dispatch). */
  asPlayer = false
): ServiceResult<NoteJson[]> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const noteRepo = makeNoteRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) {
    return { ok: false, status: 403, error: 'Join this campaign first.' }
  }
  const rows = noteRepo.listVisibleTo(campaign.id, userId)
  const viewerIsDm = !asPlayer && campaign.dm_user_id === userId
  // A scene note is 'shared' visibility (every member can normally read it),
  // but a player shouldn't be able to find one at all — via this list, a
  // wikilink, anything — until the DM has actually presented its deck at
  // least once (see markDeckPresented/listSessionDecks's matching filter).
  // Nor, after that, a scene the DM hasn't presented yet (see revealScene).
  const deckRepo = new SessionDeckRepo(db)
  const decks = new Map<string, SessionDeckRow | undefined>()
  const sceneOf = (row: NoteRow): SessionScene | undefined => {
    if (!row.scene_deck_id) return undefined
    if (!decks.has(row.scene_deck_id)) decks.set(row.scene_deck_id, deckRepo.findById(row.scene_deck_id))
    const deck = decks.get(row.scene_deck_id)
    return deck ? parseScenes(deck.scenes_json).find((s) => s.noteId === row.id) : undefined
  }
  const sceneShown = (row: NoteRow): boolean => {
    if (!row.scene_deck_id) return true
    const scene = sceneOf(row)
    return !!scene && sceneVisibleTo(scene, userId)
  }
  const visibleRows = viewerIsDm ? rows : rows.filter(sceneShown)
  // A note's `::` hidden blocks are for its author and the DM only.
  return { ok: true, data: visibleRows.map((row) => toNoteJson(userRepo, row, viewerIsDm || row.author_user_id === userId, userId, viewerIsDm ? undefined : sceneOf(row))) }
}

export function createNote(
  db: DatabaseType,
  campaignId: string,
  userId: string,
  input: { title: unknown; bodyMarkdown: unknown; visibility: unknown; folderId?: unknown }
): ServiceResult<NoteJson> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const noteRepo = makeNoteRepo(db)
  const folderRepo = makeFolderRepo(db)

  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) {
    return { ok: false, status: 403, error: 'Join this campaign first.' }
  }

  const { title, bodyMarkdown, visibility, folderId } = input
  if (typeof title !== 'string' || title.trim().length === 0) {
    return { ok: false, status: 400, error: 'A note needs a title.' }
  }
  if (visibility !== 'dm' && visibility !== 'shared' && visibility !== 'private') {
    return { ok: false, status: 400, error: 'Invalid visibility.' }
  }
  if (visibility === 'dm' && campaign.dm_user_id !== userId) {
    return { ok: false, status: 403, error: 'Only the DM can write private DM notes.' }
  }
  const resolvedFolderId = typeof folderId === 'string' ? folderId : null
  const folderCheck = validateFolderId(folderRepo, campaign.id, visibility, resolvedFolderId)
  if ('error' in folderCheck) return { ok: false, status: 400, error: folderCheck.error }

  const row = noteRepo.create({
    campaignId: campaign.id,
    authorUserId: userId,
    title: title.trim(),
    bodyMarkdown: typeof bodyMarkdown === 'string' ? bodyMarkdown : '',
    visibility,
    folderId: resolvedFolderId
  })
  return { ok: true, data: toNoteJson(userRepo, row, true) }
}

/** The campaign's players (not the DM), by name — whom a note's hidden block can be shown to. Any member may ask. */
export function listCampaignPlayers(db: DatabaseType, campaignId: string, userId: string): ServiceResult<Array<{ userId: string; displayName: string }>> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) return { ok: false, status: 403, error: 'Join this campaign first.' }
  const users = new UserRepo(db)
  return {
    ok: true,
    data: campaignRepo
      .listMembers(campaign.id)
      .filter((m) => m.role !== 'dm' && m.userId !== campaign.dm_user_id)
      .map((m) => ({ userId: m.userId, displayName: users.findById(m.userId)?.display_name ?? 'A player' }))
  }
}

export function updateNote(
  db: DatabaseType,
  campaignId: string,
  noteId: string,
  userId: string,
  input: {
    title?: unknown
    bodyMarkdown?: unknown
    folderId?: unknown
    visibility?: unknown
    editorUserIds?: unknown
    pinned?: unknown
  }
): ServiceResult<NoteJson> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const noteRepo = makeNoteRepo(db)
  const folderRepo = makeFolderRepo(db)

  const note = noteRepo.findById(noteId)
  if (!note || note.campaign_id !== campaignId) {
    return { ok: false, status: 404, error: 'Note not found.' }
  }
  const isAuthor = note.author_user_id === userId
  const isEditor = parseEditorUserIds(note.editor_user_ids).includes(userId)
  // The DM runs the table and can always step in on a party (shared) note —
  // a 'dm' visibility note is already only ever authored by the DM (isAuthor
  // covers it), so this only ever adds anything for a player-authored party
  // note. 'private' notes are excluded entirely — not even the DM can see or
  // edit another member's private notes.
  const isDm = campaignRepo.findById(note.campaign_id)?.dm_user_id === userId && note.visibility !== 'private'
  if (!isAuthor && !isEditor && !isDm) {
    return { ok: false, status: 403, error: 'Only the author, an invited editor, or the DM can edit this note.' }
  }
  // The editor list stays author-only — nobody else should be able to
  // grant/revoke someone else's access.
  if (!isAuthor && 'editorUserIds' in input) {
    return { ok: false, status: 403, error: "Only the author can change this note's editors." }
  }
  // A purely personal display preference (see NoteTreeSection's Pinned
  // section) — no reason for anyone but the author to toggle it.
  if (!isAuthor && 'pinned' in input) {
    return { ok: false, status: 403, error: 'Only the author can pin this note.' }
  }
  // Actually reassigning visibility (not just re-sending the current value —
  // the sidebar's drag/drop always includes a `visibility` field, even for a
  // move within the same section) stays author-only too, same reasoning:
  // nobody else should be able to flip a note to DM-only or pull it out of
  // its author's private notes.
  const visibilityActuallyChanging = 'visibility' in input && input.visibility !== note.visibility
  if (!isAuthor && visibilityActuallyChanging) {
    return { ok: false, status: 403, error: "Only the author can change this note's visibility." }
  }
  // Moving a note between folders (without changing its visibility) is
  // reorganizing the tree, not touching who can see or edit it — the DM
  // should be able to do that on a party note the same way they can edit
  // its content, same exclusion for 'private' notes as everywhere else.
  if (!isAuthor && !isDm && 'folderId' in input) {
    return { ok: false, status: 403, error: 'Only the author or the DM can move this note.' }
  }

  let editorUserIds: string[] | undefined
  if ('editorUserIds' in input) {
    if (!Array.isArray(input.editorUserIds) || !input.editorUserIds.every((id) => typeof id === 'string')) {
      return { ok: false, status: 400, error: 'Invalid editor list.' }
    }
    editorUserIds = input.editorUserIds
  }

  let visibility: 'dm' | 'shared' | 'private' | undefined
  if ('visibility' in input) {
    if (input.visibility !== 'dm' && input.visibility !== 'shared' && input.visibility !== 'private') {
      return { ok: false, status: 400, error: 'Invalid visibility.' }
    }
    if (input.visibility === 'dm' && campaignRepo.findById(note.campaign_id)?.dm_user_id !== userId) {
      return { ok: false, status: 403, error: 'Only the DM can make a note DM-only.' }
    }
    visibility = input.visibility
  }
  const resolvedVisibility = visibility ?? note.visibility

  let folderId: string | null | undefined
  if ('folderId' in input) {
    folderId = typeof input.folderId === 'string' ? input.folderId : null
  } else if (visibility && note.folder_id) {
    // Visibility is changing but folderId wasn't given explicitly — the
    // note's existing folder belongs to the OLD visibility's tree, so it
    // would no longer match. Drop it to root rather than leave a dangling
    // cross-visibility reference.
    folderId = null
  }
  if (folderId !== undefined) {
    const folderCheck = validateFolderId(folderRepo, note.campaign_id, resolvedVisibility, folderId)
    if ('error' in folderCheck) return { ok: false, status: 400, error: folderCheck.error }
  }

  // Someone who was never shown this note's hidden blocks saved it: the blocks go back in rather than being wiped.
  const canSeeHidden = isAuthor || isDm
  const updated = noteRepo.update(note.id, {
    title: typeof input.title === 'string' ? input.title.trim() : undefined,
    bodyMarkdown: typeof input.bodyMarkdown === 'string' ? (canSeeHidden ? input.bodyMarkdown : mergeHiddenBlocks(note.body_markdown, input.bodyMarkdown, userId)) : undefined,
    ...(folderId !== undefined ? { folderId } : {}),
    ...(visibility ? { visibility } : {}),
    ...(editorUserIds !== undefined ? { editorUserIds } : {}),
    ...(typeof input.pinned === 'boolean' ? { pinned: input.pinned } : {})
  })
  // Can genuinely come back undefined in vault mode: changing visibility
  // moves the note's underlying file into a different folder tree (Party
  // Notes/DM Only/Private), and update()'s own re-fetch-by-id can race that
  // move and miss it. Surfacing a clean error here beats crashing on
  // `undefined.author_user_id` in toNoteJson.
  if (!updated) return { ok: false, status: 404, error: 'Note not found after update — try again.' }
  return { ok: true, data: toNoteJson(userRepo, updated, canSeeHidden, userId) }
}

export function deleteNote(
  db: DatabaseType,
  campaignId: string,
  noteId: string,
  userId: string
): ServiceResult<void> {
  const campaignRepo = makeCampaignRepo(db)
  const noteRepo = makeNoteRepo(db)
  const note = noteRepo.findById(noteId)
  if (!note || note.campaign_id !== campaignId) {
    return { ok: false, status: 404, error: 'Note not found.' }
  }
  // Same DM exception as editing/moving — excluded for 'private' notes, the
  // DM never gets a foothold on those.
  const isDm = campaignRepo.findById(note.campaign_id)?.dm_user_id === userId && note.visibility !== 'private'
  if (note.author_user_id !== userId && !isDm) {
    return { ok: false, status: 403, error: 'Only the author or the DM can delete this note.' }
  }
  noteRepo.remove(note.id)
  return { ok: true, data: undefined }
}

export function listFolders(
  db: DatabaseType,
  campaignId: string,
  userId: string
): ServiceResult<FolderJson[]> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const folderRepo = makeFolderRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) {
    return { ok: false, status: 403, error: 'Join this campaign first.' }
  }
  const rows = folderRepo.listVisibleTo(campaign.id, userId)
  return { ok: true, data: rows.map((row) => toFolderJson(userRepo, row)) }
}

export function createFolder(
  db: DatabaseType,
  campaignId: string,
  userId: string,
  input: { name: unknown; visibility: unknown; parentFolderId?: unknown }
): ServiceResult<FolderJson> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const folderRepo = makeFolderRepo(db)

  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) {
    return { ok: false, status: 403, error: 'Join this campaign first.' }
  }

  const { name, visibility, parentFolderId } = input
  if (typeof name !== 'string' || name.trim().length === 0) {
    return { ok: false, status: 400, error: 'A folder needs a name.' }
  }
  if (visibility !== 'dm' && visibility !== 'shared' && visibility !== 'private') {
    return { ok: false, status: 400, error: 'Invalid visibility.' }
  }
  if (visibility === 'dm' && campaign.dm_user_id !== userId) {
    return { ok: false, status: 403, error: 'Only the DM can create private DM folders.' }
  }
  const resolvedParentId = typeof parentFolderId === 'string' ? parentFolderId : null
  const parentCheck = validateFolderId(folderRepo, campaign.id, visibility, resolvedParentId)
  if ('error' in parentCheck) return { ok: false, status: 400, error: parentCheck.error }

  const row = folderRepo.create({
    campaignId: campaign.id,
    authorUserId: userId,
    name: name.trim(),
    parentFolderId: resolvedParentId,
    visibility
  })
  return { ok: true, data: toFolderJson(userRepo, row) }
}

export function updateFolder(
  db: DatabaseType,
  campaignId: string,
  folderId: string,
  userId: string,
  input: { name?: unknown; parentFolderId?: unknown; visibility?: unknown }
): ServiceResult<FolderJson> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const folderRepo = makeFolderRepo(db)

  const folder = folderRepo.findById(folderId)
  if (!folder || folder.campaign_id !== campaignId) {
    return { ok: false, status: 404, error: 'Folder not found.' }
  }
  const isAuthor = folder.author_user_id === userId
  // Same DM exception as notes — the DM can reorganize a party folder's
  // place in the tree, but not rename it, change its visibility, or touch
  // a 'private' folder at all (no DM standing there, ever).
  const isDm = campaignRepo.findById(folder.campaign_id)?.dm_user_id === userId && folder.visibility !== 'private'
  if (!isAuthor && !isDm) {
    return { ok: false, status: 403, error: 'Only the author or the DM can edit this folder.' }
  }
  if (!isAuthor && ('name' in input || 'visibility' in input)) {
    return { ok: false, status: 403, error: "Only the author can rename or change this folder's visibility." }
  }

  let visibility: 'dm' | 'shared' | 'private' | undefined
  if ('visibility' in input) {
    if (input.visibility !== 'dm' && input.visibility !== 'shared' && input.visibility !== 'private') {
      return { ok: false, status: 400, error: 'Invalid visibility.' }
    }
    if (input.visibility === 'dm' && campaignRepo.findById(folder.campaign_id)?.dm_user_id !== userId) {
      return { ok: false, status: 403, error: 'Only the DM can make a folder DM-only.' }
    }
    visibility = input.visibility
  }
  const resolvedVisibility = visibility ?? folder.visibility

  let parentFolderId: string | null | undefined
  if ('parentFolderId' in input) {
    parentFolderId = typeof input.parentFolderId === 'string' ? input.parentFolderId : null
  } else if (visibility && folder.parent_folder_id) {
    // Same reasoning as notes: an existing parent belongs to the OLD
    // visibility's tree, so a bare visibility change without an explicit
    // new parent drops it to root instead of leaving a mismatched parent.
    parentFolderId = null
  }
  if (parentFolderId !== undefined) {
    const parentCheck = validateFolderId(folderRepo, folder.campaign_id, resolvedVisibility, parentFolderId)
    if ('error' in parentCheck) return { ok: false, status: 400, error: parentCheck.error }
    if (parentFolderId !== null && isSelfOrDescendant(folderRepo, folder.id, parentFolderId)) {
      return { ok: false, status: 400, error: 'A folder cannot be moved into itself or one of its own sub-folders.' }
    }
  }

  // Cascade first so the folder and everything beneath it share the new
  // visibility before any name/parent change is applied.
  if (visibility && visibility !== folder.visibility) {
    folderRepo.setVisibilityCascade(folder.id, visibility)
  }

  const updated = folderRepo.update(folder.id, {
    name: typeof input.name === 'string' ? input.name.trim() : undefined,
    ...(parentFolderId !== undefined ? { parentFolderId } : {})
  })
  // Can genuinely come back undefined in vault mode: the visibility cascade
  // above just moved this folder's underlying files into a different
  // folder tree (Party Notes/DM Only/Private), and update()'s own
  // re-fetch-by-id can race that move and miss it — this is exactly what
  // crashed on `undefined.author_user_id` in toFolderJson when dragging a
  // folder across visibility (e.g. DM Only -> Party Notes).
  if (!updated) return { ok: false, status: 404, error: 'Folder not found after update — try again.' }
  return { ok: true, data: toFolderJson(userRepo, updated) }
}

export function deleteFolder(
  db: DatabaseType,
  campaignId: string,
  folderId: string,
  userId: string
): ServiceResult<void> {
  const campaignRepo = makeCampaignRepo(db)
  const folderRepo = makeFolderRepo(db)
  const folder = folderRepo.findById(folderId)
  if (!folder || folder.campaign_id !== campaignId) {
    return { ok: false, status: 404, error: 'Folder not found.' }
  }
  const isDm = campaignRepo.findById(folder.campaign_id)?.dm_user_id === userId && folder.visibility !== 'private'
  if (folder.author_user_id !== userId && !isDm) {
    return { ok: false, status: 403, error: 'Only the author or the DM can delete this folder.' }
  }
  folderRepo.remove(folder.id)
  return { ok: true, data: undefined }
}

const MAX_MESSAGE_LENGTH = 4000

// Messages always live in SQLite regardless of vault mode (see
// vaultConfig.ts) — no makeMessageRepo/file-backed alternative needed, this
// is chat scrollback, not campaign content someone would want as a portable
// file.

export function listMessages(db: DatabaseType, campaignId: string, userId: string): ServiceResult<MessageJson[]> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const messageRepo = new MessageRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) {
    return { ok: false, status: 403, error: 'Join this campaign first.' }
  }
  const rows = messageRepo.listVisibleTo(campaign.id, userId)
  return { ok: true, data: rows.map((row) => toMessageJson(userRepo, row)) }
}

/**
 * `channel: 'party'` reaches the whole table (DM included); `'whisper'`
 * always resolves to the DM<->one-player thread regardless of what the
 * caller passes as `recipientUserId` — the DM must name which player
 * (any other campaign member is rejected), while a player's whisper is
 * always to the DM no matter what they send, since that's the only person
 * they're ever allowed to whisper.
 */
export function sendMessage(
  db: DatabaseType,
  campaignId: string,
  userId: string,
  input: { channel: unknown; recipientUserId?: unknown; body: unknown }
): ServiceResult<MessageJson> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const messageRepo = new MessageRepo(db)

  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) {
    return { ok: false, status: 403, error: 'Join this campaign first.' }
  }

  const { channel, body } = input
  if (channel !== 'party' && channel !== 'whisper') {
    return { ok: false, status: 400, error: 'Invalid channel.' }
  }
  if (typeof body !== 'string' || body.trim().length === 0) {
    return { ok: false, status: 400, error: 'A message needs a body.' }
  }
  if (body.length > MAX_MESSAGE_LENGTH) {
    return { ok: false, status: 400, error: 'That message is too long.' }
  }

  const isDm = campaign.dm_user_id === userId
  let recipientUserId: string | null = null
  if (channel === 'whisper') {
    if (isDm) {
      const target = input.recipientUserId
      if (typeof target !== 'string' || campaignRepo.getRole(campaign.id, target) !== 'player') {
        return { ok: false, status: 400, error: 'That player is not in this campaign.' }
      }
      recipientUserId = target
    } else {
      // A player can only ever whisper the DM — whatever recipientUserId
      // they sent is ignored rather than trusted.
      recipientUserId = campaign.dm_user_id
    }
  }

  const row = messageRepo.create({
    campaignId: campaign.id,
    channel,
    senderUserId: userId,
    recipientUserId,
    body: body.trim()
  })
  return { ok: true, data: toMessageJson(userRepo, row) }
}

// Calendars always live in SQLite regardless of vault mode (see the note
// above characters/initiative_entries/messages) — no makeCalendarRepo/
// file-backed alternative, so this uses CalendarRepo directly.

export interface CalendarJson {
  id: string
  campaignId: string
  config: CalendarConfig
  createdAt: string
  updatedAt: string
}

// Session decks always live in SQLite regardless of vault mode, same as
// calendars/characters/initiative_entries/messages above.

export interface SessionDeckJson {
  id: string
  campaignId: string
  title: string
  scenes: SessionScene[]
  createdAt: string
  updatedAt: string
}

/**
 * Re-validates rather than just casting the parsed JSON — a calendar saved
 * before a later stage added fields (seasons/locations/selectedLocationId/
 * currentWeather all landed after the first shippable version) would
 * otherwise come back missing them entirely, and every pure function in
 * shared/calendar.ts that reads e.g. `config.seasons.length` assumes that
 * array always exists. validateCalendarConfig already treats every field
 * added after `currentDate` as optional-with-a-default for exactly this
 * "older saved data" reason, so running old rows through it here normalizes
 * them the same way a save always would.
 */
function toCalendarJson(row: CalendarRow): CalendarJson {
  const parsed: unknown = JSON.parse(row.config_json)
  const validated = validateCalendarConfig(parsed)
  // Falling back to the raw, unvalidated JSON here was the actual bug behind
  // two prior "blank window" crashes: every pure function in
  // shared/calendar.ts assumes a fully-shaped CalendarConfig, and a
  // genuinely invalid stored row (rather than just one with older-shape
  // optional fields, which validateCalendarConfig already defaults) would
  // otherwise be handed straight to the renderer as-is. Falling back to a
  // blank calendar instead guarantees this can never crash the render again
  // — at worst a DM sees an empty calendar and has to rebuild it, instead of
  // the whole window going blank.
  const config = 'config' in validated ? validated.config : defaultCalendarConfig()
  return {
    id: row.id,
    campaignId: row.campaign_id,
    config,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function isString(v: unknown): v is string {
  return typeof v === 'string'
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

/**
 * Defensive but not exhaustive — this only needs to guarantee the shape
 * shared/calendar.ts's pure date-math functions can safely run against
 * (no missing arrays, no NaN indices), not validate every field's semantic
 * sanity (e.g. a month named ''). A DM building their own calendar can type
 * whatever names/lengths they want.
 */
export function validateCalendarConfig(input: unknown): { config: CalendarConfig } | { error: string } {
  if (typeof input !== 'object' || input === null) return { error: 'Invalid calendar.' }
  const obj = input as Record<string, unknown>

  if (!isString(obj.name)) return { error: 'A calendar needs a name.' }
  if (!isString(obj.description)) return { error: 'Invalid calendar description.' }
  if (!isString(obj.dateFormat) || obj.dateFormat.trim().length === 0) return { error: 'Invalid date format.' }
  if (!isString(obj.timeOfDay)) return { error: 'Invalid time of day.' }
  const temperatureUnit = obj.temperatureUnit === 'F' ? 'F' : 'C'

  if (!Array.isArray(obj.weekdays) || obj.weekdays.length === 0) return { error: 'Define at least one weekday.' }
  const weekdays: CalendarWeekday[] = []
  for (const w of obj.weekdays) {
    if (typeof w !== 'object' || w === null || !isString((w as never)['name']) || !isString((w as never)['abbreviation'])) {
      return { error: 'Invalid weekday.' }
    }
    weekdays.push({ name: (w as CalendarWeekday).name, abbreviation: (w as CalendarWeekday).abbreviation })
  }

  if (!Array.isArray(obj.months) || obj.months.length === 0) return { error: 'Define at least one month.' }
  const months: CalendarMonth[] = []
  for (const m of obj.months) {
    if (
      typeof m !== 'object' ||
      m === null ||
      !isString((m as never)['name']) ||
      !isFiniteNumber((m as never)['length']) ||
      (m as CalendarMonth).length < 1
    ) {
      return { error: 'Invalid month.' }
    }
    // Clamped, not just floored — an absurd length (a fat-fingered extra
    // digit or two) used to sail straight through into the calendar grid,
    // which would then try to render that many day cells and freeze the
    // whole window. 366 comfortably covers a real calendar's leap day and
    // any homebrew month within reason.
    months.push({ name: (m as CalendarMonth).name, length: Math.min(366, Math.max(1, Math.floor((m as CalendarMonth).length))) })
  }

  const leapRules: CalendarLeapRule[] = []
  if (obj.leapRules !== undefined) {
    if (!Array.isArray(obj.leapRules)) return { error: 'Invalid leap day rules.' }
    for (const r of obj.leapRules) {
      const rule = r as Partial<CalendarLeapRule>
      if (!isFiniteNumber(rule.monthIndex) || !isFiniteNumber(rule.interval) || !isFiniteNumber(rule.offset)) {
        return { error: 'Invalid leap day rule.' }
      }
      if (rule.monthIndex < 0 || rule.monthIndex >= months.length || rule.interval < 1) {
        return { error: 'A leap day rule points at a month that does not exist, or has a non-positive interval.' }
      }
      leapRules.push({ monthIndex: rule.monthIndex, interval: rule.interval, offset: rule.offset })
    }
  }

  const eras: CalendarEra[] = []
  if (obj.eras !== undefined) {
    if (!Array.isArray(obj.eras)) return { error: 'Invalid eras.' }
    for (const e of obj.eras) {
      const era = e as Partial<CalendarEra>
      if (!isString(era.id) || !isString(era.name) || !isString(era.description) || !isString(era.displayFormat) || !isFiniteNumber(era.startYear)) {
        return { error: 'Invalid era.' }
      }
      eras.push({ id: era.id, name: era.name, description: era.description, displayFormat: era.displayFormat, startYear: era.startYear })
    }
  }

  const rawDate = obj.currentDate as Partial<CalendarDate> | undefined
  if (
    typeof rawDate !== 'object' ||
    rawDate === null ||
    !isFiniteNumber(rawDate.year) ||
    !isFiniteNumber(rawDate.monthIndex) ||
    !isFiniteNumber(rawDate.day) ||
    rawDate.monthIndex < 0 ||
    rawDate.monthIndex >= months.length ||
    rawDate.day < 1
  ) {
    return { error: 'Invalid current date.' }
  }

  // Defaults rather than rejects a missing/malformed climate — seasons/
  // locations predate the climate model (they used to carry a discrete
  // `weatherTypes` list instead), and toCalendarJson re-runs stored data
  // through this same validator on every read to normalize it. If this
  // returned an error for that older shape, the whole config would fail
  // validation and toCalendarJson would fall back to the raw, still-broken
  // parsed JSON — which is exactly what crashed CalendarPanel/DayNoteEditor
  // (reading `.climate`/`.dayNotes` off data that never got normalized).
  const climateResult = (raw: unknown): { climate: CalendarClimate } => {
    const c = raw as Partial<CalendarClimate> | undefined
    if (
      typeof c !== 'object' ||
      c === null ||
      !isFiniteNumber(c.tempMin) ||
      !isFiniteNumber(c.tempMax) ||
      !isFiniteNumber(c.rainChance) ||
      !isFiniteNumber(c.cloudiness) ||
      !isFiniteNumber(c.windMinMph) ||
      !isFiniteNumber(c.windMaxMph)
    ) {
      return { climate: SEASON_CLIMATE_PRESETS.spring }
    }
    return {
      climate: {
        tempMin: c.tempMin,
        tempMax: c.tempMax,
        rainChance: Math.min(1, Math.max(0, c.rainChance)),
        cloudiness: Math.min(1, Math.max(0, c.cloudiness)),
        windMinMph: Math.max(0, c.windMinMph),
        windMaxMph: Math.max(0, c.windMaxMph)
      }
    }
  }

  const seasons: CalendarSeason[] = []
  if (obj.seasons !== undefined) {
    if (!Array.isArray(obj.seasons)) return { error: 'Invalid seasons.' }
    for (const s of obj.seasons) {
      const season = s as Partial<CalendarSeason>
      if (
        !isString(season.id) ||
        !isString(season.name) ||
        !isString(season.color) ||
        !isFiniteNumber(season.startMonthIndex) ||
        !isFiniteNumber(season.startDay) ||
        season.startMonthIndex < 0 ||
        season.startMonthIndex >= months.length ||
        season.startDay < 1
      ) {
        return { error: 'Invalid season.' }
      }
      const climate = climateResult(season.climate)
      // Defaults rather than rejects, same reasoning as climateResult — a
      // season saved before sunrise/sunset existed shouldn't fail the whole
      // config's validation on read.
      const sunriseHour = isFiniteNumber(season.sunriseHour) ? season.sunriseHour : 6
      const sunsetHour = isFiniteNumber(season.sunsetHour) ? season.sunsetHour : 18
      seasons.push({
        id: season.id,
        name: season.name,
        color: season.color,
        startMonthIndex: season.startMonthIndex,
        startDay: season.startDay,
        climate: climate.climate,
        sunriseHour,
        sunsetHour
      })
    }
  }

  const locations: CalendarLocation[] = []
  if (obj.locations !== undefined) {
    if (!Array.isArray(obj.locations)) return { error: 'Invalid locations.' }
    for (const l of obj.locations) {
      const location = l as Partial<CalendarLocation>
      if (!isString(location.id) || !isString(location.name) || !isString(location.description)) {
        return { error: 'Invalid location.' }
      }
      const monthOverrides: CalendarLocationClimateOverride[] = []
      if (location.monthOverrides !== undefined) {
        if (!Array.isArray(location.monthOverrides)) return { error: 'Invalid location climate overrides.' }
        for (const o of location.monthOverrides) {
          const override = o as Partial<CalendarLocationClimateOverride>
          if (!isFiniteNumber(override.monthIndex) || override.monthIndex < 0 || override.monthIndex >= months.length) {
            return { error: 'A location climate override points at a month that does not exist.' }
          }
          const climate = climateResult(override.climate)
          monthOverrides.push({ monthIndex: override.monthIndex, climate: climate.climate })
        }
      }
      locations.push({ id: location.id, name: location.name, description: location.description, monthOverrides })
    }
  }

  const selectedLocationId =
    isString(obj.selectedLocationId) && locations.some((l) => l.id === obj.selectedLocationId) ? obj.selectedLocationId : null

  const weatherSeed = isString(obj.weatherSeed) && obj.weatherSeed.trim().length > 0 ? obj.weatherSeed : generateWeatherSeed()

  const dayNotes: CalendarDayNote[] = []
  if (obj.dayNotes !== undefined) {
    if (!Array.isArray(obj.dayNotes)) return { error: 'Invalid day notes.' }
    for (const n of obj.dayNotes) {
      const note = n as Partial<CalendarDayNote>
      const noteDate = note.date as Partial<CalendarDate> | undefined
      if (
        typeof noteDate !== 'object' ||
        noteDate === null ||
        !isFiniteNumber(noteDate.year) ||
        !isFiniteNumber(noteDate.monthIndex) ||
        !isFiniteNumber(noteDate.day) ||
        !isString(note.text)
      ) {
        return { error: 'Invalid day note.' }
      }
      dayNotes.push({ date: { year: noteDate.year, monthIndex: noteDate.monthIndex, day: noteDate.day }, text: note.text })
    }
  }

  const moons: CalendarMoon[] = []
  if (obj.moons !== undefined) {
    if (!Array.isArray(obj.moons)) return { error: 'Invalid moons.' }
    for (const m of obj.moons) {
      const moon = m as Partial<CalendarMoon>
      if (!isString(moon.id) || !isString(moon.name) || !isString(moon.color) || !isFiniteNumber(moon.cycleDays) || !isFiniteNumber(moon.offset)) {
        return { error: 'Invalid moon.' }
      }
      moons.push({ id: moon.id, name: moon.name, color: moon.color, cycleDays: moon.cycleDays, offset: moon.offset })
    }
  }

  const events: CalendarEvent[] = []
  if (obj.events !== undefined) {
    if (!Array.isArray(obj.events)) return { error: 'Invalid events.' }
    for (const ev of obj.events) {
      const event = ev as Partial<CalendarEvent>
      const eventDate = event.date as Partial<CalendarDate> | undefined
      if (
        !isString(event.id) ||
        !isString(event.name) ||
        !isString(event.description) ||
        !isString(event.category) ||
        !isString(event.color) ||
        (event.repeat !== 'none' && event.repeat !== 'yearly' && event.repeat !== 'monthly' && event.repeat !== 'weekly') ||
        typeof eventDate !== 'object' ||
        eventDate === null ||
        !isFiniteNumber(eventDate.year) ||
        !isFiniteNumber(eventDate.monthIndex) ||
        !isFiniteNumber(eventDate.day)
      ) {
        return { error: 'Invalid event.' }
      }
      events.push({
        id: event.id,
        name: event.name,
        description: event.description,
        category: event.category,
        color: event.color,
        repeat: event.repeat,
        date: { year: eventDate.year, monthIndex: eventDate.monthIndex, day: eventDate.day },
        linkedNoteId: isString(event.linkedNoteId) ? event.linkedNoteId : null
      })
    }
  }

  return {
    config: {
      name: obj.name.trim(),
      description: obj.description,
      dateFormat: obj.dateFormat,
      timeOfDay: obj.timeOfDay,
      temperatureUnit,
      weekdays,
      months,
      leapRules,
      eras,
      currentDate: { year: rawDate.year, monthIndex: rawDate.monthIndex, day: rawDate.day },
      seasons,
      locations,
      selectedLocationId,
      weatherSeed,
      dayNotes,
      moons,
      events
    }
  }
}

/** Every campaign member can read the calendar — null if the DM hasn't created one yet. */
export function getCalendar(db: DatabaseType, campaignId: string, userId: string): ServiceResult<CalendarJson | null> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) {
    return { ok: false, status: 403, error: 'Join this campaign first.' }
  }
  const row = new CalendarRepo(db).findByCampaignId(campaignId)
  return { ok: true, data: row ? toCalendarJson(row) : null }
}

/**
 * The note a calendar event is paired with, read-only. A player only gets it
 * on the day the event falls on (the calendar's current day) — even a DM-only
 * note, since pairing it is the DM putting it in front of the table — with
 * the hidden (::) parts they aren't named on taken out. Never someone else's
 * private note.
 */
export function getCalendarEventNote(db: DatabaseType, campaignId: string, eventId: string, userId: string): ServiceResult<NoteJson> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) return { ok: false, status: 403, error: 'Join this campaign first.' }
  const row = new CalendarRepo(db).findByCampaignId(campaignId)
  const config = row ? toCalendarJson(row).config : null
  const event = config?.events.find((e) => e.id === eventId)
  if (!config || !event?.linkedNoteId) return { ok: false, status: 404, error: 'That event has no note.' }
  const isDm = campaign.dm_user_id === userId
  if (!isDm && !eventOccursOnDate(config, event, config.currentDate)) {
    return { ok: false, status: 403, error: 'That event’s note opens on the day it happens.' }
  }
  const note = makeNoteRepo(db).findById(event.linkedNoteId)
  if (!note || note.campaign_id !== campaignId) return { ok: false, status: 404, error: 'That note has been deleted.' }
  const isAuthor = note.author_user_id === userId
  if (note.visibility === 'private' && !isAuthor) return { ok: false, status: 403, error: 'That note is private.' }
  return { ok: true, data: toNoteJson(new UserRepo(db), note, isDm || isAuthor, userId) }
}

/** Only the DM can create or edit their campaign's calendar — replaces the whole config (creation and every later edit, including just advancing the current date, all go through this one entry point). */
export function saveCalendar(
  db: DatabaseType,
  campaignId: string,
  userId: string,
  input: unknown
): ServiceResult<CalendarJson> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can edit the calendar.' }

  const validated = validateCalendarConfig(input)
  if ('error' in validated) return { ok: false, status: 400, error: validated.error }

  const row = new CalendarRepo(db).upsert(campaignId, JSON.stringify(validated.config))
  return { ok: true, data: toCalendarJson(row) }
}

/**
 * The vehicles a campaign is tracking. Every member reads them; a player
 * doesn't see ones the DM has hidden. Rows saved by an older version are
 * re-validated, so a field added later comes back with its default.
 */
export function getVehicles(db: DatabaseType, campaignId: string, userId: string): ServiceResult<CampaignVehicles> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) return { ok: false, status: 403, error: 'Join this campaign first.' }
  const row = new VehiclesRepo(db).findByCampaignId(campaignId)
  let doc: CampaignVehicles = { vehicles: [] }
  if (row) {
    const parsed = campaignVehiclesSchema.safeParse(JSON.parse(row.vehicles_json))
    if (parsed.success) doc = parsed.data
  }
  return { ok: true, data: campaign.dm_user_id === userId ? doc : vehiclesForPlayer(doc) }
}

function readStash(db: DatabaseType, campaignId: string): CampaignStash {
  const row = db.prepare('SELECT stash_json FROM campaign_stash WHERE campaign_id = ?').get(campaignId) as { stash_json: string } | undefined
  try {
    return row ? normalizeStash(JSON.parse(row.stash_json)) : normalizeStash(null)
  } catch {
    return normalizeStash(null)
  }
}

/** Pictures over this are refused: they'd take minutes to reach players. */
export const MAX_WORLD_MAP_IMAGE = 16 * 1024 * 1024
const PICTURE = /^data:image\/(png|jpe?g|webp|gif);base64,/

function readMaps(db: DatabaseType, campaignId: string): CampaignMaps {
  const row = db.prepare('SELECT maps_json FROM campaign_maps WHERE campaign_id = ?').get(campaignId) as { maps_json: string } | undefined
  try {
    return row ? normalizeMaps(JSON.parse(row.maps_json)) : { maps: [] }
  } catch {
    return { maps: [] }
  }
}

function mapPictures(db: DatabaseType, campaignId: string): Map<string, { image: string | null; player_image: string | null }> {
  const rows = db.prepare('SELECT map_id, image, player_image FROM campaign_map_images WHERE campaign_id = ?').all(campaignId) as Array<{ map_id: string; image: string | null; player_image: string | null }>
  return new Map(rows.map((r) => [r.map_id, r]))
}

/** The picture a viewer gets of a map: the DM the real one; a player, under fog, only the copy with the fog burned in. */
function pictureFor(map: WorldMapDoc, row: { image: string | null; player_image: string | null } | undefined, isDm: boolean): string | null {
  if (!row) return null
  if (isDm || !map.fog) return row.image
  return row.player_image
}

function requireMember(db: DatabaseType, campaignId: string, userId: string): { campaign: CampaignRow } | { error: ServiceResult<never> } {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { error: { ok: false, status: 404, error: 'Campaign not found.' } }
  if (!campaignRepo.getRole(campaign.id, userId)) return { error: { ok: false, status: 403, error: 'Join this campaign first.' } }
  return { campaign }
}

function requireMapsDm(db: DatabaseType, campaignId: string, userId: string): ServiceResult<never> | null {
  const campaign = makeCampaignRepo(db).findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can change the maps.' }
  return null
}

/** The maps without their pictures — all of them for the DM; the shown ones, with their shown pins, for a player. */
export function getMaps(db: DatabaseType, campaignId: string, userId: string): ServiceResult<CampaignMaps> {
  const member = requireMember(db, campaignId, userId)
  if ('error' in member) return member.error
  const isDm = member.campaign.dm_user_id === userId
  const doc = readMaps(db, campaignId)
  const pictures = mapPictures(db, campaignId)
  // Each map's fingerprint is of the picture this viewer gets, so they fetch it again only when that changes.
  const maps = doc.maps.map((m) => {
    const picture = pictureFor(m, pictures.get(m.id), isDm)
    return { ...m, imageId: picture ? imageIdOf(picture) : null }
  })
  return { ok: true, data: isDm ? { maps } : mapsForPlayer({ maps }) }
}

/** A map's picture as this viewer may see it (a player: only a shown map, and under fog only the fogged copy). */
export function getMapImage(db: DatabaseType, campaignId: string, userId: string, mapId: string): ServiceResult<string | null> {
  const member = requireMember(db, campaignId, userId)
  if ('error' in member) return member.error
  const isDm = member.campaign.dm_user_id === userId
  const map = readMaps(db, campaignId).maps.find((m) => m.id === mapId)
  if (!map || (!isDm && !map.shared)) return { ok: false, status: 404, error: 'There’s no such map.' }
  return { ok: true, data: pictureFor(map, mapPictures(db, campaignId).get(mapId), isDm) }
}

/** Only the DM changes the maps — all of them each time (the pictures apart). A map taken out takes its picture. */
export function saveMaps(db: DatabaseType, campaignId: string, userId: string, input: unknown): ServiceResult<CampaignMaps> {
  const denied = requireMapsDm(db, campaignId, userId)
  if (denied) return denied
  const doc = normalizeMaps(input)
  db.prepare(
    `INSERT INTO campaign_maps (campaign_id, maps_json) VALUES (?, ?)
     ON CONFLICT(campaign_id) DO UPDATE SET maps_json = excluded.maps_json, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
  ).run(campaignId, JSON.stringify(doc))
  const keep = new Set(doc.maps.map((m) => m.id))
  for (const id of mapPictures(db, campaignId).keys()) if (!keep.has(id)) db.prepare('DELETE FROM campaign_map_images WHERE campaign_id = ? AND map_id = ?').run(campaignId, id)
  return getMaps(db, campaignId, userId)
}

/**
 * Only the DM sets a map's picture (`image`, or null to take it away) — or, with `forPlayers`, the copy players get
 * under fog. A new picture drops the old fogged copy (it's of the old one). Answers with the picture's fingerprint.
 */
export function setMapImage(db: DatabaseType, campaignId: string, userId: string, mapId: unknown, image: unknown, forPlayers = false): ServiceResult<string | null> {
  const denied = requireMapsDm(db, campaignId, userId)
  if (denied) return denied
  if (typeof mapId !== 'string' || !mapId || mapId.length > 64) return { ok: false, status: 400, error: 'Which map?' }
  if (image !== null && (typeof image !== 'string' || !PICTURE.test(image))) return { ok: false, status: 400, error: 'That isn’t a picture.' }
  if (typeof image === 'string' && image.length > MAX_WORLD_MAP_IMAGE) return { ok: false, status: 413, error: 'That picture is too big (about 12 MB at most).' }
  db.prepare(
    forPlayers
      ? `INSERT INTO campaign_map_images (campaign_id, map_id, player_image) VALUES (?, ?, ?)
         ON CONFLICT(campaign_id, map_id) DO UPDATE SET player_image = excluded.player_image`
      : `INSERT INTO campaign_map_images (campaign_id, map_id, image, player_image) VALUES (?, ?, ?, NULL)
         ON CONFLICT(campaign_id, map_id) DO UPDATE SET image = excluded.image, player_image = NULL`
  ).run(campaignId, mapId, image)
  return { ok: true, data: typeof image === 'string' ? imageIdOf(image) : null }
}

/** The reputation tracker — all of it for the DM, only the shown entries (without the DM's notes) for a player. */
export function getReputation(db: DatabaseType, campaignId: string, userId: string): ServiceResult<CampaignReputation> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) return { ok: false, status: 403, error: 'Join this campaign first.' }
  const row = db.prepare('SELECT reputation_json FROM campaign_reputation WHERE campaign_id = ?').get(campaignId) as { reputation_json: string } | undefined
  let doc: CampaignReputation = { entries: [] }
  try {
    if (row) doc = normalizeReputation(JSON.parse(row.reputation_json))
  } catch {
    /* unreadable: an empty tracker rather than a broken box */
  }
  return { ok: true, data: campaign.dm_user_id === userId ? doc : reputationForPlayer(doc) }
}

/** Only the DM changes the reputation tracker — the whole of it each time. */
export function saveReputation(db: DatabaseType, campaignId: string, userId: string, input: unknown): ServiceResult<CampaignReputation> {
  const campaign = makeCampaignRepo(db).findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can change reputations.' }
  const doc = normalizeReputation(input)
  db.prepare(
    `INSERT INTO campaign_reputation (campaign_id, reputation_json) VALUES (?, ?)
     ON CONFLICT(campaign_id) DO UPDATE SET reputation_json = excluded.reputation_json, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
  ).run(campaignId, JSON.stringify(doc))
  return { ok: true, data: doc }
}

/** The party stash — the same for everyone in the campaign. */
export function getStash(db: DatabaseType, campaignId: string, userId: string): ServiceResult<CampaignStash> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) return { ok: false, status: 403, error: 'Join this campaign first.' }
  return { ok: true, data: readStash(db, campaignId) }
}

/** One change to the party stash, by anyone in the campaign (shared/stash.ts's applyStashChange says what's allowed). */
export function changeStash(db: DatabaseType, campaignId: string, userId: string, change: unknown): ServiceResult<CampaignStash> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) return { ok: false, status: 403, error: 'Join this campaign first.' }
  const result = applyStashChange(readStash(db, campaignId), change, userId, campaign.dm_user_id === userId, randomUUID)
  if (!result.ok) return { ok: false, status: 400, error: result.error }
  db.prepare(
    `INSERT INTO campaign_stash (campaign_id, stash_json) VALUES (?, ?)
     ON CONFLICT(campaign_id) DO UPDATE SET stash_json = excluded.stash_json, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
  ).run(campaignId, JSON.stringify(result.stash))
  return { ok: true, data: result.stash }
}

/** The campaign's past sessions, newest first: all of each for the DM; for a player, the shared part and their own dice. */
export function getSessionLogs(db: DatabaseType, campaignId: string, userId: string): ServiceResult<SessionLog[]> {
  const member = requireMember(db, campaignId, userId)
  if ('error' in member) return member.error
  const rows = db.prepare('SELECT log_json FROM campaign_session_logs WHERE campaign_id = ? ORDER BY started_at DESC').all(campaignId) as Array<{ log_json: string }>
  const logs = rows.flatMap((r) => {
    try {
      const log = normalizeSessionLog(JSON.parse(r.log_json))
      return log ? [log] : []
    } catch {
      return []
    }
  })
  return { ok: true, data: member.campaign.dm_user_id === userId ? logs : logs.map((l) => sessionLogForPlayer(l, userId)) }
}

/** Writes one session's log as it stands — the DM's own app recording its session (sessionHost.ts), so no one else's to check. */
export function saveSessionLog(db: DatabaseType, campaignId: string, log: SessionLog): void {
  db.prepare(
    `INSERT INTO campaign_session_logs (id, campaign_id, log_json, started_at, ended_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET log_json = excluded.log_json, ended_at = excluded.ended_at, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
  ).run(log.id, campaignId, JSON.stringify(log), log.startedAt, log.endedAt)
}

/** Sessions the app closed in the middle of (it quit, or crashed): over at the last thing that happened in them. */
export function closeOpenSessionLogs(db: DatabaseType): void {
  const rows = db.prepare('SELECT campaign_id, log_json FROM campaign_session_logs WHERE ended_at IS NULL').all() as Array<{ campaign_id: string; log_json: string }>
  for (const row of rows) {
    let log: SessionLog | null = null
    try {
      log = normalizeSessionLog(JSON.parse(row.log_json))
    } catch {
      /* unreadable: left as it is */
    }
    if (!log) continue
    endSessionLog(log, log.lastAt)
    saveSessionLog(db, row.campaign_id, log)
  }
}

/** A session deck's title, for the log ('' if it's gone). */
export function sessionDeckTitle(db: DatabaseType, deckId: string): string {
  const row = db.prepare('SELECT title FROM session_decks WHERE id = ?').get(deckId) as { title: string } | undefined
  return row?.title ?? ''
}

// Shared collections change many times a second while someone drags or types, so the current copy lives in memory
// and goes to the database a moment after the changes stop.
const boardCache = new Map<string, CampaignBoards>()
const boardSaves = new Map<string, ReturnType<typeof setTimeout>>()

function readBoards(db: DatabaseType, campaignId: string): CampaignBoards {
  const cached = boardCache.get(campaignId)
  if (cached) return cached
  const row = db.prepare('SELECT boards_json FROM campaign_boards WHERE campaign_id = ?').get(campaignId) as { boards_json: string } | undefined
  let doc: CampaignBoards = { boards: [] }
  try {
    if (row) doc = normalizeBoards(JSON.parse(row.boards_json))
  } catch {
    /* unreadable: start empty rather than break the box */
  }
  boardCache.set(campaignId, doc)
  return doc
}

function saveBoardsSoon(db: DatabaseType, campaignId: string): void {
  clearTimeout(boardSaves.get(campaignId))
  boardSaves.set(
    campaignId,
    setTimeout(() => {
      boardSaves.delete(campaignId)
      db.prepare(
        `INSERT INTO campaign_boards (campaign_id, boards_json) VALUES (?, ?)
         ON CONFLICT(campaign_id) DO UPDATE SET boards_json = excluded.boards_json, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
      ).run(campaignId, JSON.stringify(boardCache.get(campaignId) ?? { boards: [] }))
    }, 800)
  )
}

/** Writes any shared collections still waiting to be saved (when the app closes). */
export function flushBoards(db: DatabaseType): void {
  for (const [campaignId, timer] of boardSaves) {
    clearTimeout(timer)
    db.prepare(
      `INSERT INTO campaign_boards (campaign_id, boards_json) VALUES (?, ?)
       ON CONFLICT(campaign_id) DO UPDATE SET boards_json = excluded.boards_json, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    ).run(campaignId, JSON.stringify(boardCache.get(campaignId) ?? { boards: [] }))
  }
  boardSaves.clear()
}

/** Every shared collection in a campaign — everyone in it sees them all. */
export function getBoards(db: DatabaseType, campaignId: string, userId: string): ServiceResult<CampaignBoards> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) return { ok: false, status: 403, error: 'Join this campaign first.' }
  return { ok: true, data: readBoards(db, campaignId) }
}

/** One change to a shared collection by anyone in the campaign (shared/boards.ts's applyBoardChange says what's allowed). Answers with who made it, as everyone else applies it. */
export function changeBoards(db: DatabaseType, campaignId: string, userId: string, change: unknown): ServiceResult<BoardActor> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) return { ok: false, status: 403, error: 'Join this campaign first.' }
  const actor: BoardActor = { id: userId, name: new UserRepo(db).findById(userId)?.display_name ?? 'Someone', isDm: campaign.dm_user_id === userId }
  const result = applyBoardChange(readBoards(db, campaignId), change, actor)
  if (!result.ok) return { ok: false, status: 400, error: result.error }
  boardCache.set(campaignId, result.doc)
  saveBoardsSoon(db, campaignId)
  return { ok: true, data: actor }
}

/** The quest log — all of it for the DM, only the shared quests for a player. */
export function getQuests(db: DatabaseType, campaignId: string, userId: string): ServiceResult<CampaignQuests> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) return { ok: false, status: 403, error: 'Join this campaign first.' }
  const row = db.prepare('SELECT quests_json FROM campaign_quests WHERE campaign_id = ?').get(campaignId) as { quests_json: string } | undefined
  let doc: CampaignQuests = { quests: [] }
  try {
    if (row) doc = normalizeQuests(JSON.parse(row.quests_json))
  } catch {
    /* unreadable: an empty log rather than a broken box */
  }
  return { ok: true, data: campaign.dm_user_id === userId ? doc : questsForPlayer(doc, userId) }
}

/** Only the DM changes the quest log — the whole list each time. */
export function saveQuests(db: DatabaseType, campaignId: string, userId: string, input: unknown): ServiceResult<CampaignQuests> {
  const campaign = makeCampaignRepo(db).findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can change the quest log.' }
  const doc = normalizeQuests(input)
  // A quest that has paid out stays paid, whatever older copy of the log is saved over it — so it can never pay twice.
  const stored = db.prepare('SELECT quests_json FROM campaign_quests WHERE campaign_id = ?').get(campaignId) as { quests_json: string } | undefined
  let paid = new Set<string>()
  let stashed = new Set<string>()
  try {
    if (stored) {
      const before = normalizeQuests(JSON.parse(stored.quests_json)).quests
      paid = new Set(before.filter((q) => q.rewarded).map((q) => q.id))
      stashed = new Set(before.filter((q) => q.itemsStashed).map((q) => q.id))
    }
  } catch {
    /* unreadable: nothing to carry over */
  }
  for (const q of doc.quests) if (paid.has(q.id)) q.rewarded = true
  // Likewise, items once put in the stash stay put there: never twice.
  for (const q of doc.quests) if (stashed.has(q.id)) q.itemsStashed = true
  db.prepare(
    `INSERT INTO campaign_quests (campaign_id, quests_json) VALUES (?, ?)
     ON CONFLICT(campaign_id) DO UPDATE SET quests_json = excluded.quests_json, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
  ).run(campaignId, JSON.stringify(doc))
  return { ok: true, data: doc }
}

/** The DM's battles for a campaign — each a map, its linked encounter and remembered positions (one empty battle if none is saved yet). */
export function getBattleMap(db: DatabaseType, campaignId: string, userId: string): ServiceResult<BattleLibrary> {
  const campaign = makeCampaignRepo(db).findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can open the battle map.' }
  const row = db.prepare('SELECT map_json FROM campaign_battlemaps WHERE campaign_id = ?').get(campaignId) as { map_json: string } | undefined
  return { ok: true, data: normalizeBattleLibrary(row ? JSON.parse(row.map_json) : null) }
}

/** Saves the DM's battles — the whole library each time. */
export function saveBattleMap(db: DatabaseType, campaignId: string, userId: string, input: unknown): ServiceResult<BattleLibrary> {
  const campaign = makeCampaignRepo(db).findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can change the battle map.' }
  const map = normalizeBattleLibrary(input)
  db.prepare(
    `INSERT INTO campaign_battlemaps (campaign_id, map_json) VALUES (?, ?)
     ON CONFLICT(campaign_id) DO UPDATE SET map_json = excluded.map_json, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
  ).run(campaignId, JSON.stringify(map))
  return { ok: true, data: map }
}

/** Only the DM changes the vehicles (players roll from their stations, which doesn't need a save) — replaces the whole list. */
export function saveVehicles(db: DatabaseType, campaignId: string, userId: string, input: unknown): ServiceResult<CampaignVehicles> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can change the vehicles.' }
  const parsed = campaignVehiclesSchema.safeParse(input)
  if (!parsed.success) return { ok: false, status: 400, error: `Invalid vehicles: ${parsed.error.issues[0]?.message ?? 'unknown problem'}` }
  new VehiclesRepo(db).upsert(campaignId, JSON.stringify(parsed.data))
  return { ok: true, data: parsed.data }
}

/** Only the DM can delete their campaign's calendar — irreversible, the same as deleting a note/folder/campaign. The client is expected to have already confirmed with the user. */
export function deleteCalendar(db: DatabaseType, campaignId: string, userId: string): ServiceResult<void> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can delete the calendar.' }
  new CalendarRepo(db).remove(campaignId)
  return { ok: true, data: undefined }
}

// --- Content packs -----------------------------------------------------------
// The packs a campaign uses (see the campaign_packs table and
// docs/homebrew-engine.md, phase 5): every member reads them — they're what
// players' sheets derive with — and only the DM changes them.

/** Every campaign member can read the enabled packs, in load order. */
export function listCampaignPacks(db: DatabaseType, campaignId: string, userId: string): ServiceResult<EnabledPack[]> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) return { ok: false, status: 403, error: 'Join this campaign first.' }
  return { ok: true, data: new CampaignPackRepo(db).list(campaignId) }
}

/**
 * DM only — enables a pack for the campaign, or (same pack id) replaces the
 * enabled copy with a new version. Validated against the packs already
 * enabled, so a pack can't go in ahead of what it depends on.
 */
export function enableCampaignPack(db: DatabaseType, campaignId: string, userId: string, input: unknown): ServiceResult<EnabledPack[]> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can change a campaign’s content packs.' }
  const parsed = contentPackSchema.safeParse(input)
  if (!parsed.success) return { ok: false, status: 400, error: 'That isn’t a valid content pack.' }
  const repo = new CampaignPackRepo(db)
  const problems = enableProblems(parsed.data, repo.list(campaignId).map((e) => e.pack))
  if (problems.length) return { ok: false, status: 400, error: problems.join(' ') }
  repo.upsert(campaignId, parsed.data)
  return { ok: true, data: repo.list(campaignId) }
}

/** DM only — stops using a pack in this campaign. Refused while another enabled pack depends on it. Sheets keep their ids into it (see migrate.ts), so re-enabling it restores everything. */
export function disableCampaignPack(db: DatabaseType, campaignId: string, userId: string, packId: string): ServiceResult<EnabledPack[]> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can change a campaign’s content packs.' }
  const repo = new CampaignPackRepo(db)
  const enabled = repo.list(campaignId).map((e) => e.pack)
  const blockers = dependents(packId, enabled)
  if (blockers.length) return { ok: false, status: 400, error: `Disable ${blockers.map((p) => `“${p.name}”`).join(', ')} first — ${blockers.length === 1 ? 'it depends' : 'they depend'} on this pack.` }
  repo.remove(campaignId, packId)
  return { ok: true, data: repo.list(campaignId) }
}

/**
 * DM only — moves a pack earlier or later in the campaign's load order. A
 * later pack wins where two rename the same thing or define the same
 * vocabulary id; dependencies still always load first.
 */
export function moveCampaignPack(db: DatabaseType, campaignId: string, userId: string, packId: string, delta: -1 | 1): ServiceResult<EnabledPack[]> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can change a campaign’s content packs.' }
  const repo = new CampaignPackRepo(db)
  repo.move(campaignId, packId, delta === -1 ? -1 : 1)
  return { ok: true, data: repo.list(campaignId) }
}

/** What the host keeps on a scene and the DM can't set over the wire: whether it's been presented, and who saw it. */
function kept(raw: object | undefined): Pick<SessionScene, 'revealed' | 'seenBy'> {
  if (!raw) return {}
  const s = raw as { revealed?: unknown; seenBy?: unknown }
  const seenBy = Array.isArray(s.seenBy) ? s.seenBy.filter((id): id is string => typeof id === 'string') : []
  return { ...(typeof s.revealed === 'boolean' ? { revealed: s.revealed } : {}), ...(seenBy.length ? { seenBy } : {}) }
}

function parseScenes(raw: string): SessionScene[] {
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((s): s is { noteId: string } & Record<string, unknown> => typeof s === 'object' && s !== null && typeof s.noteId === 'string')
      .map((s) => ({ ...readScene(s), ...kept(s) }))
  } catch {
    return []
  }
}

/** Validates and normalizes a `scenes` patch straight off the wire (reordering, or changing which encounter a scene links to) — every entry must reference a noteId that's genuinely one of this deck's existing scenes; you can't smuggle in an arbitrary note by id, or drop/add entries this way (see addSceneToDeck/removeSceneFromDeck for the only ways a scene's membership actually changes). */
function validateSceneReorder(existing: SessionScene[], input: unknown): { scenes: SessionScene[] } | { error: string } {
  if (!Array.isArray(input)) return { error: 'Scenes must be an array.' }
  const existingIds = new Set(existing.map((s) => s.noteId))
  const scenes: SessionScene[] = []
  for (const s of input) {
    if (typeof s !== 'object' || s === null) return { error: 'Invalid scene.' }
    const noteId = (s as { noteId?: unknown }).noteId
    if (typeof noteId !== 'string' || !existingIds.has(noteId)) return { error: 'Invalid scene.' }
    scenes.push({
      ...readScene(s as { noteId: string } & Record<string, unknown>),
      // Only presenting reveals a scene and records who saw it (revealScene) — a reorder keeps what's stored.
      ...kept(existing.find((e) => e.noteId === noteId))
    })
  }
  if (scenes.length !== existing.length || new Set(scenes.map((s) => s.noteId)).size !== existing.length) {
    return { error: 'Scenes must match the deck\'s existing scenes exactly (reorder/relink only).' }
  }
  return { scenes }
}

function toSessionDeckJson(row: SessionDeckRow): SessionDeckJson {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    title: row.title,
    // Just the ordering + encounter link — a scene's actual title/body is a
    // real Note (see toNoteJson's DM-aside stripping for how the content
    // itself stays safe for players). encounterId IS dropped for players,
    // but that happens in registerIpc/sessionHost before this reaches them
    // (see campaignService.listSessionDecks), not here.
    scenes: parseScenes(row.scenes_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/** Every campaign member can list session decks — players get every scene's encounterId dropped (DM-only metadata, same reasoning as a scene note's `::` asides), the DM sees everything. A scene's actual content is a real Note, fetched the normal way via listNotes/notes:list. */
export function listSessionDecks(db: DatabaseType, campaignId: string, userId: string, asPlayer = false): ServiceResult<SessionDeckJson[]> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (!campaignRepo.getRole(campaign.id, userId)) {
    return { ok: false, status: 403, error: 'Join this campaign first.' }
  }
  const isDm = !asPlayer && campaign.dm_user_id === userId
  const rows = new SessionDeckRepo(db).listByCampaign(campaignId)
  return {
    ok: true,
    data: rows
      // A deck the DM hasn't presented yet is future-session prep — never
      // listed for a player at all, not just its scenes hidden, so there's
      // nothing to browse ahead of the DM's narration. Once presented, a
      // deck stays visible forever (presented_at never resets), so past
      // sessions stay browsable exactly like the DM's own view.
      .map((row) => {
        const deck = toSessionDeckJson(row)
        if (isDm) return deck
        // Players get only the scenes they've been shown (or the DM has shown them) — what's still to come stays the DM's.
        const shown = deck.scenes.filter((s) => sceneVisibleTo(s, userId))
        return { ...deck, scenes: shown.map((s) => ({ noteId: s.noteId, encounterIds: [], music: [] })) }
      })
      // And a session with nothing presented yet isn't listed for them at all.
      .filter((deck) => isDm || deck.scenes.length > 0)
  }
}

/** Only the DM can present a deck — flips its one-way "has this ever gone live" flag (see the schema comment), which is what makes it visible to players at all (see listSessionDecks). A no-op if it's already been presented before. */
export function markDeckPresented(db: DatabaseType, campaignId: string, deckId: string, userId: string): ServiceResult<void> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can present a session deck.' }
  const deckRepo = new SessionDeckRepo(db)
  const existing = deckRepo.findById(deckId)
  if (!existing || existing.campaign_id !== campaignId) return { ok: false, status: 404, error: 'Session deck not found.' }
  deckRepo.markPresented(deckId)
  return { ok: true, data: undefined }
}

/**
 * Only the DM — presenting a scene reveals it to players for good (see listSessionDecks/listNotes). Call it
 * before markDeckPresented on a first presentation. Returns whether anything changed (players then need to
 * refetch).
 */
export function revealScene(db: DatabaseType, campaignId: string, deckId: string, userId: string, sceneIndex: number, present: string[] = []): ServiceResult<boolean> {
  const campaign = makeCampaignRepo(db).findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can present a scene.' }
  return { ok: true, data: markSceneSeen(db, campaignId, deckId, sceneIndex, present) }
}

/**
 * The scene at `sceneIndex` is up on the table now: it's presented, and `present` (the players connected to the
 * campaign) have seen it. The host calls this itself too, when a player arrives mid-presentation. Returns whether
 * anything changed (players then need to refetch).
 */
export function markSceneSeen(db: DatabaseType, campaignId: string, deckId: string, sceneIndex: number, present: string[]): boolean {
  const deckRepo = new SessionDeckRepo(db)
  const deck = deckRepo.findById(deckId)
  if (!deck || deck.campaign_id !== campaignId) return false
  const scenes = parseScenes(deck.scenes_json)
  const scene = scenes[sceneIndex]
  if (!scene) return false
  const seenBy = [...new Set([...(scene.seenBy ?? []), ...present])]
  if (scene.revealed && seenBy.length === (scene.seenBy?.length ?? 0)) return false
  deckRepo.update(deckId, { scenesJson: JSON.stringify(scenes.map((s, i) => (i === sceneIndex ? { ...s, revealed: true, ...(seenBy.length ? { seenBy } : {}) } : s))) })
  return true
}

/** Only the DM can create a session deck. */
export function createSessionDeck(db: DatabaseType, campaignId: string, userId: string, title: unknown): ServiceResult<SessionDeckJson> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can create a session deck.' }
  const row = new SessionDeckRepo(db).create({ campaignId, title: typeof title === 'string' && title.trim() ? title.trim() : 'Untitled Session' })
  return { ok: true, data: toSessionDeckJson(row) }
}

/** Only the DM can rename a deck, or reorder/relink (not add/remove) its scenes. */
export function updateSessionDeck(
  db: DatabaseType,
  campaignId: string,
  deckId: string,
  userId: string,
  input: { title?: unknown; scenes?: unknown }
): ServiceResult<SessionDeckJson> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can edit a session deck.' }

  const deckRepo = new SessionDeckRepo(db)
  const existing = deckRepo.findById(deckId)
  if (!existing || existing.campaign_id !== campaignId) return { ok: false, status: 404, error: 'Session deck not found.' }

  let scenesJson: string | undefined
  if ('scenes' in input) {
    const validated = validateSceneReorder(parseScenes(existing.scenes_json), input.scenes)
    if ('error' in validated) return { ok: false, status: 400, error: validated.error }
    scenesJson = JSON.stringify(validated.scenes)
  }

  const updated = deckRepo.update(deckId, {
    title: typeof input.title === 'string' ? input.title.trim() : undefined,
    scenesJson
  })
  if (!updated) return { ok: false, status: 404, error: 'Session deck not found after update — try again.' }
  return { ok: true, data: toSessionDeckJson(updated) }
}

/** Only the DM can delete a session deck — irreversible, and takes every one of its scene notes with it (they're not meaningful as free-floating notes). The client is expected to have already confirmed with the user. */
export function deleteSessionDeck(db: DatabaseType, campaignId: string, deckId: string, userId: string): ServiceResult<void> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can delete a session deck.' }
  const deckRepo = new SessionDeckRepo(db)
  const existing = deckRepo.findById(deckId)
  if (!existing || existing.campaign_id !== campaignId) return { ok: false, status: 404, error: 'Session deck not found.' }
  const noteRepo = makeNoteRepo(db)
  for (const scene of parseScenes(existing.scenes_json)) noteRepo.remove(scene.noteId)
  deckRepo.remove(deckId)
  return { ok: true, data: undefined }
}

/** Only the DM can add a scene — creates a real 'shared'-visibility Note (marked via sceneDeckId so it's hidden from the normal sidebar tree and has its `::` asides stripped for players — see toNoteJson) and appends it to the deck. Returns the new Note, not the deck — the caller already has the deck's other data and just needs this scene's note to open as a tab. */
export function addSceneToDeck(db: DatabaseType, campaignId: string, deckId: string, userId: string, title: unknown): ServiceResult<NoteJson> {
  const userRepo = new UserRepo(db)
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can add a scene.' }

  const deckRepo = new SessionDeckRepo(db)
  const deck = deckRepo.findById(deckId)
  if (!deck || deck.campaign_id !== campaignId) return { ok: false, status: 404, error: 'Session deck not found.' }

  const noteRepo = makeNoteRepo(db)
  const note = noteRepo.create({
    campaignId,
    authorUserId: userId,
    title: typeof title === 'string' && title.trim() ? title.trim() : 'Untitled Scene',
    bodyMarkdown: '',
    visibility: 'shared',
    folderId: null,
    sceneDeckId: deckId
  })

  const scenes = [...parseScenes(deck.scenes_json), { noteId: note.id, encounterIds: [], music: [], revealed: false }]
  deckRepo.update(deckId, { scenesJson: JSON.stringify(scenes) })

  return { ok: true, data: toNoteJson(userRepo, note, true) }
}

/** Only the DM can remove a scene — removes it from the deck's ordering AND deletes the underlying note (a scene note isn't meaningful floating around outside its deck). */
export function removeSceneFromDeck(db: DatabaseType, campaignId: string, deckId: string, userId: string, noteId: string): ServiceResult<void> {
  const campaignRepo = makeCampaignRepo(db)
  const campaign = campaignRepo.findById(campaignId)
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found.' }
  if (campaign.dm_user_id !== userId) return { ok: false, status: 403, error: 'Only the DM can remove a scene.' }

  const deckRepo = new SessionDeckRepo(db)
  const deck = deckRepo.findById(deckId)
  if (!deck || deck.campaign_id !== campaignId) return { ok: false, status: 404, error: 'Session deck not found.' }

  const scenes = parseScenes(deck.scenes_json).filter((s) => s.noteId !== noteId)
  deckRepo.update(deckId, { scenesJson: JSON.stringify(scenes) })
  makeNoteRepo(db).remove(noteId)
  return { ok: true, data: undefined }
}
