// The web app's stand-in for the desktop's main process (src/main/registerIpc.ts): it answers the same channels
// the preload calls. It sits on top of the desktop's own handlers (src/main/registerIpc.ts, registered first by
// web/main.tsx), which run your campaigns, hosting and joined sessions here exactly as on the desktop. This file
// answers what differs in a browser: your account is your relay account; friends, messages, the planner and
// notifications go to the relay; characters and packs live in your relay account. Anything that needs files on
// disk (a vault folder, your own music, the prop library) answers "needs the desktop app".
import { emit, handle, webWindow } from './electron'
import * as relayClient from '../src/server/relay/relayClient'
import { RELAY_URL, RELAY_DIRECTORY_PATH } from './relayConfig'
import { connectPresence, disconnectPresence, queryOnline } from '../src/main/relaySocket'
import { getFriendHostingSessionId, getRelaySession, getRelayStatus, isFriendOnline, setRelaySession, type RelaySession } from '../src/main/relayState'
import { leaveSession } from '../src/main/sessionClient'
import { broadcastMusic, broadcastMusicTrackData, stopSessionHost } from '../src/main/sessionHost'
import { getHostedSession } from '../src/main/appState'
import { setCurrentIdentity } from '../src/main/appState'
import { getLocalDb } from '../src/server/db/localDb'
import { PackLibraryRepo } from '../src/server/repositories/packRepo'
import { emptyCharacterSheet, type CharacterSheetData } from '@shared/dnd5e'
import { normalizeWithOwnPacks } from '@shared/content/sheet'
import { srdPack } from '@shared/content/srd'
import type { ApiResult, CharacterSheet, Identity, LoginResult } from '@shared/ipc'
import type { CloudCharacter } from '@shared/cloudCharacter'
import type { CloudPackEntry, CloudPack } from '@shared/cloudPacks'
import type { GoblinAsk } from '@shared/relay'
import { packFileName, readPackFile, writePackFile } from '@shared/content/packFiles'
import { contentPackSchema, type ContentPack } from '@shared/content/schema'
import type { LibraryPack, PackImportResult } from '@shared/ipc'
import { refreshPush, turnPushOff } from './push'

const win = webWindow as never
const ok = <T>(data: T): ApiResult<T> => ({ ok: true, data })
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })
const NEEDS_DESKTOP = 'That needs the NoteGoblin desktop app.'

// --- Your account -------------------------------------------------------------
// Kept in localStorage when you tick "remember me", sessionStorage otherwise (gone when the tab closes).

const SESSION_KEY = 'ng-web-session'
const stored = (): RelaySession | null => {
  try {
    const raw = localStorage.getItem(SESSION_KEY) ?? sessionStorage.getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as RelaySession) : null
  } catch {
    return null
  }
}
let remember = true
function keep(session: RelaySession | null): void {
  localStorage.removeItem(SESSION_KEY)
  sessionStorage.removeItem(SESSION_KEY)
  if (session) (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(session))
}
const identityOf = (s: RelaySession): Identity => ({ id: s.userId, displayName: s.username })

// The desktop's handlers (registerIpc.ts) run campaigns for whoever's signed in: here, your relay account. Its row
// in the local database is what your pack library hangs off.
const localDb = (): ReturnType<typeof getLocalDb> => getLocalDb('/userData')
function becomeIdentity(session: RelaySession): void {
  setCurrentIdentity({ id: session.userId, displayName: session.username, passwordHash: '', password: '' })
  try {
    localDb()
      .prepare("INSERT INTO identity (id, display_name, password_hash) VALUES (?, ?, '') ON CONFLICT(id) DO UPDATE SET display_name = excluded.display_name")
      .run(session.userId, session.username)
  } catch (err) {
    console.error('[web] couldn’t record this account locally', err)
  }
}

/** Signed in: the relay session, live presence, then (as the desktop does) your saved look from the account. */
function start(session: RelaySession): LoginResult {
  becomeIdentity(session)
  setRelaySession(session)
  keep(session)
  connectPresence(session.token, win)
  setTimeout(() => {
    void relayClient.getPrefs(session.token).then((r) => emit('relay:prefs-checked', r.ok ? (r.data.prefs ?? null) : null))
  }, 300)
  void loadCharacters()
  // This browser's notifications, if on, told the relay again (its time zone may have changed).
  void refreshPush()
  return { ok: true, identity: identityOf(session) }
}

