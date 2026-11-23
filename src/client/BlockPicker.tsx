import { useEffect, useRef, useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { Check, ChevronDown } from 'lucide-react'
import { BLOCK_ITEMS, currentBlockId } from './blocks'

const PICKABLE = BLOCK_ITEMS.filter((item) => item.kind === 'block')

/** Google Docs-style "Normal text / Heading 1 / …" dropdown for the block at the cursor. */
export function BlockPicker({ editor }: { editor: Editor }) {
  const currentId = useEditorState({ editor, selector: ({ editor: e }) => currentBlockId(e) })
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const current = PICKABLE.find((item) => item.id === currentId) ?? PICKABLE[0]

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        editor.commands.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, editor])

  return (
    <div className="block-picker" ref={rootRef}>
      <button
        type="button"
        className="block-picker-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Block type (or type / in the doc)"
        onMouseDown={(e) => e.preventDefault()} // keep the editor's selection
        onClick={() => setOpen((o) => !o)}
      >
        <current.icon size={15} />
        <span>{current.title}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="slash-menu block-picker-menu" role="listbox" aria-label="Block type">
          {PICKABLE.map((item) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={item.id === current.id}
              className="slash-item"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                item.apply(editor.chain().focus()).run()
                setOpen(false)
              }}
            >
              <span className="slash-icon">
                <item.icon size={16} />
              </span>
              <span className="slash-title">{item.title}</span>
              <span className="slash-hint">{item.id === current.id ? <Check size={14} /> : `/${item.aliases[0]}`}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
