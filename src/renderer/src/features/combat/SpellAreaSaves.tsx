// Under a selected spell area's options on the DM's map: who it covers, and
// "Ask for saves" — players inside get the forced-roll prompt (their own sheet
// rolls it), monsters inside roll from their statblock — then who passed.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { tokensInTemplate, type BattleMap, type MapTemplate } from '@shared/battleMap'
import { ABILITIES, type Ability } from '@shared/dnd5e'
import type { Combatant } from '@shared/encounter'
import { monsterSaveBonus } from '@shared/statblockRolls'
import type { BestiaryMonster } from '../../data/bestiary'
import { ensureDiceLogListening, getDiceLog, performCheckRoll, subscribeDiceLog } from '../dice/diceLogStore'
import { NumField } from '../../ui/NumField'

interface Asked {
  label: string
  dc: number
  /** Who was inside when asked. */
  ids: string[]
  /** The rolls already in the log then, so only ones made after count. */
  before: Set<string>
  /** Each monster's total, rolled straight away. */
  monsters: Record<string, number>
}

interface Props {
  t: MapTemplate
  map: BattleMap
  combatants: Combatant[]
  sessionId: string | null
  /** The DM's id, for the monsters' rolls. */
  rollerId: string
  fromDisplayName: string
  monsterOf: (c: Combatant) => BestiaryMonster | undefined
}

export function SpellAreaSaves({ t, map, combatants, sessionId, rollerId, fromDisplayName, monsterOf }: Props): JSX.Element {
  const [ability, setAbility] = useState<Ability>('dex')
  const [dc, setDc] = useState(15)
  const [asked, setAsked] = useState<Asked | null>(null)
  const log = useSyncExternalStore(subscribeDiceLog, getDiceLog)
  useEffect(ensureDiceLogListening, [])

  const inside = tokensInTemplate(map, t)
    .map((id) => combatants.find((c) => c.id === id))
    .filter((c): c is Combatant => !!c)
  const byId = new Map(combatants.map((c) => [c.id, c]))
  const canSave = (c: Combatant): boolean => (c.kind === 'monster' && c.currentHp > 0) || (c.kind === 'player' && !!c.userId && !c.test && !!sessionId)

  function ask(): void {
    const label = `${ABILITIES.find((a) => a.id === ability)!.label} Saving Throw`
    const monsters: Record<string, number> = {}
    const before = new Set(getDiceLog().map((e) => e.id))
    for (const c of inside) {
      if (c.kind === 'monster' && canSave(c)) {
        const m = monsterOf(c)
        const bonus = monsterSaveBonus(m?.saves, ability, m?.[ability])
        monsters[c.id] = performCheckRoll(sessionId, rollerId, c.name, bonus, 'normal', true, label, dc).total ?? 0
      } else if (canSave(c)) {
        void window.goblin.dice.forceRoll(sessionId!, c.userId!, { id: crypto.randomUUID(), mode: 'saving-throw', ability, dc, label, fromDisplayName })
      }
    }
    setAsked({ label, dc, ids: inside.map((c) => c.id), before, monsters })
  }

  const totalOf = (c: Combatant): number | null => {
    if (!asked) return null
    if (c.id in asked.monsters) return asked.monsters[c.id]
    const e = log.find((x) => !asked.before.has(x.id) && x.rollerId === c.userId && x.label === asked.label)
    return e?.total ?? null
  }

  const resultOf = (c: Combatant): { text: string; colour: string } => {
    if (!canSave(c)) return { text: c.kind === 'vehicle' ? 'No save' : c.kind === 'monster' ? 'Dead' : 'Not at the table', colour: 'var(--text-muted)' }
    const total = totalOf(c)
    if (total === null) return { text: 'Waiting', colour: 'var(--text-muted)' }
    return total >= asked!.dc ? { text: `Passed (${total})`, colour: 'var(--success)' } : { text: `Failed (${total})`, colour: 'var(--danger)' }
  }

  const listed = asked ? asked.ids.map((id) => byId.get(id)).filter((c): c is Combatant => !!c) : inside

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--border-subtle)', paddingTop: 6, fontSize: 12 }}>
      <span style={{ color: 'var(--text-secondary)' }}>{asked ? asked.label + ', DC ' + asked.dc : inside.length ? `Covers ${inside.length}` : 'Covers no one'}</span>
      {listed.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 160, overflowY: 'auto' }}>
          {listed.map((c) => {
            const r = asked ? resultOf(c) : null
            return (
              <li key={c.id} style={{ display: 'flex', gap: 8 }}>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                {r && <span style={{ color: r.colour, fontWeight: 600 }}>{r.text}</span>}
              </li>
            )
          })}
        </ul>
      )}
      {inside.some(canSave) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <select className="gb-input" value={ability} onChange={(e) => setAbility(e.target.value as Ability)} style={{ fontSize: 12, padding: '2px 4px', minWidth: 0 }} aria-label="Saving throw">
            {ABILITIES.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
          <span style={{ color: 'var(--text-secondary)' }}>DC</span>
          <NumField min={1} className="gb-input" value={dc} onChange={(n) => setDc(n || 1)} style={{ width: 44, padding: '2px 4px', fontSize: 12, textAlign: 'center' }} aria-label="DC" />
          <button type="button" className="gb-btn" onClick={ask} style={{ fontSize: 12, padding: '3px 8px', marginLeft: 'auto', whiteSpace: 'nowrap' }}>
            {asked ? 'Ask again' : 'Ask for saves'}
          </button>
        </div>
      )}
    </div>
  )
}