handle('identity:has-any', () => true)
handle('identity:has-remembered', () => !!stored())
handle('identity:auto-login', async (): Promise<LoginResult> => {
  const s = stored()
  if (!s) return fail('Log in first.')
  const me = await relayClient.getMe(s.token)
  if (!me.ok) {
    keep(null)
    return fail('Your session expired. Log in again.')
  }
  return start({ ...s, username: me.data.username })
})
handle('identity:remember', (r: unknown) => {
  remember = r === true
  const s = getRelaySession()
  if (s) keep(s)
  return { ok: true }
})
handle('identity:login', async (name: unknown, password: unknown): Promise<LoginResult> => {
  const r = await relayClient.login(String(name).trim(), String(password))
  if (!r.ok) return fail(r.error.startsWith('Too many sign-in attempts') ? r.error : 'That display name and password don’t match.')
  return start(r.data)
})
handle('identity:create', async (name: unknown, password: unknown): Promise<LoginResult> => {
  const r = await relayClient.register(String(name).trim(), String(password))
  return r.ok ? start(r.data) : fail(r.error)
})
handle('identity:get-current', () => {
  const s = getRelaySession()
  return s ? identityOf(s) : null
})
handle('identity:list', () => {
  const s = getRelaySession()
  return s ? [{ ...identityOf(s), remembered: true, current: true }] : []
})
handle('identity:switch', () => fail('The web app signs in one account at a time: log out, then log in as the other.'))
handle('identity:forget-saved', () => undefined)
handle('identity:update-display-name', () => fail(NEEDS_DESKTOP))
handle('identity:change-password', async (current: unknown, next: unknown): Promise<LoginResult> => {
  const s = getRelaySession()
  if (!s) return fail('Log in first.')
  const check = await relayClient.login(s.username, String(current))
  if (!check.ok) return fail('That current password isn’t right.')
  const r = await relayClient.changePassword(check.data.token, String(next))
  return r.ok ? start({ ...s, token: check.data.token }) : fail(r.error)
})
handle('identity:sign-out', async () => {
  // Signing out stops this browser getting the account's notifications too.
  await turnPushOff().catch(() => undefined)
  leaveSession()
  stopSessionHost()
  disconnectPresence()
  setRelaySession(null)
  setCurrentIdentity(null)
  keep(null)
  characters = new Map()
})
handle('identity:pull-prefs', async () => {
  const s = getRelaySession()
  if (!s) return null
  const r = await relayClient.getPrefs(s.token)
  return r.ok ? r.data.prefs : null
})
handle('identity:push-prefs', async (prefs: unknown) => {
  const s = getRelaySession()
  if (s) await relayClient.setPrefs(s.token, prefs)
})

// --- The app itself -----------------------------------------------------------

handle('app:get-version', () => __APP_VERSION__)
handle('updates:get-status', () => ({ state: 'current', checkedAt: Date.now() }))
handle('updates:check', () => ({ state: 'current', checkedAt: Date.now() }))
handle('updates:install', () => undefined)
handle('window:is-maximized', () => false)
for (const c of ['window:minimize', 'window:toggle-maximize', 'window:close', 'discord:set-activity', 'sessions:set-view-role']) handle(c, () => undefined)

// --- The relay: friends, notifications, messages, the planner --------------------

const withSession = <T>(run: (token: string) => Promise<ApiResult<T>>): Promise<ApiResult<T>> => {
  const s = getRelaySession()
  return s ? run(s.token) : Promise.resolve(fail('Not connected to the relay.'))
}
const done = (r: { ok: true } | { ok: false; error: string }): ApiResult<void> => (r.ok ? ok(undefined) : r)

