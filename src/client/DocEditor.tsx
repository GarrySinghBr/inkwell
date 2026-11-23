import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { createPortal } from 'react-dom'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import { BubbleMenu, type BubbleMenuProps } from '@tiptap/react/menus'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import {
  Bold,
  Code,
  Heading2,
  Heading3,
  Italic,
  Link2,
  MessageSquare,
  MessageSquarePlus,
  Quote,
  Strikethrough,
} from 'lucide-react'
import { api, ConflictError, type LoadedDoc } from './api'
import { joinMarkdown, splitMarkdown } from './markdown'
import { SlashCommand } from './SlashCommand'
import { CommentRail } from './comments/CommentRail'
import { CommentsPanel } from './comments/CommentsPanel'
import { Comments, getRanges, type CommentsController } from './comments/plugin'
import { useComments } from './comments/useComments'

/** Below this width there's no room beside the text, so comments live in the slide-out panel. */
const RAIL_MIN_WIDTH = 860

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'error' | 'conflict'

const AUTOSAVE_DELAY_MS = 800

interface Props {
  doc: LoadedDoc
  /** Put the cursor in the doc straight away (a doc that was just created). */
  autoFocus?: boolean
  onStatus: (status: SaveStatus) => void
  /** Filled in by this component: saves any pending changes immediately. */
  flushRef: MutableRefObject<(() => Promise<void>) | null>
  /** Asks the parent to re-read the file from disk (discarding local edits). */
  onReload: () => void
  /** Hands the live editor to the parent (for the top-bar block picker). */
  onEditor: (editor: Editor | null) => void
  /** Top-bar spot for the comments button. */
  topbarSlot: HTMLElement | null
  onCommentCount: (open: number) => void
}

export function DocEditor({ doc, autoFocus, onStatus, flushRef, onReload, onEditor, topbarSlot, onCommentCount }: Props) {
  const envelope = useMemo(() => splitMarkdown(doc.content), [doc.content])
  const [status, setStatusState] = useState<SaveStatus>('saved')

  const mtime = useRef<number | null>(doc.mtime)
  const lastSaved = useRef<string>('')
  const timer = useRef<number | undefined>(undefined)
  const inflight = useRef<Promise<void> | null>(null)
  const editorRef = useRef<Editor | null>(null)
  const commentsController = useRef<CommentsController | null>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const [layoutEl, setLayoutEl] = useState<HTMLDivElement | null>(null)
  const [wide, setWide] = useState(true)

  const setStatus = (s: SaveStatus) => {
    setStatusState(s)
    onStatus(s)
  }

  const currentMarkdown = () => joinMarkdown(envelope, editorRef.current?.getMarkdown() ?? '')

  async function save(force = false): Promise<void> {
    window.clearTimeout(timer.current)
    if (inflight.current) await inflight.current
    const editor = editorRef.current
    if (!editor || editor.isDestroyed) return
    const content = currentMarkdown()
    if (content === lastSaved.current && !force) return setStatus('saved')

    setStatus('saving')
    inflight.current = api
      .save(doc.path, content, force ? null : mtime.current)
      .then((res) => {
        mtime.current = res.mtime
        lastSaved.current = content
        if (currentMarkdown() === content) setStatus('saved')
        else scheduleSave()
      })
      .catch((err) => {
        setStatus(err instanceof ConflictError ? 'conflict' : 'error')
        if (!(err instanceof ConflictError)) console.error(err)
      })
      .finally(() => {
        inflight.current = null
      })
    await inflight.current
  }

  function scheduleSave() {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void save(), AUTOSAVE_DELAY_MS)
  }

  // Latest-closure handle for the editor callback, which TipTap captures once.
  const onChange = useRef(() => {})
  onChange.current = () => {
    if (status === 'conflict') return
    if (currentMarkdown() === lastSaved.current) {
      window.clearTimeout(timer.current)
      setStatus('saved')
    } else {
      setStatus('unsaved')
      scheduleSave()
    }
  }

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        underline: false, // no Markdown syntax for underline
        link: { openOnClick: false, autolink: true },
        // Don't add an empty paragraph after a final heading, table or code block. A new line
        // appears only when you press Enter (or arrow down out of a block at the end).
        trailingNode: false,
      }),
      Markdown.configure({ indentation: { style: 'space', size: 2 } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false } }),
      Placeholder.configure({ placeholder: "Start writing, or type '/' for headings, lists and more…" }),
      SlashCommand,
      Comments.configure({ controller: commentsController }),
    ],
    content: envelope.body,
    contentType: 'markdown',
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: { attributes: { class: 'prose', spellcheck: 'true' } },
    onUpdate: () => onChange.current(),
  })

  useEffect(() => {
    editorRef.current = editor
    // Baseline is the normalized Markdown, so merely opening a file never rewrites it.
    lastSaved.current = currentMarkdown()
    setStatus('saved')
    onEditor(editor)
    // A new doc: put the cursor at the end of its title.
    const first = editor.state.doc.firstChild
    if (autoFocus && first) editor.chain().focus().setTextSelection(first.nodeSize - 1).run()
    return () => onEditor(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])

  useEffect(() => {
    flushRef.current = async () => {
      await save()
      await comments.flush()
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void save()
      }
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (currentMarkdown() !== lastSaved.current) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('beforeunload', onBeforeUnload)
      flushRef.current = null
    }
  })

  // Only on unmount: a pending autosave must survive re-renders.
  useEffect(() => () => window.clearTimeout(timer.current), [])

  useEffect(() => {
    const el = frameRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= RAIL_MIN_WIDTH))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const comments = useComments({
    editor,
    docPath: doc.path,
    controller: commentsController,
    wide,
    onOpenCount: onCommentCount,
  })
  const openCount = comments.threads.filter((t) => t.status === 'open').length

  const reveal = (id: string) => {
    comments.setActive(id)
    const r = editor && getRanges(editor.state).get(id)
    const scroller = frameRef.current?.closest('.scroll')
    if (!editor || !r || !scroller) return
    const top = editor.view.coordsAtPos(r.from).top - scroller.getBoundingClientRect().top
    scroller.scrollBy({ top: top - 140, behavior: 'smooth' })
  }

  return (
    <div className="doc-frame" ref={frameRef}>
      <div className={`doc-layout${wide ? ' is-wide' : ''}`} ref={setLayoutEl}>
        <div className="doc-column">
          {status === 'conflict' && (
        <div className="banner" role="alert">
          <span>This file was changed outside Inkwell since you opened it.</span>
          <div className="banner-actions">
            <button className="btn" onClick={onReload}>
              Load their version
            </button>
            <button className="btn btn-primary" onClick={() => void save(true)}>
              Keep mine
            </button>
          </div>
        </div>
      )}
      {status === 'error' && (
        <div className="banner" role="alert">
          <span>Couldn't save. Your changes are still here.</span>
          <div className="banner-actions">
            <button className="btn btn-primary" onClick={() => void save()}>
              Try again
            </button>
          </div>
        </div>
      )}
          {comments.error && (
            <div className="banner" role="alert">
              <span>{comments.error}</span>
            </div>
          )}
          {editor && <FormatMenu editor={editor} onComment={comments.startDraftHere} />}
          <EditorContent editor={editor} className="editor" />
        </div>
        {wide && editor && comments.ready && <CommentRail editor={editor} comments={comments} layoutEl={layoutEl} />}
      </div>

      {editor && comments.ready && (
        <CommentsPanel editor={editor} comments={comments} wide={wide} reveal={reveal} />
      )}

      {topbarSlot &&
        createPortal(
          <button
            type="button"
            className={`icon-btn comments-btn${comments.panelOpen ? ' is-on' : ''}`}
            title="All comments"
            aria-pressed={comments.panelOpen}
            onClick={() => comments.setPanelOpen(!comments.panelOpen)}
          >
            <MessageSquare size={17} />
            {openCount > 0 && <span>{openCount}</span>}
          </button>,
          topbarSlot,
        )}
    </div>
  )
}

