import { useEffect, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { X } from 'lucide-react'
import type { Thread } from '../api'
import { DRAFT_ID, getRanges } from './plugin'
import { ThreadCard } from './ThreadCard'
import type { CommentsApi, Filter } from './useComments'

interface Props {
  editor: Editor
  comments: CommentsApi
  /** When the side rail is showing, drafts live there instead of here. */
  wide: boolean
  /** Scrolls the doc so a thread's text is in view. */
  reveal: (id: string) => void
}

/** Slide-out list of every thread in the doc, with Open / Resolved / All filters. */
export function CommentsPanel({ editor, comments, wide, reveal }: Props) {
  const [filter, setFilter] = useState<Filter>('open')
  const [, setTick] = useState(0)

  // Keep quotes current while typing.
  useEffect(() => {
    const bump = () => setTick((t) => t + 1)
    editor.on('update', bump)
    return () => {
      editor.off('update', bump)
    }
  }, [editor])

  const ranges = getRanges(editor.state)
  const counts = {
    open: comments.threads.filter((t) => t.status === 'open').length,
    resolved: comments.threads.filter((t) => t.status === 'resolved').length,
    all: comments.threads.length,
  }
  const shown = comments.threads.filter((t) => filter === 'all' || t.status === filter)
  const placed = shown
    .filter((t) => ranges.has(t.id))
    .sort((a, b) => ranges.get(a.id)!.from - ranges.get(b.id)!.from)
  const detached = shown.filter((t) => !ranges.has(t.id))
  const draftRange = ranges.get(DRAFT_ID)

  const card = (t: Thread, isDetached = false) => {
    const r = ranges.get(t.id)
    return (
      <ThreadCard
        key={t.id}
        thread={t}
        kind={t.kind}
        quote={r ? editor.state.doc.textBetween(r.from, r.to, ' ') : t.anchor.quote}
        detached={isDetached}
        active={comments.active === t.id}
        onActivate={() => (r ? reveal(t.id) : comments.setActive(t.id))}
        onSubmit={(body) => comments.reply(t.id, body)}
        onResolve={() => comments.resolve(t.id)}
        onReopen={() => comments.reopen(t.id)}
        onDelete={() => comments.deleteThread(t.id)}
        onDeleteComment={(cid) => comments.deleteComment(t.id, cid)}
      />
    )
  }

  return (
    <aside className={`comments-panel${comments.panelOpen ? ' is-open' : ''}`} aria-label="All comments">
      <div className="panel-head">
        <span className="panel-title">Comments</span>
        <button className="icon-btn" title="Close" onClick={() => comments.setPanelOpen(false)}>
          <X size={18} />
        </button>
      </div>
      <div className="segmented" role="tablist">
        {(['open', 'resolved', 'all'] as const).map((f) => (
          <button
            key={f}
            role="tab"
            aria-selected={filter === f}
            className={filter === f ? 'is-selected' : ''}
            onClick={() => setFilter(f)}
          >
            {f === 'open' ? 'Open' : f === 'resolved' ? 'Resolved' : 'All'}
            <span className="segmented-count">{counts[f]}</span>
          </button>
        ))}
      </div>

      <div className="panel-body">
        {!wide && comments.draft && draftRange && (
          <ThreadCard
            kind={comments.draft.kind}
            quote={editor.state.doc.textBetween(draftRange.from, draftRange.to, ' ')}
            active
            onActivate={() => {}}
            onSubmit={comments.submitDraft}
            onCancel={comments.cancelDraft}
          />
        )}
        {placed.map((t) => card(t))}
        {detached.length > 0 && <div className="panel-section">Detached</div>}
        {detached.map((t) => card(t, true))}
        {shown.length === 0 && !comments.draft && (
          <div className="panel-empty">
            {filter === 'resolved' ? (
              'No resolved comments.'
            ) : (
              <>
                No comments yet. Select text and press <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>M</kbd>
                {wide ? ', or click the space beside any paragraph.' : '.'}
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
