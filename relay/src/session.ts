import { INTERNAL_HEADER, TABLE_KINDS, type TableKind } from './lib/webPush'
import { Server, getServerByName, type Connection, type ConnectionContext } from 'partyserver'
import type { Env } from './env'
import { verifyToken } from './lib/token'

/**
 * One Durable Object per active hosting session (room id = a uuid the DM
 * generates on "start hosting"). This is a dumb tunnel — it never interprets
 * `payload`, just routes frames between the DM's connection and each
 * player's, and enforces that only DM-invited relay userIds can join.
 * All campaign/notes business logic lives in the DM's own Electron process
 * (see src/main/sessionHost.ts), untouched by this room.
 */

interface ConnState {
  userId: string
  username: string
  role: 'dm' | 'player'
}

interface SessionData {
  dmUserId: string
  allowedPlayerIds: string[]
}

function send(connection: Connection, payload: unknown): void {
  connection.send(JSON.stringify(payload))
}

/** How long players wait for a DM whose connection dropped to come back before the game ends for them. */
const DM_GRACE_MS = 2 * 60_000

export class Session extends Server<Env> {
  private secret(): string {
    const secret = this.env.RELAY_SECRET
    if (typeof secret === 'string' && secret.length > 0) return secret
    return 'dev-insecure-secret-do-not-deploy-with-this'
  }

  private async getSessionData(): Promise<SessionData | null> {
    return (await this.ctx.storage.get<SessionData>('session')) ?? null
  }

  async getConnectionTags(_connection: Connection, ctx: ConnectionContext): Promise<string[]> {
    const url = new URL(ctx.request.url)
    const payload = await verifyToken(this.secret(), url.searchParams.get('token') ?? '')
    if (!payload) return []
    const role = url.searchParams.get('role') === 'dm' ? 'dm' : 'player'
    return [`user:${payload.userId}`, `role:${role}`]
  }

