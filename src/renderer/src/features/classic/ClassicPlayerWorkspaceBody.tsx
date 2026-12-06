import { ClassicSidebar } from './ClassicSidebar'
import { useEffect, useMemo, useRef, useState } from 'react'
import { HandoutViewer } from '../player/HandoutViewer'
import { QuestAnnouncer } from '../player/QuestAnnouncer'
import { QuestRewardNotice } from '../player/QuestRewardNotice'
import { addCoins } from '@shared/quests'
import { openClassicTool } from './ClassicToolButtons'
import { PlayerSidebar } from '../player/PlayerSidebar'
import { PartySidebar } from './PartySidebar'
import { CharacterSheetEditor } from '../player/CharacterSheetEditor'
import { CharacterCreator } from '../player/creator/CharacterCreator'
import { ClassicCharacterSwitcher } from './ClassicCharacterSwitcher'
import { ForceRollPrompt } from '../player/ForceRollPrompt'
import { NoteEditor } from '../campaigns/NoteEditor'
import { Modal } from '../../ui/Modal'
import { Button } from '../../ui/Button'
import type { PlayerWorkspace } from '../player/usePlayerWorkspace'
import type { CharacterSheet } from '@shared/ipc'

interface PlayerWorkspaceBodyProps {
  workspace: PlayerWorkspace
  /** Your own relay account id — null until the relay connects. This is what authorUserId on a note/folder you create gets stamped with (see sessionHost.ts's dispatch()), so it's what ownership checks in the sidebar compare against. */
  myUserId: string | null
  /** The joined session id — needed directly (not just via workspace) for PartySidebar's presence subscription, and for CharacterSwitcher's own Leave control. */
  sessionId: string | null
  connectedLabel: string | null
  /** Fired after sessions.leave() resolves — clears the parent's joinedSession state, same as the DM-initiated disconnect path AppShell already handles. */
  onLeaveSession: () => void
}