handle('relay:status', () => getRelayStatus())
handle('relay:my-user-id', () => getRelaySession()?.userId ?? null)
handle('relay:avatar:get', async () => {
  const s = getRelaySession()
  if (!s) return null
  const r = await relayClient.getMe(s.token)
  return r.ok ? (r.data.avatar ?? null) : null
})
handle('relay:avatar:set', (avatar: unknown) => withSession(async (t) => done(await relayClient.setAvatar(t, (avatar as string | null) ?? null))))
handle('relay:friends:list', () =>
  withSession(async (t) => {
    const r = await relayClient.getFriends(t)
    if (!r.ok) return r
    return ok(r.data.friends.map((f) => ({ ...f, online: isFriendOnline(f.userId), hostingSessionId: getFriendHostingSessionId(f.userId) })))
  })
)
handle('relay:friends:list-requests', () =>
  withSession(async (t) => {
    const r = await relayClient.getFriends(t)
    return r.ok ? ok(r.data.incomingRequests) : r
  })
)
handle('relay:friends:send-request', (username: unknown) =>
  withSession(async (t) => {
    const r = await relayClient.sendFriendRequest(t, String(username))
    return r.ok ? ok({ status: r.data.status }) : r
  })
)
handle('relay:friends:accept', (userId: unknown) =>
  withSession(async (t) => {
    const r = await relayClient.respondToRequest(t, String(userId), true)
    if (r.ok) queryOnline([String(userId)])
    return done(r)
  })
)
handle('relay:friends:decline', (userId: unknown) => withSession(async (t) => done(await relayClient.respondToRequest(t, String(userId), false))))
handle('relay:friends:remove', (userId: unknown) => withSession(async (t) => done(await relayClient.removeFriend(t, String(userId)))))
handle('relay:goblin:ask', (ask: unknown) => withSession((t) => relayClient.askGoblin(t, ask as GoblinAsk, (text) => emit('relay:goblin:text', (ask as GoblinAsk).id ?? '', text))))
handle('relay:goblin:usage', () => withSession((t) => relayClient.goblinUsage(t)))
handle('relay:notifications:list', () => withSession((t) => relayClient.getNotifications(t)))
handle('relay:notifications:mark-read', (id: unknown) =>
  withSession(async (t) => {
    const r = done(await relayClient.markNotificationRead(t, String(id)))
    if (r.ok) emit('relay:notifications-changed')
    return r
  })
)
handle('relay:messages:send', (input: unknown) => withSession((t) => relayClient.sendMessage(t, input as Parameters<typeof relayClient.sendMessage>[1])))
handle('relay:messages:list', (withUserId: unknown, kind: unknown) => withSession((t) => relayClient.listMessages(t, String(withUserId), kind as 'friend' | 'whisper')))
handle('relay:messages:whisper-threads', () => withSession((t) => relayClient.listWhisperThreads(t)))
handle('relay:messages:mark-read', (fromUserId: unknown, kind: unknown) =>
  withSession(async (t) => {
    const r = done(await relayClient.markMessagesRead(t, String(fromUserId), kind as 'friend' | 'whisper'))
    if (r.ok) emit('relay:notifications-changed')
    return r
  })
)
handle('relay:planner:get', () => withSession((t) => relayClient.getPlanner(t)))
const PLANNER_ACTIONS: relayClient.PlannerAction[] = ['availability', 'save', 'vote', 'suggest', 'unsuggest', 'book', 'delete']
handle('relay:planner:do', (action: unknown, body: unknown) =>
  PLANNER_ACTIONS.includes(action as relayClient.PlannerAction) ? withSession((t) => relayClient.plannerAction(t, action as relayClient.PlannerAction, body)) : fail('Unknown planner action.')
)
handle('relay:admin:list-accounts', () => withSession((t) => relayClient.adminListAccounts(t)))
handle('relay:admin:remove-account', (userId: unknown) => withSession(async (t) => done(await relayClient.adminRemoveAccount(t, String(userId)))))
handle('relay:admin:update-account', (userId: unknown, input: unknown) => withSession((t) => relayClient.adminUpdateAccount(t, String(userId), input as { username?: string; newPassword?: string })))

// --- Campaigns, hosting and playing at someone's table ---------------------------
// All the desktop's own (registerIpc.ts): your campaigns are in this browser's database (web/shims/betterSqlite.ts)
// and follow your account to your other devices, as on the desktop; a session you join or host goes over the relay.

// --- Homebrew packs: your library, kept in your relay account ------------------------------
// The same library as the desktop app's (src/main/packCloudSync.ts keeps that one in step with the account).
// A change here saves to the account straight away; a removed pack leaves a marker so the desktop removes it too.

let library = new Map<string, LibraryPack>()
const libraryPacks = (): ContentPack[] => [...library.values()].map((p) => p.pack)

let packsLoading: Promise<void> | null = null
function loadPacks(): Promise<void> {
  packsLoading ??= (async () => {
    const list = (await relayGet<CloudPackEntry[]>('/packs')) ?? []
    const full = await Promise.all(list.filter((p) => !p.deleted).map((p) => relayGet<CloudPack>(`/packs/${encodeURIComponent(p.id)}`)))
    const next = new Map<string, LibraryPack>()
    for (const p of full) {
      const parsed = p?.pack ? contentPackSchema.safeParse(p.pack) : null
      if (p && parsed?.success) next.set(parsed.data.id, { pack: parsed.data, createdAt: p.updatedAt, updatedAt: p.updatedAt })
    }
    library = next
    mirrorPacks()
  })().finally(() => (packsLoading = null))
  return packsLoading
}

