import { useState } from 'react'
import type { GoblinProposal } from '@shared/relay'
import { computeEncounterDifficulty, DIFFICULTY_LABELS } from '@shared/encounter'
import { changeStanding, rangeFor, type CampaignReputation } from '@shared/reputation'
import type { CampaignQuests } from '@shared/quests'
import { formatCr, type BestiaryMonster } from '../../data/bestiary'
import { loadSavedEncounters, saveSavedEncounters } from '../../data/savedEncounters'
import { renderNoteMarkdown } from '../../markdown'
import { performRoll } from '../dice/diceLogStore'
import { diceIn } from './goblinContext'

/** What the goblin's replies can reach in the app: where to roll, the open note, and (for the DM) the campaign. */
export interface GoblinHooks {
  sessionId: string | null
  /** Adds text to the end of the open note, if there's one you can write in. */
  addToNote?: (text: string) => void
  /** The DM's campaign: where proposals land once approved. */
  campaign?: {
    id: string
    createNote: (title: string, body: string) => Promise<unknown>
  }
}

/** Under a finished reply: roll the dice it mentions, copy it, or add it to the open note. */
export function ReplyActions({ text, hooks }: { text: string; hooks: GoblinHooks }): JSX.Element {
  const [done, setDone] = useState<string | null>(null)
  const flash = (what: string): void => {
    setDone(what)
    setTimeout(() => setDone((d) => (d === what ? null : d)), 1600)
  }
  async function roll(d: ReturnType<typeof diceIn>[number]): Promise<void> {
    const me = await window.goblin.identity.getCurrent()
    const entry = performRoll(hooks.sessionId, me?.id ?? 'me', me?.displayName ?? 'You', [{ sides: d.sides as never, count: d.count }], d.modifier, false)
    flash(`${d.label}: ${entry.total}`)
  }
  return (
    <div className="gb-gob-actions">
      {diceIn(text).map((d) => (
        <button key={d.label} type="button" className="gb-gob-action" onClick={() => void roll(d)} title={`Roll ${d.label} in the dice tray`}>
          Roll {d.label}
        </button>
      ))}
      <button
        type="button"
        className="gb-gob-action"
        onClick={() => {
          void navigator.clipboard?.writeText(text)
          flash('Copied')
        }}
      >
        Copy
      </button>
      {hooks.addToNote && (
        <button
          type="button"
          className="gb-gob-action"
          onClick={() => {
            hooks.addToNote!(text)
            flash('Added to your note')
          }}
          title="Add this to the end of the note you have open"
        >
          Add to note
        </button>
      )}
      {done && (
        <span className="gb-gob-action-done" role="status">
          {done}
        </span>
      )}
    </div>
  )
}

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/**
 * Something the goblin offered to make: a fight, a note, a quest or a reputation change. Checked here before anything
 * is shown (it's the model's writing), and nothing happens until the DM presses its button.
 */
