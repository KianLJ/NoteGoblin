import { app, type BrowserWindow } from 'electron'
import WebSocket from 'ws'
import { v4 as uuid } from 'uuid'
import { getHostDb } from '@server/db/hostDb'
import { UserRepo } from '@server/repositories/userRepo'
import { CampaignRepo } from '@server/repositories/campaignRepo'
import { getRelaySession } from './relayState'
import * as campaignService from '@server/services/campaignService'
import type { ServiceResult } from '@server/services/campaignService'
import { RELAY_URL, relaySessionPath } from '@server/relay/relayConfig'
import { getFriends } from '@server/relay/relayClient'
import type {
  RequestFrame,
  ResponseFrame,
  PresenceFrame,
  CampaignChangedFrame,
  ActiveCampaignChangedFrame,
  InitiativeFrame,
  DiceRollFrame,
  MessageFrame,
  ForceRollFrame,
  CharacterHpFrame,
  BattleMapDragFrame,
  BattleMapMarkFrame,
  BoardChangeFrame,
  BoardPresenceFrame,
  BoardPresence,
  SceneChangedFrame,
  MusicChangedFrame,
  MusicTrackChunkFrame,
  MusicVolumeChangedFrame,
  AmbientLevelChangedFrame,
  SfxPlayedFrame,
  BattleMapFrame,
  BattleMapImageChunkFrame,
  WorldMapImageChunkFrame,
  HandoutChunkFrame,
  QuestRewardFrame
} from '@server/relay/sessionProtocol'
import { announceHostingStatus } from './relaySocket'
import { keepAlive } from './sessionClient'
import type { SheetWithPacks } from '@shared/content/sheet'
import type { ContentPack } from '@shared/content/schema'
import { readStoredPack } from '@shared/content/packFiles'
import type { CharacterSheet, ForceRollRequest, Handout, Message } from '@shared/ipc'
import { sanitizeForPlayer, type InitiativeState, type SheetFromFight } from '@shared/encounter'
import { canStand, hiddenCombatantIds, IMAGE_REF, imageIdOf, isFogged, mapForPlayer, markColour, readMark, tokenCentre, type BattleMap, type MapMark } from '@shared/battleMap'
import { canReach, visionActive } from '@shared/vision'
import type { DiceRollLogEntry } from '@shared/dice'
import type { LiveSceneState } from '@shared/sessionDeck'
import { endSessionLog, logCharacter, logInitiative, logJoin, logLeave, logRoll, logScene, newSessionLog, sessionLogHasContent, type SessionLog } from '@shared/sessionLog'

/**
 * DM side of a hosted session — like-for-like replacement of hostServer.ts's
 * Express+WS transport, but tunneled through the relay's session room
 * instead of a local HTTPS server. campaignService itself is untouched:
 * every inbound player request just gets dispatched to the same functions
 * registerIpc.ts already calls for the DM's own local (non-networked) work.
 */

interface PlayerConn {
  userId: string
  username: string
  campaignId: string | null
  characterName: string | null
  /** Kept live via 'characters.sync' — whichever character this player currently has selected, pushed straight to dmWindow (never broadcast to other players; this is a DM-only view). */
  character: CharacterSheet | null
}

let socket: WebSocket | null = null
let currentSessionId: string | null = null
const players = new Map<string, PlayerConn>()
let dmWindow: BrowserWindow | null = null
let dmSubscribedCampaignId: string | null = null
/** Purely runtime, never persisted — if the DM closes the app mid-presentation, the presentation just stops; the deck's actual content is still safely in session_decks. */
let liveScene: { campaignId: string; deckId: string; sceneIndex: number } | null = null
let hostToken: string | null = null
/** Players' profile pictures, from the DM's friends list (every invited player is a friend). */
const avatars = new Map<string, string>()

/** Re-reads friends' pictures, then re-sends presence wherever one changed. shortcut: a picture changed mid-session shows on the next player join, upgrade if that matters. */
async function loadAvatars(): Promise<void> {
  if (!hostToken) return
  const result = await getFriends(hostToken)
  if (!result.ok) return
  let changed = false
  for (const f of result.data.friends) {
    if ((avatars.get(f.userId) ?? '') === (f.avatar ?? '')) continue
    changed = true
    if (f.avatar) avatars.set(f.userId, f.avatar)
    else avatars.delete(f.userId)
  }
  if (changed) for (const id of new Set([...players.values()].map((p) => p.campaignId))) if (id) broadcastPresence(id)
}

function wsUrl(sessionId: string): string {
  return RELAY_URL.replace(/^http/, 'ws') + relaySessionPath(sessionId)
}

export function getHostedSessionId(): string | null {
  return currentSessionId
}

let hostUsername = ''
let reconnectTimer: NodeJS.Timeout | null = null
let reconnectAttempt = 0

export function startSessionHost(
  relayToken: string,
  relayUsername: string,
  window: BrowserWindow
): Promise<{ ok: true; sessionId: string } | { ok: false; error: string }> {
  if (socket && socket.readyState === WebSocket.OPEN && currentSessionId) {
    return Promise.resolve({ ok: true, sessionId: currentSessionId })
  }

  dmWindow = window
  hostToken = relayToken
  hostUsername = relayUsername
  startSessionLogs()
  return connectHost(uuid(), false)
}

// --- The session log (shared/sessionLog.ts) ----------------------------------
// Each campaign played this hosting gets a log, kept here as it happens and written to the database now and then
// (every write marks the campaign changed for sync, so not on every roll) and when hosting ends.
const sessionLogs = new Map<string, SessionLog>()
let hostingStartedAt = ''
let logSaveTimer: NodeJS.Timeout | null = null

function startSessionLogs(): void {
  sessionLogs.clear()
  hostingStartedAt = new Date().toISOString()
  try {
    campaignService.closeOpenSessionLogs(getHostDb(app.getPath('userData')))
  } catch (err) {
    console.error('Could not close off earlier session logs', err)
  }
}

/** The campaign the DM's table is on: the one they have open, or the active one. */
function tableCampaignId(): string | null {
  return dmSubscribedCampaignId ?? new CampaignRepo(getHostDb(app.getPath('userData'))).getActiveCampaignId()
}

function noteInLog(campaignId: string | null | undefined, change: (log: SessionLog, at: string) => void): void {
  if (!campaignId || !currentSessionId) return
  const at = new Date().toISOString()
  let log = sessionLogs.get(campaignId)
  // The first campaign's session starts when hosting did; one the DM switches to later, from then.
  if (!log) sessionLogs.set(campaignId, (log = newSessionLog(uuid(), sessionLogs.size ? at : hostingStartedAt)))
  change(log, at)
  logSaveTimer ??= setTimeout(() => saveSessionLogs(false), 30_000)
}

function saveSessionLogs(ended: boolean): void {
  if (logSaveTimer) clearTimeout(logSaveTimer)
  logSaveTimer = null
  try {
    const db = getHostDb(app.getPath('userData'))
    for (const [campaignId, log] of sessionLogs) {
      if (!sessionLogHasContent(log)) continue
      campaignService.saveSessionLog(db, campaignId, log)
      if (ended && dmWindow && !dmWindow.isDestroyed()) dmWindow.webContents.send('ws:campaign-changed', { sessionId: null, campaignId })
    }
  } catch (err) {
    console.error('Could not save the session log', err)
  }
}

