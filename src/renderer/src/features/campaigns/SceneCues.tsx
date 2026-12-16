import { DEFAULT_HIDDEN_LABEL, type SceneMusic, type SessionScene } from '@shared/sessionDeck'
import type { SavedEncounter } from '../../data/savedEncounters'
import { useEffect, useReducer, useState } from 'react'
import { ensureCustomMusicLoaded, subscribeCustomMusic } from '../audio/customMusicStore'
import { subscribeAudioGroups } from '../audio/audioGroups'
import { subscribeAudioNames } from '../audio/audioNames'
import { pickMood, playSpecificTrack } from '../audio/musicEngine'
import { allMoods, moodLabel, resolveEncounterMonsters, tracksOf } from './sessionHelpers'

/** Re-renders when songs are added, moods are made or renamed — and loads your added songs if the Music box hasn't yet. */
function useMusicChanges(): void {
  const [, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    void ensureCustomMusicLoaded().then(bump)
    const offs = [subscribeCustomMusic(bump), subscribeAudioGroups(bump), subscribeAudioNames(bump)]
    return () => offs.forEach((off) => off())
  }, [])
}

function summary(enc: SavedEncounter): { text: string; xp: number } {
  const monsters = resolveEncounterMonsters(enc)
  const counts = new Map<string, number>()
  for (const m of monsters) counts.set(m.name, (counts.get(m.name) ?? 0) + 1)
  return {
    text: [...counts].map(([name, n]) => (n > 1 ? `${n}× ${name}` : name)).join(', ') || 'No monsters found',
    xp: monsters.reduce((sum, m) => sum + m.xp, 0)
  }
}

/** A small switch by a column's heading: the scene's first cue of that kind runs by itself as the scene comes up. */
function AutoSwitch({ kind, on, label, onChange }: { kind: 'fight' | 'music'; on: boolean; label: string; onChange: (on: boolean) => void }): JSX.Element {
  return (
    <label className={`gb-cue-auto gb-cue-auto--${kind}`} title={label}>
      <input type="checkbox" checked={on} aria-label={label} onChange={(e) => onChange(e.target.checked)} />
      <span className="gb-toggle-track" aria-hidden="true" />
      <span aria-hidden="true">{kind === 'fight' ? 'Auto-load' : 'Autoplay'}</span>
    </label>
  )
}

/** The setup panel open or folded away, remembered for every scene (on this computer). */
const OPEN_KEY = 'gb-scene-setup-open'
function useSetupOpen(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) !== '0'
    } catch {
      return true
    }
  })
  return [
    open,
    (next) => {
      setOpen(next)
      try {
        localStorage.setItem(OPEN_KEY, next ? '1' : '0')
      } catch {
        /* best effort */
      }
    }
  ]
}

function Svg({ d, size = 13 }: { d: string; size?: number }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}
const SWORDS = 'M3 3l7 7M10 13l3-3M11.5 11.5L14 14M13 3L6 10M3 10l3 3M4.5 11.5L2 14'
const NOTE = 'M6 12.5V3.5l7-1.5v9M6 12.5a2 2 0 1 1-2-2 2 2 0 0 1 2 2zM13 11a2 2 0 1 1-2-2 2 2 0 0 1 2 2z'
const EYE = 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'
const CROSS = 'M4 4l8 8M12 4l-8 8'
const PLAY = 'M5 3.5v9l7-4.5z'
const PLUS = 'M8 3v10M3 8h10'
const CHEVRON = 'M6 4l4 4-4 4'

/**
 * A scene's setup, at the top of its note, in one small panel that folds
 * away: the encounters it can load (who's in each, how much XP), its music
 * (a mood and a track or a random one, with a preview), and who among the
 * players can read it. Folded, a single line says what's set. With its
 * switch on, the first music cue plays when the scene comes up (on to start
 * with), and the first encounter goes into the fight (off to start with);
 * every cue is a button on the presenter bar too.
 */
