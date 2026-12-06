import { useEffect, useMemo, useRef, useState } from 'react'
import type { Campaign, CampaignSnapshot, CharacterSheet, Folder, Note } from '@shared/ipc'
import type { CharacterNote, CharacterNoteFolder, CharacterSheetData } from '@shared/dnd5e'
import type { SessionDeck } from '@shared/sessionDeck'
import type { ContentPack } from '@shared/content/schema'
import { playSfx } from '../audio/soundEffects'

/** The character you last had open on this device, opened again next time. */
const LAST_CHARACTER_KEY = 'gb-last-character'

export type PlayerTabRef = { kind: 'character'; id: string } | { kind: 'note'; id: string }

function sameTab(a: PlayerTabRef, b: PlayerTabRef): boolean {
  return a.kind === b.kind && a.id === b.id
}

type Visibility = 'dm' | 'shared' | 'private'
interface PrivateStore {
  notes: CharacterNote[]
  folders: CharacterNoteFolder[]
}

/** Who a private note's author is while your account id isn't known (signed out, no internet): they're always yours. */
export const OFFLINE_ME = 'me'

const NO_NOTES: CharacterNote[] = []
const NO_FOLDERS: CharacterNoteFolder[] = []

/** A character's private note, in the shape the note tree and editor take. */
function asNote(n: CharacterNote, campaignId: string, authorUserId: string): Note {
  return { ...n, campaignId, authorUserId, authorDisplayName: '', visibility: 'private', editorUserIds: [], sceneDeckId: null }
}

function asFolder(f: CharacterNoteFolder, campaignId: string, authorUserId: string): Folder {
  return { ...f, campaignId, authorUserId, authorDisplayName: '', visibility: 'private' }
}

function toCharacterNote(n: Note): CharacterNote {
  return { id: n.id, title: n.title, bodyMarkdown: n.bodyMarkdown, folderId: n.folderId, pinned: n.pinned, createdAt: n.createdAt, updatedAt: n.updatedAt }
}

function toCharacterFolder(f: Folder): CharacterNoteFolder {
  return { id: f.id, name: f.name, parentFolderId: f.parentFolderId, createdAt: f.createdAt, updatedAt: f.updatedAt }
}

/**
 * Mirrors useNotesWorkspace's shape but for the player side, where the
 * sidebar mixes two different kinds of "files" — your own characters
 * (always available, local, campaign-independent) and the connected
 * table's campaigns/notes — sharing one tab strip between them,
 * Obsidian-style. Also owns campaign discovery/joining for the connected
 * host, since that's what decides which notes are even in scope.
 */
