// The web app's stand-in for the desktop's sound-file and content-pack syncing (src/main/audioSync.ts,
// packCloudSync.ts): those copy files between your account and the computer's disk. In the web app your packs
// come straight from the account (web/host.ts) and your own sounds stay on the desktop, so these do nothing.
const nothing = (): void => undefined
export const initAudioSync = nothing
export const noteAudioRemoved = nothing
export const scheduleAudioSync = nothing
export const setLibraryMeta = nothing
export const syncAudioNow = async (): Promise<void> => undefined
export const initPackCloudSync = nothing
export const queueCloudPack = nothing
export const queueCloudPackRemoval = nothing
