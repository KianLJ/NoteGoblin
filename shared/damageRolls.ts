/**
 * A rolled number taken off (or added to) someone in the fight: how much of a
 * damage roll lands (resistance halves it, rounding down; vulnerability
 * doubles it; immunity stops it), and the concentration save a hit asks for.
 */

export type DamageScale = 'full' | 'half' | 'double' | 'none'

export const DAMAGE_SCALES: { id: DamageScale; label: string; title: string }[] = [
  { id: 'full', label: 'Full', title: 'All of it' },
  { id: 'half', label: 'Half', title: 'Resistant: half, rounded down' },
  { id: 'double', label: 'Double', title: 'Vulnerable: twice as much' },
  { id: 'none', label: 'None', title: 'Immune: none of it' }
]

/** How much of a rolled total lands. */
export function scaleDamage(total: number, scale: DamageScale): number {
  const n = Math.max(0, Math.floor(total))
  if (scale === 'half') return Math.floor(n / 2)
  if (scale === 'double') return n * 2
  if (scale === 'none') return 0
  return n
}

/** The Constitution save to keep concentrating after taking `damage`: DC 10, or half the damage if that's more. */
export function concentrationDc(damage: number): number {
  return Math.max(10, Math.floor(damage / 2))
}

/** Whether a fight status means they're concentrating on a spell. */
export const isConcentrating = (statusEffects: string[]): boolean => statusEffects.some((s) => /^concentrat/i.test(s.trim()))

/**
 * A statblock's Constitution save bonus: its listed save ("Con +5" in "Dex +4, Con +5"),
 * or else the Constitution score's modifier ("14 (+2)"), or 0.
 */
export function statblockConSave(saves: string | undefined, con: string | undefined): number {
  const num = (s: string): number => Number(s.replace(/\s/g, '').replace('−', '-'))
  const listed = saves?.match(/\bCon(?:stitution)?\s*([+\-−]\s*\d+)/i)
  if (listed) return num(listed[1])
  const mod = con?.match(/\(\s*([+\-−]\s*\d+)\s*\)/)
  if (mod) return num(mod[1])
  const score = Number(con?.match(/\d+/)?.[0])
  return Number.isFinite(score) ? Math.floor((score - 10) / 2) : 0
}
