// The web app's stand-in for the `electron` module, so the desktop's own preload (src/preload/index.ts) runs in a
// browser unchanged: `ipcRenderer.invoke` calls a handler in web/host.ts instead of the main process, and what the
// main process would `webContents.send` arrives through `emit` below.

type Listener = (event: unknown, ...args: unknown[]) => void
type Handler = (...args: unknown[]) => unknown

const handlers = new Map<string, Handler>()
const listeners = new Map<string, Set<Listener>>()
const warned = new Set<string>()

/** Answers one channel, the way an `ipcMain.handle` does on the desktop. */
export function handle(channel: string, handler: Handler): void {
  handlers.set(channel, handler)
}

/** What the main process sends the window, on the desktop: every listener on that channel hears it. */
export function emit(channel: string, ...args: unknown[]): void {
  for (const l of listeners.get(channel) ?? []) l({}, ...args)
}

/** Stands in for the desktop's BrowserWindow where shared main-process code (sessionClient.ts, relaySocket.ts) sends to it. */
export const webWindow = {
  webContents: { send: emit },
  isDestroyed: () => false,
  // The desktop's window controls (registerIpc.ts): a browser tab has none of them.
  on: (): void => undefined,
  focus: () => window.focus(),
  isMaximized: () => false,
  maximize: (): void => undefined,
  unmaximize: (): void => undefined,
  minimize: (): void => undefined,
  close: (): void => undefined
}

export const ipcRenderer = {
  invoke: async (channel: string, ...args: unknown[]): Promise<unknown> => {
    const h = handlers.get(channel)
    if (h) return h(...args)
    if (!warned.has(channel)) {
      warned.add(channel)
      console.warn(`[web] ${channel} isn't available in the web app`)
    }
    // Most calls answer with an ApiResult; the ones that don't treat this as "nothing".
    return { ok: false, error: 'That needs the NoteGoblin desktop app.' }
  },
  on: (channel: string, listener: Listener): void => {
    if (!listeners.has(channel)) listeners.set(channel, new Set())
    listeners.get(channel)!.add(listener)
  },
  removeListener: (channel: string, listener: Listener): void => {
    listeners.get(channel)?.delete(listener)
  }
}

export const contextBridge = {
  exposeInMainWorld: (key: string, api: unknown): void => {
    ;(window as unknown as Record<string, unknown>)[key] = api
  }
}

/** Dropped files have no disk path in a browser. */
export const webUtils = { getPathForFile: (): string => '' }

// --- The main-process side, so the desktop's own campaign and hosting code (src/main/registerIpc.ts,
// sessionHost.ts) runs here too: `ipcMain.handle` answers the same channels as `handle` above.

/** The folder the desktop keeps its databases in; on the web just a name for them (web/shims). */
export const app = {
  getPath: (name: string): string => `/${name}`,
  getVersion: (): string => __APP_VERSION__,
  isPackaged: true,
  on: (): void => undefined,
  whenReady: (): Promise<void> => Promise.resolve()
}

export const ipcMain = {
  handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown): void =>
    handle(channel, (...args) => fn({ sender: webWindow.webContents }, ...args)),
  on: (): void => undefined,
  removeHandler: (channel: string): void => void handlers.delete(channel)
}

/** No native file dialogs: anything that asks for a file on disk is cancelled. */
export const dialog = {
  showOpenDialog: async () => ({ canceled: true, filePaths: [] as string[] }),
  showSaveDialog: async () => ({ canceled: true, filePath: undefined }),
  showMessageBox: async () => ({ response: 0 })
}

export const shell = { openExternal: async (url: string): Promise<void> => void window.open(url, '_blank', 'noopener') }

/** Nothing's remembered on disk in a browser (web/host.ts keeps your sign-in itself). */
export const safeStorage = {
  isEncryptionAvailable: (): boolean => false,
  encryptString: (s: string): string => s,
  decryptString: (s: string): string => s
}

export const net = { fetch: (input: RequestInfo, init?: RequestInit) => fetch(input, init) }
export const protocol = { handle: (): void => undefined, registerSchemesAsPrivileged: (): void => undefined }
export const session = { fromPartition: () => ({}), defaultSession: {} }
export class BrowserWindow {}
