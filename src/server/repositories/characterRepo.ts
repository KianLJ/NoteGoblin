import type { Database as DatabaseType } from 'better-sqlite3'
import { v4 as uuid } from 'uuid'
import { emptyCharacterSheet, type CharacterSheetData } from '@shared/dnd5e'
import { normalizeWithOwnPacks } from '@shared/content/sheet'
import { srdPack } from '@shared/content/srd'
import type { ContentPack } from '@shared/content/schema'

export interface CharacterRow {
  id: string
  owner_identity_id: string
  campaign_id: string | null
  known_host_id: string | null
  name: string
  sheet_json: string
  created_at: string
  updated_at: string
}

/**
 * Characters live in the LOCAL database, owned by the local identity, not
 * any host — they're campaign-independent by design (see plan: players
 * often have a character idea before a campaign to put it in). sheet_json
 * holds the full 5e sheet (see shared/dnd5e.ts for the shape).
 */
export class CharacterRepo {
  /** `packs` supplies every content pack this machine knows (SRD, library, campaigns) so normalizeSheet can resolve ids into homebrew too. */
  constructor(
    private db: DatabaseType,
    private packs?: () => ContentPack[]
  ) {}

  listByOwner(ownerIdentityId: string): CharacterRow[] {
    return this.db
      .prepare('SELECT * FROM characters WHERE owner_identity_id = ? ORDER BY updated_at DESC')
      .all(ownerIdentityId) as CharacterRow[]
  }

  findById(id: string): CharacterRow | undefined {
    return this.db.prepare('SELECT * FROM characters WHERE id = ?').get(id) as
      | CharacterRow
      | undefined
  }

  create(ownerIdentityId: string, name: string, sheet: CharacterSheetData): CharacterRow {
    const id = uuid()
    this.db
      .prepare(
        'INSERT INTO characters (id, owner_identity_id, name, sheet_json) VALUES (?, ?, ?, ?)'
      )
      .run(id, ownerIdentityId, name, JSON.stringify(normalizeWithOwnPacks(sheet, this.packs?.() ?? [srdPack()])))
    return this.findById(id)!
  }

  update(
    id: string,
    ownerIdentityId: string,
    input: Partial<CharacterSheetData> & { name?: string }
  ): CharacterRow | undefined {
    const existing = this.findById(id)
    if (!existing || existing.owner_identity_id !== ownerIdentityId) return undefined

    const { name: patchName, ...sheetPatch } = input
    const name = patchName ?? existing.name
    const currentSheet = { ...emptyCharacterSheet(), ...JSON.parse(existing.sheet_json || '{}') }
    // Normalized after the patch is merged, so a class/species/background renamed by this patch gets its id
    // re-resolved — this is where a pre-engine sheet is actually upgraded to format v2 on disk (see migrate.ts).
    // Each character is normalized against its own packs (an older sheet gets its pack list filled in here).
    const sheet: CharacterSheetData = normalizeWithOwnPacks({ ...currentSheet, ...sheetPatch }, this.packs?.() ?? [srdPack()])

    this.db
      .prepare(
        "UPDATE characters SET name = ?, sheet_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"
      )
      .run(name, JSON.stringify(sheet), id)
    return this.findById(id)
  }

  /** Saves a sheet from your account at its own id and times (one made or changed on another device). Never takes over someone else's character with the same id. */
  saveFromCloud(
    id: string,
    ownerIdentityId: string,
    input: { name: string; sheet: CharacterSheetData; createdAt: string; updatedAt: string }
  ): void {
    const sheet = normalizeWithOwnPacks({ ...emptyCharacterSheet(), ...input.sheet }, this.packs?.() ?? [srdPack()])
    this.db
      .prepare(
        `INSERT INTO characters (id, owner_identity_id, name, sheet_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, sheet_json = excluded.sheet_json, updated_at = excluded.updated_at
         WHERE characters.owner_identity_id = excluded.owner_identity_id`
      )
      .run(id, ownerIdentityId, input.name, JSON.stringify(sheet), input.createdAt, input.updatedAt)
  }

  remove(id: string, ownerIdentityId: string): boolean {
    const existing = this.findById(id)
    if (!existing || existing.owner_identity_id !== ownerIdentityId) return false
    this.db.prepare('DELETE FROM characters WHERE id = ?').run(id)
    return true
  }
}
