import { useSyncExternalStore } from 'react'
import { RACES } from '@shared/dnd5e'

/** A DM-authored reusable NPC — distinct from a monster stat block (see bestiary.ts): no combat stats by default, just enough to reuse an NPC across sessions (name, race, role, notes, portrait). Stored the same way custom monsters are (see customBestiary.ts): local to this installation, in localStorage, not campaign-scoped. */
export interface Npc {
  id: string
  name: string
  race: string
  occupation: string
  notes: string
  portraitDataUrl: string | null
  createdAt: string
  /** The quick card (all optional: NPCs saved before it have none). One line on why they matter. */
  hook?: string
  /** How they sound and carry themselves: voice, accent, habits. */
  voice?: string
  /** What they want. */
  wants?: string
  /** What they know: their secrets. DM only, never in anything shown to players. */
  secrets?: string
  /** Where the party can find them. */
  foundAt?: string
  /** Titles of notes about them. */
  links?: string[]
}

export type NpcDraft = Omit<Npc, 'id' | 'createdAt'>

const STORAGE_KEY = 'gb-custom-npcs'

const listeners = new Set<() => void>()
let cache: Npc[] | null = null

export function loadNpcs(): Npc[] {
  if (cache) return cache
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    cache = raw ? (JSON.parse(raw) as Npc[]) : []
  } catch {
    cache = []
  }
  return cache
}

function saveAll(npcs: Npc[]): void {
  cache = npcs
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(npcs))
  } catch {
    /* best-effort — a full localStorage quota shouldn't crash the save action */
  }
  listeners.forEach((l) => l())
}

/** Every NPC, kept up to date as they're edited (a card on the canvas shows the latest). */
export function useNpcs(): Npc[] {
  return useSyncExternalStore((l) => {
    listeners.add(l)
    return () => listeners.delete(l)
  }, loadNpcs)
}

export function createNpc(input: NpcDraft): Npc {
  const npc: Npc = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() }
  saveAll([...loadNpcs(), npc])
  return npc
}

export function updateNpc(id: string, patch: Partial<NpcDraft>): Npc | undefined {
  const all = loadNpcs()
  const idx = all.findIndex((n) => n.id === id)
  if (idx === -1) return undefined
  const next = { ...all[idx], ...patch }
  saveAll(all.map((n, i) => (i === idx ? next : n)))
  return next
}

export function removeNpc(id: string): void {
  saveAll(loadNpcs().filter((n) => n.id !== id))
}

/** The NPC a link like [[Name]] means: matched by name, ignoring case. */
export function findNpcByName(npcs: Npc[], name: string): Npc | undefined {
  const want = name.trim().toLowerCase()
  return want ? npcs.find((n) => n.name.trim().toLowerCase() === want) : undefined
}

/** The card as players may see it (a handout): the DM's secrets and private notes are left out. */
export function npcPlayerMarkdown(npc: Npc): string {
  const lines = [[npc.race, npc.occupation].filter(Boolean).join(', ')]
  if (npc.hook?.trim()) lines.push(`*${npc.hook.trim()}*`)
  if (npc.voice?.trim()) lines.push(`**Voice and manner.** ${npc.voice.trim()}`)
  if (npc.foundAt?.trim()) lines.push(`**Found at.** ${npc.foundAt.trim()}`)
  return lines.filter(Boolean).join('\n\n')
}

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/**
 * The goblin's drafted card (its draft_npc proposal), checked, or null if there isn't a usable one. Only fills what's
 * still empty in `current`, so nothing the DM already wrote is replaced. The race always has a value (the picker's
 * first), so it takes the goblin's when that's one of the app's races.
 */
export function fillFromGoblin(current: NpcDraft, proposals: { tool: string; input: unknown }[] | undefined): NpcDraft | null {
  const found = proposals?.find((p) => p.tool === 'draft_npc')
  if (!found || typeof found.input !== 'object' || found.input === null) return null
  const d = found.input as Record<string, unknown>
  const pick = (have: string | undefined, v: unknown, max: number): string => (have?.trim() ? have : text(v, max))
  const race = RACES.find((r) => r.name.toLowerCase() === text(d.race, 40).toLowerCase())?.name
  const next: NpcDraft = {
    ...current,
    race: race ?? current.race,
    name: pick(current.name, d.name, 80),
    occupation: pick(current.occupation, d.occupation, 80),
    hook: pick(current.hook, d.hook, 200),
    voice: pick(current.voice, d.voice, 400),
    wants: pick(current.wants, d.wants, 400),
    secrets: pick(current.secrets, d.secrets, 600),
    foundAt: pick(current.foundAt, d.foundAt, 200)
  }
  return next.hook || next.voice || next.wants || next.secrets ? next : null
}
