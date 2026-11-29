import { Fragment, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import type { Editor } from '@tiptap/react'
import { ArrowUp, Check, Loader2, MessageSquare, PenLine, Settings2, Sparkles, Square, Trash2, X, AlertCircle } from 'lucide-react'
import { api, type AiStatus } from '../api'
import { runTurn, type ApiMessage } from './chat'
import type { DocBridge, ToolResult } from './tools'

/** An assistant reply is text and actions in the order they happened. */
type Part = { kind: 'text'; text: string } | { kind: 'action'; result: ToolResult }

type Turn =
  | { role: 'user'; text: string; selection?: string }
  | { role: 'assistant'; parts: Part[]; error?: string; done: boolean }

interface Conversation {
  turns: Turn[]
  history: ApiMessage[]
}

/** One conversation per doc, kept while Inkwell is open. */
const conversations = new Map<string, Conversation>()

const SUGGESTIONS = [
  'Review this doc and leave comments where it’s unclear',
  'What’s missing from this design doc?',
  'Write the Summary section from the rest of the doc',
  'Make the selected text clearer',
]

interface Props {
  docPath: string | null
  editor: Editor | null
  bridgeRef: MutableRefObject<DocBridge | null>
  /** False in the Markdown view, where the assistant can't edit. */
  canEdit: boolean
  onClose: () => void
}

export function ChatPane({ docPath, editor, bridgeRef, canEdit, onClose }: Props) {
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [showSetup, setShowSetup] = useState(false)
  const [convo, setConvo] = useState<Conversation>({ turns: [], history: [] })
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [selection, setSelection] = useState('')
  const abortRef = useRef<AbortController | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    api.aiStatus().then(setStatus).catch(() => setStatus(null))
  }, [])

  // Switch conversations with the doc.
  useEffect(() => {
    abortRef.current?.abort()
    setConvo((docPath && conversations.get(docPath)) || { turns: [], history: [] })
    setSelection('')
  }, [docPath])

  // Remember the last text selected in the doc, so "this" can refer to it.
  useEffect(() => {
    if (!editor) return
    const onSel = () => {
      const { from, to, empty } = editor.state.selection
      if (!empty) setSelection(editor.state.doc.textBetween(from, to, '\n').slice(0, 4000))
    }
    editor.on('selectionUpdate', onSel)
    return () => {
      editor.off('selectionUpdate', onSel)
    }
  }, [editor])

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [convo])

  useEffect(() => () => abortRef.current?.abort(), [])

  const update = (fn: (c: Conversation) => Conversation) =>
    setConvo((c) => {
      const next = fn(c)
      if (docPath) conversations.set(docPath, next)
      return next
    })

  const patchLast = (fn: (t: Extract<Turn, { role: 'assistant' }>) => Turn) =>
    update((c) => {
      const turns = [...c.turns]
      const last = turns[turns.length - 1]
      if (last?.role === 'assistant') turns[turns.length - 1] = fn(last)
      return { ...c, turns }
    })

  const send = async (text: string) => {
    const message = text.trim()
    if (!message || busy || !docPath) return
    const sel = selection
    setSelection('') // sent with this message; it may not exist after the edit
    setInput('')
    setBusy(true)
    const controller = new AbortController()
    abortRef.current = controller
    const userMsg: ApiMessage = { role: 'user', content: message }
    const before = convo.history
    update((c) => ({
      turns: [...c.turns, { role: 'user', text: message, selection: sel || undefined }, { role: 'assistant', parts: [], done: false }],
      history: c.history,
    }))
    try {
      const history = await runTurn({
        history: [...before, userMsg],
        bridge: () => bridgeRef.current,
        docName: docPath,
        selection: sel,
        signal: controller.signal,
        callbacks: {
          onText: (d) =>
            patchLast((t) => {
              const last = t.parts[t.parts.length - 1]
              return last?.kind === 'text'
                ? { ...t, parts: [...t.parts.slice(0, -1), { kind: 'text', text: last.text + d }] }
                : { ...t, parts: [...t.parts, { kind: 'text', text: d }] }
            }),
          onAction: (r) => patchLast((t) => ({ ...t, parts: [...t.parts, { kind: 'action', result: r }] })),
        },
      })
      update((c) => ({ ...c, history }))
      patchLast((t) => ({ ...t, done: true }))
    } catch (err) {
      const stopped = controller.signal.aborted
      // Keep the user's message so the model has it next time, even if this reply failed.
      update((c) => ({ ...c, history: [...before, userMsg] }))
      patchLast((t) => ({ ...t, done: true, error: stopped ? 'Stopped.' : (err as Error).message }))
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  const clear = () => {
    abortRef.current?.abort()
    const empty = { turns: [], history: [] }
    if (docPath) conversations.set(docPath, empty)
    setConvo(empty)
  }

  const ready = !!status?.reachable && !!status.model
  const setup = showSetup || (status !== null && !ready)

  return (
    <aside className="chat-pane" aria-label="Ink Agent">
      <div className="chat-head">
        <Sparkles size={16} />
        <span className="chat-title">Ink Agent</span>
        {status?.model && !setup && <span className="chat-model">{status.model}</span>}
        <div className="chat-head-actions">
          {convo.turns.length > 0 && !setup && (
            <button className="icon-btn" title="Clear conversation" onClick={clear}>
              <Trash2 size={15} />
            </button>
          )}
          <button
            className={`icon-btn${showSetup ? ' is-on' : ''}`}
            title="Model settings"
            aria-pressed={showSetup}
            onClick={() => setShowSetup((s) => !s)}
          >
            <Settings2 size={16} />
          </button>
          <button className="icon-btn" title="Close Ink Agent" onClick={onClose}>
            <X size={17} />
          </button>
        </div>
      </div>

      {setup ? (
        <ModelSetup
          status={status}
          onChange={(s) => {
            setStatus(s)
            if (s.reachable && s.model) setShowSetup(false)
          }}
        />
      ) : (
        <>
          <div className="chat-list" ref={listRef}>
            {convo.turns.length === 0 && (
              <div className="chat-empty">
                <p>Ask about this doc, or have Ink Agent write and edit it. Edits can be undone with Ctrl+Z.</p>
                {SUGGESTIONS.map((s) => (
                  <button key={s} className="chat-suggestion" onClick={() => void send(s)} disabled={!docPath}>
                    {s}
                  </button>
                ))}
              </div>
            )}
            {convo.turns.map((t, i) =>
              t.role === 'user' ? (
                <div key={i} className="chat-user">
                  {t.selection && <div className="chat-quote">“{clip(t.selection, 120)}”</div>}
                  {t.text}
                </div>
              ) : (
                <div key={i} className="chat-assistant">
                  {t.parts.map((part, j) =>
                    part.kind === 'text' ? (
                      part.text.trim() && (
                        <div key={j} className="chat-text">
                          {renderText(part.text)}
                        </div>
                      )
                    ) : (
                      <div key={j} className={`chat-action${part.result.ok ? '' : ' is-failed'}`}>
                        {!part.result.ok ? (
                          <AlertCircle size={13} />
                        ) : part.result.label.startsWith('Commented') ? (
                          <MessageSquare size={13} />
                        ) : (
                          <PenLine size={13} />
                        )}
                        <span>{part.result.label}</span>
                      </div>
                    ),
                  )}
                  {!t.done && t.parts.length === 0 && (
                    <div className="chat-thinking">
                      <Loader2 size={14} className="spin" /> Thinking…
                    </div>
                  )}
                  {t.error && <div className="chat-error">{t.error}</div>}
                </div>
              ),
            )}
          </div>

          <form
            className="chat-composer"
            onSubmit={(e) => {
              e.preventDefault()
              void send(input)
            }}
          >
            {!canEdit && <div className="chat-note">Switch to Formatted to let Ink Agent edit.</div>}
            {selection && (
              <div className="chat-selection">
                <span>“{clip(selection, 80)}”</span>
                <button type="button" title="Don't include the selection" onClick={() => setSelection('')}>
                  <X size={12} />
                </button>
              </div>
            )}
            <div className="chat-input-row">
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                placeholder={docPath ? 'Ask or tell Ink Agent…' : 'Open a doc first'}
                disabled={!docPath}
                onChange={(e) => {
                  setInput(e.target.value)
                  e.target.style.height = 'auto'
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void send(input)
                  }
                }}
                aria-label="Message Ink Agent"
              />
              {busy ? (
                <button type="button" className="chat-send" title="Stop" onClick={() => abortRef.current?.abort()}>
                  <Square size={13} fill="currentColor" />
                </button>
              ) : (
                <button type="submit" className="chat-send" title="Send (Enter)" disabled={!input.trim() || !docPath}>
                  <ArrowUp size={16} />
                </button>
              )}
            </div>
          </form>
        </>
      )}
    </aside>
  )
}

