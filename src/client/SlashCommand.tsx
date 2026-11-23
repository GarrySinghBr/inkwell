import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Extension, ReactRenderer } from '@tiptap/react'
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion'
import { PluginKey } from '@tiptap/pm/state'
import { exactBlock, filterBlocks, type BlockItem } from './blocks'

/**
 * Type "/" to open a menu of block types. Filter by typing (e.g. "/h1", "/todo"),
 * then Enter or Tab to apply. Typing an exact shortcut followed by a space
 * ("/h1 ") applies it straight away.
 */
export const SlashCommand = Extension.create({
  name: 'slashCommand',

  addProseMirrorPlugins() {
    return [
      Suggestion<BlockItem, BlockItem>({
        editor: this.editor,
        pluginKey: new PluginKey('slashCommand'),
        char: '/',
        allowedPrefixes: [' ', ' '],
        // Not inside code, where "/" is just a character.
        allow: ({ editor }) => !editor.isActive('codeBlock') && !editor.isActive('code'),
        items: ({ query }) => filterBlocks(query),
        command: ({ editor, range, props: item }) => {
          item.apply(editor.chain().focus().deleteRange(range)).run()
        },
        render: () => {
          let component: ReactRenderer<SlashMenuHandle, SlashMenuProps> | null = null
          let unmount: (() => void) | null = null
          let latest: SuggestionProps<BlockItem, BlockItem> | null = null

          return {
            onStart: (props) => {
              latest = props
              component = new ReactRenderer(SlashMenu, { props, editor: props.editor })
              unmount = props.mount(component.element as HTMLElement)
            },
            onUpdate: (props) => {
              latest = props
              component?.updateProps(props)
            },
            onKeyDown: ({ event }: SuggestionKeyDownProps) => {
              if (event.key === ' ' && latest) {
                const match = exactBlock(latest.query)
                if (match) {
                  latest.command(match)
                  return true
                }
                return false
              }
              return component?.ref?.onKeyDown(event) ?? false
            },
            onExit: () => {
              unmount?.()
              component?.destroy()
              component = null
              unmount = null
              latest = null
            },
          }
        },
      }),
    ]
  },
})

type SlashMenuProps = SuggestionProps<BlockItem, BlockItem>

interface SlashMenuHandle {
  onKeyDown: (event: KeyboardEvent) => boolean
}

const SlashMenu = forwardRef<SlashMenuHandle, SlashMenuProps>(function SlashMenu({ items, command, query }, ref) {
  const [selected, setSelected] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => setSelected(0), [query])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${selected}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  useImperativeHandle(ref, () => ({
    onKeyDown: (event) => {
      if (items.length === 0) return false
      if (event.key === 'ArrowDown') {
        setSelected((i) => (i + 1) % items.length)
        return true
      }
      if (event.key === 'ArrowUp') {
        setSelected((i) => (i - 1 + items.length) % items.length)
        return true
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const item = items[selected]
        if (item) command(item)
        return true
      }
      return false
    },
  }))

  if (items.length === 0) {
    return (
      <div className="slash-menu">
        <div className="slash-empty">No matching blocks</div>
      </div>
    )
  }

  return (
    <div className="slash-menu" ref={listRef} role="listbox" aria-label="Insert block">
      {items.map((item, index) => (
        <button
          key={item.id}
          type="button"
          role="option"
          aria-selected={index === selected}
          data-index={index}
          className={`slash-item ${index === selected ? 'is-selected' : ''}`}
          onMouseEnter={() => setSelected(index)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => command(item)}
        >
          <span className="slash-icon">
            <item.icon size={16} />
          </span>
          <span className="slash-title">{item.title}</span>
          <span className="slash-hint">/{item.aliases[0]}</span>
        </button>
      ))}
    </div>
  )
})
