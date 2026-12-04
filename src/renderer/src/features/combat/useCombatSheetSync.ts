import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { CharacterSheet } from '@shared/ipc'
import {
  conditionsKey,
  fightConditionsForSheet,
  fightSheetConditions,
  sheetConditionsInFight,
  takeEcho,
  withCombatantHp,
  withSheetConditions,
  type DeathSaves,
  type SheetFromFight
} from '@shared/encounter'
import { deriveSheet, getActivePacksKey, subscribeActivePacks } from '@shared/content/sheet'
import { isTestUser } from '@shared/battleMap'
import { getEncounter, setEncounter, useEncounter } from './encounterStore'

/**
 * One thing kept the same in the fight and on players' sheets: the sheet's value last seen, and the values sent to
 * it not yet seen back, per player. Values are compared as strings.
 */
interface Track {
  seen: Map<string, string>
  pending: Map<string, string[]>
}
const track = (): Track => ({ seen: new Map(), pending: new Map() })

/** The sheet's value changed: whether that's news for the fight, rather than the echo of something the fight sent. */
function sheetNews(t: Track, userId: string, value: string): boolean {
  if (t.seen.get(userId) === value) return false
  t.seen.set(userId, value)
  const rest = takeEcho(t.pending.get(userId) ?? [], value)
  if (rest) {
    t.pending.set(userId, rest)
    return false
  }
  // The player changed it themselves: that's the latest, whatever was on its way to them.
  t.pending.delete(userId)
  return true
}

/** The fight's value isn't the sheet's: whether to send it (it isn't already on its way). Records it as sent. */
function fightNews(t: Track, userId: string, fight: string, sheet: string): boolean {
  const sent = t.pending.get(userId) ?? []
  if (fight === sheet || sent[sent.length - 1] === fight) return false
  t.pending.set(userId, [...sent, fight].slice(-20))
  return true
}

const savesKey = (s: DeathSaves | null | undefined): string => (s ? `${s.successes}/${s.failures}` : '')

/**
 * Keeps the party's combatants and their character sheets in step (mounted
 * by the app shell in DM mode). From the sheets: max HP, AC and darkvision
 * always, and current HP, conditions and death saves whenever the player's
 * own sheet changes them. Back to the sheets, while hosting: the DM changing
 * a player's hit points, conditions or death saves in the fight sends them to
 * that player's sheet.
 */
export function useCombatSheetSync(playerCharacters: Map<string, CharacterSheet>, hosting: boolean): void {
  const [encounter] = useEncounter()
  // The campaign's packs arrive a moment after its players' sheets can: worked out without them, a homebrew item's AC
  // (or HP, or darkvision) was missing on the DM's side until that player next changed their sheet.
  const packsKey = useSyncExternalStore(subscribeActivePacks, getActivePacksKey)
  const hp = useRef(track())
  const conditions = useRef(track())
  const saves = useRef(track())

  // Sheets into the fight (worked out from the store's current state, not inside an updater, so the records above change once).
  useEffect(() => {
    let state = getEncounter()
    const update = (id: string, patch: (c: (typeof state.combatants)[number]) => Partial<(typeof state.combatants)[number]>): void => {
      state = { ...state, combatants: state.combatants.map((x) => (x.id === id ? { ...x, ...patch(x) } : x)) }
    }
    for (const c of getEncounter().combatants) {
      if (c.kind !== 'player' || !c.userId) continue
      const sheet = playerCharacters.get(c.userId)
      if (!sheet) continue
      const { derived } = deriveSheet(sheet)
      const darkvision = derived.senses.darkvision?.range ?? 0
      if (derived.maxHp !== c.maxHp || derived.armorClass !== c.ac || (c.darkvision ?? 0) !== darkvision) {
        update(c.id, () => ({ maxHp: derived.maxHp, ac: derived.armorClass, darkvision }))
      }
      if (sheetNews(hp.current, c.userId, String(sheet.currentHp)) && c.currentHp !== sheet.currentHp) {
        state = withCombatantHp(state, c.id, sheet.currentHp)
      }
      const fromSheet = sheetConditionsInFight(sheet.activeConditions, sheet.exhaustionLevel ?? 0)
      if (sheetNews(conditions.current, c.userId, conditionsKey(fromSheet))) {
        update(c.id, (x) => (conditionsKey(fightSheetConditions(x.statusEffects)) === conditionsKey(fromSheet) ? {} : { statusEffects: withSheetConditions(x.statusEffects, fromSheet) }))
      }
      // Death saves only mean something in the fight while they're down (null otherwise).
      if (sheet.deathSaves && sheetNews(saves.current, c.userId, savesKey(sheet.deathSaves))) {
        update(c.id, (x) => (x.deathSaves && savesKey(x.deathSaves) !== savesKey(sheet.deathSaves) ? { deathSaves: { ...sheet.deathSaves } } : {}))
      }
    }
    if (state !== getEncounter()) setEncounter(state)
  }, [playerCharacters, encounter.combatants.length, packsKey])

  // The fight back into the sheets: a change the DM made (not one that just came from the sheet).
  useEffect(() => {
    if (!hosting) return
    for (const c of encounter.combatants) {
      // A test player's sheet is the DM's own character: the fight doesn't write to it.
      if (c.kind !== 'player' || !c.userId || isTestUser(c.userId)) continue
      const sheet = playerCharacters.get(c.userId)
      if (!sheet) continue
      const patch: SheetFromFight = {}
      if (fightNews(hp.current, c.userId, String(c.currentHp), String(sheet.currentHp))) patch.currentHp = c.currentHp
      const fromSheet = sheetConditionsInFight(sheet.activeConditions, sheet.exhaustionLevel ?? 0)
      if (fightNews(conditions.current, c.userId, conditionsKey(fightSheetConditions(c.statusEffects)), conditionsKey(fromSheet))) {
        Object.assign(patch, fightConditionsForSheet(c.statusEffects, sheet.activeConditions))
      }
      if (c.deathSaves && fightNews(saves.current, c.userId, savesKey(c.deathSaves), savesKey(sheet.deathSaves))) patch.deathSaves = { ...c.deathSaves }
      if (Object.keys(patch).length) void window.goblin.characters.setPlayerHp(c.userId, patch)
    }
  }, [encounter.combatants, playerCharacters, hosting])
}
