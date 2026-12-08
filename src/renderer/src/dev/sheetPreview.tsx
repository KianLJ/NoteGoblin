import { listenForClicks } from '../features/audio/uiSounds'
import { useAppTooltips } from '../ui/appTooltips'
// Dev-only: the character sheet on its own, with window.goblin stubbed, for
// checking its layout in a plain browser (see vite.sheet-preview.config.ts).
// Never imported by the app.
import { readBusy, readPlan, withoutSuggestion, withSuggestion, withVote } from '../../../../relay/src/lib/planner'
import type { BusyBlock } from '@shared/planner'
import { type PlanAnswer, type PlannerState, type PlanView, type SessionPlan } from '@shared/planner'
import { applyBoardChange, type CampaignBoards } from '@shared/boards'
import React, { useEffect, useMemo, useState } from 'react'
import ReactDOM from 'react-dom/client'
import type { CharacterSheet } from '@shared/ipc'
import { emptyCharacterSheet, type CharacterSheetData } from '@shared/dnd5e'
import { defaultCalendarConfig } from '@shared/calendar'
import { questsForPlayer, type CampaignQuests } from '@shared/quests'
import { applyStashChange, type CampaignStash } from '@shared/stash'
import { endSessionLog, logInitiative, logJoin, logRoll, logScene, newSessionLog, sessionLogForPlayer, type SessionLog } from '@shared/sessionLog'
import { normalizeReputation, reputationForPlayer, type CampaignReputation } from '@shared/reputation'
import { mapsForPlayer, normalizeMaps, type CampaignMaps } from '@shared/worldMap'
import { setActivePacks } from '@shared/content/sheet'
import { parsePack } from '@shared/content/validate'
import { srdPack } from '@shared/content/srd'
import { VehiclesPanel } from '../features/vehicles/VehiclesPanel'
import { VehicleEditor } from '../features/workshop/form/vehicle'
import { CombatView } from '../features/combat/CombatView'
import { MusicPanel } from '../features/audio/MusicPanel'
import { Bestiary } from '../features/bestiary/Bestiary'
import { AccountButton } from '../features/account/AccountSettingsButton'
import { ChatPanel } from '../features/chat/ChatPanel'
import { FriendsPanel } from '../features/friends/FriendsPanel'
import { ContentPacksModal } from '../features/content/ContentPacksModal'
import { newPackDraft } from '@shared/content/workshop'
import { contentPackSchema } from '@shared/content/schema'
import { SoundBoardPanel } from '../features/audio/SoundBoardPanel'
import { CharacterCreator } from '../features/player/creator/CharacterCreator'
import { InitiativeTracker } from '../features/campaigns/InitiativeTracker'
import { UndoToast } from '../ui/UndoToast'
import { useVehicles } from '../features/vehicles/useVehicles'
import { PlayerCombatView } from '../features/combat/PlayerCombatView'
import { useBattleMapSync } from '../features/combat/useBattleMapSync'
import { useCombatSheetSync } from '../features/combat/useCombatSheetSync'
import { useTestPlayerSheets } from '../features/combat/useTestPlayerSheets'
import { getBattleMap, getEncounter, setBattleMap, setEncounter } from '../features/combat/encounterStore'
import { emptyCombatant, emptyInitiativeState, sanitizeForPlayer } from '@shared/encounter'
import { emptyBattleMap, hiddenCombatantIds, mapForPlayer } from '@shared/battleMap'
import { trackVehicle, type TrackedVehicle } from '@shared/vehicles'
import { vehicleDefSchema } from '@shared/content/schema'
import { CalendarPanel } from '../features/campaigns/CalendarPanel'
import { renderStatblockHtml, type StatblockData } from '../statblock'
import { blankAttack, blankMonster, blankSave, monsterToEntry } from '@shared/content/guidedMonster'
import { rollInlineDice } from '../features/dice/inlineDice'
import { RollAnimationOverlay } from '../features/dice/RollAnimationOverlay'
import { getDiceLog, subscribeDiceLog } from '../features/dice/diceLogStore'

/** The DM's side as the app shell runs it: the battle synced, and the party's sheets (test players' too) in the fight. */
function DmCombat(): JSX.Element {
  useBattleMapSync('camp', null)
  const tests = useTestPlayerSheets(true)
  const players = useMemo(() => new Map([['u1', sample], ...tests]), [tests])
  useCombatSheetSync(players, false)
  return <CombatView sessionId={null} campaignId="camp" playerCharacters={players} />
}

/** A drawn stone floor (70 pixels to a square, 20 by 12 squares), standing in for a map image. */
function demoFloor(): string {
  const c = document.createElement('canvas')
  c.width = 1400
  c.height = 840
  const g = c.getContext('2d')!
  g.fillStyle = '#5b5348'
  g.fillRect(0, 0, c.width, c.height)
  for (let x = 0; x < 20; x++)
    for (let y = 0; y < 12; y++) {
      g.fillStyle = (x + y) % 2 ? '#6a6154' : '#625a4e'
      g.fillRect(x * 70 + 2, y * 70 + 2, 66, 66)
    }
  g.fillStyle = '#2d6a8a'
  g.fillRect(15 * 70, 8 * 70, 4 * 70, 3 * 70)
  return c.toDataURL('image/png')
}

// &walls: a dark dungeon instead — two rooms with a closed door between, the party's torch, a brazier lighting the ogre's room.
if (new URLSearchParams(location.search).has('walls')) {
  const w = (id: string, ax: number, ay: number, bx: number, by: number, door = false) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, ...(door ? { door: true } : {}) })
  setBattleMap({
    ...emptyBattleMap(),
    ambient: 'dark',
    tokens: { pc: { x: 3, y: 7, size: 1, light: { bright: 20, dim: 20 } }, ogre: { x: 13, y: 7, size: 2 }, gob1: { x: 21, y: 13, size: 1 }, gob2: { x: 6, y: 10, size: 1 }, ship: { x: 20, y: 0, size: 4 } },
    walls: [w('a1', 1, 3, 10, 3), w('a2', 10, 3, 10, 7), w('door', 10, 7, 10, 9, true), w('a3', 10, 9, 10, 12), w('a4', 10, 12, 1, 12), w('a5', 1, 12, 1, 3), w('b1', 10, 3, 18, 3), w('b2', 18, 3, 18, 12), w('b3', 18, 12, 10, 12)],
    lights: [{ id: 'brazier', x: 15, y: 5, bright: 10, dim: 10 }],
    images: [{ id: 'floor', src: demoFloor(), x: 0, y: 2, w: 20, h: 12, naturalW: 1400, naturalH: 840 }]
  })
} else if (new URLSearchParams(location.search).has('playercombat')) {
  // ?playercombat: the DM's map laid out first (tokens placed, a goblin ambushing under fog), then shown as the player gets it.
  setBattleMap({
    ...emptyBattleMap(),
    tokens: { pc: { x: 3, y: 5, size: 1 }, ogre: { x: 12, y: 4, size: 2 }, gob1: { x: 20, y: 12, size: 1 }, gob2: { x: 14, y: 9, size: 1 }, ship: { x: 0, y: 0, size: 4 } },
    fog: [{ id: 'f', op: 'add', kind: 'rect', x: 17, y: 8, w: 7, h: 8 }],
    templates: [{ id: 't', kind: 'cone', origin: { x: 4, y: 5.5 }, toward: { x: 7, y: 5.5 }, sizeFt: 15 }]
  })
}

