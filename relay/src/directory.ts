import { Server, getServerByName } from 'partyserver'
import type { Env } from './env'
import { hashPassword, verifyPassword } from './lib/hash'
import { signToken, verifyToken } from './lib/token'
import { LOCKED_MESSAGE, isLocked, withFailure, type LoginFailures } from './lib/loginLimit'
import { INTERNAL_HEADER, notificationPush, readPushTarget, sendPush, TABLE_KINDS, tablePush, type PushMessage, type PushTarget, type TableKind, type VapidKeys } from './lib/webPush'
import { askGoblin, DAILY_ASKS, MONTHLY_CAP_MICRO, readGoblinRequest } from './goblin'

/** One account's goblin use in a month (`goblin-user-month:<YYYY-MM>:<account id>`), for the admin's usage view. */
interface GoblinUserMonth {
  username: string
  asks: number
  micro: number
}
import { busyTimesOnly, readBusy, readPlan, whoToPing, withoutSuggestion, withSuggestion, withVote, type BusyBlock, type PlanView, type SessionPlan } from './lib/planner'

/**
 * The account registry and friend graph for the whole relay, as a single
 * singleton room (fixed id "global-directory"). One Durable Object holding
 * every account is a deliberate small-scale tradeoff — fine for a friend
 * group, not internet-scale. Presence (online/offline) is NOT tracked here;
 * see presence.ts, which fetches this room's friend list to know who to
 * notify.
 */

interface StoredAccount {
  id: string
  username: string
  passwordHash: string
  /** Small profile picture as a data URL (the app resizes it before upload). */
  avatar?: string
}

/** Opaque to the relay — see handleSetCampaignSnapshot's doc comment. */
interface StoredCampaignSnapshot {
  name: string
  updatedAt: string
  campaignJson: unknown
  notes: unknown[]
  folders: unknown[]
  /** The rest of the campaign (battle maps, quests, maps and their pictures, the stash...), kept apart as it can be
   * many megabytes: in R2 when the relay has it, beside the snapshot otherwise. Absent from older apps' pushes. */
  extras?: unknown
  /** Whether extras have ever been stored, so the list can say so without reading them. */
  hasExtras?: boolean
}

/** Opaque to the relay apart from the top-level list fields — see handleSetCharacter. */
interface StoredCharacter {
  id: string
  name: string
  subtitle: string
  updatedAt: string
  sheet: unknown
  derived: unknown
}

const MAX_CHARACTER_BYTES = 1_500_000

/** A library pack, opaque to the relay (see shared/cloudPacks.ts). A removed one stays as a marker with no pack, so other devices remove it too. */
interface StoredPack {
  id: string
  updatedAt: string
  deleted?: boolean
  pack?: unknown
}

const MAX_PACK_BYTES = 1_500_000
const MAX_AVATAR_CHARS = 60_000

interface FriendRequests {
  incoming: string[] // userIds who sent *this* user a request
  outgoing: string[] // userIds *this* user has requested
}

type NotificationKind = 'friend-request' | 'friend-accepted' | 'session-invite' | 'message' | PlanNotificationKind

/** The session planner's pings: asked to a plan, new times to answer, a time booked (or moved), the booking called off. */
type PlanNotificationKind = 'plan-invite' | 'plan-times' | 'plan-booked' | 'plan-cancelled'

interface Notification {
  id: string
  kind: NotificationKind
  fromUserId: string
  fromUsername: string
  sessionId?: string
  /** Only for kind === 'message' — which conversation kind this is, so the client can route "open this thread" correctly, and so a burst of messages from the same sender/kind collapses into one bumped notification (see pushNotification's dedup) instead of spamming the list. */
  messageKind?: MessageKind
  /** For the planner's kinds: which plan, its name, and (booked) when it starts. */
  planId?: string
  planTitle?: string
  at?: string
  createdAt: string
  read: boolean
}

const MAX_NOTIFICATIONS_PER_USER = 50
/** Browsers (phones, mostly) one account can get push notifications in. */
const MAX_PUSH_TARGETS = 10

/**
 * 'friend' — either side of any relay friendship, anytime, campaign-
 * independent. 'whisper' — the DM<->one-player thread for a specific
 * campaign; campaignId/campaignName are always set (tagging which campaign
 * it came from, since a whisper history can span every campaign two
 * accounts have ever shared) and there's no friendship requirement, since a
 * DM and player don't need to be relay friends to whisper.
 */
type MessageKind = 'friend' | 'whisper'

interface StoredMessage {
  id: string
  kind: MessageKind
  senderUserId: string
  senderUsername: string
  recipientUserId: string
  campaignId?: string
  campaignName?: string
  body: string
  createdAt: string
}

// Chronological (oldest first), unlike Notification's most-recent-first —
// conversation history reads naturally top-to-bottom. Capped per pair the
// same "silently drop the oldest" way notifications are, just with far more
// headroom since this is meant to hold real history, not a transient feed.
const MAX_MESSAGES_PER_PAIR = 1000
const MAX_MESSAGE_BODY_LENGTH = 4000

/** Same conversation regardless of who's "a" or "b" — sorting the two ids gives every message between this pair one shared storage key. */
function pairKey(a: string, b: string): string {
  return [a, b].sort().join(':')
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
}

function badRequest(message: string): Response {
  return json({ error: message }, 400)
}

function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase()
}

export class Directory extends Server<Env> {
  private secret(): string {
    const secret = this.env.RELAY_SECRET
    if (typeof secret === 'string' && secret.length > 0) return secret
    // Dev-only fallback so `wrangler dev` works without extra setup; production
    // deploys must set a real secret via `npx wrangler secret put RELAY_SECRET`.
    return 'dev-insecure-secret-do-not-deploy-with-this'
  }

  /** Admin access rides on the caller's own normal signed session token (same as every other authenticated endpoint) — just gated to one specific relay username, set via `wrangler secret put ADMIN_USERNAME`. Never leave ADMIN_USERNAME unset in production or this always fails closed. */
  private async isAdmin(req: Request): Promise<boolean> {
    const adminUsername = this.env.ADMIN_USERNAME
    if (!adminUsername) return false
    const account = await this.authenticate(req)
    return account?.username === normalizeUsername(adminUsername)
  }

  private async authenticate(req: Request): Promise<StoredAccount | null> {
    const authHeader = req.headers.get('authorization')
    if (!authHeader?.startsWith('Bearer ')) return null
    const token = authHeader.slice('Bearer '.length)
    const payload = await verifyToken(this.secret(), token)
    if (!payload) return null
    return (await this.ctx.storage.get<StoredAccount>(`user:${payload.userId}`)) ?? null
  }

