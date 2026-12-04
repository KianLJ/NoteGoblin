import type { BrowserWindow } from 'electron'
import { planPackSync } from '@shared/cloudPacks'
import { contentPackSchema } from '@shared/content/schema'
import * as relayClient from '@server/relay/relayClient'
import type { PackLibraryRepo } from '@server/repositories/packRepo'
import { getCurrentIdentity } from './appState'
import { getRelaySession, onRelaySessionStarted } from './relayState'

/**
 * Keeps this identity's pack library and the copy in its relay account the same, so the web app (and your other
 * computers) have your homebrew too. A change here goes up a moment later; each time the relay connects, whichever
 * side is newer wins for every pack (see planPackSync). Like characterCloudSync, a queued change only ever goes up
 * under the identity that made it.
 */

type Pending = { identityId: string; kind: 'set' | 'delete'; updatedAt: string }

const pending = new Map<string, Pending>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const PUSH_DEBOUNCE_MS = 2000
let library: PackLibraryRepo | null = null

async function send(packId: string): Promise<void> {
  const item = pending.get(packId)
  const session = getRelaySession()
  const identity = getCurrentIdentity()
  if (!item || !library || !session || !identity) return // retried on the next relay session
  if (identity.id !== item.identityId) {
    pending.delete(packId)
    return
  }
  let result: { ok: boolean }
  if (item.kind === 'delete') result = await relayClient.removeCloudPack(session.token, packId, item.updatedAt)
  else {
    const stored = library.list(identity.id).find((p) => p.pack.id === packId)
    result = stored ? await relayClient.setCloudPack(session.token, { id: packId, updatedAt: stored.updatedAt, pack: stored.pack }) : { ok: true }
  }
  if (result.ok && pending.get(packId) === item) pending.delete(packId)
}

function schedule(packId: string, kind: Pending['kind']): void {
  const identity = getCurrentIdentity()
  if (!identity) return
  pending.set(packId, { identityId: identity.id, kind, updatedAt: new Date().toISOString() })
  clearTimeout(timers.get(packId))
  timers.set(
    packId,
    setTimeout(() => {
      timers.delete(packId)
      void send(packId)
    }, PUSH_DEBOUNCE_MS)
  )
}

/** A library pack was imported, saved or updated here. */
export const queueCloudPack = (packId: string): void => schedule(packId, 'set')
/** A library pack was removed here. */
export const queueCloudPackRemoval = (packId: string): void => schedule(packId, 'delete')

/** Brings this library and the account's copy together: pulls what's newer there, sends what's newer here. */
async function reconcile(window: BrowserWindow): Promise<void> {
  const session = getRelaySession()
  const identity = getCurrentIdentity()
  if (!library || !session || !identity) return
  const cloud = await relayClient.listCloudPacks(session.token)
  if (!cloud.ok) return
  const local = library.list(identity.id).map((p) => ({ id: p.pack.id, updatedAt: p.updatedAt }))
  // A change still waiting to go up wins over whatever the account has.
  const plan = planPackSync(local, cloud.data.filter((c) => !pending.has(c.id)))
  let changed = false
  for (const id of plan.pull) {
    const got = await relayClient.getCloudPack(session.token, id)
    const parsed = got.ok && got.data.pack ? contentPackSchema.safeParse(got.data.pack) : null
    if (!got.ok || !parsed?.success || getCurrentIdentity()?.id !== identity.id) continue
    library.save(identity.id, parsed.data, got.data.updatedAt)
    changed = true
  }
  for (const id of plan.removeLocal) {
    library.remove(identity.id, id)
    changed = true
  }
  for (const id of plan.push) if (!pending.has(id)) schedule(id, 'set')
  if (changed && !window.isDestroyed()) window.webContents.send('packs:changed')
}

export function initPackCloudSync(repo: PackLibraryRepo, window: BrowserWindow): void {
  library = repo
  onRelaySessionStarted(() => {
    for (const packId of [...pending.keys()]) void send(packId)
    void reconcile(window)
  })
  if (getRelaySession()) void reconcile(window)
}