  /**
   * Claims DM ownership of this session id the first time anyone calls it
   * (whether that's the DM's own "start hosting" or their first invite —
   * whichever happens first), and adds a friend's relay userId to the
   * allow-list. Authenticated purely by relay token; no separate session
   * secret needed since the relay already vouches for the caller's identity.
   */
  async onRequest(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const action = url.pathname.split('/').filter(Boolean).pop()

    // The DM takes a player off the table: off the invite list, and their connection closed (4005).
    if (req.method === 'POST' && action === 'kick') {
      const authHeader = req.headers.get('authorization')
      if (!authHeader?.startsWith('Bearer ')) return new Response('Unauthorized', { status: 401 })
      const payload = await verifyToken(this.secret(), authHeader.slice('Bearer '.length))
      if (!payload) return new Response('Unauthorized', { status: 401 })
      const body = (await req.json().catch(() => null)) as { userId?: string } | null
      if (!body?.userId) return new Response('userId is required', { status: 400 })
      const data = await this.getSessionData()
      if (!data || data.dmUserId !== payload.userId) return new Response('Only the session owner can remove players', { status: 403 })
      data.allowedPlayerIds = data.allowedPlayerIds.filter((id) => id !== body.userId)
      await this.ctx.storage.put('session', data)
      for (const conn of this.getConnections<ConnState>(`user:${body.userId}`)) {
        if (conn.state?.role === 'player') conn.close(4005, 'Removed from the table by the DM')
      }
      return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } })
    }

    // The DM's app asking for something at the table to reach phones: chat (party chat to everyone but its sender, a
    // whisper to its other side) and the DM's quests, rewards and handouts (to the players given, or every player).
    // Only the DM can ask, and only for people at this table. 'chat-push' is what 0.17.2's app calls it.
    if (req.method === 'POST' && (action === 'table-push' || action === 'chat-push')) {
      const authHeader = req.headers.get('authorization')
      if (!authHeader?.startsWith('Bearer ')) return new Response('Unauthorized', { status: 401 })
      const payload = await verifyToken(this.secret(), authHeader.slice('Bearer '.length))
      if (!payload) return new Response('Unauthorized', { status: 401 })
      const data = await this.getSessionData()
      if (!data || data.dmUserId !== payload.userId) return new Response('Only the session owner can do that', { status: 403 })
      const body = (await req.json().catch(() => null)) as { kind?: string; channel?: string; fromUserId?: string; toUserId?: string | null; toUserIds?: unknown; campaignId?: string; campaignName?: string; title?: string; text?: string } | null
      const kind = body?.kind ?? body?.channel
      if (!body || !TABLE_KINDS.includes(kind as TableKind)) return new Response('kind is required', { status: 400 })
      // The DM's app knows its own side by its own (local) id; anyone not invited here is the DM.
      const atTable = (id: unknown): string => (typeof id === 'string' && data.allowedPlayerIds.includes(id) ? id : data.dmUserId)
      const chat = kind === 'party' || kind === 'whisper'
      const from = chat ? atTable(body.fromUserId) : data.dmUserId
      const picked = Array.isArray(body.toUserIds) ? data.allowedPlayerIds.filter((id) => (body.toUserIds as unknown[]).includes(id)) : data.allowedPlayerIds
      const to =
        kind === 'party' ? [data.dmUserId, ...data.allowedPlayerIds].filter((id) => id !== from) : kind === 'whisper' ? [atTable(body.toUserId)].filter((id) => id !== from) : picked
      const directory = await getServerByName(this.env.Directory, 'global-directory')
      await directory.fetch('https://internal/table-push', {
        method: 'POST',
        headers: { 'content-type': 'application/json', [INTERNAL_HEADER]: this.secret() },
        body: JSON.stringify({ userIds: to, fromUserId: from, kind, campaignId: body.campaignId, campaignName: body.campaignName, title: body.title, text: body.text })
      })
      return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } })
    }

    if (req.method === 'POST' && action === 'invite') {
      const authHeader = req.headers.get('authorization')
      if (!authHeader?.startsWith('Bearer ')) return new Response('Unauthorized', { status: 401 })
      const payload = await verifyToken(this.secret(), authHeader.slice('Bearer '.length))
      if (!payload) return new Response('Unauthorized', { status: 401 })

      const body = (await req.json().catch(() => null)) as { userId?: string } | null
      if (!body?.userId) return new Response('userId is required', { status: 400 })

      let data = await this.getSessionData()
      if (!data) {
        data = { dmUserId: payload.userId, allowedPlayerIds: [] }
      } else if (data.dmUserId !== payload.userId) {
        return new Response('Only the session owner can invite players', { status: 403 })
      }
      if (!data.allowedPlayerIds.includes(body.userId)) data.allowedPlayerIds.push(body.userId)
      await this.ctx.storage.put('session', data)

      const sessionId = url.pathname.split('/').filter(Boolean).slice(-2, -1)[0]
      const directory = await getServerByName(this.env.Directory, 'global-directory')
      try {
        const notifyRes = await directory.fetch('https://internal/notify', {
          method: 'POST',
          headers: { 'content-type': 'application/json', [INTERNAL_HEADER]: this.secret() },
          body: JSON.stringify({
            userId: body.userId,
            kind: 'session-invite',
            fromUserId: payload.userId,
            sessionId
          })
        })
        if (!notifyRes.ok) {
          console.error('session invite: notify failed', notifyRes.status, await notifyRes.text().catch(() => ''))
        }
      } catch (err) {
        // Invite still succeeded — the invitee just won't get a live/stored notification for it.
        console.error('session invite: notify threw', err)
      }

      return new Response(JSON.stringify({ ok: true }))
    }

    if (req.method === 'POST' && action === 'close') {
      const authHeader = req.headers.get('authorization')
      if (!authHeader?.startsWith('Bearer ')) return new Response('Unauthorized', { status: 401 })
      const payload = await verifyToken(this.secret(), authHeader.slice('Bearer '.length))
      const data = await this.getSessionData()
      if (!payload || !data || data.dmUserId !== payload.userId) {
        return new Response('Unauthorized', { status: 401 })
      }
      for (const conn of this.getConnections()) conn.close(4000, 'Session closed')
      await this.ctx.storage.deleteAll()
      return new Response(JSON.stringify({ ok: true }))
    }

    return new Response('Not found', { status: 404 })
  }

  /** The account's own name for a verified token — never the `username` the client puts in the URL, which anyone could set to someone else's name. */
  private async accountUsername(token: string): Promise<string | null> {
    try {
      const directory = await getServerByName(this.env.Directory, 'global-directory')
      const res = await directory.fetch('https://internal/me', { headers: { authorization: `Bearer ${token}` } })
      if (!res.ok) return null
      const body = (await res.json()) as { username?: unknown }
      return typeof body.username === 'string' ? body.username : null
    } catch (err) {
      console.error('session connect: account lookup failed', err)
      return null
    }
  }

  async onConnect(connection: Connection<ConnState>, ctx: ConnectionContext): Promise<void> {
    const url = new URL(ctx.request.url)
    const token = url.searchParams.get('token') ?? ''
    const payload = await verifyToken(this.secret(), token)
    if (!payload) {
      connection.close(4001, 'Invalid or expired token')
      return
    }
    const role = url.searchParams.get('role') === 'dm' ? 'dm' : 'player'
    const username = await this.accountUsername(token)
    if (!username) {
      connection.close(4004, 'Could not look up your account — try joining again')
      return
    }

    let data = await this.getSessionData()
    if (role === 'dm') {
      if (!data) {
        data = { dmUserId: payload.userId, allowedPlayerIds: [] }
        await this.ctx.storage.put('session', data)
      } else if (data.dmUserId !== payload.userId) {
        connection.close(4003, 'A different session already owns this id')
        return
      }
    } else {
      // The session's own DM joining as a player too (?self=1) — the desktop app's dev build allows it, for
      // testing the player side against your own campaign. Only ever your own session, so no invite needed.
      const selfJoin = !!data && data.dmUserId === payload.userId && url.searchParams.get('self') === '1'
      if (!data || (!selfJoin && (data.dmUserId === payload.userId || !data.allowedPlayerIds.includes(payload.userId)))) {
        connection.close(4003, 'Not invited to this session')
        return
      }
      if (![...this.getConnections<ConnState>('role:dm')].length && (await this.ctx.storage.getAlarm()) === null) {
        connection.close(4002, 'DM disconnected')
        return
      }
    }

    connection.setState({ userId: payload.userId, username, role } satisfies ConnState)

    // The WebSocket handshake itself always completes (and fires the client's
    // `open` event) before this handler runs — connection.close() above still
    // reaches the client, but only after `open` already fired, so a client
    // can't tell "rejected" from "accepted" just from seeing `open`. This
    // explicit ack lets sessionHost.ts/sessionClient.ts wait for real
    // authorization instead of racing the raw socket-open event.
    send(connection, { type: 'session-ready' })

    if (role === 'player') {
      const dms = [...this.getConnections<ConnState>('role:dm')]
      for (const dmConn of dms) send(dmConn, { type: 'player-connected', userId: payload.userId, username })
      if (!dms.length) send(connection, { type: 'dm-away' })
    } else {
      // The DM back (a dropped connection, reconnected): the players who waited carry on, and say who they are again.
      await this.ctx.storage.deleteAlarm()
      for (const playerConn of this.getConnections<ConnState>('role:player')) send(playerConn, { type: 'dm-back' })
    }
  }

  onMessage(connection: Connection<ConnState>, message: string | ArrayBuffer | ArrayBufferView): void {
    if (typeof message !== 'string' || !connection.state) return
    let parsed: unknown
    try {
      parsed = JSON.parse(message)
    } catch {
      return
    }
    if (typeof parsed !== 'object' || parsed === null) return
    const frame = parsed as { to?: unknown; payload?: unknown; type?: unknown }
    // A keep-alive: networks drop a connection that's quiet for a minute or two (a lull at the table).
    if (frame.type === 'ping') {
      send(connection, { type: 'pong' })
      return
    }
    // The DM stopping on purpose: the game's over for everyone now, not after the wait for a dropped DM.
    if (frame.type === 'end-session' && connection.state.role === 'dm') {
      void this.ctx.storage.deleteAlarm()
      for (const playerConn of this.getConnections<ConnState>('role:player')) playerConn.close(4002, 'DM disconnected')
      return
    }

    if (connection.state.role === 'player') {
      // Players only ever address the DM — the relay doesn't interpret
      // `payload`, it's opaque business-logic content from sessionClient.ts.
      for (const dmConn of this.getConnections<ConnState>('role:dm')) {
        send(dmConn, { from: connection.state.userId, fromUsername: connection.state.username, payload: frame.payload })
      }
      return
    }

    // DM sender: `to` is a specific player userId, or 'all' to broadcast.
    if (frame.to === 'all') {
      for (const conn of this.getConnections<ConnState>('role:player')) {
        send(conn, { payload: frame.payload })
      }
    } else if (typeof frame.to === 'string') {
      for (const conn of this.getConnections<ConnState>(`user:${frame.to}`)) {
        if (conn.state?.role === 'player') send(conn, { payload: frame.payload })
      }
    }
  }

  async onClose(connection: Connection<ConnState>): Promise<void> {
    const others = (tag: string): boolean => [...this.getConnections<ConnState>(tag)].some((c) => c.id !== connection.id)
    if (connection.state?.role === 'player') {
      // A player who reconnected before their old connection closed is still here: the old one going isn't them leaving.
      if (others(`user:${connection.state.userId}`)) return
      for (const dmConn of this.getConnections<ConnState>('role:dm')) {
        send(dmConn, { type: 'player-disconnected', userId: connection.state.userId })
      }
      return
    }

    // The DM's connection dropped (a network blip, the relay restarting): the players wait for them to reconnect to
    // this same session, for a couple of minutes, and are told so. Only then is it over (4002, "DM disconnected").
    // Stopping on purpose ends it at once (end-session, above).
    if (connection.state?.role === 'dm' && !others('role:dm')) {
      for (const playerConn of this.getConnections<ConnState>('role:player')) send(playerConn, { type: 'dm-away' })
      await this.ctx.storage.setAlarm(Date.now() + DM_GRACE_MS)
    }
  }

  async onAlarm(): Promise<void> {
    if ([...this.getConnections<ConnState>('role:dm')].length) return
    for (const playerConn of this.getConnections<ConnState>('role:player')) playerConn.close(4002, 'DM disconnected')
  }
}
