import type { Node as PMNode } from '@tiptap/pm/model'
import type { Anchor } from '../api'

/**
 * The doc's plain text (blocks joined by "\n") with a map back to editor positions.
 * Anchors are stored as text, so they survive the file being reopened, reformatted
 * or edited in another app; positions only live while the editor is open.
 */
interface Segment {
  pos: number
  off: number
  len: number
}

export interface TextIndex {
  text: string
  segs: Segment[]
}

const CONTEXT_CHARS = 32

export function buildIndex(doc: PMNode): TextIndex {
  let text = ''
  const segs: Segment[] = []
  let first = true
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    if (!first) text += '\n'
    first = false
    segs.push({ pos: pos + 1, off: text.length, len: 0 })
    node.forEach((child, offset) => {
      const len = child.isText ? child.text!.length : 1 // inline leaves (e.g. hard breaks) count as one char
      segs.push({ pos: pos + 1 + offset, off: text.length, len })
      text += child.isText ? child.text : ' '
    })
    return false
  })
  return { text, segs }
}

export function offToPos(idx: TextIndex, off: number): number {
  let best = idx.segs[0]
  for (const s of idx.segs) {
    if (s.off <= off && off <= s.off + s.len) best = s
    else if (s.off > off) break
  }
  return best ? best.pos + Math.min(off - best.off, best.len) : 0
}

export function posToOff(idx: TextIndex, pos: number): number {
  let best: Segment | undefined
  for (const s of idx.segs) {
    if (s.pos <= pos) best = s
    else break
  }
  if (!best) return 0
  return best.off + Math.min(Math.max(pos - best.pos, 0), best.len)
}

export function anchorFor(doc: PMNode, from: number, to: number, idx = buildIndex(doc)): Anchor {
  const a = posToOff(idx, from)
  const b = posToOff(idx, to)
  return {
    quote: idx.text.slice(a, b),
    prefix: idx.text.slice(Math.max(0, a - CONTEXT_CHARS), a),
    suffix: idx.text.slice(b, b + CONTEXT_CHARS),
  }
}

/** Find the anchor's text in the doc, preferring the occurrence whose surroundings match best. */
export function locate(idx: TextIndex, anchor: Anchor): { from: number; to: number } | null {
  const { quote, prefix, suffix } = anchor
  if (!quote) return null
  let bestAt = -1
  let bestScore = -1
  for (let i = idx.text.indexOf(quote); i !== -1; i = idx.text.indexOf(quote, i + 1)) {
    const score =
      commonSuffix(idx.text.slice(Math.max(0, i - prefix.length), i), prefix) +
      commonPrefix(idx.text.slice(i + quote.length, i + quote.length + suffix.length), suffix)
    if (score > bestScore) {
      bestScore = score
      bestAt = i
    }
  }
  if (bestAt === -1) return null
  return { from: offToPos(idx, bestAt), to: offToPos(idx, bestAt + quote.length) }
}

function commonPrefix(a: string, b: string): number {
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return n
}

function commonSuffix(a: string, b: string): number {
  let n = 0
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++
  return n
}
