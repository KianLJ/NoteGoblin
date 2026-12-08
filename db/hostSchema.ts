/**
 * Schema for a HOST database — created the first time this app hosts a
 * campaign. Lives entirely on the DM's (or whoever is hosting's) machine.
 * Every row that belongs to a specific user or campaign carries the
 * relevant foreign key so the server layer can enforce membership checks
 * before returning or accepting any data (see server auth/session layer).
 */
export const HOST_SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  dm_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- Bumped to "now" on every note/folder create/update/delete (see
  -- campaignService.ts) — deliberately NOT derived from those rows' own
  -- updated_at at read time, since a deletion leaves no row behind to derive
  -- a "content changed" signal from. Used only for cross-device content sync
  -- version comparisons (see src/main/campaignContentSync.ts); NULL until
  -- this campaign's content is ever synced.
  content_version TEXT
);

CREATE TABLE IF NOT EXISTS campaign_members (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('dm', 'player')),
  joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (campaign_id, user_id)
);

-- Singleton (id is always 1) — which campaign the DM currently has open.
-- Connecting players auto-join whatever this points at rather than picking
-- from a list themselves; the DM decides what "the table" is, not each
-- player individually. Deliberately NOT a foreign key against campaigns(id)
-- despite looking like it should be one: once a vault folder is configured,
-- campaigns live as files (see vaultStore.ts's CampaignFileRepo) and never
-- get a row in this table at all, so a real FK here throws "FOREIGN KEY
-- constraint failed" the moment a vault-mode campaign is set active — this
-- pointer is plain local app state referencing whichever id is currently
-- "the table," not campaign content that SQLite needs to guarantee exists.
CREATE TABLE IF NOT EXISTS host_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  active_campaign_id TEXT
);

-- Folders organize notes into a tree, scoped to the same 'dm'/'shared'
-- visibility split as notes (a folder's own visibility, not its contents'
-- individual notes, gates who sees it) so the two note sections in the
-- sidebar (Shared Notes / DM Only) each get their own independent tree.
-- Deleting a folder deletes everything beneath it (sub-folders and notes),
-- recursively — see FolderRepo.remove.
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  author_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  parent_folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  visibility TEXT NOT NULL DEFAULT 'dm' CHECK (visibility IN ('dm', 'shared', 'private')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_folders_campaign ON folders(campaign_id);
CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(parent_folder_id);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  author_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body_markdown TEXT NOT NULL DEFAULT '',
  -- 'dm' notes are only ever returned to their author (the DM); 'shared'
  -- notes are returned to every campaign member. Enforced server-side.
  visibility TEXT NOT NULL DEFAULT 'dm' CHECK (visibility IN ('dm', 'shared', 'private')),
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  -- JSON array of userIds the author has granted edit access to (title/body
  -- only — visibility, folder, and this list itself stay author-only).
  -- Meaningless on a 'dm'-visibility note since only the author can ever see it.
  editor_user_ids TEXT NOT NULL DEFAULT '[]',
  -- Author-only, purely a display convenience (see NoteTreeSection.tsx's Pinned section) — doesn't gate visibility or editing.
  pinned INTEGER NOT NULL DEFAULT 0,
  -- Set only for a note that's actually a session-deck scene (see
  -- shared/sessionDeck.ts) — no FK (session_decks is defined after this
  -- table, and deleting a deck cleans up its scene notes explicitly in
  -- campaignService rather than relying on cascade). Marks this note as
  -- (a) hidden from the normal note sidebar tree and (b) subject to
  -- ::-prefixed DM-only-line stripping for non-DM readers, on every read
  -- path, not just the session-deck one.
  scene_deck_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_notes_campaign ON notes(campaign_id);
CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id);