/** The library, copied where the desktop's handlers look for it (a campaign enables packs from there). */
function mirrorPacks(): void {
  const s = getRelaySession()
  if (!s) return
  const repo = new PackLibraryRepo(localDb())
  for (const p of repo.list(s.userId)) if (!library.has(p.pack.id)) repo.remove(s.userId, p.pack.id)
  for (const p of library.values()) repo.save(s.userId, p.pack, p.updatedAt)
}

/** Into the library and up to your account. */
async function keepPack(pack: ContentPack): Promise<string | null> {
  const s = getRelaySession()
  if (!s) return 'Log in first.'
  const now = new Date().toISOString()
  const result = await relayClient.setCloudPack(s.token, { id: pack.id, updatedAt: now, pack })
  if (!result.ok) return result.error
  library.set(pack.id, { pack, createdAt: library.get(pack.id)?.createdAt ?? now, updatedAt: now })
  mirrorPacks()
  return null
}

async function dropPack(packId: string): Promise<string | null> {
  const s = getRelaySession()
  if (!s) return 'Log in first.'
  const result = await relayClient.removeCloudPack(s.token, packId, new Date().toISOString())
  if (!result.ok) return result.error
  library.delete(packId)
  mirrorPacks()
  return null
}

handle('packs:list', async () => {
  if (!getRelaySession()) return fail('Log in first.')
  await loadPacks()
  return ok([...library.values()].sort((a, b) => a.pack.name.localeCompare(b.pack.name, undefined, { sensitivity: 'base' })))
})
handle('packs:save', async (input: unknown, previousId?: unknown) => {
  const prev = typeof previousId === 'string' ? previousId : undefined
  const others = libraryPacks()
  const id = input && typeof input === 'object' && 'id' in input ? (input as { id: unknown }).id : undefined
  const read = readPackFile(JSON.stringify(input), others.filter((p) => p.id !== id && p.id !== prev))
  if (!read.ok) return ok({ saved: false, issues: read.issues })
  if (read.pack.id !== prev && others.some((p) => p.id === read.pack.id)) {
    return ok({ saved: false, issues: [{ severity: 'error', path: 'id', message: `Your library already has a pack with the id "${read.pack.id}".` }] })
  }
  const error = await keepPack(read.pack)
  if (error) return fail(error)
  if (prev && prev !== read.pack.id) await dropPack(prev)
  return ok({ saved: true, pack: read.pack, warnings: read.issues })
})
handle('packs:remove', async (packId: unknown) => {
  const error = await dropPack(String(packId))
  return error ? fail(error) : ok(undefined)
})
handle('packs:import', async () => {
  if (!getRelaySession()) return fail('Log in first.')
  const files = await pickFiles('.json,application/json')
  if (!files.length) return ok(null)
  const result: PackImportResult = { imported: [], failed: [] }
  for (const file of files) {
    // Packs already in the library (and any imported earlier in this batch) are available as dependencies.
    const read = readPackFile(await file.text(), [...libraryPacks(), ...result.imported.map((i) => i.pack)])
    if (!read.ok) {
      result.failed.push({ fileName: file.name, issues: read.issues })
      continue
    }
    const replaced = library.has(read.pack.id)
    const error = await keepPack(read.pack)
    if (error) result.failed.push({ fileName: file.name, issues: [{ severity: 'error', path: '', message: error }] })
    else result.imported.push({ pack: read.pack, replaced, warnings: read.issues })
  }
  return ok(result)
})
handle('packs:export', (packId: unknown) => {
  const pack = library.get(String(packId))?.pack
  if (!pack) return fail('That pack isn’t in your library.')
  const url = URL.createObjectURL(new Blob([writePackFile(pack)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = packFileName(pack)
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return ok(true)
})

/** The browser's file picker; resolves with nothing if it's closed without picking. */
function pickFiles(accept: string): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = true
    input.onchange = () => resolve([...(input.files ?? [])])
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })
}