/** ?vehicles: the DM's Vehicles panel (300px, like the right panel) beside the Workshop's vehicle form. */
function VehiclesPreview(): JSX.Element {
  const [entry, setEntry] = useState<Record<string, unknown>>(demoVehicle)
  const players = new Map([['u1', { ...sample, id: 'c1' }]])
  return (
    <div style={{ display: 'flex', height: '100vh' }}>
      <div style={{ width: 300, borderRight: '1px solid var(--border-subtle)', background: 'var(--bg-sunken)' }}>
        <VehiclesPanel sessionId={null} rollSessionId={null} campaignId="camp" readOnly={false} playerCharacters={players} onAddToInitiative={() => {}} />
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 24 }}>
        <VehicleEditor value={entry} onChange={setEntry} />
      </div>
    </div>
  )
}

/** ?tracker: the right panel's Vehicles tab and initiative tracker side by side, with the DM's background syncing running — as in the app. */
function TrackerPreview(): JSX.Element {
  useBattleMapSync('camp', null)
  const players = useMemo(() => new Map([['u1', sample]]), [])
  useCombatSheetSync(players, false)
  const [pending, setPending] = useState<TrackedVehicle | null>(null)
  const vehicles = useVehicles(null, 'camp')
  return (
    <div style={{ display: 'flex', height: '100vh' }}>
      <div style={{ width: 300, borderRight: '1px solid var(--border-subtle)', background: 'var(--bg-sunken)' }}>
        <VehiclesPanel sessionId={null} rollSessionId={null} campaignId="camp" readOnly={false} playerCharacters={players} onAddToInitiative={setPending} />
      </div>
      <div style={{ width: 320, borderRight: '1px solid var(--border-subtle)', background: 'var(--bg-sunken)' }}>
        <InitiativeTracker
          sessionId={null}
          playerCharacters={players}
          onSelectMonster={() => {}}
          pendingVehicle={pending}
          onPendingVehicleConsumed={() => setPending(null)}
          vehicles={vehicles.doc.vehicles}
          onVehicleHp={(id, hp) => void vehicles.save({ vehicles: vehicles.doc.vehicles.map((v) => (v.id === id ? { ...v, hp } : v)) })}
        />
      </div>
      <UndoToast />
    </div>
  )
}

/** ?statblock: a statblock with inline rolls, and the dice log underneath. */
function StatblockPreview(): JSX.Element {
  const [, bump] = useState(0)
  React.useEffect(() => subscribeDiceLog(() => bump((n) => n + 1)), [])
  const fromForm = new URLSearchParams(location.search).has('form')
  const html = fromForm
    ? renderStatblockHtml(
        monsterToEntry({
          ...blankMonster('drake'),
          name: 'Ember Drake (from the form)',
          hitDice: 10,
          blocks: {
            traits: [],
            actions: [
              { name: 'Bite', usage: '', desc: '', roll: { ...blankAttack(), dice: '2d6', damageType: 'piercing', extraDice: '1d6', extraType: 'fire' } },
              { name: 'Fire Breath', usage: 'Recharge 5–6', desc: '', roll: { ...blankSave(), dice: '8d6' } }
            ],
            bonus_actions: [],
            reactions: [],
            legendary_actions: [],
            lair_actions: []
          }
        }) as unknown as StatblockData,
        false
      )
    : renderStatblockHtml(
    {
      name: 'Ogre',
      size: 'Large',
      type: 'giant',
      ac: '11',
      hp: '68 (`dice: 8d10 + 24`)',
      speed: '40 ft.',
      str: '19',
      dex: '8',
      con: '16',
      int: '5',
      wis: '7',
      cha: '7',
      traits: [],
      reactions: [],
      legendary_actions: [],
      actions: [
        { name: 'Greatclub', desc: 'Melee Attack Roll: +6, reach 5 ft. Hit: 13 (`dice: 2d8 + 4`) Bludgeoning damage.' },
        { name: 'Javelin', desc: 'Ranged Attack Roll: +6, range 30/120 ft. Hit: 11 (`dice: 2d6 + 4`) Piercing damage.' }
      ]
    },
    false
  )
  return (
    <div style={{ padding: 24, maxWidth: 520 }}>
      <div className="gb-markdown" onClick={(e) => rollInlineDice(e, null)} dangerouslySetInnerHTML={{ __html: html }} />
      <div id="log" style={{ marginTop: 16, fontSize: 13 }}>
        {getDiceLog().map((r) => (
          <div key={r.id}>
            Rolled <b>{r.total}</b>
          </div>
        ))}
      </div>
    </div>
  )
}
import { CharacterSheetEditor } from '../features/player/CharacterSheetEditor'
import { CanvasShowcase } from './canvasShowcase'
import { applyFont, applyFontScale, getStoredFontId, getStoredFontScale, initTheme } from '../theme'
import '../styles/global.css'
import '../styles/primitives.css'
import '../styles/touch.css'

/**
 * Anything the sheet asks window.goblin for: callable (returns itself, so an
 * "unsubscribe" works) and awaitable (resolves to an empty success), at any
 * depth.
 */