-- The campaign-facing copy of a character, created when a player pairs a
-- locally-owned character (see localSchema.ts) to this campaign.
-- campaign_id is deliberately NOT a foreign key against campaigns(id):
-- characters/initiative/messages always stay in SQLite regardless of vault
-- mode, but campaigns themselves switch to file-backed storage the moment a
-- vault folder is configured (see vaultStore.ts's CampaignFileRepo) and
-- never get a row in this database's own campaigns table — a real FK here
-- throws "FOREIGN KEY constraint failed" the moment a vault-mode campaign is
-- used, same as host_state's active_campaign_id (see hostDb.ts).
CREATE TABLE IF NOT EXISTS characters (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sheet_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_characters_campaign ON characters(campaign_id);

-- One row per DM-authored session deck (see shared/sessionDeck.ts) — scenes
-- are always read/written as one whole array, never individually, so they're
-- kept as one JSON blob rather than a child table (same reasoning as
-- campaign_calendars' config_json). campaign_id is NOT a foreign key, same
-- reasoning as characters/initiative_entries/messages above.
CREATE TABLE IF NOT EXISTS session_decks (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  title TEXT NOT NULL,
  scenes_json TEXT NOT NULL DEFAULT '[]',
  -- NULL until the DM presents this deck for the first time — players never
  -- see a deck (or its scenes) that hasn't gone live at least once, so
  -- future-session prep doesn't leak early. Once set, stays set even after
  -- presenting stops, so past sessions stay browsable (see the offline-style
  -- "go back and view what happened" requirement this feature started from).
  presented_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_session_decks_campaign ON session_decks(campaign_id);

CREATE TABLE IF NOT EXISTS initiative_entries (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  label TEXT NOT NULL,
  initiative_score INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  linked_character_id TEXT REFERENCES characters(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_initiative_campaign ON initiative_entries(campaign_id);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  -- 'party': the whole table, DM included. 'whisper': DM <-> one player
  -- only (recipient_user_id is that player from the DM's side, or the DM
  -- from a player's side). Both rules are enforced by the server's channel
  -- membership logic (see messageRepo.ts/campaignService.ts), not by this
  -- schema alone.
  channel TEXT NOT NULL CHECK (channel IN ('party', 'whisper')),
  sender_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_messages_campaign_channel ON messages(campaign_id, channel);

-- One calendar per campaign — config_json holds the whole CalendarConfig
-- (months/weekdays/eras/current date/etc, see shared/calendar.ts) as a
-- single document, same reasoning as characters.sheet_json: it's edited and
-- read as one whole shape, never queried by individual field. campaign_id is
-- deliberately NOT a foreign key against campaigns(id), same as
-- characters/initiative_entries/messages — see the comment above the
-- characters table.
CREATE TABLE IF NOT EXISTS campaign_calendars (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL UNIQUE,
  config_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_calendars_campaign ON campaign_calendars(campaign_id);

-- The vehicles a campaign is tracking (see shared/vehicles.ts): one JSON
-- document per campaign, DM-written and member-read, like campaign_calendars
-- (and, like it, campaign_id is deliberately not a foreign key).
-- The Combat tab's battle map for a campaign (see shared/battleMap.ts): grid,
-- map image (a data URL), token positions, fog and spell shapes, as one JSON
-- document. DM-only; players are sent a stripped copy live while hosting.
CREATE TABLE IF NOT EXISTS campaign_battlemaps (
  campaign_id TEXT PRIMARY KEY,
  map_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The campaign's quest log (see shared/quests.ts): one JSON document per campaign, DM-written; players read only
-- the quests marked shared. Like campaign_vehicles, campaign_id is deliberately not a foreign key.
CREATE TABLE IF NOT EXISTS campaign_quests (
  campaign_id TEXT PRIMARY KEY,
  quests_json TEXT NOT NULL DEFAULT '{"quests":[]}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The party stash (see shared/stash.ts): one JSON document per campaign that anyone at the table changes, one
-- change at a time. Like campaign_quests, campaign_id is deliberately not a foreign key.
CREATE TABLE IF NOT EXISTS campaign_stash (
  campaign_id TEXT PRIMARY KEY,
  stash_json TEXT NOT NULL DEFAULT '{"items":[],"coins":{}}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The session log (see shared/sessionLog.ts): one JSON document per hosted session per campaign, written by the DM's
-- app as the session goes; ended_at stays NULL until it's over. Not a foreign key, like campaign_stash.
CREATE TABLE IF NOT EXISTS campaign_session_logs (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  log_json TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_campaign_session_logs_campaign ON campaign_session_logs(campaign_id);

-- Shared collections (see shared/boards.ts): one JSON document per campaign that anyone at the table changes, one
-- change at a time. Not a foreign key, like campaign_stash.
CREATE TABLE IF NOT EXISTS campaign_boards (
  campaign_id TEXT PRIMARY KEY,
  boards_json TEXT NOT NULL DEFAULT '{"boards":[]}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The reputation tracker (see shared/reputation.ts): one JSON document per campaign, DM-written; players read only the
-- shown entries, without the DM's notes.
CREATE TABLE IF NOT EXISTS campaign_reputation (
  campaign_id TEXT PRIMARY KEY,
  reputation_json TEXT NOT NULL DEFAULT '{"entries":[]}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The campaign's maps (see shared/worldMap.ts): their pins, party, trail and fog as one JSON document, DM-written;
-- players read the maps and pins shown to them.
CREATE TABLE IF NOT EXISTS campaign_maps (
  campaign_id TEXT PRIMARY KEY,
  maps_json TEXT NOT NULL DEFAULT '{"maps":[]}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Each map's picture (a data URL), apart as it's big and only fetched when it changes, with the copy players get
-- while the map is under fog: the fog burned in by the DM's app, so nothing under it ever leaves the DM's computer.
CREATE TABLE IF NOT EXISTS campaign_map_images (
  campaign_id TEXT NOT NULL,
  map_id TEXT NOT NULL,
  image TEXT,
  player_image TEXT,
  PRIMARY KEY (campaign_id, map_id)
);

-- A single world map per campaign, from before there could be several; never released, so nothing to keep.
DROP TABLE IF EXISTS campaign_worldmap;

CREATE TABLE IF NOT EXISTS campaign_vehicles (
  campaign_id TEXT PRIMARY KEY,
  vehicles_json TEXT NOT NULL DEFAULT '{"vehicles":[]}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Content packs the DM has enabled for a campaign (see shared/content/schema.ts
-- and docs/homebrew-engine.md, phase 5). Each row holds its own copy of the
-- pack as enabled — the campaign keeps that version until the DM explicitly
-- updates it, so editing or re-importing a pack in the DM's library never
-- changes a running campaign by surprise. Every member reads these (they're
-- sent to players with the rest of the campaign); only the DM writes.
-- 'position' is enable order, which is also pack load order. campaign_id is
-- deliberately NOT a foreign key, same reasoning as campaign_calendars.
CREATE TABLE IF NOT EXISTS campaign_packs (
  campaign_id TEXT NOT NULL,
  pack_id TEXT NOT NULL,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  pack_json TEXT NOT NULL,
  position INTEGER NOT NULL,
  enabled_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (campaign_id, pack_id)
);
`