/**
 * The DM's connection to the session's room. A drop once hosting (a network blip, the relay restarting) reconnects
 * to the same session, and the players, who wait for it there (relay/src/session.ts), carry on.
 */
function connectHost(sessionId: string, reconnecting: boolean): Promise<{ ok: true; sessionId: string } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(
      `${wsUrl(sessionId)}?token=${encodeURIComponent(hostToken ?? '')}&role=dm&username=${encodeURIComponent(hostUsername)}`
    )
    let settled = false
    const stopBeat = keepAlive(ws)

    // As in sessionClient.ts: the WS handshake completing doesn't mean the
    // relay accepted us — wait for its explicit {type:'session-ready'} ack
    // (sent only after the ownership check passes) before declaring success.
    ws.on('open', () => {
      socket = ws
      currentSessionId = sessionId
    })
    ws.on('message', (raw) => {
      if (!settled) {
        let message: unknown
        try {
          message = JSON.parse(raw.toString())
        } catch {
          return
        }
        if (typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'session-ready') {
          settled = true
          reconnectAttempt = 0
          if (reconnecting) {
            // The players say who they are again (sessionClient.ts, on dm-back); anyone who left meanwhile isn't here.
            players.clear()
            if (dmSubscribedCampaignId) broadcastPresence(dmSubscribedCampaignId)
          } else announceHostingStatus(sessionId)
          resolve({ ok: true, sessionId })
        }
        return
      }
      handleFrame(raw)
    })
    ws.on('close', (code: number) => {
      stopBeat()
      const wasHosting = settled && socket === ws
      if (socket === ws) socket = null
      if (!settled) {
        settled = true
        resolve({ ok: false, error: 'Could not reach the relay to start hosting.' })
      }
      // Still hosting (stopSessionHost wasn't called): try again, the same session. 4003: it's someone else's.
      if ((wasHosting || reconnecting) && currentSessionId === sessionId && code !== 4003) scheduleReconnect(sessionId)
      else if (currentSessionId === sessionId) endHosting()
    })
    ws.on('error', () => {
      if (!settled) {
        settled = true
        resolve({ ok: false, error: 'Could not reach the relay to start hosting.' })
      }
    })
  })
}

function scheduleReconnect(sessionId: string): void {
  if (reconnectTimer) return
  const delay = Math.min(15_000, 1000 * 2 ** reconnectAttempt++)
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    if (currentSessionId === sessionId) void connectHost(sessionId, true)
  }, delay)
}

function endHosting(): void {
  const at = new Date().toISOString()
  for (const log of sessionLogs.values()) endSessionLog(log, at)
  saveSessionLogs(true)
  sessionLogs.clear()
  music = { trackId: null, volume: null, custom: null }
  ambient.clear()
  lastInitiative = null
  battle = null
  if (reconnectTimer) clearTimeout(reconnectTimer)
  reconnectTimer = null
  reconnectAttempt = 0
  socket = null
  currentSessionId = null
  players.clear()
  dmSubscribedCampaignId = null
  liveScene = null
  announceHostingStatus(null)
}

export function stopSessionHost(): void {
  const ws = socket
  endHosting()
  if (ws) {
    try {
      // Ending on purpose: the players are told now, rather than waiting for a DM who isn't coming back.
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'end-session' }))
      ws.close()
    } catch {
      /* already closing/closed */
    }
  }
}

export async function inviteToSession(
  relayToken: string,
  friendUserId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!currentSessionId) return { ok: false, error: 'Not hosting.' }
  try {
    const res = await fetch(`${RELAY_URL}${relaySessionPath(currentSessionId)}/invite`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${relayToken}` },
      body: JSON.stringify({ userId: friendUserId })
    })
    if (!res.ok) return { ok: false, error: 'Could not invite that friend.' }
    return { ok: true }
  } catch {
    return { ok: false, error: 'Relay unavailable.' }
  }
}

/** Takes a player off the table: the relay drops them from the invite list and closes their connection. */
export async function kickFromSession(relayToken: string, userId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!currentSessionId) return { ok: false, error: 'Not hosting.' }
  try {
    const res = await fetch(`${RELAY_URL}${relaySessionPath(currentSessionId)}/kick`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${relayToken}` },
      body: JSON.stringify({ userId })
    })
    // An older relay (before kick existed) answers 404: say so rather than pretending it worked.
    if (res.status === 404) return { ok: false, error: 'The relay needs updating before players can be removed.' }
    if (!res.ok) return { ok: false, error: 'Could not remove that player.' }
    return { ok: true }
  } catch {
    return { ok: false, error: 'Relay unavailable.' }
  }
}

/** The renderer's own view of "who's connected to campaign X" for the DM's own table — no network round-trip needed, since sessionHost already tracks this in-process. */
export function subscribeDmPresence(campaignId: string | null, window: BrowserWindow): void {
  dmWindow = window
  dmSubscribedCampaignId = campaignId
  if (campaignId) {
    broadcastPresence(campaignId)
    // Catch up on any character already synced before this window/tab existed
    // (e.g. the DM reopened the right panel) — pushes are otherwise only sent
    // at the moment a player selects/edits, so a late subscriber would
    // otherwise see nothing until the player's next change.
    for (const p of players.values()) {
      if (p.campaignId === campaignId && p.character) {
        window.webContents.send('ws:player-character', { userId: p.userId, character: p.character })
      }
    }
  }
}

function sendToRelay(to: string | 'all', payload: unknown): void {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ to, payload }))
  }
}

function broadcastPresence(campaignId: string): void {
  const inCampaign = [...players.values()].filter((p) => p.campaignId === campaignId)
  const playerList = inCampaign.map((p) => ({
    userId: p.userId,
    displayName: p.username,
    characterName: p.characterName,
    avatar: avatars.get(p.userId)
  }))
  const frame: PresenceFrame = { type: 'presence', campaignId, players: playerList }
  for (const p of inCampaign) sendToRelay(p.userId, frame)
  if (dmSubscribedCampaignId === campaignId && dmWindow) {
    dmWindow.webContents.send('ws:presence', { sessionId: currentSessionId, campaignId, players: playerList })
  }
}

/** Called after any notes/folders mutation — whether it came in from a player's request or from the DM's own local IPC call while hosting — so every other open window on this campaign knows to refetch. */
export function broadcastCampaignChanged(campaignId: string): void {
  const frame: CampaignChangedFrame = { type: 'campaign-changed', campaignId }
  for (const p of players.values()) {
    if (p.campaignId === campaignId) sendToRelay(p.userId, frame)
  }
  if (dmWindow) {
    dmWindow.webContents.send('ws:campaign-changed', { sessionId: currentSessionId, campaignId })
  }
}

/** Called after the DM switches their active campaign, so every connected player picks it up live instead of relying on the manual "Sync" button. */
export function broadcastActiveCampaignChanged(): void {
  const frame: ActiveCampaignChangedFrame = { type: 'active-campaign-changed' }
  for (const p of players.values()) sendToRelay(p.userId, frame)
}

/**
 * Pushes the DM's initiative tracker state to every connected player —
 * sanitized per-recipient (see shared/encounter.ts's sanitizeForPlayer), so
 * each player's copy is computed fresh rather than one shared payload; a
 * monster's real name/exact HP/AC/position never leaves this process.
 */
let lastInitiative: InitiativeState | null = null

