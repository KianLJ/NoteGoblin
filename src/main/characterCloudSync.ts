import { app } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CloudCharacter } from '@shared/cloudCharacter'
import * as relayClient from '@server/relay/relayClient'
import { getCurrentIdentity } from './appState'
import { getRelaySession, onRelaySessionStarted } from './relayState'
import type { RelaySession } from './relayState'
import type { CharacterRepo } from '@server/repositories/characterRepo'
import type { CharacterSheetData } from '@shared/dnd5e'

/**
 * Keeps the relay's copy of this identity's character sheets current, for
 * the read-only web viewer (relay/ serves it at /viewer/). The renderer
 * builds each upload (it has the content engine with the right packs
 * active, see useCharacterCloudSync.ts) and hands it here; this side only
 * queues, debounces, and sends.
 *
 * Every queued change is tagged with the local identity it belongs to and
 * only ever sent while that same identity is the one logged in — the relay
 * session is per identity, so flushing a queue across an identity switch
 * would file one person's sheets under someone else's account.
 */

type Pending = { identityId: string } & ({ kind: 'set'; character: CloudCharacter } | { kind: 'delete' })

const pending = new Map<string, Pending>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const PUSH_DEBOUNCE_MS = 2000

async function send(characterId: string): Promise<void> {
  const item = pending.get(characterId)
  if (!item) return
  const session = getRelaySession()
  const identity = getCurrentIdentity()
  if (!session || !identity) return // retried on the next relay session
  if (identity.id !== item.identityId) {
    pending.delete(characterId)
    return
  }
  const result =
    item.kind === 'set'
      ? await relayClient.setCloudCharacter(session.token, item.character)
      : await relayClient.removeCloudCharacter(session.token, characterId)
  // Only clear it if nothing newer was queued while this request was in flight.
  if (result.ok && pending.get(characterId) === item) pending.delete(characterId)
}

function schedule(characterId: string, item: Pending): void {
  pending.set(characterId, item)
  clearTimeout(timers.get(characterId))
  timers.set(
    characterId,
    setTimeout(() => {
      timers.delete(characterId)
      void send(characterId)
    }, PUSH_DEBOUNCE_MS)
  )
}

export function queueCloudCharacter(character: CloudCharacter): void {
  const identity = getCurrentIdentity()
  if (!identity) return
  schedule(character.id, { identityId: identity.id, kind: 'set', character })
}

export function queueCloudCharacterRemoval(characterId: string): void {
  const identity = getCurrentIdentity()
  if (!identity) return
  schedule(characterId, { identityId: identity.id, kind: 'delete' })
}

// Per identity, the sheets your account held when this device last looked: one of those missing from the account now
// was deleted on another device. A sheet made here since isn't in it, so it's never mistaken for one.
function seenPath(): string {
  return join(app.getPath('userData'), 'cloud-characters-seen.json')
}
function seenOnAccount(): Record<string, string[]> {
  try {
    return existsSync(seenPath()) ? (JSON.parse(readFileSync(seenPath(), 'utf-8')) as Record<string, string[]>) : {}
  } catch {
    return {}
  }
}
function setSeenOnAccount(identityId: string, ids: string[]): void {
  const all = seenOnAccount()
  all[identityId] = ids
  try {
    writeFileSync(seenPath(), JSON.stringify(all), 'utf-8')
  } catch {
    /* every sheet is kept until the next look: harmless */
  }
}

function relaySessionWithin(ms: number): Promise<RelaySession | null> {
  const now = getRelaySession()
  if (now) return Promise.resolve(now)
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      stop()
      resolve(null)
    }, ms)
    const stop = onRelaySessionStarted((session) => {
      clearTimeout(timer)
      stop()
      resolve(session)
    })
  })
}

/**
 * Brings your sheets made or changed on another device (the web app, another computer) into this one: any your
 * account has that's missing here or newer than the copy here. Waits a few seconds for the relay at startup, since
 * the sheets list is asked for right away. A sheet with a change of its own still on its way up is left alone.
 * Sheets deleted on another device go from here too.
 * shortcut: a sheet deleted here while offline comes back from the account after a restart; add a deleted list if it bites.
 */
export async function pullCloudCharacters(repo: CharacterRepo, identityId: string): Promise<void> {
  const session = await relaySessionWithin(4000)
  if (!session || getCurrentIdentity()?.id !== identityId) return
  const list = await relayClient.listCloudCharacters(session.token)
  if (!list.ok) return
  const local = new Map(repo.listByOwner(identityId).map((c) => [c.id, c.updated_at]))
  const onAccount = new Set(list.data.map((c) => c.id))
  for (const id of seenOnAccount()[identityId] ?? []) {
    if (!onAccount.has(id) && local.has(id) && !pending.has(id)) repo.remove(id, identityId)
  }
  setSeenOnAccount(identityId, [...onAccount])
  for (const entry of list.data) {
    if (pending.has(entry.id)) continue
    const here = local.get(entry.id)
    if (here !== undefined && here >= entry.updatedAt) continue
    const full = await relayClient.getCloudCharacter(session.token, entry.id)
    if (!full.ok || !full.data?.sheet) continue
    const { id: _id, name: _name, createdAt, updatedAt: _updatedAt, ...sheet } = full.data.sheet
    repo.saveFromCloud(entry.id, identityId, {
      name: full.data.name,
      sheet: sheet as CharacterSheetData,
      createdAt: createdAt ?? full.data.updatedAt,
      updatedAt: full.data.updatedAt
    })
  }
}

onRelaySessionStarted(() => {
  for (const characterId of [...pending.keys()]) void send(characterId)
})
