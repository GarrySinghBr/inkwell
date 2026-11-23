import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import type { DocInfo } from './api'
import { Modal } from './Modal'

interface Props {
  file: DocInfo
  folder: string
  onClose: () => void
  /** Deletes the file; throws if that fails. */
  onConfirm: () => Promise<void>
}

/**
 * Two steps: the first Delete click arms the button, the second deletes for good.
 * Cancel has the focus, so Enter alone never deletes anything.
 */
export function DeleteDocDialog({ file, folder, onClose, onConfirm }: Props) {
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onDelete = async () => {
    if (!armed) return setArmed(true)
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Delete doc"
      onClose={onClose}
      width={440}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className={`btn btn-danger${armed ? ' is-armed' : ''}`} onClick={() => void onDelete()} disabled={busy}>
            {armed ? 'Delete permanently' : 'Delete'}
          </button>
        </>
      }
    >
      <p className="delete-text">
        This deletes <strong>{file.path}</strong> from <code>{folder}</code>
        {file.openComments > 0 && (
          <>
            , along with its {file.openComments} open comment{file.openComments === 1 ? '' : 's'}
          </>
        )}
        .
      </p>
      {armed && (
        <div className="delete-warning" role="alert">
          <AlertTriangle size={16} />
          <span>This can't be undone. Click Delete permanently to confirm.</span>
        </div>
      )}
      {error && <div className="field-error">{error}</div>}
    </Modal>
  )
}
