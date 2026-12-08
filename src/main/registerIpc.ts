import { app, dialog, ipcMain, type BrowserWindow } from 'electron'
import { existsSync, watch, type FSWatcher } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { getLocalDb } from '@server/db/localDb'
import { getHostDb } from '@server/db/hostDb'
import { getVaultPath, setVaultPath, initVaultConfig } from '@server/files/vaultConfig'
import { migrateSqliteCampaignsToVault } from '@server/files/migration'
import { campaignIdForVaultPath, reassignVaultOwnerId } from '@server/files/vaultStore'
import { reassignHostUserId } from '@server/db/hostUserMigration'
import { backupBeforeOwnerMigration } from '@server/db/preMigrationBackup'
import { IdentityRepo } from '@server/repositories/identityRepo'
import { UserRepo } from '@server/repositories/userRepo'
import * as campaignService from '@server/services/campaignService'
import type { ServiceResult } from '@server/services/campaignService'
import { CharacterRepo, type CharacterRow } from '@server/repositories/characterRepo'
import { SnapshotRepo, type CampaignSnapshot } from '@server/repositories/snapshotRepo'
import { CampaignPackRepo, PackLibraryRepo } from '@server/repositories/packRepo'
import { emptyCharacterSheet, type CharacterSheetData } from '@shared/dnd5e'
import { syncRelayAccount, changeRelayPassword, clearRelaySession, pullAndSendPrefs } from './relaySync'
import { pullCampaignIfNewer, schedulePushCampaign, discoverAndSyncCampaigns, forgetCampaign, startCampaignPushSweep } from './campaignContentSync'
import { queueCloudCharacter, queueCloudCharacterRemoval, pullCloudCharacters } from './characterCloudSync'
import { initPackCloudSync, queueCloudPack, queueCloudPackRemoval } from './packCloudSync'
import type { CloudCharacter } from '@shared/cloudCharacter'
import * as relayClient from '@server/relay/relayClient'
import { getRelaySession, getRelayStatus, isFriendOnline, getFriendHostingSessionId, setRelaySession, onRelaySessionStarted } from './relayState'
import { initAudioSync, noteAudioRemoved, scheduleAudioSync, setLibraryMeta, type LibraryMeta } from './audioSync'
import { queryOnline, connectPresence } from './relaySocket'
import { setDiscordActivity } from './discordPresence'
import { addProps, createPropFolder, listProps, readProp, moveProps, renameProp, renamePropFolder, trashProps } from './propLibrary'
import { listCustomMusic, addCustomMusicTrack, removeCustomMusicTrack, renameCustomMusicTrack, getCustomMusicTrack, mimeTypeForPath } from './customMusic'
import { listCustomEntitySfx, setCustomEntitySfx, removeCustomEntitySfx } from './customEntitySfx'
import {
  startSessionHost,
  stopSessionHost,
  inviteToSession,
  kickFromSession,
  broadcastMark,
  broadcastBoardChange,
  broadcastBoardPresence,
  subscribeDmPresence,
  broadcastCampaignChanged,
  broadcastActiveCampaignChanged,
  broadcastInitiative,
  broadcastBattleMap,
  storeBattleImages,
  broadcastDiceRoll,
  broadcastMusic,
  broadcastMusicTrackData,
  broadcastMusicVolume,
  broadcastAmbientLevel,
  broadcastSfxPlayed,
  broadcastHandout,
  playersInCampaign,
  sendQuestReward,
  pushToTable,
  broadcastMessage,
  pushForceRoll,
  pushCharacterHp,
  broadcastTokenDrag,
  startPresentingDeck,
  setLiveScene,
  stopPresentingDeck,
  getLiveSceneState
} from './sessionHost'
import type { InitiativeState, SheetFromFight } from '@shared/encounter'
import type { DiceRollLogEntry } from '@shared/dice'
import { MAX_HANDOUT_CHARS, parseHandout, type ForceRollRequest, type QuestAwardResult } from '@shared/ipc'
import type { SessionDeck, SessionScene, LiveSceneState } from '@shared/sessionDeck'
import { joinSession, leaveSession, sendRequest as sendSessionRequest } from './sessionClient'
import {
  hasRememberedCredentials,
  loadLastActiveCredentials,
  loadRememberedPassword,
  rememberIdentity,
  touchLastActive,
  forgetIdentity as forgetRememberedIdentity,
  isRemembered
} from './rememberedCredentials'
import {
  getCurrentIdentity,
  setCurrentIdentity,
  getHostedSession,
  setHostedSession,
  getJoinedSession,
  setJoinedSession,
  clearJoinedSession
} from './appState'
import type {
  Identity,
  LoginResult,
  SessionStartResult,
  SessionStatus,
  ApiResult,
  PropListing,
  Campaign,
  Note,
  Folder,
  Message,
  CharacterSheet,
  CampaignCalendar
} from '@shared/ipc'
import type { CalendarConfig } from '@shared/calendar'
import type { CampaignVehicles } from '@shared/vehicles'
import { coinList, hasItemsToStash, hasPayout, questIsFor, splitReward, type CampaignQuests, type Quest } from '@shared/quests'
import type { CampaignStash } from '@shared/stash'
import type { SessionLog } from '@shared/sessionLog'
import type { CampaignReputation } from '@shared/reputation'
import type { CampaignMaps } from '@shared/worldMap'
import type { BattleLibrary, BattleMap, PlayerBattleMap } from '@shared/battleMap'
import { readMark } from '@shared/battleMap'
import type { BoardActor, CampaignBoards } from '@shared/boards'
import type { BoardPresence } from '@server/relay/sessionProtocol'
import type { PlayerVisibleInitiativeState } from '@shared/encounter'
import type { AdminAccountSummary, FriendRequest, FriendSummary, GoblinAsk, GoblinReply, GoblinUsage, RelayMessage, RelayNotification, WhisperThread } from '@shared/relay'
import type { PlannerState } from '@shared/planner'
import { normalizeWithOwnPacks } from '@shared/content/sheet'
import { packFileName, readPackFile, writePackFile } from '@shared/content/packFiles'
import type { ContentPack } from '@shared/content/schema'
import type { PackIssue } from '@shared/content/validate'
import { srdPack } from '@shared/content/srd'

// --- Vault file watcher ------------------------------------------------
// In vault mode, notes/folders are real files — someone can add, rename, or
// delete them from outside the app entirely (Explorer, Obsidian, git, a
// sync tool). Without this, the sidebar would only ever reflect the app's
// own writes, going stale the moment anything else touched the folder.
// Reuses the exact same 'ws:campaign-changed' refetch signal notes/folders
// mutations already send after an in-app edit (see broadcastCampaignChanged
// in sessionHost.ts) — the renderer doesn't care which caused it.
let vaultWatcher: FSWatcher | null = null

function startVaultWatcher(mainWindow: BrowserWindow): void {
  vaultWatcher?.close()
  vaultWatcher = null
  const root = getVaultPath()
  if (!root || !existsSync(root)) return
  const pendingCampaignIds = new Set<string>()
  let debounceTimer: ReturnType<typeof setTimeout> | undefined
  try {
    vaultWatcher = watch(root, { recursive: true }, (_event, filename) => {
      if (!filename) return
      const campaignId = campaignIdForVaultPath(join(root, filename))
      if (!campaignId) return
      pendingCampaignIds.add(campaignId)
      if (debounceTimer) clearTimeout(debounceTimer)
      // A single save can fire several raw fs events (write, then rename,
      // then a metadata touch) — coalesce them into one refetch per burst
      // instead of hammering the renderer.
      debounceTimer = setTimeout(() => {
        for (const campaignId of pendingCampaignIds) {
          if (!mainWindow.isDestroyed()) {
            mainWindow.webContents.send('ws:campaign-changed', { sessionId: '', campaignId })
          }
          if (getHostedSession()) broadcastCampaignChanged(campaignId)
        }
        pendingCampaignIds.clear()
      }, 400)
    })
  } catch {
    // Recursive fs.watch isn't supported on every platform/filesystem —
    // the vault still works fine, external edits just won't live-refresh
    // until the campaign is reopened or the app restarts.
  }
}

