import { forwardRef, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Check, Pilcrow, RotateCcw, Trash2, X } from 'lucide-react'
import type { Thread } from '../api'

interface ThreadCardProps {
  /** Omit for a new, unsaved comment. */
  thread?: Thread
  kind: 'text' | 'block'
  /** The text the thread points at, as it reads now. */
  quote: string
  active: boolean
  detached?: boolean
  style?: CSSProperties
  onActivate: () => void
  onSubmit: (body: string) => void
  onCancel?: () => void
  onResolve?: () => void
  onReopen?: () => void
  onDelete?: () => void
  onDeleteComment?: (commentId: string) => void
}

export const ThreadCard = forwardRef<HTMLDivElement, ThreadCardProps>(function ThreadCard(props, ref) {
  const { thread, kind, quote, active, detached, style } = props
  const isDraft = !thread
  const resolved = thread?.status === 'resolved'
  // Deleting takes two clicks: the trash icon arms it, then "Delete" confirms.
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    if (!active) setConfirmDelete(false)
  }, [active])

  return (
    <div
      ref={ref}
      style={style}
      className={`thread-card${active ? ' is-active' : ''}${isDraft ? ' is-draft' : ''}${resolved ? ' is-resolved' : ''}`}
      onMouseDown={(e) => {
        if (!active && !(e.target as HTMLElement).closest('button, textarea')) props.onActivate()
      }}
      onFocus={() => !active && props.onActivate()}
      // Reachable with Tab: focusing a card opens it, like clicking it.
      tabIndex={0}
      role="group"
      aria-label={`${isDraft ? 'New comment' : kind === 'block' ? 'Note' : 'Comment'} on: ${quote || 'empty text'}`}
    >
      <div className="thread-head">
        <div className="thread-quote" title={quote}>
          {kind === 'block' && <Pilcrow size={12} />}
          <span>{quote || 'Empty'}</span>
        </div>
        {thread && confirmDelete && (
          <div className="thread-actions is-confirming">
            <button
              type="button"
              className="mini-btn mini-danger"
              autoFocus
              onClick={props.onDelete}
              onKeyDown={(e) => e.key === 'Escape' && setConfirmDelete(false)}
            >
              Delete
            </button>
            <button type="button" className="mini-btn" title="Keep it" onClick={() => setConfirmDelete(false)}>
              <X size={14} />
            </button>
          </div>
        )}
        {thread && !confirmDelete && (
          <div className="thread-actions">
            {resolved ? (
              <button type="button" className="mini-btn" title="Reopen" onClick={props.onReopen}>
                <RotateCcw size={14} />
              </button>
            ) : (
              <button type="button" className="mini-btn" title="Resolve" onClick={props.onResolve}>
                <Check size={15} />
              </button>
            )}
            <button type="button" className="mini-btn" title="Delete thread" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={14} />
            </button>
          </div>
        )}
      </div>

      {detached && <div className="thread-note">The text this was on has been removed.</div>}
      {resolved && thread?.resolvedAt && <div className="thread-note">Resolved {timeAgo(thread.resolvedAt)}</div>}

      {thread?.comments.map((c) => (
        <div className="comment" key={c.id}>
          <div className="comment-body">{c.body}</div>
          <div className="comment-meta">
            {c.author && (
              <span className={`comment-author${c.author.type === 'ai' ? ' is-ai' : ''}`}>
                {c.author.name}
                {c.author.type === 'ai' && <span className="ai-badge">AI</span>}
              </span>
            )}
            <span title={new Date(c.createdAt).toLocaleString()}>{timeAgo(c.createdAt)}</span>
            {thread.comments.length > 1 && (
              <button
                type="button"
                className="mini-btn comment-delete"
                title="Delete reply"
                onClick={() => props.onDeleteComment?.(c.id)}
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      ))}

      {isDraft ? (
        <Composer
          autoFocus
          placeholder={kind === 'block' ? 'Add a note…' : 'Add a comment…'}
          submitLabel="Comment"
          onSubmit={props.onSubmit}
          onCancel={props.onCancel}
        />
      ) : (
        active && !resolved && <Composer placeholder="Reply…" submitLabel="Reply" onSubmit={props.onSubmit} />
      )}
    </div>
  )
})

function Composer({
  placeholder,
  submitLabel,
  autoFocus,
  onSubmit,
  onCancel,
}: {
  placeholder: string
  submitLabel: string
  autoFocus?: boolean
  onSubmit: (body: string) => void
  onCancel?: () => void
}) {
  const [value, setValue] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (autoFocus) ref.current?.focus({ preventScroll: true })
  }, [autoFocus])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])

  const submit = () => {
    const body = value.trim()
    if (!body) return
    onSubmit(body)
    setValue('')
  }

  return (
    <div className="composer">
      <textarea
        ref={ref}
        rows={1}
        value={value}
        placeholder={placeholder}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            submit()
          } else if (e.key === 'Escape' && onCancel) {
            e.preventDefault()
            onCancel()
          }
        }}
      />
      {(value.trim() || onCancel) && (
        <div className="composer-actions">
          {onCancel && (
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
          )}
          <button type="button" className="btn btn-primary" disabled={!value.trim()} onClick={submit}>
            {submitLabel}
          </button>
        </div>
      )}
    </div>
  )
}

export function timeAgo(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000
  if (diff < 45) return 'just now'
  if (diff < 3600) return `${Math.round(diff / 60)}m ago`
  if (diff < 86400) return `${Math.round(diff / 3600)}h ago`
  if (diff < 172800) return 'yesterday'
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