export function broadcastInitiative(state: InitiativeState): void {
  lastInitiative = state
  noteInLog(tableCampaignId(), (log, at) => logInitiative(log, state, at))
  for (const p of players.values()) {
    const frame: InitiativeFrame = { type: 'initiative', state: sanitizeForPlayer(state, p.userId) }
    sendToRelay(p.userId, frame)
  }
}

// --- The battle map (Combat tab) ---------------------------------------------
// The DM's renderer pushes its map and encounter here on every change while
// hosting; players get mapForPlayer's stripped copy, and the image separately.
let battle: { map: BattleMap; encounter: InitiativeState } | null = null
const IMAGE_CHUNK_CHARS = 500_000

function sendBattleImage(userIds: string[], image: string): void {
  const imageId = imageIdOf(image)!
  const total = Math.max(1, Math.ceil(image.length / IMAGE_CHUNK_CHARS))
  for (let index = 0; index < total; index++) {
    const frame: BattleMapImageChunkFrame = { type: 'battle-map-image-chunk', imageId, index, total, chunk: image.slice(index * IMAGE_CHUNK_CHARS, (index + 1) * IMAGE_CHUNK_CHARS) }
    for (const id of userIds) sendToRelay(id, frame)
  }
}

/** Map images the DM's app has sent, by imageIdOf — broadcast maps name them ("ref:<id>") rather than carry them each time. */
const storedImages = new Map<string, string>()
export function storeBattleImages(images: Array<{ imageId: string; src: string }>): void {
  for (const i of images) storedImages.set(i.imageId, i.src)
}

/** The map images players may see (hidden ones stay on the DM's computer), as pictures. */
function shownImages(map: BattleMap | undefined): string[] {
  return (map?.images ?? [])
    .filter((i) => !i.hidden)
    .map((i) => (i.src.startsWith(IMAGE_REF) ? (storedImages.get(i.src.slice(IMAGE_REF.length)) ?? '') : i.src))
    .filter(Boolean)
}

/** The DM's map changed (or the encounter it shows did): every player gets the new view, and any image they haven't had yet. */
export function broadcastBattleMap(map: BattleMap | null, encounter: InitiativeState): void {
  const before = new Set(shownImages(battle?.map).map((src) => imageIdOf(src)))
  battle = map ? { map, encounter } : null
  const userIds = [...players.keys()]
  for (const src of shownImages(map ?? undefined)) if (!before.has(imageIdOf(src))) sendBattleImage(userIds, src)
  // Each player's own copy: on a map that limits sight, what their party can see differs from player to player.
  seenTokens.clear()
  for (const id of userIds) {
    const frame: BattleMapFrame = { type: 'battle-map', map: map ? playerMap(map, encounter, id) : null }
    if (frame.map) seenTokens.set(id, new Set(Object.keys(frame.map.tokens)))
    sendToRelay(id, frame)
  }
}

/** Which tokens each player was last sent (so a drag only goes to those who can see the token). */
const seenTokens = new Map<string, Set<string>>()
let lastSightCheck = 0

/**
 * Mid-drag, on a map that limits sight: a token on the move can bring an
 * enemy into someone's sight (or take one out of it), so whoever's view
 * changed is sent their map again, worked out with the token where it is
 * right now — a few times a second at most.
 */
function recheckSight(combatantId: string, x: number, y: number): void {
  if (!battle || !visionActive(battle.map)) return
  const t = battle.map.tokens[combatantId]
  const now = Date.now()
  if (!t || now - lastSightCheck < 100) return
  lastSightCheck = now
  const live = { ...battle.map, tokens: { ...battle.map.tokens, [combatantId]: { ...t, x, y } } }
  for (const userId of players.keys()) {
    const map = playerMap(live, battle.encounter, userId)
    const ids = new Set(Object.keys(map.tokens))
    const had = seenTokens.get(userId)
    if (had && had.size === ids.size && [...ids].every((id) => had.has(id))) continue
    seenTokens.set(userId, ids)
    const frame: BattleMapFrame = { type: 'battle-map', map }
    sendToRelay(userId, frame)
  }
}

/** A token being dragged (x null: let go): shown live to every player who can see it, except the one dragging. */
export function broadcastTokenDrag(combatantId: string, x: number | null, y: number | null, exceptUserId?: string): void {
  if (x !== null && y !== null) recheckSight(combatantId, x, y)
  const frame: BattleMapDragFrame = { type: 'battle-map-drag', combatantId, x, y }
  for (const [userId, tokens] of seenTokens) if (userId !== exceptUserId && tokens.has(combatantId)) sendToRelay(userId, frame)
}

/** A change to a shared collection, to everyone in that campaign except whoever made it (and the DM's own window, when a player made it). */
export function broadcastBoardChange(campaignId: string, change: unknown, actor: BoardChangeFrame['actor'], exceptUserId?: string): void {
  const frame: BoardChangeFrame = { type: 'board-change', campaignId, change, actor }
  for (const p of players.values()) if (p.campaignId === campaignId && p.userId !== exceptUserId) sendToRelay(p.userId, frame)
  if (exceptUserId && dmWindow) dmWindow.webContents.send('ws:board-change', { sessionId: null, campaignId, change, actor })
}

/** Someone's cursor, pointer or drawing on a shared collection, to everyone else in that campaign. */
export function broadcastBoardPresence(campaignId: string, presence: BoardPresence, exceptUserId?: string): void {
  const frame: BoardPresenceFrame = { type: 'board-presence', campaignId, presence }
  for (const p of players.values()) if (p.campaignId === campaignId && p.userId !== exceptUserId) sendToRelay(p.userId, frame)
  if (exceptUserId && dmWindow) dmWindow.webContents.send('ws:board-presence', { sessionId: null, campaignId, presence })
}

/** A pointer or drawing on the battle map, to everyone at the table except whoever's making it. */
export function broadcastMark(mark: MapMark, exceptUserId?: string): void {
  const frame: BattleMapMarkFrame = { type: 'battle-map-mark', mark }
  for (const p of players.values()) if (p.userId !== exceptUserId) sendToRelay(p.userId, frame)
}

function playerMap(map: BattleMap, encounter: InitiativeState, userId: string): ReturnType<typeof mapForPlayer> {
  return mapForPlayer(map, hiddenCombatantIds(encounter.combatants), { combatants: encounter.combatants, userId })
}

/** The DM changed a player's hit points, conditions or death saves in the fight: their own sheet follows. */
export function pushCharacterHp(targetUserId: string, hp: SheetFromFight): void {
  if (!players.has(targetUserId)) return
  const frame: CharacterHpFrame = { type: 'character-hp', ...hp }
  sendToRelay(targetUserId, frame)
}

/**
 * Fans a dice roll out to every connected player — `roll` is already
 * redacted at the source if it was a private roll (see
 * shared/dice.ts's redactRollForBroadcast), so this never needs
 * per-recipient sanitizing the way broadcastInitiative does. `excludeUserId`
 * skips the roller themselves when relaying a player's own roll back out
 * (see the 'dice.roll' dispatch case below) — they already have their own
 * true copy locally and don't need it echoed back.
 */
export function broadcastDiceRoll(roll: DiceRollLogEntry, excludeUserId?: string): void {
  const frame: DiceRollFrame = { type: 'dice-roll', roll }
  // A player's roll is theirs by who sent it (not what it says); the DM's own has no one to exclude.
  const rollerId = excludeUserId ?? roll.rollerId
  noteInLog(excludeUserId ? players.get(excludeUserId)?.campaignId : tableCampaignId(), (log, at) => logRoll(log, { ...roll, rollerId }, at))
  for (const p of players.values()) {
    if (p.userId !== excludeUserId) sendToRelay(p.userId, frame)
  }
}

