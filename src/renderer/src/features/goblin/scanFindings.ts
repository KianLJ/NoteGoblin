import type { GoblinProposal } from '@shared/relay'

/** Reading a note scan's reply (GoblinScan.tsx): the findings, checked, and where each one sits in the note. */

export type FindingKind = 'stats' | 'quest' | 'encounter' | 'clash' | 'rules' | 'gap'

/** One thing the goblin noticed in a note: the words it's about, a tip, and maybe a fix or something to make. */
export interface GoblinFinding {
  id: string
  kind: FindingKind
  quote: string
  tip: string
  replacement?: string
  proposal?: GoblinProposal
}

export const KIND_LABEL: Record<FindingKind, string> = {
  stats: 'Needs stats',
  quest: 'Could be a quest',
  encounter: 'A fight to build',
  clash: 'Doesn’t add up',
  rules: 'Rules detail',
  gap: 'Worth a look'
}

const MAX_SCAN_NOTE = 16_000

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** The findings out of a scan's reply, checked: anything malformed is dropped, and a player never gets a fight or a quest to make. */
export function readFindings(proposals: GoblinProposal[] | undefined, role: 'dm' | 'player'): GoblinFinding[] {
  const input = proposals?.find((p) => p.tool === 'report_findings')?.input as { findings?: unknown } | undefined
  const list = Array.isArray(input?.findings) ? input.findings.slice(0, 6) : []
  return list.flatMap((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>
    const quote = str(r.quote, 200)
    const tip = str(r.tip, 300)
    if (!quote || !tip) return []
    const kind: FindingKind = r.kind && Object.hasOwn(KIND_LABEL, r.kind as string) ? (r.kind as FindingKind) : 'gap'
    const replacement = str(r.replacement, 300) || undefined
    let proposal: GoblinProposal | undefined
    if (role === 'dm' && kind === 'quest' && r.quest && typeof r.quest === 'object') proposal = { tool: 'add_quest', input: r.quest }
    if (role === 'dm' && kind === 'encounter' && r.encounter && typeof r.encounter === 'object') proposal = { tool: 'propose_encounter', input: r.encounter }
    return [{ id: `f${i}`, kind: role === 'player' && (kind === 'stats' || kind === 'encounter') ? 'gap' : kind, quote, tip, replacement, proposal }]
  })
}

/** Where the goblin's quote sits in the note: exactly, or else ignoring case, spacing and markdown marks between words. */
export function locate(doc: string, quote: string): { from: number; to: number } | null {
  const q = quote.trim().replace(/^["“'‘]+|["”'’]+$/g, '')
  if (!q) return null
  const exact = doc.indexOf(q)
  if (exact >= 0) return { from: exact, to: exact + q.length }
  const words = q.split(/[\s*_[\]]+/).filter(Boolean)
  if (!words.length) return null
  const m = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s*_[\\]]+'), 'i').exec(doc)
  return m ? { from: m.index, to: m.index + m[0].length } : null
}

/** What the goblin reads for a scan: the note itself, what kind of note it is, and (for the DM) the monsters it names. */
export function scanContext(opts: { title: string; body: string; role: 'dm' | 'player'; scene?: string; otherTitles: string[]; lookup?: string }): string {
  const body = opts.body.length > MAX_SCAN_NOTE ? `${opts.body.slice(0, MAX_SCAN_NOTE)}…` : opts.body
  return [
    `The ${opts.role === 'dm' ? 'DM' : 'player'}'s note, "${opts.title || 'Untitled'}":\n${body.trim() || '(empty)'}`,
    opts.scene ?? '',
    opts.otherTitles.length ? `Other notes in this campaign: ${opts.otherTitles.slice(0, 80).join(', ')}.` : '',
    opts.lookup ?? ''
  ]
    .filter(Boolean)
    .join('\n\n')
}
