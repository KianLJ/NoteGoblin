import { useMemo, useState } from 'react'
import { coinLabel } from '@shared/quests'
import type { StashChange } from '@shared/stash'
import { LOOT_TIER_LABELS, TIER_STAND_IN, lootTier, readRarity, rollLoot, rollLootItem, type LootChoice, type LootMonster, type LootRoll, type LootTier } from '@shared/loot'
import { useEncounter } from '../combat/encounterStore'
import { useAllMonsters } from '../../data/useAllMonsters'
import { useItemChoices, openCodexEntry } from './CodexItemPicker'
import { DiceIcon } from '../player/characterSheetTabs/icons'
import { IconLabel, XIcon } from '../../ui/icons'

/** Everything the Codex has that loot can hand out: gear, and magic items whose rarity is plain (not "varies"). */
function useLootCatalog(): LootChoice[] {
  const choices = useItemChoices()
  return useMemo(
    () =>
      choices.flatMap((c): LootChoice[] => {
        const rarity = readRarity(c.rarity)
        if (c.rarity && !rarity) return []
        return [{ kind: c.kind, id: c.id, name: c.name, rarity }]
      }),
    [choices]
  )
}

/** The enemies in the DM's fight: the beaten ones if any are down yet, else all of them. */
function useFightMonsters(): { monsters: LootMonster[]; beaten: boolean } {
  const [encounter] = useEncounter()
  const { monsters: all } = useAllMonsters()
  return useMemo(() => {
    const found = encounter.combatants.flatMap((c) => {
      const m = c.kind === 'monster' ? all.find((x) => x.index === c.monsterIndex) : undefined
      return m ? [{ cr: m.crNumeric, xp: m.xp, down: c.currentHp <= 0 }] : []
    })
    const down = found.filter((m) => m.down)
    return { monsters: down.length ? down : found, beaten: down.length > 0 }
  }, [encounter, all])
}

/**
 * "Roll loot", on the DM's side of the party stash: treasure for the fight in the initiative tracker (shared/loot.ts),
 * shown to look over — change the coins, drop or re-roll an item — before it goes into the stash.
 */
export function LootRoller({ onChange, coinNames }: { onChange: (c: StashChange) => Promise<boolean>; coinNames: { id: string; name: string }[] }): JSX.Element {
  const catalog = useLootCatalog()
  const fight = useFightMonsters()
  const [haulTier, setHaulTier] = useState<LootTier>(1)
  const [roll, setRoll] = useState<LootRoll | null>(null)
  const [sending, setSending] = useState(false)
  const source = fight.monsters.length ? fight.monsters : [TIER_STAND_IN[haulTier]]
  const tier = lootTier(source)

  const reroll = (): void => setRoll(rollLoot(source, catalog))
  const setItems = (items: LootChoice[]): void => setRoll((r) => r && { ...r, items })

  async function send(): Promise<void> {
    if (!roll) return
    setSending(true)
    // What's left to send if the stash refuses part way (it shows why), so a second try doesn't send things twice.
    const left: LootRoll = { ...roll, coins: { ...roll.coins }, items: [...roll.items] }
    let ok = true
    for (const [coin, n] of Object.entries(roll.coins)) {
      if (n > 0 && !(ok = await onChange({ op: 'coins', coin, delta: n }))) break
      delete left.coins[coin]
    }
    if (ok)
      for (const item of roll.items) {
        if (!(ok = await onChange({ op: 'add', name: item.name, codex: { kind: item.kind, id: item.id } }))) break
        left.items.shift()
      }
    setSending(false)
    setRoll(ok ? null : left)
  }

  if (!roll) {
    return (
      <div className="gb-loot-start">
        <button type="button" className="gb-stash-act" onClick={reroll}>
          <IconLabel icon={<DiceIcon size={12} />}>Roll loot</IconLabel>
        </button>
        {fight.monsters.length ? (
          <span className="gb-stash-hint">
            For the {fight.monsters.length} {fight.beaten ? 'beaten ' : ''}
            {fight.monsters.length === 1 ? 'enemy' : 'enemies'} in the fight
          </span>
        ) : (
          <label className="gb-stash-hint gb-loot-tier">
            No fight on: roll a haul for
            <select className="gb-input gb-stash-coin" value={haulTier} onChange={(e) => setHaulTier(Number(e.target.value) as LootTier)}>
              {([1, 2, 3, 4] as const).map((t) => (
                <option key={t} value={t}>
                  {LOOT_TIER_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    )
  }

  const coins = Object.entries(roll.coins)
  return (
    <section className="gb-loot" aria-label="Rolled loot">
      <div className="gb-quests-heading">Loot · {LOOT_TIER_LABELS[roll.tier]}</div>
      <div className="gb-loot-coins">
        {coins.length === 0 && <span className="gb-stash-hint">No coins.</span>}
        {coins.map(([coin, n]) => (
          <label key={coin} className="gb-loot-coin">
            <input
              className="gb-input gb-stash-add-qty"
              value={n || ''}
              inputMode="numeric"
              placeholder="0"
              aria-label={`How many ${coinLabel(coin, coinNames)}`}
              onChange={(e) => {
                const v = Number(e.target.value.replace(/[^\d]/g, '').slice(0, 7))
                setRoll((r) => r && { ...r, coins: { ...r.coins, [coin]: v } })
              }}
            />
            {coinLabel(coin, coinNames)}
          </label>
        ))}
      </div>
      {roll.items.length === 0 && <p className="gb-stash-hint">No items this time.</p>}
      <ul className="gb-stash-list">
        {roll.items.map((item, i) => (
          <li key={`${i}:${item.kind}:${item.id}`} className="gb-stash-item">
            <div className="gb-stash-item-main">
              <button type="button" className="gb-stash-item-name gb-codex-link" title={`Open ${item.name} from the Codex`} onClick={(e) => openCodexEntry(e.currentTarget, item)}>
                {item.name}
              </button>
              <span className="gb-stash-item-note">{item.rarity ? item.rarity.charAt(0).toUpperCase() + item.rarity.slice(1) : 'Gear'}</span>
            </div>
            <button
              type="button"
              className="gb-switcher-icon"
              title="Roll a different item"
              aria-label={`Roll a different item for ${item.name}`}
              onClick={() => {
                const next = rollLootItem(roll.tier, catalog)
                if (next) setItems(roll.items.map((x, j) => (j === i ? next : x)))
              }}
            >
              <DiceIcon size={12} />
            </button>
            <button type="button" className="gb-switcher-icon gb-switcher-icon--danger" title="Leave it out" aria-label={`Leave out ${item.name}`} onClick={() => setItems(roll.items.filter((_, j) => j !== i))}>
              <XIcon size={11} />
            </button>
          </li>
        ))}
      </ul>
      <div className="gb-loot-actions">
        <button type="button" className="gb-stash-act" onClick={reroll} title={`Roll it all again (${LOOT_TIER_LABELS[tier]})`}>
          Roll again
        </button>
        <button
          type="button"
          className="gb-stash-act"
          onClick={() => {
            const next = rollLootItem(roll.tier, catalog)
            if (next) setItems([...roll.items, next])
          }}
        >
          One more item
        </button>
        <button type="button" className="gb-stash-act gb-loot-cancel" onClick={() => setRoll(null)}>
          Cancel
        </button>
        <button type="button" className="gb-quest-form-save" disabled={sending || (!roll.items.length && !coins.some(([, n]) => n > 0))} onClick={() => void send()}>
          Send to stash
        </button>
      </div>
    </section>
  )
}