/** Pushes the DM's Goblin Bard pick to every connected player, table-wide (not scoped to a campaign — music is a "whole session" thing, unlike scene decks). `trackId: null` means "stop." */
/** The table's sound as it stands, for whoever arrives (or comes back) after it started: what's playing, how loud, the ambience. */
let music: { trackId: string | null; volume: number | null; custom: { trackId: string; title: string; mimeType: string; dataBase64: string } | null } = { trackId: null, volume: null, custom: null }
const ambient = new Map<string, { groupId: string; layerId: string; level: number }>()

/** A player just arrived at the table: the music, ambience, scene and fight as they are now, not from the next change. */
function catchUp(userId: string, campaignId: string): void {
  if (music.custom && music.custom.trackId === music.trackId) sendMusicTrackData([userId], music.custom)
  if (music.trackId) sendToRelay(userId, { type: 'music-changed', trackId: music.trackId, fadeMs: 1000 } satisfies MusicChangedFrame)
  if (music.volume !== null) sendToRelay(userId, { type: 'music-volume-changed', volume: music.volume } satisfies MusicVolumeChangedFrame)
  for (const a of ambient.values()) sendToRelay(userId, { type: 'ambient-level-changed', ...a, fadeMs: 1000 } satisfies AmbientLevelChangedFrame)
  if (liveScene?.campaignId === campaignId) {
    sendToRelay(userId, { type: 'scene-changed', campaignId, deckId: liveScene.deckId, sceneIndex: liveScene.sceneIndex } satisfies SceneChangedFrame)
  }
  if (lastInitiative) sendToRelay(userId, { type: 'initiative', state: sanitizeForPlayer(lastInitiative, userId) } satisfies InitiativeFrame)
  if (battle) {
    const map = playerMap(battle.map, battle.encounter, userId)
    seenTokens.set(userId, new Set(Object.keys(map.tokens)))
    sendToRelay(userId, { type: 'battle-map', map } satisfies BattleMapFrame)
  }
}

export function broadcastMusic(trackId: string | null, fadeMs: number): void {
  music = { ...music, trackId }
  const frame: MusicChangedFrame = { type: 'music-changed', trackId, fadeMs }
  for (const p of players.values()) sendToRelay(p.userId, frame)
}

// Kept safely under the relay's Durable-Object WebSocket 1 MiB message cap
// even after the JSON envelope's own overhead — see MusicTrackChunkFrame's
// doc comment.
const MUSIC_CHUNK_BASE64_CHARS = 500_000

/** Sends a DM-local custom track's actual audio to every connected player, split into MusicTrackChunkFrame pieces — call this immediately before broadcastMusic() for that same trackId (see MusicTrackChunkFrame's doc comment on why order matters here). */
export function broadcastMusicTrackData(trackId: string, title: string, mimeType: string, dataBase64: string): void {
  music = { ...music, custom: { trackId, title, mimeType, dataBase64 } }
  sendMusicTrackData([...players.keys()], music.custom!)
}

function sendMusicTrackData(userIds: string[], track: { trackId: string; title: string; mimeType: string; dataBase64: string }): void {
  const { trackId, title, mimeType, dataBase64 } = track
  const total = Math.max(1, Math.ceil(dataBase64.length / MUSIC_CHUNK_BASE64_CHARS))
  for (let index = 0; index < total; index++) {
    const chunkBase64 = dataBase64.slice(index * MUSIC_CHUNK_BASE64_CHARS, (index + 1) * MUSIC_CHUNK_BASE64_CHARS)
    const frame: MusicTrackChunkFrame = { type: 'music-track-chunk', trackId, title, mimeType, index, total, chunkBase64 }
    for (const id of userIds) sendToRelay(id, frame)
  }
}

/** Pushes a Goblin Bard volume change to every connected player, table-wide — same "whole session" scope as broadcastMusic. */
export function broadcastMusicVolume(volume: number): void {
  music = { ...music, volume }
  const frame: MusicVolumeChangedFrame = { type: 'music-volume-changed', volume }
  for (const p of players.values()) sendToRelay(p.userId, frame)
}

/** Pushes one Ambient layer's level change to every connected player, table-wide — same "whole session" scope as broadcastMusic. */
export function broadcastAmbientLevel(groupId: string, layerId: string, level: number, fadeMs: number): void {
  if (level > 0) ambient.set(`${groupId}/${layerId}`, { groupId, layerId, level })
  else ambient.delete(`${groupId}/${layerId}`)
  const frame: AmbientLevelChangedFrame = { type: 'ambient-level-changed', groupId, layerId, level, fadeMs }
  for (const p of players.values()) sendToRelay(p.userId, frame)
}

/** The players connected to a campaign right now — who a quest's reward is split between. */
export function playersInCampaign(campaignId: string): string[] {
  return [...players.values()].filter((p) => p.campaignId === campaignId).map((p) => p.userId)
}

/** Sends each of `userIds` their share of a quest's reward. */
export function sendQuestReward(userIds: string[], questTitle: string, coins: Record<string, number>, xp: number): void {
  const frame: QuestRewardFrame = { type: 'quest-reward', questTitle, coins, gold: coins.gp ?? 0, xp, partySize: userIds.length }
  for (const id of userIds) sendToRelay(id, frame)
}

/**
 * Puts a handout in front of every connected player — or just those in `only` — in relay-sized pieces (see
 * HandoutChunkFrame). Returns how many it went to.
 */
export function broadcastHandout(handout: Handout, only?: string[]): number {
  const to = [...players.values()].filter((p) => !only || only.includes(p.userId))
  const json = JSON.stringify(handout)
  const total = Math.max(1, Math.ceil(json.length / IMAGE_CHUNK_CHARS))
  for (let index = 0; index < total; index++) {
    const frame: HandoutChunkFrame = { type: 'handout-chunk', handoutId: handout.id, index, total, chunk: json.slice(index * IMAGE_CHUNK_CHARS, (index + 1) * IMAGE_CHUNK_CHARS) }
    for (const p of to) sendToRelay(p.userId, frame)
  }
  // And a ping on their phones, with its name.
  if (to[0]?.campaignId) pushToTable(to[0].campaignId, { kind: 'handout', title: handout.title, toUserIds: to.map((p) => p.userId) })
  return to.length
}

/** Pushes a Sound Board one-shot cue to every connected player, table-wide — fire-and-forget, no state to track since a one-shot has nothing to "resume" for a late joiner the way music/ambient do. `excludeUserId` skips the player who triggered it via the 'sfxBoard.play' request below (see its doc comment) — they already played it locally and don't need it echoed back. */
export function broadcastSfxPlayed(sfxId: string, excludeUserId?: string): void {
  const frame: SfxPlayedFrame = { type: 'sfx-played', sfxId }
  for (const p of players.values()) {
    if (p.userId !== excludeUserId) sendToRelay(p.userId, frame)
  }
}

