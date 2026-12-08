import { useState, type CSSProperties } from 'react'
import { usePickerContent } from '../content/pickerContent'
import { fillFromGoblin, updateNpc, useNpcs, type Npc, type NpcDraft } from '../../data/npcs'
import { generateNpcName } from '../../data/npcNames'
import { OPEN_NOTE_TITLE_EVENT } from '../campaigns/CodexItemPicker'

const LABEL: CSSProperties = { fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-muted)' }

function CardField({ label, value, note }: { label: string; value?: string; note?: string }): JSX.Element | null {
  if (!value?.trim()) return null
  return (
    <div style={{ marginTop: 'var(--space-3)' }}>
      <div style={LABEL}>
        {label}
        {note && <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0, marginLeft: 6 }}>{note}</span>}
      </div>
      <p style={{ fontSize: 13, lineHeight: 1.6, margin: '2px 0 0', whiteSpace: 'pre-wrap' }}>{value.trim()}</p>
    </div>
  )
}

function Portrait({ src, alt }: { src: string | null; alt: string }): JSX.Element {
  return src ? (
    <img src={src} alt={alt} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
  ) : (
    <span style={{ fontSize: 22, color: 'var(--text-muted)' }}>?</span>
  )
}

const PORTRAIT_BOX: CSSProperties = {
  width: 64,
  height: 64,
  flexShrink: 0,
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-surface-raised)',
  overflow: 'hidden',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center'
}

/** An NPC's quick card: who they are, how to play them, what they want and know, where they are, and notes about them. */
export function NpcDetail({ npc, onEdit }: { npc: Npc; onEdit?: () => void }): JSX.Element {
  const links = npc.links?.filter((l) => l.trim()) ?? []
  return (
    <div>
      <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start' }}>
        <div style={PORTRAIT_BOX}>
          <Portrait src={npc.portraitDataUrl} alt={npc.name} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="cx-detail-head">
            <h2>{npc.name || 'Unnamed NPC'}</h2>
            <p>{[npc.race, npc.occupation].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        {onEdit && (
          <button type="button" className="gb-btn gb-btn--secondary" onClick={onEdit} style={{ fontSize: 12, flexShrink: 0 }}>
            Edit
          </button>
        )}
      </div>
      {npc.hook?.trim() && <p style={{ fontSize: 14, lineHeight: 1.5, fontStyle: 'italic', margin: 'var(--space-3) 0 0' }}>{npc.hook.trim()}</p>}
      <CardField label="Voice and manner" value={npc.voice} />
      <CardField label="Wants" value={npc.wants} />
      <CardField label="Knows" note="Only you see this" value={npc.secrets} />
      <CardField label="Found at" value={npc.foundAt} />
      {links.length > 0 && (
        <div style={{ marginTop: 'var(--space-3)' }}>
          <div style={LABEL}>Notes</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {links.map((title) => (
              <button
                key={title}
                type="button"
                className="gb-wikilink"
                style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', fontSize: 13, cursor: 'pointer' }}
                onClick={(e) => e.currentTarget.dispatchEvent(new CustomEvent(OPEN_NOTE_TITLE_EVENT, { bubbles: true, detail: title }))}
              >
                {title}
              </button>
            ))}
          </div>
        </div>
      )}
      {npc.notes && <p style={{ fontSize: 13, lineHeight: 1.6, marginTop: 'var(--space-3)', whiteSpace: 'pre-wrap' }}>{npc.notes}</p>}
    </div>
  )
}

const NPC_PORTRAIT_MAX_DIMENSION = 256

function readNpcPortraitFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Could not read image.'))
      img.onload = () => {
        const scale = Math.min(1, NPC_PORTRAIT_MAX_DIMENSION / Math.max(img.width, img.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.width * scale)
        canvas.height = Math.round(img.height * scale)
        const ctx = canvas.getContext('2d')
        if (!ctx) return reject(new Error('Canvas unavailable.'))
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.85))
      }
      img.src = reader.result as string
    }
    reader.readAsDataURL(file)
  })
}

/** What's on the card so far, for the goblin to build on. */
function draftText(d: NpcDraft): string {
  const rows: [string, string | undefined][] = [
    ['Name', d.name],
    ['Occupation', d.occupation],
    ['Hook', d.hook],
    ['Voice and manner', d.voice],
    ['Wants', d.wants],
    ['Knows', d.secrets],
    ['Found at', d.foundAt],
    ['Notes', d.notes]
  ]
  return `The card so far:\n${rows.map(([k, v]) => `${k}: ${v?.trim() || '(empty)'}`).join('\n')}`
}