  async onRequest(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const segments = url.pathname.split('/').filter(Boolean)
    const action = segments[segments.length - 1]

    // Admin routes first and specifically — 'remove' and 'accounts' as bare
    // last-segment checks below are broad enough to otherwise swallow
    // /admin/accounts/remove and /admin/accounts too.
    if (req.method === 'GET' && action === 'accounts' && segments[segments.length - 2] === 'admin') {
      return this.handleAdminListAccounts(req)
    }
    if (
      req.method === 'POST' &&
      action === 'remove' &&
      segments[segments.length - 2] === 'accounts' &&
      segments[segments.length - 3] === 'admin'
    ) {
      return this.handleAdminRemoveAccount(req)
    }
    if (
      req.method === 'POST' &&
      action === 'update' &&
      segments[segments.length - 2] === 'accounts' &&
      segments[segments.length - 3] === 'admin'
    ) {
      return this.handleAdminUpdateAccount(req)
    }

    if (req.method === 'POST' && action === 'register') return this.handleRegister(req)
    if (req.method === 'POST' && action === 'login') return this.handleLogin(req)
    if (req.method === 'GET' && action === 'me') return this.handleMe(req)
    if (req.method === 'POST' && action === 'change-password') return this.handleChangePassword(req)
    if (req.method === 'GET' && action === 'prefs') return this.handleGetPrefs(req)
    if (req.method === 'POST' && action === 'prefs') return this.handleSetPrefs(req)
    if (req.method === 'POST' && action === 'avatar') return this.handleSetAvatar(req)
    if (req.method === 'GET' && action === 'campaigns') return this.handleListCampaignSnapshots(req)
    if (req.method === 'GET' && segments[segments.length - 2] === 'campaigns') return this.handleGetCampaignSnapshot(req, action)
    if (req.method === 'POST' && segments[segments.length - 2] === 'campaigns') return this.handleSetCampaignSnapshot(req, action)
    if (req.method === 'POST' && segments[segments.length - 2] === 'campaigns-delete') return this.handleDeleteCampaignSnapshot(req, action)
    if (req.method === 'GET' && action === 'characters') return this.handleListCharacters(req)
    if (req.method === 'GET' && segments[segments.length - 2] === 'characters') return this.handleGetCharacter(req, action)
    if (req.method === 'POST' && segments[segments.length - 2] === 'characters') return this.handleSetCharacter(req, action)
    if (req.method === 'POST' && segments[segments.length - 2] === 'characters-delete') return this.handleDeleteCharacter(req, action)
    if (req.method === 'GET' && action === 'packs') return this.handleListPacks(req)
    if (req.method === 'GET' && segments[segments.length - 2] === 'packs') return this.handleGetPack(req, action)
    if (req.method === 'POST' && segments[segments.length - 2] === 'packs') return this.handleSetPack(req, action)
    if (req.method === 'POST' && segments[segments.length - 2] === 'packs-delete') return this.handleDeletePack(req, action)
    if (req.method === 'POST' && action === 'goblin') return this.handleGoblin(req)
    if (req.method === 'GET' && action === 'goblin-usage') return this.handleGoblinUsage(req)
    if (req.method === 'GET' && action === 'friends') return this.handleListFriends(req)
    if (req.method === 'POST' && action === 'request') return this.handleSendRequest(req)
    if (req.method === 'POST' && action === 'accept') return this.handleRespondRequest(req, true)
    if (req.method === 'POST' && action === 'decline') return this.handleRespondRequest(req, false)
    if (req.method === 'POST' && action === 'remove') return this.handleRemoveFriend(req)
    // Other rooms' calls (session.ts, presence.ts), never anyone else's: they carry the relay secret.
    const internal = req.headers.get(INTERNAL_HEADER) === this.secret()
    if (req.method === 'GET' && segments[segments.length - 2] === 'friend-ids') return internal ? this.handleInternalFriendIds(action) : json({ error: 'Not found' }, 404)
    if (req.method === 'GET' && action === 'notifications') return this.handleListNotifications(req)
    if (req.method === 'POST' && action === 'read' && segments[segments.length - 2] === 'notifications') {
      return this.handleMarkNotificationRead(req)
    }
    if (req.method === 'POST' && action === 'notify') return internal ? this.handleInternalNotify(req) : json({ error: 'Not found' }, 404)
    if (req.method === 'POST' && action === 'table-push') return internal ? this.handleInternalTablePush(req) : json({ error: 'Not found' }, 404)
    if (req.method === 'POST' && action === 'send' && segments[segments.length - 2] === 'messages') {
      return this.handleSendMessage(req)
    }
    if (req.method === 'GET' && action === 'list' && segments[segments.length - 2] === 'messages') {
      return this.handleListMessages(req)
    }
    if (req.method === 'GET' && action === 'whisper-threads') return this.handleListWhisperThreads(req)
    if (req.method === 'POST' && action === 'mark-read' && segments[segments.length - 2] === 'messages') {
      return this.handleMarkMessagesRead(req)
    }
    if (req.method === 'GET' && action === 'push-key') return json({ publicKey: this.env.VAPID_PUBLIC_KEY ?? null })
    if (req.method === 'POST' && segments[segments.length - 2] === 'push') return this.handlePushSubscription(req, action)
    if (req.method === 'GET' && action === 'planner') return this.handleGetPlanner(req)
    if (req.method === 'POST' && segments[segments.length - 2] === 'planner') return this.handlePlanner(req, action)

    return json({ error: 'Not found' }, 404)
  }

  /** Called by presence.ts via cross-party fetch to resolve who to notify on connect/disconnect. Deliberately unauthenticated (presence.ts has no user token to attach) — this only leaks a list of opaque userIds to someone who already knows another opaque userId, not usernames or any other account data, so the exposure is minor at friend-group scale. */
  private async handleInternalFriendIds(userId: string): Promise<Response> {
    const friendIds = (await this.ctx.storage.get<string[]>(`friends:${userId}`)) ?? []
    return json(friendIds)
  }

  private async handleRegister(req: Request): Promise<Response> {
    const body = (await req.json().catch(() => null)) as { username?: string; password?: string } | null
    if (!body?.username || !body.password) return badRequest('username and password are required')
    const username = normalizeUsername(body.username)
    if (username.length < 3) return badRequest('username must be at least 3 characters')
    if (body.password.length < 8) return badRequest('password must be at least 8 characters')

    const existingId = await this.ctx.storage.get<string>(`username:${username}`)
    if (existingId) return badRequest('username is already taken')

    const id = crypto.randomUUID()
    const passwordHash = await hashPassword(body.password)
    const account: StoredAccount = { id, username, passwordHash }
    await this.ctx.storage.put(`user:${id}`, account)
    await this.ctx.storage.put(`username:${username}`, id)
    await this.ctx.storage.put(`friends:${id}`, [] as string[])
    await this.ctx.storage.put(`friendReq:${id}`, { incoming: [], outgoing: [] } as FriendRequests)

    const token = await signToken(this.secret(), id)
    return json({ userId: id, username, token })
  }

  private async handleLogin(req: Request): Promise<Response> {
    const body = (await req.json().catch(() => null)) as { username?: string; password?: string } | null
    if (!body?.username || !body.password) return badRequest('username and password are required')
    const username = normalizeUsername(body.username)

    // Counted for names with no account too, so a lockout doesn't reveal which names exist.
    const failKey = `loginFails:${username}`
    const now = Date.now()
    const failures = await this.ctx.storage.get<LoginFailures>(failKey)
    if (isLocked(failures, now)) return json({ error: LOCKED_MESSAGE }, 429)
    const fail = async (): Promise<Response> => {
      await this.ctx.storage.put(failKey, withFailure(failures, now))
      return json({ error: 'Invalid username or password' }, 401)
    }

    const id = await this.ctx.storage.get<string>(`username:${username}`)
    if (!id) return fail()
    const account = await this.ctx.storage.get<StoredAccount>(`user:${id}`)
    if (!account) return fail()

    const valid = await verifyPassword(body.password, account.passwordHash)
    if (!valid) return fail()
    if (failures) await this.ctx.storage.delete(failKey)

    const token = await signToken(this.secret(), id)
    return json({ userId: id, username: account.username, token })
  }

  private async handleMe(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    return json({ userId: account.id, username: account.username, avatar: account.avatar })
  }