function ModelSetup({ status, onChange }: { status: AiStatus | null; onChange: (s: AiStatus) => void }) {
  const [baseUrl, setBaseUrl] = useState(status?.baseUrl ?? 'http://localhost:11434/v1')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (status) setBaseUrl(status.baseUrl)
  }, [status?.baseUrl]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (patch: { baseUrl?: string; model?: string }) => {
    setBusy(true)
    setError(null)
    try {
      onChange(await api.saveAi(patch))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="chat-setup">
      <p>
        Ink Agent runs on a model on your own computer, so your docs never leave it. Install{' '}
        <strong>Ollama</strong> from ollama.com, then download a model, for example:
      </p>
      <pre>ollama pull qwen2.5:7b</pre>

      <label className="field-label" htmlFor="ai-url">
        Model server
      </label>
      <div className="folder-row">
        <input
          id="ai-url"
          className="text-input mono"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void save({ baseUrl })}
          spellCheck={false}
        />
        <button className="btn" onClick={() => void save({ baseUrl })} disabled={busy}>
          {busy ? <Loader2 size={14} className="spin" /> : 'Connect'}
        </button>
      </div>
      <p className="field-hint">Ollama uses http://localhost:11434/v1, LM Studio http://localhost:1234/v1.</p>

      {status?.reachable ? (
        <>
          <label className="field-label" htmlFor="ai-model">
            Model
          </label>
          {status.models.length ? (
            <select
              id="ai-model"
              className="text-input"
              value={status.model}
              onChange={(e) => void save({ model: e.target.value })}
            >
              <option value="" disabled>
                Choose a model…
              </option>
              {status.models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          ) : (
            <p className="field-hint">Connected, but no models are installed yet. Run the command above.</p>
          )}
          {status.model && (
            <p className="field-ok">
              <Check size={14} /> Ready
            </p>
          )}
        </>
      ) : (
        status?.error && <p className="field-error">{status.error}</p>
      )}
      {error && <p className="field-error">{error}</p>}
    </div>
  )
}

function clip(s: string, n: number) {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

/** Just enough Markdown for chat replies: paragraphs, bullet and numbered lists, bold and code. */
function renderText(text: string): ReactNode {
  const blocks = text.trim().split(/\n{2,}/)
  return blocks.map((block, i) => {
    const lines = block.split('\n')
    if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
      return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-*]\s+/, ''))}</li>)}</ul>
    }
    if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
      return <ol key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*\d+[.)]\s+/, ''))}</li>)}</ol>
    }
    return (
      <p key={i}>
        {lines.map((l, j) => (
          <Fragment key={j}>
            {j > 0 && <br />}
            {inline(l.replace(/^#+\s+/, ''))}
          </Fragment>
        ))}
      </p>
    )
  })
}

function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>
    return part
  })
}
