import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  AppApi,
  AudioLibraryMeta,
  CampaignChangeEvent,
  ForceRollRequest,
  Handout,
  QuestReward,
  InitiativeUpdate,
  MessageUpdate,
  PlayerCharacterUpdate,
  PlayerInitiativeUpdate,
  PresenceUpdate,
  SceneChangedUpdate,
  UpdateStatus
} from '../../shared/ipc'
import type { DiceRollLogEntry } from '../../shared/dice'
import type { RelayMessage } from '../../shared/relay'
import type { SheetFromFight } from '../../shared/encounter'

const api: AppApi = {
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  updates: {
    getStatus: () => ipcRenderer.invoke('updates:get-status'),
    check: () => ipcRenderer.invoke('updates:check'),
    install: () => ipcRenderer.invoke('updates:install'),
    onStatus: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, status: UpdateStatus): void => callback(status)
      ipcRenderer.on('updates:status', listener)
      return () => ipcRenderer.removeListener('updates:status', listener)
    }
  },
  identity: {
    hasAny: () => ipcRenderer.invoke('identity:has-any'),
    create: (displayName, password) => ipcRenderer.invoke('identity:create', displayName, password),
    login: (displayName, password) => ipcRenderer.invoke('identity:login', displayName, password),
    getCurrent: () => ipcRenderer.invoke('identity:get-current'),
    updateDisplayName: (newDisplayName) => ipcRenderer.invoke('identity:update-display-name', newDisplayName),
    changePassword: (currentPassword, newPassword) =>
      ipcRenderer.invoke('identity:change-password', currentPassword, newPassword),
    hasRemembered: () => ipcRenderer.invoke('identity:has-remembered'),
    autoLogin: () => ipcRenderer.invoke('identity:auto-login'),
    remember: (remember) => ipcRenderer.invoke('identity:remember', remember),
    list: () => ipcRenderer.invoke('identity:list'),
    switch: (id, password, remember) => ipcRenderer.invoke('identity:switch', id, password, remember),
    forgetSaved: (id) => ipcRenderer.invoke('identity:forget-saved', id),
    signOut: () => ipcRenderer.invoke('identity:sign-out'),
    pullPrefs: () => ipcRenderer.invoke('identity:pull-prefs'),
    pushPrefs: (prefs) => ipcRenderer.invoke('identity:push-prefs', prefs),
    onPrefsChecked: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, prefs: unknown): void => callback(prefs)
      ipcRenderer.on('relay:prefs-checked', listener)
      return () => ipcRenderer.removeListener('relay:prefs-checked', listener)
    }
  },
  sessions: {
    start: () => ipcRenderer.invoke('sessions:start'),
    stop: () => ipcRenderer.invoke('sessions:stop'),
    status: () => ipcRenderer.invoke('sessions:status'),
    invite: (friendUserId) => ipcRenderer.invoke('sessions:invite', friendUserId),
    kick: (userId) => ipcRenderer.invoke('sessions:kick', userId),
    join: (sessionId) => ipcRenderer.invoke('sessions:join', sessionId),
    leave: () => ipcRenderer.invoke('sessions:leave'),
    setViewRole: (role) => ipcRenderer.invoke('sessions:set-view-role', role),
    onDisconnected: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: { reason: 'dm-left' | 'connection-lost' }): void =>
        callback(payload.reason)
      ipcRenderer.on('session:disconnected', listener)
      return () => ipcRenderer.removeListener('session:disconnected', listener)
    },
    onStatus: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, status: 'reconnecting' | 'dm-away' | 'connected'): void => callback(status)
      ipcRenderer.on('session:status', listener)
      return () => ipcRenderer.removeListener('session:status', listener)
    }
  },
  campaigns: {
    list: (sessionId) => ipcRenderer.invoke('campaigns:list', sessionId),
    players: (campaignId, sessionId) => ipcRenderer.invoke('campaigns:players', campaignId, sessionId),
    create: (name, sessionId) => ipcRenderer.invoke('campaigns:create', name, sessionId),
    rename: (campaignId, name) => ipcRenderer.invoke('campaigns:rename', campaignId, name),
    delete: (campaignId) => ipcRenderer.invoke('campaigns:delete', campaignId),
    join: (campaignId, sessionId) => ipcRenderer.invoke('campaigns:join', campaignId, sessionId),
    getActive: (sessionId) => ipcRenderer.invoke('campaigns:get-active', sessionId),
    setActive: (campaignId, sessionId) => ipcRenderer.invoke('campaigns:set-active', campaignId, sessionId),
    joinActive: (sessionId) => ipcRenderer.invoke('campaigns:join-active', sessionId),
    onChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, update: CampaignChangeEvent): void => callback(update)
      ipcRenderer.on('ws:campaign-changed', listener)
      return () => ipcRenderer.removeListener('ws:campaign-changed', listener)
    },
    onActiveChanged: (callback) => {
      const listener = (): void => callback()
      ipcRenderer.on('ws:active-campaign-changed', listener)
      return () => ipcRenderer.removeListener('ws:active-campaign-changed', listener)
    },
    onSynced: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, campaignId: string): void => callback(campaignId)
      ipcRenderer.on('campaign:synced', listener)
      return () => ipcRenderer.removeListener('campaign:synced', listener)
    },
    onRemoved: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, campaignId: string): void => callback(campaignId)
      ipcRenderer.on('campaign:removed', listener)
      return () => ipcRenderer.removeListener('campaign:removed', listener)
    }
  },
  notes: {
    list: (campaignId, sessionId) => ipcRenderer.invoke('notes:list', campaignId, sessionId),
    create: (campaignId, input, sessionId) =>
      ipcRenderer.invoke('notes:create', campaignId, input, sessionId),
    update: (campaignId, noteId, input, sessionId) =>
      ipcRenderer.invoke('notes:update', campaignId, noteId, input, sessionId),
    remove: (campaignId, noteId, sessionId) =>
      ipcRenderer.invoke('notes:remove', campaignId, noteId, sessionId)
  },
  battleMap: {
    get: (campaignId) => ipcRenderer.invoke('battleMap:get', campaignId),
    save: (campaignId, map) => ipcRenderer.invoke('battleMap:save', campaignId, map),
    broadcast: (map, encounter) => ipcRenderer.invoke('battleMap:broadcast', map, encounter),
    storeImages: (images) => ipcRenderer.invoke('battleMap:store-images', images),
    onPlayerMove: (callback) => {
      const listener = (_e: Electron.IpcRendererEvent, move: { combatantId: string; x: number; y: number }): void => callback(move)
      ipcRenderer.on('ws:battle-map-player-move', listener)
      return () => ipcRenderer.removeListener('ws:battle-map-player-move', listener)
    },
    fetch: (sessionId) => ipcRenderer.invoke('battleMap:fetch', sessionId),
    fetchImage: (sessionId, imageId) => ipcRenderer.invoke('battleMap:fetch-image', sessionId, imageId),
    moveToken: (sessionId, combatantId, x, y) => ipcRenderer.invoke('battleMap:move-token', sessionId, combatantId, x, y),
    drag: (combatantId, x, y) => ipcRenderer.invoke('battleMap:drag', combatantId, x, y),
    faceToken: (sessionId, combatantId, facing) => ipcRenderer.invoke('battleMap:face-token', sessionId, combatantId, facing),
    onPlayerFace: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, face: { combatantId: string; facing: number }): void => callback(face)
      ipcRenderer.on('ws:battle-map-player-face', listener)
      return () => ipcRenderer.removeListener('ws:battle-map-player-face', listener)
    },
    dragToken: (sessionId, combatantId, x, y) => ipcRenderer.invoke('battleMap:drag-token', sessionId, combatantId, x, y),
    mark: (mark) => ipcRenderer.invoke('battleMap:mark', mark),
    markAsPlayer: (sessionId, mark) => ipcRenderer.invoke('battleMap:mark-player', sessionId, mark),
    onMark: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, m: { sessionId: string | null; mark: unknown }): void => callback(m)
      ipcRenderer.on('ws:battle-map-mark', listener)
      return () => ipcRenderer.removeListener('ws:battle-map-mark', listener)
    },
    onDrag: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, drag: { sessionId: string | null; combatantId: string; x: number | null; y: number | null }): void => callback(drag)
      ipcRenderer.on('ws:battle-map-drag', listener)
      return () => ipcRenderer.removeListener('ws:battle-map-drag', listener)
    },
    onUpdate: (callback) => {
      const listener = (_e: Electron.IpcRendererEvent, update: Parameters<typeof callback>[0]): void => callback(update)
      ipcRenderer.on('ws:battle-map', listener)
      return () => ipcRenderer.removeListener('ws:battle-map', listener)
    },
    onImage: (callback) => {
      const listener = (_e: Electron.IpcRendererEvent, image: { imageId: string; image: string }): void => callback(image)
      ipcRenderer.on('ws:battle-map-image', listener)
      return () => ipcRenderer.removeListener('ws:battle-map-image', listener)
    }
  },
  worldMap: {
    get: (campaignId, sessionId) => ipcRenderer.invoke('worldMap:get', campaignId, sessionId),
    save: (campaignId, doc) => ipcRenderer.invoke('worldMap:save', campaignId, doc),
    setImage: (campaignId, mapId, image, forPlayers) => ipcRenderer.invoke('worldMap:set-image', campaignId, mapId, image, forPlayers),
    image: (campaignId, mapId, sessionId) => ipcRenderer.invoke('worldMap:image', campaignId, mapId, sessionId),
    onImage: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: { campaignId: string; mapId: string; imageId: string; image: string }): void => callback(payload)
      ipcRenderer.on('ws:world-map-image', listener)
      return () => ipcRenderer.removeListener('ws:world-map-image', listener)
    }
  },
  reputation: {
    get: (campaignId, sessionId) => ipcRenderer.invoke('reputation:get', campaignId, sessionId),
    save: (campaignId, doc) => ipcRenderer.invoke('reputation:save', campaignId, doc)
  },
  boards: {
    get: (campaignId, sessionId) => ipcRenderer.invoke('boards:get', campaignId, sessionId),
    change: (campaignId, change, sessionId) => ipcRenderer.invoke('boards:change', campaignId, change, sessionId),
    presence: (campaignId, presence, sessionId) => ipcRenderer.invoke('boards:presence', campaignId, presence, sessionId),
    onChange: (callback) => {
      const listener = (_e: Electron.IpcRendererEvent, m: Parameters<typeof callback>[0]): void => callback(m)
      ipcRenderer.on('ws:board-change', listener)
      return () => ipcRenderer.removeListener('ws:board-change', listener)
    },
    onPresence: (callback) => {
      const listener = (_e: Electron.IpcRendererEvent, m: Parameters<typeof callback>[0]): void => callback(m)
      ipcRenderer.on('ws:board-presence', listener)
      return () => ipcRenderer.removeListener('ws:board-presence', listener)
    }
  },
  sessionLogs: {
    get: (campaignId, sessionId) => ipcRenderer.invoke('sessionLogs:get', campaignId, sessionId)
  },
  stash: {
    get: (campaignId, sessionId) => ipcRenderer.invoke('stash:get', campaignId, sessionId),
    change: (campaignId, change, sessionId) => ipcRenderer.invoke('stash:change', campaignId, change, sessionId)
  },
  quests: {
    get: (campaignId, sessionId) => ipcRenderer.invoke('quests:get', campaignId, sessionId),
    save: (campaignId, quests) => ipcRenderer.invoke('quests:save', campaignId, quests),
    award: (campaignId, questId) => ipcRenderer.invoke('quests:award', campaignId, questId),
    onReward: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, reward: QuestReward): void => callback(reward)
      ipcRenderer.on('ws:quest-reward', listener)
      return () => ipcRenderer.removeListener('ws:quest-reward', listener)
    }
  },
  vehicles: {
    get: (campaignId, sessionId) => ipcRenderer.invoke('vehicles:get', campaignId, sessionId),
    save: (campaignId, vehicles) => ipcRenderer.invoke('vehicles:save', campaignId, vehicles)
  },
  calendar: {
    get: (campaignId, sessionId) => ipcRenderer.invoke('calendar:get', campaignId, sessionId),
    eventNote: (campaignId, eventId, sessionId) => ipcRenderer.invoke('calendar:event-note', campaignId, eventId, sessionId),
    save: (campaignId, config, sessionId) => ipcRenderer.invoke('calendar:save', campaignId, config, sessionId),
    remove: (campaignId, sessionId) => ipcRenderer.invoke('calendar:remove', campaignId, sessionId)
  },
  sessionDecks: {
    list: (campaignId, sessionId) => ipcRenderer.invoke('sessionDecks:list', campaignId, sessionId),
    create: (campaignId, title, sessionId) => ipcRenderer.invoke('sessionDecks:create', campaignId, title, sessionId),
    update: (campaignId, deckId, input, sessionId) =>
      ipcRenderer.invoke('sessionDecks:update', campaignId, deckId, input, sessionId),
    remove: (campaignId, deckId, sessionId) => ipcRenderer.invoke('sessionDecks:remove', campaignId, deckId, sessionId),
    addScene: (campaignId, deckId, title, sessionId) => ipcRenderer.invoke('sessionDecks:addScene', campaignId, deckId, title, sessionId),
    removeScene: (campaignId, deckId, noteId, sessionId) =>
      ipcRenderer.invoke('sessionDecks:removeScene', campaignId, deckId, noteId, sessionId),
    getLive: (campaignId, sessionId) => ipcRenderer.invoke('sessionDecks:getLive', campaignId, sessionId),
    present: (campaignId, deckId) => ipcRenderer.invoke('sessionDecks:present', campaignId, deckId),
    setScene: (sceneIndex, campaignId, deckId) => ipcRenderer.invoke('sessionDecks:setScene', sceneIndex, campaignId, deckId),
    stopPresenting: () => ipcRenderer.invoke('sessionDecks:stopPresenting'),
    onSceneChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, update: SceneChangedUpdate): void => callback(update)
      ipcRenderer.on('ws:scene-changed', listener)
      return () => ipcRenderer.removeListener('ws:scene-changed', listener)
    }
  },
  folders: {
    list: (campaignId, sessionId) => ipcRenderer.invoke('folders:list', campaignId, sessionId),
    create: (campaignId, input, sessionId) =>
      ipcRenderer.invoke('folders:create', campaignId, input, sessionId),
    update: (campaignId, folderId, input, sessionId) =>
      ipcRenderer.invoke('folders:update', campaignId, folderId, input, sessionId),
    remove: (campaignId, folderId, sessionId) =>
      ipcRenderer.invoke('folders:remove', campaignId, folderId, sessionId)
  },
  messages: {
    list: (campaignId, sessionId) => ipcRenderer.invoke('messages:list', campaignId, sessionId),
    send: (campaignId, input, sessionId) => ipcRenderer.invoke('messages:send', campaignId, input, sessionId),
    onMessage: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, update: MessageUpdate): void => callback(update.message)
      ipcRenderer.on('ws:message', listener)
      return () => ipcRenderer.removeListener('ws:message', listener)
    }
  },
  snapshots: {
    list: () => ipcRenderer.invoke('snapshots:list'),
    get: (campaignId) => ipcRenderer.invoke('snapshots:get', campaignId),
    save: (campaign, notes, folders, sessionDecks, packs) => ipcRenderer.invoke('snapshots:save', campaign, notes, folders, sessionDecks, packs),
    remove: (campaignId) => ipcRenderer.invoke('snapshots:remove', campaignId)
  },
  packs: {
    list: () => ipcRenderer.invoke('packs:list'),
    import: () => ipcRenderer.invoke('packs:import'),
    exportPack: (packId) => ipcRenderer.invoke('packs:export', packId),
    remove: (packId) => ipcRenderer.invoke('packs:remove', packId),
    save: (pack, previousId) => ipcRenderer.invoke('packs:save', pack, previousId),
    onChanged: (callback) => {
      const listener = (): void => callback()
      ipcRenderer.on('packs:changed', listener)
      return () => ipcRenderer.removeListener('packs:changed', listener)
    }
  },
  campaignPacks: {
    list: (campaignId, sessionId) => ipcRenderer.invoke('campaignPacks:list', campaignId, sessionId),
    enable: (campaignId, packId) => ipcRenderer.invoke('campaignPacks:enable', campaignId, packId),
    disable: (campaignId, packId) => ipcRenderer.invoke('campaignPacks:disable', campaignId, packId),
    move: (campaignId, packId, delta) => ipcRenderer.invoke('campaignPacks:move', campaignId, packId, delta)
  },
  characters: {
    list: () => ipcRenderer.invoke('characters:list'),
    create: (name, sheet) => ipcRenderer.invoke('characters:create', name, sheet),
    update: (id, input) => ipcRenderer.invoke('characters:update', id, input),
    remove: (id) => ipcRenderer.invoke('characters:remove', id),
    syncSelected: (sessionId, character) => ipcRenderer.invoke('characters:sync-selected', sessionId, character),
    pushCloud: (character) => ipcRenderer.invoke('characters:push-cloud', character),
    getPlayerCharacter: (userId) => ipcRenderer.invoke('characters:get-player-character', userId),
    onPlayerCharacterChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, update: PlayerCharacterUpdate): void => callback(update)
      ipcRenderer.on('ws:player-character', listener)
      return () => ipcRenderer.removeListener('ws:player-character', listener)
    },
    setPlayerHp: (userId, hp) => ipcRenderer.invoke('characters:set-player-hp', userId, hp),
    onHpFromDm: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, hp: SheetFromFight): void => callback(hp)
      ipcRenderer.on('ws:character-hp', listener)
      return () => ipcRenderer.removeListener('ws:character-hp', listener)
    }
  },
  presence: {
    subscribe: (sessionId, campaignId) => ipcRenderer.invoke('presence:subscribe', sessionId, campaignId),
    selectCharacter: (sessionId, characterName) =>
      ipcRenderer.invoke('presence:select-character', sessionId, characterName),
    onUpdate: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, update: PresenceUpdate): void => callback(update)
      ipcRenderer.on('ws:presence', listener)
      return () => ipcRenderer.removeListener('ws:presence', listener)
    }
  },
  initiative: {
    broadcast: (state) => ipcRenderer.invoke('initiative:broadcast', state),
    onUpdate: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, update: InitiativeUpdate): void => callback(update)
      ipcRenderer.on('ws:initiative', listener)
      return () => ipcRenderer.removeListener('ws:initiative', listener)
    },
    setMine: (initiative) => ipcRenderer.invoke('initiative:set-mine', initiative),
    get: () => ipcRenderer.invoke('initiative:get'),
    onPlayerSet: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, update: PlayerInitiativeUpdate): void => callback(update)
      ipcRenderer.on('ws:player-initiative', listener)
      return () => ipcRenderer.removeListener('ws:player-initiative', listener)
    }
  },
  dice: {
    broadcast: (sessionId, roll) => ipcRenderer.invoke('dice:broadcast', sessionId, roll),
    onRoll: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, roll: DiceRollLogEntry): void => callback(roll)
      ipcRenderer.on('ws:dice-roll', listener)
      return () => ipcRenderer.removeListener('ws:dice-roll', listener)
    },
    forceRoll: (sessionId, targetUserId, request) => ipcRenderer.invoke('dice:force-roll', sessionId, targetUserId, request),
    onForceRoll: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, request: ForceRollRequest): void => callback(request)
      ipcRenderer.on('ws:force-roll', listener)
      return () => ipcRenderer.removeListener('ws:force-roll', listener)
    }
  },
  props: {
    list: (campaignId) => ipcRenderer.invoke('props:list', campaignId),
    read: (campaignId, path) => ipcRenderer.invoke('props:read', campaignId, path),
    add: (campaignId, folder, items) => ipcRenderer.invoke('props:add', campaignId, folder, items),
    rename: (campaignId, path, name) => ipcRenderer.invoke('props:rename', campaignId, path, name),
    move: (campaignId, paths, folder) => ipcRenderer.invoke('props:move', campaignId, paths, folder),
    trash: (campaignId, paths) => ipcRenderer.invoke('props:trash', campaignId, paths),
    createFolder: (campaignId, parent, name) => ipcRenderer.invoke('props:create-folder', campaignId, parent, name),
    renameFolder: (campaignId, folder, name) => ipcRenderer.invoke('props:rename-folder', campaignId, folder, name)
  },
  music: {
    broadcast: (trackId, fadeMs) => ipcRenderer.invoke('music:broadcast', trackId, fadeMs),
    onChange: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        update: { trackId: string | null; fadeMs: number; customTrack?: { title: string; mimeType: string; dataBase64: string } }
      ): void => callback(update)
      ipcRenderer.on('ws:music-changed', listener)
      return () => ipcRenderer.removeListener('ws:music-changed', listener)
    },
    broadcastVolume: (volume) => ipcRenderer.invoke('music:broadcast-volume', volume),
    onVolumeChange: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, volume: number): void => callback(volume)
      ipcRenderer.on('ws:music-volume-changed', listener)
      return () => ipcRenderer.removeListener('ws:music-volume-changed', listener)
    },
    listCustom: () => ipcRenderer.invoke('music:list-custom'),
    addCustomTrack: (groupId) => ipcRenderer.invoke('music:add-custom-track', groupId),
    addCustomFiles: (groupId, files) => ipcRenderer.invoke('music:add-custom-files', groupId, files.map((f) => webUtils.getPathForFile(f))),
    removeCustomTrack: (groupId, trackId) => ipcRenderer.invoke('music:remove-custom-track', groupId, trackId),
    renameCustomTrack: (groupId, trackId, title) => ipcRenderer.invoke('music:rename-custom-track', groupId, trackId, title),
    setLibraryMeta: (meta, initial) => ipcRenderer.invoke('music:library-meta', meta, initial),
    onLibraryMeta: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, meta: AudioLibraryMeta): void => callback(meta)
      ipcRenderer.on('music:library-meta', listener)
      return () => ipcRenderer.removeListener('music:library-meta', listener)
    },
    onCustomChanged: (callback) => {
      const listener = (): void => callback()
      ipcRenderer.on('music:custom-changed', listener)
      return () => ipcRenderer.removeListener('music:custom-changed', listener)
    }
  },
  ambient: {
    broadcast: (groupId, layerId, level, fadeMs) => ipcRenderer.invoke('ambient:broadcast', groupId, layerId, level, fadeMs),
    onChange: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        update: { groupId: string; layerId: string; level: number; fadeMs: number }
      ): void => callback(update)
      ipcRenderer.on('ws:ambient-level-changed', listener)
      return () => ipcRenderer.removeListener('ws:ambient-level-changed', listener)
    }
  },
  library: {
    downloaded: () => ipcRenderer.invoke('library:downloaded'),
    download: (paths) => ipcRenderer.invoke('library:download', paths),
    remove: (paths) => ipcRenderer.invoke('library:remove', paths),
    onProgress: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, progress: { done: number; total: number; path: string }): void => callback(progress)
      ipcRenderer.on('library:progress', listener)
      return () => ipcRenderer.removeListener('library:progress', listener)
    }
  },
  browser: {
    onZoom: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, pageId: number, step: 'in' | 'out' | 'reset'): void => callback(pageId, step)
      ipcRenderer.on('browser:zoom', listener)
      return () => ipcRenderer.removeListener('browser:zoom', listener)
    },
    onOpenTab: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, pageId: number, url: string): void => callback(pageId, url)
      ipcRenderer.on('browser:open-tab', listener)
      return () => ipcRenderer.removeListener('browser:open-tab', listener)
    }
  },
  handouts: {
    show: (handout, only) => ipcRenderer.invoke('handouts:show', handout, only),
    onShow: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, handout: Handout): void => callback(handout)
      ipcRenderer.on('ws:handout', listener)
      return () => ipcRenderer.removeListener('ws:handout', listener)
    }
  },
  sfxBoard: {
    broadcast: (sfxId) => ipcRenderer.invoke('sfx-board:broadcast', sfxId),
    onPlay: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, sfxId: string, custom?: { title: string; mimeType: string; dataBase64: string }): void => callback(sfxId, custom)
      ipcRenderer.on('ws:sfx-played', listener)
      return () => ipcRenderer.removeListener('ws:sfx-played', listener)
    }
  },
  sfxEntity: {
    listCustom: () => ipcRenderer.invoke('sfx-entity:list-custom'),
    setCustom: (entityKey) => ipcRenderer.invoke('sfx-entity:set-custom', entityKey),
    removeCustom: (entityKey) => ipcRenderer.invoke('sfx-entity:remove-custom', entityKey)
  },
  discord: {
    setActivity: (details) => ipcRenderer.invoke('discord:set-activity', details)
  },
  relay: {
    status: () => ipcRenderer.invoke('relay:status'),
    myUserId: () => ipcRenderer.invoke('relay:my-user-id'),
    getAvatar: () => ipcRenderer.invoke('relay:avatar:get'),
    setAvatar: (avatar: string | null) => ipcRenderer.invoke('relay:avatar:set', avatar),
    friends: {
      list: () => ipcRenderer.invoke('relay:friends:list'),
      listRequests: () => ipcRenderer.invoke('relay:friends:list-requests'),
      sendRequest: (username) => ipcRenderer.invoke('relay:friends:send-request', username),
      accept: (userId) => ipcRenderer.invoke('relay:friends:accept', userId),
      decline: (userId) => ipcRenderer.invoke('relay:friends:decline', userId),
      remove: (userId) => ipcRenderer.invoke('relay:friends:remove', userId)
    },
    onFriendsChanged: (callback) => {
      const listener = (): void => callback()
      ipcRenderer.on('relay:friends-changed', listener)
      return () => ipcRenderer.removeListener('relay:friends-changed', listener)
    },
    askGoblin: (ask) => ipcRenderer.invoke('relay:goblin:ask', ask),
    onGoblinText: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, id: string, text: string): void => callback(id, text)
      ipcRenderer.on('relay:goblin:text', listener)
      return () => ipcRenderer.removeListener('relay:goblin:text', listener)
    },
    goblinUsage: () => ipcRenderer.invoke('relay:goblin:usage'),
    notifications: {
      list: () => ipcRenderer.invoke('relay:notifications:list'),
      markRead: (id) => ipcRenderer.invoke('relay:notifications:mark-read', id)
    },
    onNotificationsChanged: (callback) => {
      const listener = (): void => callback()
      ipcRenderer.on('relay:notifications-changed', listener)
      return () => ipcRenderer.removeListener('relay:notifications-changed', listener)
    },
    messages: {
      send: (input) => ipcRenderer.invoke('relay:messages:send', input),
      list: (withUserId, kind) => ipcRenderer.invoke('relay:messages:list', withUserId, kind),
      whisperThreads: () => ipcRenderer.invoke('relay:messages:whisper-threads'),
      onMessage: (callback) => {
        const listener = (_event: Electron.IpcRendererEvent, message: RelayMessage): void => callback(message)
        ipcRenderer.on('relay:message', listener)
        return () => ipcRenderer.removeListener('relay:message', listener)
      },
      markRead: (fromUserId, kind) => ipcRenderer.invoke('relay:messages:mark-read', fromUserId, kind)
    },
    planner: {
      get: () => ipcRenderer.invoke('relay:planner:get'),
      setBusy: (busy) => ipcRenderer.invoke('relay:planner:do', 'availability', { busy }),
      save: (plan) => ipcRenderer.invoke('relay:planner:do', 'save', { plan }),
      vote: (planId, proposalId, answer) => ipcRenderer.invoke('relay:planner:do', 'vote', { planId, proposalId, answer }),
      suggest: (planId, start, minutes) => ipcRenderer.invoke('relay:planner:do', 'suggest', { planId, start, minutes }),
      unsuggest: (planId, proposalId) => ipcRenderer.invoke('relay:planner:do', 'unsuggest', { planId, proposalId }),
      book: (planId, proposalId) => ipcRenderer.invoke('relay:planner:do', 'book', { planId, proposalId }),
      remove: (planId) => ipcRenderer.invoke('relay:planner:do', 'delete', { planId })
    },
    onPlannerChanged: (callback) => {
      const listener = (): void => callback()
      ipcRenderer.on('relay:planner-changed', listener)
      return () => ipcRenderer.removeListener('relay:planner-changed', listener)
    },
    admin: {
      listAccounts: () => ipcRenderer.invoke('relay:admin:list-accounts'),
      removeAccount: (userId) => ipcRenderer.invoke('relay:admin:remove-account', userId),
      updateAccount: (userId, input) => ipcRenderer.invoke('relay:admin:update-account', userId, input)
    }
  },
  files: {
    pickImage: (opts) => ipcRenderer.invoke('files:pick-image', opts),
    getVaultPath: () => ipcRenderer.invoke('files:get-vault-path'),
    chooseVaultFolder: () => ipcRenderer.invoke('files:choose-vault-folder')
  },
  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onMaximizedChange: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, maximized: boolean): void => callback(maximized)
      ipcRenderer.on('window:maximized-changed', listener)
      return () => ipcRenderer.removeListener('window:maximized-changed', listener)
    }
  }
}

contextBridge.exposeInMainWorld('goblin', api)
