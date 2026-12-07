import { playUi } from '../audio/uiSounds'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GoblinProposal, GoblinTurn } from '@shared/relay'
import type { Quest } from '@shared/quests'
import type { CharacterSheetData } from '@shared/dnd5e'
import { codexEntries } from '@shared/content/codexContent'
import { registryForPacks } from '@shared/content/migrate'
import type { ContentPack } from '@shared/content/schema'
import { deriveSheet, getActivePacks, packsForSheet } from '@shared/content/sheet'
import { srdPack } from '@shared/content/srd'
import { formatCr, type BestiaryMonster } from '../../data/bestiary'
import { useAllMonsters } from '../../data/useAllMonsters'
import { renderNoteMarkdown } from '../../markdown'
import { useEncounter } from '../combat/encounterStore'
import { ProposalCard, ReplyActions, type GoblinHooks } from './GoblinExtras'
import { candidatesText, characterText, combatText, homebrewText, lookUp, noteText, partyText, questsText, wantsFight, type GoblinCharacter } from './goblinContext'
import './goblin.css'

/** The goblin assistant setting (Settings → Appearance): whether its box is offered at all. Per device, on by default. */
const KEY = 'gb-goblin-assistant'
const listeners = new Set<(on: boolean) => void>()

export function getGoblinOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}

export function setGoblinOn(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {
    /* best-effort only */
  }
  listeners.forEach((l) => l(on))
}

export function useGoblinOn(): boolean {
  const [on, setOn] = useState(getGoblinOn)
  useEffect(() => {
    listeners.add(setOn)
    return () => {
      listeners.delete(setOn)
    }
  }, [])
  return on
}

interface Line extends GoblinTurn {
  /** Creatures the question named, shown under the goblin's reply. */
  monsters?: BestiaryMonster[]
  /** What the goblin offered to make, for the DM to approve. */
  proposals?: GoblinProposal[]
  /** Still arriving. */
  streaming?: boolean
}

type Sheet = CharacterSheetData & { name?: string }

/** A sheet boiled down for the goblin, its numbers worked out by the app (AC, max HP) rather than guessed. */
function goblinCharacter(sheet: Sheet): GoblinCharacter | null {
  try {
    const d = deriveSheet(sheet).derived
    return {
      name: sheet.name ?? '',
      species: sheet.race,
      classes: sheet.classes.map((c) => ({ name: c.className, level: c.level, subclass: c.subclass })),
      hp: { current: sheet.currentHp, max: d.maxHp, temp: sheet.tempHp ?? 0 },
      ac: d.armorClass,
      slots: sheet.spellSlots ?? {},
      spells: (sheet.spells ?? []).map((s) => ({ name: s.name, level: s.level })),
      features: (sheet.features ?? []).map((f) => f.name).filter(Boolean),
      conditions: (sheet.activeConditions ?? []).map((c) => `${c.id}${c.level ? ` ${c.level}` : ''}`)
    }
  } catch {
    return null
  }
}

const RECAP_QUESTION = 'Write me a recap of last session.'

const STUCK_QUESTION = 'I’m stuck on this note. What should I be thinking about?'
const EXAMPLES = [
  'Is a young green dragon fair for my party?',
  'How does Counterspell work?',
  'What can a grappled creature still do?',
  'How many goblins make a medium fight?',
  'What does the frightened condition do?',
  'How do I run a chase?',
  'Can you ready a spell?',
  'How strong is an owlbear at level 3?',
  'How does concentration work?',
  'What happens at 0 hit points?',
  'How does cover work?',
  'What does Fireball do at higher levels?',
  'How do I make a troll fight interesting?',
  'What can a mimic do?',
  'How does flanking work?',
  'How long is a short rest?'
]

const PLAYER_STUCK_QUESTION = 'I’m not sure what to do next. Any ideas?'
const PLAYER_EXAMPLES = [
  'What should we do next?',
  'Which quest should we pick up first?',
  'Sum up what we know so far',
  'How does grappling work?',
  'What can I do with a bonus action?',
  'How does concentration work?',
  'What does the frightened condition do?',
  'Can I ready an action?',
  'What happens at 0 hit points?',
  'How does cover work?',
  'What does Fireball do at higher levels?',
  'How do short and long rests work?',
  'What questions could we ask the quest giver?',
  'How does opportunity attack work?'
]

