import type { AdminAccountSummary, FriendRequest, GoblinAsk, GoblinReply, GoblinUsage, RelayMessage, RelayNotification, WhisperThread } from '@shared/relay'
import type { CloudCharacter } from '@shared/cloudCharacter'
import type { CloudPack, CloudPackEntry } from '@shared/cloudPacks'
import type { PlannerState } from '@shared/planner'
import { RELAY_URL, RELAY_DIRECTORY_PATH } from './relayConfig'

/** {userId, username} only — the directory doesn't know who's online, that's presence.ts's job. Callers merge in online status separately (see registerIpc.ts). */
export type DirectoryFriend = FriendRequest

type ClientResult<T> = { ok: true; data: T } | { ok: false; error: string }

async function call<T>(
  path: string,
  method: 'GET' | 'POST',
  token?: string,
  body?: unknown
): Promise<ClientResult<T>> {
  try {
    const res = await fetch(`${RELAY_URL}${RELAY_DIRECTORY_PATH}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    })
    const parsed = (await res.json().catch(() => null)) as (T & { error?: string }) | null
    if (!res.ok) return { ok: false, error: parsed?.error ?? `Relay request failed (${res.status}).` }
    return { ok: true, data: parsed as T }
  } catch {
    return { ok: false, error: 'Relay unavailable.' }
  }
}

export interface RelayAuthResponse {
  userId: string
  username: string
  token: string
}

export function register(username: string, password: string): Promise<ClientResult<RelayAuthResponse>> {
  return call('/register', 'POST', undefined, { username, password })
}

export function login(username: string, password: string): Promise<ClientResult<RelayAuthResponse>> {
  return call('/login', 'POST', undefined, { username, password })
}

export function changePassword(token: string, newPassword: string): Promise<ClientResult<{ ok: true }>> {
  return call('/change-password', 'POST', token, { newPassword })
}

/** Opaque JSON blob (theme/font choices) the relay stores but never interprets, keyed to the account so it follows the user to a new device. */
export function getPrefs(token: string): Promise<ClientResult<{ prefs: unknown }>> {
  return call('/prefs', 'GET', token)
}

export function setPrefs(token: string, prefs: unknown): Promise<ClientResult<{ ok: true }>> {
  return call('/prefs', 'POST', token, { prefs })
}

export function getMe(token: string): Promise<ClientResult<{ userId: string; username: string; avatar?: string }>> {
  return call('/me', 'GET', token)
}

/** A small data URL, or null to remove it. */
export function setAvatar(token: string, avatar: string | null): Promise<ClientResult<{ ok: true }>> {
  return call('/avatar', 'POST', token, { avatar })
}

export interface CampaignSnapshotSummary {
  campaignId: string
  name: string
  updatedAt: string
  /** Whether the synced copy carries the rest of the campaign (battle maps, quests...), not just notes and folders. */
  hasExtras?: boolean
}

export interface CampaignSnapshot {
  name: string
  updatedAt: string
  campaignJson: unknown
  notes: unknown[]
  folders: unknown[]
  /** See campaignService.ts's exportCampaignExtras. */
  extras?: unknown
}

/** Which campaigns this account has a synced copy of on the relay — lets a device discover a campaign it has no local copy of at all yet. */
export function listCampaignSnapshots(token: string): Promise<ClientResult<CampaignSnapshotSummary[]>> {
  return call('/campaigns', 'GET', token)
}

export function getCampaignSnapshot(token: string, campaignId: string): Promise<ClientResult<CampaignSnapshot>> {
  return call(`/campaigns/${encodeURIComponent(campaignId)}`, 'GET', token)
}

export function setCampaignSnapshot(
  token: string,
  campaignId: string,
  snapshot: CampaignSnapshot
): Promise<ClientResult<{ ok: true }>> {
  return call(`/campaigns/${encodeURIComponent(campaignId)}`, 'POST', token, snapshot)
}

export function removeCampaignSnapshot(token: string, campaignId: string): Promise<ClientResult<{ ok: true }>> {
  return call(`/campaigns-delete/${encodeURIComponent(campaignId)}`, 'POST', token, {})
}

/** A character sheet plus its derived numbers, for the read-only web viewer — see shared/cloudCharacter.ts. */
export function setCloudCharacter(token: string, character: CloudCharacter): Promise<ClientResult<{ ok: true }>> {
  return call(`/characters/${encodeURIComponent(character.id)}`, 'POST', token, character)
}

/** Your sheets kept in your account, newest first (no sheet bodies: get each with getCloudCharacter). */
export function listCloudCharacters(token: string): Promise<ClientResult<Array<{ id: string; name: string; updatedAt: string }>>> {
  return call('/characters', 'GET', token)
}

export function getCloudCharacter(token: string, characterId: string): Promise<ClientResult<CloudCharacter>> {
  return call(`/characters/${encodeURIComponent(characterId)}`, 'GET', token)
}

export function removeCloudCharacter(token: string, characterId: string): Promise<ClientResult<{ ok: true }>> {
  return call(`/characters-delete/${encodeURIComponent(characterId)}`, 'POST', token, {})
}

/** Your library packs kept in your account (see shared/cloudPacks.ts). */
export function listCloudPacks(token: string): Promise<ClientResult<CloudPackEntry[]>> {
  return call('/packs', 'GET', token)
}

export function getCloudPack(token: string, packId: string): Promise<ClientResult<CloudPack>> {
  return call(`/packs/${encodeURIComponent(packId)}`, 'GET', token)
}

export function setCloudPack(token: string, pack: CloudPack): Promise<ClientResult<{ ok: true }>> {
  return call(`/packs/${encodeURIComponent(pack.id)}`, 'POST', token, pack)
}

/** Leaves a marker, so your other devices remove it too. */
export function removeCloudPack(token: string, packId: string, updatedAt: string): Promise<ClientResult<{ ok: true }>> {
  return call(`/packs-delete/${encodeURIComponent(packId)}`, 'POST', token, { updatedAt })
}

export function getFriends(
  token: string
): Promise<ClientResult<{ friends: DirectoryFriend[]; incomingRequests: FriendRequest[] }>> {
  return call('/friends', 'GET', token)
}

/** status is 'requested' for a normal pending request, or 'accepted' if the other person had already sent you one — the server merges those instead of creating a duplicate, so the caller needs to know which happened to give accurate feedback. */
export function sendFriendRequest(
  token: string,
  username: string
): Promise<ClientResult<{ ok: true; status: 'requested' | 'accepted' }>> {
  return call('/request', 'POST', token, { username })
}

export function respondToRequest(
  token: string,
  userId: string,
  accept: boolean
): Promise<ClientResult<{ ok: true }>> {
  return call(accept ? '/accept' : '/decline', 'POST', token, { userId })
}

export function removeFriend(token: string, userId: string): Promise<ClientResult<{ ok: true }>> {
  return call('/remove', 'POST', token, { userId })
}

export function getNotifications(token: string): Promise<ClientResult<RelayNotification[]>> {
  return call('/notifications', 'GET', token)
}

/**
 * One ask of the goblin, its reply streamed: each piece goes to `onText` as it's written, and the whole reply (with
 * anything the goblin proposed) comes back at the end.
 */
export async function askGoblin(token: string, ask: GoblinAsk, onText: (text: string) => void): Promise<ClientResult<GoblinReply>> {
  try {
    const res = await fetch(`${RELAY_URL}${RELAY_DIRECTORY_PATH}/goblin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...ask, stream: true })
    })
    if (!res.ok || !res.body) {
      const parsed = (await res.json().catch(() => null)) as { error?: string } | null
      return { ok: false, error: parsed?.error ?? `Relay request failed (${res.status}).` }
    }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let reply = ''
    let end: GoblinReply | null = null
    let error: string | null = null
    const read = (line: string): void => {
      if (!line.trim()) return
      const event = JSON.parse(line) as { t: 'text'; text: string } | { t: 'done'; left: number | null; proposals?: GoblinReply['proposals'] } | { t: 'error'; error: string }
      if (event.t === 'text') {
        reply += event.text
        onText(event.text)
      } else if (event.t === 'done') end = { reply: reply.trim(), left: event.left, proposals: event.proposals ?? [] }
      else error = event.error
    }
    for (;;) {
      const { done, value } = await reader.read()
      if (value) buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      lines.forEach(read)
      if (done) break
    }
    read(buffer)
    if (error) return { ok: false, error }
    if (!end) return { ok: false, error: 'The goblin lost its train of thought. Try again?' }
    const finished: GoblinReply = end
    return { ok: true, data: { ...finished, reply: finished.reply || 'Goblin drafted this for you, boss. Have a look.' } }
  } catch {
    return { ok: false, error: 'Relay unavailable.' }
  }
}

