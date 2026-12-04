// Imports the SRD 5.2.1 spells, monsters and magic items from the 5e-bits/5e-database project (its src/2024 data,
// CC-BY-4.0) into the shapes the app bundles: shared/data/srd-spells.json, shared/data/srd-magic-items.json and
// src/renderer/src/data/bestiary.json. Run with `node scripts/srd-import.mjs [folder]`: with a folder it reads the
// four 5e-SRD-*.json files from there, otherwise it downloads them at the pinned commit below.
//
// Ids stay the app's: an entry SRD 5.2.1 renamed (the Goblin is the Goblin Warrior now) keeps its old id, so saved
// encounters, characters' spells and items and the sheet's item effects still find it. One 5.2.1 split into variants
// the sheet needs (Belt of Giant Strength, Hill and so on) keeps those variants, with the 5.2.1 text. An old entry
// with no 5.2.1 counterpart stays, named "(2014)".
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const COMMIT = 'a6212beb4b278917c2cff41c2b04c4ef4f3e0d6f'
const FILES = { spells: 'Spells', monsters: 'Monsters', items: 'Magic-Items' }
const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const out = {
  spells: join(root, 'shared/data/srd-spells.json'),
  items: join(root, 'shared/data/srd-magic-items.json'),
  monsters: join(root, 'src/renderer/src/data/bestiary.json')
}

/** Old id → its SRD 5.2.1 successor's index. The successor is written under the old id. */
const RENAMED = {
  spells: { 'branding-smite': 'shining-smite', feeblemind: 'befuddlement' },
  monsters: {
    acolyte: 'priest-acolyte',
    androsphinx: 'sphinx-of-valor',
    azer: 'azer-sentinel',
    bugbear: 'bugbear-warrior',
    centaur: 'centaur-trooper',
    'cult-fanatic': 'cultist-fanatic',
    'flying-sword': 'animated-flying-sword',
    'giant-poisonous-snake': 'giant-venomous-snake',
    'giant-sea-horse': 'giant-seahorse',
    gnoll: 'gnoll-warrior',
    goblin: 'goblin-warrior',
    gynosphinx: 'sphinx-of-lore',
    'half-red-dragon-veteran': 'half-dragon',
    hobgoblin: 'hobgoblin-warrior',
    kobold: 'kobold-warrior',
    merfolk: 'merfolk-skirmisher',
    minotaur: 'minotaur-of-baphomet',
    'poisonous-snake': 'venomous-snake',
    quipper: 'piranha',
    'rug-of-smothering': 'animated-rug-of-smothering',
    sahuagin: 'sahuagin-warrior',
    'sea-horse': 'seahorse',
    shrieker: 'shrieker-fungus',
    'succubus-incubus': 'succubus',
    'swarm-of-poisonous-snakes': 'swarm-of-venomous-snakes',
    'swarm-of-quippers': 'swarm-of-piranhas',
    thug: 'tough',
    'tribal-warrior': 'warrior-infantry',
    veteran: 'warrior-veteran'
  },
  items: {
    'arrow-of-slaying': 'ammunition-of-slaying',
    'deck-of-many-things': 'mysterious-deck',
    'glamoured-studded-leather-armor': 'glamoured-studded-leather',
    'iron-bands-of-binding': 'iron-bands',
    'orb-of-dragonkind': 'dragon-orb',
    'stone-of-good-luck-luckstone': 'stone-of-good-luck-(luckstone)',
    'horn-of-valhalla-silver': 'horn-of-valhalla-1',
    'horn-of-valhalla-brass': 'horn-of-valhalla-2',
    'horn-of-valhalla-bronze': 'horn-of-valhalla-3',
    'horn-of-valhalla-iron': 'horn-of-valhalla-4'
  }
}

/** Old variant ids → the one 5.2.1 entry that now covers them all (its text goes to each variant). */
const VARIANT_PARENTS = {
  'bag-of-tricks-': 'bag-of-tricks',
  'belt-of-giant-strength-': 'belt-of-giant-strength',
  'carpet-of-flying-': 'carpet-of-flying',
  'dragon-scale-mail-': 'dragon-scale-mail',
  'elemental-gem-': 'elemental-gem',
  'feather-token-': 'feather-token',
  'figurine-of-wondrous-power-': 'figurine-of-wondrous-power',
  'ioun-stone-': 'ioun-stone',
  'manual-of-golems-': 'manual-of-golems',
  'potion-of-giant-strength-': 'potion-of-giant-strength',
  'potion-of-healing': 'potions-of-healing',
  'potion-of-resistance-': 'potion-of-resistance',
  'ring-of-elemental-command-': 'ring-of-elemental-command',
  'ring-of-resistance-': 'ring-of-resistance',
  'spell-scroll-': 'spell-scroll'
}

async function load(name) {
  const dir = process.argv[2]
  if (dir) return JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'))
  const res = await fetch(`https://raw.githubusercontent.com/5e-bits/5e-database/${COMMIT}/src/2024/en/5e-SRD-${name}.json`)
  if (!res.ok) throw new Error(`${name}: ${res.status}`)
  return res.json()
}