function stub(): unknown {
  const fn = function () {
    return proxy
  }
  const proxy: unknown = new Proxy(fn, {
    get(_t, key) {
      if (key === 'then') return (resolve: (v: unknown) => void) => resolve({ ok: true, data: [] })
      return proxy
    },
    apply() {
      return proxy
    }
  })
  return proxy
}
// ?calendar shows the campaign calendar instead, backed by an in-memory sample calendar.
const sampleCalendar = {
  id: 'cal',
  campaignId: 'camp',
  createdAt: '',
  updatedAt: '',
  config: {
    ...defaultCalendarConfig(),
    name: 'Calendar of Harptos',
    dateFormat: '{weekday}, {day} {month}, {era}',
    weekdays: ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'].map((name) => ({ name, abbreviation: name.slice(0, 2) })),
    months: ['Hammer', 'Alturiak', 'Ches', 'Tarsakh', 'Mirtul', 'Kythorn', 'Flamerule', 'Eleasis', 'Eleint', 'Marpenoth', 'Uktar', 'Nightal'].map((name) => ({ name, length: 30 })),
    eras: [
      { id: 'e1', name: 'Dalereckoning', description: '', displayFormat: '{year} DR', startYear: 1 },
      { id: 'e2', name: 'Age of Humanity', description: '', displayFormat: '{year} DR (Age of Humanity)', startYear: 1000 }
    ],
    currentDate: { year: 1492, monthIndex: 2, day: 14 }
  }
}
const base = stub() as Record<string | symbol, unknown>
const calendarApi = {
  get: async () => ({ ok: true, data: sampleCalendar }),
  save: async (_id: string, config: typeof sampleCalendar.config) => {
    sampleCalendar.config = config
    campaignListeners.forEach((l) => l({ campaignId: 'camp' }))
    return { ok: true, data: { ...sampleCalendar } }
  },
  remove: async () => ({ ok: true, data: null })
}
// ?vehicles: an in-memory campaign vehicle list.
let vehiclesDoc: { vehicles: unknown[] } = { vehicles: [] }
const vehiclesApi = {
  get: async () => ({ ok: true, data: vehiclesDoc }),
  save: async (_id: string, doc: { vehicles: unknown[] }) => {
    vehiclesDoc = doc
    return { ok: true, data: doc }
  }
}
// ?combat / ?playercombat: the battle map store, in memory; a player's moves are accepted as they'd be by the DM's app.
const noop = (): (() => void) => () => {}
const battleMapApi = {
  get: async () => ({ ok: true, data: { activeId: 'battle-1', battles: [{ id: 'battle-1', name: 'Battle map', encounterId: null, map: getBattleMap() }] } }),
  save: async () => ({ ok: true, data: undefined }),
  broadcast: async () => {},
  mark: async () => {},
  markAsPlayer: async () => {},
  onMark: noop,
  onPlayerMove: noop,
  fetch: async () => ({ ok: true, data: playerSide() }),
  fetchImage: async () => ({ ok: true, data: { imageId: null } }),
  moveToken: async () => ({ ok: true, data: undefined }),
  onUpdate: noop,
  onImage: noop,
  drag: async () => {},
  dragToken: async () => {},
  faceToken: async () => ({ ok: true, data: undefined }),
  onPlayerFace: noop,
  // Someone else's drag, for trying it out: window.fakeDrag('ogre', 13.4, 6.2) (null, null lets go).
  onDrag: (cb: (d: { sessionId: string | null; combatantId: string; x: number | null; y: number | null }) => void) => {
    ;(window as unknown as { fakeDrag: unknown }).fakeDrag = (combatantId: string, x: number | null, y: number | null) => cb({ sessionId: new URLSearchParams(location.search).has('playercombat') ? 's' : null, combatantId, x, y })
    return () => {}
  }
}
// The DM's own characters (for test players): just the sample.
const charactersApi = { list: async () => ({ ok: true, data: [sample] }), setPlayerHp: async () => {}, onHpFromDm: noop, onPlayerCharacterChanged: noop, getPlayerCharacter: async () => ({ ok: true, data: null }) }
const initiativeApi = { onUpdate: noop, broadcast: async () => {}, setMine: async () => {}, onPlayerInitiative: noop, onPlayerSet: noop }
// ?audio: the music player and sound board, with your own songs and sounds kept in memory.
const customAudio: Record<string, { id: string; title: string }[]> = { soundboard: [{ id: 'my1', title: 'Dragon roar (mine)' }] }
let audioSeq = 0
const addAudio = (groupId: string, titles: string[]): { id: string; title: string }[] => {
  const added = titles.map((title) => ({ id: `my-${++audioSeq}`, title }))
  customAudio[groupId] = [...(customAudio[groupId] ?? []), ...added]
  return added
}
const musicApi = {
  broadcast: async () => {},
  onChange: () => () => {},
  broadcastVolume: async () => {},
  onVolumeChange: () => () => {},
  listCustom: async () => customAudio,
  addCustomTrack: async (groupId: string) => addAudio(groupId, ['Picked song']),
  addCustomFiles: async (groupId: string, files: File[]) => addAudio(groupId, files.filter((f) => /\.(mp3|wav|ogg|m4a|flac)$/i.test(f.name)).map((f) => f.name.replace(/\.[^.]+$/, ''))),
  renameCustomTrack: async (groupId: string, id: string, title: string) => {
    customAudio[groupId] = (customAudio[groupId] ?? []).map((t) => (t.id === id ? { ...t, title } : t))
  },
  removeCustomTrack: async (groupId: string, id: string) => {
    customAudio[groupId] = (customAudio[groupId] ?? []).filter((t) => t.id !== id)
  }
}
// ?friends and ?packs: a few friends, a request, and two packs (one on for the campaign).
// ?showcase=planner: the session planner on an in-memory relay, with the relay's own rules (relay/src/lib/planner.ts).
const planUsers: Record<string, string> = { me: 'Kian', f1: 'Sam', f2: 'Ollie', f3: 'Priya', f4: 'Marcus' }
// Something on `days` from today, from `from` to `to` o'clock local (past midnight if `to` is smaller).
const busyAt = (days: number, from: number, to: number, title?: string): BusyBlock => {
  const d = new Date()
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, from)
  const e = new Date(d.getFullYear(), d.getMonth(), d.getDate() + days + (to <= from ? 1 : 0), to)
  return { id: crypto.randomUUID(), start: s.toISOString(), end: e.toISOString(), ...(title ? { title } : {}) }
}
const planBusy: Record<string, BusyBlock[]> = {
  me: [busyAt(0, 9, 17, 'Work'), busyAt(1, 9, 17, 'Work'), busyAt(3, 13, 16, 'Dentist'), busyAt(4, 9, 18, 'Work')],
  f1: [busyAt(0, 8, 16), busyAt(1, 18, 20), busyAt(6, 0, 0)],
  f2: [busyAt(0, 12, 19), busyAt(5, 10, 14)],
  f3: [],
  f4: [busyAt(1, 17, 22), busyAt(2, 9, 17)]
}
const inDays = (days: number, hourUtc: number): string => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + days)
  d.setUTCHours(hourUtc, 0, 0, 0)
  return d.toISOString()
}
let planStore: SessionPlan[] = [
  {
    id: 'plan-1',
    ownerId: 'me',
    title: 'Ashes of the Crown: session 13',
    campaignId: 'camp',
    campaignName: 'Ashes of the Crown',
    memberIds: ['f1', 'f2', 'f3'],
    proposals: [
      { id: 'a', start: inDays(2, 19), minutes: 180 },
      { id: 'b', start: inDays(3, 18), minutes: 240 },
      { id: 'c', start: inDays(9, 19), minutes: 180 }
    ],
    votes: { a: { f1: 'yes', f2: 'yes', f3: 'maybe', me: 'yes' }, b: { f1: 'yes', f2: 'no' }, c: { f3: 'yes' } },
    booked: { proposalId: 'a', start: inDays(2, 19), minutes: 180 },
    updatedAt: new Date().toISOString()
  },
  {
    id: 'plan-2',
    ownerId: 'f1',
    title: 'One-shot: the Drowned Bell',
    memberIds: ['me', 'f4'],
    proposals: [
      { id: 'd', start: inDays(5, 18), minutes: 240 },
      { id: 'e', start: inDays(6, 13), minutes: 300 },
      { id: 'f', start: inDays(6, 17), minutes: 240, by: 'f4' }
    ],
    votes: { d: { f1: 'yes' }, f: { f4: 'yes' } },
    updatedAt: new Date().toISOString()
  }
]
const planView = (p: SessionPlan): PlanView => ({ ...p, members: [p.ownerId, ...p.memberIds].map((id) => ({ userId: id, username: planUsers[id] ?? id, busy: planBusy[id] ?? [] })) })
const plannerState = (): PlannerState => ({ myBusy: planBusy.me, friendsBusy: { f1: planBusy.f1, f2: planBusy.f2, f3: planBusy.f3, f4: planBusy.f4 }, plans: planStore.filter((p) => p.ownerId === 'me' || p.memberIds.includes('me')).map(planView) })
const goblinTextListeners = new Set<(id: string, text: string) => void>()
const plannerApi = {
  get: async () => ({ ok: true, data: plannerState() }),
  setBusy: async (busy: BusyBlock[]) => {
    planBusy.me = readBusy(busy)
    return { ok: true, data: { ok: true } }
  },
  save: async (raw: Partial<SessionPlan>) => {
    const before = planStore.find((p) => p.id === raw.id) ?? null
    const r = readPlan(raw, 'me', ['f1', 'f2', 'f3', 'f4'], before, new Date().toISOString())
    if ('error' in r) return { ok: false, error: r.error }
    const plan = { ...r.plan, id: r.plan.id || crypto.randomUUID() }
    planStore = [...planStore.filter((p) => p.id !== plan.id), plan]
    return { ok: true, data: planView(plan) }
  },
  suggest: async (planId: string, start: string, minutes: number) => {
    const plan = planStore.find((p) => p.id === planId)
    const next = plan && withSuggestion(plan, 'me', crypto.randomUUID(), start, minutes, new Date().toISOString())
    if (!next) return { ok: false, error: 'You can’t suggest that time.' }
    planStore = planStore.map((p) => (p.id === planId ? next : p))
    return { ok: true, data: planView(next) }
  },
  unsuggest: async (planId: string, proposalId: string) => {
    const plan = planStore.find((p) => p.id === planId)
    const next = plan && withoutSuggestion(plan, 'me', proposalId, new Date().toISOString())
    if (!next) return { ok: false, error: 'You can’t take that time off.' }
    planStore = planStore.map((p) => (p.id === planId ? next : p))
    return { ok: true, data: planView(next) }
  },
  vote: async (planId: string, proposalId: string, answer: PlanAnswer | null) => {
    const plan = planStore.find((p) => p.id === planId)
    const next = plan && withVote(plan, 'me', proposalId, answer)
    if (!next) return { ok: false, error: 'You can’t answer that.' }
    planStore = planStore.map((p) => (p.id === planId ? next : p))
    return { ok: true, data: planView(next) }
  },
  book: async (planId: string, proposalId: string | null) => {
    const plan = planStore.find((p) => p.id === planId)!
    const prop = plan.proposals.find((p) => p.id === proposalId)
    const next: SessionPlan = { ...plan }
    if (prop) next.booked = { proposalId: prop.id, start: prop.start, minutes: prop.minutes }
    else delete next.booked
    planStore = planStore.map((p) => (p.id === planId ? next : p))
    return { ok: true, data: planView(next) }
  },
  remove: async (planId: string) => {
    planStore = planStore.filter((p) => p.id !== planId)
    return { ok: true, data: { ok: true } }
  }
}

