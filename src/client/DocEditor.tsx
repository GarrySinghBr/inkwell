import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject } from 'react'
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
import { api, ConflictError, MissingError, type LoadedDoc } from './api'
import { joinMarkdown, splitMarkdown, type MarkdownEnvelope } from './markdown'
import { BlankLineParagraph } from './paragraph'
import type { DocBridge } from './ai/tools'
import { SlashCommand } from './SlashCommand'
import { CommentRail } from './comments/CommentRail'
import { CommentsPanel } from './comments/CommentsPanel'
import { Comments, getRanges, type CommentsController } from './comments/plugin'
import { useComments } from './comments/useComments'

/** Below this width there's no room beside the text, so comments live in the slide-out panel. */
const RAIL_MIN_WIDTH = 860

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'error' | 'conflict' | 'deleted'

/** 'rich': the formatted editor. 'source': the file's plain Markdown text. */
export type ViewMode = 'rich' | 'source'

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
  /** Put on new comments and replies. */
  authorName: string
  /** Filled in by this component so the assistant can edit the doc (null in the Markdown view). */
  bridgeRef: MutableRefObject<DocBridge | null>
  /** Which view to open in; the toggle in the top bar switches it. */
  initialMode: ViewMode
  onModeChange: (mode: ViewMode) => void
}

export function DocEditor({ doc, autoFocus, onStatus, flushRef, onReload, onEditor, topbarSlot, onCommentCount, authorName, bridgeRef, initialMode, onModeChange }: Props) {
  // Front matter and line endings, kept aside while the body is edited (updated when the raw
  // Markdown view changes them).
  const envelope = useRef<MarkdownEnvelope>(null!)
  envelope.current ??= splitMarkdown(doc.content)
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

  const [mode, setModeState] = useState<ViewMode>(initialMode)
  const modeRef = useRef(mode)
  const [source, setSourceState] = useState(doc.content)
  const sourceRef = useRef(doc.content)
  /** The file's text as last read from or written to disk. */
  const disk = useRef(doc.content)
  const setSource = (text: string) => {
    sourceRef.current = text
    setSourceState(text)
  }

  const setStatus = (s: SaveStatus) => {
    setStatusState(s)
    onStatus(s)
  }

  // In the raw view the text is saved exactly as typed; in the formatted view it's serialized.
  const currentMarkdown = () =>
    modeRef.current === 'source'
      ? sourceRef.current
      : joinMarkdown(envelope.current, editorRef.current?.getMarkdown() ?? '')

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
        disk.current = content
        if (currentMarkdown() === content) setStatus('saved')
        else scheduleSave()
      })
      .catch((err) => {
        if (err instanceof ConflictError) setStatus('conflict')
        else if (err instanceof MissingError) setStatus('deleted')
        else {
          setStatus('error')
          console.error(err)
        }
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
    if (status === 'conflict' || status === 'deleted') return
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
        paragraph: false, // replaced by BlankLineParagraph
      }),
      BlankLineParagraph,
      Markdown.configure({ indentation: { style: 'space', size: 2 } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false } }),
      Placeholder.configure({ placeholder: "Start writing, or type '/' for headings, lists and more…" }),
      SlashCommand,
      Comments.configure({ controller: commentsController }),
    ],
    content: envelope.current.body,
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
    enabled: mode === 'rich',
    authorName,
    onOpenCount: onCommentCount,
  })
  const openCount = comments.threads.filter((t) => t.status === 'open').length
  bridgeRef.current = editor && !editor.isDestroyed && mode === 'rich' ? { editor, addComment: comments.addComment } : null
  useEffect(() => () => void (bridgeRef.current = null), [bridgeRef])

  const switchMode = async (next: ViewMode) => {
    const editor = editorRef.current
    if (next === modeRef.current || !editor || editor.isDestroyed) return
    await save()
    const unsaved = currentMarkdown() !== lastSaved.current
    if (next === 'source') {
      // Show the file as it is on disk, unless there are edits that couldn't be saved.
      const text = unsaved ? currentMarkdown() : disk.current
      comments.freeze()
      setSource(text)
      if (!unsaved) lastSaved.current = text
    } else {
      const env = splitMarkdown(sourceRef.current)
      envelope.current = env
      editor.commands.setContent(env.body, { contentType: 'markdown', emitUpdate: false })
      comments.relocate()
      // Switching back alone shouldn't rewrite the file in the editor's normalized style.
      if (!unsaved) lastSaved.current = joinMarkdown(env, editor.getMarkdown())
    }
    modeRef.current = next
    setModeState(next)
    onModeChange(next)
    if (unsaved) onChange.current()
  }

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
      {status === 'deleted' && (
        <div className="banner" role="alert">
          <span>This file was deleted outside Inkwell. Your text is still here.</span>
          <div className="banner-actions">
            <button className="btn btn-primary" onClick={() => void save(true)}>
              Save it again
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
          {mode === 'source' && (
            <SourceView
              value={source}
              onChange={(text) => {
                setSource(text)
                onChange.current()
              }}
            />
          )}
          <div hidden={mode === 'source'}>
            {editor && <FormatMenu editor={editor} onComment={comments.startDraftHere} />}
            <EditorContent editor={editor} className="editor" />
          </div>
        </div>
        {mode === 'rich' && wide && editor && comments.ready && (
          <CommentRail editor={editor} comments={comments} layoutEl={layoutEl} />
        )}
      </div>

      {mode === 'rich' && editor && comments.ready && (
        <CommentsPanel editor={editor} comments={comments} wide={wide} reveal={reveal} />
      )}

      {topbarSlot &&
        createPortal(
          <>
            <div className="mode-toggle" role="radiogroup" aria-label="View">
              <button
                role="radio"
                aria-checked={mode === 'rich'}
                className={mode === 'rich' ? 'is-selected' : ''}
                title="Formatted view"
                onClick={() => void switchMode('rich')}
              >
                Formatted
              </button>
              <button
                role="radio"
                aria-checked={mode === 'source'}
                className={mode === 'source' ? 'is-selected' : ''}
                title="The file's plain Markdown"
                onClick={() => void switchMode('source')}
              >
                Markdown
              </button>
            </div>
            {mode === 'rich' && (
              <button
                type="button"
                className={`icon-btn comments-btn${comments.panelOpen ? ' is-on' : ''}`}
                title="All comments"
                aria-pressed={comments.panelOpen}
                onClick={() => comments.setPanelOpen(!comments.panelOpen)}
              >
                <MessageSquare size={17} />
                {openCount > 0 && <span>{openCount}</span>}
              </button>
            )}
          </>,
          topbarSlot,
        )}
    </div>
  )
}

