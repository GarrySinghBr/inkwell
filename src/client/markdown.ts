/**
 * The editor works on the Markdown body only. Things it can't represent (YAML front matter,
 * the file's line-ending style) are split off on load and put back on save, so a save
 * never mangles them.
 */
export interface MarkdownEnvelope {
  frontMatter: string
  body: string
  crlf: boolean
}

// Includes any blank lines after the closing ---, so the gap before the body is kept as written.
const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)(?:[ \t]*\r?\n)*/

export function splitMarkdown(raw: string): MarkdownEnvelope {
  const crlf = /\r\n/.test(raw)
  const match = raw.match(FRONT_MATTER)
  const frontMatter = match ? match[0].replace(/\r\n/g, '\n') : ''
  const body = (match ? raw.slice(match[0].length) : raw).replace(/\r\n/g, '\n')
  return { frontMatter, body, crlf }
}

/** Collapse runs of blank lines (the serializer adds extras around tables), except inside code fences. */
function collapseBlankLines(md: string): string {
  const out: string[] = []
  let fence: string | null = null
  let blank = 0
  for (const line of md.split('\n')) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1]
    if (marker && (fence === null || marker.startsWith(fence))) fence = fence === null ? marker : null
    if (fence === null && line.trim() === '') {
      if (++blank > 1) continue
    } else {
      blank = 0
    }
    out.push(line)
  }
  return out.join('\n')
}

export function joinMarkdown(env: Omit<MarkdownEnvelope, 'body'>, body: string): string {
  // Blank lines left at the very end (Enter pressed past the last line) aren't worth saving.
  const text = collapseBlankLines(body)
    .trim()
    .replace(/(?:^|\n+)(?:&nbsp;\n*)+$/, '')
    .trimEnd()
  // Front matter already ends with a newline; don't add a blank line when there's no body.
  let out = env.frontMatter + (text ? text + '\n' : env.frontMatter ? '' : '\n')
  if (env.crlf) out = out.replace(/\n/g, '\r\n')
  return out
}
