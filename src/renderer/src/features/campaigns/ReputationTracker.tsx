import { useEffect, useMemo, useRef, useState } from 'react'
import {
  changeStanding,
  MAX_STANDING,
  normalizeTiers,
  rangeFor,
  rangeOf,
  REP_LIMIT,
  REP_KIND_LABEL,
  REP_KINDS,
  STANDING_TIERS,
  standingLabel,
  tiersFor,
  type CampaignReputation,
  type RepEntry,
  type RepKind,
  type RepRange,
  type RepTier
} from '@shared/reputation'
import { offerUndo } from '../../ui/undo'
import { GoblinLoader } from '../../ui/GoblinLoader'
import { PencilIcon, XIcon } from '../../ui/icons'
import './reputation.css'
import { NumField } from '../../ui/NumField'

/**
 * The Reputation box (shared/reputation.ts): where the party stands with the world's NPCs, factions, guilds,
 * temples and kingdoms, and in general (renown, notoriety). The DM can rename the levels (Hated … Exalted) for the
 * campaign, or give one tracker levels of its own, with a range of its own. Each shows a meter over its range and its standing's name; − and + move it (the DM's), noting the
 * change, and a change's reason can be written in its history and shown to the party or kept. Entries nest under who
 * they answer to. Each is secret until the DM shows it with its eye; a player sees the shown ones, read-only.
 */
