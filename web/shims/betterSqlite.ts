// The web app's stand-in for `better-sqlite3`: the same synchronous API the desktop's repositories call
// (prepare/run/get/all, exec, pragma, transaction), on SQLite compiled to WebAssembly (sql.js). Each database file
// lives in this browser's IndexedDB, loaded once before the app starts (loadDatabases) and saved shortly after
// every change.
import initSqlJs, { type Database as SqlDatabase, type SqlJsStatic, type SqlValue } from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'

const DB_NAME = 'notegoblin-web'
const STORE = 'databases'

let SQL: SqlJsStatic | null = null
const stored = new Map<string, Uint8Array>()

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** Before anything opens a database: SQLite itself, then every database this browser has saved. */
export async function loadDatabases(): Promise<void> {
  SQL = await initSqlJs({ locateFile: () => wasmUrl })
  const db = await idb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const cursor = tx.objectStore(STORE).openCursor()
    cursor.onsuccess = () => {
      const c = cursor.result
      if (!c) return resolve()
      stored.set(String(c.key), c.value as Uint8Array)
      c.continue()
    }
    cursor.onerror = () => reject(cursor.error)
  })
  db.close()
}

async function save(path: string, bytes: Uint8Array): Promise<void> {
  const db = await idb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(bytes, path)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
}

type Params = unknown[]
const bindable = (v: unknown): SqlValue => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : (v as SqlValue))
/** better-sqlite3 takes values spread, as one array, or as one object of named values. */
function readParams(args: Params): SqlValue[] | Record<string, SqlValue> {
  if (args.length === 1 && Array.isArray(args[0])) return (args[0] as unknown[]).map(bindable)
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !(args[0] instanceof Uint8Array)) {
    const named: Record<string, SqlValue> = {}
    for (const [k, v] of Object.entries(args[0] as Record<string, unknown>)) {
      named[`@${k}`] = bindable(v)
      named[`:${k}`] = bindable(v)
      named[`$${k}`] = bindable(v)
    }
    return named
  }
  return args.map(bindable)
}

class Statement {
  private asArrays = false
  constructor(
    private readonly owner: Database,
    private readonly sql: string
  ) {}

  raw(on = true): this {
    this.asArrays = on
    return this
  }

  // A fresh sql.js statement per call: sql.js frees every open statement when it saves the file.
  private rows(args: Params, first: boolean): unknown[] {
    const stmt = this.owner.db.prepare(this.sql)
    try {
      stmt.bind(readParams(args))
      const out: unknown[] = []
      while (stmt.step()) {
        out.push(this.asArrays ? stmt.get() : stmt.getAsObject())
        if (first) break
      }
      return out
    } finally {
      stmt.free()
    }
  }

  run(...args: Params): { changes: number; lastInsertRowid: number } {
    this.owner.db.run(this.sql, readParams(args))
    this.owner.changed()
    return { changes: this.owner.db.getRowsModified(), lastInsertRowid: 0 }
  }

  get(...args: Params): unknown {
    return this.rows(args, true)[0]
  }

  all(...args: Params): unknown[] {
    return this.rows(args, false)
  }
}

let savepoints = 0

export default class Database {
  readonly db: SqlDatabase
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly path: string) {
    if (!SQL) throw new Error('The web app opened a database before loading SQLite.')
    const bytes = stored.get(path)
    this.db = bytes ? new SQL.Database(bytes) : new SQL.Database()
    addEventListener('pagehide', () => this.flush())
  }

  /** Saved half a second after the last change, so a burst of writes is one save. */
  changed(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), 500)
  }

  private flush(): void {
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = null
    const fk = this.pragma('foreign_keys', { simple: true })
    const bytes = this.db.export()
    this.db.run(`PRAGMA foreign_keys = ${fk ? 'ON' : 'OFF'}`)
    stored.set(this.path, bytes)
    void save(this.path, bytes).catch((err) => console.error('[web] couldn’t save the campaign database', err))
  }

  prepare(sql: string): Statement {
    return new Statement(this, sql)
  }

  exec(sql: string): this {
    this.db.exec(sql)
    this.changed()
    return this
  }

  pragma(source: string, opts?: { simple?: boolean }): unknown {
    const result = this.db.exec(`PRAGMA ${source}`)
    if (source.includes('=')) return []
    const first = result[0]
    if (!first) return opts?.simple ? undefined : []
    if (opts?.simple) return first.values[0]?.[0]
    return first.values.map((row) => Object.fromEntries(first.columns.map((c, i) => [c, row[i]])))
  }

  /** As better-sqlite3's: the returned function runs `fn` all-or-nothing (a savepoint, so they nest). */
  transaction<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
    return (...args: A): R => {
      const name = `ng_tx_${++savepoints}`
      this.db.run(`SAVEPOINT ${name}`)
      try {
        const result = fn(...args)
        this.db.run(`RELEASE ${name}`)
        this.changed()
        return result
      } catch (err) {
        this.db.run(`ROLLBACK TO ${name}`)
        this.db.run(`RELEASE ${name}`)
        throw err
      }
    }
  }

  close(): void {
    this.flush()
    this.db.close()
  }
}
