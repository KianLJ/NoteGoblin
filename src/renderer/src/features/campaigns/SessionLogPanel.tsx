import { useEffect, useState } from 'react'
import { minutesBetween, sessionLogTotals, type SessionLog, type SessionLogDice } from '@shared/sessionLog'

/**
 * The Session log box: every time the DM hosted this campaign — when, who came and as whom, the session decks shown,
 * the fights and the dice — written by the DM's app as it happened (shared/sessionLog.ts), and totals across them all.
 * A player reads the same, with only their own dice.
 */
export function SessionLogPanel({ sessionId, campaignId, isDm }: { sessionId: string | null; campaignId: string | null; isDm: boolean }): JSX.Element {
  const [tab, setTab] = useState<'sessions' | 'totals'>('sessions')
  const [logs, setLogs] = useState<SessionLog[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!campaignId) return setLogs(null)
    const read = (): void => {
      void window.goblin.sessionLogs.get(campaignId, sessionId ?? undefined).then((r) => {
        if (r.ok) {
          setLogs(r.data)
          setError(null)
        } else setError(r.error)
      })
    }
    read()
    return window.goblin.campaigns.onChanged((e) => {
      if (e.campaignId === campaignId) read()
    })
  }, [campaignId, sessionId])

  if (!campaignId) return <p className="gb-stash-empty gb-session-log-empty">Open a campaign to see its session log.</p>
  return (
    <div className="gb-quests-box">
      <div className="gb-quests-tabs" role="tablist" aria-label="Each session or the totals">
        {(['sessions', 'totals'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className="gb-quests-tab" onClick={() => setTab(t)}>
            {t === 'sessions' ? 'Sessions' : 'Totals'}
          </button>
        ))}
      </div>
      <div className="gb-stash">
        {error && <p className="gb-stash-hint">{error}</p>}
        {logs && logs.length === 0 && (
          <p className="gb-stash-hint">
            {isDm ? 'Nothing yet. Each time you host, the session is written down here as it goes.' : 'Nothing yet. Sessions the DM hosts are written down here.'}
          </p>
        )}
        {logs && logs.length > 0 && (tab === 'sessions' ? logs.map((log, i) => <SessionEntry key={log.id} log={log} isDm={isDm} open={i === 0} />) : <Totals logs={logs} isDm={isDm} />)}
      </div>
    </div>
  )
}

function SessionEntry({ log, isDm, open }: { log: SessionLog; isDm: boolean; open: boolean }): JSX.Element {
  const people = new Map<string, { name: string; characters: string[] }>()
  for (const s of log.attendance) {
    const p = people.get(s.userId) ?? { name: s.name, characters: [] }
    for (const c of s.characters) if (!p.characters.includes(c)) p.characters.push(c)
    people.set(s.userId, p)
  }
  const dice = Object.values(log.dice)
  return (
    <details className="gb-session-log-entry" open={open}>
      <summary>
        <span className="gb-stash-item-name">{longDate(log.startedAt)}</span>
        <span className="gb-stash-hint">
          {timeOfDay(log.startedAt)} to {log.endedAt ? timeOfDay(log.endedAt) : 'now'} · {log.endedAt ? duration(minutesBetween(log.startedAt, log.endedAt)) : 'still going'}
        </span>
      </summary>

      <div className="gb-quests-heading">At the table</div>
      {people.size === 0 ? (
        <p className="gb-stash-hint">No players joined.</p>
      ) : (
        <ul className="gb-session-log-lines">
          {[...people.values()].map((p) => (
            <li key={p.name}>{p.characters.length ? `${p.name}, playing ${list(p.characters)}` : p.name}</li>
          ))}
        </ul>
      )}

      {log.decks.length > 0 && (
        <>
          <div className="gb-quests-heading">Shown</div>
          <ul className="gb-session-log-lines">
            {log.decks.map((d) => (
              <li key={d.deckId}>
                {d.title || 'A deleted session'}: {d.scenes.length} {d.scenes.length === 1 ? 'scene' : 'scenes'}
              </li>
            ))}
          </ul>
        </>
      )}

      {log.fights.length > 0 && (
        <>
          <div className="gb-quests-heading">Fights</div>
          <ul className="gb-session-log-lines">
            {log.fights.map((f, i) => (
              <li key={f.startedAt + i}>
                {f.rounds} {f.rounds === 1 ? 'round' : 'rounds'}
                {f.foes.length > 0 && ` against ${list(f.foes)}`}.{f.defeated.length > 0 && ` Defeated: ${list(f.defeated)}.`}
                {f.downed.length > 0 && ` Went down: ${list(f.downed)}.`}
              </li>
            ))}
          </ul>
        </>
      )}

      {dice.length > 0 && (
        <>
          <div className="gb-quests-heading">{isDm ? 'Dice' : 'Your dice'}</div>
          <DiceTable rows={dice} />
        </>
      )}
    </details>
  )
}

function Totals({ logs, isDm }: { logs: SessionLog[]; isDm: boolean }): JSX.Element {
  const t = sessionLogTotals(logs)
  const withDice = t.players.filter((p) => p.rolls > 0)
  return (
    <>
      <dl className="gb-session-log-totals">
        <Stat label="Sessions" value={t.sessions} />
        <Stat label="Time played" value={duration(t.minutes)} />
        <Stat label="Fights" value={t.fights} />
        <Stat label="Rounds fought" value={t.rounds} />
        <Stat label="Foes defeated" value={t.defeated} />
      </dl>
      {t.players.some((p) => p.sessions > 0) && (
        <>
          <div className="gb-quests-heading">Sessions attended</div>
          <ul className="gb-session-log-lines">
            {t.players
              .filter((p) => p.sessions > 0)
              .map((p) => (
                <li key={p.userId}>
                  {p.name}: {p.sessions} of {t.sessions}
                </li>
              ))}
          </ul>
        </>
      )}
      {withDice.length > 0 && (
        <>
          <div className="gb-quests-heading">{isDm ? 'Dice' : 'Your dice'}</div>
          <DiceTable rows={withDice} />
        </>
      )}
    </>
  )
}

function Stat({ label, value }: { label: string; value: string | number }): JSX.Element {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function DiceTable({ rows }: { rows: SessionLogDice[] }): JSX.Element {
  return (
    <table className="gb-session-log-dice">
      <thead>
        <tr>
          <th scope="col">Who</th>
          <th scope="col">Rolls</th>
          <th scope="col">Natural 20s</th>
          <th scope="col">Natural 1s</th>
          <th scope="col">Damage</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((d, i) => (
          <tr key={d.name + i}>
            <th scope="row">{d.name || 'Someone'}</th>
            <td>{d.rolls}</td>
            <td>{d.nat20s}</td>
            <td>{d.nat1s}</td>
            <td>{d.damage}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const list = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)
const longDate = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const timeOfDay = (iso: string): string => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

function duration(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (!h) return `${m} min`
  return m ? `${h} h ${m} min` : `${h} h`
}