export function registerIpcHandlers(mainWindow: BrowserWindow): void {
  const userDataDir = app.getPath('userData')
  // Your own music and sounds follow your account to every device you sign in on.
  initAudioSync(userDataDir, mainWindow, (listener) => onRelaySessionStarted(listener))
  const localDb = getLocalDb(userDataDir)
  const identityRepo = new IdentityRepo(localDb)
  initVaultConfig(userDataDir)
  startVaultWatcher(mainWindow)

  ipcMain.handle('app:get-version', () => app.getVersion())

  // --- Identity -------------------------------------------------------
  ipcMain.handle('identity:has-any', () => identityRepo.hasAny())

  ipcMain.handle(
    'identity:create',
    async (_event, displayName: string, password: string): Promise<LoginResult> => {
      try {
        const identity = await identityRepo.create(displayName.trim(), password)
        setCurrentIdentity({
          ...identity,
          passwordHash: identityRepo.findByDisplayName(identity.displayName)!.password_hash,
          password
        })
        void syncRelayAccount(identity.displayName, password, mainWindow)
        return { ok: true, identity }
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Could not create identity.'
        }
      }
    }
  )

  ipcMain.handle(
    'identity:login',
    async (_event, displayName: string, password: string): Promise<LoginResult> => {
      const trimmed = displayName.trim()
      const identity = await identityRepo.verify(trimmed, password)
      if (identity) {
        setCurrentIdentity({
          ...identity,
          passwordHash: identityRepo.findByDisplayName(identity.displayName)!.password_hash,
          password
        })
        void syncRelayAccount(identity.displayName, password, mainWindow)
        return { ok: true, identity }
      }

      // Local verify failed — either this device has never seen this account
      // before (e.g. it was created on another device), or it has a row for
      // this display name but its local password fell out of sync with the
      // relay's (a shared account whose password was changed from another
      // device, or a relay-side password reset). Either way, the relay is
      // the source of truth for a shared account, so ask it directly before
      // giving up.
      const relayLogin = await relayClient.login(trimmed, password)
      // The relay's lockout message (see relay/src/lib/loginLimit.ts) is worth showing as-is; anything else stays vague.
      if (!relayLogin.ok) return { ok: false, error: relayLogin.error.startsWith('Too many sign-in attempts') ? relayLogin.error : 'That display name and password don’t match.' }

      try {
        const existingRow = identityRepo.findByDisplayName(trimmed)
        const provisioned = existingRow
          ? (await identityRepo.setPassword(existingRow.id, password), { id: existingRow.id, displayName: trimmed })
          : await identityRepo.createWithId(relayLogin.data.userId, trimmed, password)
        setCurrentIdentity({
          ...provisioned,
          passwordHash: identityRepo.findByDisplayName(provisioned.displayName)!.password_hash,
          password
        })
        setRelaySession({ userId: relayLogin.data.userId, username: relayLogin.data.username, token: relayLogin.data.token })
        connectPresence(relayLogin.data.token, mainWindow)
        void pullAndSendPrefs(relayLogin.data.token, mainWindow)
        return { ok: true, identity: provisioned }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Could not set up this account on this device.' }
      }
    }
  )

  ipcMain.handle('identity:get-current', (): Identity | null => {
    const identity = getCurrentIdentity()
    return identity ? { id: identity.id, displayName: identity.displayName } : null
  })

  ipcMain.handle('identity:sign-out', (): void => {
    const identity = getCurrentIdentity()
    stopSessionHost()
    leaveSession()
    clearJoinedSession()
    clearRelaySession()
    setCurrentIdentity(null)
    // "Remember me" existing on this identity would otherwise just silently
    // auto-log back in on next launch, defeating the point of signing out.
    if (identity) forgetRememberedIdentity(userDataDir, identity.id)
  })

  ipcMain.handle(
    'identity:update-display-name',
    (_event, newDisplayName: string): LoginResult => {
      const identity = getCurrentIdentity()
      if (!identity) return { ok: false, error: 'Log in first.' }
      const trimmed = newDisplayName.trim()
      if (trimmed.length < 3) return { ok: false, error: 'Pick a display name with at least 3 characters.' }
      try {
        identityRepo.rename(identity.id, trimmed)
        setCurrentIdentity({ ...identity, displayName: trimmed })
        // Deliberately not re-syncing the relay account here — the relay
        // session established under the old display name stays active
        // (friends/presence keep working under that username) rather than
        // registering a second, orphaned relay account under the new name.
        // Keep any saved "remember me" credentials pointing at the new name.
        if (isRemembered(userDataDir, identity.id)) {
          rememberIdentity(userDataDir, identity.id, trimmed, identity.password)
        }
        return { ok: true, identity: { id: identity.id, displayName: trimmed } }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Could not rename.' }
      }
    }
  )

  ipcMain.handle(
    'identity:change-password',
    async (_event, currentPassword: string, newPassword: string): Promise<LoginResult> => {
      const identity = getCurrentIdentity()
      if (!identity) return { ok: false, error: 'Log in first.' }
      const verified = await identityRepo.verify(identity.displayName, currentPassword)
      if (!verified) return { ok: false, error: 'Current password is incorrect.' }
      if (newPassword.length < 8) {
        return { ok: false, error: 'New password should be at least 8 characters.' }
      }
      await identityRepo.setPassword(identity.id, newPassword)
      const passwordHash = identityRepo.findByDisplayName(identity.displayName)!.password_hash
      setCurrentIdentity({ ...identity, passwordHash, password: newPassword })
      void changeRelayPassword(identity.displayName, currentPassword, newPassword, mainWindow)
      if (isRemembered(userDataDir, identity.id)) {
        rememberIdentity(userDataDir, identity.id, identity.displayName, newPassword)
      }
      return { ok: true, identity: { id: identity.id, displayName: identity.displayName } }
    }
  )

  ipcMain.handle('identity:has-remembered', () => hasRememberedCredentials(userDataDir))

  ipcMain.handle('identity:auto-login', async (): Promise<LoginResult> => {
    const stored = loadLastActiveCredentials(userDataDir)
    if (!stored) return { ok: false, error: 'No saved login.' }
    const identity = await identityRepo.verify(stored.displayName, stored.password)
    if (!identity) return { ok: false, error: 'Saved login no longer works — please log in again.' }
    setCurrentIdentity({
      ...identity,
      passwordHash: identityRepo.findByDisplayName(identity.displayName)!.password_hash,
      password: stored.password
    })
    void syncRelayAccount(identity.displayName, stored.password, mainWindow)
    return { ok: true, identity }
  })

  ipcMain.handle(
    'identity:remember',
    (_event, remember: boolean): { ok: true } | { ok: false; error: string } => {
      const identity = getCurrentIdentity()
      if (!identity) return { ok: false, error: 'Log in first.' }
      if (!remember) {
        forgetRememberedIdentity(userDataDir, identity.id)
        return { ok: true }
      }
      try {
        rememberIdentity(userDataDir, identity.id, identity.displayName, identity.password)
        return { ok: true }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Could not save login.' }
      }
    }
  )

  // Local test accounts — the schema/repo already support any number of
  // identity rows (one per display name); this just exposes listing and
  // switching between them. Handy for exercising the join flow without a
  // second device: host as one identity, switch to another, join your own
  // hosted campaign over the real network path.
  ipcMain.handle(
    'identity:list',
    (): { id: string; displayName: string; remembered: boolean; current: boolean }[] => {
      const current = getCurrentIdentity()
      return identityRepo.list().map((account) => ({
        ...account,
        remembered: isRemembered(userDataDir, account.id),
        current: account.id === current?.id
      }))
    }
  )

  ipcMain.handle(
    'identity:switch',
    async (
      _event,
      id: string,
      password: string | undefined,
      remember: boolean
    ): Promise<LoginResult> => {
      const row = identityRepo.findById(id)
      if (!row) return { ok: false, error: 'That account no longer exists.' }

      const resolvedPassword = password ?? loadRememberedPassword(userDataDir, id) ?? undefined
      if (resolvedPassword === undefined) return { ok: false, error: 'Password required.' }

      const identity = await identityRepo.verify(row.display_name, resolvedPassword)
      if (!identity) return { ok: false, error: 'Incorrect password.' }

      setCurrentIdentity({ ...identity, passwordHash: row.password_hash, password: resolvedPassword })
      void syncRelayAccount(identity.displayName, resolvedPassword, mainWindow)
      // Switching identities makes a joined session's relay auth belong to
      // the wrong account — never let it leak across the switch. Hosting
      // itself (if running) is untouched; it isn't tied to "who's currently
      // browsing" in this window.
      clearJoinedSession()

      if (remember) rememberIdentity(userDataDir, identity.id, identity.displayName, resolvedPassword)
      else if (isRemembered(userDataDir, identity.id)) touchLastActive(userDataDir, identity.id)

      return { ok: true, identity }
    }
  )

  ipcMain.handle(
    'identity:forget-saved',
    (_event, id: string): void => {
      forgetRememberedIdentity(userDataDir, id)
    }
  )

  // Appearance settings (theme colors, font) travel via the relay account,
  // piggybacking its already-existing per-account storage — same soft-fail
  // pattern as every other relay call here, since offline/no-account use
  // must keep working with purely local settings.
  ipcMain.handle('identity:pull-prefs', async (): Promise<unknown> => {
    const session = getRelaySession()
    if (!session) return null
    const result = await relayClient.getPrefs(session.token)
    return result.ok ? result.data.prefs : null
  })

  ipcMain.handle('identity:push-prefs', async (_event, prefs: unknown): Promise<void> => {
    const session = getRelaySession()
    if (!session) return
    void relayClient.setPrefs(session.token, prefs)
  })

  // --- Sessions -----------------------------------------------------------
  // Replaces LAN/Tailscale hosting entirely: starting a session opens one WS
  // to the relay's session room (sessionHost.ts); inviting a friend adds
  // their relay userId to that session's allow-list; joining is just
  // connecting to a session id you were invited to (sessionClient.ts).
  ipcMain.handle('sessions:start', async (): Promise<SessionStartResult> => {
    const identity = getCurrentIdentity()
    if (!identity) return { ok: false, error: 'Log in first.' }
    const relaySession = getRelaySession()
    if (!relaySession) return { ok: false, error: 'Not connected to the relay yet — try again in a moment.' }

    const existing = getHostedSession()
    if (existing) return { ok: true, sessionId: existing.sessionId }

    const started = await startSessionHost(relaySession.token, relaySession.username, mainWindow)
    if (!started.ok) return started
    setHostedSession({ sessionId: started.sessionId, ownerIdentityId: identity.id })
    return { ok: true, sessionId: started.sessionId }
  })

  ipcMain.handle('sessions:stop', async (): Promise<void> => {
    const hosted = getHostedSession()
    if (!hosted) return
    // Only the identity that started hosting can stop it — otherwise
    // switching to a test identity to try the join flow could accidentally
    // shut down the actual DM's table out from under them.
    const identity = getCurrentIdentity()
    if (identity?.id !== hosted.ownerIdentityId) return
    stopSessionHost()
    setHostedSession(null)
  })

  ipcMain.handle('sessions:status', (): SessionStatus => {
    const hosted = getHostedSession()
    if (!hosted) return { hosting: false }
    const owner = identityRepo.findById(hosted.ownerIdentityId)
    const identity = getCurrentIdentity()
    return {
      hosting: true,
      sessionId: hosted.sessionId,
      startedBy: owner?.display_name ?? 'someone else',
      isOwner: !!identity && identity.id === hosted.ownerIdentityId
    }
  })

  ipcMain.handle('sessions:invite', async (_event, friendUserId: string): Promise<ApiResult<void>> => {
    const hosted = getHostedSession()
    if (!hosted) return { ok: false, error: 'Not hosting.' }
    const relaySession = getRelaySession()
    if (!relaySession) return { ok: false, error: 'Not connected to the relay.' }
    const result = await inviteToSession(relaySession.token, friendUserId)
    return result.ok ? { ok: true, data: undefined } : result
  })

  ipcMain.handle('sessions:kick', async (_event, userId: string): Promise<ApiResult<void>> => {
    if (!getHostedSession()) return { ok: false, error: 'Not hosting.' }
    const relaySession = getRelaySession()
    if (!relaySession) return { ok: false, error: 'Not connected to the relay.' }
    const result = await kickFromSession(relaySession.token, String(userId))
    return result.ok ? { ok: true, data: undefined } : result
  })

  // Which view the window is showing. In a dev build you can host a session and also join it as a player (see
  // sessions:join below) — both use the same session id, so this is what tells the player's calls from the DM's own.
  let viewRole: 'dm' | 'player' = 'dm'
  ipcMain.handle('sessions:set-view-role', (_event, role: 'dm' | 'player'): void => {
    viewRole = role === 'player' ? 'player' : 'dm'
  })

  /** Whether a call naming `sessionId` is the DM working their own hosted session — not the dev build's self-joined player, whose calls go over the relay like any player's. */
  function isOwnHostedCall(sessionId: string): boolean {
    if (getHostedSession()?.sessionId !== sessionId) return false
    return !(viewRole === 'player' && getJoinedSession()?.sessionId === sessionId)
  }

  ipcMain.handle('sessions:join', async (_event, sessionId: string): Promise<ApiResult<void>> => {
    const relaySession = getRelaySession()
    if (!relaySession) return { ok: false, error: 'Not connected to the relay.' }
    // Joining your own hosted session as a player is a dev-build testing aid only.
    const self = getHostedSession()?.sessionId === sessionId
    if (self && app.isPackaged) return { ok: false, error: "You can't join your own session." }
    const result = await joinSession(sessionId, relaySession.token, relaySession.username, mainWindow, self)
    if (!result.ok) return result
    setJoinedSession({ sessionId })
    return { ok: true, data: undefined }
  })

  ipcMain.handle('sessions:leave', async (): Promise<void> => {
    leaveSession()
    setJoinedSession(null)
  })

  // --- Campaigns & notes --------------------------------------------------
  // Two ways to reach the same data: pass a `sessionId` to go over the relay
  // (a player reaching the DM they've joined, or the DM reaching their own
  // hosted session), or omit it to work directly against the DM's own host
  // database in-process — no network, no hosting required, so solo campaign
  // prep doesn't depend on anyone being connected.
  function requireJoinedSession(sessionId: string): { ok: false; error: string } | undefined {
    const joined = getJoinedSession()
    if (!joined || joined.sessionId !== sessionId) return { ok: false, error: 'Not connected to that session.' }
    return undefined
  }

  // Once a reconciliation attempt fails, don't retry it (and re-run the
  // backup step) on every subsequent call this session — ensureMyHostUser
  // runs on nearly every campaign/notes/folders IPC call, so a persistently
  // broken migration would otherwise spam backups and disk writes. Cleared
  // only by restarting the app, which is the same recovery step a real
  // failure here would need anyway.
  let hostUserMigrationFailure: string | null = null

  /**
   * The DM's own host-side account, ensured (not necessarily hosting).
   *
   * Pinned to the current relay session's userId when one is available —
   * that id is stable across every device this account ever logs into,
   * unlike a freshly-minted local uuid — so a campaign's ownership stays
   * recognizable no matter which machine hosts it (see hostUserMigration.ts
   * and vaultStore.ts's reassignVaultOwnerId for what "recognizable"
   * required). Falls back to today's per-machine hash-seeded row when
   * offline — hosting still works exactly as before, just without
   * cross-device portability for that session.
   */
  function ensureMyHostUser(): { db: ReturnType<typeof getHostDb>; userId: string } | { error: string } {
    const identity = getCurrentIdentity()
    if (!identity) return { error: 'Log in first.' }
    const db = getHostDb(userDataDir)
    const userRepo = new UserRepo(db)

    const relaySession = getRelaySession()
    if (!relaySession) {
      const hostUser = userRepo.ensureWithHash(identity.displayName, identity.passwordHash)
      return { db, userId: hostUser.id }
    }

    const desiredId = relaySession.userId
    const existing = userRepo.findByDisplayName(identity.displayName)

    if (!existing) {
      const collision = userRepo.findById(desiredId)
      if (collision) {
        // A local row at this EXACT id can only ever be this same relay
        // account — ids here are server-issued and authoritative, never
        // reused across different real accounts — so this isn't a genuine
        // conflict with someone else's row, just this account's own row
        // sitting under a display name that later fell out of sync (e.g.
        // a local rename via identity:update-display-name, which
        // deliberately never touches this table — see its own comment).
        // Renaming in place (rather than deleting it as stale debris, or
        // erroring out) is what actually reconnects the account's real
        // campaign data instead of stranding it under the old name.
        if (collision.password_hash !== identity.passwordHash) {
          db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(identity.passwordHash, desiredId)
        }
        if (collision.display_name !== identity.displayName) userRepo.rename(desiredId, identity.displayName)
        return { db, userId: desiredId }
      }
      const hostUser = userRepo.insertWithId(desiredId, identity.displayName, identity.passwordHash)
      return { db, userId: hostUser.id }
    }

    if (existing.id === desiredId) return { db, userId: desiredId }

    if (hostUserMigrationFailure) return { error: hostUserMigrationFailure }

    try {
      // A row may already sit at desiredId — e.g. this device previously
      // completed this exact migration and it carries real data of its
      // own, or its account was seeded here some other way. Either way it
      // IS this same relay account (ids here are server-issued and
      // authoritative), just possibly under a stale display name/password —
      // reassignHostUserId merges `existing`'s content onto it (rather than
      // colliding with it) when that's the case, so this always reduces to
      // one canonical row; the sync below then makes sure that surviving
      // row's display name/password match the identity logging in now.
      const { hostDbBackupPath, vaultBackupPath } = backupBeforeOwnerMigration(userDataDir)
      reassignHostUserId(db, existing.id, desiredId)
      if (getVaultPath()) reassignVaultOwnerId(existing.id, desiredId)
      const survivor = userRepo.findById(desiredId)
      if (survivor && survivor.password_hash !== identity.passwordHash) {
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(identity.passwordHash, desiredId)
      }
      if (survivor && survivor.display_name !== identity.displayName) userRepo.rename(desiredId, identity.displayName)
      console.log(
        `[NoteGoblin] Reconciled host account id for cross-device use (backup saved to ${hostDbBackupPath}${vaultBackupPath ? ` and ${vaultBackupPath}` : ''}).`
      )
      return { db, userId: desiredId }
    } catch (err) {
      hostUserMigrationFailure =
        err instanceof Error
          ? `Could not update this account for cross-device use: ${err.message}`
          : 'Could not update this account for cross-device use.'
      return { error: hostUserMigrationFailure }
    }
  }

  // Your campaigns' battle maps, quests and the rest follow you to your other devices once they change.
  startCampaignPushSweep(() => {
    if (!getCurrentIdentity()) return null
    const me = ensureMyHostUser()
    return 'error' in me ? null : me
  }, mainWindow)

  /**
   * Runs a campaignService call on the DM's own local (non-relay) path and
   * converts both ServiceResult failures AND thrown exceptions into an
   * ApiResult. Without this, a throw from a vault-mode repo (e.g. the vault
   * folder was moved/unmounted) crashes straight out of the IPC handler as a
   * rejected promise instead of a visible error message — the same failure
   * reaches the player-facing path fine because sessionHost's dispatch()
   * already has an equivalent catch.
   */
  function runService<T>(fn: () => ServiceResult<T>): ApiResult<T> {
    try {
      const result = fn()
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
    }
  }

  ipcMain.handle(
    'campaigns:players',
    async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<Array<{ userId: string; displayName: string }>>> => {
      if (!sessionId || isOwnHostedCall(sessionId)) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = campaignService.listCampaignPlayers(me.db, campaignId, me.userId)
        return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest('campaigns.players', { campaignId })
    }
  )

  ipcMain.handle(
    'campaigns:list',
    async (_event, sessionId?: string): Promise<ApiResult<Campaign[]>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        await discoverAndSyncCampaigns(me.db, me.userId, mainWindow)
        const result = campaignService.listCampaigns(me.db, me.userId)
        return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Campaign[]>('campaigns.list', {})
    }
  )

  ipcMain.handle(
    'campaigns:create',
    async (_event, name: string, sessionId?: string): Promise<ApiResult<Campaign>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        return runService(() => campaignService.createCampaign(me.db, me.userId, name))
      }
      // Campaigns are only ever created on your own table — the DM's side refuses this from a player.
      return { ok: false, error: 'Only the DM can create campaigns at this table.' }
    }
  )

  // DM-only, always local — you can only rename/delete your own campaign,
  // which always lives in your own host db, so there's no session-relay
  // path to mirror here (unlike list/create/join, which a joined player also
  // calls against the DM's campaign over the relay).
  ipcMain.handle('campaigns:rename', async (_event, campaignId: string, name: string): Promise<ApiResult<Campaign>> => {
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    const result = runService(() => campaignService.renameCampaign(me.db, campaignId, me.userId, name))
    // Players at the table see the new name (they fetch the campaign again on this), not the one they joined under.
    if (result.ok && getHostedSession()) broadcastActiveCampaignChanged()
    return result
  })

  ipcMain.handle('campaigns:delete', async (_event, campaignId: string): Promise<ApiResult<void>> => {
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    const result = runService(() => campaignService.deleteCampaign(me.db, campaignId, me.userId))
    // Its synced copy has to go too, or the next campaign list finds it and brings it back.
    if (result.ok) void forgetCampaign(campaignId)
    return result
  })

  ipcMain.handle(
    'campaigns:join',
    async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<Campaign>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = campaignService.joinCampaign(me.db, campaignId, me.userId)
        return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Campaign>('campaigns.join', { campaignId })
    }
  )

  ipcMain.handle(
    'campaigns:get-active',
    async (_event, sessionId?: string): Promise<ApiResult<Campaign | null>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = campaignService.getActiveCampaign(me.db, me.userId)
        if (result.ok && result.data) void pullCampaignIfNewer(me.db, result.data.id, me.userId, mainWindow)
        return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Campaign | null>('campaigns.getActive', {})
    }
  )

  ipcMain.handle(
    'campaigns:set-active',
    async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<Campaign>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        try {
          const result = campaignService.setActiveCampaign(me.db, campaignId, me.userId)
          if (result.ok) {
            if (getHostedSession()) broadcastActiveCampaignChanged()
            void pullCampaignIfNewer(me.db, result.data.id, me.userId, mainWindow)
          }
          return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
        }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Campaign>('campaigns.setActive', { campaignId })
    }
  )

  ipcMain.handle(
    'campaigns:join-active',
    async (_event, sessionId?: string): Promise<ApiResult<Campaign>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = campaignService.joinActiveCampaign(me.db, me.userId)
        return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Campaign>('campaigns.joinActive', {})
    }
  )

  ipcMain.handle(
    'notes:list',
    async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<Note[]>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = campaignService.listNotes(me.db, campaignId, me.userId)
        return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Note[]>('notes.list', { campaignId })
    }
  )

  ipcMain.handle(
    'notes:create',
    async (
      _event,
      campaignId: string,
      input: { title: string; bodyMarkdown: string; visibility: 'dm' | 'shared' | 'private'; folderId?: string | null },
      sessionId?: string
    ): Promise<ApiResult<Note>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        try {
          const result = campaignService.createNote(me.db, campaignId, me.userId, input)
          if (result.ok) {
            if (getHostedSession()) broadcastCampaignChanged(campaignId)
            campaignService.touchCampaignContentVersion(me.db, campaignId)
            schedulePushCampaign(me.db, campaignId, me.userId)
          }
          return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
        }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Note>('notes.create', { campaignId, input })
    }
  )

  ipcMain.handle(
    'notes:update',
    async (
      _event,
      campaignId: string,
      noteId: string,
      input: {
        title?: string
        bodyMarkdown?: string
        folderId?: string | null
        visibility?: 'dm' | 'shared' | 'private'
        editorUserIds?: string[]
        pinned?: boolean
      },
      sessionId?: string
    ): Promise<ApiResult<Note>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        try {
          const result = campaignService.updateNote(me.db, campaignId, noteId, me.userId, input)
          if (result.ok) {
            if (getHostedSession()) broadcastCampaignChanged(campaignId)
            campaignService.touchCampaignContentVersion(me.db, campaignId)
            schedulePushCampaign(me.db, campaignId, me.userId)
          }
          return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
        }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Note>('notes.update', { campaignId, noteId, input })
    }
  )

  ipcMain.handle(
    'notes:remove',
    async (_event, campaignId: string, noteId: string, sessionId?: string): Promise<ApiResult<void>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        try {
          const result = campaignService.deleteNote(me.db, campaignId, noteId, me.userId)
          if (result.ok) {
            if (getHostedSession()) broadcastCampaignChanged(campaignId)
            campaignService.touchCampaignContentVersion(me.db, campaignId)
            schedulePushCampaign(me.db, campaignId, me.userId)
          }
          return result.ok ? { ok: true, data: undefined } : { ok: false, error: result.error }
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
        }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<void>('notes.remove', { campaignId, noteId })
    }
  )

  ipcMain.handle('quests:get', async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<CampaignQuests>> => {
    if (!sessionId) {
      const me = ensureMyHostUser()
      if ('error' in me) return { ok: false, error: me.error }
      const result = campaignService.getQuests(me.db, campaignId, me.userId)
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
    }
    const err = requireJoinedSession(sessionId)
    if (err) return err
    return sendSessionRequest<CampaignQuests>('quests.get', { campaignId })
  })

  // The maps: DM-written and kept locally; a player reads the shown ones, and asks for a picture (it arrives in pieces).
  ipcMain.handle('worldMap:get', async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<CampaignMaps>> => {
    if (!sessionId) {
      const me = ensureMyHostUser()
      if ('error' in me) return { ok: false, error: me.error }
      const result = campaignService.getMaps(me.db, campaignId, me.userId)
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
    }
    const err = requireJoinedSession(sessionId)
    if (err) return err
    return sendSessionRequest<CampaignMaps>('worldMap.get', { campaignId })
  })
  const mapsChanged = (campaignId: string): void => {
    mainWindow.webContents.send('ws:campaign-changed', { sessionId: '', campaignId })
    if (getHostedSession()) broadcastCampaignChanged(campaignId)
  }
  ipcMain.handle('worldMap:save', async (_event, campaignId: string, doc: unknown): Promise<ApiResult<CampaignMaps>> => {
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    const result = campaignService.saveMaps(me.db, campaignId, me.userId, doc)
    if (result.ok) mapsChanged(campaignId)
    return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
  })
  // A map's picture — or, `forPlayers`, the copy with its fog burned in that players get.
  ipcMain.handle('worldMap:set-image', async (_event, campaignId: string, mapId: unknown, image: unknown, forPlayers?: boolean): Promise<ApiResult<string | null>> => {
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    const result = campaignService.setMapImage(me.db, campaignId, me.userId, mapId, image, forPlayers === true)
    if (result.ok) mapsChanged(campaignId)
    return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
  })
  // The DM's own picture straight away; a player's arrives later as ws:world-map-image.
  ipcMain.handle('worldMap:image', async (_event, campaignId: string, mapId: string, sessionId?: string): Promise<ApiResult<string | null>> => {
    if (!sessionId) {
      const me = ensureMyHostUser()
      if ('error' in me) return { ok: false, error: me.error }
      const result = campaignService.getMapImage(me.db, campaignId, me.userId, mapId)
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
    }
    const err = requireJoinedSession(sessionId)
    if (err) return err
    const asked = await sendSessionRequest<{ imageId: string | null }>('worldMap.image', { campaignId, mapId })
    return asked.ok ? { ok: true, data: null } : asked
  })

  // The reputation tracker: DM-written and always local, like the quest log; a player reads their part over the session.
  ipcMain.handle('reputation:get', async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<CampaignReputation>> => {
    if (!sessionId) {
      const me = ensureMyHostUser()
      if ('error' in me) return { ok: false, error: me.error }
      const result = campaignService.getReputation(me.db, campaignId, me.userId)
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
    }
    const err = requireJoinedSession(sessionId)
    if (err) return err
    return sendSessionRequest<CampaignReputation>('reputation.get', { campaignId })
  })

  ipcMain.handle('reputation:save', async (_event, campaignId: string, doc: unknown): Promise<ApiResult<CampaignReputation>> => {
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    const result = campaignService.saveReputation(me.db, campaignId, me.userId, doc)
    if (result.ok) {
      mainWindow.webContents.send('ws:campaign-changed', { sessionId: '', campaignId })
      if (getHostedSession()) broadcastCampaignChanged(campaignId)
    }
    return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
  })

  // Shared collections: the DM's computer holds them; a player's reads and changes go to it over the session.
  ipcMain.handle('boards:get', async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<CampaignBoards>> => {
    if (!sessionId) {
      const me = ensureMyHostUser()
      if ('error' in me) return { ok: false, error: me.error }
      const result = campaignService.getBoards(me.db, campaignId, me.userId)
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
    }
    const err = requireJoinedSession(sessionId)
    if (err) return err
    return sendSessionRequest<CampaignBoards>('boards.get', { campaignId })
  })
  ipcMain.handle('boards:change', async (_event, campaignId: string, change: unknown, sessionId?: string): Promise<ApiResult<BoardActor>> => {
    if (!sessionId) {
      const me = ensureMyHostUser()
      if ('error' in me) return { ok: false, error: me.error }
      const result = campaignService.changeBoards(me.db, campaignId, me.userId, change)
      if (result.ok && getHostedSession()) broadcastBoardChange(campaignId, change, result.data)
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
    }
    const err = requireJoinedSession(sessionId)
    if (err) return err
    return sendSessionRequest<BoardActor>('boards.change', { campaignId, change })
  })
  ipcMain.handle('boards:presence', (_event, campaignId: string, presence: unknown, sessionId?: string): void => {
    if (sessionId) {
      if (!requireJoinedSession(sessionId)) void sendSessionRequest('boards.presence', { campaignId, presence })
      return
    }
    if (!getHostedSession()) return
    const p = presence as Partial<BoardPresence> | null
    if (!p || typeof p.boardId !== 'string') return
    const me = ensureMyHostUser()
    const mark = p.mark === undefined ? undefined : readMark(p.mark)
    const cursor = p.cursor && Number.isFinite(p.cursor.x) && Number.isFinite(p.cursor.y) ? { x: p.cursor.x, y: p.cursor.y } : null
    broadcastBoardPresence(campaignId, { boardId: p.boardId, userId: 'error' in me ? 'dm' : me.userId, name: 'DM', colour: '#e8a33d', cursor, ...(mark ? { mark } : {}) })
  })

  // The party stash: the DM's own computer holds it; a player's read and changes go to it over the session.
  ipcMain.handle('stash:get', async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<CampaignStash>> => {
    if (!sessionId) {
      const me = ensureMyHostUser()
      if ('error' in me) return { ok: false, error: me.error }
      const result = campaignService.getStash(me.db, campaignId, me.userId)
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
    }
    const err = requireJoinedSession(sessionId)
    if (err) return err
    return sendSessionRequest<CampaignStash>('stash.get', { campaignId })
  })

  // The session log: kept on the DM's own computer; a player reads it over the session.
  ipcMain.handle('sessionLogs:get', async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<SessionLog[]>> => {
    if (!sessionId) {
      const me = ensureMyHostUser()
      if ('error' in me) return { ok: false, error: me.error }
      const result = campaignService.getSessionLogs(me.db, campaignId, me.userId)
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
    }
    const err = requireJoinedSession(sessionId)
    if (err) return err
    return sendSessionRequest<SessionLog[]>('sessionLogs.get', { campaignId })
  })

  ipcMain.handle('stash:change', async (_event, campaignId: string, change: unknown, sessionId?: string): Promise<ApiResult<CampaignStash>> => {
    if (!sessionId) {
      const me = ensureMyHostUser()
      if ('error' in me) return { ok: false, error: me.error }
      const result = campaignService.changeStash(me.db, campaignId, me.userId, change)
      if (result.ok) {
        mainWindow.webContents.send('ws:campaign-changed', { sessionId: '', campaignId })
        if (getHostedSession()) broadcastCampaignChanged(campaignId)
      }
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
    }
    const err = requireJoinedSession(sessionId)
    if (err) return err
    return sendSessionRequest<CampaignStash>('stash.change', { campaignId, change })
  })

  // DM-only and always local, like the vehicles: players see the change by re-reading.
  ipcMain.handle('quests:save', async (_event, campaignId: string, quests: unknown): Promise<ApiResult<CampaignQuests>> => {
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    try {
      const before = campaignService.getQuests(me.db, campaignId, me.userId)
      const result = campaignService.saveQuests(me.db, campaignId, me.userId, quests)
      if (result.ok) {
        mainWindow.webContents.send('ws:campaign-changed', { sessionId: '', campaignId })
        if (getHostedSession()) {
          broadcastCampaignChanged(campaignId)
          // Phones hear about quests the party can now see, and shared ones that finish or fail.
          const was = new Map((before.ok ? before.data.quests : []).map((q) => [q.id, q]))
          for (const q of result.data.quests) {
            const old = was.get(q.id)
            if (!q.shared) continue
            const to = q.forPlayers?.length ? { toUserIds: q.forPlayers } : {}
            if (!old?.shared) pushToTable(campaignId, { kind: 'quest', title: q.title, text: [q.giver && `from ${q.giver}`, q.detail].filter(Boolean).join(': '), ...to })
            else if (q.status !== old.status && q.status !== 'active') pushToTable(campaignId, { kind: q.status === 'done' ? 'quest-done' : 'quest-failed', title: q.title, ...to })
          }
        }
      }
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
    }
  })

  // A finished quest's coins and XP, split evenly between the players connected to the campaign and sent to each —
  // once: the quest is marked paid. The amounts come from the saved quest, not from the screen.
  // A finished quest pays out, once each: its items (from the Codex, or written in) into the party stash — no one
  // needs to be at the table for that — and its coins and XP split evenly between the players connected to the
  // campaign and sent to each. The amounts come from the saved quest, not from the screen.
  ipcMain.handle('quests:award', async (_event, campaignId: string, questId: string): Promise<QuestAwardResult> => {
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    const log = campaignService.getQuests(me.db, campaignId, me.userId)
    if (!log.ok) return { ok: false, error: log.error }
    const quest = log.data.quests.find((q) => q.id === questId)
    if (!quest || quest.status !== 'done') return { ok: false, error: 'That quest isn’t finished.' }
    const payCoins = !quest.rewarded && hasPayout(quest)
    if (!payCoins && !hasItemsToStash(quest)) return { ok: false, error: quest.rewarded ? 'Its rewards were already handed out.' : 'It has nothing to hand out.' }

    const changed: Partial<Quest> = {}
    const stashed: string[] = []
    if (hasItemsToStash(quest)) {
      const from = `From “${quest.title}”`
      for (const entry of quest.rewardEntries ?? []) {
        const added = campaignService.changeStash(me.db, campaignId, me.userId, { op: 'add', name: entry.name, note: from, codex: { kind: entry.kind, id: entry.id } })
        if (added.ok) stashed.push(entry.name)
      }
      if (quest.rewardItems) {
        const added = campaignService.changeStash(me.db, campaignId, me.userId, { op: 'add', name: quest.rewardItems, note: from })
        if (added.ok) stashed.push(quest.rewardItems)
      }
      changed.itemsStashed = true
    }
    const finish = (): void => {
      const saved = campaignService.saveQuests(me.db, campaignId, me.userId, { quests: log.data.quests.map((q) => (q.id === questId ? { ...q, ...changed } : q)) })
      if (saved.ok) {
        mainWindow.webContents.send('ws:campaign-changed', { sessionId: '', campaignId })
        if (getHostedSession()) broadcastCampaignChanged(campaignId)
      }
    }
    if (!payCoins) {
      finish()
      return { ok: true, players: 0, coinsEach: {}, xpEach: 0, coinsLeftover: {}, stashed }
    }
    // A quest for some of the party pays just them.
    const party = getHostedSession() ? playersInCampaign(campaignId).filter((id) => questIsFor(quest, id)) : []
    if (party.length === 0) {
      finish()
      const error = !getHostedSession() ? 'Start hosting to hand them out.' : quest.forPlayers?.length ? 'None of the players it’s for are at the table.' : 'No players are at the table to hand them to.'
      return { ok: false, error, stashed }
    }
    // Each currency split on its own: what's left of one isn't changed into another.
    const coinsEach: Record<string, number> = {}
    const coinsLeftover: Record<string, number> = {}
    for (const [id, total] of coinList(quest.rewardCoins)) {
      const share = splitReward(total, party.length)
      if (share.each) coinsEach[id] = share.each
      if (share.leftover) coinsLeftover[id] = share.leftover
    }
    const xp = splitReward(quest.rewardXp ?? 0, party.length)
    sendQuestReward(party, quest.title, coinsEach, xp.each)
    // What each of them got, on their phones too.
    const each = [...coinList(coinsEach).map(([id, n]) => `${n} ${id}`), ...(xp.each ? [`${xp.each} XP`] : [])].join(', ')
    if (each) pushToTable(campaignId, { kind: 'reward', toUserIds: party, title: quest.title, text: `${each} each` })
    changed.rewarded = true
    finish()
    return { ok: true, players: party.length, coinsEach, xpEach: xp.each, coinsLeftover, stashed }
  })

  ipcMain.handle(
    'vehicles:get',
    async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<CampaignVehicles>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = campaignService.getVehicles(me.db, campaignId, me.userId)
        return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<CampaignVehicles>('vehicles.get', { campaignId })
    }
  )

  // DM-only and always local, like enabling packs: a player's crew rolls go through the dice log, not here.
  ipcMain.handle('vehicles:save', async (_event, campaignId: string, vehicles: CampaignVehicles): Promise<ApiResult<CampaignVehicles>> => {
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    try {
      const result = campaignService.saveVehicles(me.db, campaignId, me.userId, vehicles)
      if (result.ok) {
        // This window's other panels (the initiative tracker) refresh too, and players refetch while hosting.
        mainWindow.webContents.send('ws:campaign-changed', { sessionId: '', campaignId })
        if (getHostedSession()) broadcastCampaignChanged(campaignId)
      }
      return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
    }
  })

  ipcMain.handle(
    'calendar:event-note',
    async (_event, campaignId: string, eventId: string, sessionId?: string): Promise<ApiResult<Note>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        return runService(() => campaignService.getCalendarEventNote(me.db, campaignId, eventId, me.userId))
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Note>('calendar.eventNote', { campaignId, eventId })
    }
  )

  ipcMain.handle(
    'calendar:get',
    async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<CampaignCalendar | null>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = campaignService.getCalendar(me.db, campaignId, me.userId)
        return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<CampaignCalendar | null>('calendar.get', { campaignId })
    }
  )

  ipcMain.handle(
    'calendar:save',
    async (
      _event,
      campaignId: string,
      config: CalendarConfig,
      sessionId?: string
    ): Promise<ApiResult<CampaignCalendar>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        try {
          const result = campaignService.saveCalendar(me.db, campaignId, me.userId, config)
          if (result.ok) {
            // Notify this same window regardless of hosting — otherwise a
            // save only ever updates the one hook instance that made the
            // call (CalendarPanel's own, via its return value); any other
            // component independently watching this campaign's calendar in
            // the same window (Goblin Bard's weather-driven ambience, see
            // MusicButton.tsx) never found out the current date/weather had
            // changed unless a live session happened to also be hosted.
            // Same "always notify locally, additionally broadcast if
            // hosting" convention the vault file watcher already uses.
            mainWindow.webContents.send('ws:campaign-changed', { sessionId: '', campaignId })
            if (getHostedSession()) broadcastCampaignChanged(campaignId)
          }
          return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
        }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<CampaignCalendar>('calendar.save', { campaignId, config })
    }
  )

  ipcMain.handle(
    'calendar:remove',
    async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<void>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        try {
          const result = campaignService.deleteCalendar(me.db, campaignId, me.userId)
          if (result.ok && getHostedSession()) broadcastCampaignChanged(campaignId)
          return result.ok ? { ok: true, data: undefined } : { ok: false, error: result.error }
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
        }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<void>('calendar.remove', { campaignId })
    }
  )

  ipcMain.handle(
    'sessionDecks:list',
    async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<SessionDeck[]>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        return runService(() => campaignService.listSessionDecks(me.db, campaignId, me.userId))
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<SessionDeck[]>('sessionDecks.list', { campaignId })
    }
  )

  ipcMain.handle(
    'sessionDecks:create',
    async (_event, campaignId: string, title: string, sessionId?: string): Promise<ApiResult<SessionDeck>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = runService(() => campaignService.createSessionDeck(me.db, campaignId, me.userId, title))
        if (result.ok && getHostedSession()) broadcastCampaignChanged(campaignId)
        return result
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<SessionDeck>('sessionDecks.create', { campaignId, title })
    }
  )

  ipcMain.handle(
    'sessionDecks:update',
    async (
      _event,
      campaignId: string,
      deckId: string,
      input: { title?: string; scenes?: SessionScene[] },
      sessionId?: string
    ): Promise<ApiResult<SessionDeck>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = runService(() => campaignService.updateSessionDeck(me.db, campaignId, deckId, me.userId, input))
        if (result.ok && getHostedSession()) broadcastCampaignChanged(campaignId)
        return result
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<SessionDeck>('sessionDecks.update', { campaignId, deckId, input })
    }
  )

  ipcMain.handle(
    'sessionDecks:remove',
    async (_event, campaignId: string, deckId: string, sessionId?: string): Promise<ApiResult<void>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = runService(() => campaignService.deleteSessionDeck(me.db, campaignId, deckId, me.userId))
        if (result.ok && getHostedSession()) broadcastCampaignChanged(campaignId)
        return result
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<void>('sessionDecks.remove', { campaignId, deckId })
    }
  )

  ipcMain.handle(
    'sessionDecks:addScene',
    async (_event, campaignId: string, deckId: string, title: string, sessionId?: string): Promise<ApiResult<Note>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = runService(() => campaignService.addSceneToDeck(me.db, campaignId, deckId, me.userId, title))
        if (result.ok && getHostedSession()) broadcastCampaignChanged(campaignId)
        return result
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Note>('sessionDecks.addScene', { campaignId, deckId, title })
    }
  )

  ipcMain.handle(
    'sessionDecks:removeScene',
    async (_event, campaignId: string, deckId: string, noteId: string, sessionId?: string): Promise<ApiResult<void>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = runService(() => campaignService.removeSceneFromDeck(me.db, campaignId, deckId, me.userId, noteId))
        if (result.ok && getHostedSession()) broadcastCampaignChanged(campaignId)
        return result
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<void>('sessionDecks.removeScene', { campaignId, deckId, noteId })
    }
  )

  ipcMain.handle(
    'sessionDecks:getLive',
    async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<LiveSceneState>> => {
      if (!sessionId) {
        return { ok: true, data: getLiveSceneState(campaignId) }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<LiveSceneState>('sessionDecks.getLive', { campaignId })
    }
  )

  // Presenting itself is always a purely local, DM-only action — there's no
  // relay path for these three, since only the host can ever be the one
  // presenting their own deck (mirrors initiative:broadcast's shape below).
  ipcMain.handle('sessionDecks:present', (_event, campaignId: string, deckId: string): void => {
    const me = ensureMyHostUser()
    if (!('error' in me)) {
      // Its first scene is shown to the table now (before the deck's marked presented — see revealScene).
      campaignService.revealScene(me.db, campaignId, deckId, me.userId, 0, playersInCampaign(campaignId))
      const result = campaignService.markDeckPresented(me.db, campaignId, deckId, me.userId)
      // Flips the deck from invisible-to-players to visible — even a player
      // just sitting on the Sessions tab (not yet auto-followed anything)
      // needs their notes/decks lists to refetch and reveal it right as
      // presenting starts, same as any other note/deck change.
      if (result.ok && getHostedSession()) broadcastCampaignChanged(campaignId)
    }
    if (getHostedSession()) startPresentingDeck(campaignId, deckId)
  })
  ipcMain.handle('sessionDecks:setScene', (_event, sceneIndex: number, campaignId?: string, deckId?: string): void => {
    // Stepping onto a scene shows it to the table for good; players refetch to see it.
    if (typeof campaignId === 'string' && typeof deckId === 'string' && Number.isInteger(sceneIndex)) {
      const me = ensureMyHostUser()
      if (!('error' in me)) {
        const result = campaignService.revealScene(me.db, campaignId, deckId, me.userId, sceneIndex, playersInCampaign(campaignId))
        if (result.ok && result.data && getHostedSession()) broadcastCampaignChanged(campaignId)
      }
    }
    if (getHostedSession()) setLiveScene(sceneIndex)
  })
  ipcMain.handle('sessionDecks:stopPresenting', (): void => {
    if (getHostedSession()) stopPresentingDeck()
  })

  ipcMain.handle(
    'folders:list',
    async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<Folder[]>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        return runService(() => campaignService.listFolders(me.db, campaignId, me.userId))
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Folder[]>('folders.list', { campaignId })
    }
  )

  ipcMain.handle(
    'folders:create',
    async (
      _event,
      campaignId: string,
      input: { name: string; visibility: 'dm' | 'shared' | 'private'; parentFolderId?: string | null },
      sessionId?: string
    ): Promise<ApiResult<Folder>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        try {
          const result = campaignService.createFolder(me.db, campaignId, me.userId, input)
          if (result.ok) {
            if (getHostedSession()) broadcastCampaignChanged(campaignId)
            campaignService.touchCampaignContentVersion(me.db, campaignId)
            schedulePushCampaign(me.db, campaignId, me.userId)
          }
          return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
        }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Folder>('folders.create', { campaignId, input })
    }
  )

  ipcMain.handle(
    'folders:update',
    async (
      _event,
      campaignId: string,
      folderId: string,
      input: { name?: string; parentFolderId?: string | null; visibility?: 'dm' | 'shared' | 'private' },
      sessionId?: string
    ): Promise<ApiResult<Folder>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        try {
          const result = campaignService.updateFolder(me.db, campaignId, folderId, me.userId, input)
          if (result.ok) {
            if (getHostedSession()) broadcastCampaignChanged(campaignId)
            campaignService.touchCampaignContentVersion(me.db, campaignId)
            schedulePushCampaign(me.db, campaignId, me.userId)
          }
          return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
        }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Folder>('folders.update', { campaignId, folderId, input })
    }
  )

  ipcMain.handle(
    'folders:remove',
    async (_event, campaignId: string, folderId: string, sessionId?: string): Promise<ApiResult<void>> => {
      if (!sessionId) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        try {
          const result = campaignService.deleteFolder(me.db, campaignId, folderId, me.userId)
          if (result.ok) {
            if (getHostedSession()) broadcastCampaignChanged(campaignId)
            campaignService.touchCampaignContentVersion(me.db, campaignId)
            schedulePushCampaign(me.db, campaignId, me.userId)
          }
          return result.ok ? { ok: true, data: undefined } : { ok: false, error: result.error }
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
        }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<void>('folders.remove', { campaignId, folderId })
    }
  )

  // --- Messages (campaign chat) ------------------------------------------
  ipcMain.handle(
    'messages:list',
    async (_event, campaignId: string, sessionId?: string): Promise<ApiResult<Message[]>> => {
      // The DM's chat passes their own hosted session's id — that's still the local path, not a joined session.
      if (!sessionId || isOwnHostedCall(sessionId)) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        const result = campaignService.listMessages(me.db, campaignId, me.userId)
        return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Message[]>('messages.list', { campaignId })
    }
  )

  ipcMain.handle(
    'messages:send',
    async (
      _event,
      campaignId: string,
      input: { channel: 'party' | 'whisper'; recipientUserId?: string; body: string },
      sessionId?: string
    ): Promise<ApiResult<Message>> => {
      if (!sessionId || isOwnHostedCall(sessionId)) {
        const me = ensureMyHostUser()
        if ('error' in me) return { ok: false, error: me.error }
        try {
          const result = campaignService.sendMessage(me.db, campaignId, me.userId, input)
          if (result.ok && getHostedSession()) broadcastMessage(campaignId, result.data)
          return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
        }
      }
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest<Message>('messages.send', { campaignId, input })
    }
  )

  // --- Characters -----------------------------------------------------
  // --- Content packs ------------------------------------------------------
  // The personal library is local (content_packs in local.sqlite3); a
  // campaign's enabled packs live on the DM's host (campaign_packs) and reach
  // players over the session and in their offline snapshots. See
  // docs/homebrew-engine.md, phase 5.
  const packLibrary = new PackLibraryRepo(localDb)
  initPackCloudSync(packLibrary, mainWindow)

  /**
   * Every content pack this machine knows — the SRD, this identity's
   * library, packs from cached campaigns, and packs enabled in campaigns it
   * hosts — so a saved sheet's ids can be resolved into any of them (see
   * migrate.ts's normalizeSheet). First copy of an id wins.
   */
  function knownPacks(): ContentPack[] {
    const identity = getCurrentIdentity()
    if (!identity) return [srdPack()]
    // Every character read and save resolves against these, and reading them means pulling megabytes of pack JSON
    // out of the databases — so they're kept until something actually changes, which a cheap query of just the
    // rows' ids, times and sizes tells us.
    const signature = knownPacksSignature(identity.id)
    if (knownPacksCache && knownPacksCache.signature === signature) return knownPacksCache.packs
    const packs = readKnownPacks(identity.id)
    knownPacksCache = { signature, packs }
    return packs
  }
  let knownPacksCache: { signature: string; packs: ContentPack[] } | null = null

  function knownPacksSignature(identityId: string): string {
    const rows = (db: typeof localDb, sql: string, ...args: unknown[]): string => JSON.stringify(db.prepare(sql).raw().all(...args))
    let hosted = ''
    try {
      hosted = rows(getHostDb(userDataDir), 'SELECT campaign_id, pack_id, updated_at, length(pack_json) FROM campaign_packs ORDER BY campaign_id, position')
    } catch {
      /* no host db yet */
    }
    return [
      identityId,
      rows(localDb, 'SELECT pack_id, updated_at, length(pack_json) FROM content_packs WHERE identity_id = ? ORDER BY pack_id', identityId),
      rows(localDb, 'SELECT campaign_id, synced_at, length(packs_json) FROM cached_campaigns WHERE identity_id = ? ORDER BY campaign_id', identityId),
      hosted
    ].join('\n')
  }

  function readKnownPacks(identityId: string): ContentPack[] {
    const all: ContentPack[] = [srdPack(), ...packLibrary.list(identityId).map((p) => p.pack), ...snapshotRepo.allPacks(identityId)]
    try {
      const hosted = getHostDb(userDataDir).prepare('SELECT DISTINCT campaign_id FROM campaign_packs').all() as { campaign_id: string }[]
      const repo = new CampaignPackRepo(getHostDb(userDataDir))
      for (const { campaign_id } of hosted) all.push(...repo.list(campaign_id).map((e) => e.pack))
    } catch {
      /* no host db yet — nothing hosted */
    }
    const seen = new Set<string>()
    return all.filter((p) => !seen.has(p.id) && seen.add(p.id))
  }

  ipcMain.handle('packs:list', () => {
    const identity = getCurrentIdentity()
    if (!identity) return { ok: false, error: 'Log in first.' }
    return { ok: true, data: packLibrary.list(identity.id) }
  })

  ipcMain.handle('packs:import', async () => {
    const identity = getCurrentIdentity()
    if (!identity) return { ok: false, error: 'Log in first.' }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Import content packs',
      properties: ['openFile', 'multiSelections'],
      filters: [
        // Files are named *.ngpack.json; the dialog can only filter on the last extension.
        { name: 'NoteGoblin content packs', extensions: ['json'] },
        { name: 'All files', extensions: ['*'] }
      ]
    })
    mainWindow.focus()
    if (result.canceled || result.filePaths.length === 0) return { ok: true, data: null }
    const imported: Array<{ pack: ContentPack; replaced: boolean; warnings: PackIssue[] }> = []
    const failed: Array<{ fileName: string; issues: PackIssue[] }> = []
    for (const filePath of result.filePaths) {
      let text: string
      try {
        text = await readFile(filePath, 'utf8')
      } catch (err) {
        failed.push({ fileName: basename(filePath), issues: [{ severity: 'error', path: '', message: err instanceof Error ? err.message : 'Could not read the file.' }] })
        continue
      }
      // Packs already in the library (and any imported earlier in this same batch) are available as dependencies.
      const read = readPackFile(text, [...packLibrary.list(identity.id).map((p) => p.pack), ...imported.map((i) => i.pack)])
      if (!read.ok) {
        failed.push({ fileName: basename(filePath), issues: read.issues })
        continue
      }
      const replaced = !!packLibrary.get(identity.id, read.pack.id)
      packLibrary.save(identity.id, read.pack)
      queueCloudPack(read.pack.id)
      imported.push({ pack: read.pack, replaced, warnings: read.issues })
    }
    return { ok: true, data: { imported, failed } }
  })

  ipcMain.handle('packs:export', async (_event, packId: string) => {
    const identity = getCurrentIdentity()
    if (!identity) return { ok: false, error: 'Log in first.' }
    const pack = packLibrary.get(identity.id, packId)
    if (!pack) return { ok: false, error: 'That pack isn’t in your library.' }
    const result = await dialog.showSaveDialog(mainWindow, {
      title: `Export ${pack.name}`,
      defaultPath: packFileName(pack),
      filters: [{ name: 'NoteGoblin content pack', extensions: ['json'] }]
    })
    mainWindow.focus()
    if (result.canceled || !result.filePath) return { ok: true, data: false }
    try {
      await writeFile(result.filePath, writePackFile(pack), 'utf8')
      return { ok: true, data: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not write the file.' }
    }
  })

  ipcMain.handle('packs:save', (_event, input: unknown, previousId?: string) => {
    const identity = getCurrentIdentity()
    if (!identity) return { ok: false, error: 'Log in first.' }
    const others = packLibrary.list(identity.id).map((p) => p.pack)
    const id = input && typeof input === 'object' && 'id' in input ? (input as { id: unknown }).id : undefined
    const read = readPackFile(JSON.stringify(input), others.filter((p) => p.id !== id && p.id !== previousId))
    if (!read.ok) return { ok: true, data: { saved: false, issues: read.issues } }
    if (read.pack.id !== previousId && others.some((p) => p.id === read.pack.id)) {
      return { ok: true, data: { saved: false, issues: [{ severity: 'error', path: 'id', message: `Your library already has a pack with the id "${read.pack.id}".` }] } }
    }
    packLibrary.save(identity.id, read.pack)
    queueCloudPack(read.pack.id)
    if (previousId && previousId !== read.pack.id) {
      packLibrary.remove(identity.id, previousId)
      queueCloudPackRemoval(previousId)
    }
    return { ok: true, data: { saved: true, pack: read.pack, warnings: read.issues } }
  })

  ipcMain.handle('packs:remove', (_event, packId: string) => {
    const identity = getCurrentIdentity()
    if (!identity) return { ok: false, error: 'Log in first.' }
    // Removing from the library never touches a campaign: an enabled copy lives on in campaign_packs.
    packLibrary.remove(identity.id, packId)
    queueCloudPackRemoval(packId)
    return { ok: true, data: undefined }
  })

  ipcMain.handle('campaignPacks:list', async (_event, campaignId: string, sessionId?: string) => {
    if (!sessionId) {
      const me = ensureMyHostUser()
      if ('error' in me) return { ok: false, error: me.error }
      return runService(() => campaignService.listCampaignPacks(me.db, campaignId, me.userId))
    }
    const err = requireJoinedSession(sessionId)
    if (err) return err
    return sendSessionRequest('campaignPacks.list', { campaignId })
  })

  /** DM-only and local: tells this window and (if hosting) every player to re-fetch the campaign's packs. */
  function notifyCampaignPacksChanged(campaignId: string): void {
    mainWindow.webContents.send('ws:campaign-changed', { sessionId: '', campaignId })
    if (getHostedSession()) broadcastCampaignChanged(campaignId)
  }

  ipcMain.handle('campaignPacks:enable', (_event, campaignId: string, packId: string) => {
    const identity = getCurrentIdentity()
    if (!identity) return { ok: false, error: 'Log in first.' }
    const pack = packLibrary.get(identity.id, packId)
    if (!pack) return { ok: false, error: 'That pack isn’t in your library.' }
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    const result = runService(() => campaignService.enableCampaignPack(me.db, campaignId, me.userId, pack))
    if (result.ok) notifyCampaignPacksChanged(campaignId)
    return result
  })

  ipcMain.handle('campaignPacks:disable', (_event, campaignId: string, packId: string) => {
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    const result = runService(() => campaignService.disableCampaignPack(me.db, campaignId, me.userId, packId))
    if (result.ok) notifyCampaignPacksChanged(campaignId)
    return result
  })

  ipcMain.handle('campaignPacks:move', (_event, campaignId: string, packId: string, delta: -1 | 1) => {
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    const result = runService(() => campaignService.moveCampaignPack(me.db, campaignId, me.userId, packId, delta))
    if (result.ok) notifyCampaignPacksChanged(campaignId)
    return result
  })

  // Entirely local — owned by the local identity, never routed over the
  // network, so no address/host concept applies here at all.
  const characterRepo = new CharacterRepo(localDb, knownPacks)

  function toCharacterSheet(row: CharacterRow): CharacterSheet {
    // Normalized on read too, so a sheet not saved since before the content engine still arrives in format v2.
    // On its own packs, so characters never mix them (an older sheet gets its pack list filled in).
    const sheet = normalizeWithOwnPacks({ ...emptyCharacterSheet(), ...JSON.parse(row.sheet_json || '{}') }, knownPacks())
    return {
      ...sheet,
      id: row.id,
      name: row.name,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }
  }

  ipcMain.handle('characters:list', async (): Promise<ApiResult<CharacterSheet[]>> => {
    const identity = getCurrentIdentity()
    if (!identity) return { ok: false, error: 'Log in first.' }
    // Sheets from your other devices first, so a new device starts with them and an older copy here never goes up over a newer one.
    await pullCloudCharacters(characterRepo, identity.id)
    return { ok: true, data: characterRepo.listByOwner(identity.id).map(toCharacterSheet) }
  })

  ipcMain.handle(
    'characters:create',
    (_event, name: string, sheet: CharacterSheetData): ApiResult<CharacterSheet> => {
      const identity = getCurrentIdentity()
      if (!identity) return { ok: false, error: 'Log in first.' }
      if (name.trim().length < 1) return { ok: false, error: 'Give your character a name.' }
      return {
        ok: true,
        data: toCharacterSheet(characterRepo.create(identity.id, name.trim(), sheet))
      }
    }
  )

  ipcMain.handle(
    'characters:update',
    (
      _event,
      id: string,
      input: Partial<CharacterSheetData> & { name?: string }
    ): ApiResult<CharacterSheet> => {
      const identity = getCurrentIdentity()
      if (!identity) return { ok: false, error: 'Log in first.' }
      const updated = characterRepo.update(id, identity.id, input)
      if (!updated) return { ok: false, error: 'Character not found.' }
      return { ok: true, data: toCharacterSheet(updated) }
    }
  )

  ipcMain.handle('characters:remove', (_event, id: string): ApiResult<void> => {
    const identity = getCurrentIdentity()
    if (!identity) return { ok: false, error: 'Log in first.' }
    const removed = characterRepo.remove(id, identity.id)
    if (!removed) return { ok: false, error: 'Character not found.' }
    queueCloudCharacterRemoval(id)
    return { ok: true, data: undefined }
  })

  ipcMain.handle('characters:push-cloud', (_event, character: CloudCharacter): void => {
    const identity = getCurrentIdentity()
    // Only this identity's own sheets — never a test player or a DM's copy of someone else's.
    if (!identity || !characterRepo.listByOwner(identity.id).some((c) => c.id === character.id)) return
    queueCloudCharacter(character)
  })

  ipcMain.handle(
    'characters:sync-selected',
    (_event, sessionId: string, character: CharacterSheet | null): void => {
      if (isOwnHostedCall(sessionId)) return // nothing to sync to yourself
      void sendSessionRequest('characters.sync', { character })
    }
  )

  /** A player fetching another connected party member's currently-selected character — a one-off snapshot (see the matching case in sessionHost.ts for why it's not a live subscription), used by PartySidebar's "view sheet" action. */
  ipcMain.handle(
    'characters:get-player-character',
    async (_event, userId: string): Promise<ApiResult<CharacterSheet | null>> => {
      return sendSessionRequest<CharacterSheet | null>('characters.getPlayerCharacter', { userId })
    }
  )

  // --- Offline campaign snapshots ---------------------------------------
  // A read-only local cache of a joined campaign's notes/folders, written
  // through every time the player successfully syncs while connected (see
  // usePlayerWorkspace.ts) — lets the campaign stay browsable when the DM
  // isn't currently hosting.
  const snapshotRepo = new SnapshotRepo(localDb)

  ipcMain.handle('snapshots:list', (): ApiResult<CampaignSnapshot[]> => {
    const identity = getCurrentIdentity()
    if (!identity) return { ok: false, error: 'Log in first.' }
    return { ok: true, data: snapshotRepo.list(identity.id) }
  })

  ipcMain.handle('snapshots:get', (_event, campaignId: string): ApiResult<CampaignSnapshot | null> => {
    const identity = getCurrentIdentity()
    if (!identity) return { ok: false, error: 'Log in first.' }
    return { ok: true, data: snapshotRepo.get(identity.id, campaignId) ?? null }
  })

  ipcMain.handle(
    'snapshots:save',
    (_event, campaign: Campaign, notes: Note[], folders: Folder[], sessionDecks: SessionDeck[], packs: ContentPack[] = []): void => {
      const identity = getCurrentIdentity()
      if (!identity) return
      snapshotRepo.save(identity.id, campaign, notes, folders, sessionDecks, packs)
    }
  )

  ipcMain.handle('snapshots:remove', (_event, campaignId: string): ApiResult<void> => {
    const identity = getCurrentIdentity()
    if (!identity) return { ok: false, error: 'Log in first.' }
    snapshotRepo.remove(identity.id, campaignId)
    return { ok: true, data: undefined }
  })

  // --- Presence ---------------------------------------------------------
  // sessionId tells us which of the two roles this call is: the DM viewing
  // their own hosted session (handled entirely in-process, no network) or a
  // player who joined someone else's (forwarded over the relay socket).
  ipcMain.handle('presence:subscribe', (_event, sessionId: string, campaignId: string): void => {
    if (isOwnHostedCall(sessionId)) {
      subscribeDmPresence(campaignId, mainWindow)
    } else {
      void sendSessionRequest('presence.subscribe', { campaignId })
    }
  })

  ipcMain.handle(
    'presence:select-character',
    (_event, sessionId: string, characterName: string | null): void => {
      if (isOwnHostedCall(sessionId)) {
        // The DM doesn't announce a "selected character" for their own view —
        // presence.subscribe already drives what ConnectedPlayersList shows.
        return
      }
      void sendSessionRequest('presence.selectCharacter', { characterName })
    }
  )

  // --- Initiative tracker -------------------------------------------------
  // DM-only, fire-and-forget — the tracker's canonical state lives in the
  // DM's renderer (InitiativeTracker.tsx), this just pushes it out to every
  // connected player whenever it changes. A no-op while not hosting (a
  // solo DM still uses the tracker locally without an audience).
  ipcMain.handle('initiative:broadcast', (_event, state: InitiativeState): void => {
    if (getHostedSession()) broadcastInitiative(state)
  })

  // --- Battle map (Combat tab) -------------------------------------------------
  // DM: the saved map for a campaign, always local.
  ipcMain.handle('battleMap:get', async (_event, campaignId: string): Promise<ApiResult<BattleLibrary>> => {
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    const result = campaignService.getBattleMap(me.db, campaignId, me.userId)
    return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error }
  })
  ipcMain.handle('battleMap:save', async (_event, campaignId: string, map: BattleLibrary): Promise<ApiResult<void>> => {
    const me = ensureMyHostUser()
    if ('error' in me) return { ok: false, error: me.error }
    try {
      const result = campaignService.saveBattleMap(me.db, campaignId, me.userId, map)
      return result.ok ? { ok: true, data: undefined } : { ok: false, error: result.error }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' }
    }
  })
  // DM: pushes the map (and the encounter it shows) to every player while hosting; a no-op otherwise.
  ipcMain.handle('battleMap:broadcast', (_event, map: BattleMap | null, encounter: InitiativeState): void => {
    if (getHostedSession()) broadcastBattleMap(map, encounter)
  })
  // DM: map images, once each (broadcast maps then refer to them by id).
  ipcMain.handle('battleMap:store-images', (_event, images: Array<{ imageId: string; src: string }>): void => {
    if (Array.isArray(images)) storeBattleImages(images.filter((i) => i && typeof i.imageId === 'string' && typeof i.src === 'string'))
  })
  // Player: the DM's current map and turn order, asked for when the Combat tab opens.
  ipcMain.handle(
    'battleMap:fetch',
    async (_event, sessionId: string): Promise<ApiResult<{ map: PlayerBattleMap | null; initiative: PlayerVisibleInitiativeState | null }>> => {
      const err = requireJoinedSession(sessionId)
      if (err) return err
      return sendSessionRequest('battleMap.get', {})
    }
  )
  // Player: asks for the map image (it arrives as ws:battle-map-image once all its pieces are in).
  ipcMain.handle('battleMap:fetch-image', async (_event, sessionId: string, imageId?: string): Promise<ApiResult<{ imageIds: string[] }>> => {
    const err = requireJoinedSession(sessionId)
    if (err) return err
    return sendSessionRequest('battleMap.image', imageId ? { imageId } : {})
  })
  // DM: a token being dragged right now, shown live to the players who can see it.
  ipcMain.handle('battleMap:drag', (_event, combatantId: string, x: number | null, y: number | null): void => {
    if (getHostedSession()) broadcastTokenDrag(combatantId, x, y)
  })
  // DM: pointing at or drawing on the map, shown to everyone at the table.
  ipcMain.handle('battleMap:mark', (_event, mark: unknown): void => {
    const m = readMark(mark)
    if (m && getHostedSession()) broadcastMark(m)
  })
  // Player: pointing at or drawing on the map (the DM's app checks it's allowed and passes it round).
  ipcMain.handle('battleMap:mark-player', (_event, sessionId: string, mark: unknown): void => {
    if (!requireJoinedSession(sessionId)) void sendSessionRequest('battleMap.mark', { mark })
  })
  // Player: their own token being dragged right now (no answer needed; the move itself comes after).
  ipcMain.handle('battleMap:drag-token', (_event, sessionId: string, combatantId: string, x: number | null, y: number | null): void => {
    if (!requireJoinedSession(sessionId)) void sendSessionRequest('battleMap.dragToken', { combatantId, x, y })
  })
  // Player: turns their own token (the DM's app checks it).
  ipcMain.handle('battleMap:face-token', async (_event, sessionId: string, combatantId: string, facing: number): Promise<ApiResult<void>> => {
    const err = requireJoinedSession(sessionId)
    if (err) return err
    return sendSessionRequest('battleMap.faceToken', { combatantId, facing })
  })
  // Player: moves their own token (the DM's app checks it).
  ipcMain.handle('battleMap:move-token', async (_event, sessionId: string, combatantId: string, x: number, y: number): Promise<ApiResult<void>> => {
    const err = requireJoinedSession(sessionId)
    if (err) return err
    return sendSessionRequest('battleMap.moveToken', { combatantId, x, y })
  })

  // Player-only — a joined player rolling/entering their own initiative,
  // forwarded to the DM's renderer (see sessionHost.ts's 'initiative.setMine'
  // case) rather than back through this same player's own IPC, since the DM
  // is the one who actually owns the tracker's combatant list.
  ipcMain.handle('initiative:get', (): Promise<ApiResult<PlayerVisibleInitiativeState | null>> => sendSessionRequest<PlayerVisibleInitiativeState | null>('initiative.get', {}))

  ipcMain.handle('initiative:set-mine', (_event, initiative: number | null): void => {
    void sendSessionRequest('initiative.setMine', { initiative })
  })

  // --- Dice tray ------------------------------------------------------------
  // Same DM-is-the-hub shape as everything else here: hosting broadcasts
  // straight out to every player; joined sends the already-rolled (and
  // already-redacted-if-private) entry to the DM to relay onward. Neither
  // path waits on a response — the caller's own renderer already appended
  // its true copy to its own local log before this fires, so there's
  // nothing to wait for.
  ipcMain.handle('dice:broadcast', (_event, sessionId: string, roll: DiceRollLogEntry): void => {
    if (isOwnHostedCall(sessionId)) broadcastDiceRoll(roll)
    else void sendSessionRequest('dice.roll', { roll })
  })

  // DM-only, fire-and-forget — Goblin Bard is purely local playback synced
  // by a track id (see musicLibrary.ts); no relay path for a player to
  // initiate, since only the DM ever picks the mood.
  // A custom track's actual audio never leaves this machine unless there's
  // someone hosted to send it to and it's small enough to be worth the
  // relay round trip — a multi-hundred-MB file would otherwise take a long
  // time to chunk-transfer for everyone. Bundled tracks never hit this
  // path: getCustomMusicTrack only ever resolves the DM's own local
  // additions. The relay's own per-message size cap is handled by chunking
  // (see broadcastMusicTrackData), not by this limit.
  const MAX_BROADCAST_CUSTOM_TRACK_BYTES = 30 * 1024 * 1024

  ipcMain.handle('music:broadcast', async (_event, trackId: string | null, fadeMs: number): Promise<void> => {
    if (!getHostedSession()) return
    const custom = trackId ? getCustomMusicTrack(userDataDir, trackId) : null
    if (!custom) {
      broadcastMusic(trackId, fadeMs)
      return
    }
    try {
      const buffer = await readFile(custom.path)
      if (buffer.byteLength > MAX_BROADCAST_CUSTOM_TRACK_BYTES) {
        broadcastMusic(trackId, fadeMs)
        return
      }
      // Must land before the music-changed frame below — sessionClient.ts
      // assumes every chunk for a track has already arrived by the time
      // that track's music-changed frame does (see MusicTrackChunkFrame's
      // doc comment), which the underlying per-connection WebSocket
      // ordering guarantees as long as these are sent in this order.
      broadcastMusicTrackData(trackId!, custom.title, mimeTypeForPath(custom.path), buffer.toString('base64'))
      broadcastMusic(trackId, fadeMs)
    } catch {
      broadcastMusic(trackId, fadeMs)
    }
  })

  ipcMain.handle('music:broadcast-volume', (_event, volume: number): void => {
    if (getHostedSession()) broadcastMusicVolume(volume)
  })

  // Battle map props, per campaign — see propLibrary.ts. Every call answers with the library as it now stands.
  const propCall = async (fn: () => PropListing | Promise<PropListing>): Promise<ApiResult<PropListing>> => {
    try {
      return { ok: true, data: await fn() }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'That didn’t work.' }
    }
  }
  const str = (v: unknown): string => (typeof v === 'string' ? v : '')
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  ipcMain.handle('props:list', (_e, campaignId: unknown) => propCall(() => listProps(str(campaignId))))
  ipcMain.handle('props:read', async (_e, campaignId: unknown, path: unknown): Promise<ApiResult<string>> => {
    try {
      return { ok: true, data: readProp(str(campaignId), str(path)) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Couldn’t read that prop.' }
    }
  })
  ipcMain.handle('props:add', (_e, campaignId: unknown, folder: unknown, items: unknown) =>
    propCall(() =>
      addProps(
        str(campaignId),
        str(folder),
        (Array.isArray(items) ? items : []).map((i) => ({ name: str(i?.name), dataUrl: str(i?.dataUrl) }))
      )
    )
  )
  ipcMain.handle('props:rename', (_e, campaignId: unknown, path: unknown, name: unknown) => propCall(() => renameProp(str(campaignId), str(path), str(name))))
  ipcMain.handle('props:move', (_e, campaignId: unknown, paths: unknown, folder: unknown) => propCall(() => moveProps(str(campaignId), strs(paths), str(folder))))
  ipcMain.handle('props:trash', (_e, campaignId: unknown, paths: unknown) => propCall(() => trashProps(str(campaignId), strs(paths))))
  ipcMain.handle('props:create-folder', (_e, campaignId: unknown, parent: unknown, name: unknown) => propCall(() => createPropFolder(str(campaignId), str(parent), str(name))))
  ipcMain.handle('props:rename-folder', (_e, campaignId: unknown, folder: unknown, name: unknown) => propCall(() => renamePropFolder(str(campaignId), str(folder), str(name))))

  // DM's own local additions to a mood — see customMusic.ts's doc comment.
  ipcMain.handle('music:list-custom', (): Record<string, { id: string; title: string }[]> => listCustomMusic(userDataDir))

  const CUSTOM_MUSIC_EXTENSIONS = ['mp3', 'wav', 'ogg', 'm4a', 'flac']

  // Files dropped from the renderer are only trusted as far as being existing audio files.
  const addAudioFiles = (groupId: string, filePaths: unknown): { id: string; title: string }[] => {
    const added = (Array.isArray(filePaths) ? filePaths : [])
      .filter((p): p is string => typeof p === 'string' && CUSTOM_MUSIC_EXTENSIONS.includes(extname(p).slice(1).toLowerCase()) && existsSync(p))
      .map((p) => addCustomMusicTrack(userDataDir, groupId, p, basename(p, extname(p))))
    if (added.length) scheduleAudioSync()
    return added
  }

  ipcMain.handle('music:add-custom-track', async (_event, groupId: string): Promise<{ id: string; title: string }[]> => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Add your own audio',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Audio', extensions: CUSTOM_MUSIC_EXTENSIONS }]
    })
    mainWindow.focus()
    return result.canceled ? [] : addAudioFiles(groupId, result.filePaths)
  })

  ipcMain.handle('music:add-custom-files', (_event, groupId: string, filePaths: unknown): { id: string; title: string }[] => addAudioFiles(groupId, filePaths))

  ipcMain.handle('music:remove-custom-track', (_event, groupId: string, trackId: string): void => {
    const track = getCustomMusicTrack(userDataDir, trackId)
    removeCustomMusicTrack(userDataDir, groupId, trackId)
    noteAudioRemoved(track)
  })

  ipcMain.handle('music:rename-custom-track', (_event, groupId: string, trackId: string, title: unknown): void => {
    if (typeof title === 'string' && title.trim()) {
      renameCustomMusicTrack(userDataDir, groupId, trackId, title.trim().slice(0, 200))
      scheduleAudioSync()
    }
  })

  // Your moods, Sound Board categories and names for the built-in songs (kept by the renderer) — synced with the rest.
  ipcMain.handle('music:library-meta', (_event, meta: unknown, initial: unknown): void => {
    const m = meta as Partial<LibraryMeta> | null
    if (!m || typeof m !== 'object' || !m.groups || typeof m.names !== 'object' || m.names === null) return
    const groups = (list: unknown): Array<{ id: string; label: string }> =>
      Array.isArray(list) ? list.filter((g) => g && typeof g.id === 'string' && typeof g.label === 'string').map((g) => ({ id: g.id.slice(0, 120), label: g.label.slice(0, 120) })) : []
    const names = Object.fromEntries(Object.entries(m.names).filter(([k, v]) => typeof v === 'string' && k.length <= 200).map(([k, v]) => [k, (v as string).slice(0, 200)]))
    setLibraryMeta({ groups: { mood: groups(m.groups.mood), sfx: groups(m.groups.sfx) }, names }, initial === true)
  })

  // DM-only, fire-and-forget — Ambient layers are bundled files just like
  // music (see ambientLibrary.ts), so this only ever carries which layer and
  // how loud, never audio data. A no-op unless actually hosting.
  ipcMain.handle('ambient:broadcast', (_event, groupId: string, layerId: string, level: number, fadeMs: number): void => {
    if (getHostedSession()) broadcastAmbientLevel(groupId, layerId, level, fadeMs)
  })

  // Fire-and-forget, but unlike Ambient/music this isn't DM-only — a note's
  // inline `` `oneshot: ...` `` button and a character sheet ability (see
  // sfxBoardEngine.ts's playSfxCue) can be triggered by a player too. While
  // hosting, this device IS the relay hub, so it broadcasts directly; while
  // joined as a player, there's no direct relay connection to broadcast
  // over, so it goes out as a request the DM's own process relays to the
  // rest of the table instead (see sessionHost.ts's 'sfxBoard.play' case). A
  // Sound Board cue is always a bundled file (see sfxLibrary.ts), so this
  // only ever carries an id — except the DM's own added sounds, whose audio goes first, the same way a custom song's does.
  // A handout (a note's text or a picture) put in front of every connected player, or the ones picked — DM only, while hosting.
  ipcMain.handle('handouts:show', (_event, raw: unknown, rawOnly?: unknown): { ok: true; players: number } | { ok: false; error: string } => {
    const only = Array.isArray(rawOnly) ? rawOnly.filter((id): id is string => typeof id === 'string').slice(0, 50) : undefined
    const handout = parseHandout(raw)
    if (!handout) return { ok: false, error: 'That can’t be shown to players.' }
    if (!getHostedSession()) return { ok: false, error: 'Start hosting first, so players can see it.' }
    if (JSON.stringify(handout).length > MAX_HANDOUT_CHARS) return { ok: false, error: 'That picture is too big to send (about 6 MB at most).' }
    const players = broadcastHandout(handout, only)
    return players > 0 ? { ok: true, players } : { ok: false, error: only ? 'They aren’t connected any more.' : 'No players are connected yet.' }
  })

  ipcMain.handle('sfx-board:broadcast', async (_event, sfxId: string): Promise<void> => {
    if (!getHostedSession()) {
      void sendSessionRequest('sfxBoard.play', { sfxId })
      return
    }
    const custom = getCustomMusicTrack(userDataDir, sfxId)
    if (custom) {
      try {
        const buffer = await readFile(custom.path)
        // shortcut: the sound's audio is resent on every play; fine for short effects, cache per player if long ones get used.
        if (buffer.byteLength <= MAX_BROADCAST_CUSTOM_TRACK_BYTES) broadcastMusicTrackData(sfxId, custom.title, mimeTypeForPath(custom.path), buffer.toString('base64'))
      } catch {
        /* file moved or gone: players just won't hear it */
      }
    }
    broadcastSfxPlayed(sfxId)
  })

  // A DM's own per-Codex-entity sound override — see customEntitySfx.ts's
  // doc comment for why this is local-only (no broadcast path at all).
  const CUSTOM_ENTITY_SFX_EXTENSIONS = ['mp3', 'wav', 'ogg', 'm4a', 'flac']

  ipcMain.handle('sfx-entity:list-custom', (): Record<string, { title: string }> => listCustomEntitySfx(userDataDir))

  ipcMain.handle('sfx-entity:set-custom', async (_event, entityKey: string): Promise<{ title: string } | null> => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Add a custom sound effect',
      properties: ['openFile'],
      filters: [{ name: 'Audio', extensions: CUSTOM_ENTITY_SFX_EXTENSIONS }]
    })
    mainWindow.focus()
    if (result.canceled || result.filePaths.length === 0) return null
    const filePath = result.filePaths[0]
    const title = basename(filePath, extname(filePath))
    setCustomEntitySfx(userDataDir, entityKey, filePath, title)
    return { title }
  })

  ipcMain.handle('sfx-entity:remove-custom', (_event, entityKey: string): void => {
    removeCustomEntitySfx(userDataDir, entityKey)
  })

  // DM-only — pushes a "roll this" prompt to one connected player, targeted
  // (not a broadcast). Only meaningful while hosting; a no-op otherwise
  // since a player has no one to force a roll on.
  // DM: a player's hit points changed in the fight — sent to that player's sheet.
  ipcMain.handle('characters:set-player-hp', (_event, targetUserId: string, hp: SheetFromFight): void => {
    if (getHostedSession()) pushCharacterHp(targetUserId, hp)
  })
  ipcMain.handle('dice:force-roll', (_event, sessionId: string, targetUserId: string, request: ForceRollRequest): void => {
    if (isOwnHostedCall(sessionId)) pushForceRoll(targetUserId, request)
  })

  // --- Discord Rich Presence -------------------------------------------------
  ipcMain.handle('discord:set-activity', (_event, details: string | null): void => {
    setDiscordActivity(details)
  })

  // --- Relay / Friends -----------------------------------------------------
  // The relay account is the same identity/password as identity.* (synced
  // transparently in syncRelayAccount, see the identity handlers above) — no
  // separate relay login/register surface here, just friend graph + presence.
  ipcMain.handle('relay:status', () => getRelayStatus())

  ipcMain.handle('relay:my-user-id', () => getRelaySession()?.userId ?? null)

  ipcMain.handle('relay:avatar:get', async (): Promise<string | null> => {
    const session = getRelaySession()
    if (!session) return null
    const result = await relayClient.getMe(session.token)
    return result.ok ? (result.data.avatar ?? null) : null
  })

  ipcMain.handle('relay:avatar:set', async (_event, avatar: string | null): Promise<ApiResult<void>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Sign in to the relay to set a picture.' }
    const result = await relayClient.setAvatar(session.token, avatar)
    return result.ok ? { ok: true, data: undefined } : result
  })

  ipcMain.handle('relay:friends:list', async (): Promise<ApiResult<FriendSummary[]>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Not connected to the relay.' }
    const result = await relayClient.getFriends(session.token)
    if (!result.ok) return result
    return {
      ok: true,
      data: result.data.friends.map((friend) => ({
        ...friend,
        online: isFriendOnline(friend.userId),
        hostingSessionId: getFriendHostingSessionId(friend.userId)
      }))
    }
  })

  ipcMain.handle('relay:friends:list-requests', async (): Promise<ApiResult<FriendRequest[]>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Not connected to the relay.' }
    const result = await relayClient.getFriends(session.token)
    if (!result.ok) return result
    return { ok: true, data: result.data.incomingRequests }
  })

  ipcMain.handle(
    'relay:friends:send-request',
    async (_event, username: string): Promise<ApiResult<{ status: 'requested' | 'accepted' }>> => {
      const session = getRelaySession()
      if (!session) return { ok: false, error: 'Not connected to the relay.' }
      const result = await relayClient.sendFriendRequest(session.token, username)
      if (!result.ok) return result
      return { ok: true, data: { status: result.data.status } }
    }
  )

  ipcMain.handle('relay:friends:accept', async (_event, userId: string): Promise<ApiResult<void>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Not connected to the relay.' }
    const result = await relayClient.respondToRequest(session.token, userId, true)
    if (!result.ok) return result
    queryOnline([userId])
    return { ok: true, data: undefined }
  })

  ipcMain.handle('relay:friends:decline', async (_event, userId: string): Promise<ApiResult<void>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Not connected to the relay.' }
    const result = await relayClient.respondToRequest(session.token, userId, false)
    if (!result.ok) return result
    return { ok: true, data: undefined }
  })

  ipcMain.handle('relay:friends:remove', async (_event, userId: string): Promise<ApiResult<void>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Not connected to the relay.' }
    const result = await relayClient.removeFriend(session.token, userId)
    if (!result.ok) return result
    return { ok: true, data: undefined }
  })

  ipcMain.handle('relay:goblin:ask', async (e, ask: GoblinAsk): Promise<ApiResult<GoblinReply>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Sign in to your NoteGoblin account to ask the goblin.' }
    return relayClient.askGoblin(session.token, ask, (text) => {
      if (!e.sender.isDestroyed()) e.sender.send('relay:goblin:text', ask.id ?? '', text)
    })
  })
  ipcMain.handle('relay:goblin:usage', async (): Promise<ApiResult<GoblinUsage>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Not connected to the relay.' }
    return relayClient.goblinUsage(session.token)
  })
  ipcMain.handle('relay:notifications:list', async (): Promise<ApiResult<RelayNotification[]>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Not connected to the relay.' }
    return relayClient.getNotifications(session.token)
  })

  ipcMain.handle('relay:notifications:mark-read', async (_event, id: string): Promise<ApiResult<void>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Not connected to the relay.' }
    const result = await relayClient.markNotificationRead(session.token, id)
    if (!result.ok) return result
    // The renderer's notification list (and every unread badge/counter
    // derived from it) only otherwise refreshes when the relay itself
    // pushes a live 'notification' WS event (see relaySocket.ts) — nothing
    // told it to re-fetch after marking read ourselves, so a badge stayed
    // stuck showing unread until some unrelated later event happened to
    // trigger a refresh. This nudges it immediately instead.
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send('relay:notifications-changed')
    return { ok: true, data: undefined }
  })

  // --- Relay-persisted private messages (friend DMs, cross-campaign whispers) ---
  // Entirely separate from the campaign-scoped `messages:*` handlers above —
  // these are account-to-account, so they only ever need a relay session,
  // never a hosted/joined campaign session at all.
  ipcMain.handle(
    'relay:messages:send',
    async (
      _event,
      input: { toUserId: string; kind: 'friend' | 'whisper'; campaignId?: string; campaignName?: string; body: string }
    ): Promise<ApiResult<RelayMessage>> => {
      const session = getRelaySession()
      if (!session) return { ok: false, error: 'Not connected to the relay.' }
      return relayClient.sendMessage(session.token, input)
    }
  )

  ipcMain.handle(
    'relay:messages:list',
    async (_event, withUserId: string, kind: 'friend' | 'whisper'): Promise<ApiResult<RelayMessage[]>> => {
      const session = getRelaySession()
      if (!session) return { ok: false, error: 'Not connected to the relay.' }
      return relayClient.listMessages(session.token, withUserId, kind)
    }
  )

  // --- The session planner: plans live on the relay, so friends answer while your app is closed ---
  ipcMain.handle('relay:planner:get', async (): Promise<ApiResult<PlannerState>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Sign in to the relay to plan sessions with friends.' }
    return relayClient.getPlanner(session.token)
  })
  const PLANNER_ACTIONS: relayClient.PlannerAction[] = ['availability', 'save', 'vote', 'suggest', 'unsuggest', 'book', 'delete']
  ipcMain.handle('relay:planner:do', async (_event, action: relayClient.PlannerAction, body: unknown): Promise<ApiResult<unknown>> => {
    if (!PLANNER_ACTIONS.includes(action)) return { ok: false, error: 'Unknown planner action.' }
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Sign in to the relay to plan sessions with friends.' }
    return relayClient.plannerAction(session.token, action, body)
  })

  ipcMain.handle('relay:messages:whisper-threads', async (): Promise<ApiResult<WhisperThread[]>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Not connected to the relay.' }
    return relayClient.listWhisperThreads(session.token)
  })

  ipcMain.handle(
    'relay:messages:mark-read',
    async (_event, fromUserId: string, kind: 'friend' | 'whisper'): Promise<ApiResult<void>> => {
      const session = getRelaySession()
      if (!session) return { ok: false, error: 'Not connected to the relay.' }
      const result = await relayClient.markMessagesRead(session.token, fromUserId, kind)
      if (!result.ok) return result
      // Same reasoning as relay:notifications:mark-read above — without
      // this, opening a thread (which calls this) marks it read on the
      // relay, but the unread badge stays showing the stale count until
      // some unrelated notification happens to arrive and trigger a
      // refetch, which looks exactly like "clicking it doesn't work."
      if (!mainWindow.isDestroyed()) mainWindow.webContents.send('relay:notifications-changed')
      return { ok: true, data: undefined }
    }
  )

  ipcMain.handle('relay:admin:list-accounts', async (): Promise<ApiResult<AdminAccountSummary[]>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Not connected to the relay.' }
    return relayClient.adminListAccounts(session.token)
  })

  ipcMain.handle('relay:admin:remove-account', async (_event, userId: string): Promise<ApiResult<void>> => {
    const session = getRelaySession()
    if (!session) return { ok: false, error: 'Not connected to the relay.' }
    const result = await relayClient.adminRemoveAccount(session.token, userId)
    if (!result.ok) return result
    return { ok: true, data: undefined }
  })

  ipcMain.handle(
    'relay:admin:update-account',
    async (
      _event,
      userId: string,
      input: { username?: string; newPassword?: string }
    ): Promise<ApiResult<{ username: string }>> => {
      const session = getRelaySession()
      if (!session) return { ok: false, error: 'Not connected to the relay.' }
      const result = await relayClient.adminUpdateAccount(session.token, userId, input)
      if (!result.ok) return result
      return { ok: true, data: { username: result.data.username } }
    }
  )

  // --- Files --------------------------------------------------------------
  // Images are embedded as base64 data URIs directly in a note's markdown
  // rather than stored/served separately — notes already sync to remote
  // players as plain text via the existing notes API, so a data URI just
  // works there for free, with no new storage layer or endpoint needed.
  // Caps out at a few MB so one image doesn't blow up a note's row size.
  const MAX_IMAGE_BYTES = 8 * 1024 * 1024
  const IMAGE_MIME_BY_EXT: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml'
  }

  const MAX_MAP_IMAGE_BYTES = 64 * 1024 * 1024
  ipcMain.handle(
    'files:pick-image',
    async (_event, opts?: { big?: boolean }): Promise<ApiResult<{ dataUrl: string; fileName: string }>> => {
      // A map's picture may be far bigger than an image in a note: the World Map shrinks it to a sensible size itself.
      const maxBytes = opts?.big ? MAX_MAP_IMAGE_BYTES : MAX_IMAGE_BYTES
      const result = await dialog.showOpenDialog(mainWindow, {
        title: opts?.big ? 'Choose a map picture' : 'Insert image',
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions: Object.keys(IMAGE_MIME_BY_EXT) }]
      })
      // A native dialog attached to a frameless/custom-titlebar window can
      // leave -webkit-app-region drag hit-testing stuck broken on Windows
      // once it closes, until the window is explicitly refocused.
      mainWindow.focus()
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, error: 'Cancelled.' }
      }
      const filePath = result.filePaths[0]
      const mime = IMAGE_MIME_BY_EXT[extname(filePath).slice(1).toLowerCase()]
      if (!mime) return { ok: false, error: 'Unsupported image type.' }
      try {
        const buffer = await readFile(filePath)
        if (buffer.byteLength > maxBytes) {
          return { ok: false, error: `That image is too large (max ${Math.round(maxBytes / 1024 / 1024)} MB) — try a smaller file.` }
        }
        const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`
        return { ok: true, data: { dataUrl, fileName: basename(filePath) } }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Could not read that file.' }
      }
    }
  )

  ipcMain.handle('files:get-vault-path', (): string | null => getVaultPath())

  // Opting into local file storage: pick a folder, then copy every existing
  // SQLite campaign into it as files (see migration.ts). Safe to run more
  // than once — already-migrated campaigns are skipped — and never deletes
  // the SQLite data, so choosing a different folder later doesn't lose
  // anything that was only ever in the old one.
  ipcMain.handle(
    'files:choose-vault-folder',
    async (): Promise<ApiResult<{ vaultPath: string; migrated: { campaigns: number; notes: number; folders: number } }>> => {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Choose a folder for your notes',
        properties: ['openDirectory', 'createDirectory']
      })
      mainWindow.focus()
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, error: 'Cancelled.' }
      }
      const vaultPath = result.filePaths[0]
      setVaultPath(vaultPath)
      startVaultWatcher(mainWindow)
      try {
        const migrated = migrateSqliteCampaignsToVault(getHostDb(userDataDir))
        return { ok: true, data: { vaultPath, migrated } }
      } catch (err) {
        // The folder is still set even if migration hit an error partway —
        // whatever did copy over is real, safely-skippable-on-retry data,
        // not a reason to silently fall back to SQLite mode.
        return { ok: false, error: err instanceof Error ? err.message : 'Could not migrate your existing campaigns.' }
      }
    }
  )

  // --- Window controls ----------------------------------------------------
  // Hand-rolled minimize/maximize/close since the window is frame:false —
  // see the comment in main/index.ts for why (native titleBarOverlay's drag
  // hit-testing was unreliable).
  ipcMain.handle('window:minimize', () => {
    mainWindow.minimize()
  })
  ipcMain.handle('window:toggle-maximize', () => {
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
  })
  ipcMain.handle('window:close', () => {
    mainWindow.close()
  })
  ipcMain.handle('window:is-maximized', () => mainWindow.isMaximized())
  mainWindow.on('maximize', () => mainWindow.webContents.send('window:maximized-changed', true))
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window:maximized-changed', false))
}