const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
const write = (p, data) => writeFileSync(p, `${JSON.stringify(data)}\n`)
/** The source's paragraph breaks ("  \n ") as the app's ("\n\n"). */
const paras = (text) => String(text ?? '').replace(/\s*\n\s*/g, '\n\n').trim()
/** Its old id, if this 5.2.1 entry is a renamed one. */
const idFor = (renamed) => {
  const back = Object.fromEntries(Object.entries(renamed).map(([o, n]) => [n, o]))
  return (index) => back[index] ?? index
}
// Once only: the list read back on a re-run already has the "(2014)" ones.
const legacy = (entry, nameKey = 'name') => (String(entry[nameKey]).endsWith(' (2014)') ? entry : { ...entry, [nameKey]: `${entry[nameKey]} (2014)` })

// --- Spells -------------------------------------------------------------------

/** The app's wording ("1 bonus action"): the sheet checks for "1 reaction". */
function castingTime(t) {
  const m = /^(Action|Bonus Action|Reaction)(.*)$/i.exec(t ?? '')
  return m ? `1 ${m[1].toLowerCase()}${m[2]}` : t
}

function spell(s, id) {
  // SRD 5.2.1 puts the upcasting in the description, under "Using a Higher-Level Spell Slot."
  const [main, higher] = paras(s.description).split(/\n*Using a Higher-Level Spell Slot\.\s*/)
  return {
    id,
    name: s.name,
    level: s.level,
    school: s.school?.name ?? '',
    castingTime: castingTime(s.casting_time),
    range: s.range,
    components: (s.components ?? []).map((c) => (c === 'M' && s.material ? `M (${s.material})` : c)).join(', '),
    duration: s.duration,
    concentration: !!s.concentration,
    ritual: !!s.ritual,
    classes: (s.classes ?? []).map((c) => c.name),
    description: main.trim(),
    ...(s.higher_level || higher ? { higherLevel: paras(s.higher_level ?? higher) } : {}),
    ...(s.attack_type ? { attackType: s.attack_type } : {})
  }
}

// --- Monsters -----------------------------------------------------------------

const ABBR = { STR: 'Str', DEX: 'Dex', CON: 'Con', INT: 'Int', WIS: 'Wis', CHA: 'Cha' }
const signed = (n) => (n >= 0 ? `+${n}` : `${n}`)
const mod = (score) => Math.floor((score - 10) / 2)
const crText = (cr) => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr))
const names = (list) => (list ?? []).map((x) => (typeof x === 'string' ? x : x.name)).join(', ')

/** "Fire Breath (Recharge 5–6)", "Spellcasting (3/Day)". */
function entryName(e) {
  const u = e.usage
  if (!u) return e.name
  if (/recharge on roll/i.test(u.type)) return `${e.name} (Recharge ${u.min_value}${u.min_value < 6 ? '–6' : ''})`
  if (/per day/i.test(u.type)) return `${e.name} (${u.times}/Day)`
  if (/recharge after rest/i.test(u.type)) return `${e.name} (Recharges after a ${(u.rest_types ?? []).join(' or ')} Rest)`
  return e.name
}
const entries = (list) => (list ?? []).map((e) => ({ name: entryName(e), desc: paras(e.desc) }))

function monster(m, index) {
  const ac = m.armor_class?.[0]
  const acWhy = ac?.armor?.length ? names(ac.armor).toLowerCase() : ac?.type === 'natural' ? 'natural armor' : ac?.desc ?? ''
  const speed = Object.entries(m.speed ?? {})
    .filter(([k]) => k !== 'hover')
    .sort(([a], [b]) => (a === 'walk' ? -1 : b === 'walk' ? 1 : 0))
    .map(([k, v]) => (k === 'walk' ? v : `${k} ${v}${k === 'fly' && m.speed.hover ? ' (hover)' : ''}`))
    .join(', ')
  const prof = (prefix, label) =>
    (m.proficiencies ?? [])
      .filter((p) => p.proficiency.index.startsWith(prefix))
      .map((p) => `${label(p.proficiency.name)} ${signed(p.value)}`)
      .join(', ')
  const senses = Object.entries(m.senses ?? {})
    .filter(([k]) => k !== 'passive_perception')
    .map(([k, v]) => `${k} ${v}`)
    .concat(m.senses?.passive_perception !== undefined ? [`passive Perception ${m.senses.passive_perception}`] : [])
    .join(', ')
  const dex = mod(m.dexterity)
  const out = {
    index,
    name: m.name,
    size: m.size,
    type: m.subtype ? `${m.type} (${m.subtype})` : m.type,
    alignment: m.alignment,
    ac: `${ac?.value ?? 10}${acWhy ? ` (${acWhy})` : ''}`,
    initiative: `${signed(dex)} (${10 + dex})`,
    hp: `${m.hit_points} (${m.hit_points_roll ?? m.hit_dice})`,
    speed,
    str: String(m.strength),
    dex: String(m.dexterity),
    con: String(m.constitution),
    int: String(m.intelligence),
    wis: String(m.wisdom),
    cha: String(m.charisma),
    saves: prof('saving-throw-', (n) => ABBR[n.replace(/^Saving Throw:\s*/, '')] ?? n.replace(/^Saving Throw:\s*/, '')),
    skills: prof('skill-', (n) => n.replace(/^Skill:\s*/, '')),
    senses,
    languages: m.languages || '—',
    cr: `${crText(m.challenge_rating)} (${(m.xp ?? 0).toLocaleString('en-US')} XP)`,
    damage_resistances: names(m.damage_resistances),
    damage_immunities: names(m.damage_immunities),
    damage_vulnerabilities: names(m.damage_vulnerabilities),
    condition_immunities: names(m.condition_immunities),
    traits: entries(m.special_abilities),
    actions: entries(m.actions),
    bonus_actions: entries(m.bonus_actions),
    reactions: entries(m.reactions),
    legendary_actions: entries(m.legendary_actions),
    crNumeric: m.challenge_rating,
    xp: m.xp ?? 0
  }
  // Empty lines and fields left out, as the bundled data always had them.
  for (const k of ['saves', 'skills', 'damage_resistances', 'damage_immunities', 'damage_vulnerabilities', 'condition_immunities']) if (!out[k]) delete out[k]
  if (!out.bonus_actions.length) delete out.bonus_actions
  return out
}