export function goblinUsage(token: string): Promise<ClientResult<GoblinUsage>> {
  return call('/goblin-usage', 'GET', token)
}

export function markNotificationRead(token: string, id: string): Promise<ClientResult<{ ok: true }>> {
  return call('/notifications/read', 'POST', token, { id })
}

/** Same bearer token as every other authenticated call — the relay gates these to one specific username (ADMIN_USERNAME) server-side, see Directory.isAdmin. A non-admin token gets a normal 401. */
export function adminListAccounts(token: string): Promise<ClientResult<AdminAccountSummary[]>> {
  return call('/admin/accounts', 'GET', token)
}

export function adminRemoveAccount(token: string, userId: string): Promise<ClientResult<{ ok: true }>> {
  return call('/admin/accounts/remove', 'POST', token, { userId })
}

/** Renames an account and/or resets its password — never sends or receives the actual password value beyond `newPassword` going in one direction; the relay hashes it, this call's response never carries a password or its hash back. */
export function adminUpdateAccount(
  token: string,
  userId: string,
  input: { username?: string; newPassword?: string }
): Promise<ClientResult<{ ok: true; username: string }>> {
  return call('/admin/accounts/update', 'POST', token, { userId, ...input })
}

/** `kind: 'whisper'` requires campaignId/campaignName (see Directory.handleSendMessage) — a 'friend' message ignores both. */
export function sendMessage(
  token: string,
  input: { toUserId: string; kind: 'friend' | 'whisper'; campaignId?: string; campaignName?: string; body: string }
): Promise<ClientResult<RelayMessage>> {
  return call('/messages/send', 'POST', token, input)
}