  /** Sets (or with null, clears) your profile picture, then nudges friends to re-fetch so they see it. */
  private async handleSetAvatar(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const body = (await req.json().catch(() => null)) as { avatar?: string | null } | null
    const avatar = body?.avatar
    if (avatar !== null && (typeof avatar !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar) || avatar.length > MAX_AVATAR_CHARS)) {
      return badRequest('avatar must be a small png, jpeg or webp data URL, or null')
    }
    const { avatar: _old, ...rest } = account
    await this.ctx.storage.put(`user:${account.id}`, avatar ? { ...rest, avatar } : rest)
    const friendIds = (await this.ctx.storage.get<string[]>(`friends:${account.id}`)) ?? []
    await Promise.all(friendIds.map((id) => this.pushFriendGraphChanged(id)))
    return json({ ok: true })
  }

  /** Keeps the relay account's password in step with the local device identity's — without this, changing your local password silently strands the relay account on the old one (next sync tries login-with-new-password, fails, then register-with-new-password, fails too since the username's already taken — a dead end with no way back in short of an admin clearing the account). */
  private async handleChangePassword(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const body = (await req.json().catch(() => null)) as { newPassword?: string } | null
    if (!body?.newPassword || body.newPassword.length < 8) {
      return badRequest('newPassword must be at least 8 characters')
    }
    const passwordHash = await hashPassword(body.newPassword)
    await this.ctx.storage.put(`user:${account.id}`, { ...account, passwordHash })
    return json({ ok: true })
  }

  /** Opaque blob (theme/font choices etc.) the relay stores but never reads into — just a place for the account's chosen look to live so a new device can pick it up on login. */
  private async handleGetPrefs(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const prefs = (await this.ctx.storage.get<unknown>(`prefs:${account.id}`)) ?? null
    return json({ prefs })
  }

  private async handleSetPrefs(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const body = (await req.json().catch(() => null)) as { prefs?: unknown } | null
    if (body?.prefs === undefined) return badRequest('prefs is required')
    await this.ctx.storage.put(`prefs:${account.id}`, body.prefs)
    return json({ ok: true })
  }

  /**
   * Text-only campaign content sync (notes/folders/campaign metadata) — one
   * opaque JSON blob per campaign, same "relay stores it, never reads into
   * it" philosophy as prefs, just keyed per campaign instead of one blob per
   * account. Version comparison (is the cloud copy newer than mine?) is
   * entirely the client's job via `updatedAt`; the relay just stores and
   * returns whatever it's given.
   */
  private async handleListCampaignSnapshots(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const stored = await this.ctx.storage.list<StoredCampaignSnapshot>({ prefix: `campaign:${account.id}:` })
    const list = [...stored.entries()].map(([key, value]) => ({
      campaignId: key.slice(`campaign:${account.id}:`.length),
      name: value.name,
      updatedAt: value.updatedAt,
      hasExtras: !!value.hasExtras
    }))
    return json(list)
  }

  private async handleGetCampaignSnapshot(req: Request, campaignId: string): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const snapshot = await this.ctx.storage.get<StoredCampaignSnapshot>(`campaign:${account.id}:${campaignId}`)
    if (!snapshot) return json({ error: 'Not found' }, 404)
    const extras = await this.readCampaignExtras(account.id, campaignId)
    return json(extras === undefined ? snapshot : { ...snapshot, extras })
  }

  private campaignExtrasKey(accountId: string, campaignId: string): string {
    return `campaign-extras/${accountId}/${campaignId}.json`
  }

  private async readCampaignExtras(accountId: string, campaignId: string): Promise<unknown> {
    if (!this.env.AUDIO) return this.ctx.storage.get(`campaignExtras:${accountId}:${campaignId}`)
    const obj = await this.env.AUDIO.get(this.campaignExtrasKey(accountId, campaignId))
    return obj ? ((await obj.json()) as unknown) : undefined
  }

  private async writeCampaignExtras(accountId: string, campaignId: string, extras: unknown): Promise<void> {
    if (!this.env.AUDIO) return void (await this.ctx.storage.put(`campaignExtras:${accountId}:${campaignId}`, extras))
    await this.env.AUDIO.put(this.campaignExtrasKey(accountId, campaignId), JSON.stringify(extras), { httpMetadata: { contentType: 'application/json' } })
  }

  private async removeCampaignExtras(accountId: string, campaignIds: string[]): Promise<void> {
    if (!campaignIds.length) return
    await this.ctx.storage.delete(campaignIds.map((id) => `campaignExtras:${accountId}:${id}`))
    await this.env.AUDIO?.delete(campaignIds.map((id) => this.campaignExtrasKey(accountId, id)))
  }

  private async handleSetCampaignSnapshot(req: Request, campaignId: string): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const body = (await req.json().catch(() => null)) as Partial<StoredCampaignSnapshot> | null
    if (!body?.updatedAt || typeof body.name !== 'string' || !Array.isArray(body.notes) || !Array.isArray(body.folders)) {
      return badRequest('name, updatedAt, notes, and folders are required')
    }
    const snapshot: StoredCampaignSnapshot = {
      name: body.name,
      updatedAt: body.updatedAt,
      campaignJson: body.campaignJson ?? null,
      notes: body.notes,
      folders: body.folders
    }
    const key = `campaign:${account.id}:${campaignId}`
    if (body.extras && typeof body.extras === 'object') {
      await this.writeCampaignExtras(account.id, campaignId, body.extras)
      snapshot.hasExtras = true
    } else {
      snapshot.hasExtras = !!(await this.ctx.storage.get<StoredCampaignSnapshot>(key))?.hasExtras
    }
    await this.ctx.storage.put(key, snapshot)
    return json({ ok: true })
  }

  /**
   * Character sheets for the read-only web viewer — same opaque-blob
   * philosophy as campaign snapshots (see shared/cloudCharacter.ts for the
   * shape the desktop sends), except `name`/`subtitle`/`updatedAt`, which
   * the client sends top-level so the list endpoint never has to read into
   * the sheet itself.
   */
  private async handleListCharacters(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const stored = await this.ctx.storage.list<StoredCharacter>({ prefix: `character:${account.id}:` })
    const list = [...stored.values()]
      .map((c) => ({ id: c.id, name: c.name, subtitle: c.subtitle, updatedAt: c.updatedAt }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return json(list)
  }

  private async handleGetCharacter(req: Request, characterId: string): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const character = await this.ctx.storage.get<StoredCharacter>(`character:${account.id}:${characterId}`)
    if (!character) return json({ error: 'Not found' }, 404)
    return json(character)
  }

  private async handleSetCharacter(req: Request, characterId: string): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const raw = await req.text()
    // Durable Object values cap out at 2 MB; a sheet is a few KB plus its
    // (already downscaled) portrait, so anything near that is a bug upstream.
    if (raw.length > MAX_CHARACTER_BYTES) return json({ error: 'Character too large' }, 413)
    const body = (() => {
      try {
        return JSON.parse(raw) as Partial<StoredCharacter>
      } catch {
        return null
      }
    })()
    if (!body || typeof body.name !== 'string' || typeof body.updatedAt !== 'string' || !body.sheet || !body.derived) {
      return badRequest('name, updatedAt, sheet, and derived are required')
    }
    const character: StoredCharacter = {
      id: characterId,
      name: body.name,
      subtitle: typeof body.subtitle === 'string' ? body.subtitle : '',
      updatedAt: body.updatedAt,
      sheet: body.sheet,
      derived: body.derived
    }
    // A device that hadn't seen a newer save yet doesn't overwrite it.
    const stored = await this.ctx.storage.get<StoredCharacter>(`character:${account.id}:${characterId}`)
    if (stored && stored.updatedAt > character.updatedAt) return json({ ok: true, stale: true })
    await this.ctx.storage.put(`character:${account.id}:${characterId}`, character)
    return json({ ok: true })
  }

  /** A deleted campaign's synced copy goes too — otherwise the DM's app finds it again and brings the campaign back. */
  private async handleDeleteCampaignSnapshot(req: Request, campaignId: string): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    await this.ctx.storage.delete(`campaign:${account.id}:${campaignId}`)
    await this.removeCampaignExtras(account.id, [campaignId])
    return json({ ok: true })
  }

  /** Your library packs: id, when it last changed, and whether it was removed (the pack itself comes one at a time). */
  private async handleListPacks(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const stored = await this.ctx.storage.list<StoredPack>({ prefix: `pack:${account.id}:` })
    return json([...stored.values()].map((p) => ({ id: p.id, updatedAt: p.updatedAt, ...(p.deleted ? { deleted: true } : {}) })))
  }

  private async handleGetPack(req: Request, packId: string): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const pack = await this.ctx.storage.get<StoredPack>(`pack:${account.id}:${packId}`)
    if (!pack) return json({ error: 'Not found' }, 404)
    return json(pack)
  }

  private async handleSetPack(req: Request, packId: string): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const raw = await req.text()
    // A Durable Object value holds 2 MB at most.
    if (raw.length > MAX_PACK_BYTES) return json({ error: 'That pack is too big to keep in your account (1.5 MB at most).' }, 413)
    let body: Partial<StoredPack> | null = null
    try {
      body = JSON.parse(raw) as Partial<StoredPack>
    } catch {
      /* falls through to the bad request below */
    }
    if (!body || typeof body.updatedAt !== 'string' || !body.pack || typeof body.pack !== 'object') return badRequest('updatedAt and pack are required')
    await this.ctx.storage.put(`pack:${account.id}:${packId}`, { id: packId, updatedAt: body.updatedAt, pack: body.pack } satisfies StoredPack)
    return json({ ok: true })
  }

  private async handleDeletePack(req: Request, packId: string): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const body = (await req.json().catch(() => null)) as { updatedAt?: unknown } | null
    const updatedAt = typeof body?.updatedAt === 'string' ? body.updatedAt : new Date().toISOString()
    await this.ctx.storage.put(`pack:${account.id}:${packId}`, { id: packId, updatedAt, deleted: true } satisfies StoredPack)
    return json({ ok: true })
  }

  private async handleDeleteCharacter(req: Request, characterId: string): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    await this.ctx.storage.delete(`character:${account.id}:${characterId}`)
    return json({ ok: true })
  }

  /** One ask of the goblin assistant (goblin.ts), within the account's daily asks and the relay's monthly spend cap. */
  private async handleGoblin(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const apiKey = this.env.ANTHROPIC_API_KEY
    if (!apiKey) return json({ error: 'The goblin is asleep right now (it isn’t set up on this relay).' }, 503)
    const ask = readGoblinRequest(await req.json().catch(() => null))
    if (typeof ask === 'string') return badRequest(ask)

    const now = new Date().toISOString()
    const dayKey = `goblin-day:${account.id}:${now.slice(0, 10)}`
    const monthKey = `goblin-month:${now.slice(0, 7)}`
    const capUsd = Number(this.env.GOBLIN_MONTHLY_CAP_USD)
    const cap = Number.isFinite(capUsd) && capUsd > 0 ? Math.round(capUsd * 1_000_000) : MONTHLY_CAP_MICRO
    // The admin account, and a relay running locally (`npm run relay:dev`), have no daily limit; the monthly cap still applies.
    const host = new URL(req.url).hostname
    const unlimited = host === 'localhost' || host === '127.0.0.1' || (await this.isAdmin(req))
    const used = (await this.ctx.storage.get<number>(dayKey)) ?? 0
    if (!unlimited && used >= DAILY_ASKS) return json({ error: `That’s all ${DAILY_ASKS} questions for today. The goblin is back tomorrow.`, left: 0 }, 429)
    if (((await this.ctx.storage.get<number>(monthKey)) ?? 0) >= cap) return json({ error: 'The goblin has run out of questions for this month. It’s back next month.', left: 0 }, 429)
    // Counted before the call, so asks sent at the same moment can't slip past the limit; handed back if it fails.
    await this.ctx.storage.put(dayKey, used + 1)
    const left = unlimited ? null : DAILY_ASKS - used - 1
    const bill = async (cost: number): Promise<void> => {
      await this.ctx.storage.put(monthKey, ((await this.ctx.storage.get<number>(monthKey)) ?? 0) + cost)
      // Who asked how much this month, for the admin's usage view.
      const userKey = `goblin-user-month:${now.slice(0, 7)}:${account.id}`
      const mine = (await this.ctx.storage.get<GoblinUserMonth>(userKey)) ?? { username: account.username, asks: 0, micro: 0 }
      await this.ctx.storage.put(userKey, { username: account.username, asks: mine.asks + 1, micro: mine.micro + cost })
    }
    const refund = async (err: unknown): Promise<void> => {
      await this.ctx.storage.put(dayKey, Math.max(0, ((await this.ctx.storage.get<number>(dayKey)) ?? 1) - 1))
      console.error('goblin ask failed', err)
    }
    const failed = 'The goblin couldn’t answer just now. Try again in a minute.'

    // A newer app reads the reply as it's written: one JSON object per line, the text in pieces, then how it ended.
    if (ask.stream) {
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
      const writer = writable.getWriter()
      const encoder = new TextEncoder()
      const send = (event: object): Promise<void> => writer.write(encoder.encode(`${JSON.stringify(event)}\n`)).catch(() => {})
      void (async () => {
        try {
          const { cost, proposals } = await askGoblin(apiKey, ask, (text) => void send({ t: 'text', text }))
          await bill(cost)
          await send({ t: 'done', left, proposals })
        } catch (err) {
          await refund(err)
          await send({ t: 'error', error: failed })
        } finally {
          await writer.close().catch(() => {})
        }
      })()
      return new Response(readable, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } })
    }

    try {
      const { reply, cost } = await askGoblin(apiKey, ask)
      await bill(cost)
      return json({ reply, left })
    } catch (err) {
      await refund(err)
      return json({ error: failed }, 502)
    }
  }

  /** The admin's view of the goblin's spending this month: the total against the cap, and each account's share. */
  private async handleGoblinUsage(req: Request): Promise<Response> {
    if (!(await this.isAdmin(req))) return json({ error: 'Unauthorized' }, 401)
    const month = new Date().toISOString().slice(0, 7)
    const capUsd = Number(this.env.GOBLIN_MONTHLY_CAP_USD)
    const capMicro = Number.isFinite(capUsd) && capUsd > 0 ? Math.round(capUsd * 1_000_000) : MONTHLY_CAP_MICRO
    const rows = await this.ctx.storage.list<GoblinUserMonth>({ prefix: `goblin-user-month:${month}:` })
    const users = [...rows.values()].sort((a, b) => b.micro - a.micro)
    return json({ month, spentMicro: (await this.ctx.storage.get<number>(`goblin-month:${month}`)) ?? 0, capMicro, dailyAsks: DAILY_ASKS, users })
  }

  private async handleListFriends(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)

    const friendIds = (await this.ctx.storage.get<string[]>(`friends:${account.id}`)) ?? []
    const friends = await Promise.all(
      friendIds.map(async (id) => {
        const friend = await this.ctx.storage.get<StoredAccount>(`user:${id}`)
        return friend ? { userId: friend.id, username: friend.username, avatar: friend.avatar } : null
      })
    )

    const requests = (await this.ctx.storage.get<FriendRequests>(`friendReq:${account.id}`)) ?? {
      incoming: [],
      outgoing: []
    }
    const incoming = await Promise.all(
      requests.incoming.map(async (id) => {
        const requester = await this.ctx.storage.get<StoredAccount>(`user:${id}`)
        return requester ? { userId: requester.id, username: requester.username, avatar: requester.avatar } : null
      })
    )

    return json({
      friends: friends.filter((f): f is { userId: string; username: string; avatar: string | undefined } => f !== null),
      incomingRequests: incoming.filter((f): f is { userId: string; username: string; avatar: string | undefined } => f !== null)
    })
  }

  private async handleSendRequest(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)

    const body = (await req.json().catch(() => null)) as { username?: string } | null
    if (!body?.username) return badRequest('username is required')
    const targetUsername = normalizeUsername(body.username)
    if (targetUsername === account.username) return badRequest("You can't friend yourself")

    const targetId = await this.ctx.storage.get<string>(`username:${targetUsername}`)
    if (!targetId) return badRequest('No account with that username')

    const existingFriends = (await this.ctx.storage.get<string[]>(`friends:${account.id}`)) ?? []
    if (existingFriends.includes(targetId)) return badRequest('Already friends')

    const myRequests: FriendRequests = (await this.ctx.storage.get(`friendReq:${account.id}`)) ?? {
      incoming: [],
      outgoing: []
    }
    const theirRequests: FriendRequests = (await this.ctx.storage.get(`friendReq:${targetId}`)) ?? {
      incoming: [],
      outgoing: []
    }

    if (myRequests.outgoing.includes(targetId)) return badRequest('Request already sent')

    // If they already sent us a request, accept it instead of creating a mirror request —
    // the client needs to know this happened (status: 'accepted') rather than assuming a
    // request is still pending, since no separate accept step is coming.
    if (myRequests.incoming.includes(targetId)) {
      const response = await this.acceptFriendship(account.id, targetId, 'accepted')
      await this.pushNotification(targetId, 'friend-accepted', account.id)
      return response
    }

    myRequests.outgoing.push(targetId)
    theirRequests.incoming.push(account.id)
    await this.ctx.storage.put(`friendReq:${account.id}`, myRequests)
    await this.ctx.storage.put(`friendReq:${targetId}`, theirRequests)
    await this.pushNotification(targetId, 'friend-request', account.id)

    return json({ ok: true, status: 'requested' })
  }

  private async handleRespondRequest(req: Request, accept: boolean): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)

    const body = (await req.json().catch(() => null)) as { userId?: string } | null
    if (!body?.userId) return badRequest('userId is required')

    const myRequests: FriendRequests = (await this.ctx.storage.get(`friendReq:${account.id}`)) ?? {
      incoming: [],
      outgoing: []
    }
    if (!myRequests.incoming.includes(body.userId)) return badRequest('No such pending request')

    myRequests.incoming = myRequests.incoming.filter((id) => id !== body.userId)
    await this.ctx.storage.put(`friendReq:${account.id}`, myRequests)

    const theirRequests: FriendRequests = (await this.ctx.storage.get(`friendReq:${body.userId}`)) ?? {
      incoming: [],
      outgoing: []
    }
    theirRequests.outgoing = theirRequests.outgoing.filter((id) => id !== account.id)
    await this.ctx.storage.put(`friendReq:${body.userId}`, theirRequests)

    if (accept) {
      const response = await this.acceptFriendship(account.id, body.userId, 'accepted')
      await this.pushNotification(body.userId, 'friend-accepted', account.id)
      return response
    }
    await this.pushFriendGraphChanged(body.userId)
    return json({ ok: true, status: 'declined' })
  }

  private async acceptFriendship(aId: string, bId: string, status: 'accepted'): Promise<Response> {
    const aFriends = (await this.ctx.storage.get<string[]>(`friends:${aId}`)) ?? []
    const bFriends = (await this.ctx.storage.get<string[]>(`friends:${bId}`)) ?? []
    if (!aFriends.includes(bId)) aFriends.push(bId)
    if (!bFriends.includes(aId)) bFriends.push(aId)
    await this.ctx.storage.put(`friends:${aId}`, aFriends)
    await this.ctx.storage.put(`friends:${bId}`, bFriends)
    return json({ ok: true, status })
  }

  private async handleRemoveFriend(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)

    const body = (await req.json().catch(() => null)) as { userId?: string } | null
    if (!body?.userId) return badRequest('userId is required')

    const myFriends = ((await this.ctx.storage.get<string[]>(`friends:${account.id}`)) ?? []).filter(
      (id) => id !== body.userId
    )
    const theirFriends = ((await this.ctx.storage.get<string[]>(`friends:${body.userId}`)) ?? []).filter(
      (id) => id !== account.id
    )
    await this.ctx.storage.put(`friends:${account.id}`, myFriends)
    await this.ctx.storage.put(`friends:${body.userId}`, theirFriends)
    // The remover's own client refreshes itself locally after this call resolves —
    // only the other side needs a push, or their friends list silently disagrees
    // with reality until something else happens to trigger a refetch.
    await this.pushFriendGraphChanged(body.userId)

    return json({ ok: true })
  }

  private async handleListNotifications(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const notifications = (await this.ctx.storage.get<Notification[]>(`notifications:${account.id}`)) ?? []
    return json(notifications)
  }

  private async handleMarkNotificationRead(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const body = (await req.json().catch(() => null)) as { id?: string } | null
    if (!body?.id) return badRequest('id is required')

    const notifications = (await this.ctx.storage.get<Notification[]>(`notifications:${account.id}`)) ?? []
    const next = notifications.map((n) => (n.id === body.id ? { ...n, read: true } : n))
    await this.ctx.storage.put(`notifications:${account.id}`, next)
    return json({ ok: true })
  }

  /** Every account on the relay, for the admin screen — no passwordHash, just enough to identify and act on a row (username, friend count, pending request counts). */
  private async handleAdminListAccounts(req: Request): Promise<Response> {
    if (!(await this.isAdmin(req))) return json({ error: 'Unauthorized' }, 401)

    const accounts = await this.ctx.storage.list<StoredAccount>({ prefix: 'user:' })
    const rows = await Promise.all(
      [...accounts.values()].map(async (account) => {
        const friends = (await this.ctx.storage.get<string[]>(`friends:${account.id}`)) ?? []
        const requests = (await this.ctx.storage.get<FriendRequests>(`friendReq:${account.id}`)) ?? {
          incoming: [],
          outgoing: []
        }
        return {
          userId: account.id,
          username: account.username,
          friendCount: friends.length,
          incomingRequestCount: requests.incoming.length,
          outgoingRequestCount: requests.outgoing.length
        }
      })
    )
    rows.sort((a, b) => a.username.localeCompare(b.username))
    return json(rows)
  }

  /** Deletes an account entirely and cleans up every reference to it — the other side of each friendship, both directions of any pending request, and its own notifications/friend graph. Irreversible; there's no confirmation step here, the client is expected to have already gotten one from the admin. */
  private async handleAdminRemoveAccount(req: Request): Promise<Response> {
    if (!(await this.isAdmin(req))) return json({ error: 'Unauthorized' }, 401)
    const body = (await req.json().catch(() => null)) as { userId?: string } | null
    if (!body?.userId) return badRequest('userId is required')

    const account = await this.ctx.storage.get<StoredAccount>(`user:${body.userId}`)
    if (!account) return badRequest('No such account')

    const friends = (await this.ctx.storage.get<string[]>(`friends:${account.id}`)) ?? []
    for (const friendId of friends) {
      const theirFriends = (await this.ctx.storage.get<string[]>(`friends:${friendId}`)) ?? []
      await this.ctx.storage.put(
        `friends:${friendId}`,
        theirFriends.filter((id) => id !== account.id)
      )
    }

    const requests = (await this.ctx.storage.get<FriendRequests>(`friendReq:${account.id}`)) ?? {
      incoming: [],
      outgoing: []
    }
    for (const otherId of [...requests.incoming, ...requests.outgoing]) {
      const theirRequests = (await this.ctx.storage.get<FriendRequests>(`friendReq:${otherId}`)) ?? {
        incoming: [],
        outgoing: []
      }
      await this.ctx.storage.put(`friendReq:${otherId}`, {
        incoming: theirRequests.incoming.filter((id) => id !== account.id),
        outgoing: theirRequests.outgoing.filter((id) => id !== account.id)
      })
    }

    const campaignSnapshots = await this.ctx.storage.list({ prefix: `campaign:${account.id}:` })
    await this.removeCampaignExtras(account.id, [...campaignSnapshots.keys()].map((k) => k.slice(`campaign:${account.id}:`.length)))

    await this.ctx.storage.delete([
      `user:${account.id}`,
      `username:${account.username}`,
      `friends:${account.id}`,
      `friendReq:${account.id}`,
      `notifications:${account.id}`,
      `whisperPeers:${account.id}`,
      `prefs:${account.id}`,
      ...campaignSnapshots.keys()
    ])

    return json({ ok: true })
  }

  /** Renames an account and/or resets its password on the admin's say-so — never reads or returns the password itself, only ever hashes a new one going in. Renaming updates the `username:*` reverse-lookup key (used by login/register to find an account by name) so the account stays reachable under its new name; the old key is freed for reuse. */
  private async handleAdminUpdateAccount(req: Request): Promise<Response> {
    if (!(await this.isAdmin(req))) return json({ error: 'Unauthorized' }, 401)
    const body = (await req.json().catch(() => null)) as
      | { userId?: string; username?: string; newPassword?: string }
      | null
    if (!body?.userId) return badRequest('userId is required')

    const account = await this.ctx.storage.get<StoredAccount>(`user:${body.userId}`)
    if (!account) return badRequest('No such account')

    let username = account.username
    if (typeof body.username === 'string' && body.username.trim().length > 0) {
      const nextUsername = normalizeUsername(body.username)
      if (nextUsername.length < 3) return badRequest('username must be at least 3 characters')
      if (nextUsername !== account.username) {
        const existingId = await this.ctx.storage.get<string>(`username:${nextUsername}`)
        if (existingId && existingId !== account.id) return badRequest('username is already taken')
      }
      username = nextUsername
    }

    let passwordHash = account.passwordHash
    if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
      if (body.newPassword.length < 8) return badRequest('password must be at least 8 characters')
      passwordHash = await hashPassword(body.newPassword)
    }

    const updated: StoredAccount = { ...account, username, passwordHash }
    await this.ctx.storage.put(`user:${account.id}`, updated)
    if (username !== account.username) {
      await this.ctx.storage.delete(`username:${account.username}`)
      await this.ctx.storage.put(`username:${username}`, account.id)
    }

    return json({ ok: true, username })
  }

  /** Friend DMs require an actual friendship; a whisper only requires naming a campaign (campaignId/campaignName), since a DM and player don't need to be relay friends to whisper — campaign membership itself is verified locally by the DM's own campaignService, not here. */
  private async handleSendMessage(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)

    const body = (await req.json().catch(() => null)) as
      | { toUserId?: string; kind?: string; campaignId?: string; campaignName?: string; body?: string }
      | null
    if (!body?.toUserId || !body.body?.trim()) return badRequest('toUserId and body are required')
    if (body.kind !== 'friend' && body.kind !== 'whisper') return badRequest('invalid kind')
    if (body.body.length > MAX_MESSAGE_BODY_LENGTH) return badRequest('That message is too long.')
    if (body.toUserId === account.id) return badRequest("You can't message yourself")
    if (body.kind === 'whisper' && (!body.campaignId || !body.campaignName)) {
      return badRequest('campaignId and campaignName are required for a whisper')
    }

    const target = await this.ctx.storage.get<StoredAccount>(`user:${body.toUserId}`)
    if (!target) return badRequest('No such account')

    if (body.kind === 'friend') {
      const myFriends = (await this.ctx.storage.get<string[]>(`friends:${account.id}`)) ?? []
      if (!myFriends.includes(body.toUserId)) return badRequest('You can only message a friend this way')
    }

    const message: StoredMessage = {
      id: crypto.randomUUID(),
      kind: body.kind,
      senderUserId: account.id,
      senderUsername: account.username,
      recipientUserId: body.toUserId,
      campaignId: body.campaignId,
      campaignName: body.campaignName,
      body: body.body.trim(),
      createdAt: new Date().toISOString()
    }

    const key = `messages:${pairKey(account.id, body.toUserId)}`
    const existing = (await this.ctx.storage.get<StoredMessage[]>(key)) ?? []
    await this.ctx.storage.put(key, [...existing, message].slice(-MAX_MESSAGES_PER_PAIR))

    if (body.kind === 'whisper') {
      await this.addWhisperPeer(account.id, body.toUserId)
      await this.addWhisperPeer(body.toUserId, account.id)
    }

    await this.pushLive(body.toUserId, { type: 'message', message })
    await this.pushNotification(body.toUserId, 'message', account.id, undefined, body.kind, undefined, message.body)

    return json(message)
  }

  /** Marks every unread 'message' notification from one sender/kind as read in one call — used when the recipient opens (or is actively viewing) that thread, rather than requiring the client to fetch the list and mark each id individually. */
  private async handleMarkMessagesRead(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const body = (await req.json().catch(() => null)) as { fromUserId?: string; kind?: string } | null
    if (!body?.fromUserId || (body.kind !== 'friend' && body.kind !== 'whisper')) {
      return badRequest('fromUserId and a valid kind are required')
    }

    const notifications = (await this.ctx.storage.get<Notification[]>(`notifications:${account.id}`)) ?? []
    const next = notifications.map((n) =>
      n.kind === 'message' && n.fromUserId === body.fromUserId && n.messageKind === body.kind ? { ...n, read: true } : n
    )
    await this.ctx.storage.put(`notifications:${account.id}`, next)
    return json({ ok: true })
  }

  private async addWhisperPeer(userId: string, peerId: string): Promise<void> {
    const key = `whisperPeers:${userId}`
    const existing = (await this.ctx.storage.get<string[]>(key)) ?? []
    if (!existing.includes(peerId)) await this.ctx.storage.put(key, [...existing, peerId])
  }

  private async handleListMessages(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)

    const url = new URL(req.url)
    const withUserId = url.searchParams.get('withUserId')
    const kind = url.searchParams.get('kind')
    if (!withUserId || (kind !== 'friend' && kind !== 'whisper')) {
      return badRequest('withUserId and a valid kind are required')
    }

    const all = (await this.ctx.storage.get<StoredMessage[]>(`messages:${pairKey(account.id, withUserId)}`)) ?? []
    return json(all.filter((m) => m.kind === kind))
  }

  /**
   * One row per account you've ever whispered with (any campaign), tagged
   * with whichever campaign the *most recent* whisper in that thread came
   * from — a thread can legitimately span several campaigns over time, but
   * the summary list only needs "what to show right now," not the full
   * history (handleListMessages covers that once a thread's opened).
   */
  private async handleListWhisperThreads(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)

    const peerIds = (await this.ctx.storage.get<string[]>(`whisperPeers:${account.id}`)) ?? []
    const threads = await Promise.all(
      peerIds.map(async (peerId) => {
        const peer = await this.ctx.storage.get<StoredAccount>(`user:${peerId}`)
        if (!peer) return null
        const all = (await this.ctx.storage.get<StoredMessage[]>(`messages:${pairKey(account.id, peerId)}`)) ?? []
        const whispers = all.filter((m) => m.kind === 'whisper')
        const last = whispers[whispers.length - 1]
        if (!last) return null
        return {
          userId: peer.id,
          username: peer.username,
          lastMessageBody: last.body,
          lastCampaignId: last.campaignId ?? null,
          lastCampaignName: last.campaignName ?? null,
          lastAt: last.createdAt
        }
      })
    )
    const valid = threads.filter((t): t is NonNullable<typeof t> => t !== null)
    valid.sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1))
    return json(valid)
  }

  // --- The session planner -------------------------------------------------
  // Plans live here (not in anyone's campaign) so friends can answer while the
  // organiser's app is closed. Storage: `busy:<userId>` (BusyBlock[]),
  // `plan:<id>` (SessionPlan), `plans:<userId>` (ids of the plans they're in).

  private async planIds(userId: string): Promise<string[]> {
    return (await this.ctx.storage.get<string[]>(`plans:${userId}`)) ?? []
  }

  private async setPlanIndex(userId: string, planId: string, inIt: boolean): Promise<void> {
    const ids = await this.planIds(userId)
    const next = inIt ? (ids.includes(planId) ? ids : [...ids, planId]) : ids.filter((id) => id !== planId)
    if (next !== ids) await this.ctx.storage.put(`plans:${userId}`, next)
  }

  /** A plan with everyone in it (organiser first): names, pictures and busy times (no titles). */
  private async planView(plan: SessionPlan): Promise<PlanView> {
    const members = await Promise.all(
      [plan.ownerId, ...plan.memberIds].map(async (id) => {
        const account = await this.ctx.storage.get<StoredAccount>(`user:${id}`)
        return {
          userId: id,
          username: account?.username ?? 'Unknown',
          ...(account?.avatar ? { avatar: account.avatar } : {}),
          busy: busyTimesOnly((await this.ctx.storage.get<BusyBlock[]>(`busy:${id}`)) ?? [])
        }
      })
    )
    return { ...plan, members }
  }

  /** Everything the planner box shows: your busy times and every plan you're in. */
  private async handleGetPlanner(req: Request): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const plans: PlanView[] = []
    for (const id of await this.planIds(account.id)) {
      const plan = await this.ctx.storage.get<SessionPlan>(`plan:${id}`)
      if (plan && (plan.ownerId === account.id || plan.memberIds.includes(account.id))) plans.push(await this.planView(plan))
    }
    plans.sort((a, b) => (a.booked?.start ?? a.proposals[0]?.start ?? '9').localeCompare(b.booked?.start ?? b.proposals[0]?.start ?? '9'))
    const friendIds = (await this.ctx.storage.get<string[]>(`friends:${account.id}`)) ?? []
    const friendsBusy = Object.fromEntries(await Promise.all(friendIds.map(async (id) => [id, busyTimesOnly((await this.ctx.storage.get<BusyBlock[]>(`busy:${id}`)) ?? [])] as const)))
    return json({ myBusy: (await this.ctx.storage.get<BusyBlock[]>(`busy:${account.id}`)) ?? [], friendsBusy, plans })
  }

  /** Tells everyone in a plan (but whoever did it) to re-fetch the planner. */
  private async pushPlanChanged(plan: SessionPlan, exceptId: string): Promise<void> {
    await Promise.all([plan.ownerId, ...plan.memberIds].filter((id) => id !== exceptId).map((id) => this.pushLive(id, { type: 'planner-changed' })))
  }

  /** `at` is the time the ping is about (a new or suggested one); a booked plan's booking otherwise. */
  private async pingPlan(userIds: string[], kind: PlanNotificationKind, fromUserId: string, plan: SessionPlan, at?: string): Promise<void> {
    const when = at ?? plan.booked?.start
    const extra = { planId: plan.id, planTitle: plan.title, ...(when ? { at: when } : {}) }
    await Promise.all(userIds.filter((id) => id !== fromUserId).map((id) => this.pushNotification(id, kind, fromUserId, undefined, undefined, extra)))
  }

  private async handlePlanner(req: Request, action: string): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>

    if (action === 'availability') {
      await this.ctx.storage.put(`busy:${account.id}`, readBusy(body.busy))
      // Your friends and everyone planning with you see your busy times change.
      const tell = new Set((await this.ctx.storage.get<string[]>(`friends:${account.id}`)) ?? [])
      for (const id of await this.planIds(account.id)) {
        const plan = await this.ctx.storage.get<SessionPlan>(`plan:${id}`)
        if (plan) for (const uid of [plan.ownerId, ...plan.memberIds]) tell.add(uid)
      }
      tell.delete(account.id)
      await Promise.all([...tell].map((id) => this.pushLive(id, { type: 'planner-changed' })))
      return json({ ok: true })
    }

    const planId = typeof body.planId === 'string' ? body.planId : typeof (body.plan as { id?: unknown })?.id === 'string' ? (body.plan as { id: string }).id : ''
    const before = planId ? ((await this.ctx.storage.get<SessionPlan>(`plan:${planId}`)) ?? null) : null
    // Anyone asked can answer, suggest a time, or take back one they suggested; the rest is the organiser's.
    if (before && action !== 'vote' && action !== 'suggest' && action !== 'unsuggest' && before.ownerId !== account.id) return json({ error: 'Only the organiser can change this plan.' }, 403)

    if (action === 'save') {
      const friendIds = (await this.ctx.storage.get<string[]>(`friends:${account.id}`)) ?? []
      const read = readPlan(body.plan, account.id, friendIds, before, new Date().toISOString())
      if ('error' in read) return badRequest(read.error)
      const plan = { ...read.plan, id: read.plan.id || crypto.randomUUID() }
      await this.ctx.storage.put(`plan:${plan.id}`, plan)
      const removed = before?.memberIds.filter((id) => !plan.memberIds.includes(id)) ?? []
      for (const id of [plan.ownerId, ...plan.memberIds]) await this.setPlanIndex(id, plan.id, true)
      for (const id of removed) {
        await this.setPlanIndex(id, plan.id, false)
        await this.pushLive(id, { type: 'planner-changed' })
      }
      const { invited, newTimes } = whoToPing(before, plan)
      // The first time asked about, or the first new one, so the push can say when.
      const firstNew = plan.proposals.find((p) => !before?.proposals.some((x) => x.id === p.id))?.start
      await this.pingPlan(invited, 'plan-invite', account.id, plan, plan.proposals[0]?.start)
      await this.pingPlan(newTimes, 'plan-times', account.id, plan, firstNew)
      // A booked time that moved, or went with its proposal.
      const stillAsked = plan.memberIds.filter((id) => !invited.includes(id))
      if (before?.booked && plan.booked && plan.booked.start !== before.booked.start) await this.pingPlan(stillAsked, 'plan-booked', account.id, plan)
      if (before?.booked && !plan.booked) await this.pingPlan(stillAsked, 'plan-cancelled', account.id, plan)
      await this.pushPlanChanged(plan, account.id)
      return json(await this.planView(plan))
    }

    if (!before) return badRequest('No such plan')

    if (action === 'vote') {
      const plan = withVote(before, account.id, String(body.proposalId ?? ''), body.answer ?? null)
      if (!plan) return badRequest('You can’t answer that.')
      await this.ctx.storage.put(`plan:${plan.id}`, plan)
      await this.pushPlanChanged(plan, account.id)
      return json(await this.planView(plan))
    }

    if (action === 'suggest') {
      const plan = withSuggestion(before, account.id, crypto.randomUUID(), body.start, body.minutes, new Date().toISOString())
      if (!plan) return badRequest('You can’t suggest that time.')
      await this.ctx.storage.put(`plan:${plan.id}`, plan)
      const suggested = plan.proposals.find((p) => !before.proposals.some((x) => x.id === p.id))?.start
      await this.pingPlan([plan.ownerId, ...plan.memberIds], 'plan-times', account.id, plan, suggested)
      await this.pushPlanChanged(plan, account.id)
      return json(await this.planView(plan))
    }

    if (action === 'unsuggest') {
      const plan = withoutSuggestion(before, account.id, String(body.proposalId ?? ''), new Date().toISOString())
      if (!plan) return badRequest('You can’t take that time off.')
      await this.ctx.storage.put(`plan:${plan.id}`, plan)
      await this.pushPlanChanged(plan, account.id)
      return json(await this.planView(plan))
    }

    if (action === 'book') {
      // A proposal's id books it; null calls the booking off.
      const proposal = body.proposalId === null ? null : before.proposals.find((p) => p.id === body.proposalId)
      if (proposal === undefined) return badRequest('No such time')
      const plan: SessionPlan = { ...before, updatedAt: new Date().toISOString() }
      if (proposal) plan.booked = { proposalId: proposal.id, start: proposal.start, minutes: proposal.minutes }
      else delete plan.booked
      await this.ctx.storage.put(`plan:${plan.id}`, plan)
      if (proposal) await this.pingPlan(plan.memberIds, 'plan-booked', account.id, plan)
      else if (before.booked) await this.pingPlan(plan.memberIds, 'plan-cancelled', account.id, before)
      await this.pushPlanChanged(plan, account.id)
      return json(await this.planView(plan))
    }

    if (action === 'delete') {
      await this.ctx.storage.delete(`plan:${before.id}`)
      for (const id of [before.ownerId, ...before.memberIds]) await this.setPlanIndex(id, before.id, false)
      if (before.booked && Date.parse(before.booked.start) > Date.now()) await this.pingPlan(before.memberIds, 'plan-cancelled', account.id, before)
      await this.pushPlanChanged(before, account.id)
      return json({ ok: true })
    }

    return json({ error: 'Not found' }, 404)
  }

  /** Called by other rooms (e.g. session.ts on invite) that want to notify a user but don't own account data themselves; only with the relay secret (see onRequest). */
  private async handleInternalNotify(req: Request): Promise<Response> {
    const body = (await req.json().catch(() => null)) as
      | { userId?: string; kind?: string; fromUserId?: string; sessionId?: string }
      | null
    if (!body?.userId || !body.fromUserId) return badRequest('userId and fromUserId are required')
    if (body.kind !== 'friend-request' && body.kind !== 'session-invite') return badRequest('invalid kind')

    await this.pushNotification(body.userId, body.kind, body.fromUserId, body.sessionId)
    return json({ ok: true })
  }

  /** A table event from session.ts (the DM's app asked it): chat, a quest, a reward, a handout. A push to each phone and nothing else (the desktop has it already). */
  private async handleInternalTablePush(req: Request): Promise<Response> {
    const body = (await req.json().catch(() => null)) as { userIds?: unknown; fromUserId?: string; kind?: string; campaignId?: string; campaignName?: string; title?: string; text?: string } | null
    if (!body || !Array.isArray(body.userIds) || typeof body.fromUserId !== 'string' || !TABLE_KINDS.includes(body.kind as TableKind)) return badRequest('userIds, fromUserId and kind are required')
    const from = await this.ctx.storage.get<StoredAccount>(`user:${body.fromUserId}`)
    const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)
    const message = tablePush({ kind: body.kind as TableKind, fromUsername: from?.username ?? 'Someone', campaignId: str(body.campaignId, 64), campaignName: str(body.campaignName, 80), title: str(body.title, 200), text: str(body.text, 1000) })
    const ids = [...new Set(body.userIds.filter((id): id is string => typeof id === 'string' && id !== body.fromUserId))].slice(0, 50)
    await Promise.all(ids.map((id) => this.pushToDevices(id, () => message)))
    return json({ ok: true })
  }


  /** Stores the notification (capped, most-recent-first) and forwards it live over the presence socket if the target is currently online — offline users just see it next time they fetch the list. */
  private async pushNotification(
    userId: string,
    kind: NotificationKind,
    fromUserId: string,
    sessionId?: string,
    messageKind?: MessageKind,
    plan?: { planId: string; planTitle: string; at?: string },
    /** A message's words, for the push alone: the stored notification never keeps them. */
    preview?: string
  ): Promise<void> {
    const fromAccount = await this.ctx.storage.get<StoredAccount>(`user:${fromUserId}`)
    const notification: Notification = {
      id: crypto.randomUUID(),
      kind,
      fromUserId,
      fromUsername: fromAccount?.username ?? 'Unknown',
      sessionId,
      messageKind,
      ...plan,
      createdAt: new Date().toISOString(),
      read: false
    }

    let existing = (await this.ctx.storage.get<Notification[]>(`notifications:${userId}`)) ?? []
    // A burst of messages from the same person/thread bumps one notification
    // to the top instead of piling up a fresh entry per message — otherwise
    // an active conversation would flood the list (and the 50-item cap)
    // almost immediately.
    if (kind === 'message') {
      existing = existing.filter((n) => !(n.kind === 'message' && n.fromUserId === fromUserId && n.messageKind === messageKind))
    }
    // The planner too: one ping per plan, the latest news.
    if (plan) existing = existing.filter((n) => n.planId !== plan.planId)
    await this.ctx.storage.put(`notifications:${userId}`, [notification, ...existing].slice(0, MAX_NOTIFICATIONS_PER_USER))

    await this.pushLive(userId, { type: 'notification', notification })
    // And to their phone (or any browser they turned notifications on in). Awaited, not left for after the reply:
    // work after it can be cut short, and its log lines don't reach `wrangler tail`.
    await this.pushToDevices(userId, (tz) => notificationPush({ ...notification, preview }, tz))
  }

  // --- Web Push --------------------------------------------------------------
  // The browsers someone turned notifications on in (the phone viewer), at
  // `push:<userId>`: their push subscriptions, newest first.

  private vapid(): VapidKeys | null {
    if (!this.env.VAPID_PUBLIC_KEY || !this.env.VAPID_PRIVATE_JWK) return null
    try {
      return { publicKey: this.env.VAPID_PUBLIC_KEY, privateJwk: JSON.parse(this.env.VAPID_PRIVATE_JWK) as JsonWebKey }
    } catch {
      return null
    }
  }

  /** Sends a push to every browser the user turned push on in (each in its own time zone), forgetting any the push service says are gone. */
  private async pushToDevices(userId: string, make: (tz?: string) => PushMessage): Promise<void> {
    const keys = this.vapid()
    if (!keys) return
    const targets = (await this.ctx.storage.get<PushTarget[]>(`push:${userId}`)) ?? []
    if (!targets.length) return console.log('push: no devices', userId)
    const results = await Promise.all(targets.map((t) => sendPush(t, make(t.tz), keys, 'https://relay.notegoblin.uk')))
    console.log('push:', userId, results.join(','), targets.map((t) => new URL(t.endpoint).hostname).join(','))
    if (results.includes('gone')) {
      const still = (await this.ctx.storage.get<PushTarget[]>(`push:${userId}`)) ?? []
      const gone = new Set(targets.filter((_, i) => results[i] === 'gone').map((t) => t.endpoint))
      await this.ctx.storage.put(`push:${userId}`, still.filter((t) => !gone.has(t.endpoint)))
    }
  }

  /** Turning push on (`subscribe`, with the browser's subscription) or off (`unsubscribe`, with its endpoint) for this browser. */
  private async handlePushSubscription(req: Request, action: string): Promise<Response> {
    const account = await this.authenticate(req)
    if (!account) return json({ error: 'Unauthorized' }, 401)
    const body = ((await req.json().catch(() => null)) ?? {}) as { subscription?: unknown; endpoint?: unknown; tz?: unknown }
    const key = `push:${account.id}`
    const now = (await this.ctx.storage.get<PushTarget[]>(key)) ?? []
    if (action === 'subscribe') {
      if (!this.vapid()) return json({ error: 'Notifications aren’t set up on this relay yet.' }, 503)
      const target = readPushTarget(body.subscription, body.tz)
      if (!target) return badRequest('That isn’t a push subscription this relay can send to.')
      // Newest first, one per browser, and a handful at most.
      await this.ctx.storage.put(key, [target, ...now.filter((t) => t.endpoint !== target.endpoint)].slice(0, MAX_PUSH_TARGETS))
      console.log('push: subscribed', account.id, new URL(target.endpoint).hostname)
      return json({ ok: true })
    }
    if (action === 'unsubscribe') {
      await this.ctx.storage.put(key, now.filter((t) => t.endpoint !== body.endpoint))
      return json({ ok: true })
    }
    return json({ error: 'Not found' }, 404)
  }

  /** For friend-graph changes that don't warrant a persisted/bell notification (someone removed or declined you) — just nudges the other side's client to re-fetch its friends list if they're online. Silently a no-op if they're not. */
  private async pushFriendGraphChanged(userId: string): Promise<void> {
    await this.pushLive(userId, { type: 'friend-graph-changed' })
  }

  /** Forwards an arbitrary payload to a user's live presence connection(s), if any are open — offline users just miss it, which is fine for anything also covered by a stored fetch (notifications) or that's purely a "go re-fetch" nudge (friend-graph-changed). */
  private async pushLive(userId: string, payload: unknown): Promise<void> {
    try {
      const presence = await getServerByName(this.env.Presence, 'lobby')
      const res = await presence.fetch('https://internal/push', {
        method: 'POST',
        headers: { 'content-type': 'application/json', [INTERNAL_HEADER]: this.secret() },
        body: JSON.stringify({ userId, payload })
      })
      if (!res.ok) console.error('pushLive: presence push failed', res.status, await res.text().catch(() => ''))
    } catch (err) {
      console.error('pushLive: presence push threw', err)
    }
  }
}