// --- Characters: kept in your relay account ---------------------------------------
// The relay holds each sheet, with the numbers the app worked out for it (the phone viewer shows them). Creating or
// changing one updates the copy here; the app then uploads it with fresh numbers itself (useCharacterCloudSync's
// characters:push-cloud, as on the desktop), and that upload saves it, a moment after changes stop.
// shortcut: no offline copy, and the last device to save wins; fine for one player on one sheet at a time.

let characters = new Map<string, CloudCharacter>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const toSheet = (c: CloudCharacter): CharacterSheet => ({ ...normalizeWithOwnPacks({ ...emptyCharacterSheet(), ...c.sheet }, [srdPack(), ...libraryPacks()]), id: c.id, name: c.name, updatedAt: c.updatedAt, createdAt: c.sheet.createdAt ?? c.updatedAt })

async function relayGet<T>(path: string): Promise<T | null> {
  const s = getRelaySession()
  if (!s) return null
  try {
    const res = await fetch(`${RELAY_URL}${RELAY_DIRECTORY_PATH}${path}`, { headers: { authorization: `Bearer ${s.token}` } })
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  }
}

let loading: Promise<void> | null = null
function loadCharacters(): Promise<void> {
  loading ??= (async () => {
    const list = (await relayGet<Array<{ id: string }>>('/characters')) ?? []
    const full = await Promise.all(list.map((c) => relayGet<CloudCharacter>(`/characters/${encodeURIComponent(c.id)}`)))
    characters = new Map(full.filter((c): c is CloudCharacter => !!c?.sheet).map((c) => [c.id, c]))
  })().finally(() => (loading = null))
  return loading
}

function upload(c: CloudCharacter): void {
  clearTimeout(timers.get(c.id))
  timers.set(
    c.id,
    setTimeout(() => {
      const s = getRelaySession()
      if (s) void relayClient.setCloudCharacter(s.token, characters.get(c.id) ?? c)
    }, 800)
  )
}

handle('characters:list', async () => {
  if (!getRelaySession()) return fail('Log in first.')
  // Sheets work out with your packs, so those first.
  await loadPacks()
  await loadCharacters()
  return ok([...characters.values()].map(toSheet))
})
handle('characters:create', (name: unknown, sheet: unknown) => {
  const n = String(name ?? '').trim()
  if (!n) return fail('Give your character a name.')
  const now = new Date().toISOString()
  const data: CharacterSheetData = normalizeWithOwnPacks({ ...emptyCharacterSheet(), ...(sheet as CharacterSheetData) }, [srdPack(), ...libraryPacks()])
  const id = crypto.randomUUID()
  // Its numbers arrive with the app's upload (characters:push-cloud).
  const c = { id, name: n, updatedAt: now, subtitle: '', sheet: { ...data, id, name: n, createdAt: now, updatedAt: now } } as CloudCharacter
  characters.set(id, c)
  return ok(toSheet(c))
})
handle('characters:update', (id: unknown, input: unknown) => {
  const c = characters.get(String(id))
  if (!c) return fail('Character not found.')
  const { name, ...patch } = input as Partial<CharacterSheetData> & { name?: string }
  const now = new Date().toISOString()
  const sheet = normalizeWithOwnPacks({ ...emptyCharacterSheet(), ...c.sheet, ...patch }, [srdPack(), ...libraryPacks()])
  const next: CloudCharacter = { ...c, name: name ?? c.name, updatedAt: now, sheet: { ...sheet, id: c.id, name: name ?? c.name, createdAt: c.sheet.createdAt ?? now, updatedAt: now } as CharacterSheet }
  characters.set(c.id, next)
  return ok(toSheet(next))
})
handle('characters:remove', async (id: unknown) => {
  const s = getRelaySession()
  if (!s) return fail('Log in first.')
  characters.delete(String(id))
  clearTimeout(timers.get(String(id)))
  return done(await relayClient.removeCloudCharacter(s.token, String(id)))
})
handle('characters:push-cloud', (character: unknown) => {
  const c = character as CloudCharacter
  // Only your own sheets, as on the desktop.
  if (!c?.id || !characters.has(c.id)) return
  characters.set(c.id, { ...c, sheet: { ...c.sheet, createdAt: characters.get(c.id)!.sheet.createdAt } })
  upload(c)
})

// --- Your own music and sounds: in your account (the desktop keeps them there, audioSync.ts) ---------------------------
// Played straight from it by play links, each good for a day (an <audio> element can't send your sign-in); the list
// is read again before they run out. Adding, renaming and removing them is still the desktop's job.
type AccountTrack = { id: string; groupId: string; title: string }
let accountTracks = new Map<string, AccountTrack & { url: string }>()
let relinkTimer: ReturnType<typeof setTimeout> | undefined

