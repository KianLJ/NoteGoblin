// Contract between the preload bridge and the renderer.
// Grows as features (campaigns, characters, etc.) land in later build steps.

import type { Ability, CharacterSheetData, SkillName } from './dnd5e'
import type { AdminAccountSummary, FriendRequest, FriendSummary, GoblinAsk, GoblinReply, GoblinUsage, RelayMessage, RelayNotification, RelayStatus, WhisperThread } from './relay'
import type { BusyBlock, PlanAnswer, PlannerState, PlanView, SessionPlan } from './planner'
import type { InitiativeState, PlayerVisibleInitiativeState, SheetFromFight } from './encounter'
import type { DiceRollLogEntry } from './dice'
import type { CalendarConfig } from './calendar'
import type { BoardActor, BoardChange, CampaignBoards } from './boards'
import type { CampaignVehicles } from './vehicles'
import type { CampaignQuests } from './quests'
import type { CampaignStash, StashChange } from './stash'
import type { SessionLog } from './sessionLog'
import type { CampaignReputation } from './reputation'
import type { CampaignMaps } from './worldMap'
import type { BattleLibrary, BattleMap, PlayerBattleMap } from './battleMap'
import type { ContentPack } from './content/schema'
import type { PackIssue } from './content/validate'
import type { SessionDeck, SessionScene, LiveSceneState } from './sessionDeck'
import type { CloudCharacter } from './cloudCharacter'

/**
 * A DM's "make this player roll" prompt — sent as a targeted push (see
 * sessionHost.ts's pushForceRoll), not a broadcast, and not itself a
 * dice roll: the player's client resolves `mode`/`ability`/`skill` against
 * their own character sheet (abilityModifier/savingThrowBonus/skillBonus,
 * shared/dnd5e.ts) to find the modifier and rolls locally, the same
 * performCheckRoll path any other check goes through — the DM never sees or
 * sets the numeric bonus, only what's being rolled and the target DC.
 */
export interface ForceRollRequest {
  id: string
  mode: 'ability-check' | 'saving-throw' | 'skill-check' | 'flat'
  ability?: Ability
  skill?: SkillName
  dc: number | null
  label: string
  fromDisplayName: string
}

export interface Identity {
  id: string
  displayName: string
}

/** One local test account, as shown in the account switcher. */
export interface IdentitySummary {
  id: string
  displayName: string
  /** Password saved (via safeStorage) so switching to it doesn't need re-entering it. */
  remembered: boolean
  /** This is the identity currently active in this window. */
  current: boolean
}

export type LoginResult = { ok: true; identity: Identity } | { ok: false; error: string }

export type SessionStatus =
  | { hosting: false }
  | {
      hosting: true
      sessionId: string
      /** Display name of whichever local identity actually started hosting — hosting is process-wide, so a different (e.g. switched-to test) identity can be looking at this without being the one who turned it on. */
      startedBy: string
      /** True only for the identity that started it — controls whether Stop Hosting is even offered, since stopping someone else's hosting from a different identity would be surprising/destructive. */
      isOwner: boolean
    }

export type SessionStartResult = { ok: true; sessionId: string } | { ok: false; error: string }

export interface Campaign {
  id: string
  name: string
  dmUserId: string
  dmDisplayName: string
  createdAt: string
  myRole: 'dm' | 'player' | null
}

export interface Note {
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
  /** userIds (besides the author) granted edit access to title/bodyMarkdown — set by the author only, see campaignService.updateNote. */
  editorUserIds: string[]
  /** Author-only display preference — pinned notes show in their own section above the regular hierarchy (see NoteTreeSection.tsx). */
  pinned: boolean
  /** Set only when this note is actually a session-deck scene (see shared/sessionDeck.ts) — hidden from the normal note sidebar tree; its `::`-prefixed DM-only lines are already stripped out of bodyMarkdown here for anyone but the DM. */
  sceneDeckId: string | null
  createdAt: string
  updatedAt: string
}

