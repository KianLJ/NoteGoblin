// The web app's stand-in for `node:fs`: the small JSON files the desktop's main process keeps beside its databases
// (deleted campaigns, settings) go in localStorage. There's no real disk, so anything that needs one (a vault
// folder, your own music, the prop library) finds nothing there and says so the way it does on the desktop.
const PREFIX = 'ng-fs:'
const norm = (p: unknown): string => String(p).replace(/\\/g, '/').replace(/\/+$/, '')
const key = (p: unknown): string => PREFIX + norm(p)

function missing(p: unknown): Error {
  return Object.assign(new Error(`ENOENT: no such file or directory, '${norm(p)}'`), { code: 'ENOENT' })
}

function childrenOf(dir: string): string[] {
  const start = PREFIX + norm(dir) + '/'
  const names = new Set<string>()
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k?.startsWith(start)) names.add(k.slice(start.length).split('/')[0])
  }
  return [...names]
}

const isFile = (p: unknown): boolean => localStorage.getItem(key(p)) !== null
const isDir = (p: unknown): boolean => childrenOf(norm(p)).length > 0

export function existsSync(p: unknown): boolean {
  return isFile(p) || isDir(p)
}

export function readFileSync(p: unknown): string {
  const text = localStorage.getItem(key(p))
  if (text === null) throw missing(p)
  return text
}

export function writeFileSync(p: unknown, data: unknown): void {
  if (typeof data !== 'string') throw new Error('The web app can only keep text files.')
  localStorage.setItem(key(p), data)
}

export function unlinkSync(p: unknown): void {
  localStorage.removeItem(key(p))
}

export function rmSync(p: unknown): void {
  unlinkSync(p)
  for (const child of childrenOf(norm(p))) rmSync(`${norm(p)}/${child}`)
}

export function renameSync(from: unknown, to: unknown): void {
  if (isFile(from)) {
    writeFileSync(to, readFileSync(from))
    unlinkSync(from)
  }
  for (const child of childrenOf(norm(from))) renameSync(`${norm(from)}/${child}`, `${norm(to)}/${child}`)
}

export function copyFileSync(from: unknown, to: unknown): void {
  writeFileSync(to, readFileSync(from))
}

export function cpSync(from: unknown, to: unknown): void {
  if (isFile(from)) copyFileSync(from, to)
  for (const child of childrenOf(norm(from))) cpSync(`${norm(from)}/${child}`, `${norm(to)}/${child}`)
}

export function readdirSync(p: unknown): string[] {
  if (!isDir(p)) throw missing(p)
  return childrenOf(norm(p))
}

export function statSync(p: unknown): { isFile(): boolean; isDirectory(): boolean; size: number; mtimeMs: number } {
  if (!existsSync(p)) throw missing(p)
  const file = isFile(p)
  return { isFile: () => file, isDirectory: () => !file, size: file ? readFileSync(p).length : 0, mtimeMs: 0 }
}

/** Folders exist once something's in them. */
export function mkdirSync(): void {}

export function watch(): { close(): void } {
  return { close: () => undefined }
}

export type FSWatcher = ReturnType<typeof watch>

export const promises = {
  readFile: async (p: unknown) => readFileSync(p),
  writeFile: async (p: unknown, data: unknown) => writeFileSync(p, data),
  unlink: async (p: unknown) => unlinkSync(p),
  rm: async (p: unknown) => rmSync(p),
  mkdir: async () => undefined,
  readdir: async (p: unknown) => readdirSync(p),
  stat: async (p: unknown) => statSync(p)
}

export const { readFile, writeFile, unlink, rm, mkdir, readdir, stat } = promises

export default { existsSync, readFileSync, writeFileSync, unlinkSync, rmSync, renameSync, copyFileSync, cpSync, readdirSync, statSync, mkdirSync, watch, promises }
