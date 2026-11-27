import { Paragraph } from '@tiptap/extension-paragraph'

/**
 * Enter starts a new paragraph with no gap (see .prose p in styles.css), like Google Docs, so a
 * visible blank line is an empty paragraph. Markdown drops blank lines, so save every empty
 * paragraph in the main text or a quote as `&nbsp;`, which Inkwell (and GitHub) read back as a
 * blank line. That includes blank lines at the very end, so the file always matches the editor.
 * Elsewhere, such as an empty table cell or list item, keep TipTap's normal output.
 */
const BLANK_LINE_PARENTS = new Set(['doc', 'blockquote'])

export const BlankLineParagraph = Paragraph.extend({
  renderMarkdown(node, helpers, ctx) {
    const content = Array.isArray(node?.content) ? node.content : []
    if (content.length === 0 && BLANK_LINE_PARENTS.has(ctx?.parentType ?? '')) return '&nbsp;'
    return this.parent?.(node, helpers, ctx) ?? ''
  },
})
