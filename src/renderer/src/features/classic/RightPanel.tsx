import { useState, type ReactNode } from 'react'
import { ConnectedPlayersList } from '../campaigns/ConnectedPlayersList'
import { monsterToCombatant } from '../campaigns/InitiativeTracker'
import { CalendarPanel } from '../campaigns/CalendarPanel'
import { SessionDeckPanel } from '../campaigns/SessionDeckPanel'
import { ResizableSidebar } from '../../ui/ResizableSidebar'
import { PlayersIcon, DiceIcon, CalendarIcon, SessionIcon } from '../campaigns/panelIcons'
import { setEncounter, switchToEncounterBattle } from '../combat/encounterStore'
import { DiceTray } from '../dice/DiceTray'
import { useDiceRollToast } from './useDiceRollToast'
import { DiceRollToast } from './DiceRollToast'
import { loadRightPanelTab, saveRightPanelTab } from './rightPanelTab'
import type { CharacterSheet, Note } from '@shared/ipc'
import { TestPlayersMenu } from '../combat/TestPlayersMenu'



interface RightPanelProps {
  /** The hosted session id — null while not hosting, since there's no one to show presence for. */
  sessionId: string | null
  /** null before the DM has any campaign open — the panel still renders (Dice/Initiative work standalone; Players just shows an empty state until one exists). */
  campaignId: string | null
  playerCharacters: Map<string, CharacterSheet>
  onSelectPlayer: (userId: string) => void
  /** Opens the Combat screen — where the initiative tracker, encounter building and vehicles now live. */
  onOpenCombat?: () => void
  /** For CalendarPanel's event editor, and SessionDeckPanel's scene title lookups — lets either pair with/open an existing note. */
  notes: Note[]
  /** Opens a note (here, always a scene) as a tab in the main pane — same function CampaignWorkspace already passes its own sidebar. */
  onOpenNote: (noteId: string) => void
  /** Patches CampaignWorkspace's own `notes` array directly the moment a scene is created/removed — see useNotesWorkspace.ts's addNoteLocally/removeNoteLocally doc comment for why this can't just wait for the campaigns.onChanged broadcast. */
  onSceneCreated: (note: Note) => void
  onSceneRemoved: (noteId: string) => void
}

/** DM-only bar on the right of the workspace — always visible regardless of whether a campaign is open or hosting is active, so Dice/Initiative are there from the moment the app opens, not just once something's connected. Messages moved up into the header's Messages button (see AppShell.tsx/MessagesButton.tsx) rather than living here, so this is just the tab strip now. */
export function RightPanel({
  sessionId,
  campaignId,
  playerCharacters,
  onSelectPlayer,
  onOpenCombat,
  notes,
  onOpenNote,
  onSceneCreated,
  onSceneRemoved
}: RightPanelProps): JSX.Element {
  // The initiative tracker moved to the Combat screen; a DM whose last tab was Initiative lands on Players.
  const [tab, setTabState] = useState(() => {
    const t = loadRightPanelTab()
    return t === 'initiative' ? 'players' : t
  })
  function setTab(next: typeof tab): void {
    setTabState(next)
    saveRightPanelTab(next)
  }
  const diceToast = useDiceRollToast(tab === 'dice')

  return (
    <ResizableSidebar
      defaultWidth={240}
      handleSide="left"
      collapseStorageKey="gb-sidebar-collapsed:right-panel"
      widthStorageKey="gb-sidebar-width:right-panel"
    >
      <div
        style={{
          height: '100%',
          borderLeft: '1px solid var(--border-subtle)',
          background: 'var(--bg-sunken)',
          display: 'flex',
          flexDirection: 'column'
        }}
      >
        <div style={{ display: 'flex', borderBottom: '1px solid var(--border-subtle)' }}>
          <TabButton icon={<PlayersIcon />} label="Players" active={tab === 'players'} onClick={() => setTab('players')} />
          <div style={{ position: 'relative', flex: 1, display: 'flex' }}>
            <TabButton icon={<DiceIcon />} label="Dice" active={tab === 'dice'} onClick={() => setTab('dice')} />
            {diceToast && <DiceRollToast key={diceToast.id} entry={diceToast} />}
          </div>
          <TabButton icon={<CalendarIcon />} label="Calendar" active={tab === 'calendar'} onClick={() => setTab('calendar')} />
          <TabButton icon={<SessionIcon />} label="Sessions" active={tab === 'sessions'} onClick={() => setTab('sessions')} />
        </div>

        <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
          {/* All stay mounted (hidden via CSS) rather than conditionally rendered, so nothing half-done is lost switching tabs. */}
          <div style={{ display: tab === 'players' ? 'block' : 'none', height: '100%', overflowY: 'auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, padding: 'var(--space-2) var(--space-3) 0' }}>
              <span style={{ flex: 1, fontSize: 11, color: 'var(--text-muted)' }}>Stand-ins for testing, as party members:</span>
              <TestPlayersMenu />
            </div>
            <ConnectedPlayersList sessionId={sessionId} campaignId={campaignId} playerCharacters={playerCharacters} onSelectPlayer={onSelectPlayer} />
          </div>
          <div style={{ display: tab === 'dice' ? 'block' : 'none', height: '100%' }}>
            <DiceTray sessionId={sessionId} canApply />
          </div>
          <div style={{ display: tab === 'calendar' ? 'block' : 'none', height: '100%' }}>
            {/* Always the local/direct path, never the hosted session id — `sessionId` here means
                "the session I'm hosting" (for presence/broadcast elsewhere in this panel), not "a
                session I've joined". The DM reaching their own calendar is never a joined
                participant of their own hosted session, so passing it through would route calendar
                reads/writes over the relay and fail with "not connected to that session." Saves
                still broadcast to connected players regardless — see registerIpc.ts's calendar:save
                handler, which already checks getHostedSession() server-side. */}
            <CalendarPanel sessionId={null} campaignId={campaignId} readOnly={false} notes={notes} />
          </div>
          <div style={{ display: tab === 'sessions' ? 'block' : 'none', height: '100%' }}>
            {/* Same reasoning as Calendar above: always the local/direct path, never the hosted
                session id — presenting/CRUD broadcast to connected players regardless, via
                getHostedSession() checks server-side. */}
            <SessionDeckPanel
              sessionId={null}
              hostedSessionId={sessionId}
              campaignId={campaignId}
              readOnly={false}
              notes={notes}
              onOpenScene={onOpenNote}
              onSceneCreated={onSceneCreated}
              onSceneRemoved={onSceneRemoved}
              onLoadEncounter={(monsters, encounterId) => {
                // A battle made for this encounter comes up on the battle map, so its enemies land where they were placed.
                switchToEncounterBattle(encounterId)
                setEncounter((s) => ({ ...s, combatants: [...s.combatants, ...monsters.map(monsterToCombatant)] }))
                onOpenCombat?.()
              }}
            />
          </div>
        </div>
      </div>
    </ResizableSidebar>
  )
}

function TabButton({
  icon,
  label,
  active,
  disabled,
  title,
  onClick
}: {
  icon: ReactNode
  label: string
  active?: boolean
  disabled?: boolean
  title?: string
  onClick?: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title ?? label}
      onClick={onClick}
      style={{
        flex: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '9px 4px',
        border: 'none',
        borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
        background: 'transparent',
        color: disabled ? 'var(--text-muted)' : active ? 'var(--text-primary)' : 'var(--text-secondary)',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1
      }}
    >
      {icon}
    </button>
  )
}