export function ReputationTracker({
  sessionId,
  campaignId,
  readOnly,
  onOpenNote,
  noteTitles
}: {
  sessionId: string | null
  campaignId: string | null
  readOnly: boolean
  onOpenNote?: (title: string) => void
  noteTitles?: string[]
}): JSX.Element {
  const [doc, setDoc] = useState<CampaignReputation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(doc)
  latest.current = doc

  useEffect(() => {
    if (!campaignId) return setDoc(null)
    const read = (): void => {
      void window.goblin.reputation.get(campaignId, sessionId ?? undefined).then((r) => {
        if (r.ok) setDoc(r.data)
        else setError(r.error)
      })
    }
    read()
    return window.goblin.campaigns.onChanged((e) => {
      if (e.campaignId === campaignId) read()
    })
  }, [campaignId, sessionId])

  function save(entries: RepEntry[], tiers: RepTier[] | undefined = latest.current?.tiers, top: number | undefined = latest.current?.top): void {
    if (!campaignId || readOnly) return
    const next: CampaignReputation = !tiers ? { entries } : top === undefined ? { entries, tiers } : { entries, tiers, top }
    setDoc(next)
    void window.goblin.reputation.save(campaignId, next).then((r) => {
      if (!r.ok) setError(r.error)
    })
  }
  const update = (id: string, f: (e: RepEntry) => RepEntry): void => save((latest.current?.entries ?? []).map((e) => (e.id === id ? f(e) : e)))

  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<RepKind | 'all'>('all')
  const [open, setOpen] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  // The campaign's level names, while the DM is changing them.
  const [levels, setLevels] = useState<RepTier[] | null>(null)
  const [levelsTop, setLevelsTop] = useState<number | undefined>(undefined)

  const entries = doc?.entries ?? []
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries])
  const q = query.trim().toLowerCase()
  const matches = (e: RepEntry): boolean => (kind === 'all' || e.kind === kind) && (!q || e.name.toLowerCase().includes(q) || (e.description ?? '').toLowerCase().includes(q))
  // While searching or filtering, a flat list; otherwise each entry under the one it answers to.
  const filtering = !!q || kind !== 'all'
  const roots = filtering ? entries.filter(matches) : entries.filter((e) => !e.partOf || !byId.has(e.partOf))
  const children = (id: string): RepEntry[] => (filtering ? [] : entries.filter((e) => e.partOf === id))

  function nudge(e: RepEntry, delta: number): void {
    update(e.id, (x) => changeStanding(x, delta, '', x.shared, crypto.randomUUID(), new Date().toISOString(), rangeFor(x, latest.current)))
    setOpen(e.id)
  }

  function remove(e: RepEntry): void {
    const before = entries
    // Its members stay, answering to whoever it answered to.
    save(entries.filter((x) => x.id !== e.id).map((x) => (x.partOf === e.id ? { ...x, partOf: e.partOf } : x)))
    offerUndo(`Deleted ${e.name}`, () => save(before))
  }

  function card(e: RepEntry, depth: number): JSX.Element {
    const kids = children(e.id)
    const tiers = tiersFor(e, doc)
    const label = standingLabel(e.standing, tiers)
    const range = rangeFor(e, doc)
    if (editing === e.id)
      return (
        <li key={e.id}>
          <EntryForm initial={e} entries={entries} campaignTiers={doc?.tiers} campaignTop={doc?.top} noteTitles={noteTitles} onCancel={() => setEditing(null)} onSave={(next) => (update(e.id, () => next), setEditing(null))} />
        </li>
      )
    const isOpen = open === e.id
    return (
      <li key={e.id} className="gb-rep-li" style={{ ['--depth' as string]: depth }}>
        <div className={`gb-rep${e.shared ? '' : ' gb-rep--secret'}${isOpen ? ' gb-rep--open' : ''}`} data-mood={e.standing < 0 ? 'bad' : e.standing > 0 ? 'good' : 'neutral'}>
          <div className="gb-rep-head">
            <button type="button" className="gb-rep-name" onClick={() => setOpen(isOpen ? null : e.id)} aria-expanded={isOpen}>
              <span className="gb-rep-kind">{REP_KIND_LABEL[e.kind]}</span>
              <span className="gb-rep-title">{e.name}</span>
              {!readOnly && !e.shared && <span className="gb-quest-badge">Secret</span>}
            </button>
            {!readOnly && (
              <span className="gb-rep-actions">
                <button type="button" className="gb-switcher-icon" onClick={() => setEditing(e.id)} title="Edit" aria-label={`Edit ${e.name}`}>
                  <PencilIcon size={12} />
                </button>
                <button
                  type="button"
                  className="gb-switcher-icon"
                  onClick={() => update(e.id, (x) => ({ ...x, shared: !x.shared }))}
                  title={e.shared ? 'The party knows them — click to hide' : 'Secret — click to show the party'}
                  aria-pressed={e.shared}
                  aria-label="The party knows them"
                >
                  <EyeGlyph open={e.shared} />
                </button>
                <button type="button" className="gb-switcher-icon gb-switcher-icon--danger" onClick={() => remove(e)} title="Delete" aria-label={`Delete ${e.name}`}>
                  <XIcon size={12} />
                </button>
              </span>
            )}
          </div>
          <div className="gb-rep-standing">
            {!readOnly && (
              <button type="button" className="gb-rep-step" onClick={() => nudge(e, -1)} disabled={e.standing <= range.min} aria-label={`Worse with ${e.name}`} title="Worse">
                −
              </button>
            )}
            <Meter standing={e.standing} range={range} label={label} />
            {!readOnly && (
              <button type="button" className="gb-rep-step" onClick={() => nudge(e, 1)} disabled={e.standing >= range.max} aria-label={`Better with ${e.name}`} title="Better">
                +
              </button>
            )}
            <span className="gb-rep-tier">
              {label}
              <span className="gb-rep-num">{e.standing > 0 ? `+${e.standing}` : e.standing}</span>
            </span>
          </div>
          {isOpen && (
            <div className="gb-rep-more">
              {e.partOf && byId.get(e.partOf) && <span className="gb-rep-partof">Part of {byId.get(e.partOf)!.name}</span>}
              {e.description && <p className="gb-rep-desc">{e.description}</p>}
              {!readOnly && e.secret && <p className="gb-rep-secret">{e.secret}</p>}
              {e.noteTitle && onOpenNote && (
                <button type="button" className="gb-quest-note" onClick={() => onOpenNote(e.noteTitle!)}>
                  {e.noteTitle} ›
                </button>
              )}
              <History entry={e} readOnly={readOnly} onChange={(history) => update(e.id, (x) => ({ ...x, history }))} />
            </div>
          )}
        </div>
        {kids.length > 0 && <ul className="gb-rep-list">{kids.map((k) => card(k, depth + 1))}</ul>}
      </li>
    )
  }

  if (!campaignId) return <p className="gb-stash-empty gb-rep-pad">Open a campaign to see where the party stands.</p>
  if (!doc) return <GoblinLoader label="Gathering the gossip" />
  return (
    <div className="gb-reps">
      <div className="gb-rep-top">
        <input className="gb-input gb-rep-search" value={query} placeholder="Find someone" aria-label="Find someone" onChange={(e) => setQuery(e.target.value)} />
        {!readOnly && (
          <button
            type="button"
            className="gb-rep-levels-btn"
            aria-expanded={levels !== null}
            onClick={() => {
              setLevels(levels ? null : [...(doc.tiers ?? STANDING_TIERS)])
              setLevelsTop(doc.tiers ? doc.top : undefined)
            }}
            title="Rename the levels of standing, for every tracker that doesn't have its own"
          >
            Levels
          </button>
        )}
        {!readOnly && editing !== 'new' && (
          <button type="button" className="gb-quests-new" onClick={() => setEditing('new')}>
            + New
          </button>
        )}
      </div>
      {levels && (
        <div className="gb-quest-form gb-rep-levels">
          <strong>Levels of standing</strong>
          <small>What each standing is called, for every tracker without levels of its own.</small>
          <LevelsEditor tiers={levels} onChange={setLevels} top={levelsTop} onTop={setLevelsTop} />
          <div className="gb-quest-form-actions">
            <button
              type="button"
              className="gb-quest-form-cancel"
              onClick={() => {
                setLevels([...STANDING_TIERS])
                setLevelsTop(undefined)
              }}
            >
              Reset to default
            </button>
            <button type="button" className="gb-quest-form-cancel" onClick={() => setLevels(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="gb-quest-form-save"
              onClick={() => {
                const tiers = normalizeTiers(levels)
                const top = tiers ? rangeOf(tiers, levelsTop).max : undefined
                const isDefault = !!tiers && top === MAX_STANDING && tiers.length === STANDING_TIERS.length && tiers.every((t, i) => t.from === STANDING_TIERS[i].from && t.label === STANDING_TIERS[i].label)
                save(entries, isDefault ? undefined : tiers, isDefault ? undefined : top)
                setLevels(null)
              }}
            >
              Save
            </button>
          </div>
        </div>
      )}
      <div className="gb-rep-kinds" role="group" aria-label="Show only">
        {(['all', ...REP_KINDS] as const).map((k) => (
          <button key={k} type="button" className="gb-quest-for-chip" aria-pressed={kind === k} onClick={() => setKind(k)}>
            {k === 'all' ? 'All' : REP_KIND_LABEL[k] + (k === 'other' || k === 'general' ? '' : 's')}
          </button>
        ))}
      </div>
      {editing === 'new' && (
        <EntryForm
          entries={entries}
          campaignTiers={doc.tiers}
          campaignTop={doc.top}
          noteTitles={noteTitles}
          onCancel={() => setEditing(null)}
          onSave={(next) => {
            save([...entries, next])
            setEditing(null)
            setOpen(next.id)
          }}
        />
      )}
      {error && <p className="gb-quests-error">{error}</p>}
      {entries.length === 0 && editing !== 'new' ? (
        <div className="gb-quests-empty">
          <p>{readOnly ? 'No one yet — the DM adds the people and powers you deal with.' : 'No one yet. Add the NPCs, factions and kingdoms the party deals with, or a General tracker for their renown; each stays secret until you show it.'}</p>
        </div>
      ) : roots.length === 0 ? (
        <p className="gb-stash-hint">No one matches.</p>
      ) : (
        <ul className="gb-rep-list">{roots.map((e) => card(e, 0))}</ul>
      )}
    </div>
  )
}

/** Over its range: a bar from 0 (the middle of −10…+10), red below it, green above; from the end if 0 is outside it. */
function Meter({ standing, range, label }: { standing: number; range: RepRange; label: string }): JSX.Element {
  const at = (n: number): number => ((Math.max(range.min, Math.min(range.max, n)) - range.min) / (range.max - range.min)) * 100
  const zero = at(0)
  const here = at(standing)
  return (
    <span className="gb-rep-meter" role="meter" aria-valuemin={range.min} aria-valuemax={range.max} aria-valuenow={standing} aria-label={label}>
      <span className={`gb-rep-meter-fill ${standing < 0 ? 'gb-rep-meter-fill--bad' : 'gb-rep-meter-fill--good'}`} style={{ left: `${Math.min(zero, here)}%`, width: `${Math.abs(here - zero)}%` }} />
      {zero > 0 && zero < 100 && <span className="gb-rep-meter-mid" style={{ left: `calc(${zero}% - 1px)` }} />}
    </span>
  )
}

/** What moved a standing, newest first. The DM writes why, and shows a change to the party or keeps it. */
function History({ entry, readOnly, onChange }: { entry: RepEntry; readOnly: boolean; onChange: (history: RepEntry['history']) => void }): JSX.Element | null {
  const [all, setAll] = useState(false)
  const list = [...entry.history].reverse()
  if (!list.length) return readOnly ? null : <p className="gb-stash-hint">Use − and + to move it; each change is noted here.</p>
  const shown = all ? list : list.slice(0, HISTORY_SHOWN)
  return (
    <>
      <ul className="gb-rep-history" aria-label="What changed it">
        {shown.map((h) => (
          <li key={h.id} className={!readOnly && !h.known ? 'gb-rep-change--kept' : undefined}>
            <span className={`gb-rep-delta ${h.delta > 0 ? 'gb-rep-delta--up' : 'gb-rep-delta--down'}`}>{h.delta > 0 ? `+${h.delta}` : h.delta}</span>
            {readOnly ? (
              <span className="gb-rep-reason">{h.reason || 'Something changed.'}</span>
            ) : (
              <>
                <input
                  className="gb-rep-reason-input"
                  defaultValue={h.reason}
                  placeholder="Why? (Enter to keep)"
                  aria-label="Why it changed"
                  maxLength={240}
                  onBlur={(e) => e.target.value !== h.reason && onChange(entry.history.map((x) => (x.id === h.id ? { ...x, reason: e.target.value.trim() } : x)))}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
                <button
                  type="button"
                  className="gb-switcher-icon"
                  onClick={() => onChange(entry.history.map((x) => (x.id === h.id ? { ...x, known: !x.known } : x)))}
                  title={h.known ? 'The party knows why — click to keep it to yourself' : 'Kept to yourself — click to show the party'}
                  aria-pressed={h.known}
                  aria-label="The party knows why"
                >
                  <EyeGlyph open={h.known} />
                </button>
              </>
            )}
            {h.at && <time className="gb-rep-when" dateTime={h.at}>{new Date(h.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</time>}
          </li>
        ))}
      </ul>
      {list.length > HISTORY_SHOWN && (
        <button type="button" className="gb-rep-history-more" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? 'Show fewer' : `Show all ${list.length} changes`}
        </button>
      )}
    </>
  )
}

/** The newest changes shown under a tracker; the rest wait behind "Show all". */
const HISTORY_SHOWN = 3

/** Adding or editing someone: their name and kind, who they answer to, what the party knows, your notes, a note. */
function EntryForm({
  initial,
  entries,
  campaignTiers,
  campaignTop,
  noteTitles,
  onSave,
  onCancel
}: {
  initial?: RepEntry
  entries: RepEntry[]
  campaignTiers?: RepTier[]
  campaignTop?: number
  noteTitles?: string[]
  onSave: (e: RepEntry) => void
  onCancel: () => void
}): JSX.Element {
  const [d, setD] = useState<RepEntry>(initial ?? { id: crypto.randomUUID(), name: '', kind: 'npc', standing: 0, shared: false, history: [] })
  const set = <K extends keyof RepEntry>(k: K, v: RepEntry[K]): void => setD((p) => ({ ...p, [k]: v }))
  const startRange = rangeFor({ tiers: d.tiers && normalizeTiers(d.tiers), top: d.top }, { tiers: campaignTiers, top: campaignTop })
  // Not itself, nor anyone under it.
  const under = (id: string): boolean => {
    let e = entries.find((x) => x.id === id)
    for (let i = 0; e && i < 50; i++) {
      if (e.id === d.id) return true
      e = e.partOf ? entries.find((x) => x.id === e!.partOf) : undefined
    }
    return false
  }
  const parents = entries.filter((e) => e.id !== d.id && !under(e.id))
  return (
    <form
      className="gb-quest-form gb-rep-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (d.name.trim()) onSave({ ...d, name: d.name.trim(), description: d.description?.trim() || undefined, secret: d.secret?.trim() || undefined, noteTitle: d.noteTitle?.trim() || undefined, partOf: d.partOf || undefined, tiers: d.tiers && normalizeTiers(d.tiers), top: d.tiers ? d.top : undefined })
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onCancel()
        }
      }}
    >
      <input className="gb-quest-form-title" autoFocus value={d.name} placeholder={d.kind === 'general' ? 'What? Renown, Notoriety in Baldur’s Gate…' : 'Who, or what?'} aria-label="Name" maxLength={120} onChange={(e) => set('name', e.target.value)} />
      <div className="gb-rep-form-row">
        <select className="gb-input" value={d.kind} aria-label="Kind" onChange={(e) => set('kind', e.target.value as RepKind)}>
          {REP_KINDS.map((k) => (
            <option key={k} value={k}>
              {REP_KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <select className="gb-input" value={d.partOf ?? ''} aria-label="Part of" onChange={(e) => set('partOf', e.target.value || undefined)}>
          <option value="">Answers to no one</option>
          {parents.map((p) => (
            <option key={p.id} value={p.id}>
              Part of {p.name}
            </option>
          ))}
        </select>
      </div>
      {!initial && (
        <label className="gb-rep-start">
          Starts at
          <input type="range" min={startRange.min} max={startRange.max} value={Math.max(startRange.min, Math.min(startRange.max, d.standing))} onChange={(e) => set('standing', Number(e.target.value))} aria-label="Starting standing" />
          <span>
            {standingLabel(d.standing, d.tiers ?? campaignTiers)} ({d.standing > 0 ? `+${d.standing}` : d.standing})
          </span>
        </label>
      )}
      <textarea className="gb-input" rows={2} value={d.description ?? ''} placeholder="What the party knows of them" aria-label="What the party knows" onChange={(e) => set('description', e.target.value)} />
      <textarea className="gb-input" rows={2} value={d.secret ?? ''} placeholder="Your notes — players never see these" aria-label="Your secret notes" onChange={(e) => set('secret', e.target.value)} />
      <input className="gb-input" value={d.noteTitle ?? ''} list={noteTitles ? 'gb-rep-notes' : undefined} placeholder="Linked note (optional)" aria-label="Linked note" onChange={(e) => set('noteTitle', e.target.value)} />
      {noteTitles && (
        <datalist id="gb-rep-notes">
          {noteTitles.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      )}
      <label className="gb-quest-form-toggle">
        <input
          type="checkbox"
          checked={!!d.tiers}
          onChange={(e) => setD((p) => ({ ...p, tiers: e.target.checked ? [...(campaignTiers ?? STANDING_TIERS)] : undefined, top: e.target.checked && campaignTiers ? campaignTop : undefined }))}
        />
        <span className="gb-toggle-track" aria-hidden="true" />
        Its own levels
      </label>
      {d.tiers && <LevelsEditor tiers={d.tiers} onChange={(tiers) => set('tiers', tiers)} top={d.top} onTop={(top) => set('top', top)} />}
      <label className="gb-quest-form-toggle">
        <input type="checkbox" checked={d.shared} onChange={(e) => set('shared', e.target.checked)} />
        <span className="gb-toggle-track" aria-hidden="true" />
        The party knows them
      </label>
      <div className="gb-quest-form-actions">
        <button type="button" className="gb-quest-form-cancel" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="gb-quest-form-save" disabled={!d.name.trim()}>
          {initial ? 'Save' : 'Add'}
        </button>
      </div>
    </form>
  )
}

/**
 * Naming the levels: each row is where a level starts and what it's called. The lowest level's start is the bottom of
 * the range, and the highest standing its top (−10…+10 by default); the rows sort themselves when saved.
 */
function LevelsEditor({ tiers, onChange, top, onTop }: { tiers: RepTier[]; onChange: (tiers: RepTier[]) => void; top: number | undefined; onTop: (top: number) => void }): JSX.Element {
  const setAt = (i: number, patch: Partial<RepTier>): void => onChange(tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)))
  const lowest = tiers.reduce((m, t) => Math.min(m, t.from), REP_LIMIT)
  const highestLevel = tiers.reduce((m, t) => Math.max(m, t.from), -REP_LIMIT)
  const max = Math.max(top ?? MAX_STANDING, highestLevel, lowest + 1)
  return (
    <div className="gb-rep-levels-list">
      {tiers.map((t, i) => (
        <div key={i} className="gb-rep-level">
          <NumField
            className="gb-input gb-rep-level-from"
            min={-REP_LIMIT}
            max={REP_LIMIT}
            step={1}
            value={t.from}
            title={t.from === lowest ? 'The lowest standing: where the range starts' : 'Starts at this standing'}
            aria-label={`Level ${i + 1} starts at`}
            onChange={(n) => setAt(i, { from: Math.round(n) })}
          />
          <input className="gb-input" value={t.label} maxLength={40} placeholder="Name" aria-label={`Level ${i + 1} name`} onChange={(e) => setAt(i, { label: e.target.value })} />
          <button type="button" className="gb-switcher-icon gb-switcher-icon--danger" disabled={tiers.length <= 1} onClick={() => onChange(tiers.filter((_, j) => j !== i))} title="Remove this level" aria-label={`Remove level ${i + 1}`}>
            <XIcon size={12} />
          </button>
        </div>
      ))}
      <button type="button" className="gb-rep-level-add" disabled={tiers.length >= 21 || highestLevel >= max} onClick={() => onChange([...tiers, { from: Math.min(max, highestLevel + 1), label: '' }])}>
        + Add a level
      </button>
      <label className="gb-rep-level gb-rep-level-top">
        <NumField className="gb-input gb-rep-level-from" min={-REP_LIMIT} max={REP_LIMIT} step={1} value={max} aria-label="Highest standing" onChange={(n) => onTop(Math.round(n))} />
        <span>Highest standing (the lowest is where the lowest level starts)</span>
      </label>
    </div>
  )
}

function EyeGlyph({ open }: { open: boolean }): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z" stroke="currentColor" strokeWidth="1.2" />
      {open ? <circle cx="8" cy="8" r="2" fill="currentColor" /> : <path d="M2.5 13.5l11-11" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />}
    </svg>
  )
}
