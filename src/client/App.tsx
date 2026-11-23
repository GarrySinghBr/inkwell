import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  FileText,
  Loader2,
  Monitor,
  Moon,
  PanelLeft,
  PenLine,
  Sun,
} from 'lucide-react'
import type { Editor } from '@tiptap/react'
import { api, type LoadedDoc, type Workspace } from './api'
import { BlockPicker } from './BlockPicker'
import { DocEditor, type SaveStatus } from './DocEditor'
import { useTheme } from './theme'

const SIDEBAR_KEY = 'inkwell:sidebar'

function docFromUrl(): string | null {
  return new URLSearchParams(location.search).get('doc')
}

function readSidebarOpen(): boolean {
  // On narrow screens the sidebar covers the page, so always start closed.
  if (window.innerWidth < 900) return false
  try {
    const v = localStorage.getItem(SIDEBAR_KEY)
    if (v !== null) return v === 'open'
  } catch {
    // storage unavailable
  }
  return window.innerWidth >= 900
}

export function App() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [current, setCurrent] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<LoadedDoc | null>(null)
  const [loadVersion, setLoadVersion] = useState(0)
  const [status, setStatus] = useState<SaveStatus>('saved')
  const [sidebarOpen, setSidebarOpen] = useState(readSidebarOpen)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [topbarSlot, setTopbarSlot] = useState<HTMLDivElement | null>(null)

  const setCommentCount = useCallback((path: string, open: number) => {
    setWorkspace((ws) =>
      ws && {
        ...ws,
        files: ws.files.map((f) => (f.path === path && f.openComments !== open ? { ...f, openComments: open } : f)),
      },
    )
  }, [])
  const flushRef = useRef<(() => Promise<void>) | null>(null)
  const theme = useTheme()

  useEffect(() => {
    api
      .workspace()
      .then((ws) => {
        setWorkspace(ws)
        const fromUrl = docFromUrl()
        const pick =
          (fromUrl && ws.files.some((f) => f.path === fromUrl) && fromUrl) ||
          ws.initialDoc ||
          ws.files[0]?.path ||
          null
        setCurrent(pick)
        if (pick) history.replaceState(null, '', `?doc=${encodeURIComponent(pick)}`)
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  useEffect(() => {
    if (!current) return
    let cancelled = false
    setLoaded(null)
    api
      .load(current)
      .then((doc) => !cancelled && setLoaded(doc))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [current, loadVersion])

  useEffect(() => {
    const name = current?.split('/').pop()
    document.title = name ? `${name} · Inkwell` : 'Inkwell'
  }, [current])

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, sidebarOpen ? 'open' : 'closed')
    } catch {
      // storage unavailable
    }
  }, [sidebarOpen])

  const openDoc = useCallback(
    async (path: string, push = true) => {
      if (path === current) return
      await flushRef.current?.()
      setCurrent(path)
      setError(null)
      if (push) history.pushState(null, '', `?doc=${encodeURIComponent(path)}`)
      if (window.innerWidth < 900) setSidebarOpen(false)
    },
    [current],
  )

  useEffect(() => {
    const onPop = () => {
      const doc = docFromUrl()
      if (doc) void openDoc(doc, false)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [openDoc])


  const ThemeIcon = theme.pref === 'light' ? Sun : theme.pref === 'dark' ? Moon : Monitor
  const themeLabel = theme.pref === 'system' ? 'System theme' : theme.pref === 'light' ? 'Light' : 'Dark'

  return (
    <div className={`app ${sidebarOpen ? 'sidebar-open' : ''}`}>
      <aside className="sidebar" aria-label="Documents">
        <div className="sidebar-head">
          <div className="brand">
            <PenLine size={18} />
            <span>Inkwell</span>
          </div>
          <button className="icon-btn" title="Close sidebar" onClick={() => setSidebarOpen(false)}>
            <PanelLeft size={18} />
          </button>
        </div>

        {workspace && (
          <nav className="file-list">
            <div className="section-label" title={workspace.root}>
              {workspace.name}
            </div>
            {workspace.files.length === 0 && <div className="empty-note">No Markdown files here yet.</div>}
            {workspace.files.map((f) => {
              const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''
              return (
                <button
                  key={f.path}
                  className={`file-item ${f.path === current ? 'is-active' : ''}`}
                  onClick={() => void openDoc(f.path)}
                  title={f.path}
                >
                  <FileText size={15} />
                  <span className="file-name">{f.name.replace(/\.(md|markdown)$/i, '')}</span>
                  {dir && <span className="file-dir">{dir}</span>}
                  {f.openComments > 0 && (
                    <span className="file-count" title={`${f.openComments} open comment${f.openComments === 1 ? '' : 's'}`}>
                      {f.openComments}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        )}

        <div className="sidebar-foot">
          <button className="file-item" onClick={theme.cycle} title="Switch theme">
            <ThemeIcon size={15} />
            <span className="file-name">{themeLabel}</span>
          </button>
        </div>
      </aside>
      <div className="scrim" onClick={() => setSidebarOpen(false)} />

      <main className="main">
        <header className="topbar">
          {!sidebarOpen && (
            <button className="icon-btn" title="Open sidebar" onClick={() => setSidebarOpen(true)}>
              <PanelLeft size={18} />
            </button>
          )}
          <div className="doc-path">{current ?? ''}</div>
          {editor && !editor.isDestroyed && <BlockPicker editor={editor} />}
          <div className="topbar-slot" ref={setTopbarSlot} />
          {current && <StatusPill status={status} />}
        </header>

        <div className="scroll">
          <div className="page">
            {error && <div className="banner">{error}</div>}
            {!error && workspace && workspace.files.length === 0 && (
              <div className="empty-state">
                <h2>Nothing to edit yet</h2>
                <p>
                  Add a <code>.md</code> file to <code>{workspace.root}</code>, or run{' '}
                  <code>inkwell my-doc.md</code> to create one.
                </p>
              </div>
            )}
            {loaded && (
              <DocEditor
                key={`${loaded.path}:${loadVersion}`}
                doc={loaded}
                onStatus={setStatus}
                flushRef={flushRef}
                onReload={() => setLoadVersion((v) => v + 1)}
                onEditor={setEditor}
                topbarSlot={topbarSlot}
                onCommentCount={(n) => setCommentCount(loaded.path, n)}
              />
            )}
          </div>
        </div>
      </main>

    </div>
  )
}

function StatusPill({ status }: { status: SaveStatus }) {
  const map = {
    saved: { icon: <Check size={14} />, text: 'Saved' },
    saving: { icon: <Loader2 size={14} className="spin" />, text: 'Saving…' },
    unsaved: { icon: <span className="dot" />, text: 'Edited' },
    error: { icon: <AlertCircle size={14} />, text: "Couldn't save" },
    conflict: { icon: <AlertCircle size={14} />, text: 'Changed on disk' },
  }[status]
  return (
    <div className={`status status-${status}`} aria-live="polite">
      {map.icon}
      <span>{map.text}</span>
    </div>
  )
}
