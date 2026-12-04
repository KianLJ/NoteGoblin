import { v4 as uuid } from 'uuid'
import WebSocket from 'ws'
import type { BrowserWindow } from 'electron'
import { RELAY_URL, relaySessionPath } from '@server/relay/relayConfig'
import type {
  CampaignChangedFrame,
  DiceRollFrame,
  ForceRollFrame,
  CharacterHpFrame,
  BattleMapDragFrame,
  BattleMapMarkFrame,
  BoardChangeFrame,
  BoardPresenceFrame,
  InitiativeFrame,
  MessageFrame,
  PresenceFrame,
  RequestFrame,
  RequestKind,
  ResponseFrame,
  SceneChangedFrame,
  MusicChangedFrame,
  MusicTrackChunkFrame,
  MusicVolumeChangedFrame,
  AmbientLevelChangedFrame,
  SfxPlayedFrame,
  BattleMapFrame,
  BattleMapImageChunkFrame, WorldMapImageChunkFrame,
  HandoutChunkFrame,
  QuestRewardFrame
} from '@server/relay/sessionProtocol'
import { MAX_HANDOUT_CHARS, parseHandout, type ApiResult } from '@shared/ipc'
import { readSheetFromFight } from '@shared/encounter'

/**
 * Player side of a joined session — opens one WS to the relay's session
 * room and multiplexes every campaigns/notes/folders IPC call over it as a
 * request/response pair, replacing what one-HTTPS-call-per-campaignClient.ts-
 * function used to do.
 */

const REQUEST_TIMEOUT_MS = 15_000

let socket: WebSocket | null = null
let currentSessionId: string | null = null
let clientWindow: BrowserWindow | null = null
const pending = new Map<string, { resolve: (response: ResponseFrame) => void; timer: NodeJS.Timeout }>()

// A DM-local custom track's audio arrives as several MusicTrackChunkFrames
// (see that frame's doc comment) before the MusicChangedFrame that actually
// names it — reassembled here, keyed by trackId, and handed to the renderer
// only once the corresponding music-changed frame arrives.
/** Battle map images being received in pieces, by image id. */
const pendingWorldMapImages = new Map<string, { chunks: string[]; received: number }>()
const pendingBattleImages = new Map<string, { chunks: string[]; received: number }>()
const pendingHandouts = new Map<string, { chunks: string[]; received: number }>()
const pendingCustomTrackChunks = new Map<string, { title: string; mimeType: string; chunks: string[]; received: number }>()
const assembledCustomTracks = new Map<string, { title: string; mimeType: string; dataBase64: string }>()

function wsUrl(sessionId: string): string {
  return RELAY_URL.replace(/^http/, 'ws') + relaySessionPath(sessionId)
}

export function getJoinedSessionId(): string | null {
  return currentSessionId
}

/**
 * Pings the relay every 20s (a quiet connection gets dropped by networks along the way), and closes the connection
 * when nothing has come back for 50s: a dead connection can otherwise look open for many minutes. Returns the stop.
 */
export function keepAlive(ws: WebSocket): () => void {
  let lastHeard = Date.now()
  ws.on('message', () => {
    lastHeard = Date.now()
  })
  const timer = setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN) return
    if (Date.now() - lastHeard > 50_000) {
      const w = ws as WebSocket & { terminate?: () => void }
      if (typeof w.terminate === 'function') w.terminate()
      else ws.close()
      return
    }
    ws.send(JSON.stringify({ type: 'ping' }))
  }, 20_000)
  return () => clearInterval(timer)
}

/** Who you are at the table, as last told to the DM: said again after a reconnect, or when the DM's connection is back. */
const ANNOUNCED: RequestKind[] = ['presence.subscribe', 'presence.selectCharacter', 'characters.sync']
const announced = new Map<RequestKind, unknown>()
let rejoin: { sessionId: string; token: string; username: string; self: boolean } | null = null
let rejoinTimer: NodeJS.Timeout | null = null
/** How long a dropped player keeps trying to get back to the table before giving up. */
const REJOIN_FOR_MS = 3 * 60_000

