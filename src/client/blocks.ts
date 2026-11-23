import type { ChainedCommands, Editor } from '@tiptap/react'
import {
  CheckSquare,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Table,
  type LucideIcon,
} from 'lucide-react'

export interface BlockItem {
  id: string
  title: string
  icon: LucideIcon
  /** What you can type after "/" to pick it, e.g. /h1. The first is shown as the hint. */
  aliases: string[]
  /** 'block' turns the current block into this type; 'insert' adds something new. */
  kind: 'block' | 'insert'
  /** Applies the item. `chain` already has focus (and, for the / menu, the "/query" deleted). */
  apply: (chain: ChainedCommands) => ChainedCommands
}

// clearNodes() first so switching e.g. a list item to a heading lifts it out of the list.
export const BLOCK_ITEMS: BlockItem[] = [
  {
    id: 'paragraph',
    title: 'Text',
    icon: Pilcrow,
    aliases: ['text', 'p', 'paragraph', 'body'],
    kind: 'block',
    apply: (c) => c.clearNodes().setParagraph(),
  },
  {
    id: 'h1',
    title: 'Heading 1',
    icon: Heading1,
    aliases: ['h1', 'heading1', 'title'],
    kind: 'block',
    apply: (c) => c.clearNodes().setHeading({ level: 1 }),
  },
  {
    id: 'h2',
    title: 'Heading 2',
    icon: Heading2,
    aliases: ['h2', 'heading2', 'heading', 'section'],
    kind: 'block',
    apply: (c) => c.clearNodes().setHeading({ level: 2 }),
  },
  {
    id: 'h3',
    title: 'Heading 3',
    icon: Heading3,
    aliases: ['h3', 'heading3', 'subheading'],
    kind: 'block',
    apply: (c) => c.clearNodes().setHeading({ level: 3 }),
  },
  {
    id: 'h4',
    title: 'Heading 4',
    icon: Heading4,
    aliases: ['h4', 'heading4'],
    kind: 'block',
    apply: (c) => c.clearNodes().setHeading({ level: 4 }),
  },
  {
    id: 'bulletList',
    title: 'Bulleted list',
    icon: List,
    aliases: ['ul', 'bullet', 'bullets', 'list', 'bulleted'],
    kind: 'block',
    apply: (c) => c.clearNodes().toggleBulletList(),
  },
  {
    id: 'orderedList',
    title: 'Numbered list',
    icon: ListOrdered,
    aliases: ['ol', 'numbered', 'number', 'ordered'],
    kind: 'block',
    apply: (c) => c.clearNodes().toggleOrderedList(),
  },
  {
    id: 'taskList',
    title: 'Checklist',
    icon: CheckSquare,
    aliases: ['todo', 'task', 'check', 'checklist', 'checkbox'],
    kind: 'block',
    apply: (c) => c.clearNodes().toggleTaskList(),
  },
  {
    id: 'blockquote',
    title: 'Quote',
    icon: Quote,
    aliases: ['quote', 'blockquote', 'callout'],
    kind: 'block',
    apply: (c) => c.clearNodes().toggleBlockquote(),
  },
  {
    id: 'codeBlock',
    title: 'Code block',
    icon: Code2,
    aliases: ['code', 'codeblock', 'pre', 'snippet'],
    kind: 'block',
    apply: (c) => c.clearNodes().setCodeBlock(),
  },
  {
    id: 'table',
    title: 'Table',
    icon: Table,
    aliases: ['table', 'grid'],
    kind: 'insert',
    apply: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
  },
  {
    id: 'divider',
    title: 'Divider',
    icon: Minus,
    aliases: ['hr', 'divider', 'line', 'rule', 'separator'],
    kind: 'insert',
    apply: (c) => c.setHorizontalRule(),
  },
]

/** Items whose alias or title matches the query, best matches first. */
export function filterBlocks(query: string): BlockItem[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, '')
  if (!q) return BLOCK_ITEMS
  const scored = BLOCK_ITEMS.map((item) => {
    const title = item.title.toLowerCase().replace(/\s+/g, '')
    let score = 0
    if (item.aliases.includes(q)) score = 4
    else if (item.aliases.some((a) => a.startsWith(q))) score = 3
    else if (title.startsWith(q)) score = 2
    else if (title.includes(q) || item.aliases.some((a) => a.includes(q))) score = 1
    return { item, score }
  })
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((s) => s.item)
}

/** Item whose alias is exactly the query, e.g. "h1" → Heading 1. */
export function exactBlock(query: string): BlockItem | undefined {
  const q = query.trim().toLowerCase()
  return BLOCK_ITEMS.find((item) => item.aliases.includes(q))
}

/** The block type at the cursor, for the top-bar picker. */
export function currentBlockId(editor: Editor): string {
  if (editor.isActive('codeBlock')) return 'codeBlock'
  for (const level of [1, 2, 3, 4] as const) {
    if (editor.isActive('heading', { level })) return `h${level}`
  }
  if (editor.isActive('taskList')) return 'taskList'
  if (editor.isActive('bulletList')) return 'bulletList'
  if (editor.isActive('orderedList')) return 'orderedList'
  if (editor.isActive('blockquote')) return 'blockquote'
  return 'paragraph'
}
