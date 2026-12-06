import { useEffect, useState } from 'react'
import './goblin.css'
import type { GoblinUsage } from '@shared/relay'

const usd = (micro: number): string => `$${(micro / 1_000_000).toFixed(micro < 100_000 ? 3 : 2)}`

/** The admin's view of the goblin's spending this month: the total against the cap, and who asked how much. */
export function GoblinUsagePanel(): JSX.Element {
  const [usage, setUsage] = useState<GoblinUsage | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void window.goblin.relay.goblinUsage().then((r) => (r.ok ? setUsage(r.data) : setError(r.error)))
  }, [])

  if (error) return <p className="st-hint">Goblin usage: {error}</p>
  if (!usage) return <p className="st-hint">Counting the goblin’s shinies…</p>
  const share = Math.min(1, usage.spentMicro / usage.capMicro)
  return (
    <div className="st-row st-row--stack gb-gob-usage">
      <span className="st-row-text">
        <strong>Goblin this month</strong>
        <small>
          {usd(usage.spentMicro)} of the {usd(usage.capMicro)} cap · {usage.users.reduce((n, u) => n + u.asks, 0)} asks · {usage.dailyAsks} a day each (you’re unlimited)
        </small>
      </span>
      <span className="gb-gob-usage-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} aria-label="Share of the monthly cap spent">
        <span style={{ width: `${share * 100}%` }} />
      </span>
      {usage.users.length > 0 && (
        <ul className="gb-gob-usage-list">
          {usage.users.map((u) => (
            <li key={u.username}>
              <span>{u.username}</span>
              <span>
                {u.asks} ask{u.asks === 1 ? '' : 's'} · {usd(u.micro)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