// --- Magic items ----------------------------------------------------------------

/** Its rules text, the first line saying the rarity and attunement as the old text did: the sheet reads "requires attunement" from it. */
function itemText(i) {
  const [kind, ...rest] = paras(i.desc).split('\n\n')
  const rarity = i.rarity?.name && !/varies/i.test(i.rarity.name) ? `, ${i.rarity.name}` : ''
  const attune = i.attunement && !/attunement/i.test(kind) ? ' (Requires Attunement)' : ''
  return [`${kind}${rarity}${attune}`, ...rest].join('\n\n')
}

function item(i, id, over = {}) {
  return {
    id,
    name: i.name,
    category: i.equipment_category?.name ?? 'Wondrous Items',
    rarity: i.rarity?.name ?? '',
    description: itemText(i),
    ...over
  }
}

// --- The import -------------------------------------------------------------------

/** New entries (old ids kept for renamed ones), then old ones 5.2.1 dropped, kept as "(2014)". */
function merge(oldList, oldKey, fresh, renamed, convert, keep) {
  const id = idFor(renamed)
  const converted = fresh.map((x) => convert(x, id(x.index)))
  const have = new Set(converted.map((x) => x[oldKey]))
  const kept = oldList.filter((o) => !have.has(o[oldKey])).map((o) => keep(o)).filter(Boolean)
  return { list: [...converted, ...kept], kept: kept.length }
}

const [spells, monsters, items] = await Promise.all([load(FILES.spells), load(FILES.monsters), load(FILES.items)])

const s = merge(read(out.spells), 'id', spells, RENAMED.spells, spell, (o) => legacy(o))
const m = merge(read(out.monsters), 'index', monsters, RENAMED.monsters, monster, (o) => legacy(o))
const byIndex = new Map(items.map((x) => [x.index, x]))
const variantParents = new Set()
const i = merge(read(out.items), 'id', items, RENAMED.items, item, (o) => {
  const parent = Object.entries(VARIANT_PARENTS).find(([prefix]) => o.id.startsWith(prefix))?.[1]
  const p = parent && byIndex.get(parent)
  if (!p) return legacy(o)
  variantParents.add(parent)
  // The variant the sheet's effects need, by its own name and rarity, with the 5.2.1 rules text.
  return { ...o, category: p.equipment_category?.name ?? o.category, description: itemText({ ...p, rarity: { name: o.rarity } }) }
})
// A variant-only item's generic 5.2.1 entry ("Potions of Healing") would only duplicate its variants, and one named
// like ordinary equipment (the "Shield" that's +1, +2 or +3) would clash with it in the SRD pack: its variants cover it.
const equipmentIds = new Set(read(join(root, 'shared/data/srd-equipment.json')).map((e) => e.id))
const hadIds = new Set(read(out.items).map((x) => x.id))
i.list = i.list.filter((x) => (hadIds.has(x.id) || !variantParents.has(x.id)) && !equipmentIds.has(x.id))

write(out.spells, s.list.sort((a, b) => a.name.localeCompare(b.name)))
write(out.monsters, m.list.sort((a, b) => a.name.localeCompare(b.name)))
write(out.items, i.list.sort((a, b) => a.name.localeCompare(b.name)))
console.log(`spells ${s.list.length} (${s.kept} from 2014), monsters ${m.list.length} (${m.kept} from 2014), magic items ${i.list.length} (${i.kept} kept from 2014 or as variants)`)
