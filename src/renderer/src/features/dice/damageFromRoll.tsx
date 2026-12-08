import { useEffect, useSyncExternalStore } from 'react'
import type { DiceRollLogEntry } from '@shared/dice'
import type { Combatant } from '@shared/encounter'
import { isTestUser } from '@shared/battleMap'
import { DAMAGE_SCALES, concentrationDc, isConcentrating, scaleDamage, statblockConSave, type DamageScale } from '@shared/damageRolls'
import type { BestiaryMonster } from '../../data/bestiary'
import { performCheckRoll } from './diceLogStore'
import { XIcon } from '../../ui/icons'

/**
 * A roll from the roll log picked to apply (DM only): click someone in the
 * initiative tracker or on the battle map and it comes off their hit points
 * (or, as healing, goes on). It stays picked so an area spell can hit several
 * people, until cancelled. A hit on someone concentrating asks for a save.
 * Outside React like the roll log, since the tray, the tracker and the map
 * are separate trees.
 */
export interface PickedRoll {
  entryId: string
  label: string
  total: number
  heal: boolean
  scale: DamageScale
}

interface ConcentrationCheck {
  key: string
  combatantId: string
  dc: number
}

let picked: PickedRoll | null = null
let checks: ConcentrationCheck[] = []
const listeners = new Set<() => void>()
const notify = (): void => listeners.forEach((l) => l())
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Whether a logged roll is a number you could take off someone: a total you can see, and not a d20 check. */
export const canApplyRoll = (entry: DiceRollLogEntry): boolean => entry.total !== null && entry.total > 0 && entry.advantage === undefined

/** Picks a roll to apply, or un-picks it if it was the one picked. */
export function togglePickedRoll(entry: DiceRollLogEntry): void {
  picked = picked?.entryId === entry.id || entry.total === null ? null : { entryId: entry.id, label: entry.label ?? entry.formula, total: entry.total, heal: false, scale: 'full' }
  notify()
}

export function clearPickedRoll(): void {
  picked = null
  notify()
}

function setPicked(fields: Partial<PickedRoll>): void {
  if (picked) picked = { ...picked, ...fields }
  notify()
}

export const usePickedRoll = (): PickedRoll | null => useSyncExternalStore(subscribe, () => picked)
const useChecks = (): ConcentrationCheck[] => useSyncExternalStore(subscribe, () => checks)

/** What the picked roll does to someone: "12 damage", "Heals 7". */
export function pickedRollText(p: PickedRoll): string {
  return p.heal ? `heals ${p.total}` : `${scaleDamage(p.total, p.scale)} damage`
}

/**
 * Applies the picked roll to `c` through the caller's own hit point change (so a player's temporary hit points,
 * a vehicle's threshold and undo work as they do for typed damage). Says what happened ("Goblin takes 12 damage."),
 * or null when no roll is picked.
 */
export function applyPickedRoll(c: Combatant, changeHp: (c: Combatant, amount: number, kind: 'damage' | 'heal') => void): string | null {
  if (!picked) return null
  if (picked.heal) {
    changeHp(c, picked.total, 'heal')
    return `${c.name} heals ${picked.total}.`
  }
  const amount = scaleDamage(picked.total, picked.scale)
  if (amount <= 0) return `${c.name} takes no damage.`
  changeHp(c, amount, 'damage')
  if (c.currentHp > 0 && isConcentrating(c.statusEffects)) {
    checks = [...checks.filter((x) => x.combatantId !== c.id), { key: `${c.id}:${Date.now()}`, combatantId: c.id, dc: concentrationDc(amount) }]
    notify()
    return `${c.name} takes ${amount} damage, and must make a concentration save (DC ${concentrationDc(amount)}).`
  }
  return `${c.name} takes ${amount} damage.`
}

const dropCheck = (key: string): void => {
  checks = checks.filter((x) => x.key !== key)
  notify()
}

/** The picked roll's options, and any concentration saves its hits asked for. Shown at the top of the initiative tracker. */
export function DamageFromRollBar({ sessionId, combatants, monsters }: { sessionId: string | null; combatants: Combatant[]; monsters: BestiaryMonster[] }): JSX.Element | null {
  const roll = usePickedRoll()
  const pending = useChecks()

  useEffect(() => {
    if (!roll) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') clearPickedRoll()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [!!roll])

  const shown = pending.flatMap((check) => {
    const c = combatants.find((x) => x.id === check.combatantId)
    return c ? [{ check, c }] : []
  })
  if (!roll && shown.length === 0) return null

  async function askToRoll(c: Combatant, dc: number, key: string): Promise<void> {
    if (!sessionId || !c.userId) return
    const me = await window.goblin.identity.getCurrent()
    void window.goblin.dice.forceRoll(sessionId, c.userId, { id: crypto.randomUUID(), mode: 'saving-throw', ability: 'con', dc, label: 'Concentration', fromDisplayName: me?.displayName ?? 'The DM' })
    dropCheck(key)
  }

  function rollForMonster(c: Combatant, dc: number, key: string): void {
    const m = monsters.find((x) => x.index === c.monsterIndex)
    // Private, like the DM's other rolls for monsters: the log shows whether it held.
    performCheckRoll(sessionId, c.id, c.name, statblockConSave(m?.saves, m?.con), 'normal', true, 'Concentration (Constitution save)', dc)
    dropCheck(key)
  }

  return (
    <div className="it-dmgroll">
      {roll && (
        <div className="it-dmgroll-pick">
          <div className="it-dmgroll-head">
            <strong>{roll.label}</strong>
            <span>
              {roll.total} rolled, {pickedRollText(roll)}
            </span>
            <button type="button" className="it-icon-btn" onClick={clearPickedRoll} title="Stop applying this roll (Esc)" aria-label="Stop applying this roll">
              <XIcon size={12} />
            </button>
          </div>
          <div className="it-dmgroll-opts">
            <div className="it-seg" role="group" aria-label="Damage or healing">
              <button type="button" className={!roll.heal ? 'it-seg--on' : ''} onClick={() => setPicked({ heal: false })}>
                Damage
              </button>
              <button type="button" className={roll.heal ? 'it-seg--on' : ''} onClick={() => setPicked({ heal: true })}>
                Healing
              </button>
            </div>
            {!roll.heal && (
              <div className="it-seg" role="group" aria-label="How much lands">
                {DAMAGE_SCALES.map((s) => (
                  <button key={s.id} type="button" className={roll.scale === s.id ? 'it-seg--on' : ''} onClick={() => setPicked({ scale: s.id })} title={s.title}>
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <span className="it-dmgroll-hint">Click everyone it hits, here or on the map.</span>
        </div>
      )}
      {shown.map(({ check, c }) => {
        const player = c.kind === 'player' && !!c.userId && !isTestUser(c.userId) && !!sessionId
        return (
          <div key={check.key} className="it-dmgroll-check">
            <span>
              <strong>{c.name}</strong> is concentrating: Constitution save, DC {check.dc}
            </span>
            {player ? (
              <button type="button" className="it-dmgroll-act" onClick={() => void askToRoll(c, check.dc, check.key)} title={`Ask ${c.name} to roll it`}>
                Ask them to roll
              </button>
            ) : c.kind === 'monster' ? (
              <button type="button" className="it-dmgroll-act" onClick={() => rollForMonster(c, check.dc, check.key)} title="Roll it now, privately">
                Roll it
              </button>
            ) : null}
            <button type="button" className="it-icon-btn" onClick={() => dropCheck(check.key)} title="Dismiss" aria-label="Dismiss">
              <XIcon size={12} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