const relayApi = {
  planner: plannerApi,
  // The goblin streams a made-up reply after a moment (and proposes a fight), to see the chat without the relay.
  askGoblin: async (ask: { id?: string; mode?: string }) => {
    await new Promise((r) => setTimeout(r, 900))
    if (ask.mode === 'npc')
      return {
        ok: true,
        data: {
          reply: '',
          left: 27,
          proposals: [
            {
              tool: 'draft_npc',
              input: {
                name: 'Hobb Tallowmere',
                race: 'Dwarf',
                occupation: 'Blacksmith',
                hook: 'Owes the thieves’ guild a debt he can’t pay, and they want it in steel.',
                voice: 'Fast, low and nervous. Wipes his hands on his apron and glances at the door.',
                wants: 'To pay off the guild before they come for his daughter.',
                secrets: 'He’s been forging keys for the guild to settle the debt.',
                foundAt: 'His forge on Cinder Lane'
              }
            }
          ]
        }
      }
    if (ask.mode === 'scan')
      return {
        ok: true,
        data: {
          reply: '',
          left: 27,
          proposals: [
            {
              tool: 'report_findings',
              input: {
                findings: [
                  { quote: 'water has crept into the burial halls', kind: 'gap', tip: 'Wet halls, boss! What does the water hide or block? A DC for the slippery steps, maybe?', replacement: 'water has crept into the burial halls (DC 12 Dexterity to cross the slick steps)' },
                  { quote: 'Beneath the old chapel', kind: 'encounter', tip: 'A crypt with no guards? Goblin smells a fight here.', encounter: { title: 'Crypt guardians', monsters: [{ name: 'Goblin', count: 3 }, { name: 'Ogre', count: 1 }] } },
                  { quote: 'the priest who sealed it', kind: 'quest', tip: 'Who sealed it? Could be a quest.', quest: { title: 'Who sealed the crypt?', detail: 'Find the priest.' } }
                ]
              }
            }
          ]
        }
      }
    const reply = 'Fair, but it bites. One **Young Green Dragon** (CR 8) is a **Hard** fight for four level-5s.\n\n- Its **poison breath** (12d6) recharges on a 5–6, so expect it twice.\n- It flies: give the party cover or a ceiling.\n\nWhere in its lair could they break line of sight?'
    for (const piece of reply.match(/.{1,12}/gs) ?? []) {
      goblinTextListeners.forEach((l) => l(ask.id ?? '', piece))
      await new Promise((r) => setTimeout(r, 40))
    }
    return { ok: true, data: { reply, left: 27, proposals: [{ tool: 'propose_encounter', input: { title: 'Swamp ambush', monsters: [{ name: 'Goblin', count: 4 }, { name: 'Ogre', count: 1 }], tactics: 'Goblins hide in the reeds; the ogre wades in on round two.' } }] } }
  },
  onGoblinText: (callback: (id: string, text: string) => void) => {
    goblinTextListeners.add(callback)
    return () => goblinTextListeners.delete(callback)
  },
  goblinUsage: async () => ({ ok: true, data: { month: '2026-12', spentMicro: 412_000, capMicro: 5_000_000, dailyAsks: 30, users: [{ username: 'kyonk', asks: 41, micro: 301_000 }, { username: 'sam', asks: 12, micro: 111_000 }] } }),
  onPlannerChanged: () => () => {},
  status: async () => 'connected',
  myUserId: async () => 'me',
  getAvatar: async () => null,
  setAvatar: async () => ({ ok: true, data: undefined }),
  onFriendsChanged: () => () => {},
  onNotificationsChanged: () => () => {},
  notifications: { list: async () => ({ ok: true, data: [] }) },
  messages: { list: async () => ({ ok: true, data: [] }), markRead: async () => ({ ok: true, data: undefined }), onMessage: () => () => {}, send: async () => ({ ok: true, data: undefined }) },
  friends: {
    list: async () => ({
      ok: true,
      data: [
        { userId: 'f1', username: 'Sam', online: true, hostingSessionId: 'host-1', avatar: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#3f7fc9"/><circle cx="5" cy="4" r="2" fill="#fde"/><rect x="2" y="7" width="6" height="4" rx="2" fill="#fde"/></svg>')}` },
        { userId: 'f2', username: 'Ollie', online: true },
        { userId: 'f3', username: 'Priya', online: false },
        { userId: 'f4', username: 'Marcus', online: false }
      ]
    }),
    listRequests: async () => ({ ok: true, data: [{ userId: 'r1', username: 'Jun' }] }),
    sendRequest: async () => ({ ok: true, data: { status: 'requested' } }),
    accept: async () => ({ ok: true, data: undefined }),
    decline: async () => ({ ok: true, data: undefined }),
    remove: async () => ({ ok: true, data: undefined })
  }
}
// ?account and ?messages: who you are, and a party chat with a few lines.
// ?combat's Props tool: an in-memory library (pictures don't show, since they'd come from the campaign folder).
let fakeProps = { folders: ['Furniture', 'Nature'], props: [{ path: 'Furniture/Table.webp', name: 'Table', folder: 'Furniture' }, { path: 'Furniture/Chair.webp', name: 'Chair', folder: 'Furniture' }, { path: 'Nature/Oak tree.webp', name: 'Oak tree', folder: 'Nature' }, { path: 'Barrel.webp', name: 'Barrel', folder: '' }] }
const propsResult = async (next = fakeProps) => {
  fakeProps = next
  return { ok: true, data: fakeProps }
}
const propsApi = {
  list: async () => propsResult(),
  read: async () => ({ ok: true, data: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" rx="6" fill="#8b5a2b"/></svg>')}` }),
  add: async (_c: string, folder: string, items: { name: string }[]) => propsResult({ ...fakeProps, props: [...fakeProps.props, ...items.map((i) => ({ path: `${folder ? folder + '/' : ''}${i.name}.webp`, name: i.name, folder }))] }),
  rename: async (_c: string, path: string, name: string) => propsResult({ ...fakeProps, props: fakeProps.props.map((p) => (p.path === path ? { ...p, name, path: `${p.folder ? p.folder + '/' : ''}${name}.webp` } : p)) }),
  move: async (_c: string, paths: string[], folder: string) => propsResult({ ...fakeProps, props: fakeProps.props.map((p) => (paths.includes(p.path) ? { ...p, folder, path: `${folder ? folder + '/' : ''}${p.name}.webp` } : p)) }),
  trash: async (_c: string, paths: string[]) => propsResult({ folders: fakeProps.folders.filter((f) => !paths.includes(f)), props: fakeProps.props.filter((p) => !paths.includes(p.path) && !paths.includes(p.folder)) }),
  createFolder: async (_c: string, parent: string, name: string) => propsResult({ ...fakeProps, folders: [...fakeProps.folders, parent ? `${parent}/${name}` : name].sort() }),
  renameFolder: async (_c: string, folder: string, name: string) => propsResult({ folders: fakeProps.folders.map((f) => (f === folder ? name : f)), props: fakeProps.props.map((p) => (p.folder === folder ? { ...p, folder: name, path: `${name}/${p.name}.webp` } : p)) })
}
// ?showcase=board: shared collections, with nobody else here.
// ?showcase=board: one shared collection, made by Ollie, with a sticky of his (locked to you) and one he's shared.
let fakeBoards: CampaignBoards = {
  boards: [
    {
      id: 'b',
      name: 'Plans for the heist',
      owner: 'ollie',
      ownerName: 'Ollie',
      createdAt: '',
      nodes: [
        { id: 'sticky:o1', x: 40, y: 30, w: 224, h: 192, z: 1, owner: 'ollie', ownerName: 'Ollie', editors: [] },
        { id: 'sticky:o2', x: 300, y: 60, w: 224, h: 192, z: 2, owner: 'ollie', ownerName: 'Ollie', editors: 'all' }
      ],
      entries: {
        'sticky:o1': { kind: 'sticky', id: 'o1', text: 'I distract the guards.', color: 'pink' },
        'sticky:o2': { kind: 'sticky', id: 'o2', text: 'Meet at the docks at midnight. Kian, add the boat’s name:', color: 'mint' }
      }
    }
  ]
}
const boardsApi = {
  get: async () => ({ ok: true, data: fakeBoards }),
  change: async (_c: string, change: unknown) => {
    const actor = { id: 'me', name: 'Kian', isDm: false }
    const r = applyBoardChange(fakeBoards, change, actor)
    if (!r.ok) return { ok: false, error: r.error }
    fakeBoards = r.doc
    return { ok: true, data: actor }
  },
  presence: async () => {},
  onChange: () => () => {},
  onPresence: () => () => {}
}
const identityApi = {
  getCurrent: async () => ({ id: 'me', displayName: 'Kian' }),
  hasRemembered: async () => true,
  updateDisplayName: async (name: string) => ({ ok: true, identity: { id: 'me', displayName: name } }),
  changePassword: async () => ({ ok: true }),
  remember: async () => ({ ok: true }),
  signOut: async () => {}
}
const chatLines = [
  ['u2', 'Sam', 'Is everyone ready? The docks are just ahead.'],
  ['u2', 'Sam', 'I’ll take point.'],
  ['me', 'Kian', 'Ready. Elowen has her bow out.'],
  ['u3', 'Ollie', 'Wait, did anyone pick up the lantern?'],
  ['me', 'Kian', 'Oops.']
].map(([senderUserId, senderDisplayName, body], i) => ({ id: `m${i}`, campaignId: 'camp', channel: 'party', senderUserId, senderDisplayName, body, createdAt: new Date(Date.now() - (5 - i) * 60000).toISOString() }))
const messagesApi = {
  list: async () => ({ ok: true, data: chatLines }),
  onMessage: () => () => {},
  send: async () => ({ ok: true, data: chatLines[0] })
}
const samplePack = (id: string, name: string, author: string, description: string) =>
  contentPackSchema.parse({ ...newPackDraft(name, author, []), id, version: '1.2.0', description })
const packsApi = {
  list: async () => ({
    ok: true,
    data: [
      { pack: samplePack('northern-lands', 'The Northern Lands', 'Kian', 'Frost giants, ice witches and the clans of the far north.'), createdAt: '', updatedAt: '' },
      { pack: samplePack('arcane-academy', 'Arcane Academy', 'Sam', 'Wizard schools, new spells and student backgrounds.'), createdAt: '', updatedAt: '' }
    ]
  })
}
const campaignPacksApi = {
  list: async () => ({ ok: true, data: [{ pack: samplePack('northern-lands', 'The Northern Lands', 'Kian', 'Frost giants, ice witches and the clans of the far north.'), enabledAt: '' }] })
}
// ?showcase=quests: an in-memory quest log, so the Quests box can be tried without a database.
let questDoc = { quests: [
  { id: 'q1', title: 'Find what sleeps in the Sunken Crypt', detail: 'Look into the chanting beneath the old chapel.', giver: 'Brother Aldric', rewardCoins: { gp: 250, sp: 40 }, rewardXp: 300, rewardItems: 'A silver key', status: 'active', shared: true, noteTitle: 'The Sunken Crypt',
    hints: [{ id: 'h1', text: 'The chapel bell rings at midnight, though no one pulls the rope.', shown: true }, { id: 'h2', text: 'Aldric was a member of the cult once.', shown: false }] },
  { id: 'q2', title: 'Unmask the cult', detail: '', status: 'active', shared: false },
  { id: 'q3', title: 'Deliver the letter to Saltmarsh', detail: '', status: 'done', shared: true }
] }
const campaignListeners = new Set<(e: { campaignId: string }) => void>()
// ?showcase=worldmap: an in-memory world map with a drawn picture; a player gets the shown pins.
const WORLD_PICTURE = 'data:image/svg+xml;base64,' + btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#3d6f8c"/><path d="M180 120 Q420 60 640 150 T1040 200 Q1110 420 960 620 Q700 760 420 690 Q190 620 150 420 Z" fill="#c9b27a" stroke="#6b5a35" stroke-width="6"/><path d="M300 300 Q420 260 520 330 Q600 420 520 500 Q420 560 330 480 Z" fill="#6f8f4a"/><path d="M760 260 l40 -70 l40 70 l40 -60 l40 60" fill="none" stroke="#5a4a32" stroke-width="10" stroke-linejoin="round"/><circle cx="880" cy="520" r="44" fill="#7fa9c4"/></svg>`)
let mapsDoc: CampaignMaps = normalizeMaps({
  maps: [
    {
      id: 'world',
      name: 'The Ashen Coast',
      shared: true,
      imageId: 'preview-world',
      aspect: 1.5,
      pins: [
        { id: 'p1', x: 0.36, y: 0.47, label: 'Cinderhold', kind: 'rep', ref: 'k', color: '#c0533a', shared: true },
        { id: 'p2', x: 0.7, y: 0.28, label: 'The Sunken Crypt', kind: 'quest', ref: 'q1', color: '#8a5bb0', shared: true },
        { id: 'p3', x: 0.73, y: 0.65, label: 'The cult’s lair', kind: 'place', color: '#5a5a5a', shared: false }
      ],
      party: { x: 0.52, y: 0.42 },
      trail: [{ x: 0.3, y: 0.55 }, { x: 0.38, y: 0.5 }, { x: 0.46, y: 0.44 }, { x: 0.52, y: 0.42 }],
      fog: true,
      revealed: [{ x: 0.34, y: 0.52, r: 0.12 }, { x: 0.46, y: 0.45, r: 0.1 }, { x: 0.56, y: 0.4, r: 0.09 }]
    },
    { id: 'city', name: 'Cinderhold', shared: false }
  ]
})
// The players' copy, under fog: what the DM's side last made (none until it does).
let playerPicture: string | null = null
const worldMapApi = {
  get: async (_c: string, sessionId?: string) => {
    const maps = mapsDoc.maps.map((m) => ({ ...m, imageId: m.id === 'world' ? (sessionId && m.fog ? (playerPicture ? `fog-${playerPicture.length}` : null) : 'preview-world') : null }))
    return { ok: true, data: sessionId ? mapsForPlayer({ maps }) : { maps } }
  },
  save: async (_c: string, doc: unknown) => {
    mapsDoc = normalizeMaps(doc)
    campaignListeners.forEach((l) => l({ campaignId: 'camp' }))
    return { ok: true, data: mapsDoc }
  },
  setImage: async (_c: string, _mapId: string, image: string | null, forPlayers?: boolean) => {
    if (forPlayers) {
      playerPicture = image
      campaignListeners.forEach((l) => l({ campaignId: 'camp' }))
    }
    return { ok: true, data: 'preview-world' }
  },
  image: async (_c: string, mapId: string, sessionId?: string) => ({ ok: true, data: mapId !== 'world' ? null : sessionId && mapsDoc.maps[0].fog ? playerPicture : WORLD_PICTURE }),
  onImage: () => () => {}
}
// ?showcase=reputation: an in-memory tracker; a player (a session id) gets what reputationForPlayer lets through.
let repDoc: CampaignReputation = normalizeReputation({
  entries: [
    { id: 'k', name: 'The Kingdom of Ash', kind: 'kingdom', standing: 2, shared: true, description: 'The crown that rules the coast, from the city of Cinderhold.' },
    { id: 'g', name: 'The Ember Guard', kind: 'faction', standing: 5, shared: true, partOf: 'k', description: 'The crown’s soldiers.', secret: 'Their captain is a doppelganger.', history: [{ id: 'h1', at: '2026-11-02T20:00:00Z', delta: 3, reason: 'Returned the regiment’s banner', known: true }, { id: 'h2', at: '2026-11-09T20:00:00Z', delta: 2, reason: 'Covered for the captain', known: false }] },
    { id: 'm', name: 'Captain Vessa Thorn', kind: 'npc', standing: 7, shared: true, partOf: 'g' },
    { id: 'n', name: 'The Night Court', kind: 'faction', standing: -6, shared: true, description: 'Thieves who run the docks after dark.' },
    { id: 's', name: 'Brother Aldric', kind: 'npc', standing: -2, shared: false, secret: 'A cultist.' }
  ]
})
const reputationApi = {
  get: async (_c: string, sessionId?: string) => ({ ok: true, data: sessionId ? reputationForPlayer(repDoc) : repDoc }),
  save: async (_c: string, doc: unknown) => {
    repDoc = normalizeReputation(doc)
    campaignListeners.forEach((l) => l({ campaignId: 'camp' }))
    return { ok: true, data: repDoc }
  }
}
// The party stash, in memory, through the real rules: a session id is this page's player (Gelden, u1), none the DM.
let stashDoc: CampaignStash = { items: [{ id: 's1', name: 'Potion of healing', qty: 3 }, { id: 's2', name: 'Silver key', qty: 1, note: 'From “Find what sleeps in the Sunken Crypt”', heldBy: 'u2' }], coins: { gp: 120, sp: 35 } }
const stashApi = {
  get: async () => ({ ok: true, data: stashDoc }),
  change: async (_c: string, change: unknown, sessionId?: string) => {
    const r = applyStashChange(stashDoc, change, sessionId ? 'u1' : 'dm', !sessionId, () => crypto.randomUUID())
    if (!r.ok) return { ok: false, error: r.error }
    stashDoc = r.stash
    campaignListeners.forEach((l) => l({ campaignId: 'camp' }))
    return { ok: true, data: stashDoc }
  }
}
const campaignsApi = new Proxy({} as Record<string | symbol, unknown>, {
  get: (_t, key) =>
    key === 'onChanged'
      ? (l: (e: { campaignId: string }) => void) => {
          campaignListeners.add(l)
          return () => campaignListeners.delete(l)
        }
      : key === 'players'
        ? async () => ({ ok: true, data: [{ userId: 'u1', displayName: 'Gelden' }, { userId: 'u2', displayName: 'Ann' }, { userId: 'u3', displayName: 'Bram' }] })
        : (base.campaigns as Record<string | symbol, unknown>)[key]
})
const questsApi = {
  // A player (a session id) only gets the shared ones, as from the DM's app.
  get: async (_c: string, sessionId?: string) => ({ ok: true, data: sessionId ? questsForPlayer(questDoc as CampaignQuests, 'u1') : questDoc }),
  save: async (_c: string, doc: typeof questDoc) => {
    questDoc = doc
    console.log('quests saved', doc.quests.length)
    // As the DM's save broadcasts to players, so the player side on the page re-reads.
    campaignListeners.forEach((l) => l({ campaignId: 'camp' }))
    return { ok: true, data: doc }
  },
  // As if 3 players were at the table: split, mark paid, and hand this page's own player side its share.
  award: async (_c: string, questId: string) => {
    const q = questDoc.quests.find((x) => x.id === questId) as { title: string; rewardCoins?: Record<string, number>; rewardXp?: number; rewarded?: boolean } | undefined
    if (!q) return { ok: false, error: 'No such quest' }
    const coinsEach: Record<string, number> = {}
    const coinsLeftover: Record<string, number> = {}
    for (const [id, n] of Object.entries(q.rewardCoins ?? {})) {
      coinsEach[id] = Math.floor(n / 3)
      if (n % 3) coinsLeftover[id] = n % 3
    }
    const xp = Math.floor((q.rewardXp ?? 0) / 3)
    q.rewarded = true
    rewardListeners.forEach((l) => l({ questTitle: q.title, coins: coinsEach, xp, partySize: 3 }))
    // Its Codex items into the party stash, as the app does.
    const entries = (q as { rewardEntries?: Array<{ kind: string; id: string; name: string }> }).rewardEntries ?? []
    for (const e of entries) await stashApi.change('camp', { op: 'add', name: e.name, note: `From “${q.title}”`, codex: { kind: e.kind, id: e.id } })
    return { ok: true, players: 3, coinsEach, xpEach: xp, coinsLeftover, stashed: entries.map((e) => e.name) }
  },
  onReward: (l: (r: unknown) => void) => {
    rewardListeners.add(l)
    return () => rewardListeners.delete(l)
  }
}
const rewardListeners = new Set<(r: unknown) => void>()
// Handouts loop straight back: "Show to players" here pops up this page's own HandoutViewer, as if over the relay.
const handoutListeners = new Set<(h: unknown) => void>()
const handoutsApi = {
  // Three players at the table; this page's own viewer is Gelden (u1), so it only comes up if it's for them.
  show: async (h: unknown, only?: string[]) => {
    console.log('handout to', only ? only.join(',') : 'everyone')
    if (!only || only.includes('u1')) handoutListeners.forEach((l) => l(h))
    return { ok: true, players: only ? only.length : 3 }
  },
  onShow: (l: (h: unknown) => void) => {
    handoutListeners.add(l)
    return () => handoutListeners.delete(l)
  }
}
// ?showcase=sessionlog: two sessions written by the same calls the DM's app makes while hosting; a player (a session id) gets their own dice.
function sampleSessionLogs(): SessionLog[] {
  const at = (day: number, min: number): string => new Date(Date.UTC(2026, 10, day, 19, min)).toISOString()
  const d20 = (rollerId: string, rollerName: string, face: number, extra = {}) => ({ id: `${rollerId}${face}${Math.random()}`, rollerId, rollerName, formula: 'd20', groups: [{ sides: 20 as const, results: [face] }], modifier: 0, total: face, private: false, createdAt: '', ...extra })
  const fighter = (id: string, name: string, kind: 'player' | 'monster', currentHp = 10) => ({ id, name, kind, initiative: 10, maxHp: 10, currentHp, ac: 12, ...emptyCombatant() })
  const first = newSessionLog('a', at(3, 0))
  logJoin(first, 'u1', 'Kian', 'Gelden', at(3, 2))
  logJoin(first, 'u2', 'Jun', 'Mira', at(3, 5))
  logScene(first, 'd1', 'Into the Sunken Crypt', 0, at(3, 10))
  logScene(first, 'd1', 'Into the Sunken Crypt', 1, at(3, 40))
  for (const [id, name, face] of [['u1', 'Kian', 20], ['u1', 'Kian', 7], ['u2', 'Jun', 1], ['u2', 'Jun', 14], ['dm', 'The DM', 20]] as const) logRoll(first, d20(id, name, face), at(3, 50))
  logRoll(first, { ...d20('u1', 'Kian', 0), groups: [{ sides: 6, results: [5, 4] }], total: 12, damage: true }, at(3, 55))
  logInitiative(first, { round: 1, turnIndex: 0, combatants: [fighter('g1', 'Goblin', 'monster'), fighter('g2', 'Goblin Boss', 'monster'), fighter('p1', 'Gelden', 'player')], deathSavesPrivate: false, dismembermentEnabled: false }, at(3, 60))
  logInitiative(first, { round: 4, turnIndex: 1, combatants: [fighter('g1', 'Goblin', 'monster', 0), fighter('g2', 'Goblin Boss', 'monster', 0), fighter('p1', 'Gelden', 'player', 0)], deathSavesPrivate: false, dismembermentEnabled: false }, at(3, 80))
  endSessionLog(first, at(3, 195))
  const second = newSessionLog('b', at(10, 0))
  logJoin(second, 'u1', 'Kian', 'Gelden', at(10, 1))
  logRoll(second, d20('u1', 'Kian', 1), at(10, 20))
  return [second, first]
}
const sessionLogsApi = {
  get: async (_c: string, sessionId?: string) => ({ ok: true, data: sessionId ? sampleSessionLogs().map((l) => sessionLogForPlayer(l, 'u1')) : sampleSessionLogs() })
}
// No update in the preview: the header's update status just stays quiet.
const updatesApi = { getStatus: async () => ({ state: 'idle' }), onStatus: () => () => {}, check: async () => {}, install: async () => {} }
;(window as unknown as { goblin: unknown }).goblin = new Proxy(
  {},
  { get: (_t, key) => (key === 'identity' ? identityApi : key === 'messages' ? messagesApi : key === 'relay' ? relayApi : key === 'packs' ? packsApi : key === 'campaignPacks' ? campaignPacksApi : key === 'music' ? musicApi : key === 'calendar' ? calendarApi : key === 'vehicles' ? vehiclesApi : key === 'battleMap' ? battleMapApi : key === 'initiative' ? initiativeApi : key === 'characters' ? charactersApi : key === 'handouts' ? handoutsApi : key === 'quests' ? questsApi : key === 'stash' ? stashApi : key === 'sessionLogs' ? sessionLogsApi : key === 'reputation' ? reputationApi : key === 'worldMap' ? worldMapApi : key === 'campaigns' ? campaignsApi : key === 'props' ? propsApi : key === 'boards' ? boardsApi : key === 'updates' ? updatesApi : base[key]) }
)

// A demo pack with a starship, for the vehicles preview's "Add a vehicle".
const demoVehicle = {
  id: 'corvette',
  name: 'Corvette',
  category: 'Space',
  size: 'Gargantuan',
  speeds: [{ mode: 'fly', value: 'Warp 3' }],
  ac: 15,
  hp: 200,
  damageThreshold: 10,
  crew: 4,
  passengers: 6,
  cargo: '20 tons',
  components: [
    { id: 'shields', name: 'Shields', hp: 50, threshold: 5, notes: 'At 0 HP the hull takes every hit' },
    { id: 'engines', name: 'Engines', hp: 60, notes: 'At 0 HP the ship drifts' }
  ],
  stations: [
    { id: 'pilot', name: 'Pilot', notes: 'Flies the ship', ability: 'dex', actions: [{ name: 'Evasive', desc: '+2 ship AC until your next turn, at half speed.' }, { name: 'Hard Burn', desc: 'Move double speed and make an otherwise impossible turn.', roll: false }] },
    { id: 'gunner', name: 'Gunner', count: 2, notes: 'Fires the lasers' }
  ],
  weapons: [{ id: 'laser', name: 'Laser Battery', station: 'gunner', attackBonus: 7, damage: '4d10', damageType: 'Radiant', range: '1 mile', ammo: 6 }, { id: 'rail', name: 'Heavy railgun', station: 'gunner', damage: '4d10', damageType: 'hull', range: '20 squares, fore' }],
  resources: [
    { id: 'fuel', name: 'Fuel', max: 10, recharge: 'none' },
    { id: 'boost', name: 'Boost', max: 2, recharge: 'short' }
  ],
  actions: [{ name: 'Evasive Roll', desc: 'The pilot rolls `dice: 1d20 + 5` against the attacker; on a 15 or higher the attack misses.' }]
}
/** What the DM's app would send this player: the map without fogged tokens, and their view of the turn order. */
function playerSide(): { map: ReturnType<typeof mapForPlayer>; initiative: ReturnType<typeof sanitizeForPlayer> } {
  return { map: mapForPlayer(getBattleMap(), hiddenCombatantIds(getEncounter().combatants), { combatants: getEncounter().combatants, userId: 'u1' }), initiative: sanitizeForPlayer(getEncounter(), 'u1') }
}

// ?combat: a fight already set up — the sample character, an ogre, two goblins and the party's corvette.
if (['combat', 'playercombat', 'tracker'].some((k) => new URLSearchParams(location.search).has(k))) {
  const ship = trackVehicle(vehicleDefSchema.parse(demoVehicle), { id: 'ship', name: 'The Wandering Star' })
  vehiclesDoc = { vehicles: [ship] }
  const mk = (id: string, name: string, kind: 'player' | 'monster' | 'vehicle', initiative: number, hp: number, ac: number, extra: Record<string, unknown> = {}) => ({ id, name, kind, initiative, maxHp: hp, currentHp: hp, ac, ...emptyCombatant(), ...extra })
  setEncounter({
    ...emptyInitiativeState(),
    combatants: [
      mk('pc', 'Elowen Brightwood', 'player', 19, 44, 14, { userId: 'u1', currentHp: 31, darkvision: 60 }),
      mk('ogre', 'Ogre', 'monster', 12, 68, 11, { monsterIndex: 'ogre' }),
      mk('gob1', 'Goblin', 'monster', 17, 7, 15, { monsterIndex: 'goblin' }),
      mk('gob2', 'Goblin', 'monster', 9, 7, 15, { monsterIndex: 'goblin', currentHp: 0 }),
      mk('ship', 'The Wandering Star', 'vehicle', 8, 200, 15, { vehicleId: 'ship', party: true, damageThreshold: 10 })
    ]
  })
}
if (new URLSearchParams(location.search).has('vehicles')) {
  setActivePacks([parsePack({ formatVersion: 1, id: 'demo', name: 'Demo', dependsOn: ['srd-5.2.1'], vehicles: [demoVehicle] }, [srdPack()])])
}

const sample: CharacterSheet = {
  ...emptyCharacterSheet(),
  id: 'preview',
  name: 'Elowen Brightwood',
  createdAt: '',
  updatedAt: '',
  race: 'Elf',
  raceLineageChoice: { raceId: 'elf', lineageName: 'High Elf', spellcastingAbility: 'wis' },
  background: 'Sage',
  alignment: 'Neutral Good',
  classes: [{ className: 'Ranger', level: 5, subclass: 'Hunter' }],
  experiencePoints: 6500,
  abilityScores: { str: 10, dex: 18, con: 14, int: 12, wis: 14, cha: 8 },
  skillProficiencies: { Stealth: 'proficient', Perception: 'proficient', Nature: 'proficient', Survival: 'expertise', Insight: 'proficient' },
  currentHp: 31,
  tempHp: 5,
  spellcastingAbility: 'wis',
  equipment: [
    { id: 'e1', name: 'Longbow', quantity: 1, weight: 2, notes: '', equipped: true, compendiumId: 'longbow' },
    { id: 'e2', name: 'Shortsword', quantity: 1, weight: 2, notes: '', equipped: true, compendiumId: 'shortsword' },
    { id: 'e3', name: 'Studded Leather', quantity: 1, weight: 13, notes: '', equipped: true, compendiumId: 'studded-leather' },
    { id: 'e4', name: 'Rations', quantity: 5, weight: 2, notes: '' }
  ],
  spells: [
    { id: 's1', name: 'Cure Wounds', level: 1, description: '', compendiumId: 'cure-wounds' },
    { id: 's2', name: 'Ensnaring Strike', level: 1, description: '', compendiumId: 'ensnaring-strike' },
    { id: 's3', name: 'Pass without Trace', level: 2, description: '', compendiumId: 'pass-without-trace' }
  ],
  currency: { cp: 7, sp: 30, ep: 0, gp: 12, pp: 0 }
}

function PlayerPreview(): JSX.Element {
  const [character, setCharacter] = useState<CharacterSheet>(sample)
  return <PlayerCombatView sessionId="s" campaignId="camp" character={character} onSaveCharacter={(patch) => setCharacter((c) => ({ ...c, ...patch }))} />
}

function Preview(): JSX.Element {
  const [character, setCharacter] = useState<CharacterSheet>(sample)
  return (
    <CharacterSheetEditor
      character={character}
      readOnly={new URLSearchParams(location.search).has('readonly')}
      onSave={(patch: Partial<CharacterSheetData> & { name?: string }) => setCharacter((c) => ({ ...c, ...patch, updatedAt: new Date().toISOString() }))}
    />
  )
}

/** The app's own hover tooltips here too, as in App.tsx. */
function PreviewTooltips(): null {
  useAppTooltips()
  useEffect(listenForClicks, [])
  return null
}

initTheme()
applyFont(getStoredFontId())
applyFontScale(getStoredFontScale())
ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <PreviewTooltips />
    {new URLSearchParams(location.search).has('account') ? (
      <div style={{ padding: 16, background: 'var(--bg-canvas)', minHeight: '100vh' }}>
        <AccountButton displayName="Kian" />
      </div>
    ) : new URLSearchParams(location.search).has('messages') ? (
      <div style={{ padding: 16, background: 'var(--bg-canvas)', minHeight: '100vh' }}>
        <div className="gb-card" style={{ width: 340, height: 460, padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <ChatPanel campaignId="camp" sessionId={null} myUserId="me" />
        </div>
      </div>
    ) : new URLSearchParams(location.search).has('codex') ? (
      <div style={{ padding: 16, background: 'var(--bg-canvas)', minHeight: '100vh' }}>
        <div className="gb-card" style={{ width: 1000, height: 640, padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <Bestiary embedded />
        </div>
      </div>
    ) : new URLSearchParams(location.search).has('friends') ? (
      <div style={{ padding: 16, background: 'var(--bg-canvas)', minHeight: '100vh' }}>
        <div className="gb-card" style={{ width: 320, height: 440, padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <FriendsPanel mode="player" hostedSessionId={null} onJoinedSession={() => {}} invitedSessionIds={new Set(['host-1'])} connectedLabel="Sam's Table" activeCampaignName="The Sunken Crypt" onResync={() => {}} />
        </div>
      </div>
    ) : new URLSearchParams(location.search).has('packs') ? (
      <ContentPacksModal onClose={() => {}} campaign={{ id: 'camp', name: 'The Sunken Crypt' }} role="dm" />
    ) : new URLSearchParams(location.search).has('audio') ? (
      <div style={{ display: 'flex', gap: 16, padding: 16, alignItems: 'flex-start', background: 'var(--bg-canvas)', minHeight: '100vh' }}>
        <div className="gb-card" style={{ width: 352, height: 640, padding: 0, overflow: 'hidden' }}>
          <MusicPanel sessionId={null} />
        </div>
        <div className="gb-card" style={{ width: 320, height: 520, padding: 0, overflow: 'hidden' }}>
          <SoundBoardPanel sessionId={null} />
        </div>
      </div>
    ) : new URLSearchParams(location.search).has('creator') ? (
      <div style={{ height: '100vh', display: 'flex' }}>
        <CharacterCreator initial={new URLSearchParams(location.search).has('edit') ? sample : null} onCreate={(name, sheet) => console.log('created', name, sheet)} onClose={() => console.log('closed')} />
      </div>
    ) : new URLSearchParams(location.search).has('combat') ? (
      <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
        <DmCombat />
      </div>
    ) : new URLSearchParams(location.search).has('playercombat') ? (
      <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
        <PlayerPreview />
      </div>
    ) : new URLSearchParams(location.search).has('tracker') ? (
      <TrackerPreview />
    ) : new URLSearchParams(location.search).has('vehicles') ? (
      <VehiclesPreview />
    ) : new URLSearchParams(location.search).has('statblock') ? (
      <StatblockPreview />
    ) : new URLSearchParams(location.search).has('showcase') ? (
      <CanvasShowcase scene={new URLSearchParams(location.search).get('showcase') ?? 'overview'} />
    ) : new URLSearchParams(location.search).has('calendar') ? (
      <div style={{ width: 360, height: '100vh', borderRight: '1px solid var(--border-subtle)' }}>
        <CalendarPanel sessionId={null} campaignId="camp" readOnly={false} />
      </div>
    ) : (
      <Preview />
    )}
    <RollAnimationOverlay />
  </React.StrictMode>
)