/** Every homebrew entry in play: the open campaign's packs (or your library's), and the packs these characters use. */
function homebrewEntries(sheets: CharacterSheetData[]): ReturnType<typeof codexEntries> {
  const packs: ContentPack[] = []
  for (const p of [...getActivePacks(), ...sheets.flatMap((s) => packsForSheet(s).packs)]) if (!packs.some((q) => q.id === p.id)) packs.push(p)
  return packs.length ? codexEntries(registryForPacks([srdPack(), ...packs]), packs) : []
}

/** Three of the example questions, picked at random. */
function pickExamples(player: boolean): string[] {
  return [...(player ? PLAYER_EXAMPLES : EXAMPLES)].sort(() => Math.random() - 0.5).slice(0, 3)
}

/** A stand-in goblin face (pointed ears, a toothy grin) until the goblin has proper art. */
export function GoblinFace({ size = 16 }: { size?: number }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className="gb-goblin-face">
      <path d="M4.3 7.2 0.9 4.6l1.2 4.3 2.4 1.3M11.7 7.2l3.4-2.6-1.2 4.3-2.4 1.3" fill="var(--goblin-skin, currentColor)" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
      <path d="M8 3.6c2.7 0 4.4 2 4.4 4.9 0 3-2 5-4.4 5s-4.4-2-4.4-5c0-2.9 1.7-4.9 4.4-4.9Z" fill="var(--goblin-skin, transparent)" stroke="currentColor" strokeWidth="1.1" />
      <path d="M5.6 7.4l1.6.5M10.4 7.4l-1.6.5" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      <circle cx="6.5" cy="8.7" r="0.75" fill="currentColor" />
      <circle cx="9.5" cy="8.7" r="0.75" fill="currentColor" />
      <path d="M6 10.9c1.3 1 2.7 1 4 0" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      <path d="M7.1 11.2v.8M8.9 11.2v.8" stroke="currentColor" strokeWidth="0.9" strokeLinecap="round" />
    </svg>
  )
}

/** A reply as formatted text: bold, lists and line breaks, through the notes' own (sanitising) markdown renderer. */
const WORD_MS = 32

const QUIPS = [
  'Goblining it',
  'Searching ancient scrolls',
  'Licking the rulebook',
  'Rummaging through the hoard',
  'Asking the rat',
  'Counting on all eleven fingers',
  'Consulting the dusty tomes',
  'Sniffing out the answer',
  'Bribing the librarian',
  'Rolling for wisdom',
  'Shaking the magic skull',
  'Squinting at the small print',
  'Chewing on it',
  'Waking the old lich',
  'Digging through the compost of knowledge',
  'Muttering in goblin'
]

/** What the goblin says while it works on an answer: a new bit of mischief every couple of seconds. */
function Thinking(): JSX.Element {
  const [order] = useState(() => [...QUIPS].sort(() => Math.random() - 0.5))
  const [at, setAt] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setAt((i) => (i + 1) % order.length), 1800)
    return () => clearInterval(timer)
  }, [order.length])
  return (
    <div className="gb-gob-bubble gb-gob-typing" role="status">
      <span key={at} className="gb-gob-quip">
        {order[at]}
      </span>
      <i />
      <i />
      <i />
    </div>
  )
}

/** The words of `text`, each with the space after it, so joining any first few gives the reply up to there. */
function wordsOf(text: string): string[] {
  return text.match(/\S+\s*/g) ?? []
}

/**
 * A goblin reply. A new one (`typing`) is written out a word at a time, like it's being said, rather than landing as a
 * wall of text; a click on it shows the rest at once. Older ones, and everything with reduced motion on, show whole.
 */
