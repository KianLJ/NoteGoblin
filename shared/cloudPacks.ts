import type { ContentPack } from './content/schema'

/**
 * Your library packs as kept in your relay account, so the desktop and the web app share one library. A removed
 * pack stays as a marker (`deleted`), so a device that still has it removes it too instead of uploading it again.
 */
export interface CloudPackEntry {
  id: string
  updatedAt: string
  deleted?: boolean
}

export interface CloudPack extends CloudPackEntry {
  pack?: ContentPack
}

/** What to do so this device and the account hold the same packs: the newer side wins, a pack only here goes up. */
export function planPackSync(
  local: Array<{ id: string; updatedAt: string }>,
  cloud: CloudPackEntry[]
): { pull: string[]; push: string[]; removeLocal: string[] } {
  const pull: string[] = []
  const push: string[] = []
  const removeLocal: string[] = []
  for (const c of cloud) {
    const l = local.find((p) => p.id === c.id)
    if (c.deleted) {
      if (l && l.updatedAt <= c.updatedAt) removeLocal.push(c.id)
      else if (l) push.push(c.id)
    } else if (!l || l.updatedAt < c.updatedAt) pull.push(c.id)
    else if (l.updatedAt > c.updatedAt) push.push(c.id)
  }
  for (const l of local) if (!cloud.some((c) => c.id === l.id)) push.push(l.id)
  return { pull, push, removeLocal }
}