async function audioFetch(path: string, init: RequestInit = {}): Promise<Response | null> {
  const s = getRelaySession()
  if (!s) return null
  try {
    return await fetch(`${RELAY_URL}/audio/${path}`, { ...init, headers: { authorization: `Bearer ${s.token}`, 'content-type': 'application/json' } })
  } catch {
    return null
  }
}

handle('music:list-custom', async () => {
  const res = await audioFetch('library')
  if (!res?.ok) return {}
  const lib = (await res.json().catch(() => null)) as { tracks?: AccountTrack[]; meta?: unknown } | null
  const tracks = (lib?.tracks ?? []).filter((t) => typeof t?.id === 'string' && typeof t.groupId === 'string')
  const linked = await audioFetch('links', { method: 'POST', body: JSON.stringify({ ids: tracks.map((t) => t.id) }) })
  const links = linked?.ok ? ((await linked.json()) as Record<string, string>) : {}
  accountTracks = new Map(tracks.filter((t) => links[t.id]).map((t) => [t.id, { ...t, title: String(t.title), url: `${RELAY_URL}${links[t.id]}` }]))
  // Your moods and Sound Board categories, which the songs are sorted into.
  if (lib?.meta) emit('music:library-meta', lib.meta)
  clearTimeout(relinkTimer)
  relinkTimer = setTimeout(() => emit('music:custom-changed'), 12 * 60 * 60 * 1000)
  const byGroup: Record<string, { id: string; title: string; url: string }[]> = {}
  for (const t of accountTracks.values()) (byGroup[t.groupId] ??= []).push({ id: t.id, title: t.title, url: t.url })
  return byGroup
})

// One of your own songs, played to the table: its audio goes with it, as from the desktop (registerIpc.ts).
handle('music:broadcast', async (trackId: unknown, fadeMs: unknown) => {
  if (!getHostedSession()) return
  const id = typeof trackId === 'string' ? trackId : null
  const track = id ? accountTracks.get(id) : undefined
  if (track) {
    try {
      const res = await fetch(track.url)
      const bytes = res.ok ? new Uint8Array(await res.arrayBuffer()) : null
      if (bytes && bytes.byteLength <= 30 * 1024 * 1024) {
        let binary = ''
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
        broadcastMusicTrackData(track.id, track.title, res.headers.get('content-type') ?? 'audio/mpeg', btoa(binary))
      }
    } catch {
      /* the players just don't get this one */
    }
  }
  broadcastMusic(id, Number(fadeMs) || 0)
})

// --- What a browser has instead of the desktop's files ---------------------------------

handle('files:get-vault-path', () => null)
handle('files:pick-image', (opts: unknown) => pickImage((opts as { big?: boolean } | undefined)?.big ? 64 : 8))
function pickImage(maxMb: number): Promise<ApiResult<{ dataUrl: string; fileName: string }>> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return resolve(fail('No picture picked.'))
      if (file.size > maxMb * 1024 * 1024) return resolve(fail(`That picture is too big (${maxMb} MB at most).`))
      const reader = new FileReader()
      reader.onload = () => resolve(ok({ dataUrl: String(reader.result), fileName: file.name }))
      reader.onerror = () => resolve(fail('That picture couldn’t be read.'))
      reader.readAsDataURL(file)
    }
    input.click()
  })
}
// Offline campaign copies, the sound library and your own sounds live on the desktop.
handle('snapshots:list', () => ok([]))
handle('snapshots:get', () => ok(null))
handle('snapshots:save', () => undefined)
handle('snapshots:remove', () => ok(undefined))
handle('library:downloaded', () => [])
handle('sfx-entity:list-custom', () => ({}))
handle('music:library-meta', () => undefined)

// Files on disk: your own music and sounds, the prop library, the sound library's downloads and a vault folder.
for (const c of [
  'music:add-custom-files', 'music:add-custom-track', 'music:remove-custom-track', 'music:rename-custom-track',
  'sfx-entity:set-custom', 'sfx-entity:remove-custom', 'library:download', 'library:remove', 'files:choose-vault-folder',
  'props:add', 'props:create-folder', 'props:move', 'props:read', 'props:rename', 'props:rename-folder', 'props:trash'
]) {
  handle(c, () => fail(NEEDS_DESKTOP))
}
handle('props:list', () => ok({ folders: [], props: [] }))
