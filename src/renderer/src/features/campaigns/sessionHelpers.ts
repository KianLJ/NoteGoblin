// What SceneCues.tsx and SessionTimeline.tsx both use, kept apart from their components: each imported the other's
// before, and that loop (plus plain functions exported beside components) made live reload bounce between them for ever.
import type { SceneMusic, SessionDeck } from '@shared/sessionDeck'
import type { BestiaryMonster } from '../../data/bestiary'
import { MUSIC_LIBRARY } from '../../data/musicLibrary'
import { loadAllMonsters } from '../../data/packMonsters'
import type { SavedEncounter } from '../../data/savedEncounters'
import { getCustomTracks, YOUR_MUSIC_GROUP } from '../audio/customMusicStore'
import { audioGroups } from '../audio/audioGroups'
import { audioName } from '../audio/audioNames'
import { pickMood, playSpecificTrack } from '../audio/musicEngine'
import { playSfx } from '../audio/soundEffects'
import type { useSessionDecks } from './useSessionDecks'

export type SessionDecksApi = ReturnType<typeof useSessionDecks>

/** Every mood a scene can cue, as the Music box lists them: the built-in ones, "Your music", then moods you made. */
export function allMoods(): Array<{ id: string; label: string }> {
  return [...MUSIC_LIBRARY, { id: YOUR_MUSIC_GROUP, label: 'Your music' }, ...audioGroups('mood')]
}

/** A mood's name, for a scene card or cue tile. */
export function moodLabel(moodId: string | null): string | null {
  return moodId ? (allMoods().find((g) => g.id === moodId)?.label ?? null) : null
}

/** A mood's songs, yours included, by the names you've given them. */
export function tracksOf(moodId: string): Array<{ id: string; title: string }> {
  return [...(MUSIC_LIBRARY.find((g) => g.id === moodId)?.tracks ?? []).map((t) => ({ id: t.id, title: audioName(t.id, t.title) })), ...getCustomTracks(moodId)]
}

/** A music cue's name: its track's title, or its mood's ("Tavern Respite"). */
export function cueLabel(cue: SceneMusic): string {
  const track = cue.trackId ? tracksOf(cue.moodId).find((t) => t.id === cue.trackId) : undefined
  return track?.title ?? moodLabel(cue.moodId) ?? 'Music'
}

export function resolveEncounterMonsters(enc: SavedEncounter): BestiaryMonster[] {
  const all = loadAllMonsters()
  return enc.monsterIndexes.map((idx) => all.find((m) => m.index === idx)).filter((m): m is BestiaryMonster => !!m)
}

/** Plays one of a scene's music cues for the table: its track, or a random one from its mood. */
export function playCue(cue: SceneMusic, hostedSessionId: string | null): void {
  if (cue.trackId) playSpecificTrack(cue.trackId, 2500, hostedSessionId)
  else pickMood(cue.moodId, 2500, hostedSessionId)
}

/**
 * Moves the live presentation to `index`: the players follow. The scene's own cues (its music, an encounter set to
 * load) run from the DM's workspace as the live scene changes — see CampaignWorkspace.tsx.
 */
export function goLive(api: SessionDecksApi, deck: SessionDeck, index: number): void {
  if (!deck.scenes[index]) return
  if (index !== api.live.sceneIndex) playSfx('sceneAdvance')
  api.setLiveSceneIndex(index)
}
