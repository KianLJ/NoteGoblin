import { useSyncExternalStore } from 'react'
import { emptyInitiativeState, type InitiativeState } from '@shared/encounter'
import { activeBattle, emptyBattleLibrary, emptyBattleMap, type BattleLibrary, type BattleMap } from '@shared/battleMap'
import { loadSavedEncounters } from '../../data/savedEncounters'

/**
 * The DM's live encounter — the initiative order and the battle map — held
 * outside any one component so the initiative tracker (right panel) and the
 * Combat tab edit the same fight. In memory for this run of the app, like the
 * tracker always was.
 */
let encounter: InitiativeState = emptyInitiativeState()
let battleMap: BattleMap = emptyBattleMap()
// The campaign's battles; the active one's map is `battleMap` above while it's open (written back on switching and saving).
let library: BattleLibrary = emptyBattleLibrary()
const listeners = new Set<() => void>()
const notify = (): void => listeners.forEach((l) => l())
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

type Update<T> = T | ((prev: T) => T)

export function setEncounter(update: Update<InitiativeState>): void {
  const next = typeof update === 'function' ? update(encounter) : update
  if (next === encounter) return
  encounter = next
  notify()
}

// Undo and redo for the map: every finished change (a token moved, a shape placed or resized, fog painted) is one step.
const MAX_UNDO = 100
let past: BattleMap[] = []
let future: BattleMap[] = []

/**
 * Changes the map. `record: false` for changes the DM didn't make by hand
 * (new tokens placed automatically), which shouldn't be undone on their own.
 */
export function setBattleMap(update: Update<BattleMap>, opts: { record?: boolean } = {}): void {
  const next = typeof update === 'function' ? update(battleMap) : update
  if (next === battleMap) return
  if (opts.record !== false) {
    past = [...past.slice(-(MAX_UNDO - 1)), battleMap]
    future = []
  }
  battleMap = next
  notify()
}

export function undoBattleMap(): boolean {
  const prev = past[past.length - 1]
  if (!prev) return false
  past = past.slice(0, -1)
  future = [battleMap, ...future]
  battleMap = prev
  notify()
  return true
}

export function redoBattleMap(): boolean {
  const next = future[0]
  if (!next) return false
  future = future.slice(1)
  past = [...past, battleMap]
  battleMap = next
  notify()
  return true
}

/** A different map entirely (another campaign's, just loaded): replaces it with a fresh undo history. */
export function resetBattleMap(next: BattleMap): void {
  past = []
  future = []
  battleMap = next
  notify()
}

/** The library as it should be saved: the open battle's map is the live one. */
export function currentLibrary(): BattleLibrary {
  return { ...library, battles: library.battles.map((b) => (b.id === library.activeId ? { ...b, map: battleMap } : b)) }
}

/** Battles added, renamed, linked to an encounter or deleted (not the map itself). */
export function setLibrary(update: Update<BattleLibrary>): void {
  const next = typeof update === 'function' ? update(library) : update
  if (next === library) return
  library = next
  notify()
}

/** A campaign's battles just loaded: the active one's map goes up. */
export function loadLibrary(next: BattleLibrary): void {
  library = next
  resetBattleMap(activeBattle(next).map)
}

/** Opens another battle: the current map is kept in its battle, the other's map goes up (with a fresh undo history). */
export function switchBattle(id: string): void {
  if (id === library.activeId || !library.battles.some((b) => b.id === id)) return
  library = { ...currentLibrary(), activeId: id }
  resetBattleMap(activeBattle(library).map)
}

/**
 * Opens the battle made for this saved encounter, if there is one (a session scene loading its encounter), and
 * puts the encounter's saved enemy positions on whichever map is up — so its monsters land where they were saved.
 * Call it before adding the monsters.
 */
export function switchToEncounterBattle(encounterId: string): boolean {
  const b = library.battles.find((x) => x.encounterId === encounterId)
  if (b) switchBattle(b.id)
  applyEncounterPlacements(encounterId)
  return !!b
}

/** The saved encounter's enemy positions onto the map up now, for its monsters' tokens to take when they're placed. */
export function applyEncounterPlacements(encounterId: string): void {
  const saved = loadSavedEncounters().find((e) => e.id === encounterId)?.placements
  if (saved && Object.keys(saved).length) setBattleMap((m) => ({ ...m, placements: { ...m.placements, ...saved } }), { record: false })
}

export function useBattleLibrary(): BattleLibrary {
  return useSyncExternalStore(subscribe, () => library)
}

export const getBattleMap = (): BattleMap => battleMap
export const getEncounter = (): InitiativeState => encounter

export const canUndoBattleMap = (): boolean => past.length > 0
export const canRedoBattleMap = (): boolean => future.length > 0

/** The encounter and its setter — a drop-in for useState<InitiativeState>. */
/**
 * The fight as it stands, kept per campaign on this computer: closing the app (to re-host, or after a crash) used to
 * lose it all, every rolled initiative, hit point and the round, leaving the DM to roll it again.
 */
const fightKey = (campaignId: string): string => `notegoblin:fight:${campaignId}`

export function saveFight(campaignId: string, state: InitiativeState): void {
  try {
    if (state.combatants.length) localStorage.setItem(fightKey(campaignId), JSON.stringify(state))
    else localStorage.removeItem(fightKey(campaignId))
  } catch {
    /* best effort: the fight still runs */
  }
}

/** The campaign's saved fight, when the tracker is empty (a fight already running is never replaced). */
export function restoreFight(campaignId: string): void {
  if (encounter.combatants.length) return
  try {
    const saved = JSON.parse(localStorage.getItem(fightKey(campaignId)) ?? 'null') as InitiativeState | null
    if (saved && Array.isArray(saved.combatants) && saved.combatants.length) setEncounter({ ...emptyInitiativeState(), ...saved })
  } catch {
    /* unreadable: start empty */
  }
}

export function useEncounter(): [InitiativeState, typeof setEncounter] {
  return [useSyncExternalStore(subscribe, () => encounter), setEncounter]
}

export function useBattleMap(): [BattleMap, typeof setBattleMap] {
  return [useSyncExternalStore(subscribe, () => battleMap), setBattleMap]
}