/** "Fill it in": the DM describes the NPC in a line and the goblin drafts the empty fields, to check before saving. */
function FillItIn({ draft, onChange }: { draft: NpcDraft; onChange: (draft: NpcDraft) => void }): JSX.Element {
  const [line, setLine] = useState('')
  const [state, setState] = useState<{ busy: boolean; message?: string }>({ busy: false })

  async function fill(): Promise<void> {
    const ask = line.trim()
    if (!ask || state.busy) return
    setState({ busy: true })
    const result = await window.goblin.relay.askGoblin({ mode: 'npc', role: 'dm', turns: [{ role: 'user', text: ask }], context: draftText(draft) })
    if (!result.ok) return setState({ busy: false, message: result.error })
    const filled = fillFromGoblin(draft, result.data.proposals)
    if (!filled) return setState({ busy: false, message: 'The goblin couldn’t draft this one. Try describing them another way?' })
    onChange(filled)
    setState({ busy: false, message: 'Goblin filled in the empty parts. Check them, then save.' })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          className="gb-input"
          placeholder="Describe them in a line, like “a nervous dwarf smith who owes the thieves’ guild”"
          value={line}
          onChange={(e) => setLine(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void fill()
          }}
          style={{ flex: 1, fontSize: 13 }}
        />
        <button type="button" className="gb-btn gb-btn--secondary" disabled={!line.trim() || state.busy} onClick={() => void fill()} title="Ask the goblin to draft the empty parts of this card" style={{ fontSize: 12, flexShrink: 0 }}>
          {state.busy ? 'Drafting…' : 'Fill it in'}
        </button>
      </div>
      {state.message && (
        <span role="status" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {state.message}
        </span>
      )}
    </div>
  )
}

export function NpcEditor({ draft, onChange, onSave, onCancel }: { draft: NpcDraft; onChange: (draft: NpcDraft) => void; onSave: () => void; onCancel: () => void }): JSX.Element {
  // Typed as written (commas and all); saved as a list of titles.
  const [linksText, setLinksText] = useState(() => (draft.links ?? []).join(', '))
  // The SRD's species and your homebrew ones; an NPC saved with one that's since gone keeps it in the list.
  const species = usePickerContent().races.map((r) => r.name)
  const speciesShown = species.includes(draft.race) || !draft.race ? species : [draft.race, ...species]
  function patch(fields: Partial<NpcDraft>): void {
    onChange({ ...draft, ...fields })
  }
  const area = (field: 'voice' | 'wants' | 'secrets', placeholder: string): JSX.Element => (
    <textarea className="gb-input" placeholder={placeholder} value={draft[field] ?? ''} onChange={(e) => patch({ [field]: e.target.value })} rows={2} style={{ fontSize: 13, resize: 'vertical' }} />
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', maxWidth: 420 }}>
      <FillItIn draft={draft} onChange={onChange} />
      <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start' }}>
        <label title="Click to upload a portrait" style={{ ...PORTRAIT_BOX, cursor: 'pointer' }}>
          <Portrait src={draft.portraitDataUrl} alt="Portrait" />
          <input
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void readNpcPortraitFile(file).then((dataUrl) => patch({ portraitDataUrl: dataUrl }))
              e.target.value = ''
            }}
          />
        </label>

        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <input autoFocus className="gb-input" placeholder="Name" value={draft.name} onChange={(e) => patch({ name: e.target.value })} style={{ flex: 1, fontSize: 13 }} />
            <button
              type="button"
              className="gb-btn gb-btn--secondary"
              title="Generate a name for this race"
              onClick={() => patch({ name: generateNpcName(draft.race) })}
              style={{ fontSize: 12, flexShrink: 0 }}
            >
              Random
            </button>
          </div>
          <select className="gb-input cx-select" value={draft.race} onChange={(e) => patch({ race: e.target.value })}>
            {speciesShown.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <input className="gb-input" placeholder="Occupation / role" value={draft.occupation} onChange={(e) => patch({ occupation: e.target.value })} style={{ fontSize: 13 }} />
        </div>
      </div>

      <input className="gb-input" placeholder="Hook: why they matter, in one line" value={draft.hook ?? ''} onChange={(e) => patch({ hook: e.target.value })} style={{ fontSize: 13 }} />
      {area('voice', 'Voice, accent and mannerisms')}
      {area('wants', 'What they want')}
      {area('secrets', 'What they know (only you see this)')}
      <input className="gb-input" placeholder="Where they’re found" value={draft.foundAt ?? ''} onChange={(e) => patch({ foundAt: e.target.value })} style={{ fontSize: 13 }} />
      <input
        className="gb-input"
        placeholder="Notes about them (note titles, with commas between)"
        value={linksText}
        onChange={(e) => {
          setLinksText(e.target.value)
          patch({ links: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })
        }}
        style={{ fontSize: 13 }}
      />
      <textarea className="gb-input" placeholder="Anything else worth remembering…" value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} rows={4} style={{ fontSize: 13, resize: 'vertical' }} />

      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" className="gb-btn gb-btn--primary" onClick={onSave}>
          Save
        </button>
        <button type="button" className="gb-btn gb-btn--secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/** An NPC's card in its own canvas box: always the latest, and editable right there. */
export function NpcCardBox({ id }: { id: string }): JSX.Element {
  const npc = useNpcs().find((n) => n.id === id)
  const [draft, setDraft] = useState<NpcDraft | null>(null)
  if (!npc) return <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>This NPC isn’t in the Codex any more.</div>
  if (draft)
    return (
      <NpcEditor
        draft={draft}
        onChange={setDraft}
        onSave={() => {
          updateNpc(id, draft)
          setDraft(null)
        }}
        onCancel={() => setDraft(null)}
      />
    )
  const { id: _id, createdAt: _at, ...fields } = npc
  return <NpcDetail npc={npc} onEdit={() => setDraft(fields)} />
}