function Reply({ text, typing, streaming, onGrow, onDone }: { text: string; typing: boolean; streaming?: boolean; onGrow: () => void; onDone: () => void }): JSX.Element {
  const words = useMemo(() => wordsOf(text), [text])
  const [count, setCount] = useState(() => (typing && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : words.length))
  const shown = typing ? count : words.length

  useEffect(() => {
    if (!typing) return
    if (count >= words.length) {
      // Caught up with a reply that's still arriving: wait for more.
      if (!streaming) onDone()
      return
    }
    const timer = setTimeout(() => setCount((c) => c + 1), WORD_MS)
    return () => clearTimeout(timer)
  }, [typing, streaming, count, words.length, onDone])

  useEffect(() => {
    onGrow()
  }, [shown, onGrow])

  const html = useMemo(() => {
    let part = words.slice(0, shown).join('')
    // Half a **bold** shows as stars until its end arrives — close it for now.
    if ((part.match(/\*\*/g)?.length ?? 0) % 2 === 1) part += '**'
    return renderNoteMarkdown(part, new Set(), '')
  }, [words, shown])

  return (
    <div
      className="gb-markdown gb-gob-md"
      onClick={() => typing && setCount(words.length)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

type GoblinPanelProps = Parameters<typeof GoblinPanel>[0]

const CHAT_PREFIX = 'gb-goblin-chat:'
// shortcut: last 40 lines per chat in localStorage, not synced between devices; move to the relay if wanted everywhere.
const CHAT_KEEP = 40

function loadChat(key: string): Line[] {
  try {
    const saved = JSON.parse(localStorage.getItem(CHAT_PREFIX + key) ?? '[]') as Line[]
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

function saveChat(key: string, lines: Line[]): void {
  try {
    const kept = lines.filter((l) => !l.streaming).slice(-CHAT_KEEP)
    if (kept.length) localStorage.setItem(CHAT_PREFIX + key, JSON.stringify(kept))
    else localStorage.removeItem(CHAT_PREFIX + key)
  } catch {
    // Storage full: the chat just isn't kept.
  }
}

/**
 * The round goblin button in the canvas's bottom-right corner. Its chat pops out above it and stays open while you
 * use it; the button, a right-click on it, or Escape puts it away, and Ctrl+G (⌘G on a Mac) opens or shuts it from
 * anywhere. The chat is kept while it's shut.
 */
export function GoblinButton(props: GoblinPanelProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const openRef = useRef(open)
  openRef.current = open

  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'g') return
      // Not from a workspace kept mounted out of sight.
      if (!rootRef.current || rootRef.current.offsetParent === null) return
      e.preventDefault()
      e.stopPropagation()
      playUi(openRef.current ? 'close' : 'open')
      setOpen(!openRef.current)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // Straight to typing a question once it's open.
  useEffect(() => {
    if (open) rootRef.current?.querySelector<HTMLInputElement>('.gb-goblin-popover input')?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      <div className="gb-card gb-goblin-popover" hidden={!open}>
        <GoblinPanel key={props.chatKey} {...props} />
      </div>
      <button
        type="button"
        className={open ? 'gb-canvas-round gb-canvas-round--open gb-goblin-round' : 'gb-canvas-round gb-goblin-round'}
        title={open ? 'Put the goblin away (Ctrl+G)' : 'Ask the goblin (Ctrl+G)'}
        aria-label="Goblin assistant"
        aria-expanded={open}
        onClick={() => {
          playUi(open ? 'close' : 'open')
          setOpen(!open)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          setOpen(false)
        }}
      >
        <GoblinFace size={30} />
      </button>
    </div>
  )
}

/**
 * The goblin assistant's chat: spell, monster and rule questions, and a "Stuck?" button that asks questions about the
 * open note. The app looks up the monsters and spells a question names (and the party's levels), so answers use the
 * DM's own Codex and the app's own encounter maths.
 */
export function GoblinPanel({
  partyLevels,
  openNote,
  onOpenMonster,
  player,
  sheets = [],
  hooks = { sessionId: null },
  recap,
  chatKey
}: {
  partyLevels: number[]
  /** Where the chat is kept between visits: one per campaign as the DM, one per character as a player. */
  chatKey?: string
  /** Where replies can roll, add to the open note, and (the DM's) put what the goblin proposes. */
  hooks?: GoblinHooks
  /** The DM's last session, as its notes' text, for a "Previously…" recap. */
  recap?: () => { title: string; text: string } | null
  /** The characters whose own homebrew packs the goblin should know, as well as the campaign's. */
  sheets?: CharacterSheetData[]
  openNote: { title: string; bodyMarkdown: string } | null
  onOpenMonster: (monster: BestiaryMonster) => void
  /**
   * A player's goblin: no monster lookups (it keeps creature secrets), and it reads only what the player's own app
   * has — their open note and the quests the DM has shown the party.
   */
  player?: { quests: () => Promise<Quest[]> }
}): JSX.Element {
  const { monsters } = useAllMonsters()
  const [combat] = useEncounter()
  const [lines, setLines] = useState<Line[]>(() => (chatKey ? loadChat(chatKey) : []))
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [examples, setExamples] = useState(() => pickExamples(!!player))
  const endRef = useRef<HTMLDivElement>(null)
  // The reply being written out right now, by its place in `lines`.
  const [typingAt, setTypingAt] = useState<number | null>(null)
  const scrollDown = useCallback(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [])
  const doneTyping = useCallback(() => {
    setTypingAt(null)
  }, [])

  useEffect(() => {
    scrollDown()
  }, [lines, busy, scrollDown])

  // Kept once each reply is done (not while it's still arriving).
  useEffect(() => {
    if (chatKey && !busy) saveChat(chatKey, lines)
  }, [chatKey, lines, busy])

  async function send(question: string, mode: 'ask' | 'stuck' | 'recap'): Promise<void> {
    if (busy || !question.trim()) return
    const characters = sheets.map(goblinCharacter).filter((c): c is GoblinCharacter => !!c)
    let found: { context: string; monsters: BestiaryMonster[] }
    if (player) {
      // Spells and rules only, then what the player can already see: their character, open note and the party's quests.
      const quests = await player.quests().catch(() => [])
      const parts = [
        characters[0] ? characterText(characters[0]) : '',
        mode === 'ask' ? lookUp(question, [], partyLevels).context : '',
        homebrewText(question, homebrewEntries(sheets), true),
        openNote ? noteText(openNote.title, openNote.bodyMarkdown, 'player') : '',
        questsText(quests)
      ]
      found = { context: parts.filter(Boolean).join('\n\n'), monsters: [] }
    } else if (mode === 'recap') {
      const session = recap?.()
      if (!session) {
        setError('Nothing to recap yet: a session needs scenes with notes in them.')
        return
      }
      found = { context: `Session "${session.title}":\n${session.text}`, monsters: [] }
    } else if (mode === 'stuck') found = { context: openNote ? noteText(openNote.title, openNote.bodyMarkdown) : '', monsters: [] }
    else {
      const base = lookUp(question, monsters, partyLevels)
      const parts = [
        partyText(characters),
        combatText(combat, monsters, partyLevels),
        base.context,
        wantsFight(question) ? candidatesText(monsters, partyLevels) : '',
        homebrewText(question, homebrewEntries(sheets), false)
      ]
      found = { context: parts.filter(Boolean).join('\n\n'), monsters: base.monsters }
    }
    const history: Line[] = [...lines, { role: 'user', text: question.trim() }]
    setLines(history)
    setDraft('')
    setError(null)
    setBusy(true)
    // The reply arrives in pieces: the first starts its line, the rest grow it.
    const id = crypto.randomUUID()
    const stop = window.goblin.relay.onGoblinText((from, text) => {
      if (from !== id) return
      setTypingAt(history.length)
      setLines((now) => {
        const last = now[now.length - 1]
        return last?.streaming ? [...now.slice(0, -1), { ...last, text: last.text + text }] : [...now, { role: 'assistant', text, streaming: true }]
      })
    })
    const result = await window.goblin.relay.askGoblin({ id, mode, role: player ? 'player' : 'dm', turns: history.map(({ role, text }) => ({ role, text })), context: found.context })
    stop()
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      // The question stays in the box to send again.
      setLines(lines)
      setTypingAt(null)
      setDraft(question)
      return
    }
    setTypingAt(history.length)
    setLines([...history, { role: 'assistant', text: result.data.reply, monsters: found.monsters, proposals: result.data.proposals }])
  }

  return (
    <div className="gb-gob">
      <header className="gb-gob-head">
        <span className="gb-gob-avatar gb-gob-avatar--big">
          <GoblinFace size={26} />
        </span>
        <span className="gb-gob-head-text">
          <strong>The Goblin</strong>
          <small>{player ? 'Rules, quests and nudges' : 'Rules, monsters and nudges'}</small>
        </span>
        {lines.length > 0 && (
          <button type="button" className="gb-gob-icon-btn" disabled={busy} onClick={() => {
              setLines([])
              setTypingAt(null)
              setExamples(pickExamples(!!player))
            }} title="New chat" aria-label="New chat">
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
              <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        )}
      </header>

      <div className="gb-gob-log" aria-live="polite">
        {lines.length === 0 && !busy && (
          <div className="gb-gob-empty">
            <span className="gb-gob-avatar gb-gob-avatar--huge">
              <GoblinFace size={44} />
            </span>
            <p>
              {player
                ? 'Psst, boss! Goblin knows rules, spells and your homebrew shinies, and can sniff out what to do next. No monster secrets though. DM’s orders.'
                : 'Psst, boss! Ask goblin about a spell, a monster, a rule or your homebrew, or whether a fight is fair. Goblin keeps it short.'}
            </p>
            <div className="gb-gob-examples">
              {examples.map((q) => (
                <button key={q} type="button" className="gb-gob-example" onClick={() => void send(q, 'ask')}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}
        {lines.map((line, i) =>
          line.role === 'user' ? (
            <div key={i} className="gb-gob-q">
              {line.text}
            </div>
          ) : (
            <div key={i} className="gb-gob-a">
              <span className="gb-gob-avatar">
                <GoblinFace size={18} />
              </span>
              <div className="gb-gob-bubble">
                <Reply text={line.text} typing={typingAt === i} streaming={line.streaming} onGrow={scrollDown} onDone={doneTyping} />
                {typingAt !== i && !line.streaming && (
                  <>
                    {line.proposals?.map((p, j) => <ProposalCard key={j} proposal={p} hooks={hooks} monsters={monsters} partyLevels={partyLevels} />)}
                    <ReplyActions text={line.text} hooks={hooks} />
                  </>
                )}
                {typingAt !== i &&
                  line.monsters?.map((m) => (
                  <div key={m.name} className="gb-gob-card">
                    <span className="gb-gob-card-text">
                      <strong>{m.name}</strong>
                      <small>
                        CR {formatCr(m.crNumeric)} · {m.xp.toLocaleString()} XP
                      </small>
                    </span>
                    <button type="button" className="gb-gob-card-open" onClick={() => onOpenMonster(m)}>
                      Statblock
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )
        )}
        {busy && !lines[lines.length - 1]?.streaming && (
          <div className="gb-gob-a">
            <span className="gb-gob-avatar">
              <GoblinFace size={18} />
            </span>
            <Thinking />
          </div>
        )}
        {error && <p className="gb-gob-error">{error}</p>}
        <div ref={endRef} />
      </div>

      <form
        className="gb-gob-ask"
        onSubmit={(e) => {
          e.preventDefault()
          void send(draft, 'ask')
        }}
      >
        <button type="button" className="gb-gob-stuck" disabled={busy || (!openNote && !player)} title={player ? 'Ideas for what to do next, from your quests and open note' : openNote ? `Questions about “${openNote.title || 'Untitled'}”` : 'Open a note first'} onClick={() => void send(player ? PLAYER_STUCK_QUESTION : STUCK_QUESTION, 'stuck')}>
          Stuck?
        </button>
        {recap && !player && (
          <button type="button" className="gb-gob-stuck" disabled={busy} title="A “Previously…” from your last session’s notes" onClick={() => void send(RECAP_QUESTION, 'recap')}>
            Recap
          </button>
        )}
        <div className="gb-gob-field">
          <input value={draft} maxLength={1000} placeholder="Ask the goblin…" aria-label="Ask the goblin" onChange={(e) => setDraft(e.target.value)} disabled={busy} />
          <button type="submit" className="gb-gob-send" disabled={busy || !draft.trim()} aria-label="Ask">
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
              <path d="M2.5 8h10M8.5 3.5 13 8l-4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </form>
    </div>
  )
}