// Module-level so its identity never changes: BubbleMenu dispatches an editor transaction
// whenever its props change, and a fresh function each render caused an endless update loop.
const shouldShowMenu: NonNullable<BubbleMenuProps['shouldShow']> = ({ editor, state }) =>
  !state.selection.empty && editor.isEditable && !editor.isActive('codeBlock')

function FormatMenu({ editor, onComment }: { editor: Editor; onComment: () => void }) {
  // Re-render only when an active-format flag actually changes, not on every keystroke.
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      blockquote: e.isActive('blockquote'),
    }),
  })

  const chain = () => editor.chain().focus()
  const setLink = () => {
    const prev = editor.getAttributes('link').href as string | undefined
    const href = window.prompt('Link URL', prev ?? 'https://')
    if (href === null) return
    if (href.trim() === '') chain().extendMarkRange('link').unsetLink().run()
    else chain().extendMarkRange('link').setLink({ href: href.trim() }).run()
  }

  const items = [
    { icon: Bold, label: 'Bold (Ctrl+B)', on: active.bold, run: () => chain().toggleBold().run() },
    { icon: Italic, label: 'Italic (Ctrl+I)', on: active.italic, run: () => chain().toggleItalic().run() },
    { icon: Strikethrough, label: 'Strikethrough', on: active.strike, run: () => chain().toggleStrike().run() },
    { icon: Code, label: 'Inline code', on: active.code, run: () => chain().toggleCode().run() },
    { icon: Link2, label: 'Link', on: active.link, run: setLink },
    'sep',
    { icon: Heading2, label: 'Heading', on: active.h2, run: () => chain().toggleHeading({ level: 2 }).run() },
    { icon: Heading3, label: 'Subheading', on: active.h3, run: () => chain().toggleHeading({ level: 3 }).run() },
    { icon: Quote, label: 'Quote', on: active.blockquote, run: () => chain().toggleBlockquote().run() },
    'sep',
    { icon: MessageSquarePlus, label: 'Comment (Ctrl+Alt+M)', on: false, run: onComment },
  ] as const

  return (
    <BubbleMenu editor={editor} className="bubble" shouldShow={shouldShowMenu}>
      {items.map((item, i) =>
        item === 'sep' ? (
          <span key={i} className="bubble-sep" />
        ) : (
          <button
            key={item.label}
            type="button"
            title={item.label}
            aria-label={item.label}
            className={item.on ? 'is-active' : ''}
            onMouseDown={(e) => e.preventDefault()}
            onClick={item.run}
          >
            <item.icon size={16} strokeWidth={2} />
          </button>
        ),
      )}
    </BubbleMenu>
  )
}
