/** localStorage-backed on/off + volume for UI sound effects and Goblin Bard music — same pattern as theme.ts's font settings. */
const ENABLED_KEY = 'gb-sfx-enabled'
const VOLUME_KEY = 'gb-sfx-volume'
const MUSIC_VOLUME_KEY = 'gb-music-volume'
const DEFAULT_MUSIC_VOLUME = 0.4
const MUSIC_BROADCAST_KEY = 'gb-music-broadcast-enabled'

export function getStoredSfxEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) !== 'false'
  } catch {
    return true
  }
}

export function setSfxEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(ENABLED_KEY, String(enabled))
  } catch {
    /* best-effort */
  }
}

export function getStoredSfxVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_KEY)
    const parsed = raw ? Number(raw) : 0.6
    return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0.6
  } catch {
    return 0.6
  }
}

export function setSfxVolume(volume: number): void {
  try {
    localStorage.setItem(VOLUME_KEY, String(Math.min(1, Math.max(0, volume))))
  } catch {
    /* best-effort */
  }
}

/** Separate volume from sound effects — music plays continuously in the background, so it wants its own level (typically lower) rather than sharing one slider with short one-shot cues. */
export function getStoredMusicVolume(): number {
  try {
    const raw = localStorage.getItem(MUSIC_VOLUME_KEY)
    const parsed = raw ? Number(raw) : DEFAULT_MUSIC_VOLUME
    return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : DEFAULT_MUSIC_VOLUME
  } catch {
    return DEFAULT_MUSIC_VOLUME
  }
}

export function setMusicVolume(volume: number): void {
  try {
    localStorage.setItem(MUSIC_VOLUME_KEY, String(Math.min(1, Math.max(0, volume))))
  } catch {
    /* best-effort */
  }
}

/**
 * DM-only, lives in the Goblin Bard panel itself (not the general Sound
 * settings) — a single switch instead of asking every player to configure
 * their own device. Off (in-person play): the DM's picks/pauses/skips only
 * ever play on the DM's own machine, nothing goes out over the relay. On
 * (remote play): every connected player's client crossfades along with the
 * DM, same as any other broadcast in the app.
 */
export function getStoredMusicBroadcastEnabled(): boolean {
  try {
    return localStorage.getItem(MUSIC_BROADCAST_KEY) !== 'false'
  } catch {
    return true
  }
}

export function setMusicBroadcastEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(MUSIC_BROADCAST_KEY, String(enabled))
  } catch {
    /* best-effort */
  }
}

/**
 * Per-mood ambient-SFX slider levels (see ambientLibrary.ts) — placeholder
 * sliders only, not wired to any actual audio yet (see MusicButton.tsx), but
 * still persisted so they don't reset every time the panel closes. Keyed by
 * both the mood group and the ambient option, since e.g. "wind" means
 * something different (and should keep its own level) under Desert vs.
 * under Dungeon & Dread.
 */
const AMBIENT_LEVEL_PREFIX = 'gb-ambient-level:'

export function getStoredAmbientLevel(groupId: string, ambientId: string): number {
  try {
    const raw = localStorage.getItem(`${AMBIENT_LEVEL_PREFIX}${groupId}:${ambientId}`)
    const parsed = raw ? Number(raw) : 0
    return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0
  } catch {
    return 0
  }
}

export function setStoredAmbientLevel(groupId: string, ambientId: string, level: number): void {
  try {
    localStorage.setItem(`${AMBIENT_LEVEL_PREFIX}${groupId}:${ambientId}`, String(Math.min(1, Math.max(0, level))))
  } catch {
    /* best-effort */
  }
}

/**
 * Sound Board's own volume — separate from both the general UI-cue volume
 * (gb-sfx-volume, for things like the dice-roll chime) and music's, since a
 * one-shot combat/magic stinger wants its own level rather than sharing a
 * slider with either of those.
 */
const SFX_BOARD_VOLUME_KEY = 'gb-sfx-board-volume'
const DEFAULT_SFX_BOARD_VOLUME = 0.7

export function getStoredSfxBoardVolume(): number {
  try {
    const raw = localStorage.getItem(SFX_BOARD_VOLUME_KEY)
    const parsed = raw ? Number(raw) : DEFAULT_SFX_BOARD_VOLUME
    return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : DEFAULT_SFX_BOARD_VOLUME
  } catch {
    return DEFAULT_SFX_BOARD_VOLUME
  }
}

export function setSfxBoardVolume(volume: number): void {
  try {
    localStorage.setItem(SFX_BOARD_VOLUME_KEY, String(Math.min(1, Math.max(0, volume))))
  } catch {
    /* best-effort */
  }
}

/** Same idea as getStoredMusicBroadcastEnabled, but its own switch — a DM might want players to hear synced music/ambiance but trigger combat stingers only for themselves (or vice versa). */
const SFX_BOARD_BROADCAST_KEY = 'gb-sfx-board-broadcast-enabled'

export function getStoredSfxBoardBroadcastEnabled(): boolean {
  try {
    return localStorage.getItem(SFX_BOARD_BROADCAST_KEY) !== 'false'
  } catch {
    return true
  }
}

export function setSfxBoardBroadcastEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SFX_BOARD_BROADCAST_KEY, String(enabled))
  } catch {
    /* best-effort */
  }
}

/**
 * Your own volume for each kind of sound, on top of everything else: music and ambiance (on top of the level the DM
 * sets and shares), and sound effects (the sound board, creature and spell sounds). The app's own little UI sounds
 * have their own volume above (gb-sfx-volume). Per device; 1 is full.
 */
export type MixChannel = 'music' | 'sfx'
const MIX_KEYS: Record<MixChannel, string> = { music: 'gb-mix-music', sfx: 'gb-mix-sfx' }
const mixListeners = new Set<(channel: MixChannel) => void>()

export function getMix(channel: MixChannel): number {
  try {
    const raw = localStorage.getItem(MIX_KEYS[channel])
    const parsed = raw === null ? 1 : Number(raw)
    return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 1
  } catch {
    return 1
  }
}

export function setMix(channel: MixChannel, volume: number): void {
  try {
    localStorage.setItem(MIX_KEYS[channel], String(Math.min(1, Math.max(0, volume))))
  } catch {
    /* best-effort */
  }
  mixListeners.forEach((l) => l(channel))
}

/** Calls `listener` whenever one of the volumes above changes, so what's already playing follows the slider. */
export function onMixChange(listener: (channel: MixChannel) => void): () => void {
  mixListeners.add(listener)
  return () => mixListeners.delete(listener)
}

/** The interface's own ticks and pops (clicks, menus, boxes opening) — on by default, under the UI sounds switch. */
const UI_CLICKS_KEY = 'gb-ui-clicks'

export function getStoredUiClicksEnabled(): boolean {
  try {
    return localStorage.getItem(UI_CLICKS_KEY) !== 'false'
  } catch {
    return true
  }
}

export function setUiClicksEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(UI_CLICKS_KEY, String(enabled))
  } catch {
    /* best-effort */
  }
}
