import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { Editor } from '@tiptap/react'
import { api, MissingError, type Author, type Thread } from '../api'
import { anchorFor, buildIndex, locate } from './anchor'
import {
  commentsKey,
  DRAFT_ID,
  getRanges,
  type CommentsController,
  type CommentsMeta,
  type LiveRange,
} from './plugin'

const SAVE_DELAY_MS = 600

export type Filter = 'open' | 'resolved' | 'all'

export interface Draft {
  kind: 'text' | 'block'
}

interface Options {
  editor: Editor | null
  docPath: string
  controller: MutableRefObject<CommentsController | null>
  /** True when there's room for the side rail; otherwise new drafts open the panel. */
  wide: boolean
  /** False while the doc is shown as raw Markdown: no new comments then. */
  enabled: boolean
  /** Put on new comments and replies (left off when empty). */
  authorName: string
  onOpenCount: (count: number) => void
}

export function useComments({ editor, docPath, controller, wide, enabled, authorName, onOpenCount }: Options) {
  const me = (): Author | undefined => (authorName.trim() ? { name: authorName.trim(), type: 'person' } : undefined)
  const [threads, setThreads] = useState<Thread[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [active, setActive] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)

  const threadsRef = useRef(threads)
  threadsRef.current = threads
  const readyRef = useRef(false)
  const lastSaved = useRef('')
  const saveTimer = useRef<number | undefined>(undefined)

  const dispatch = useCallback(
    (meta: CommentsMeta) => {
      if (!editor || editor.isDestroyed) return
      editor.view.dispatch(editor.state.tr.setMeta(commentsKey, meta).setMeta('addToHistory', false))
    },
    [editor],
  )

  /** Threads with anchors refreshed from where their text is now. */
  const withLiveAnchors = useCallback(
    (list: Thread[]): Thread[] => {
      if (!editor || editor.isDestroyed) return list
      const doc = editor.state.doc
      const ranges = getRanges(editor.state)
      const idx = buildIndex(doc)
      return list.map((t) => {
        const r = ranges.get(t.id)
        return r ? { ...t, anchor: anchorFor(doc, r.from, r.to, idx) } : t
      })
    },
    [editor],
  )

  const saveNow = useCallback(async () => {
    window.clearTimeout(saveTimer.current)
    if (!readyRef.current) return
    const payload = withLiveAnchors(threadsRef.current)
    const json = JSON.stringify(payload)
    if (json === lastSaved.current) return
    try {
      await api.saveComments(docPath, payload)
      lastSaved.current = json
      setError(null)
    } catch (err) {
      if (err instanceof MissingError) return // the doc itself is gone; the editor says so
      console.error(err)
      setError("Couldn't save comments. They're still here; Inkwell will retry on your next change.")
    }
  }, [docPath, withLiveAnchors])

  const scheduleSave = useCallback(() => {
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => void saveNow(), SAVE_DELAY_MS)
  }, [saveNow])

  // Load and place threads.
  useEffect(() => {
    if (!editor) return
    let cancelled = false
    api
      .loadComments(docPath)
      .then(({ threads: loaded }) => {
        if (cancelled || editor.isDestroyed) return
        const idx = buildIndex(editor.state.doc)
        const ranges = new Map<string, LiveRange>()
        for (const t of loaded) {
          const r = locate(idx, t.anchor)
          if (r) ranges.set(t.id, { ...r, kind: t.kind })
        }
        dispatch({ type: 'reset', ranges })
        setThreads(loaded)
        lastSaved.current = JSON.stringify(withLiveAnchors(loaded))
        readyRef.current = true
        setReady(true)
      })
      .catch((err: Error) => !cancelled && setError(err.message))
    return () => {
      cancelled = true
    }
  }, [editor, docPath, dispatch, withLiveAnchors])

  // Save when threads change, or when doc edits move the text they point at.
  useEffect(() => {
    if (ready) scheduleSave()
  }, [threads, ready, scheduleSave])

  useEffect(() => {
    if (!editor) return
    const onUpdate = () => readyRef.current && scheduleSave()
    editor.on('update', onUpdate)
    return () => {
      editor.off('update', onUpdate)
    }
  }, [editor, scheduleSave])

  // Flush on unmount (switching docs).
  const saveNowRef = useRef(saveNow)
  saveNowRef.current = saveNow
  useEffect(() => () => void saveNowRef.current(), [])

  useEffect(() => {
    if (ready) onOpenCount(threads.filter((t) => t.status === 'open').length)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threads, ready])

  // Tell the editor which highlights to draw.
  useEffect(() => {
    const visible = new Set(threads.filter((t) => t.status === 'open').map((t) => t.id))
    if (draft) visible.add(DRAFT_ID)
    dispatch({ type: 'view', visible, active })
  }, [threads, active, draft, dispatch])

  // ---------- Actions ----------

  const startDraft = useCallback(
    (kind: Draft['kind'], from: number, to: number) => {
      if (!editor || !enabled || to <= from) return
      dispatch({ type: 'add', id: DRAFT_ID, range: { from, to, kind } })
      setDraft({ kind })
      setActive(DRAFT_ID)
      if (!wide) setPanelOpen(true)
    },
    [editor, dispatch, wide, enabled],
  )

  /** From the editor: comment on the selection, or note on the current paragraph if nothing is selected. */
  const startDraftHere = useCallback(() => {
    if (!editor || !ready) return
    const { from, to, empty, $from } = editor.state.selection
    if (!empty && to > from) return startDraft('text', from, to)
    if ($from.parent.isTextblock && $from.parent.content.size > 0) startDraft('block', $from.start(), $from.end())
  }, [editor, ready, startDraft])

  // Ctrl+Alt+M (Cmd+Option+M on Mac), matched on the physical key so AltGr layouts work.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.altKey && e.code === 'KeyM') {
        e.preventDefault()
        startDraftHere()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [startDraftHere])

  const cancelDraft = useCallback(() => {
    dispatch({ type: 'remove', id: DRAFT_ID })
    setDraft(null)
    setActive(null)
  }, [dispatch])

  const submitDraft = useCallback(
    (body: string) => {
      if (!editor || !draft) return
      const r = getRanges(editor.state).get(DRAFT_ID)
      if (!r) return cancelDraft()
      const now = new Date().toISOString()
      const thread: Thread = {
        id: crypto.randomUUID(),
        kind: draft.kind,
        anchor: anchorFor(editor.state.doc, r.from, r.to),
        status: 'open',
        createdAt: now,
        comments: [{ id: crypto.randomUUID(), body, createdAt: now, author: me() }],
      }
      dispatch({ type: 'remove', id: DRAFT_ID })
      dispatch({ type: 'add', id: thread.id, range: { from: r.from, to: r.to, kind: r.kind } })
      setThreads((ts) => [...ts, thread])
      setDraft(null)
      setActive(thread.id)
    },
    [editor, draft, dispatch, cancelDraft, authorName],
  )

  /** Post a finished comment on a range straight away (used by the assistant). */
  const addComment = (from: number, to: number, body: string, author: Author) => {
    if (!editor || editor.isDestroyed || to <= from) return false
    const now = new Date().toISOString()
    const thread: Thread = {
      id: crypto.randomUUID(),
      kind: 'text',
      anchor: anchorFor(editor.state.doc, from, to),
      status: 'open',
      createdAt: now,
      comments: [{ id: crypto.randomUUID(), body, createdAt: now, author }],
    }
    dispatch({ type: 'add', id: thread.id, range: { from, to, kind: 'text' } })
    setThreads((ts) => [...ts, thread])
    return true
  }

  /** Before the doc's content is replaced: record where every thread's text is right now. */
  const freeze = () => {
    if (draft) cancelDraft()
    setThreads(withLiveAnchors(threadsRef.current))
  }

  /** After the doc's content was replaced: find each thread's text again. */
  const relocate = () => {
    if (!editor || editor.isDestroyed) return
    const idx = buildIndex(editor.state.doc)
    const ranges = new Map<string, LiveRange>()
    for (const t of threadsRef.current) {
      const r = locate(idx, t.anchor)
      if (r) ranges.set(t.id, { ...r, kind: t.kind })
    }
    dispatch({ type: 'reset', ranges })
  }

  const update = (id: string, fn: (t: Thread) => Thread) => setThreads((ts) => ts.map((t) => (t.id === id ? fn(t) : t)))

  const reply = (id: string, body: string) =>
    update(id, (t) => ({
      ...t,
      comments: [...t.comments, { id: crypto.randomUUID(), body, createdAt: new Date().toISOString(), author: me() }],
    }))

  const resolve = (id: string) => {
    update(id, (t) => ({ ...t, status: 'resolved', resolvedAt: new Date().toISOString() }))
    setActive((a) => (a === id ? null : a))
  }

  const reopen = (id: string) => update(id, (t) => ({ ...t, status: 'open', resolvedAt: undefined }))

  // The card asks for a second click first (see ThreadCard).
  const deleteThread = (id: string) => {
    dispatch({ type: 'remove', id })
    setThreads((ts) => ts.filter((t) => t.id !== id))
    setActive((a) => (a === id ? null : a))
  }

  const deleteComment = (threadId: string, commentId: string) => {
    const thread = threadsRef.current.find((t) => t.id === threadId)
    if (!thread) return
    if (thread.comments.length <= 1) return deleteThread(threadId)
    update(threadId, (t) => ({ ...t, comments: t.comments.filter((c) => c.id !== commentId) }))
  }

  controller.current = {
    startDraft: startDraftHere,
    // Clicking plain text closes the active thread, but never throws away a draft.
    onClickThread: (id) => setActive((a) => id ?? (a === DRAFT_ID ? a : null)),
  }

  return {
    /** Save any pending comment changes now. */
    flush: saveNow,
    addComment,
    freeze,
    relocate,
    threads,
    ready,
    error,
    active,
    setActive,
    draft,
    panelOpen,
    setPanelOpen,
    startDraft,
    startDraftHere,
    cancelDraft,
    submitDraft,
    reply,
    resolve,
    reopen,
    deleteThread,
    deleteComment,
  }
}

export type CommentsApi = ReturnType<typeof useComments>