function broadcastSceneChangedFor(campaignId: string, deckId: string | null, sceneIndex: number): void {
  const frame: SceneChangedFrame = { type: 'scene-changed', campaignId, deckId, sceneIndex }
  for (const p of players.values()) {
    if (p.campaignId === campaignId) sendToRelay(p.userId, frame)
  }
  if (dmSubscribedCampaignId === campaignId && dmWindow) {
    dmWindow.webContents.send('ws:scene-changed', { sessionId: currentSessionId, campaignId, deckId, sceneIndex })
  }
}

/** DM-only, called locally (never over the relay — presenting is the DM's own action on their own machine) — starts a live presentation of `deckId` at its first scene and pushes it to every connected player in that campaign. */
export function startPresentingDeck(campaignId: string, deckId: string): void {
  liveScene = { campaignId, deckId, sceneIndex: 0 }
  broadcastSceneChangedFor(campaignId, deckId, 0)
  logLiveScene()
}

/** DM-only — moves the live cursor to `sceneIndex` within whatever deck is currently being presented. A no-op if nothing is currently live (e.g. a stray click after the DM already stopped presenting). */
export function setLiveScene(sceneIndex: number): void {
  if (!liveScene) return
  liveScene = { ...liveScene, sceneIndex }
  broadcastSceneChangedFor(liveScene.campaignId, liveScene.deckId, sceneIndex)
  logLiveScene()
}

function logLiveScene(): void {
  const scene = liveScene
  if (!scene) return
  const title = campaignService.sessionDeckTitle(getHostDb(app.getPath('userData')), scene.deckId)
  noteInLog(scene.campaignId, (log, at) => logScene(log, scene.deckId, title, scene.sceneIndex, at))
}

/** DM-only — ends the live presentation; every connected player's "DM has moved on" cue clears since there's no longer a live scene to be behind on. */
export function stopPresentingDeck(): void {
  if (!liveScene) return
  const { campaignId } = liveScene
  liveScene = null
  broadcastSceneChangedFor(campaignId, null, -1)
}

/** What a given campaign's live cursor currently is — `{ deckId: null, sceneIndex: -1 }` if nobody's presenting. Used both to answer a player's `sessionDecks.getLive` request (e.g. opening the Sessions tab mid-presentation) and by the DM's own renderer to know whether "Present" or "Stop Presenting" should show. */
export function getLiveSceneState(campaignId: string): LiveSceneState {
  if (liveScene && liveScene.campaignId === campaignId) return { deckId: liveScene.deckId, sceneIndex: liveScene.sceneIndex }
  return { deckId: null, sceneIndex: -1 }
}

/** Pushes a "roll this" prompt to one specific connected player — a no-op if they're not currently connected (the DM's own UI only offers this for players it can see in ConnectedPlayersList, so that shouldn't normally happen). */
export function pushForceRoll(targetUserId: string, request: ForceRollRequest): void {
  if (!players.has(targetUserId)) return
  const frame: ForceRollFrame = { type: 'force-roll', request }
  sendToRelay(targetUserId, frame)
}

/**
 * Fans a new message out to whoever else needs it — every connected player
 * in the campaign for 'party', or just the other side of the thread for
 * 'whisper' (whichever of sender/recipient is actually a connected player;
 * the DM is never in `players`, so this naturally targets the right one
 * regardless of which side originated the message). Always also pushes to
 * the DM's own subscribed window rather than assuming the DM already has a
 * copy — they might not be the one who sent it, and if they are, the
 * renderer dedupes by `message.id` the same way DiceTray's shared log does.
 */
export function broadcastMessage(campaignId: string, message: Message): void {
  const frame: MessageFrame = { type: 'message', message }
  if (message.channel === 'party') {
    for (const p of players.values()) {
      if (p.campaignId === campaignId) sendToRelay(p.userId, frame)
    }
  } else {
    const playerSide = players.has(message.senderUserId)
      ? message.senderUserId
      : message.recipientUserId && players.has(message.recipientUserId)
        ? message.recipientUserId
        : null
    if (playerSide) sendToRelay(playerSide, frame)
  }
  if (dmSubscribedCampaignId === campaignId && dmWindow) {
    dmWindow.webContents.send('ws:message', { sessionId: currentSessionId, message })
  }
  pushToTable(campaignId, { kind: message.channel, fromUserId: message.senderUserId, toUserId: message.recipientUserId, text: message.body })
}

/** Something at the table worth a phone notification (relay/src/lib/webPush.ts's TableKind). */
export interface TablePush {
  kind: 'party' | 'whisper' | 'quest' | 'quest-done' | 'quest-failed' | 'reward' | 'handout'
  fromUserId?: string
  toUserId?: string | null
  /** Only these players; none means everyone at the table. */
  toUserIds?: string[]
  title?: string
  text?: string
}

/**
 * Asks the relay to send something at the table to phones (the viewer's notifications), with a summary: the chat
 * line, the quest, the reward. The relay works out who's at this table. Best effort: nothing waits on it.
 */
