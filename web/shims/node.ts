// The web app's stand-ins for the small Node modules the desktop's main process imports: `node:path` (forward
// slashes only), `node:crypto` (the browser's own random ids), `node:url` and `argon2` (local passwords, which
// the web app doesn't keep: your account is your relay account).
const parts = (p: string): string[] => p.replace(/\\/g, '/').split('/')

export const sep = '/'

export function join(...segments: string[]): string {
  const out: string[] = []
  for (const piece of parts(segments.filter(Boolean).join('/'))) {
    if (piece === '..') out.pop()
    else if (piece && piece !== '.') out.push(piece)
  }
  return (segments[0]?.startsWith('/') ? '/' : '') + out.join('/')
}

export const resolve = join
export const normalize = (p: string): string => join(p)

export function basename(p: string, ext?: string): string {
  const name = parts(p).filter(Boolean).pop() ?? ''
  return ext && name.endsWith(ext) ? name.slice(0, -ext.length) : name
}

export function dirname(p: string): string {
  const list = parts(p)
  list.pop()
  return list.join('/') || '/'
}

export function extname(p: string): string {
  const name = basename(p)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot) : ''
}

export function relative(from: string, to: string): string {
  const a = join(from)
  const b = join(to)
  return b.startsWith(a + '/') ? b.slice(a.length + 1) : b
}

export const isAbsolute = (p: string): boolean => p.startsWith('/')

export const randomUUID = (): string => crypto.randomUUID()

export const fileURLToPath = (u: string | URL): string => new URL(String(u)).pathname
export const pathToFileURL = (p: string): URL => new URL(`file://${p}`)

const noPasswords = (): never => {
  throw new Error('That needs the NoteGoblin desktop app.')
}
export const hash = noPasswords
export const verify = noPasswords
export const argon2id = 2

export default { sep, join, resolve, normalize, basename, dirname, extname, relative, isAbsolute, randomUUID, hash, verify, argon2id }