export function usePlayerWorkspace(sessionId: string | undefined, myUserId: string | null = null) {
  const [characters, setCharacters] = useState<CharacterSheet[] | null>(null)
  const [activeCampaign, setActiveCampaign] = useState<Campaign | null>(null)
  // What the DM's campaign holds. Private notes live in the character instead (see `privateStore`).
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [folders, setFolders] = useState<Folder[] | null>(null)
  const [sessionDecks, setSessionDecks] = useState<SessionDeck[] | null>(null)
  // The content packs the DM enabled for the active campaign (live, or from the offline snapshot) — what this
  // player's sheets derive with while the campaign is open. null with no campaign open.
  const [campaignPacks, setCampaignPacks] = useState<ContentPack[] | null>(null)
  const packsSignatureRef = useRef('')
  const [error, setError] = useState<string | null>(null)
  const [tabs, setTabs] = useState<PlayerTabRef[]>([])
  const [activeTab, setActiveTabState] = useState<PlayerTabRef | null>(null)
  // Sticky across tab switches — unlike activeTab/activeCharacter (which go
  // null the moment you switch to a note tab), this is what the DM/other
  // players should keep seeing: whichever character you had open most
  // recently, not "nothing" just because you're reading a note right now.
  const [lastCharacterId, setLastCharacterId] = useState<string | null>(null)
  // Offline snapshots — a read-only fallback for a joined campaign when the
  // DM isn't currently hosting. `isOffline` is true only while viewing a
  // cached snapshot (never while actually connected); `offlineSyncedAt` is
  // that snapshot's timestamp, for the "as of" label in the UI.
  const [offlineSnapshots, setOfflineSnapshots] = useState<CampaignSnapshot[] | null>(null)
  const [isOffline, setIsOffline] = useState(false)
  const [offlineSyncedAt, setOfflineSyncedAt] = useState<string | null>(null)

  // Auto-dismiss — an error toast that sits there forever just gets in the
  // way of the sidebar/editor beneath it once you've read it.
  useEffect(() => {
    if (!error) return
    playSfx('invalidAction')
    const timer = setTimeout(() => setError(null), 5000)
    return () => clearTimeout(timer)
  }, [error])

  useEffect(() => {
    refreshCharacters()
    refreshOfflineSnapshots()
  }, [])

  useEffect(() => {
    setActiveCampaign(null)
    setIsOffline(false)
    setOfflineSyncedAt(null)
    if (!sessionId) return
    resyncActiveCampaign(sessionId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  useEffect(() => {
    if (isOffline) return
    if (!activeCampaign) {
      setNotes(null)
      setFolders(null)
      setSessionDecks(null)
      setCampaignPacks(null)
      packsSignatureRef.current = ''
      return
    }
    refreshNotes(activeCampaign)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, activeCampaign?.id, isOffline])

  useEffect(() => {
    if (!activeCampaign || isOffline) return
    const campaign = activeCampaign
    return window.goblin.campaigns.onChanged((event) => {
      if (event.campaignId === campaign.id) refreshNotes(campaign)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCampaign?.id, isOffline])

  // Live push for when the DM switches their active campaign after we've
  // already connected — used to require the manual "Sync" button.
  useEffect(() => {
    if (!sessionId) return
    return window.goblin.campaigns.onActiveChanged(() => resyncActiveCampaign(sessionId))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  // Records whichever character tab you last had open — deliberately never
  // cleared just because you switched to a note tab, so the table's view of
  // "who you're playing" survives you reading/writing notes.
  useEffect(() => {
    if (activeTab?.kind !== 'character') return
    setLastCharacterId(activeTab.id)
    try {
      localStorage.setItem(LAST_CHARACTER_KEY, activeTab.id)
    } catch {
      /* not remembered */
    }
  }, [activeTab])

  /** Runs once at startup (see the mount effect below): opens the character you last had open on this device, else the most recently updated one (characters come back in that order), instead of landing on an empty state. */
  function refreshCharacters(): void {
    window.goblin.characters.list().then((result) => {
      if (!result.ok) {
        setError(result.error)
        return
      }
      setCharacters(result.data)
      if (result.data.length > 0) {
        const last = localStorage.getItem(LAST_CHARACTER_KEY)
        openTab({ kind: 'character', id: result.data.find((c) => c.id === last)?.id ?? result.data[0].id })
      }
    })
  }

  /** Auto-joins whatever campaign the DM currently has active, rather than making you pick one — the DM decides what "the table" is. Also used by the live active-campaign-changed push, and by the manual "Sync" button as a fallback. */
  function resyncActiveCampaign(addr: string): void {
    setError(null)
    window.goblin.campaigns.joinActive(addr).then((result) => {
      if (!result.ok) {
        setError(result.error)
        setActiveCampaign(null)
        return
      }
      setActiveCampaign(result.data)
    })
  }

  /** Also writes through to the offline snapshot cache once all three lists land — see the `snapshots` IPC surface — so this campaign (including its session decks) stays browsable read-only once the DM stops hosting. */
  function refreshNotes(campaign: Campaign): void {
    const campaignId = campaign.id
    Promise.all([
      window.goblin.notes.list(campaignId, sessionId),
      window.goblin.folders.list(campaignId, sessionId),
      window.goblin.sessionDecks.list(campaignId, sessionId),
      window.goblin.campaignPacks.list(campaignId, sessionId)
    ]).then(([notesResult, foldersResult, decksResult, packsResult]) => {
      if (!notesResult.ok) {
        setError(notesResult.error)
        return
      }
      setNotes(notesResult.data)
      if (!foldersResult.ok) {
        setError(foldersResult.error)
        return
      }
      setFolders(foldersResult.data)
      // Session decks are a newer, less essential part of this snapshot —
      // don't let a failure here (e.g. an older host that hasn't restarted
      // since this feature shipped) block notes/folders from still caching.
      const decks = decksResult.ok ? decksResult.data : []
      setSessionDecks(decks)
      // Same for content packs — an older host without them just means none.
      const packs = packsResult.ok ? packsResult.data.map((p) => p.pack) : []
      // Every refresh re-lists the packs; when they're unchanged, keep the old list so sheets aren't re-derived.
      const signature = packsResult.ok ? packsResult.data.map((p) => `${p.pack.id}@${p.pack.version}@${p.updatedAt}`).join('|') : ''
      if (signature !== packsSignatureRef.current || !packsResult.ok) {
        packsSignatureRef.current = signature
        setCampaignPacks(packs)
      }
      window.goblin.snapshots.save(campaign, notesResult.data, foldersResult.data, decks, packs).then(refreshOfflineSnapshots)
    })
  }

  /** Every campaign previously cached while connected — shown as an "Offline" fallback for when the DM isn't currently hosting. */
  function refreshOfflineSnapshots(): void {
    window.goblin.snapshots.list().then((result) => {
      if (result.ok) setOfflineSnapshots(result.data)
    })
  }

  /** Opens a cached snapshot read-only — the last-known state of a joined campaign, for browsing while the DM isn't hosting. */
  function openOfflineCampaign(campaignId: string): void {
    setError(null)
    window.goblin.snapshots.get(campaignId).then((result) => {
      if (!result.ok || !result.data) {
        setError(result.ok ? "That campaign hasn't been synced yet." : result.error)
        return
      }
      setIsOffline(true)
      setOfflineSyncedAt(result.data.syncedAt)
      setActiveCampaign(result.data.campaign)
      setNotes(result.data.notes)
      setFolders(result.data.folders)
      setSessionDecks(result.data.sessionDecks ?? [])
      setCampaignPacks(result.data.packs ?? [])
      packsSignatureRef.current = ''
    })
  }

  /** Leaves the currently-viewed offline snapshot, back to the "pick a cached campaign" list — the only way out otherwise being an actual live reconnect. */
  function closeOfflineCampaign(): void {
    setIsOffline(false)
    setOfflineSyncedAt(null)
    setActiveCampaign(null)
    setNotes(null)
    setFolders(null)
    setSessionDecks(null)
    setCampaignPacks(null)
    packsSignatureRef.current = ''
    setTabs((prev) => prev.filter((t) => t.kind !== 'note'))
    setActiveTabState((current) => (current?.kind === 'note' ? null : current))
  }

  /** Forgets a cached campaign — just the local read-only copy (nothing on the DM's actual host). Closes it first if it's the one currently being viewed offline, since its data is about to disappear out from under the open tabs. */
  function deleteOfflineCampaign(campaignId: string): void {
    if (isOffline && activeCampaign?.id === campaignId) closeOfflineCampaign()
    window.goblin.snapshots.remove(campaignId).then((result) => {
      if (!result.ok) {
        setError(result.error)
        return
      }
      refreshOfflineSnapshots()
    })
  }


  function openTab(ref: PlayerTabRef): void {
    setTabs((prev) => (prev.some((t) => sameTab(t, ref)) ? prev : [...prev, ref]))
    setActiveTabState(ref)
  }

  /** Wikilink navigation replaces the active tab's slot (or `from`'s — the tab whose link was followed) instead of always adding a new one (the "preview tab" pattern) — switches to the target's existing tab instead of duplicating it if it's already open. Explicit "open in new tab" still goes through openTab. */
  function navigateToNote(noteId: string, from: PlayerTabRef | null = activeTab): void {
    const ref: PlayerTabRef = { kind: 'note', id: noteId }
    setTabs((prev) => {
      if (prev.some((t) => sameTab(t, ref))) return prev
      if (!from || !prev.some((t) => sameTab(t, from))) return [...prev, ref]
      return prev.map((t) => (sameTab(t, from) ? ref : t))
    })
    setActiveTabState(ref)
  }

  function closeTab(ref: PlayerTabRef): void {
    setTabs((prev) => {
      const next = prev.filter((t) => !sameTab(t, ref))
      setActiveTabState((current) =>
        current && sameTab(current, ref) ? (next[next.length - 1] ?? null) : current
      )
      return next
    })
  }

  /** Drag-and-drop tab reordering, for the classic screens' tab strip — moves `dragged` to sit just before `target`. A no-op if either ref isn't currently an open tab. */
  function moveTab(dragged: PlayerTabRef, target: PlayerTabRef): void {
    if (sameTab(dragged, target)) return
    setTabs((prev) => {
      if (!prev.some((t) => sameTab(t, dragged)) || !prev.some((t) => sameTab(t, target))) return prev
      const withoutDragged = prev.filter((t) => !sameTab(t, dragged))
      const targetIndex = withoutDragged.findIndex((t) => sameTab(t, target))
      return [...withoutDragged.slice(0, targetIndex), dragged, ...withoutDragged.slice(targetIndex)]
    })
  }

  async function createCharacter(name: string, sheet: CharacterSheetData): Promise<void> {
    setError(null)
    const result = await window.goblin.characters.create(name, sheet)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setCharacters((prev) => (prev ? [result.data, ...prev] : [result.data]))
    openTab({ kind: 'character', id: result.data.id })
  }

  async function saveCharacter(id: string, patch: Partial<CharacterSheetData> & { name?: string }): Promise<void> {
    const result = await window.goblin.characters.update(id, patch)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setCharacters((prev) => prev?.map((c) => (c.id === id ? result.data : c)) ?? prev)
  }

  async function deleteCharacter(id: string): Promise<void> {
    const result = await window.goblin.characters.remove(id)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setCharacters((prev) => prev?.filter((c) => c.id !== id) ?? prev)
    closeTab({ kind: 'character', id })
  }

  // Private notes: kept in the character you're playing (see privateStore below), the rest in the DM's campaign.
  // The latest of `characters`, for edits that chain across awaits (a folder pasted note by note).
  const charactersRef = useRef(characters)
  charactersRef.current = characters
  // The private notes last written per character, and that character's updatedAt once the write landed: edits come
  // faster than a sheet round-trips, so each builds on these instead of a sheet that hasn't caught up yet.
  const privateRef = useRef(new Map<string, { store: PrivateStore; pending: number; seenAt: string }>())

  /** The character private notes go in: the one open, else the one last open. */
  function noteCharacter(): CharacterSheet | null {
    const id = activeTab?.kind === 'character' ? activeTab.id : lastCharacterId
    return charactersRef.current?.find((c) => c.id === id) ?? null
  }

  function storeOf(c: CharacterSheet): PrivateStore {
    const kept = privateRef.current.get(c.id)
    if (kept && (kept.pending > 0 || c.updatedAt <= kept.seenAt)) return kept.store
    return { notes: c.privateNotes ?? NO_NOTES, folders: c.privateFolders ?? NO_FOLDERS }
  }

  /** Writes the playing character's private notes. Works offline: they're yours, not the DM's. */
  async function writePrivate(update: (store: PrivateStore) => PrivateStore): Promise<boolean> {
    const c = noteCharacter()
    if (!c) {
      setError('Open one of your characters first: private notes are kept with them.')
      return false
    }
    const store = update(storeOf(c))
    const kept = privateRef.current.get(c.id)
    privateRef.current.set(c.id, { store, pending: (kept?.pending ?? 0) + 1, seenAt: kept?.seenAt ?? c.updatedAt })
    const patch = { privateNotes: store.notes, privateFolders: store.folders }
    setCharacters((prev) => prev?.map((x) => (x.id === c.id ? { ...x, ...patch } : x)) ?? prev)
    const result = await window.goblin.characters.update(c.id, patch)
    const now = privateRef.current.get(c.id)!
    now.pending -= 1
    if (!result.ok) {
      setError(result.error)
      return false
    }
    if (now.pending === 0) {
      now.seenAt = result.data.updatedAt
      setCharacters((prev) => prev?.map((x) => (x.id === c.id ? result.data : x)) ?? prev)
    }
    return true
  }

  function ownNote(id: string): CharacterNote | undefined {
    const c = noteCharacter()
    return c ? storeOf(c).notes.find((n) => n.id === id) : undefined
  }

  function ownFolder(id: string): CharacterNoteFolder | undefined {
    const c = noteCharacter()
    return c ? storeOf(c).folders.find((f) => f.id === id) : undefined
  }

  /** Private notes still in the DM's campaign (from before they moved into characters) go into the character being played, then leave the campaign. */
  const movingRef = useRef(false)
  useEffect(() => {
    if (isOffline || !activeCampaign || !notes || !folders || movingRef.current || !noteCharacter()) return
    const oldNotes = notes.filter((n) => n.visibility === 'private' && !n.sceneDeckId)
    const oldFolders = folders.filter((f) => f.visibility === 'private')
    if (!oldNotes.length && !oldFolders.length) return
    const campaignId = activeCampaign.id
    movingRef.current = true
    void (async () => {
      try {
        const ok = await writePrivate((s) => ({
          notes: [...s.notes, ...oldNotes.filter((n) => !s.notes.some((x) => x.id === n.id)).map(toCharacterNote)],
          folders: [...s.folders, ...oldFolders.filter((f) => !s.folders.some((x) => x.id === f.id)).map(toCharacterFolder)]
        }))
        if (!ok) return
        for (const n of oldNotes) await window.goblin.notes.remove(campaignId, n.id, sessionId)
        for (const f of oldFolders) await window.goblin.folders.remove(campaignId, f.id, sessionId)
        setNotes((prev) => prev?.filter((n) => !oldNotes.some((o) => o.id === n.id)) ?? prev)
        setFolders((prev) => prev?.filter((f) => !oldFolders.some((o) => o.id === f.id)) ?? prev)
      } finally {
        movingRef.current = false
        // A list fetched while they were moving can land after, still holding them: fetch it fresh.
        refreshNotes(activeCampaign)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, folders, characters === null, lastCharacterId, isOffline])

  async function createNote(
    visibility: Visibility,
    folderId: string | null = null,
    title: string = 'Untitled',
    bodyMarkdown: string = '',
    open: boolean = true
  ): Promise<string | undefined> {
    if (visibility === 'private') {
      const now = new Date().toISOString()
      const note: CharacterNote = { id: crypto.randomUUID(), title, bodyMarkdown, folderId, pinned: false, createdAt: now, updatedAt: now }
      if (!(await writePrivate((s) => ({ ...s, notes: [note, ...s.notes] })))) return undefined
      if (open) openTab({ kind: 'note', id: note.id })
      return note.id
    }
    if (!activeCampaign || !guardOnline()) return undefined
    setError(null)
    const result = await window.goblin.notes.create(
      activeCampaign.id,
      { title, bodyMarkdown, visibility, folderId },
      sessionId
    )
    if (!result.ok) {
      setError(result.error)
      return undefined
    }
    setNotes((prev) => (prev ? [result.data, ...prev] : [result.data]))
    if (open) openTab({ kind: 'note', id: result.data.id })
    return result.data.id
  }

  async function saveNote(
    id: string,
    patch: {
      title?: string
      bodyMarkdown?: string
      folderId?: string | null
      visibility?: Visibility
      editorUserIds?: string[]
      pinned?: boolean
    }
  ): Promise<void> {
    const own = ownNote(id)
    if (own && patch.visibility && patch.visibility !== 'private') {
      // Out of Private Notes: it goes into the DM's campaign (which gives it a new id).
      if (!activeCampaign || !guardOnline()) return
      const result = await window.goblin.notes.create(
        activeCampaign.id,
        { title: patch.title ?? own.title, bodyMarkdown: patch.bodyMarkdown ?? own.bodyMarkdown, visibility: patch.visibility, folderId: patch.folderId ?? null },
        sessionId
      )
      if (!result.ok) {
        setError(result.error)
        return
      }
      setNotes((prev) => (prev ? [result.data, ...prev] : [result.data]))
      await writePrivate((s) => ({ ...s, notes: s.notes.filter((n) => n.id !== id) }))
      const moved: PlayerTabRef = { kind: 'note', id: result.data.id }
      setTabs((prev) => prev.map((t) => (t.kind === 'note' && t.id === id ? moved : t)))
      setActiveTabState((current) => (current?.kind === 'note' && current.id === id ? moved : current))
      return
    }
    if (own) {
      const { title, bodyMarkdown, folderId, pinned } = patch
      const changes = { ...(title !== undefined && { title }), ...(bodyMarkdown !== undefined && { bodyMarkdown }), ...(folderId !== undefined && { folderId }), ...(pinned !== undefined && { pinned }) }
      const now = new Date().toISOString()
      await writePrivate((s) => ({ ...s, notes: s.notes.map((n) => (n.id === id ? { ...n, ...changes, updatedAt: now } : n)) }))
      return
    }
    const source = notes?.find((n) => n.id === id)
    if (source && patch.visibility === 'private' && source.visibility !== 'private' && noteCharacter()) {
      // Into Private Notes: it leaves the DM's campaign for the character (keeping its id, so its tab stays open).
      if (!activeCampaign || !guardOnline()) return
      const moved = { ...toCharacterNote(source), ...(patch.folderId !== undefined && { folderId: patch.folderId }), updatedAt: new Date().toISOString() }
      if (!(await writePrivate((s) => ({ ...s, notes: [moved, ...s.notes] })))) return
      const removed = await window.goblin.notes.remove(activeCampaign.id, id, sessionId)
      if (!removed.ok) setError(removed.error)
      setNotes((prev) => prev?.filter((n) => n.id !== id) ?? prev)
      return
    }
    if (!activeCampaign || !guardOnline()) return
    const result = await window.goblin.notes.update(activeCampaign.id, id, patch, sessionId)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setNotes((prev) => prev?.map((n) => (n.id === id ? result.data : n)) ?? prev)
  }

  async function deleteNote(id: string): Promise<void> {
    if (ownNote(id)) {
      if (!(await writePrivate((s) => ({ ...s, notes: s.notes.filter((n) => n.id !== id) })))) return
      closeTab({ kind: 'note', id })
      // A copy the DM still has (from before notes moved into characters) goes too, or it would show again.
      if (activeCampaign && !isOffline && notes?.some((n) => n.id === id)) {
        void window.goblin.notes.remove(activeCampaign.id, id, sessionId)
        setNotes((prev) => prev?.filter((n) => n.id !== id) ?? prev)
      }
      return
    }
    if (!activeCampaign || !guardOnline()) return
    const result = await window.goblin.notes.remove(activeCampaign.id, id, sessionId)
    // Not found: it's already gone, so it goes from here too.
    if (!result.ok && !result.error.startsWith('Note not found')) {
      setError(result.error)
      return
    }
    setNotes((prev) => prev?.filter((n) => n.id !== id) ?? prev)
    closeTab({ kind: 'note', id })
  }

  async function createFolder(
    visibility: Visibility,
    name: string,
    parentFolderId: string | null = null
  ): Promise<string | undefined> {
    if (visibility === 'private') {
      const now = new Date().toISOString()
      const folder: CharacterNoteFolder = { id: crypto.randomUUID(), name, parentFolderId, createdAt: now, updatedAt: now }
      return (await writePrivate((s) => ({ ...s, folders: [...s.folders, folder] }))) ? folder.id : undefined
    }
    if (!activeCampaign || !guardOnline()) return undefined
    setError(null)
    const result = await window.goblin.folders.create(
      activeCampaign.id,
      { name, visibility, parentFolderId },
      sessionId
    )
    if (!result.ok) {
      setError(result.error)
      return undefined
    }
    setFolders((prev) => (prev ? [...prev, result.data] : [result.data]))
    return result.data.id
  }

  async function renameFolder(folderId: string, name: string): Promise<void> {
    if (ownFolder(folderId)) {
      const now = new Date().toISOString()
      await writePrivate((s) => ({ ...s, folders: s.folders.map((f) => (f.id === folderId ? { ...f, name, updatedAt: now } : f)) }))
      return
    }
    if (!activeCampaign || !guardOnline()) return
    const result = await window.goblin.folders.update(activeCampaign.id, folderId, { name }, sessionId)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setFolders((prev) => prev?.map((f) => (f.id === folderId ? result.data : f)) ?? prev)
  }

  async function moveFolder(
    folderId: string,
    parentFolderId: string | null,
    visibility?: Visibility
  ): Promise<void> {
    const own = ownFolder(folderId)
    const dmFolder = folders?.find((f) => f.id === folderId)
    if ((own && visibility && visibility !== 'private') || (dmFolder && visibility === 'private' && dmFolder.visibility !== 'private' && noteCharacter())) {
      // shortcut: a whole folder doesn't cross between the campaign and the character; copy-paste does. Upgrade if asked for.
      setError('Copy and paste a folder to move it between Party and Private Notes.')
      return
    }
    if (own) {
      const now = new Date().toISOString()
      await writePrivate((s) => ({ ...s, folders: s.folders.map((f) => (f.id === folderId ? { ...f, parentFolderId, updatedAt: now } : f)) }))
      return
    }
    if (!activeCampaign || !guardOnline()) return
    const result = await window.goblin.folders.update(
      activeCampaign.id,
      folderId,
      { parentFolderId, ...(visibility ? { visibility } : {}) },
      sessionId
    )
    if (!result.ok) {
      setError(result.error)
      return
    }
    setFolders((prev) => prev?.map((f) => (f.id === folderId ? result.data : f)) ?? prev)
  }

  async function deleteFolder(folderId: string): Promise<void> {
    if (ownFolder(folderId)) {
      // What was in it moves up to the top, as in the campaign.
      await writePrivate((s) => ({
        notes: s.notes.map((n) => (n.folderId === folderId ? { ...n, folderId: null } : n)),
        folders: s.folders.filter((f) => f.id !== folderId).map((f) => (f.parentFolderId === folderId ? { ...f, parentFolderId: null } : f))
      }))
      return
    }
    if (!activeCampaign || !guardOnline()) return
    const result = await window.goblin.folders.remove(activeCampaign.id, folderId, sessionId)
    if (!result.ok && !result.error.startsWith('Folder not found')) {
      setError(result.error)
      return
    }
    refreshNotes(activeCampaign)
  }

  /** Copy-paste for a single note. */
  async function duplicateNote(
    sourceId: string,
    targetFolderId: string | null,
    targetVisibility: Visibility
  ): Promise<void> {
    const source = allNotes?.find((n) => n.id === sourceId)
    if (!source) return
    if (targetVisibility === 'private') {
      const now = new Date().toISOString()
      const copy: CharacterNote = { id: crypto.randomUUID(), title: source.title, bodyMarkdown: source.bodyMarkdown, folderId: targetFolderId, pinned: false, createdAt: now, updatedAt: now }
      await writePrivate((s) => ({ ...s, notes: [copy, ...s.notes] }))
      return
    }
    if (!activeCampaign || !guardOnline()) return
    setError(null)
    const result = await window.goblin.notes.create(
      activeCampaign.id,
      { title: source.title, bodyMarkdown: source.bodyMarkdown, visibility: targetVisibility, folderId: targetFolderId },
      sessionId
    )
    if (!result.ok) {
      setError(result.error)
      return
    }
    setNotes((prev) => (prev ? [result.data, ...prev] : [result.data]))
  }

  /** Copy-paste for a folder — recursively duplicates its whole subtree under the new parent, from a stable snapshot of notes/folders taken when called. */
  async function duplicateFolder(
    sourceId: string,
    targetParentId: string | null,
    targetVisibility: Visibility
  ): Promise<void> {
    if (targetVisibility !== 'private' && (!activeCampaign || !guardOnline())) return
    const sourceFolders = allFolders ?? []
    const sourceNotes = allNotes ?? []
    const source = sourceFolders.find((f) => f.id === sourceId)
    if (!source) return

    async function copySubtree(folderId: string, parentId: string | null): Promise<void> {
      const original = sourceFolders.find((f) => f.id === folderId)
      if (!original) return
      const newId = await createFolder(targetVisibility, original.name, parentId)
      if (!newId) return
      for (const child of sourceFolders.filter((f) => f.parentFolderId === folderId)) {
        await copySubtree(child.id, newId)
      }
      for (const note of sourceNotes.filter((n) => n.folderId === folderId)) {
        await duplicateNote(note.id, newId, targetVisibility)
      }
    }

    await copySubtree(source.id, targetParentId)
  }

  /** Every mutation below goes through this first — an offline snapshot is read-only, so calls simply no-op with an explanatory error rather than pretending to save. */
  function guardOnline(): boolean {
    if (isOffline) {
      setError("You're viewing an offline snapshot — connect to the DM to make changes.")
      return false
    }
    return true
  }

  const activeCharacter =
    activeTab?.kind === 'character' ? (characters?.find((c) => c.id === activeTab.id) ?? null) : null
  // What the table should be told you're playing — falls back to the last
  // character tab you had open (see the effect above) when you're currently
  // on a note tab, instead of announcing "nothing selected."
  const lastActiveCharacter = activeCharacter ?? characters?.find((c) => c.id === lastCharacterId) ?? null
  // The campaign's notes plus the private ones kept in the character being played.
  const own = lastActiveCharacter ? storeOf(lastActiveCharacter) : null
  const ownCampaignId = activeCampaign?.id ?? ''
  const allNotes = useMemo(
    // A note in both (the DM's copy not gone yet) shows once: the character's.
    () => (own ? [...(notes ?? []).filter((n) => !own.notes.some((o) => o.id === n.id)), ...own.notes.map((n) => asNote(n, ownCampaignId, myUserId ?? OFFLINE_ME))] : notes),
    [notes, own?.notes, ownCampaignId, myUserId]
  )
  const allFolders = useMemo(
    () => (own ? [...(folders ?? []).filter((f) => !own.folders.some((o) => o.id === f.id)), ...own.folders.map((f) => asFolder(f, ownCampaignId, myUserId ?? OFFLINE_ME))] : folders),
    [folders, own?.folders, ownCampaignId, myUserId]
  )
  const activeNote =
    activeTab?.kind === 'note' ? (allNotes?.find((n) => n.id === activeTab.id) ?? null) : null

  const tabItems = tabs.map((ref) =>
    ref.kind === 'character'
      ? { ref, title: characters?.find((c) => c.id === ref.id)?.name ?? '…' }
      : { ref, title: allNotes?.find((n) => n.id === ref.id)?.title ?? '…' }
  )

  return {
    characters,
    activeCampaign,
    notes: allNotes,
    folders: allFolders,
    sessionDecks,
    campaignPacks,
    error,
    tabItems,
    activeTab,
    setActiveTab: openTab,
    openTab,
    navigateToNote,
    closeTab,
    moveTab,
    resync: () => sessionId && resyncActiveCampaign(sessionId),
    createCharacter,
    saveCharacter,
    deleteCharacter,
    createNote,
    saveNote,
    deleteNote,
    createFolder,
    renameFolder,
    moveFolder,
    deleteFolder,
    duplicateNote,
    duplicateFolder,
    activeCharacter,
    activeNote,
    lastActiveCharacter,
    offlineSnapshots,
    isOffline,
    offlineSyncedAt,
    openOfflineCampaign,
    closeOfflineCampaign,
    deleteOfflineCampaign,
    refreshOfflineSnapshots
  }
}

export type PlayerWorkspace = ReturnType<typeof usePlayerWorkspace>
