import { useState, type FormEvent } from 'react'
import { FileText, LayoutTemplate } from 'lucide-react'
import { api, type TemplateId, type Workspace } from './api'
import { Modal } from './Modal'

const TEMPLATES: { id: TemplateId; title: string; hint: string; icon: typeof FileText }[] = [
  { id: 'blank', title: 'Blank', hint: 'Just a title', icon: FileText },
  { id: 'design-doc', title: 'Design doc', hint: 'Summary, goals, proposal, risks…', icon: LayoutTemplate },
]

/** Same rule the server uses to name the file. */
function slugify(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '')
  if (!slug) return 'untitled'
  return /^(con|prn|aux|nul|com\d|lpt\d)$/.test(slug) ? `${slug}-doc` : slug
}

function fileNameFor(title: string, taken: Set<string>): string {
  const base = slugify(title)
  for (let n = 1; ; n++) {
    const name = `${n === 1 ? base : `${base}-${n}`}.md`
    if (!taken.has(name.toLowerCase())) return name
  }
}

interface Props {
  workspace: Workspace
  onClose: () => void
  onCreated: (path: string) => void
}

export function NewDocDialog({ workspace, onClose, onCreated }: Props) {
  const [title, setTitle] = useState('')
  const [template, setTemplate] = useState<TemplateId>('blank')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const taken = new Set(workspace.files.filter((f) => !f.path.includes('/')).map((f) => f.name.toLowerCase()))
  const fileName = fileNameFor(title.trim() || 'Untitled', taken)

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const { path } = await api.createDoc(title.trim() || 'Untitled', template)
      onCreated(path)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal
      title="New doc"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => void submit()} disabled={busy}>
            Create
          </button>
        </>
      }
    >
      <form
        onSubmit={submit}
        onKeyDown={(e) => {
          // Enter creates the doc from anywhere in the dialog, including a focused template card.
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void submit()
          }
        }}
      >
        <label className="field-label" htmlFor="new-doc-title">
          Title
        </label>
        <input
          id="new-doc-title"
          className="text-input"
          autoFocus
          placeholder="Untitled"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
        />
        <div className="field-hint">
          Saved as <code>{fileName}</code> in <span title={workspace.root}>{workspace.name}</span>
        </div>

        <div className="field-label">Start from</div>
        <div className="template-grid" role="radiogroup" aria-label="Template">
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={template === t.id}
              className={`template-card ${template === t.id ? 'is-selected' : ''}`}
              onClick={() => setTemplate(t.id)}
              onDoubleClick={() => void submit()}
            >
              <t.icon size={18} />
              <span className="template-title">{t.title}</span>
              <span className="template-hint">{t.hint}</span>
            </button>
          ))}
        </div>
        {error && <div className="field-error">{error}</div>}
      </form>
    </Modal>
  )
}