export function SceneCues({
  scene,
  encounters,
  players = [],
  onChange
}: {
  scene: SessionScene
  encounters: SavedEncounter[]
  /** The campaign's players, to say who's seen the scene. */
  players?: Array<{ userId: string; displayName: string }>
  onChange: (patch: Partial<Pick<SessionScene, 'encounterIds' | 'music' | 'autoMusic' | 'autoEncounter' | 'visibility' | 'hiddenNotice' | 'hiddenLabel'>>) => void
}): JSX.Element {
  useMusicChanges()
  const [open, setOpen] = useSetupOpen()
  const moods = allMoods().filter((g) => tracksOf(g.id).length > 0)
  const setMusic = (i: number, cue: SceneMusic): void => onChange({ music: scene.music.map((m, j) => (j === i ? cue : m)) })
  const unpicked = encounters.filter((e) => !scene.encounterIds.includes(e.id))
  const autoMusic = scene.autoMusic !== false
  const autoEncounter = scene.autoEncounter === true
  const visibility = VISIBILITY.find((v) => v.value === scene.visibility) ?? VISIBILITY[0]

  // Folded: one line saying what's set.
  const summaryParts = [
    scene.encounterIds.length ? `${scene.encounterIds.length} ${scene.encounterIds.length === 1 ? 'encounter' : 'encounters'}${autoEncounter ? ' (auto)' : ''}` : 'No encounter',
    scene.music.length ? `${moodLabel(scene.music[0].moodId) ?? 'Music'}${scene.music.length > 1 ? ` +${scene.music.length - 1}` : ''}` : 'No music',
    `Players: ${visibility.short}`
  ]

  return (
    <section className={`sc${open ? ' sc--open' : ''}`}>
      <button type="button" className="sc-head" onClick={() => setOpen(!open)} aria-expanded={open} title={open ? 'Fold the scene setup away' : 'Show the scene setup'}>
        <span className="sc-chevron">
          <Svg d={CHEVRON} size={11} />
        </span>
        <span className="sc-title">Scene setup</span>
        {!open && <span className="sc-summary">{summaryParts.join(' · ')}</span>}
      </button>

      {open && (
        <div className="sc-body">
          <div className="sc-group">
            <div className="sc-group-head">
              <span className="sc-label sc-label--fight">
                <Svg d={SWORDS} /> Encounters
              </span>
              {scene.encounterIds.length > 0 && <AutoSwitch kind="fight" on={autoEncounter} label="Load the first one into the fight when the scene starts" onChange={(on) => onChange({ autoEncounter: on })} />}
            </div>
            {scene.encounterIds.map((id) => {
              const encounter = encounters.find((e) => e.id === id)
              const enc = encounter ? summary(encounter) : null
              return (
                <div key={id} className="sc-row">
                  <span className="sc-name">{encounter?.name ?? 'A deleted encounter'}</span>
                  {enc && (
                    <span className="sc-detail" title={enc.text}>
                      {enc.text} · {enc.xp.toLocaleString()} XP
                    </span>
                  )}
                  <button type="button" className="sc-icon" onClick={() => onChange({ encounterIds: scene.encounterIds.filter((x) => x !== id) })} aria-label={`Remove ${encounter?.name ?? 'the encounter'}`} title="Remove this encounter">
                    <Svg d={CROSS} size={11} />
                  </button>
                </div>
              )
            })}
            <label className={`sc-add${unpicked.length ? '' : ' sc-add--off'}`}>
              <Svg d={PLUS} size={11} />
              {encounters.length ? (unpicked.length ? 'Add an encounter' : 'Every encounter is added') : 'Save one in the encounter builder first'}
              <select value="" onChange={(e) => e.target.value && onChange({ encounterIds: [...scene.encounterIds, e.target.value] })} aria-label="Add an encounter to this scene" disabled={!unpicked.length}>
                <option value="">Add an encounter…</option>
                {unpicked.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="sc-group">
            <div className="sc-group-head">
              <span className="sc-label sc-label--music">
                <Svg d={NOTE} /> Music
              </span>
              {scene.music.length > 0 && <AutoSwitch kind="music" on={autoMusic} label="Play the first one when the scene starts" onChange={(on) => onChange({ autoMusic: on })} />}
            </div>
            {scene.music.map((cue, i) => (
              <div key={i} className="sc-row">
                <select className="sc-select" value={cue.moodId} onChange={(e) => setMusic(i, { moodId: e.target.value, trackId: null })} aria-label="Mood">
                  {moods.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
                <select className="sc-select" value={cue.trackId ?? ''} onChange={(e) => setMusic(i, { ...cue, trackId: e.target.value || null })} aria-label="Track">
                  <option value="">Random track</option>
                  {tracksOf(cue.moodId).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
                <button type="button" className="sc-icon" title="Listen here (the table doesn't hear it)" aria-label="Listen here" onClick={() => (cue.trackId ? playSpecificTrack(cue.trackId, 800, null) : pickMood(cue.moodId, 800, null))}>
                  <Svg d={PLAY} size={11} />
                </button>
                <button type="button" className="sc-icon" onClick={() => onChange({ music: scene.music.filter((_, j) => j !== i) })} aria-label="Remove this music" title="Remove this music">
                  <Svg d={CROSS} size={11} />
                </button>
              </div>
            ))}
            <label className="sc-add">
              <Svg d={PLUS} size={11} />
              {scene.music.length ? 'Add more music' : 'Add music'}
              <select value="" onChange={(e) => e.target.value && onChange({ music: [...scene.music, { moodId: e.target.value, trackId: null }] })} aria-label="Add music to this scene">
                <option value="">Pick a mood…</option>
                {moods.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <ScenePlayers scene={scene} players={players} onChange={onChange} eye={<Svg d={EYE} />} />
        </div>
      )}
    </section>
  )
}

const VISIBILITY: Array<{ value: SessionScene['visibility']; label: string; short: string; hint: string }> = [
  { value: undefined, label: 'Once seen', short: 'once seen', hint: 'A player finds this scene in their Sessions box once it’s been presented while they were at the table.' },
  { value: 'shown', label: 'Always', short: 'always', hint: 'Every player can read this scene now, presented or not.' },
  { value: 'hidden', label: 'Never', short: 'never', hint: 'No player can read this scene, even if they’ve seen it.' }
]

/** Who can read the scene in their Sessions box, and how its hidden parts look to the players they're for. */
function ScenePlayers({ scene, players, onChange, eye }: { scene: SessionScene; players: Array<{ userId: string; displayName: string }>; onChange: (patch: Partial<Pick<SessionScene, 'visibility' | 'hiddenNotice' | 'hiddenLabel'>>) => void; eye: JSX.Element }): JSX.Element {
  const seen = (scene.seenBy ?? []).map((id) => players.find((p) => p.userId === id)?.displayName ?? 'a player')
  const notice = scene.hiddenNotice !== false
  const [label, setLabel] = useState(scene.hiddenLabel ?? '')
  useEffect(() => setLabel(scene.hiddenLabel ?? ''), [scene.hiddenLabel])
  return (
    <div className="sc-group">
      <div className="sc-group-head">
        <span className="sc-label">{eye} Players can read it</span>
        <span className="sc-detail">{seen.length ? `Seen by ${seen.join(', ')}` : scene.revealed ? 'Presented, nobody there' : 'Not presented yet'}</span>
      </div>
      <div className="sc-row sc-row--wrap">
        <div className="sc-seg" role="radiogroup" aria-label="Who can read this scene">
          {VISIBILITY.map((v) => (
            <button key={v.label} type="button" role="radio" aria-checked={scene.visibility === v.value} className={scene.visibility === v.value ? 'on' : ''} title={v.hint} onClick={() => onChange({ visibility: v.value })}>
              {v.label}
            </button>
          ))}
        </div>
        <label className="sc-check" title="When a hidden part is shown only to some players, they see it in a labelled box. Turn this off and it reads as ordinary text to them.">
          <input type="checkbox" checked={notice} onChange={(e) => onChange({ hiddenNotice: e.target.checked ? undefined : false })} />
          Mark text that’s only for them
        </label>
        {notice && (
          <input
            className="gb-input sc-label-input"
            value={label}
            placeholder={DEFAULT_HIDDEN_LABEL}
            maxLength={80}
            aria-label="What players see on text only for them"
            onChange={(e) => setLabel(e.target.value)}
            onBlur={() => label.trim() !== (scene.hiddenLabel ?? '') && onChange({ hiddenLabel: label.trim() || undefined })}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        )}
      </div>
    </div>
  )
}