/** The file's plain Markdown, edited as text. Grows with its content; Tab indents. */
function SourceView({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    e.currentTarget.setRangeText('  ', e.currentTarget.selectionStart, e.currentTarget.selectionEnd, 'end')
    onChange(e.currentTarget.value)
  }

  return (
    <textarea
      ref={ref}
      className="source-view"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      spellCheck={false}
      aria-label="Markdown source"
    />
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

  // Editing a link swaps the buttons for a URL field (null = not editing).
  const [linkDraft, setLinkDraft] = useState<string | null>(null)
  const hadLink = useRef(false)
  useEffect(() => {
    const close = () => setLinkDraft(null)
    editor.on('selectionUpdate', close)
    return () => {
      editor.off('selectionUpdate', close)
    }
  }, [editor])
  const setLink = () => {
    const prev = editor.getAttributes('link').href as string | undefined
    hadLink.current = !!prev
    setLinkDraft(prev ?? '')
  }
  const applyLink = (href: string) => {
    setLinkDraft(null)
    if (href.trim() === '') chain().extendMarkRange('link').unsetLink().run()
    else chain().extendMarkRange('link').setLink({ href: href.trim() }).run()
  }
  const cancelLink = () => {
    setLinkDraft(null)
    editor.commands.focus()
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
  ] as const

  return (
    <BubbleMenu editor={editor} className="bubble" shouldShow={shouldShowMenu}>
      {linkDraft !== null ? (
        <form
          className="bubble-link"
          onSubmit={(e) => {
            e.preventDefault()
            applyLink(linkDraft)
          }}
        >
          <input
            autoFocus
            value={linkDraft}
            placeholder="Paste or type a link"
            aria-label="Link address"
            onChange={(e) => setLinkDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                cancelLink()
              }
            }}
          />
          <button type="submit" className="bubble-text-btn">
            Apply
          </button>
          {hadLink.current && (
            <button type="button" className="bubble-text-btn" onClick={() => applyLink('')}>
              Remove
            </button>
          )}
        </form>
      ) : (
        items.map((item, i) =>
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
        )
      )}
      {linkDraft === null && (
        // Commenting is what Inkwell is for, so it gets a word, not just an icon.
        <button
          type="button"
          className="bubble-comment"
          title="Comment (Ctrl+Alt+M)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onComment}
        >
          <MessageSquarePlus size={15} strokeWidth={2} />
          <span>Comment</span>
        </button>
      )}
    </BubbleMenu>
  )
}
