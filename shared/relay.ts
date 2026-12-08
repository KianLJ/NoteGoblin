// Types shared between the Electron app and the relay project (relay/) for
// the friends menu — accounts, friend graph, and online presence. The relay
// itself is a separate deployable (see relay/), these types just describe
// the wire shapes both sides agree on.

export interface RelayAccount {
  userId: string
  username: string
}

export interface FriendSummary {
  userId: string
  username: string
  online: boolean
  /** Set once Milestone 2 lands — the session id a friend is currently hosting, if any. */
  hostingSessionId?: string
  /** Profile picture as a data URL, if they set one. */
  avatar?: string
}

export interface FriendRequest {
  userId: string
  username: string
  avatar?: string
}

export type RelayStatus = 'connected' | 'connecting' | 'unavailable'

/** One row in the admin account-management screen — see relay/src/directory.ts's /admin/accounts. */
export interface AdminAccountSummary {
  userId: string
  username: string
  friendCount: number
  incomingRequestCount: number
  outgoingRequestCount: number
}

export interface RelayNotification {
  id: string
  /** The plan-* kinds are the session planner's: asked to a plan, new times to answer, a time booked or moved, the booking called off. */
  kind: 'friend-request' | 'friend-accepted' | 'session-invite' | 'message' | 'plan-invite' | 'plan-times' | 'plan-booked' | 'plan-cancelled'
  fromUserId: string
  fromUsername: string
  sessionId?: string
  /** Only set for kind === 'message' — which conversation kind this is, for routing "open this thread" and for the Messages panel's unread tab/thread counters (see ChatPanel.tsx). */
  messageKind?: 'friend' | 'whisper'
  /** The planner's kinds: which plan, its name, and (booked) when it starts. */
  planId?: string
  planTitle?: string
  at?: string
  createdAt: string
  read: boolean
}

/**
 * A relay-persisted private message — 'friend' reaches any relay friend,
 * anytime, campaign-independent; 'whisper' is a DM<->one-player thread for
 * one specific campaign (campaignId/campaignName always set), and can span
 * every campaign two accounts have ever shared — see relay/src/directory.ts.
 */
export interface RelayMessage {
  id: string
  kind: 'friend' | 'whisper'
  senderUserId: string
  senderUsername: string
  recipientUserId: string
  campaignId?: string
  campaignName?: string
  body: string
  createdAt: string
}

/** One row per account you've ever whispered with, tagged with whichever campaign the most recent whisper in that thread came from — see relay/src/directory.ts's /whisper-threads. */
export interface WhisperThread {
  userId: string
  username: string
  lastMessageBody: string
  lastCampaignId: string | null
  lastCampaignName: string | null
  lastAt: string
}

/** One turn of a goblin assistant chat (relay/src/goblin.ts). */
export interface GoblinTurn {
  role: 'user' | 'assistant'
  text: string
}
/** One ask: the chat so far (ending on the DM's question), and what the app looked up for it. 'stuck' asks about the open note. */
export interface GoblinAsk {
  /** 'recap' (the DM's only) writes a "Previously…" from a session's notes; 'scan' reads one note and reports findings (as a report_findings proposal); 'npc' (the DM's only) drafts an NPC card from a line (as a draft_npc proposal). */
  mode: 'ask' | 'stuck' | 'recap' | 'scan' | 'npc'
  /** A player's goblin keeps monster secrets and only sees what the player's app shows them. */
  role: 'dm' | 'player'
  turns: GoblinTurn[]
  context: string
  /** Names this ask, so the pieces of its reply (relay.onGoblinText) can be told apart as they arrive. */
  id?: string
}
/** Something the goblin offers to do (a fight, a note, a quest, a reputation change) — nothing happens until the DM approves it. */
export interface GoblinProposal {
  tool: string
  /** As the model wrote it: the app checks it before using any of it. */
  input: unknown
}
/** The goblin's reply, and how many asks are left today (null: no daily limit, for the admin account). */
export interface GoblinReply {
  reply: string
  left: number | null
  proposals?: GoblinProposal[]
}
/** The admin's view of the goblin's spending this month, in millionths of a dollar. */
export interface GoblinUsage {
  month: string
  spentMicro: number
  capMicro: number
  dailyAsks: number
  users: Array<{ username: string; asks: number; micro: number }>
}