export function ProposalCard({ proposal, hooks, monsters, partyLevels }: { proposal: GoblinProposal; hooks: GoblinHooks; monsters: BestiaryMonster[]; partyLevels: number[] }): JSX.Element | null {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | string>('idle')
  const campaign = hooks.campaign
  const input = (proposal.input ?? {}) as Record<string, unknown>
  const doneLabel = state === 'done' ? '✓ Done' : null
  const failed = state !== 'idle' && state !== 'busy' && state !== 'done' ? state : null

  async function run(action: () => Promise<void>): Promise<void> {
    setState('busy')
    try {
      await action()
      setState('done')
    } catch (err) {
      setState(err instanceof Error ? err.message : 'That didn’t work.')
    }
  }

  const button = (label: string, action: () => Promise<void>): JSX.Element => (
    <button type="button" className="gb-gob-card-open" disabled={state === 'busy' || state === 'done'} onClick={() => void run(action)}>
      {doneLabel ?? label}
    </button>
  )

  if (proposal.tool === 'propose_encounter') {
    const title = text(input.title, 80) || 'The goblin’s fight'
    const wanted = Array.isArray(input.monsters) ? input.monsters.slice(0, 6) : []
    const found = wanted.flatMap((w) => {
      const r = w as Record<string, unknown>
      const name = text(r.name, 80).toLowerCase()
      const m = monsters.find((x) => x.name.toLowerCase() === name)
      const count = Math.min(20, Math.max(1, Math.round(Number(r.count) || 1)))
      return m ? [{ m, count }] : []
    })
    if (!found.length) return null
    const xps = found.flatMap(({ m, count }) => Array<number>(count).fill(m.xp))
    const difficulty = partyLevels.length ? DIFFICULTY_LABELS[computeEncounterDifficulty(partyLevels, xps).difficulty] : null
    const tactics = text(input.tactics, 400)
    return (
      <div className="gb-gob-proposal">
        <span className="gb-gob-proposal-kind">Fight{difficulty ? ` · ${difficulty} for your party` : ''}</span>
        <strong>{title}</strong>
        <ul>
          {found.map(({ m, count }) => (
            <li key={m.index}>
              {count} × {m.name} <small>CR {formatCr(m.crNumeric)}</small>
            </li>
          ))}
        </ul>
        {tactics && <p>{tactics}</p>}
        {failed && <p className="gb-gob-proposal-error">{failed}</p>}
        {button('Save to Encounters', async () => {
          saveSavedEncounters([
            ...loadSavedEncounters(),
            { id: crypto.randomUUID(), name: title, monsterIndexes: found.flatMap(({ m, count }) => Array<string>(count).fill(m.index)), tags: ['goblin'], createdAt: new Date().toISOString() }
          ])
        })}
      </div>
    )
  }

  if (!campaign) return null

  if (proposal.tool === 'draft_note') {
    const title = text(input.title, 120) || 'From the goblin'
    const body = text(input.body, 4000)
    if (!body) return null
    return (
      <div className="gb-gob-proposal">
        <span className="gb-gob-proposal-kind">Note</span>
        <strong>{title}</strong>
        <div className="gb-markdown gb-gob-md" dangerouslySetInnerHTML={{ __html: renderNoteMarkdown(body, new Set(), '') }} />
        {failed && <p className="gb-gob-proposal-error">{failed}</p>}
        {button('Add note (DM only)', async () => {
          await campaign.createNote(title, body)
        })}
      </div>
    )
  }

  if (proposal.tool === 'add_quest') {
    const title = text(input.title, 200)
    const detail = text(input.detail, 2000)
    const giver = text(input.giver, 120)
    if (!title) return null
    return (
      <div className="gb-gob-proposal">
        <span className="gb-gob-proposal-kind">Quest · hidden from players until you show it</span>
        <strong>{title}</strong>
        <p>
          {detail}
          {giver && <small> From {giver}.</small>}
        </p>
        {failed && <p className="gb-gob-proposal-error">{failed}</p>}
        {button('Add to quests', async () => {
          const r = await window.goblin.quests.get(campaign.id)
          if (!r.ok) throw new Error(r.error)
          const quest = { id: crypto.randomUUID(), title, detail, status: 'active' as const, shared: false, ...(giver ? { giver } : {}) }
          const saved = await window.goblin.quests.save(campaign.id, { quests: [...r.data.quests, quest] } satisfies CampaignQuests)
          if (!saved.ok) throw new Error(saved.error)
        })}
      </div>
    )
  }

  if (proposal.tool === 'change_reputation') {
    const name = text(input.name, 120)
    const delta = Math.max(-5, Math.min(5, Math.round(Number(input.delta) || 0)))
    const reason = text(input.reason, 240)
    if (!name || !delta) return null
    return (
      <div className="gb-gob-proposal">
        <span className="gb-gob-proposal-kind">Reputation</span>
        <strong>
          {name} {delta > 0 ? `+${delta}` : delta}
        </strong>
        {reason && <p>{reason}</p>}
        {failed && <p className="gb-gob-proposal-error">{failed}</p>}
        {button('Apply', async () => {
          const r = await window.goblin.reputation.get(campaign.id)
          if (!r.ok) throw new Error(r.error)
          const entry = r.data.entries.find((e) => e.name.toLowerCase() === name.toLowerCase())
          if (!entry) throw new Error(`${name} isn’t in your reputation tracker yet.`)
          // The party only learns why if they already know who this is.
          const moved = changeStanding(entry, delta, reason, entry.shared, crypto.randomUUID(), new Date().toISOString(), rangeFor(entry, r.data))
          const next: CampaignReputation = { ...r.data, entries: r.data.entries.map((e) => (e.id === entry.id ? moved : e)) }
          const saved = await window.goblin.reputation.save(campaign.id, next)
          if (!saved.ok) throw new Error(saved.error)
        })}
      </div>
    )
  }

  return null
}