export type SessionStatus = 'reconnecting' | 'dm-away' | 'connected'

function setStatus(status: SessionStatus): void {
  clientWindow?.webContents.send('session:status', status)
}

/** Back at the table (or the DM is): say who you are again, and have this campaign's lists fetched fresh. */
function reannounce(): void {
  for (const kind of ANNOUNCED) if (announced.has(kind)) void sendRequest(kind, announced.get(kind))
  const sub = announced.get('presence.subscribe') as { campaignId?: string } | undefined
  if (sub?.campaignId) clientWindow?.webContents.send('ws:campaign-changed', { sessionId: currentSessionId, campaignId: sub.campaignId })
  setStatus('connected')
}

export function joinSession(
  sessionId: string,
  relayToken: string,
  relayUsername: string,
  window: BrowserWindow,
  /** Joining the session this app is itself hosting — dev builds only (see registerIpc.ts's sessions:join). */
  self = false
): Promise<{ ok: true } | { ok: false; error: string }> {
  leaveSession()
  clientWindow = window
  rejoin = { sessionId, token: relayToken, username: relayUsername, self }
  return connect(sessionId, window, null)
}

/** `since`: when the connection dropped, if this is getting back to the table after it. */
function connect(sessionId: string, window: BrowserWindow, since: number | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const { token: relayToken, username: relayUsername, self } = rejoin!
  return new Promise((resolve) => {
    const ws = new WebSocket(
      `${wsUrl(sessionId)}?token=${encodeURIComponent(relayToken)}&role=player&username=${encodeURIComponent(relayUsername)}${self ? '&self=1' : ''}`
    )
    let settled = false
    const stopBeat = keepAlive(ws)

    // The WS handshake completing (and this 'open' handler firing) does NOT
    // mean the relay accepted us as a session participant — an invite check
    // happens after the handshake, so a rejected join still briefly "opens"
    // before the relay closes it. Wait for the relay's explicit
    // {type:'session-ready'} ack (sent only once authorized) before treating
    // the join as successful.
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
          resolve({ ok: true })
          if (since !== null) reannounce()
        }
        return
      }
      handleFrame(raw)
    })
    ws.on('close', (code: number) => {
      stopBeat()
      const wasActive = settled && socket === ws
      if (socket === ws) {
        socket = null
        failAllPending('Disconnected from the DM.')
      }
      const still = currentSessionId === sessionId && rejoin?.sessionId === sessionId
      if (!settled) settled = true
      // Ended for real: the DM left (or stopped), removed you, or you weren't invited.
      const final = code === 4002 || code === 4005 || code === 4003
      if (still && (wasActive || since !== null) && !final) {
        // A dropped connection (a phone going to sleep, wifi changing): back to the table by itself, for a while.
        const start = since ?? Date.now()
        if (Date.now() - start < REJOIN_FOR_MS) {
          setStatus('reconnecting')
          if (rejoinTimer) clearTimeout(rejoinTimer)
          rejoinTimer = setTimeout(() => {
            rejoinTimer = null
            if (currentSessionId === sessionId) void connect(sessionId, window, start)
          }, Math.min(10_000, 1000 * 2 ** Math.min(4, Math.floor((Date.now() - start) / 5000))))
          return
        }
      }
      if (since === null && !wasActive) {
        resolve({
          ok: false,
          error:
            code === 4003
              ? "You haven't been invited to this session."
              : code === 4004
                ? "Couldn't check your account. Try joining again."
                : 'Could not join that session.'
        })
        if (currentSessionId === sessionId) currentSessionId = null
        return
      }
      if (still) {
        // A drop that's over is not something a pending request will surface — push it so the renderer can leave
        // the session view instead of sitting on a campaign it's no longer actually connected to.
        currentSessionId = null
        window.webContents.send('session:disconnected', {
          reason: code === 4002 ? 'dm-left' : code === 4005 ? 'kicked' : 'connection-lost'
        })
      }
    })
    ws.on('error', () => {
      // A rejoin attempt failing is handled by 'close' (it tries again); only a first join answers here.
      if (!settled && since === null) {
        settled = true
        resolve({ ok: false, error: 'Could not reach the relay.' })
      }
    })
  })
}

