import { useEffect, useState } from 'react'
import { ArrowUp, Check, Folder, FolderOpen, Monitor, Moon, Sun } from 'lucide-react'
import { api, type FolderListing, type Settings } from './api'
import { Modal } from './Modal'
import type { ThemePref } from './theme'

interface Props {
  theme: { pref: ThemePref; setPref: (p: ThemePref) => void }
  onClose: () => void
  /** Called before the folder changes: save the open doc while its path still means the old folder. */
  onBeforeChange: () => Promise<void>
  /** Called after the docs folder changes, so the app can switch to it. */
  onFolderChanged: (settings: Settings) => Promise<void>
  /** Called after the name put on your comments changes. */
  onAuthorChanged: (name: string) => void
}

export function SettingsDialog({ theme, onClose, onBeforeChange, onFolderChanged, onAuthorChanged }: Props) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [name, setName] = useState('')
  const [nameNote, setNameNote] = useState<string | null>(null)
  const [folder, setFolder] = useState('')
  const [browsing, setBrowsing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNote, setSavedNote] = useState(false)

  useEffect(() => {
    api
      .settings()
      .then((s) => {
        setSettings(s)
        setFolder(s.docsFolder)
        setName(s.authorName)
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  const dirty = !!settings && folder.trim() !== settings.docsFolder
  const showingOther = !!settings && !dirty && !samePath(settings.root, settings.docsFolder)

  const apply = async () => {
    setBusy(true)
    setError(null)
    try {
      await onBeforeChange()
      const next = await api.saveSettings({ docsFolder: folder })
      setSettings(next)
      setFolder(next.docsFolder)
      setBrowsing(false)
      await onFolderChanged(next)
      setSavedNote(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const saveName = async () => {
    if (!settings || name.trim() === settings.authorName) return
    try {
      const next = await api.saveSettings({ authorName: name })
      setSettings(next)
      setName(next.authorName)
      onAuthorChanged(next.authorName)
      setNameNote('Saved. New comments use this name.')
    } catch (e) {
      setNameNote((e as Error).message)
    }
  }

  return (
    <Modal
      title="Settings"
      onClose={onClose}
      width={560}
      footer={
        <button className="btn btn-primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <section className="settings-section">
        <h3>Your name</h3>
        <p className="field-hint">
          Shown on your comments.
          {settings && <> Leave it empty to use your git name ({settings.defaultAuthorName}).</>}
        </p>
        <div className="folder-row">
          <input
            className="text-input"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setNameNote(null)
            }}
            onBlur={() => void saveName()}
            onKeyDown={(e) => e.key === 'Enter' && void saveName()}
            maxLength={80}
            aria-label="Your name"
            disabled={!settings}
          />
        </div>
        {nameNote && <p className="field-hint">{nameNote}</p>}
      </section>

      <section className="settings-section">
        <h3>Docs folder</h3>
        <p className="field-hint">
          Where your docs live. New docs are created here, and running <code>inkwell</code> without a path opens it.
          It's created if it doesn't exist.
        </p>
        <div className="folder-row">
          <input
            className="text-input mono"
            value={folder}
            onChange={(e) => {
              setFolder(e.target.value)
              setSavedNote(false)
            }}
            onKeyDown={(e) => e.key === 'Enter' && dirty && void apply()}
            spellCheck={false}
            aria-label="Docs folder"
            disabled={!settings}
          />
          <button className="btn" onClick={() => setBrowsing((b) => !b)} disabled={!settings}>
            <FolderOpen size={15} />
            Browse
          </button>
        </div>

        {browsing && <FolderBrowser start={folder} onPick={(p) => (setFolder(p), setSavedNote(false))} />}

        <div className="settings-actions">
          {dirty && (
            <>
              <button className="btn btn-primary" onClick={() => void apply()} disabled={busy}>
                Use this folder
              </button>
              <button className="btn" onClick={() => settings && setFolder(settings.docsFolder)} disabled={busy}>
                Undo
              </button>
            </>
          )}
          {!dirty && savedNote && (
            <span className="field-ok">
              <Check size={14} /> Saved. Inkwell is now showing this folder.
            </span>
          )}
          {showingOther && settings && (
            <span className="field-hint">
              You're viewing <code>{settings.root}</code> right now.{' '}
              <button className="link-btn" onClick={() => void apply()} disabled={busy}>
                Switch to your docs folder
              </button>
            </span>
          )}
        </div>
        {error && <div className="field-error">{error}</div>}
      </section>

      <section className="settings-section">
        <h3>Appearance</h3>
        <div className="segmented segmented-inline" role="radiogroup" aria-label="Theme">
          {(
            [
              ['system', 'System', Monitor],
              ['light', 'Light', Sun],
              ['dark', 'Dark', Moon],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              role="radio"
              aria-checked={theme.pref === id}
              className={theme.pref === id ? 'is-selected' : ''}
              onClick={() => theme.setPref(id)}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>
      </section>

      {settings && (
        <p className="settings-foot">
          Settings are saved in <code>{settings.configPath}</code>
        </p>
      )}
    </Modal>
  )
}

function samePath(a: string, b: string) {
  const norm = (p: string) => p.replace(/[\\/]+$/, '').toLowerCase()
  return norm(a) === norm(b)
}

/** Click through folders on this computer; "Choose" fills in the path above. */
function FolderBrowser({ start, onPick }: { start: string; onPick: (path: string) => void }) {
  const [listing, setListing] = useState<FolderListing | null>(null)
  const [error, setError] = useState<string | null>(null)

  const go = (path?: string) =>
    api
      .folders(path)
      .then((l) => {
        setListing(l)
        setError(null)
      })
      .catch((e: Error) => setError(e.message))

  useEffect(() => {
    // Open at the chosen folder if it exists, else its parent, else the default spot.
    api
      .folders(start)
      .catch(() => api.folders(start.replace(/[\\/][^\\/]*[\\/]?$/, '')))
      .catch(() => api.folders())
      .then(setListing)
      .catch((e: Error) => setError(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (error) return <div className="field-error">{error}</div>
  if (!listing) return <div className="folder-browser folder-loading">Loading…</div>

  return (
    <div className="folder-browser">
      <div className="folder-browser-head">
        <button
          className="icon-btn"
          title="Up one folder"
          disabled={!listing.parent}
          onClick={() => listing.parent && void go(listing.parent)}
        >
          <ArrowUp size={16} />
        </button>
        <span className="folder-current mono" title={listing.path}>
          {listing.path}
        </span>
        <button className="btn btn-primary btn-small" onClick={() => onPick(listing.path)}>
          Choose this folder
        </button>
      </div>
      <div className="folder-list">
        {listing.dirs.length === 0 && <div className="empty-note">No folders inside.</div>}
        {listing.dirs.map((name) => (
          <button key={name} className="file-item" onClick={() => void go(joinPath(listing.path, name))}>
            <Folder size={15} />
            <span className="file-name">{name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function joinPath(dir: string, name: string) {
  const sep = dir.includes('\\') ? '\\' : '/'
  return dir.endsWith(sep) ? dir + name : dir + sep + name
}