/** Folders share notes' 'dm'/'shared'/'private' visibility split — a folder's own visibility (not its contents') gates who sees it, so Party Notes, Private Notes, and DM Only are three independent trees. */
export interface Folder {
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

export interface Message {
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

export interface CharacterSheet extends CharacterSheetData {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}

/** The parts of your audio library the renderer keeps: your moods and Sound Board categories, and your names for built-in songs. */
export interface AudioLibraryMeta {
  groups: { mood: Array<{ id: string; label: string }>; sfx: Array<{ id: string; label: string }> }
  names: Record<string, string>
}

/** How handing out a quest's reward went: each player's share (coins by currency id, and XP), and the coins that didn't split evenly. */
export type QuestAwardResult =
  | { ok: true; players: number; coinsEach: Record<string, number>; xpEach: number; coinsLeftover: Record<string, number>; stashed: string[] }
  /** `stashed`: items that did go into the party stash, though the coins and XP couldn't be handed out. */
  | { ok: false; error: string; stashed?: string[] }

/** A player's share of a finished quest's reward: coins by currency id (cp…pp, or a pack's), and XP. */
export interface QuestReward {
  questTitle: string
  coins: Record<string, number>
  xp: number
  partySize: number
}

/** Something the DM puts in front of every player at once: a note's text (DM-only `::` blocks already removed) or a picture. */
export type Handout = { id: string; title: string } & ({ kind: 'note'; markdown: string } | { kind: 'image'; src: string })

/** Pictures bigger than this (as a data URL) aren't sent — about 6 MB of image. */
export const MAX_HANDOUT_CHARS = 8_000_000

/** A handout that arrived over the relay, checked field by field — null if it's not one. Only `data:image/` pictures are let through. */
export function parseHandout(raw: unknown): Handout | null {
  if (typeof raw !== 'object' || raw === null) return null
  const h = raw as Record<string, unknown>
  if (typeof h.id !== 'string' || typeof h.title !== 'string') return null
  if (h.kind === 'note' && typeof h.markdown === 'string') return { id: h.id, title: h.title, kind: 'note', markdown: h.markdown }
  if (h.kind === 'image' && typeof h.src === 'string' && h.src.startsWith('data:image/')) return { id: h.id, title: h.title, kind: 'image', src: h.src }
  return null
}

export interface PresencePlayer {
  userId: string
  displayName: string
  characterName: string | null
  avatar?: string
}

export interface PresenceUpdate {
  sessionId: string
  campaignId: string
  players: PresencePlayer[]
}

export interface InitiativeUpdate {
  sessionId: string
  state: PlayerVisibleInitiativeState
}

export interface MessageUpdate {
  sessionId: string | null
  message: Message
}

/** DM-side push — a connected player just set their own initiative roll (see InitiativeTracker.tsx). */
export interface PlayerInitiativeUpdate {
  userId: string
  initiative: number | null
}

/** Pushed to every connected participant whenever the DM's live session-deck cursor changes — `deckId: null` means nobody's presenting right now. */
export interface SceneChangedUpdate {
  sessionId: string | null
  campaignId: string
  deckId: string | null
  sceneIndex: number
}

export interface PlayerCharacterUpdate {
  userId: string
  /** null means they deselected, or (a plain disconnect) just dropped — either way, nothing to show for them anymore. */
  character: CharacterSheet | null
}

/** A read-only local cache of a joined campaign, as of the last successful sync while connected — lets it stay browsable once the DM stops hosting. */
export interface CampaignSnapshot {
  campaign: Campaign
  notes: Note[]
  folders: Folder[]
  /** Optional — absent on a snapshot saved before session decks existed; callers should default to []. */
  sessionDecks?: SessionDeck[]
  /** The content packs the DM had enabled, as of this snapshot — so sheets still derive with them offline. Absent on older snapshots; default to []. */
  packs?: ContentPack[]
  syncedAt: string
}

/** A content pack in this identity's personal library (see the content_packs table). */
export interface LibraryPack {
  pack: ContentPack
  createdAt: string
  updatedAt: string
}

/** A content pack enabled for a campaign — the DM's copy as of when it was enabled or last updated. */
export interface CampaignPack {
  pack: ContentPack
  enabledAt: string
  updatedAt: string
}

/** What importing one or more pack files did. A file that fails validation is skipped, with its issues. */
export interface PackImportResult {
  imported: Array<{ pack: ContentPack; replaced: boolean; warnings: PackIssue[] }>
  failed: Array<{ fileName: string; issues: PackIssue[] }>
}

/** What saving a pack from the Homebrew Workshop did — refused (with its errors) or stored (with any warnings). */
export type PackSaveResult = { saved: true; pack: ContentPack; warnings: PackIssue[] } | { saved: false; issues: PackIssue[] }

/** Fired whenever any participant (DM or a fellow player) mutates notes/folders in a campaign — listeners just re-fetch rather than diffing a pushed payload. */
export interface CampaignChangeEvent {
  sessionId: string
  campaignId: string
}

export interface CampaignCalendar {
  id: string
  campaignId: string
  config: CalendarConfig
  createdAt: string
  updatedAt: string
}

/** Push notifications in the web app on this browser (web/push.ts): on, off, blocked in its settings, needing the Home Screen first (iPhone), or not possible here. */
export type WebPushState = 'on' | 'off' | 'blocked' | 'add-to-home' | 'unsupported'

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string }

/** Where the auto-updater is: shown by the version badge. */
export type UpdateStatus =
  | { state: 'idle' }
  /** An unpackaged dev run — nothing to update. */
  | { state: 'dev' }
  | { state: 'checking' }
  | { state: 'current'; checkedAt: number }
  | { state: 'downloading'; version: string; percent: number; transferred: number; total: number }
  | { state: 'ready'; version: string }
  | { state: 'error'; message: string; checkedAt: number }

/** A campaign's battle map props: files in its folder's `.props`, by "/"-separated path. Folders are paths too ("" is the top). */
export interface PropListing {
  folders: string[]
  props: Array<{ path: string; name: string; folder: string }>
}

export interface AppApi {
  getAppVersion: () => Promise<string>
  /** The web app only (web/main.tsx): push notifications on this browser. The desktop shows its own while it runs. */
  webPush?: {
    state: () => Promise<WebPushState>
    /** Asks for permission, so call it from a tap. */
    turnOn: () => Promise<WebPushState>
    turnOff: () => Promise<WebPushState>
    /** What this browser reports, in a line, for sorting out why notifications won't turn on. */
    details: () => string
  }
  updates: {
    getStatus: () => Promise<UpdateStatus>
    /** Checks now (unless an update is already downloading or ready) and resolves with the status after. */
    check: () => Promise<UpdateStatus>
    /** Restarts into a downloaded update. */
    install: () => Promise<void>
    onStatus: (callback: (status: UpdateStatus) => void) => () => void
  }
  identity: {
    hasAny: () => Promise<boolean>
    create: (displayName: string, password: string) => Promise<LoginResult>
    login: (displayName: string, password: string) => Promise<LoginResult>
    getCurrent: () => Promise<Identity | null>
    updateDisplayName: (newDisplayName: string) => Promise<LoginResult>
    changePassword: (currentPassword: string, newPassword: string) => Promise<LoginResult>
    /** Opt-in "remember me" — encrypted at rest via Electron's safeStorage (OS-level, e.g. DPAPI on Windows). */
    hasRemembered: () => Promise<boolean>
    autoLogin: () => Promise<LoginResult>
    remember: (remember: boolean) => Promise<{ ok: true } | { ok: false; error: string }>
    /** Every local identity on this install — lets you create a handful of throwaway test accounts and switch between them, e.g. to exercise the join flow against your own hosted campaign without a second device. */
    list: () => Promise<IdentitySummary[]>
    /** `password` is only needed if that identity isn't already remembered. */
    switch: (id: string, password: string | undefined, remember: boolean) => Promise<LoginResult>
    /** Forgets a saved password without deleting the account itself. */
    forgetSaved: (id: string) => Promise<void>
    /** Ends the current session (stops hosting/leaves a joined session, disconnects the relay, forgets any remembered password for this identity) and returns to the login screen. */
    signOut: () => Promise<void>
    /** Fetches this account's saved appearance settings (theme colors, font) from the relay, if any — `null` if this is the first device to ever use the account, or the relay is unreachable. */
    pullPrefs: () => Promise<unknown>
    /** Pushes this device's current appearance settings up to the relay account, so a login on another device can pick them up. Fire-and-forget; silently no-ops without a relay connection. */
    pushPrefs: (prefs: unknown) => Promise<void>
    /** Fires once, shortly after a login/create/switch that reached the relay — `prefs` is whatever the account had saved (apply it), or `null` if nothing was saved yet (this device should push its own current settings to seed the account). Never fires at all if the relay was unreachable for this session. */
    onPrefsChecked: (callback: (prefs: unknown) => void) => () => void
  }
  // Sessions replace the old LAN/Tailscale hosting+invite-code flow entirely
  // — connecting is now: start hosting, invite a friend (from the friends
  // menu), they join by session id. No addresses, no certificates.
  sessions: {
    start: () => Promise<SessionStartResult>
    stop: () => Promise<void>
    status: () => Promise<SessionStatus>
    /** DM-only — adds a friend (by their relay userId) to this session's allow-list. */
    invite: (friendUserId: string) => Promise<ApiResult<void>>
    /** DM-only — takes a player off the table (they'd need inviting again to come back). */
    kick: (userId: string) => Promise<ApiResult<void>>
    join: (sessionId: string) => Promise<ApiResult<void>>
    leave: () => Promise<void>
    /** Which view the window is showing — lets a dev build host and play its own session at once (see registerIpc.ts's isOwnHostedCall). */
    setViewRole: (role: 'dm' | 'player') => Promise<void>
    /** Fires when a joined session drops unexpectedly (DM closed the app, network dropped) — never for a manual `leave()` call. */
    onDisconnected: (callback: (reason: 'dm-left' | 'kicked' | 'connection-lost') => void) => () => void
    /** The connection to the table dropped and is coming back by itself, or the DM's has (and is waiting for them). */
    onStatus: (callback: (status: 'reconnecting' | 'dm-away' | 'connected') => void) => () => void
  }
  // Every method here takes an optional trailing `sessionId`: omit it to work
  // directly against the DM's own campaign data (no network/hosting
  // required), or pass a joined session's id to go over the relay — used
  // identically for the DM reaching their own campaign and for a player
  // reaching the DM's.
  campaigns: {
    list: (sessionId?: string) => Promise<ApiResult<Campaign[]>>
    /** The campaign's players (not the DM) — whom a note's hidden block can be shown to. */
    players: (campaignId: string, sessionId?: string) => Promise<ApiResult<Array<{ userId: string; displayName: string }>>>
    create: (name: string, sessionId?: string) => Promise<ApiResult<Campaign>>
    /** DM-only, always local (no sessionId) — you can only rename your own campaign. */
    rename: (campaignId: string, name: string) => Promise<ApiResult<Campaign>>
    /** DM-only, always local — irreversible, deletes every note/folder/character/message/initiative entry in it. The client is expected to confirm with the user first. */
    delete: (campaignId: string) => Promise<ApiResult<void>>
    join: (campaignId: string, sessionId?: string) => Promise<ApiResult<Campaign>>
    /** Whatever campaign the DM currently has open — null if they haven't opened one. */
    getActive: (sessionId?: string) => Promise<ApiResult<Campaign | null>>
    /** DM-only — sets which campaign connecting players auto-join. */
    setActive: (campaignId: string, sessionId?: string) => Promise<ApiResult<Campaign>>
    /** The player-side one-step join: auto-adds you to the DM's active campaign, no picking from a list. */
    joinActive: (sessionId?: string) => Promise<ApiResult<Campaign>>
    /** Fires when another connected participant changes notes/folders in this campaign — re-fetch on receipt. Only meaningful while hosting or joined to a session. */
    onChanged: (callback: (event: CampaignChangeEvent) => void) => () => void
    /** Fires (player side only) when the DM switches their active campaign — call getActive/joinActive again on receipt. */
    onActiveChanged: (callback: () => void) => () => void
    /** A newer copy of one of your campaigns came in from your account (your other device saved it). */
    onSynced: (callback: (campaignId: string) => void) => () => void
    /** One of your campaigns was deleted on another device, and so here too. */
    onRemoved: (callback: (campaignId: string) => void) => () => void
  }
  notes: {
    list: (campaignId: string, sessionId?: string) => Promise<ApiResult<Note[]>>
    create: (
      campaignId: string,
      input: { title: string; bodyMarkdown: string; visibility: 'dm' | 'shared' | 'private'; folderId?: string | null },
      sessionId?: string
    ) => Promise<ApiResult<Note>>
    update: (
      campaignId: string,
      noteId: string,
      input: {
        title?: string
        bodyMarkdown?: string
        folderId?: string | null
        visibility?: 'dm' | 'shared' | 'private'
        /** Author-only — replaces the full grant list. */
        editorUserIds?: string[]
        /** Author-only display preference. */
        pinned?: boolean
      },
      sessionId?: string
    ) => Promise<ApiResult<Note>>
    remove: (campaignId: string, noteId: string, sessionId?: string) => Promise<ApiResult<void>>
  }
  // One calendar per campaign, DM-editable/player-read-only — every campaign
  // member can `get` it (null until the DM has created one); `save` replaces
  // the whole config and is rejected server-side for anyone but the DM.
  // Reuses campaigns.onChanged (not a dedicated event) to tell other windows
  // to re-fetch after a save, same as notes/folders.
  // The Combat tab's battle map (shared/battleMap.ts). The DM saves it locally
  // and pushes it to players while hosting; players fetch and receive a
  // stripped copy, and move only their own token.
  battleMap: {
    /** The campaign's battles (each a map, its linked encounter and remembered positions). */
    get: (campaignId: string) => Promise<ApiResult<BattleLibrary>>
    save: (campaignId: string, battles: BattleLibrary) => Promise<ApiResult<void>>
    broadcast: (map: BattleMap | null, encounter: InitiativeState) => Promise<void>
    /** DM, while hosting: map images, sent once each — broadcast maps then name them as "ref:<imageId>" instead of carrying the picture every time. */
    storeImages: (images: Array<{ imageId: string; src: string }>) => Promise<void>
    /** DM: a connected player moved their own token (already checked). */
    onPlayerMove: (callback: (move: { combatantId: string; x: number; y: number }) => void) => () => void
    fetch: (sessionId: string) => Promise<ApiResult<{ map: PlayerBattleMap | null; initiative: PlayerVisibleInitiativeState | null }>>
    /** Asks for the map's images (or one of them); they arrive through onImage. */
    fetchImage: (sessionId: string, imageId?: string) => Promise<ApiResult<{ imageIds: string[] }>>
    moveToken: (sessionId: string, combatantId: string, x: number, y: number) => Promise<ApiResult<void>>
    /** Player: turns your own token (one with facing shown); the DM's app checks it. */
    faceToken: (sessionId: string, combatantId: string, facing: number) => Promise<ApiResult<void>>
    /** DM: a player turned their own token (the host already checked it's theirs). */
    onPlayerFace: (callback: (face: { combatantId: string; facing: number }) => void) => () => void
    /** DM, while hosting: a token being dragged right now (x null: let go), shown live to the players who can see it. */
    drag: (combatantId: string, x: number | null, y: number | null) => Promise<void>
    /** Player: your own token being dragged right now (x null: let go). */
    dragToken: (sessionId: string, combatantId: string, x: number | null, y: number | null) => Promise<void>
    /** Someone else dragging a token right now (the DM hears players' drags; players hear the DM's and each other's). */
    onDrag: (callback: (drag: { sessionId: string | null; combatantId: string; x: number | null; y: number | null }) => void) => () => void
    /** DM: a pointer or drawing of theirs, to the table. */
    mark: (mark: unknown) => Promise<void>
    /** Player: a pointer or drawing of theirs (the DM's app passes it on if allowed). */
    markAsPlayer: (sessionId: string, mark: unknown) => Promise<void>
    /** Someone else's pointer or drawing (made safe with readMark). */
    onMark: (callback: (m: { sessionId: string | null; mark: unknown }) => void) => () => void
    onUpdate: (callback: (update: { sessionId: string | null; map: PlayerBattleMap | null }) => void) => () => void
    onImage: (callback: (image: { imageId: string; image: string }) => void) => () => void
  }
  // The vehicles a campaign tracks (see shared/vehicles.ts) — every member
  // reads them (minus ones the DM has hidden); only the DM saves, locally.
  /** The campaign's maps (shared/worldMap.ts): the DM saves them (and their pictures); a player gets the shown ones. */
  worldMap: {
    get: (campaignId: string, sessionId?: string) => Promise<ApiResult<CampaignMaps>>
    /** DM only: every map's pins, party, trail and fog. */
    save: (campaignId: string, doc: CampaignMaps) => Promise<ApiResult<CampaignMaps>>
    /** DM only: a map's picture (a data URL, or null to take it away), or with `forPlayers` the fogged copy players get. Answers with its fingerprint. */
    setImage: (campaignId: string, mapId: string, image: string | null, forPlayers?: boolean) => Promise<ApiResult<string | null>>
    /** A map's picture: the DM's comes back straight away; a player's arrives through onImage (this answers null). */
    image: (campaignId: string, mapId: string, sessionId?: string) => Promise<ApiResult<string | null>>
    onImage: (callback: (payload: { campaignId: string; mapId: string; imageId: string; image: string }) => void) => () => void
  }
  /** The reputation tracker (shared/reputation.ts): the DM saves it whole; a player gets the entries shown to them. */
  reputation: {
    get: (campaignId: string, sessionId?: string) => Promise<ApiResult<CampaignReputation>>
    /** DM only. */
    save: (campaignId: string, doc: CampaignReputation) => Promise<ApiResult<CampaignReputation>>
  }
  /** The party stash: anyone in the campaign reads it and changes it, one change at a time (shared/stash.ts). */
  stash: {
    get: (campaignId: string, sessionId?: string) => Promise<ApiResult<CampaignStash>>
    change: (campaignId: string, change: StashChange, sessionId?: string) => Promise<ApiResult<CampaignStash>>
  }
  /** The session log (shared/sessionLog.ts): the DM's app writes it while hosting; a player reads the shared part and their own dice. */
  sessionLogs: {
    get: (campaignId: string, sessionId?: string) => Promise<ApiResult<SessionLog[]>>
  }
  quests: {
    get: (campaignId: string, sessionId?: string) => Promise<ApiResult<CampaignQuests>>
    /** DM only. */
    save: (campaignId: string, quests: CampaignQuests) => Promise<ApiResult<CampaignQuests>>
    /** DM only, while hosting: splits a finished quest's gold and XP between the players at the table and sends each their share. */
    award: (campaignId: string, questId: string) => Promise<QuestAwardResult>
    /** A player's side: their share of a quest's reward arrived. */
    onReward: (callback: (reward: QuestReward) => void) => () => void
  }
  vehicles: {
    get: (campaignId: string, sessionId?: string) => Promise<ApiResult<CampaignVehicles>>
    save: (campaignId: string, vehicles: CampaignVehicles) => Promise<ApiResult<CampaignVehicles>>
  }
  calendar: {
    get: (campaignId: string, sessionId?: string) => Promise<ApiResult<CampaignCalendar | null>>
    /** An event's paired note, read-only — a player gets it only on the day the event falls on. */
    eventNote: (campaignId: string, eventId: string, sessionId?: string) => Promise<ApiResult<Note>>
    save: (campaignId: string, config: CalendarConfig, sessionId?: string) => Promise<ApiResult<CampaignCalendar>>
    /** DM-only — irreversible, the client is expected to confirm with the user first. */
    remove: (campaignId: string, sessionId?: string) => Promise<ApiResult<void>>
  }
  // DM-authored, scene-by-scene session decks (see shared/sessionDeck.ts) —
  // list/create/update/remove work exactly like notes (DM-write, member-
  // read, players get every scene's DM-only asides already stripped
  // server-side). present/setScene/stopPresenting are DM-only, local-only
  // (there's no relay path — only the host can ever be presenting their own
  // deck) live-broadcast controls, pushed to every connected player via
  // onSceneChanged the same way initiative.broadcast/onUpdate works.
  sessionDecks: {
    list: (campaignId: string, sessionId?: string) => Promise<ApiResult<SessionDeck[]>>
    create: (campaignId: string, title: string, sessionId?: string) => Promise<ApiResult<SessionDeck>>
    update: (
      campaignId: string,
      deckId: string,
      input: { title?: string; scenes?: SessionScene[] },
      sessionId?: string
    ) => Promise<ApiResult<SessionDeck>>
    remove: (campaignId: string, deckId: string, sessionId?: string) => Promise<ApiResult<void>>
    /** Creates a real Note (marked as this deck's scene) and appends it to the deck's ordering — open the returned note's id as a tab to edit it, exactly like any other note. */
    addScene: (campaignId: string, deckId: string, title: string, sessionId?: string) => Promise<ApiResult<Note>>
    /** Removes the scene from the deck's ordering AND deletes the underlying note. */
    removeScene: (campaignId: string, deckId: string, noteId: string, sessionId?: string) => Promise<ApiResult<void>>
    /** What campaignId's live cursor currently is — `{ deckId: null, sceneIndex: -1 }` if nobody's presenting. Called once on opening the Sessions tab to catch up; onSceneChanged covers everything live after that. */
    getLive: (campaignId: string, sessionId?: string) => Promise<ApiResult<LiveSceneState>>
    /** DM-only — starts presenting `deckId` from its first scene. */
    present: (campaignId: string, deckId: string) => Promise<void>
    /** DM-only — moves the live cursor within whatever's currently being presented. */
    /** `campaignId`/`deckId`: the deck being presented — its scene is revealed to players for good. */
    setScene: (sceneIndex: number, campaignId?: string, deckId?: string) => Promise<void>
    /** DM-only — ends the live presentation. */
    stopPresenting: () => Promise<void>
    /** Fires for every connected participant (DM included) whenever the live cursor changes — filter on `update.campaignId` before applying. */
    onSceneChanged: (callback: (update: SceneChangedUpdate) => void) => () => void
  }
  folders: {
    list: (campaignId: string, sessionId?: string) => Promise<ApiResult<Folder[]>>
    create: (
      campaignId: string,
      input: { name: string; visibility: 'dm' | 'shared' | 'private'; parentFolderId?: string | null },
      sessionId?: string
    ) => Promise<ApiResult<Folder>>
    update: (
      campaignId: string,
      folderId: string,
      input: { name?: string; parentFolderId?: string | null; visibility?: 'dm' | 'shared' | 'private' },
      sessionId?: string
    ) => Promise<ApiResult<Folder>>
    remove: (campaignId: string, folderId: string, sessionId?: string) => Promise<ApiResult<void>>
  }
  // Campaign chat — a 'party' message reaches everyone at the table (DM
  // included), a 'whisper' is always the DM<->one-player thread (see
  // campaignService.ts's sendMessage for how the recipient is resolved/
  // enforced server-side regardless of what the caller passes). Not
  // persisted client-side beyond `list`'s snapshot — onMessage is the live
  // top-up for whatever arrives after that, same "fetch once, then push"
  // shape as campaigns.onChanged.
  messages: {
    list: (campaignId: string, sessionId?: string) => Promise<ApiResult<Message[]>>
    send: (
      campaignId: string,
      input: { channel: 'party' | 'whisper'; recipientUserId?: string; body: string },
      sessionId?: string
    ) => Promise<ApiResult<Message>>
    /** Fires whenever a new message you're allowed to see lands — from anyone, DM or player, in either channel you're a party to. Only meaningful while hosting or joined to a session. */
    onMessage: (callback: (message: Message) => void) => () => void
  }
  // Player-side, entirely local — a read-only cache of a joined campaign's
  // notes/folders as of the last time you were actually connected, so it
  // stays browsable when the DM isn't currently hosting. Written through
  // automatically by usePlayerWorkspace whenever a live sync succeeds; never
  // touched on the DM's own side (they always have their own data locally).
  snapshots: {
    list: () => Promise<ApiResult<CampaignSnapshot[]>>
    get: (campaignId: string) => Promise<ApiResult<CampaignSnapshot | null>>
    save: (campaign: Campaign, notes: Note[], folders: Folder[], sessionDecks: SessionDeck[], packs: ContentPack[]) => Promise<void>
    /** Forgets a cached campaign — just the local read-only copy, not anything on the DM's actual host. */
    remove: (campaignId: string) => Promise<ApiResult<void>>
  }
  // This identity's personal content-pack library (homebrew "books") —
  // entirely local. import/exportPack open native file dialogs; import
  // validates every file (see shared/content/packFiles.ts) and replaces a
  // pack with the same id (an update). Outside a campaign, character sheets
  // derive with every library pack.
  packs: {
    list: () => Promise<ApiResult<LibraryPack[]>>
    /** Opens a file picker; resolves null if cancelled. */
    import: () => Promise<ApiResult<PackImportResult | null>>
    /** Opens a save dialog; resolves false if cancelled. */
    exportPack: (packId: string) => Promise<ApiResult<boolean>>
    remove: (packId: string) => Promise<ApiResult<void>>
    /**
     * Validates and stores a pack edited in the Homebrew Workshop (a new one
     * or an update to a library pack). `previousId`, when the pack's id was
     * changed, is the id it's stored under now — that row is replaced. A
     * pack with errors isn't stored. Campaign copies never change here.
     */
    save: (pack: unknown, previousId?: string) => Promise<ApiResult<PackSaveResult>>
    /** The library changed from elsewhere (a pack added, updated or removed on another device). */
    onChanged: (callback: () => void) => () => void
  }
  // The packs a campaign uses. Every member can list them (a player's goes
  // to the DM over the session); enable/disable are DM-only and local to the
  // DM's host — enable copies the pack from the DM's library, and enabling a
  // pack that's already on replaces it with the library's current version
  // (the explicit "update" — a campaign never changes on its own). Reuses
  // campaigns.onChanged to tell everyone to re-fetch.
  campaignPacks: {
    list: (campaignId: string, sessionId?: string) => Promise<ApiResult<CampaignPack[]>>
    enable: (campaignId: string, packId: string) => Promise<ApiResult<CampaignPack[]>>
    disable: (campaignId: string, packId: string) => Promise<ApiResult<CampaignPack[]>>
    /** DM-only: one place earlier (-1) or later (+1) in load order — later packs win renames and duplicate vocabulary. */
    move: (campaignId: string, packId: string, delta: -1 | 1) => Promise<ApiResult<CampaignPack[]>>
  }
  // Characters live entirely on your own device, owned by your local
  // identity — campaign-independent, no session/network involved.
  characters: {
    list: () => Promise<ApiResult<CharacterSheet[]>>
    create: (name: string, sheet: CharacterSheetData) => Promise<ApiResult<CharacterSheet>>
    update: (
      id: string,
      input: Partial<CharacterSheetData> & { name?: string }
    ) => Promise<ApiResult<CharacterSheet>>
    remove: (id: string) => Promise<ApiResult<void>>
    /** Player-side: pushes your currently-selected character (or null) to the DM you're connected to — call whenever it changes, selection or edits alike. No-op while hosting (nothing to sync to yourself) or not in a joined session. */
    syncSelected: (sessionId: string, character: CharacterSheet | null) => Promise<void>
    /** Uploads one of your own sheets (with its derived numbers) to your relay account for the read-only web viewer — debounced, and queued until a relay session exists. Deletions are handled by `remove`. */
    pushCloud: (character: CloudCharacter) => Promise<void>
    /** Player-side: a one-off fetch of another connected party member's currently-selected character, for PartySidebar's "view sheet" action — a snapshot at the moment you ask, not a live subscription (see sessionHost.ts's 'characters.getPlayerCharacter' case for why). null if they don't have one selected, aren't connected, or you're not in a joined session. */
    getPlayerCharacter: (userId: string) => Promise<ApiResult<CharacterSheet | null>>
    /** DM-side: fires whenever a connected player's synced character changes — selection, an edit, or them disconnecting (character: null). Only meaningful while hosting. */
    onPlayerCharacterChanged: (callback: (update: PlayerCharacterUpdate) => void) => () => void
    /** DM-side, while hosting: a player's hit points, conditions or death saves changed in the fight — their own sheet takes them. */
    setPlayerHp: (userId: string, hp: SheetFromFight) => Promise<void>
    /** Player-side: the DM changed your hit points, conditions or death saves in the fight (see setPlayerHp). */
    onHpFromDm: (callback: (hp: SheetFromFight) => void) => () => void
  }
  // Live "who's here" for a campaign. Only meaningful once you're hosting or
  // have joined a session — sessionId identifies which one.
  presence: {
    subscribe: (sessionId: string, campaignId: string) => Promise<void>
    selectCharacter: (sessionId: string, characterName: string | null) => Promise<void>
    onUpdate: (callback: (update: PresenceUpdate) => void) => () => void
  }
  // DM-only push of the initiative tracker's live state to every connected
  // player — see shared/encounter.ts for the InitiativeState/
  // PlayerVisibleInitiativeState shapes and sessionHost.ts's
  // broadcastInitiative for the per-recipient sanitizing. A no-op while not
  // hosting; the tracker still works locally either way.
  initiative: {
    broadcast: (state: InitiativeState) => Promise<void>
    onUpdate: (callback: (update: InitiativeUpdate) => void) => () => void
    /** Player-only — sets your own initiative on the DM's tracker. */
    setMine: (initiative: number | null) => Promise<void>
    /** Player-only — the joined DM's tracker as it stands now (null when there's no fight). */
    get: () => Promise<ApiResult<PlayerVisibleInitiativeState | null>>
    /** DM-only — fires when a connected player sets their own initiative. */
    onPlayerSet: (callback: (update: PlayerInitiativeUpdate) => void) => () => void
  }
  // Shared dice tray — both the DM and every connected player can roll, and
  // everyone sees the same log. There's no "canonical" server-side state to
  // fetch on join (unlike Initiative); each side just keeps its own local
  // array of entries it's seen since it started watching, appending its own
  // rolls immediately (optimistic — no round trip needed to see your own
  // result) and everyone else's as they arrive over `onRoll`. A no-op call
  // to `broadcast` while neither hosting nor joined (fully offline) is fine
  // — the tray still works locally either way. `sessionId` is required (not
  // optional like most other calls here) purely to disambiguate "hosting
  // this session" from "not networked at all," the same reason
  // characters.syncSelected takes one.
  dice: {
    /** Sends an already-rolled entry to the rest of the table — pass the redacted copy (see shared/dice.ts's redactRollForBroadcast) if it was a private roll; your own local log should keep the true, unredacted copy instead of whatever this sends. */
    broadcast: (sessionId: string, roll: DiceRollLogEntry) => Promise<void>
    /** Fires whenever anyone else at the table rolls — DM receives every player's roll (relayed via the DM, who also re-broadcasts it to the rest of the table); a player receives the DM's rolls and every other player's. */
    onRoll: (callback: (roll: DiceRollLogEntry) => void) => () => void
    /** DM-only — pushes a "roll this" prompt to one specific connected player. A no-op if that player isn't currently connected to this session. */
    forceRoll: (sessionId: string, targetUserId: string, request: ForceRollRequest) => Promise<void>
    /** Player-only — fires when the DM targets you with a forced roll. */
    onForceRoll: (callback: (request: ForceRollRequest) => void) => () => void
  }
  // Goblin Bard — the DM picks a mood, every connected client crossfades to
  // the same track id from its own bundled copy of the music library (see
  // src/renderer/src/data/musicLibrary.ts); no audio ever crosses the wire,
  // just which track and how long to fade. DM-only broadcast, no relay path
  // for a player to initiate (see sessionHost.ts's broadcastMusic).
  props: {
    list: (campaignId: string) => Promise<ApiResult<PropListing>>
    /** One prop's picture as a data URL, for putting on a map (which travels to players). */
    read: (campaignId: string, path: string) => Promise<ApiResult<string>>
    add: (campaignId: string, folder: string, items: Array<{ name: string; dataUrl: string }>) => Promise<ApiResult<PropListing>>
    rename: (campaignId: string, path: string, name: string) => Promise<ApiResult<PropListing>>
    move: (campaignId: string, paths: string[], folder: string) => Promise<ApiResult<PropListing>>
    trash: (campaignId: string, paths: string[]) => Promise<ApiResult<PropListing>>
    createFolder: (campaignId: string, parent: string, name: string) => Promise<ApiResult<PropListing>>
    renameFolder: (campaignId: string, folder: string, name: string) => Promise<ApiResult<PropListing>>
  }
  /** Shared collections (shared/boards.ts): `sessionId` for a player (their reads and changes go to the DM). */
  boards: {
    get: (campaignId: string, sessionId?: string) => Promise<ApiResult<CampaignBoards>>
    /** One change; others get it as it lands. Fails (with why) when it isn't allowed. */
    change: (campaignId: string, change: BoardChange, sessionId?: string) => Promise<ApiResult<BoardActor>>
    /** Where your cursor is on a collection, and what you're pointing at or drawing (never kept). */
    presence: (campaignId: string, presence: { boardId: string; cursor: { x: number; y: number } | null; mark?: unknown }, sessionId?: string) => Promise<void>
    onChange: (callback: (m: { sessionId: string | null; campaignId: string; change: unknown; actor: BoardActor }) => void) => () => void
    onPresence: (callback: (m: { sessionId: string | null; campaignId: string; presence: { boardId: string; userId: string; name: string; colour: string; cursor: { x: number; y: number } | null; mark?: unknown } }) => void) => () => void
  }
  music: {
    /** `trackId: null` stops music entirely. A no-op unless actually hosting. */
    broadcast: (trackId: string | null, fadeMs: number) => Promise<void>
    /** Fires for every connected player (never the DM's own broadcast, which they already applied locally when they picked it) whenever the DM changes or stops the music. `customTrack` is present when `trackId` is one of the DM's own local additions — its actual audio, reassembled from however many MusicTrackChunkFrames it took to arrive (see sessionProtocol.ts). */
    onChange: (
      callback: (update: { trackId: string | null; fadeMs: number; customTrack?: { title: string; mimeType: string; dataBase64: string } }) => void
    ) => () => void
    /** DM-only, fire-and-forget — keeps every connected player's playback level in sync with the slider, not just their own locally-stored preference. A no-op unless actually hosting. */
    broadcastVolume: (volume: number) => Promise<void>
    /** Fires for every connected player whenever the DM adjusts the volume slider. */
    onVolumeChange: (callback: (volume: number) => void) => () => void
    /**
     * A DM's own local additions to a mood — a file picked off their own
     * disk, played the same way a bundled track is (crossfade, loop,
     * broadcast). Stored in userData, not the vault/campaign, since it's the
     * DM's own library, not campaign content — and, while signed in, kept with
     * their relay account so every device has it (main/audioSync.ts). Broadcasting one of
     * these to connected players sends the actual audio too (chunked over
     * the relay — see sessionProtocol.ts's MusicTrackChunkFrame), not just
     * the id, since a player's client has no other way to resolve a file
     * that only exists on the DM's own disk.
     */
    /** `url`: where to play it from, when not this computer's own copy (the web app plays your account's). */
    listCustom: () => Promise<Record<string, { id: string; title: string; url?: string }[]>>
    /** Opens a native file picker scoped to audio files (several at once); returns what was added, empty if cancelled. */
    addCustomTrack: (groupId: string) => Promise<{ id: string; title: string }[]>
    /** Adds audio files dropped onto the app; anything that isn't an audio file is skipped. */
    addCustomFiles: (groupId: string, files: File[]) => Promise<{ id: string; title: string }[]>
    removeCustomTrack: (groupId: string, trackId: string) => Promise<void>
    renameCustomTrack: (groupId: string, trackId: string, title: string) => Promise<void>
    /** Your moods, Sound Board categories and names for built-in songs, for syncing with your account. `initial`: your copy at start-up, not a change. */
    setLibraryMeta: (meta: AudioLibraryMeta, initial: boolean) => Promise<void>
    /** Your account's moods and names arrived from another device. */
    onLibraryMeta: (callback: (meta: AudioLibraryMeta) => void) => () => void
    /** Songs or sounds were added or removed by syncing with your account. */
    onCustomChanged: (callback: () => void) => () => void
  }
  // Ambient layers (see ambientLibrary.ts/ambientEngine.ts) — bundled loops
  // synced the same "just an id" way music is, except keyed by both a mood
  // and a specific layer within it, and carrying a level instead of a
  // play/pause boolean. DM-only broadcast, no relay path for a player to
  // initiate (see sessionHost.ts's broadcastAmbientLevel).
  ambient: {
    /** A no-op unless actually hosting. */
    broadcast: (groupId: string, layerId: string, level: number, fadeMs: number) => Promise<void>
    /** Fires for every connected player whenever the DM raises/lowers one Ambient layer. */
    onChange: (callback: (update: { groupId: string; layerId: string; level: number; fadeMs: number }) => void) => () => void
  }
  // Sound Board — the DM triggers a one-shot cue, every connected client
  // plays the same bundled file from its own copy (see sfxLibrary.ts); no
  // audio ever crosses the wire, just which cue. DM-only broadcast, no relay
  // path for a player to initiate.
  /** The built-in music, ambience and Sound Board audio: which files are downloaded here, and downloading or removing them. */
  library: {
    downloaded: () => Promise<string[]>
    download: (paths: string[]) => Promise<{ ok: number; failed: string[] }>
    remove: (paths: string[]) => Promise<void>
    onProgress: (callback: (progress: { done: number; total: number; path: string }) => void) => () => void
  }
  browser: {
    /** Ctrl+scroll (or Ctrl + / - / 0) on a Browser box's page: which page (its web contents id), and which way. */
    onZoom: (callback: (pageId: number, step: 'in' | 'out' | 'reset') => void) => () => void
    /** A Browser box's page opening a new window (a target=_blank link, window.open): which page, and where to. */
    onOpenTab: (callback: (pageId: number, url: string) => void) => () => void
  }
  handouts: {
    /** Puts a note or picture in front of every connected player, or just the `only` ones (user ids). Fails (with why) unless hosting with someone connected. */
    show: (handout: Handout, only?: string[]) => Promise<{ ok: true; players: number } | { ok: false; error: string }>
    /** Fires on a player's side whenever the DM shows a handout. */
    onShow: (callback: (handout: Handout) => void) => () => void
  }
  sfxBoard: {
    /** A no-op unless actually hosting. */
    broadcast: (sfxId: string) => Promise<void>
    /** Fires for every connected player (never the DM's own trigger, which they already played locally) whenever the DM fires a cue. */
    onPlay: (callback: (sfxId: string, custom?: { title: string; mimeType: string; dataBase64: string }) => void) => () => void
  }
  // A DM's own per-Codex-entity sound override (see main/customEntitySfx.ts's
  // doc comment) — local-only, no broadcast path, unlike the rest of the
  // Sound Board surface above.
  sfxEntity: {
    listCustom: () => Promise<Record<string, { title: string }>>
    /** Opens a native file picker scoped to audio files; returns the added override, or null if cancelled. */
    setCustom: (entityKey: string) => Promise<{ title: string } | null>
    removeCustom: (entityKey: string) => Promise<void>
  }
  // Friends/presence, backed by the relay (see relay/) rather than local
  // storage. The relay account itself is transparent — it's the same
  // credentials as identity.*, synced automatically on login/switch — so
  // there's no separate relay login/register call here.
  relay: {
    status: () => Promise<RelayStatus>
    /** Your own relay account id — null if not connected. This is the id notes/folders you author over a joined session get stamped with (see sessionHost.ts's dispatch()), distinct from your local identity id and (for a DM) your local host-db user id. */
    myUserId: () => Promise<string | null>
    getAvatar: () => Promise<string | null>
    setAvatar: (avatar: string | null) => Promise<ApiResult<void>>
    friends: {
      list: () => Promise<ApiResult<FriendSummary[]>>
      listRequests: () => Promise<ApiResult<FriendRequest[]>>
      /** status: 'requested' for a normal pending request, or 'accepted' if this merged with a request already waiting from them. */
      sendRequest: (username: string) => Promise<ApiResult<{ status: 'requested' | 'accepted' }>>
      accept: (userId: string) => Promise<ApiResult<void>>
      decline: (userId: string) => Promise<ApiResult<void>>
      remove: (userId: string) => Promise<ApiResult<void>>
    }
    /** Fires whenever presence or the friend graph might have changed — listeners just re-fetch friends.list()/listRequests() rather than trying to diff a pushed payload. */
    onFriendsChanged: (callback: () => void) => () => void
    // Persistent, generic notifications (friend requests, session invites, and
    // eventually DM messages) — stored relay-side so they survive being
    // offline, and pushed live over the same presence socket when online.
    /** One question for the goblin assistant, answered through the relay (which keeps the daily limit). */
    askGoblin: (ask: GoblinAsk) => Promise<ApiResult<GoblinReply>>
    /** Each piece of a goblin reply as it's written, with the id of the ask it belongs to. */
    onGoblinText: (callback: (id: string, text: string) => void) => () => void
    /** The admin's view of the goblin's spending this month (anyone else gets a 401). */
    goblinUsage: () => Promise<ApiResult<GoblinUsage>>
    notifications: {
      list: () => Promise<ApiResult<RelayNotification[]>>
      markRead: (id: string) => Promise<ApiResult<void>>
    }
    /** Fires whenever a new notification arrives — listeners re-fetch notifications.list() rather than trying to diff a pushed payload, same convention as onFriendsChanged. */
    onNotificationsChanged: (callback: () => void) => () => void
    // Private messages, persisted relay-side (not campaign-scoped SQLite —
    // see messages.* above for that) so history survives regardless of
    // which campaign, or none, is currently open. 'friend' reaches any
    // relay friend, campaign-independent; 'whisper' is a DM<->one-player
    // thread tagged with a campaign, and can span every campaign the two
    // accounts have ever shared — see relay/src/directory.ts.
    messages: {
      send: (input: {
        toUserId: string
        kind: 'friend' | 'whisper'
        campaignId?: string
        campaignName?: string
        body: string
      }) => Promise<ApiResult<RelayMessage>>
      list: (withUserId: string, kind: 'friend' | 'whisper') => Promise<ApiResult<RelayMessage[]>>
      /** Every account you've ever whispered with, tagged with the most recent thread's campaign — the "which account" picker for the Whispers tab. */
      whisperThreads: () => Promise<ApiResult<WhisperThread[]>>
      /** Fires with the message itself (not just a "changed" nudge) whenever one arrives for you, friend or whisper alike — append directly rather than re-fetching. */
      onMessage: (callback: (message: RelayMessage) => void) => () => void
      /** Marks every unread 'message' notification from one sender/kind as read — call when opening (or while actively viewing) that thread, so the tab/thread unread counters clear. */
      markRead: (fromUserId: string, kind: 'friend' | 'whisper') => Promise<ApiResult<void>>
    }
    // The session planner, relay-side so friends can answer while you're offline
    // (relay/src/directory.ts's planner handlers check who may do what).
    planner: {
      get: () => Promise<ApiResult<PlannerState>>
      /** Everything you have on (replaces the whole list); friends see the times, never the titles. */
      setBusy: (busy: BusyBlock[]) => Promise<ApiResult<unknown>>
      /** Creates (no id) or changes one of your plans; returns it as everyone sees it. */
      save: (plan: Pick<SessionPlan, 'title' | 'memberIds' | 'proposals' | 'campaignId' | 'campaignName'> & { id?: string }) => Promise<ApiResult<PlanView>>
      /** Your answer to one of a plan's times; null takes it back. */
      vote: (planId: string, proposalId: string, answer: PlanAnswer | null) => Promise<ApiResult<PlanView>>
      /** Someone asked suggesting a time of their own (an ISO start, minutes long); they're down as a yes for it. */
      suggest: (planId: string, start: string, minutes: number) => Promise<ApiResult<PlanView>>
      /** Taking back a time you suggested (or, the organiser, anyone's). */
      unsuggest: (planId: string, proposalId: string) => Promise<ApiResult<PlanView>>
      /** The organiser booking one of the times, or (null) calling the booking off. */
      book: (planId: string, proposalId: string | null) => Promise<ApiResult<PlanView>>
      remove: (planId: string) => Promise<ApiResult<unknown>>
    }
    /** Someone in one of your plans changed something: re-fetch planner.get(). */
    onPlannerChanged: (callback: () => void) => () => void
    // Relay account management — uses your own relay session under the
    // hood, same as everything else here; the relay itself only allows this
    // for one specific admin username (see Directory.isAdmin), so this is a
    // normal 401 for anyone else, not something gated client-side.
    admin: {
      listAccounts: () => Promise<ApiResult<AdminAccountSummary[]>>
      removeAccount: (userId: string) => Promise<ApiResult<void>>
      /** Renames an account and/or resets its password — never reads or returns the current password, only ever sets a new one. Omit whichever field isn't changing. */
      updateAccount: (
        userId: string,
        input: { username?: string; newPassword?: string }
      ) => Promise<ApiResult<{ username: string }>>
    }
  }
  files: {
    /** Opens a native file picker and reads the chosen image back as a data: URI — see registerIpc.ts for why images are embedded rather than stored separately. */
    /** `big`: a map's picture, allowed up to 64 MB (the World Map shrinks it); otherwise up to 8 MB. */
    pickImage: (opts?: { big?: boolean }) => Promise<ApiResult<{ dataUrl: string; fileName: string }>>
    /** The folder your campaigns/notes are stored in as real files, if you've opted in — null means everything's still in the internal SQLite database. */
    getVaultPath: () => Promise<string | null>
    /** Opens a native folder picker, then copies every existing SQLite campaign into the chosen folder as files (safe to re-run; nothing already-migrated is duplicated, nothing in SQLite is deleted). From then on, campaigns/notes/folders read and write through the files instead. */
    chooseVaultFolder: () => Promise<
      ApiResult<{ vaultPath: string; migrated: { campaigns: number; notes: number; folders: number } }>
    >
  }
  // Discord Rich Presence — cosmetic, best-effort (see main/discordPresence.ts).
  // AppShell.tsx calls this whenever the DM/player + active-campaign state
  // changes; it's a no-op if Discord isn't running or no Client ID is
  // configured, so nothing here needs to check for that first.
  discord: {
    /** null clears the presence line entirely. */
    setActivity: (details: string | null) => Promise<void>
  }
  /** The window is frame:false with a fully custom titlebar (see main/index.ts) — these replace the native minimize/maximize/close buttons. */
  windowControls: {
    minimize: () => Promise<void>
    toggleMaximize: () => Promise<void>
    close: () => Promise<void>
    isMaximized: () => Promise<boolean>
    onMaximizedChange: (callback: (maximized: boolean) => void) => () => void
  }
}
