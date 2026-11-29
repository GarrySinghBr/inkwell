import type { Editor, JSONContent } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Author } from '../api'
import { buildIndex, offToPos } from '../comments/anchor'

/**
 * What the assistant can do to the open doc. Each tool runs in the browser against the live
 * editor, so edits show up immediately and Ctrl+Z undoes them like any other change.
 */

/** Handed over by DocEditor while a doc is open in the formatted view. */
export interface DocBridge {
  editor: Editor
  addComment: (from: number, to: number, body: string, author: Author) => boolean
}

export const ASSISTANT: Author = { name: 'Ink Agent', type: 'ai' }

export const TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'edit_text',
      description:
        'Replace a passage of the doc with new text. Use for rewording, fixing or deleting a sentence or a few sentences. ' +
        'To delete, use an empty replacement.',
      parameters: {
        type: 'object',
        properties: {
          find: { type: 'string', description: 'The exact passage to replace, copied from the doc as plain text.' },
          replace: { type: 'string', description: 'The new text, in Markdown.' },
        },
        required: ['find', 'replace'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_section',
      description:
        'Replace everything under a heading with new content, or add the section at the end if it does not exist. ' +
        'Use for drafting or rewriting a whole section.',
      parameters: {
        type: 'object',
        properties: {
          heading: { type: 'string', description: 'The heading text, without # marks.' },
          markdown: { type: 'string', description: 'The new section body in Markdown, without the heading itself.' },
        },
        required: ['heading', 'markdown'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'insert_text',
      description: 'Add new paragraphs, lists or tables after the paragraph that contains some text, or at the end of the doc.',
      parameters: {
        type: 'object',
        properties: {
          after: {
            type: 'string',
            description: 'Text from the paragraph to insert after, copied from the doc. Leave empty to add at the end.',
          },
          markdown: { type: 'string', description: 'The content to add, in Markdown.' },
        },
        required: ['markdown'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_comment',
      description: 'Leave a review comment in the margin next to a passage, without changing the doc.',
      parameters: {
        type: 'object',
        properties: {
          quote: { type: 'string', description: 'The exact passage the comment is about, copied from the doc.' },
          comment: { type: 'string', description: 'The comment.' },
        },
        required: ['quote', 'comment'],
      },
    },
  },
] as const

export type ToolName = (typeof TOOL_DEFS)[number]['function']['name']

export interface ToolResult {
  ok: boolean
  /** Sent back to the model. */
  message: string
  /** Shown in the chat, e.g. 'Rewrote "Summary"'. */
  label: string
}

export function runTool(bridge: DocBridge | null, name: string, rawArgs: string): ToolResult {
  let args: Record<string, unknown>
  try {
    args = rawArgs.trim() ? JSON.parse(rawArgs) : {}
  } catch {
    return fail(`The arguments for ${name} were not valid JSON.`, `Couldn't read the ${name} request`)
  }
  if (!bridge || bridge.editor.isDestroyed) {
    return fail('No doc is open in the formatted view.', 'No doc open to edit')
  }
  const str = (k: string) => (typeof args[k] === 'string' ? (args[k] as string) : '')
  switch (name) {
    case 'edit_text':
      return editText(bridge.editor, str('find'), str('replace'))
    case 'write_section':
      return writeSection(bridge.editor, str('heading'), str('markdown'))
    case 'insert_text':
      return insertText(bridge.editor, str('after'), str('markdown'))
    case 'add_comment':
      return addComment(bridge, str('quote'), str('comment'))
    default:
      return fail(`There is no tool called ${name}.`, `Unknown action ${name}`)
  }
}

// ---------- tools ----------

function editText(editor: Editor, find: string, replace: string): ToolResult {
  const r = findText(editor.state.doc, find)
  if (!r) return notFound(find)
  const chain = editor.chain().setMeta('aiEdit', true)
  if (replace.trim()) chain.insertContentAt(r, parseMarkdown(editor, replace.trim(), true)).run()
  else chain.deleteRange(r).run()
  reveal(editor, r.from)
  return ok(replace.trim() ? `Replaced "${short(find)}".` : `Deleted "${short(find)}".`, `${replace.trim() ? 'Rewrote' : 'Deleted'} “${short(find)}”`)
}

function writeSection(editor: Editor, heading: string, markdown: string): ToolResult {
  const title = heading.replace(/^#+\s*/, '').trim()
  if (!title) return fail('A heading is needed.', 'No heading given')
  const doc = editor.state.doc
  let start = -1
  let level = 0
  let end = doc.content.size
  doc.forEach((node, offset) => {
    if (node.type.name !== 'heading') return
    if (start === -1 && normalize(node.textContent) === normalize(title)) {
      start = offset + node.nodeSize
      level = node.attrs.level as number
    } else if (start !== -1 && end === doc.content.size && offset >= start && (node.attrs.level as number) <= level) {
      end = offset
    }
  })
  if (start === -1) {
    const md = `## ${title}\n\n${markdown.trim()}`
    editor.chain().setMeta('aiEdit', true).insertContentAt(doc.content.size, md, { contentType: 'markdown' }).run()
    reveal(editor, doc.content.size)
    return ok(`Added a new section "${title}" at the end.`, `Added section “${short(title)}”`)
  }
  const chain = editor.chain().setMeta('aiEdit', true)
  if (end > start) chain.deleteRange({ from: start, to: end })
  if (markdown.trim()) chain.insertContentAt(start, markdown.trim(), { contentType: 'markdown' })
  chain.run()
  reveal(editor, start)
  return ok(`Rewrote the section "${title}".`, `Wrote section “${short(title)}”`)
}

function insertText(editor: Editor, after: string, markdown: string): ToolResult {
  if (!markdown.trim()) return fail('Nothing to insert.', 'Nothing to insert')
  const doc = editor.state.doc
  let at = doc.content.size
  if (after.trim()) {
    const r = findText(doc, after)
    if (!r) return notFound(after)
    at = doc.resolve(r.to).after(1) // after the whole top-level block (paragraph, list, table…)
  }
  editor.chain().setMeta('aiEdit', true).insertContentAt(at, markdown.trim(), { contentType: 'markdown' }).run()
  reveal(editor, at)
  return ok(after.trim() ? `Inserted after "${short(after)}".` : 'Added at the end of the doc.', after.trim() ? `Added text after “${short(after)}”` : 'Added text at the end')
}

function addComment(bridge: DocBridge, quote: string, comment: string): ToolResult {
  if (!comment.trim()) return fail('The comment is empty.', 'Empty comment')
  const r = findText(bridge.editor.state.doc, quote)
  if (!r) return notFound(quote)
  if (!bridge.addComment(r.from, r.to, comment.trim(), ASSISTANT)) return fail('Could not add the comment.', 'Couldn’t comment')
  return ok(`Commented on "${short(quote)}".`, `Commented on “${short(quote)}”`)
}

/**
 * Turn Markdown into editor content. With `inline`, a single paragraph becomes just its text, so
 * replacing a sentence keeps it inside its paragraph instead of splitting the paragraph in two.
 */
function parseMarkdown(editor: Editor, md: string, inline: boolean): JSONContent[] {
  const doc = (editor as unknown as { markdown: { parse: (md: string) => JSONContent } }).markdown.parse(md)
  const blocks = doc.content ?? []
  if (inline && blocks.length === 1 && blocks[0].type === 'paragraph') return blocks[0].content ?? []
  return blocks
}

// ---------- finding text ----------

/**
 * Find a passage the model quoted. Models often copy Markdown markers (**bold**, `code`, # )
 * or change spacing and case, so after an exact match fails, fall back to a looser one.
 */
export function findText(doc: PMNode, quote: string): { from: number; to: number } | null {
  const idx = buildIndex(doc)
  const candidates = [quote, stripMarkdown(quote)].map((q) => q.trim()).filter(Boolean)
  for (const q of candidates) {
    const exact = idx.text.indexOf(q)
    if (exact !== -1) return { from: offToPos(idx, exact), to: offToPos(idx, exact + q.length) }
  }
  for (const q of candidates) {
    const pattern = q
      .split(/\s+/)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s+')
    const m = new RegExp(pattern, 'i').exec(idx.text)
    if (m) return { from: offToPos(idx, m.index), to: offToPos(idx, m.index + m[0].length) }
  }
  return null
}

function stripMarkdown(s: string): string {
  return s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // links
    .replace(/^\s*(#{1,6}|[-*+]|\d+\.|>|- \[[ x]\])\s+/gm, '') // block markers
    .replace(/(\*\*|__|\*|_|~~|`)/g, '')
}

function normalize(s: string) {
  return stripMarkdown(s).replace(/\s+/g, ' ').trim().toLowerCase()
}

// ---------- helpers ----------

function reveal(editor: Editor, pos: number) {
  try {
    const at = Math.min(pos, editor.state.doc.content.size)
    const dom = editor.view.domAtPos(at).node as HTMLElement
    const el = dom.nodeType === 1 ? dom : dom.parentElement
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  } catch {
    // position not rendered
  }
}

function short(s: string, n = 40) {
  const t = stripMarkdown(s).replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

const ok = (message: string, label: string): ToolResult => ({ ok: true, message, label })
const fail = (message: string, label: string): ToolResult => ({ ok: false, message, label })
const notFound = (q: string) =>
  fail(
    `Could not find "${short(q, 80)}" in the doc. Copy the passage exactly as it appears, as plain text.`,
    `Couldn’t find “${short(q)}”`,
  )