export function leaveSession(): void {
  rejoin = null
  if (rejoinTimer) clearTimeout(rejoinTimer)
  rejoinTimer = null
  announced.clear()
  if (socket) {
    try {
      socket.close()
    } catch {
      /* already closing/closed */
    }
  }
  socket = null
  currentSessionId = null
  pendingCustomTrackChunks.clear()
  assembledCustomTracks.clear()
  failAllPending('Left the session.')
}

function failAllPending(error: string): void {
  for (const [reqId, entry] of pending) {
    clearTimeout(entry.timer)
    entry.resolve({ reqId, ok: false, error })
  }
  pending.clear()
}

export function sendRequest<T>(kind: RequestKind, payload: unknown): Promise<ApiResult<T>> {
  // Kept even while reconnecting: the latest is what's said again once back.
  if (ANNOUNCED.includes(kind)) announced.set(kind, payload)
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return Promise.resolve({ ok: false, error: 'Not connected to a session.' })
  }
  const reqId = uuid()
  const frame: RequestFrame = { reqId, kind, payload }
  const ws = socket

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(reqId)
      resolve({ ok: false, error: 'The DM is not responding.' })
    }, REQUEST_TIMEOUT_MS)

    pending.set(reqId, {
      resolve: (response) => {
        clearTimeout(timer)
        if (response.ok) resolve({ ok: true, data: response.data as T })
        else resolve({ ok: false, error: response.error })
      },
      timer
    })

    ws.send(JSON.stringify({ to: 'dm', payload: frame }))
  })
}