export function pushToTable(campaignId: string, push: TablePush): void {
  const relay = getRelaySession()
  if (!relay || !currentSessionId) return
  const campaignName = new CampaignRepo(getHostDb(app.getPath('userData'))).findById(campaignId)?.name
  void fetch(`${RELAY_URL}${relaySessionPath(currentSessionId)}/table-push`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${relay.token}` },
    body: JSON.stringify({ ...push, campaignId, campaignName })
  }).catch(() => undefined)
}

function handleFrame(raw: WebSocket.RawData): void {
  let message: unknown
  try {
    message = JSON.parse(raw.toString())
  } catch {
    return
  }
  if (typeof message !== 'object' || message === null) return
  const msg = message as {
    from?: unknown
    fromUsername?: unknown
    payload?: unknown
    type?: unknown
    userId?: unknown
  }

  if (msg.type === 'player-disconnected' && typeof msg.userId === 'string') {
    const p = players.get(msg.userId)
    players.delete(msg.userId)
    noteInLog(p?.campaignId, (log, at) => logLeave(log, msg.userId as string, at))
    if (p?.campaignId) broadcastPresence(p.campaignId)
    if (dmWindow) dmWindow.webContents.send('ws:player-character', { userId: msg.userId, character: null })
    return
  }
  if (msg.type === 'player-connected') return // learned about them on their first request instead

  if (typeof msg.from !== 'string' || typeof msg.payload !== 'object' || msg.payload === null) return
  const frame = msg.payload as RequestFrame
  if (typeof frame.reqId !== 'string' || typeof frame.kind !== 'string') return

  const fromUserId = msg.from
  const fromUsername = typeof msg.fromUsername === 'string' ? msg.fromUsername : 'Unknown'
  if (!players.has(fromUserId)) {
    players.set(fromUserId, {
      userId: fromUserId,
      username: fromUsername,
      campaignId: null,
      characterName: null,
      character: null
    })
    void loadAvatars()
  }

  dispatch(fromUserId, fromUsername, frame)
    .then((response) => sendToRelay(fromUserId, response))
    .catch((err) => {
      // Without this, any unexpected throw here (e.g. a DB constraint error)
      // just never sends a response — the requester silently sits until
      // sendRequest's 15s timeout, surfacing as an unhelpful "The DM is not
      // responding." Send a real error back instead.
      console.error('sessionHost dispatch failed', frame.kind, err)
      sendToRelay(fromUserId, { reqId: frame.reqId, ok: false, error: 'Something went wrong on the DM\'s end.' })
    })
}

/** A player's sheet as it arrives: the homebrew packs it carries (see withCarriedPacks) are checked, and bad ones dropped. */
function readSyncedSheet(raw: unknown): CharacterSheet | null {
  if (typeof raw !== 'object' || raw === null) return null
  const sheet = raw as SheetWithPacks<CharacterSheet>
  if (!Array.isArray(sheet.carriedPacks)) return sheet
  // Checked against the pack schema, as a stored pack is (and remembered, so the same packs on every edit cost nothing).
  const packs = sheet.carriedPacks
    .slice(0, 20)
    .map((input) => readStoredPack(JSON.stringify(input)))
    .filter((pack): pack is ContentPack => pack !== null)
  return { ...sheet, carriedPacks: packs } as CharacterSheet
}

function fromService<T>(reqId: string, result: ServiceResult<T>): ResponseFrame {
  return result.ok ? { reqId, ok: true, data: result.data } : { reqId, ok: false, error: result.error }
}

async function dispatch(userId: string, username: string, frame: RequestFrame): Promise<ResponseFrame> {
  const db = getHostDb(app.getPath('userData'))
  new UserRepo(db).ensureWithId(userId, username)

  const p = (frame.payload ?? {}) as Record<string, unknown>
  const str = (key: string): string => (typeof p[key] === 'string' ? (p[key] as string) : '')
  const input = (key: string): Record<string, unknown> =>
    typeof p[key] === 'object' && p[key] !== null ? (p[key] as Record<string, unknown>) : {}

  switch (frame.kind) {
    case 'campaigns.players':
      return fromService(frame.reqId, campaignService.listCampaignPlayers(db, str('campaignId'), userId))
    case 'campaigns.list':
      return fromService(frame.reqId, campaignService.listCampaigns(db, userId))
    // Never from a player: it would make them the DM of a new campaign on this DM's computer. (No player screen sends it.)
    case 'campaigns.create':
      return { reqId: frame.reqId, ok: false, error: 'Only the DM can create campaigns at this table.' }
    case 'campaigns.join':
      return fromService(frame.reqId, campaignService.joinCampaign(db, str('campaignId'), userId))
    case 'campaigns.getActive':
      return fromService(frame.reqId, campaignService.getActiveCampaign(db, userId))
    case 'campaigns.setActive':
      return fromService(frame.reqId, campaignService.setActiveCampaign(db, str('campaignId'), userId))
    case 'campaigns.joinActive':
      return fromService(frame.reqId, campaignService.joinActiveCampaign(db, userId))
    case 'notes.list':
      // Always a player's view: everything here came over the relay, even from the DM self-joined as a player (dev builds).
      return fromService(frame.reqId, campaignService.listNotes(db, str('campaignId'), userId, true))
    case 'notes.create': {
      const campaignId = str('campaignId')
      // campaignService validates every field's type at runtime (title/bodyMarkdown/visibility
      // are all typed `unknown` there for exactly this reason) — this cast just satisfies the
      // TS object-shape check for an object we're passing straight through from the wire.
      const result = campaignService.createNote(db, campaignId, userId, input('input') as never)
      if (result.ok) broadcastCampaignChanged(campaignId)
      return fromService(frame.reqId, result)
    }
    case 'notes.update': {
      const campaignId = str('campaignId')
      const result = campaignService.updateNote(db, campaignId, str('noteId'), userId, input('input'))
      if (result.ok) broadcastCampaignChanged(campaignId)
      return fromService(frame.reqId, result)
    }
    case 'notes.remove': {
      const campaignId = str('campaignId')
      const result = campaignService.deleteNote(db, campaignId, str('noteId'), userId)
      if (result.ok) broadcastCampaignChanged(campaignId)
      return result.ok ? { reqId: frame.reqId, ok: true, data: undefined } : { reqId: frame.reqId, ok: false, error: result.error }
    }
    case 'calendar.eventNote':
      return fromService(frame.reqId, campaignService.getCalendarEventNote(db, str('campaignId'), str('eventId'), userId))
    case 'calendar.get':
      return fromService(frame.reqId, campaignService.getCalendar(db, str('campaignId'), userId))
    case 'calendar.save': {
      const campaignId = str('campaignId')
      const result = campaignService.saveCalendar(db, campaignId, userId, input('config'))
      if (result.ok) broadcastCampaignChanged(campaignId)
      return fromService(frame.reqId, result)
    }
    case 'calendar.remove': {
      const campaignId = str('campaignId')
      const result = campaignService.deleteCalendar(db, campaignId, userId)
      if (result.ok) broadcastCampaignChanged(campaignId)
      return result.ok ? { reqId: frame.reqId, ok: true, data: undefined } : { reqId: frame.reqId, ok: false, error: result.error }
    }
    // Players only read vehicles — the DM changes them locally (see registerIpc.ts's vehicles:save).
    // Players only read the quest log, and only its shared quests — the DM changes it locally (registerIpc.ts's quests:save).
    case 'quests.get':
      return fromService(frame.reqId, campaignService.getQuests(db, str('campaignId'), userId))
    // Players only read the reputation tracker, and only what the DM has shown; the DM changes it locally.
    case 'reputation.get':
      return fromService(frame.reqId, campaignService.getReputation(db, str('campaignId'), userId))
    // Players only read the world map (its shown pins); its picture comes in pieces, to just this player.
    case 'worldMap.get':
      return fromService(frame.reqId, campaignService.getMaps(db, str('campaignId'), userId))
    case 'worldMap.image': {
      const campaignId = str('campaignId')
      const mapId = str('mapId')
      const result = campaignService.getMapImage(db, campaignId, userId, mapId)
      if (!result.ok) return fromService(frame.reqId, result)
      const image = result.data
      if (!image) return { reqId: frame.reqId, ok: true, data: { imageId: null } }
      const imageId = imageIdOf(image)
      const total = Math.max(1, Math.ceil(image.length / IMAGE_CHUNK_CHARS))
      for (let index = 0; index < total; index++) {
        const chunkFrame: WorldMapImageChunkFrame = { type: 'world-map-image-chunk', campaignId, mapId, imageId, index, total, chunk: image.slice(index * IMAGE_CHUNK_CHARS, (index + 1) * IMAGE_CHUNK_CHARS) }
        sendToRelay(userId, chunkFrame)
      }
      return { reqId: frame.reqId, ok: true, data: { imageId } }
    }
    // Shared collections: anyone at the table reads and changes them; every change goes straight to everyone else.
    case 'boards.get':
      return fromService(frame.reqId, campaignService.getBoards(db, str('campaignId'), userId))
    case 'boards.change': {
      const campaignId = str('campaignId')
      const change = input('change')
      const result = campaignService.changeBoards(db, campaignId, userId, change)
      if (result.ok) broadcastBoardChange(campaignId, change, result.data, userId)
      return result.ok ? { reqId: frame.reqId, ok: true, data: result.data } : { reqId: frame.reqId, ok: false, error: result.error }
    }
    // Where someone's cursor is on a shared collection, and what they're pointing at or drawing: passed on, never kept.
    case 'boards.presence': {
      const campaignId = str('campaignId')
      const raw = input('presence') as Partial<BoardPresence> | undefined
      const player = players.get(userId)
      if (!raw || typeof raw.boardId !== 'string' || player?.campaignId !== campaignId) return { reqId: frame.reqId, ok: true, data: undefined }
      const cursor = raw.cursor && Number.isFinite(raw.cursor.x) && Number.isFinite(raw.cursor.y) ? { x: raw.cursor.x, y: raw.cursor.y } : null
      const mark = raw.mark === undefined ? undefined : readMark(raw.mark)
      broadcastBoardPresence(campaignId, { boardId: raw.boardId, userId, name: player.characterName || username, colour: markColour(userId), cursor, ...(mark ? { mark } : {}) }, userId)
      return { reqId: frame.reqId, ok: true, data: undefined }
    }
    // Anyone at the table changes the party stash, one change at a time.
    case 'sessionLogs.get':
      return fromService(frame.reqId, campaignService.getSessionLogs(db, str('campaignId'), userId))
    case 'stash.get':
      return fromService(frame.reqId, campaignService.getStash(db, str('campaignId'), userId))
    case 'stash.change': {
      const campaignId = str('campaignId')
      const result = campaignService.changeStash(db, campaignId, userId, input('change'))
      if (result.ok) broadcastCampaignChanged(campaignId)
      return fromService(frame.reqId, result)
    }
    case 'vehicles.get':
      return fromService(frame.reqId, campaignService.getVehicles(db, str('campaignId'), userId))
    // Players only ever read a campaign's packs — the DM changes them locally (see registerIpc.ts's campaignPacks:*).
    case 'campaignPacks.list':
      return fromService(frame.reqId, campaignService.listCampaignPacks(db, str('campaignId'), userId))
    case 'folders.list':
      return fromService(frame.reqId, campaignService.listFolders(db, str('campaignId'), userId))
    case 'folders.create': {
      const campaignId = str('campaignId')
      const result = campaignService.createFolder(db, campaignId, userId, input('input') as never)
      if (result.ok) broadcastCampaignChanged(campaignId)
      return fromService(frame.reqId, result)
    }
    case 'folders.update': {
      const campaignId = str('campaignId')
      const result = campaignService.updateFolder(db, campaignId, str('folderId'), userId, input('input'))
      if (result.ok) broadcastCampaignChanged(campaignId)
      return fromService(frame.reqId, result)
    }
    case 'folders.remove': {
      const campaignId = str('campaignId')
      const result = campaignService.deleteFolder(db, campaignId, str('folderId'), userId)
      if (result.ok) broadcastCampaignChanged(campaignId)
      return result.ok ? { reqId: frame.reqId, ok: true, data: undefined } : { reqId: frame.reqId, ok: false, error: result.error }
    }
    case 'presence.subscribe': {
      const player = players.get(userId)
      if (player) {
        const previous = player.campaignId
        const nextCampaignId = str('campaignId') || null
        player.campaignId = nextCampaignId
        // Arriving while a scene is up: they've seen it now, so it shows in their Sessions box.
        if (nextCampaignId && liveScene?.campaignId === nextCampaignId && campaignService.markSceneSeen(db, nextCampaignId, liveScene.deckId, liveScene.sceneIndex, [userId])) broadcastCampaignChanged(nextCampaignId)
        if (previous) broadcastPresence(previous)
        if (nextCampaignId) broadcastPresence(nextCampaignId)
        // shortcut: someone who left while the DM's connection was down stays at the table in the log until hosting ends.
        if (previous !== nextCampaignId) {
          noteInLog(previous, (log, at) => logLeave(log, userId, at))
          noteInLog(nextCampaignId, (log, at) => logJoin(log, userId, username, player.characterName, at))
        }
        // Arriving (or back after a dropped connection): anything sent while they weren't here didn't reach them.
        if (nextCampaignId && previous !== nextCampaignId) catchUp(userId, nextCampaignId)
      }
      return { reqId: frame.reqId, ok: true, data: undefined }
    }
    case 'presence.selectCharacter': {
      const player = players.get(userId)
      if (player) {
        player.characterName = str('characterName') || null
        if (player.campaignId) broadcastPresence(player.campaignId)
        noteInLog(player.campaignId, (log) => logCharacter(log, userId, player.characterName))
      }
      return { reqId: frame.reqId, ok: true, data: undefined }
    }
    case 'characters.sync': {
      const player = players.get(userId)
      if (player) {
        const character = readSyncedSheet(p.character)
        player.character = character
        if (dmWindow) dmWindow.webContents.send('ws:player-character', { userId, character })
      }
      return { reqId: frame.reqId, ok: true, data: undefined }
    }
    // A snapshot, not a live subscription — a player who wants to check a
    // party member's sheet fetches it fresh each time (PartySidebar re-fetches
    // on selection), rather than the DM's continuous ws:player-character push
    // (which would mean broadcasting every player's sheet to everyone on
    // every edit, not just to the DM). The host already keeps every synced
    // player's character live in `players` (see 'characters.sync' above) —
    // this just reads it back out for whoever asks.
    case 'characters.getPlayerCharacter': {
      const target = players.get(str('userId'))
      return { reqId: frame.reqId, ok: true, data: target?.character ?? null }
    }
    // A player setting their own initiative roll — forwarded straight to the
    // DM's own renderer (which owns the actual tracker state, see
    // InitiativeTracker.tsx) so it can update that combatant and rebroadcast,
    // same shape as characters.sync above.
    // A player opening their Combat tab (or joining mid-fight): the map as they may see it, and the turn order.
    case 'battleMap.get':
      return { reqId: frame.reqId, ok: true, data: battle ? { map: playerMap(battle.map, battle.encounter, userId), initiative: sanitizeForPlayer(battle.encounter, userId) } : { map: null, initiative: null } }
    // The map images (or just the one asked for), pushed to just this player in pieces.
    case 'battleMap.image': {
      const wanted = typeof p.imageId === 'string' ? p.imageId : null
      const srcs = shownImages(battle?.map).filter((src) => !wanted || imageIdOf(src) === wanted)
      for (const src of srcs) sendBattleImage([userId], src)
      return { reqId: frame.reqId, ok: true, data: { imageIds: srcs.map((src) => imageIdOf(src)) } }
    }
    // A player moving their own token: checked here (theirs, not locked, free, not into fog), then handed to the DM's map.
    // A player dragging their own token, right now: the DM and the rest of the table see it move.
    case 'battleMap.dragToken': {
      const combatantId = typeof p.combatantId === 'string' ? p.combatantId : ''
      const x = typeof p.x === 'number' && Number.isFinite(p.x) ? p.x : null
      const y = typeof p.y === 'number' && Number.isFinite(p.y) ? p.y : null
      const c = battle?.encounter.combatants.find((k) => k.id === combatantId)
      if (!battle || !c || c.kind !== 'player' || c.userId !== userId || battle.map.tokens[combatantId]?.locked) return { reqId: frame.reqId, ok: true, data: undefined }
      if (dmWindow) dmWindow.webContents.send('ws:battle-map-drag', { sessionId: null, combatantId, x, y })
      broadcastTokenDrag(combatantId, x, y, userId)
      return { reqId: frame.reqId, ok: true, data: undefined }
    }
    // A player pointing at or drawing on the map: if the DM allows it, everyone else sees it, in the player's own name and colour.
    case 'battleMap.mark': {
      const mark = readMark(p.mark)
      const allowed = battle?.map.playerMarks ?? { pointer: true, draw: true }
      if (!battle || !mark || !allowed[mark.kind === 'pointer' ? 'pointer' : 'draw']) return { reqId: frame.reqId, ok: true, data: undefined }
      const name = players.get(userId)?.characterName || username
      const theirs = { ...mark, id: `${userId}:${mark.id}`, by: name, colour: markColour(userId) }
      if (dmWindow) dmWindow.webContents.send('ws:battle-map-mark', { sessionId: null, mark: theirs })
      broadcastMark(theirs, userId)
      return { reqId: frame.reqId, ok: true, data: undefined }
    }
    // A player turning their own token (facing shown, not locked): handed to the DM's map.
    case 'battleMap.faceToken': {
      const combatantId = typeof p.combatantId === 'string' ? p.combatantId : ''
      const facing = typeof p.facing === 'number' && Number.isFinite(p.facing) ? ((Math.round(p.facing) % 360) + 360) % 360 : NaN
      const c = battle?.encounter.combatants.find((k) => k.id === combatantId)
      const token = battle?.map.tokens[combatantId]
      if (!battle || !c || !token || c.kind !== 'player' || c.userId !== userId) return { reqId: frame.reqId, ok: false, error: 'That isn’t your token.' }
      if (token.locked) return { reqId: frame.reqId, ok: false, error: 'The DM has locked your token in place.' }
      if (Number.isNaN(facing) || token.facing === undefined) return { reqId: frame.reqId, ok: false, error: 'Your token has no facing to turn.' }
      if (dmWindow) dmWindow.webContents.send('ws:battle-map-player-face', { combatantId, facing })
      return { reqId: frame.reqId, ok: true, data: undefined }
    }
    case 'battleMap.moveToken': {
      const combatantId = typeof p.combatantId === 'string' ? p.combatantId : ''
      const x = typeof p.x === 'number' ? Math.round(p.x) : NaN
      const y = typeof p.y === 'number' ? Math.round(p.y) : NaN
      const c = battle?.encounter.combatants.find((k) => k.id === combatantId)
      const token = battle?.map.tokens[combatantId]
      if (!battle || !c || !token || c.kind !== 'player' || c.userId !== userId) return { reqId: frame.reqId, ok: false, error: 'That isn’t your token.' }
      if (token.locked) return { reqId: frame.reqId, ok: false, error: 'The DM has locked your token in place.' }
      const moved = { ...token, x, y }
      if (!Number.isFinite(x) || !Number.isFinite(y) || !canStand(battle.map, moved, combatantId)) return { reqId: frame.reqId, ok: false, error: 'You can’t stand there.' }
      if (isFogged(battle.map, tokenCentre({ ...token, x, y }))) return { reqId: frame.reqId, ok: false, error: 'You can’t see that far.' }
      if (!canReach(battle.map, token, { x, y })) return { reqId: frame.reqId, ok: false, error: 'A wall (or a closed door) is in the way.' }
      if (dmWindow) dmWindow.webContents.send('ws:battle-map-player-move', { combatantId, x, y })
      return { reqId: frame.reqId, ok: true, data: undefined }
    }
    // A player opening their turn order mid-fight — the tracker as it stands, rather than waiting for the next change.
    case 'initiative.get':
      return { reqId: frame.reqId, ok: true, data: lastInitiative ? sanitizeForPlayer(lastInitiative, userId) : null }
    case 'initiative.setMine': {
      const initiative = typeof p.initiative === 'number' ? p.initiative : null
      if (dmWindow) dmWindow.webContents.send('ws:player-initiative', { userId, initiative })
      return { reqId: frame.reqId, ok: true, data: undefined }
    }
    // A player's roll — pushed to the DM's own renderer so it shows up in
    // their log too, then fanned out to every OTHER connected player (the
    // roller already has their own true copy locally, see DiceTray.tsx, so
    // they're excluded from the relay to avoid a duplicate entry). `roll` is
    // already redacted at the source if it was private (shared/dice.ts) —
    // this never sees or forwards the real numbers of a private roll.
    case 'dice.roll': {
      const roll = p.roll as DiceRollLogEntry | undefined
      if (roll && typeof roll.id === 'string') {
        if (dmWindow) dmWindow.webContents.send('ws:dice-roll', roll)
        broadcastDiceRoll(roll, userId)
      }
      return { reqId: frame.reqId, ok: true, data: undefined }
    }
    // A player triggering a Sound Board cue (the toolbar itself is DM-only,
    // but a note's inline `` `oneshot: ...` `` button, or a character sheet
    // ability that plays one — see CombatTab.tsx — isn't) has no direct
    // relay connection of its own, unlike the DM triggering one straight
    // through sessionHost.ts's own broadcastSfxPlayed — so it comes in as a
    // request instead, same shape as 'dice.roll' above: sent to the DM's own
    // window (which never sees its own local plays otherwise) and fanned out
    // to every OTHER connected player, excluding whoever triggered it (they
    // already played it locally).
    case 'sfxBoard.play': {
      const sfxId = p.sfxId as string | undefined
      if (typeof sfxId === 'string') {
        if (dmWindow) dmWindow.webContents.send('ws:sfx-played', sfxId)
        broadcastSfxPlayed(sfxId, userId)
      }
      return { reqId: frame.reqId, ok: true, data: undefined }
    }
    case 'sessionDecks.list':
      return fromService(frame.reqId, campaignService.listSessionDecks(db, str('campaignId'), userId, true))
    case 'sessionDecks.create': {
      const campaignId = str('campaignId')
      const result = campaignService.createSessionDeck(db, campaignId, userId, str('title'))
      if (result.ok) broadcastCampaignChanged(campaignId)
      return fromService(frame.reqId, result)
    }
    case 'sessionDecks.update': {
      const campaignId = str('campaignId')
      const result = campaignService.updateSessionDeck(db, campaignId, str('deckId'), userId, input('input'))
      if (result.ok) broadcastCampaignChanged(campaignId)
      return fromService(frame.reqId, result)
    }
    case 'sessionDecks.remove': {
      const campaignId = str('campaignId')
      const result = campaignService.deleteSessionDeck(db, campaignId, str('deckId'), userId)
      if (result.ok) broadcastCampaignChanged(campaignId)
      return result.ok ? { reqId: frame.reqId, ok: true, data: undefined } : { reqId: frame.reqId, ok: false, error: result.error }
    }
    case 'sessionDecks.addScene': {
      const campaignId = str('campaignId')
      const result = campaignService.addSceneToDeck(db, campaignId, str('deckId'), userId, str('title'))
      if (result.ok) broadcastCampaignChanged(campaignId)
      return fromService(frame.reqId, result)
    }
    case 'sessionDecks.removeScene': {
      const campaignId = str('campaignId')
      const result = campaignService.removeSceneFromDeck(db, campaignId, str('deckId'), userId, str('noteId'))
      if (result.ok) broadcastCampaignChanged(campaignId)
      return result.ok ? { reqId: frame.reqId, ok: true, data: undefined } : { reqId: frame.reqId, ok: false, error: result.error }
    }
    case 'sessionDecks.getLive':
      return { reqId: frame.reqId, ok: true, data: getLiveSceneState(str('campaignId')) }
    case 'messages.list':
      return fromService(frame.reqId, campaignService.listMessages(db, str('campaignId'), userId))
    case 'messages.send': {
      const campaignId = str('campaignId')
      const result = campaignService.sendMessage(db, campaignId, userId, input('input') as never)
      if (result.ok) broadcastMessage(campaignId, result.data)
      return fromService(frame.reqId, result)
    }
    default:
      return { reqId: frame.reqId, ok: false, error: 'Unknown request kind.' }
  }
}
