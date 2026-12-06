// The NoteGoblin web app: the desktop app's own screens in a browser. In order: the web flag
// (src/renderer/src/platform.ts reads it); this browser's saved campaign databases (web/shims/betterSqlite.ts);
// the desktop's own main-process handlers (src/main/registerIpc.ts), so running a campaign and hosting work as
// they do there; the web's own answers on top of those for your account, characters and packs (host.ts); the
// desktop's preload building window.goblin (with `electron` swapped for web/electron.ts); then the app.
import './flag'
import { loadDatabases } from './shims/betterSqlite'
import { webWindow } from './electron'

async function boot(): Promise<void> {
  await loadDatabases()
  const { registerIpcHandlers } = await import('../src/main/registerIpc')
  registerIpcHandlers(webWindow as never)
  await import('./host')
  await import('../src/preload/index')
  await import('./webPush')
  await import('../src/renderer/src/main')
}

/** A second tab would save its own copy of your campaigns over the first one's, so only one tab runs the app. */
function openElsewhere(): void {
  const note = document.createElement('p')
  note.textContent = 'NoteGoblin is already open in another tab. Close that one, then reload this page.'
  note.style.cssText = 'font: 15px system-ui, sans-serif; color: #e8dcc4; text-align: center; margin-top: 40vh; padding: 0 24px'
  document.body.replaceChildren(note)
}

if (navigator.locks) {
  void navigator.locks.request('notegoblin-web-app', { ifAvailable: true }, async (lock) => {
    if (!lock) return openElsewhere()
    await boot()
    // Held for as long as this tab is open.
    await new Promise(() => undefined)
  })
} else {
  void boot()
}