export function listMessages(
  token: string,
  withUserId: string,
  kind: 'friend' | 'whisper'
): Promise<ClientResult<RelayMessage[]>> {
  return call(`/messages/list?withUserId=${encodeURIComponent(withUserId)}&kind=${kind}`, 'GET', token)
}

export function listWhisperThreads(token: string): Promise<ClientResult<WhisperThread[]>> {
  return call('/whisper-threads', 'GET', token)
}

/** Marks every unread 'message' notification from one sender/kind as read in one call — used when the recipient opens (or is actively viewing) that thread. */
export function markMessagesRead(
  token: string,
  fromUserId: string,
  kind: 'friend' | 'whisper'
): Promise<ClientResult<{ ok: true }>> {
  return call('/messages/mark-read', 'POST', token, { fromUserId, kind })
}

/** The session planner: your free hours and every plan you're in (see Directory.handleGetPlanner). */
export function getPlanner(token: string): Promise<ClientResult<PlannerState>> {
  return call('/planner', 'GET', token)
}

export type PlannerAction = 'availability' | 'save' | 'vote' | 'suggest' | 'unsuggest' | 'book' | 'delete'

/** One change to the planner — the relay checks who may do what (see Directory.handlePlanner). */
export function plannerAction(token: string, action: PlannerAction, body: unknown): Promise<ClientResult<unknown>> {
  return call(`/planner/${action}`, 'POST', token, body)
}