export function ClassicPlayerWorkspaceBody({
  workspace,
  myUserId,
  sessionId,
  connectedLabel,
  onLeaveSession
}: PlayerWorkspaceBodyProps): JSX.Element {
  const {
    characters,
    activeCampaign,
    notes,
    folders,
    sessionDecks,
    activeTab,
    activeCharacter,
    lastActiveCharacter,
    activeNote,
    openTab,
    navigateToNote,
    createCharacter,
    saveCharacter,
    deleteCharacter,
    createNote,
    saveNote,
    deleteNote,
    createFolder,
    renameFolder,
    moveFolder,
    deleteFolder,
    duplicateNote,
    duplicateFolder,
    error,
    isOffline,
    offlineSyncedAt,
    offlineSnapshots,
    openOfflineCampaign,
    closeOfflineCampaign,
    deleteOfflineCampaign,
    campaignPacks
  } = workspace

  // The character creator takes the whole page: a new character, or an existing one being edited.
  const [creator, setCreator] = useState<{ editing: CharacterSheet | null } | null>(null)

  // Prompted once per fresh join (not on every reconnect/resync of the same
  // session, and not just from reopening the app while already in one) —
  // refreshCharacters already picked a reasonable default (whichever
  // character you last touched) so the table isn't sitting empty while you
  // decide, but a new session is exactly the moment "which of my characters
  // am I playing at this table" actually needs an answer instead of a
  // silent guess. Still fully optional — closing it leaves that default in
  // place, and the switcher in the corner can change it anytime after.
  const [characterPromptOpen, setCharacterPromptOpen] = useState(false)
  // Titles of the notes you have, so a handout's links show as links.
  const knownTitles = useMemo(() => new Set((notes ?? []).map((n) => n.title.toLowerCase())), [notes])
  const prevSessionIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (sessionId && sessionId !== prevSessionIdRef.current && characters && characters.length > 1) {
      setCharacterPromptOpen(true)
    }
    prevSessionIdRef.current = sessionId
  }, [sessionId, characters])

  // A party member's sheet, viewed read-only via PartySidebar — a one-off
  // fetch (see window.goblin.characters.getPlayerCharacter), not something
  // kept live, so it reflects whatever they had selected at the moment you
  // clicked rather than updating as they play. Takes over the main pane
  // (same precedence CampaignWorkspace.tsx gives its own DM-side version)
  // until explicitly closed.
  const [viewedPartyMemberUserId, setViewedPartyMemberUserId] = useState<string | null>(null)
  const [viewedPartyMemberCharacter, setViewedPartyMemberCharacter] = useState<CharacterSheet | null | undefined>(undefined)

  async function viewPartyMemberCharacter(userId: string): Promise<void> {
    setViewedPartyMemberUserId(userId)
    setViewedPartyMemberCharacter(undefined)
    const result = await window.goblin.characters.getPlayerCharacter(userId)
    setViewedPartyMemberCharacter(result.ok ? result.data : null)
  }

  if (creator) {
    const editing = creator.editing
    return (
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <CharacterCreator
          key={editing?.id ?? 'new'}
          initial={editing}
          // A new character in a campaign starts on that campaign's packs.
          campaignPackIds={activeCampaign && campaignPacks ? campaignPacks.map((p) => p.id) : null}
          onCreate={(name, sheet) => {
            if (editing) {
              void saveCharacter(editing.id, { ...sheet, name })
              openTab({ kind: 'character', id: editing.id })
            } else createCharacter(name, sheet)
            setCreator(null)
          }}
          onClose={() => setCreator(null)}
        />
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
      <HandoutViewer knownTitles={knownTitles} />
      <QuestAnnouncer sessionId={sessionId} campaignId={!isOffline ? (activeCampaign?.id ?? null) : null} onOpenQuests={() => openClassicTool('quests')} />
      <QuestRewardNotice
        character={lastActiveCharacter}
        onApply={(c, reward) =>
          void saveCharacter(c.id, {
            experiencePoints: (c.experiencePoints ?? 0) + reward.xp,
            ...addCoins(c, reward.coins)
          })
        }
      />
      <Modal open={characterPromptOpen && !!characters} onClose={() => setCharacterPromptOpen(false)} width={400}>
        <h2 style={{ margin: '0 0 4px', fontFamily: 'var(--font-display)', fontSize: 18 }}>Which character?</h2>
        <p style={{ margin: '0 0 var(--space-3)', fontSize: 13, color: 'var(--text-muted)' }}>
          Choose who you're playing at this table — you can always switch later from the corner.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {(characters ?? []).map((c) => (
            <Button
              key={c.id}
              variant={activeCharacter?.id === c.id ? 'primary' : 'secondary'}
              onClick={() => {
                openTab({ kind: 'character', id: c.id })
                setCharacterPromptOpen(false)
              }}
              style={{ justifyContent: 'flex-start' }}
            >
              {c.name || 'Unnamed Character'}
            </Button>
          ))}
        </div>
      </Modal>

      {error && (
        <p
          key={error}
          className="gb-toast-fade"
          style={{
            position: 'absolute',
            zIndex: 10,
            color: 'var(--danger)',
            fontSize: 13,
            padding: 'var(--space-2) var(--space-5)',
            background: 'var(--bg-surface)'
          }}
        >
          {error}
        </p>
      )}

      <ClassicSidebar
        footer={
          <>
            <ClassicCharacterSwitcher
              characters={characters}
              current={lastActiveCharacter}
              onSelect={(character) => openTab({ kind: 'character', id: character.id })}
              onRequestCreate={() => setCreator({ editing: null })}
              onRequestEdit={(character) => setCreator({ editing: character })}
              onDelete={(character) => deleteCharacter(character.id)}
              sessionId={sessionId}
              onLeaveSession={onLeaveSession}
            />
          </>
        }
      >
        <PlayerSidebar
          activeCampaign={activeCampaign}
          notes={notes}
          folders={folders}
          activeTab={activeTab}
          myUserId={myUserId}
          onSelectNote={(id) => navigateToNote(id)}
          onOpenNoteInNewTab={(id) => openTab({ kind: 'note', id })}
          onCreateNote={createNote}
          onCreateFolder={createFolder}
          onRenameNote={(noteId, title) => saveNote(noteId, { title })}
          onTogglePinNote={(noteId, pinned) => saveNote(noteId, { pinned })}
          onDeleteNote={deleteNote}
          onRenameFolder={renameFolder}
          onDeleteFolder={deleteFolder}
          onMoveNote={(noteId, folderId, visibility) => saveNote(noteId, { folderId, visibility })}
          onMoveFolder={moveFolder}
          onPasteNote={duplicateNote}
          onPasteFolder={duplicateFolder}
          connectedLabel={connectedLabel}
          isOffline={isOffline}
        hasCharacter={!!lastActiveCharacter}
          offlineSyncedAt={offlineSyncedAt}
          offlineSnapshots={offlineSnapshots}
          onOpenOfflineCampaign={openOfflineCampaign}
          onCloseOfflineCampaign={closeOfflineCampaign}
          onDeleteOfflineCampaign={deleteOfflineCampaign}
        />
      </ClassicSidebar>

      <div style={{ flex: 1, minHeight: 0, background: 'var(--bg-surface)', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        {viewedPartyMemberUserId ? (
          <>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: 'var(--space-2) var(--space-5)',
                borderBottom: '1px solid var(--border-subtle)',
                fontSize: 12,
                color: 'var(--text-muted)',
                flexShrink: 0
              }}
            >
              <span>
                {viewedPartyMemberCharacter === undefined
                  ? 'Loading…'
                  : viewedPartyMemberCharacter
                    ? `Viewing ${viewedPartyMemberCharacter.name}'s sheet — read only`
                    : "Couldn't load that character — they may have disconnected or changed selection."}
              </span>
              <button
                type="button"
                onClick={() => setViewedPartyMemberUserId(null)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 12, textDecoration: 'underline' }}
              >
                Close
              </button>
            </div>
            {viewedPartyMemberCharacter && (
              <div style={{ flex: 1, minHeight: 0 }}>
                <CharacterSheetEditor key={viewedPartyMemberCharacter.id} character={viewedPartyMemberCharacter} readOnly onSave={() => {}} />
              </div>
            )}
          </>
        ) : activeCharacter ? (
          <CharacterSheetEditor
            key={activeCharacter.id}
            character={activeCharacter}
            onSave={(patch) => saveCharacter(activeCharacter.id, patch)}
            sessionId={sessionId}
          />
        ) : activeNote ? (
          <NoteEditor
            key={activeNote.id}
            note={activeNote}
            notes={notes ?? []}
            sessionId={sessionId}
            readOnly={
              isOffline ||
              // A scene is always DM-authored/edited — never editable by a
              // player even in the (currently unreachable, but not worth
              // relying on) case an editor grant somehow got applied to one.
              !!activeNote.sceneDeckId ||
              (activeNote.authorUserId !== myUserId && !activeNote.editorUserIds.includes(myUserId ?? ''))
            }
            hideMonsters={!!sessionId}
            onSave={(patch) => saveNote(activeNote.id, patch)}
            onNavigateToNote={navigateToNote}
            onOpenInNewTab={(id) => openTab({ kind: 'note', id })}
            onCreateAndLinkNote={(title) => createNote(activeNote.visibility, null, title)}
          />
        ) : (
          <div
            style={{
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-muted)',
              fontSize: 13,
              textAlign: 'center',
              padding: 'var(--space-6)'
            }}
          >
            {connectedLabel
              ? 'Select a character or a note to get started'
              : 'Select a character, or join a friend’s game from the Friends menu'}
          </div>
        )}
      </div>

      {/* Always rendered, not gated on having an active campaign — Dice (and, once connected, Initiative) are
          useful before you've joined anyone's table, not just after. campaignId is null and every note-editor-grant
          control simply has nothing to act on until a campaign/note exists; PartySidebar already handles that. */}
      <PartySidebar
        sessionId={sessionId}
        campaignId={!isOffline ? activeCampaign?.id ?? null : null}
        myUserId={myUserId}
        activeNote={activeNote}
        onToggleEditor={(noteId, userId, grant) => {
          const note = notes?.find((n) => n.id === noteId)
          if (!note) return
          const next = grant ? [...note.editorUserIds, userId] : note.editorUserIds.filter((id) => id !== userId)
          saveNote(noteId, { editorUserIds: next })
        }}
        onViewCharacter={viewPartyMemberCharacter}
        notes={notes ?? []}
        onOpenScene={navigateToNote}
        sessionCampaignId={activeCampaign?.id ?? null}
        offlineSessionDecks={isOffline ? sessionDecks ?? [] : null}
      />
      <ForceRollPrompt sessionId={sessionId} character={activeCharacter ?? null} />
    </div>
  )
}
