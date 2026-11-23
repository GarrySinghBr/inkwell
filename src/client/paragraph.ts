import { Paragraph } from '@tiptap/extension-paragraph'

/**
 * Enter starts a new paragraph with no gap (see .prose p in styles.css), like Google Docs, so a
 * visible blank line is an empty paragraph. Markdown drops blank lines, so save each empty
 * top-level paragraph as `&nbsp;`, which Inkwell (and GitHub) read back as a blank line.
 * Elsewhere, such as an empty table cell, keep TipTap's normal output.
 */
export const BlankLineParagraph = Paragraph.extend({
  renderMarkdown(node, helpers, ctx) {
    const content = Array.isArray(node?.content) ? node.content : []
    if (content.length === 0 && ctx?.parentType === 'doc') return '&nbsp;'
    return this.parent?.(node, helpers, ctx) ?? ''
  },
})
