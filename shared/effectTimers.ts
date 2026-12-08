/**
 * Condition timers for the initiative tracker: how long a status effect on a
 * combatant lasts, counted in turns, and taking it off by itself when it ends.
 * The effect itself still lives in Combatant.statusEffects (that list is what
 * syncs with player sheets); a timer only says when to take it out again.
 */
import type { Combatant, InitiativeState } from './encounter'

export interface EffectTimer {
  /** The status effect (an entry in the combatant's statusEffects) this counts down. */
  effect: string
  /** Whose turns it counts: the combatant whose turn it was when it went on (a length in rounds), the affected one, or the one named in "until the start of X's next turn". */
  anchorId: string
  /** Counts at the start or at the end of that combatant's turn. */
  at: 'start' | 'end'
  /** How many of those turn starts or ends are still to come; it wears off when this reaches 0. */
  turns: number
  /** A length in rounds: shown as rounds left rather than "until the start of X's turn". */
  rounds?: boolean
}

export type EffectDuration =
  | { kind: 'untilRemoved' }
  | { kind: 'rounds'; rounds: number }
  | { kind: 'endOfNextTurn' }
  | { kind: 'startOfNextTurn'; whoId: string }

/**
 * The timer for an effect put on `targetId` while it is `activeId`'s turn
 * (undefined before combat starts), or null when it lasts until removed.
 */
export function makeEffectTimer(effect: string, targetId: string, duration: EffectDuration, activeId: string | undefined): EffectTimer | null {
  switch (duration.kind) {
    case 'untilRemoved':
      return null
    case 'rounds':
      if (duration.rounds < 1) return null
      // A round later is the start of the same combatant's next turn; before combat, count the affected one's own turns instead.
      return activeId
        ? { effect, anchorId: activeId, at: 'start', turns: duration.rounds, rounds: true }
        : { effect, anchorId: targetId, at: 'end', turns: duration.rounds, rounds: true }
    case 'endOfNextTurn':
      // Put on during its own turn, the end of this turn doesn't count: its next one does.
      return { effect, anchorId: targetId, at: 'end', turns: activeId === targetId ? 2 : 1 }
    case 'startOfNextTurn':
      return { effect, anchorId: duration.whoId, at: 'start', turns: 1 }
  }
}

/** A combatant's timers with the one for `effect` swapped for `timer` (or just taken out when it's null). */
export function withEffectTimer(timers: EffectTimer[] | undefined, effect: string, timer: EffectTimer | null): EffectTimer[] {
  const rest = (timers ?? []).filter((t) => t.effect !== effect)
  return timer ? [...rest, timer] : rest
}

export interface WornOff {
  combatantId: string
  name: string
  effect: string
}

/**
 * Counts every timer on: `endedId`'s turn just ended and `startedId`'s just
 * started. Effects whose timer runs out come off the combatant and are listed
 * in `wornOff`. With `step` +1 (going back a turn: pass the turn going back to
 * as `endedId` and the one being left as `startedId`) it winds the count back
 * instead; nothing comes back that already wore off.
 */
export function tickEffectTimers(state: InitiativeState, endedId: string | undefined, startedId: string | undefined, step: -1 | 1 = -1): { state: InitiativeState; wornOff: WornOff[] } {
  const wornOff: WornOff[] = []
  let changed = false
  const combatants = state.combatants.map((c): Combatant => {
    if (!c.effectTimers?.length) return c
    changed = true
    const left: EffectTimer[] = []
    const gone: string[] = []
    for (const t of c.effectTimers) {
      // Taken off some other way (by hand, or from a player's sheet): the timer goes with it.
      if (!c.statusEffects.includes(t.effect)) continue
      const counts = (t.at === 'end' && t.anchorId === endedId) || (t.at === 'start' && t.anchorId === startedId)
      const turns = counts ? t.turns + step : t.turns
      if (turns <= 0) gone.push(t.effect)
      else left.push(turns === t.turns ? t : { ...t, turns })
    }
    for (const effect of gone) wornOff.push({ combatantId: c.id, name: c.name, effect })
    return { ...c, statusEffects: gone.length ? c.statusEffects.filter((e) => !gone.includes(e)) : c.statusEffects, effectTimers: left }
  })
  return { state: changed ? { ...state, combatants } : state, wornOff }
}

/** Short words for an effect's chip: "3 rounds left", "until the end of its turn", "until the start of Aria's turn". `nameOf` gives undefined for someone the reader can't see. */
export function effectTimerText(timer: EffectTimer, selfId: string, nameOf: (id: string) => string | undefined): string {
  if (timer.rounds) return `${timer.turns} ${timer.turns === 1 ? 'round' : 'rounds'} left`
  const name = timer.anchorId === selfId ? 'its' : nameOf(timer.anchorId)
  const whose = name === 'its' ? 'its' : name ? `${name}'s` : 'a'
  const turn = timer.turns > 1 ? 'next turn' : 'turn'
  return `until the ${timer.at} of ${whose} ${turn}`
}