function handleFrame(raw: WebSocket.RawData): void {
  let message: unknown
  try {
    message = JSON.parse(raw.toString())
  } catch {
    return
  }
  if (typeof message !== 'object' || message === null) return
  // The relay's own news about the DM's connection (relay/src/session.ts).
  const relayType = (message as { type?: unknown }).type
  if (relayType === 'dm-away') return setStatus('dm-away')
  if (relayType === 'dm-back') return reannounce()
  const outer = message as { payload?: unknown }
  if (typeof outer.payload !== 'object' || outer.payload === null) return
  const payload = outer.payload as { reqId?: unknown; type?: unknown }

  if (typeof payload.reqId === 'string') {
    const entry = pending.get(payload.reqId)
    if (entry) {
      pending.delete(payload.reqId)
      entry.resolve(payload as ResponseFrame)
    }
    return
  }

  if (payload.type === 'presence' && clientWindow) {
    const frame = payload as PresenceFrame
    clientWindow.webContents.send('ws:presence', {
      sessionId: currentSessionId,
      campaignId: frame.campaignId,
      players: frame.players
    })
  }

  if (payload.type === 'campaign-changed' && clientWindow) {
    const frame = payload as CampaignChangedFrame
    clientWindow.webContents.send('ws:campaign-changed', {
      sessionId: currentSessionId,
      campaignId: frame.campaignId
    })
  }

  if (payload.type === 'active-campaign-changed' && clientWindow) {
    clientWindow.webContents.send('ws:active-campaign-changed', { sessionId: currentSessionId })
  }

  if (payload.type === 'initiative' && clientWindow) {
    const frame = payload as InitiativeFrame
    clientWindow.webContents.send('ws:initiative', { sessionId: currentSessionId, state: frame.state })
  }

  if (payload.type === 'battle-map' && clientWindow) {
    const frame = payload as BattleMapFrame
    clientWindow.webContents.send('ws:battle-map', { sessionId: currentSessionId, map: frame.map })
  }

  // The map image arrives in pieces; once they're all in, the renderer gets it whole.
  // A share of a finished quest's reward: checked, then handed to the renderer to add to your character.
  if (payload.type === 'quest-reward') {
    const f = payload as QuestRewardFrame
    const amount = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(1_000_000, Math.floor(v)) : 0)
    // Coins by currency id; a DM on an older version sends only `gold`.
    const coins: Record<string, number> = {}
    if (typeof f.coins === 'object' && f.coins !== null) {
      for (const [id, v] of Object.entries(f.coins).slice(0, 12)) if (/^[A-Za-z0-9_.:-]{1,64}$/.test(id) && amount(v) > 0) coins[id] = amount(v)
    } else if (amount(f.gold) > 0) coins.gp = amount(f.gold)
    if (typeof f.questTitle === 'string' && (Object.keys(coins).length > 0 || amount(f.xp) > 0)) {
      clientWindow?.webContents.send('ws:quest-reward', { questTitle: f.questTitle.slice(0, 200), coins, xp: amount(f.xp), partySize: Math.max(1, amount(f.partySize)) })
    }
    return
  }

  // A handout from the DM, in pieces: put back together, checked, then shown (see HandoutViewer.tsx).
  if (payload.type === 'handout-chunk') {
    const frame = payload as HandoutChunkFrame
    if (typeof frame.handoutId !== 'string' || !Number.isInteger(frame.total) || frame.total < 1 || frame.total * 500_000 > MAX_HANDOUT_CHARS + 500_000) return
    let entry = pendingHandouts.get(frame.handoutId)
    if (!entry) {
      entry = { chunks: new Array(frame.total), received: 0 }
      pendingHandouts.set(frame.handoutId, entry)
    }
    if (Number.isInteger(frame.index) && frame.index >= 0 && frame.index < frame.total && entry.chunks[frame.index] === undefined && typeof frame.chunk === 'string') {
      entry.chunks[frame.index] = frame.chunk
      entry.received++
    }
    if (entry.received >= frame.total) {
      pendingHandouts.delete(frame.handoutId)
      let handout = null
      try {
        handout = parseHandout(JSON.parse(entry.chunks.join('')))
      } catch {
        /* not a handout — dropped */
      }
      if (handout) clientWindow?.webContents.send('ws:handout', handout)
    }
    return
  }

  // The world map's picture, in pieces; once they're all in, the renderer gets it whole.
  if (payload.type === 'world-map-image-chunk') {
    const frame = payload as WorldMapImageChunkFrame
    if (typeof frame.imageId === 'string' && typeof frame.chunk === 'string' && Number.isInteger(frame.total) && frame.total > 0 && frame.total < 200) {
      let entry = pendingWorldMapImages.get(frame.imageId)
      if (!entry) {
        entry = { chunks: new Array(frame.total), received: 0 }
        pendingWorldMapImages.set(frame.imageId, entry)
      }
      if (frame.index >= 0 && frame.index < frame.total && entry.chunks[frame.index] === undefined) {
        entry.chunks[frame.index] = frame.chunk
        entry.received++
      }
      if (entry.received >= frame.total) {
        pendingWorldMapImages.delete(frame.imageId)
        const image = entry.chunks.join('')
        if (image.startsWith('data:image/')) clientWindow?.webContents.send('ws:world-map-image', { campaignId: frame.campaignId, mapId: frame.mapId, imageId: frame.imageId, image })
      }
    }
    return
  }

  if (payload.type === 'battle-map-image-chunk') {
    const frame = payload as BattleMapImageChunkFrame
    let entry = pendingBattleImages.get(frame.imageId)
    if (!entry) {
      entry = { chunks: new Array(frame.total), received: 0 }
      pendingBattleImages.set(frame.imageId, entry)
    }
    if (entry.chunks[frame.index] === undefined) {
      entry.chunks[frame.index] = frame.chunk
      entry.received++
    }
    if (entry.received >= frame.total) {
      pendingBattleImages.delete(frame.imageId)
      clientWindow?.webContents.send('ws:battle-map-image', { imageId: frame.imageId, image: entry.chunks.join('') })
    }
  }

  if (payload.type === 'dice-roll' && clientWindow) {
    const frame = payload as DiceRollFrame
    clientWindow.webContents.send('ws:dice-roll', frame.roll)
  }

  if (payload.type === 'message' && clientWindow) {
    const frame = payload as MessageFrame
    clientWindow.webContents.send('ws:message', { sessionId: currentSessionId, message: frame.message })
  }

  if (payload.type === 'battle-map-drag' && clientWindow) {
    const frame = payload as BattleMapDragFrame
    clientWindow.webContents.send('ws:battle-map-drag', { sessionId: currentSessionId, combatantId: frame.combatantId, x: frame.x, y: frame.y })
  }
  if (payload.type === 'board-change' && clientWindow) {
    const f = payload as BoardChangeFrame
    clientWindow.webContents.send('ws:board-change', { sessionId: currentSessionId, campaignId: f.campaignId, change: f.change, actor: f.actor })
  }
  if (payload.type === 'board-presence' && clientWindow) {
    const f = payload as BoardPresenceFrame
    clientWindow.webContents.send('ws:board-presence', { sessionId: currentSessionId, campaignId: f.campaignId, presence: f.presence })
  }
  if (payload.type === 'battle-map-mark' && clientWindow) {
    clientWindow.webContents.send('ws:battle-map-mark', { sessionId: currentSessionId, mark: (payload as BattleMapMarkFrame).mark })
  }
  if (payload.type === 'character-hp' && clientWindow) {
    const frame = payload as CharacterHpFrame
    clientWindow.webContents.send('ws:character-hp', readSheetFromFight(frame))
  }
  if (payload.type === 'force-roll' && clientWindow) {
    const frame = payload as ForceRollFrame
    clientWindow.webContents.send('ws:force-roll', frame.request)
  }

  if (payload.type === 'scene-changed' && clientWindow) {
    const frame = payload as SceneChangedFrame
    clientWindow.webContents.send('ws:scene-changed', {
      sessionId: currentSessionId,
      campaignId: frame.campaignId,
      deckId: frame.deckId,
      sceneIndex: frame.sceneIndex
    })
  }

  if (payload.type === 'music-track-chunk') {
    const frame = payload as MusicTrackChunkFrame
    let entry = pendingCustomTrackChunks.get(frame.trackId)
    if (!entry) {
      entry = { title: frame.title, mimeType: frame.mimeType, chunks: new Array(frame.total), received: 0 }
      pendingCustomTrackChunks.set(frame.trackId, entry)
    }
    entry.chunks[frame.index] = frame.chunkBase64
    entry.received++
    if (entry.received >= frame.total) {
      assembledCustomTracks.set(frame.trackId, { title: entry.title, mimeType: entry.mimeType, dataBase64: entry.chunks.join('') })
      pendingCustomTrackChunks.delete(frame.trackId)
    }
  }

  if (payload.type === 'music-changed' && clientWindow) {
    const frame = payload as MusicChangedFrame
    const customTrack = frame.trackId ? assembledCustomTracks.get(frame.trackId) : undefined
    clientWindow.webContents.send('ws:music-changed', { trackId: frame.trackId, fadeMs: frame.fadeMs, customTrack })
  }

  if (payload.type === 'music-volume-changed' && clientWindow) {
    const frame = payload as MusicVolumeChangedFrame
    clientWindow.webContents.send('ws:music-volume-changed', frame.volume)
  }

  if (payload.type === 'ambient-level-changed' && clientWindow) {
    const frame = payload as AmbientLevelChangedFrame
    clientWindow.webContents.send('ws:ambient-level-changed', {
      groupId: frame.groupId,
      layerId: frame.layerId,
      level: frame.level,
      fadeMs: frame.fadeMs
    })
  }

  if (payload.type === 'sfx-played' && clientWindow) {
    const frame = payload as SfxPlayedFrame
    // One of the DM's own sounds arrives as chunks first, like a custom song (see music-track-chunk above).
    clientWindow.webContents.send('ws:sfx-played', frame.sfxId, assembledCustomTracks.get(frame.sfxId))
  }
}
