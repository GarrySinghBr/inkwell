import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type { Editor } from '@tiptap/react'
import { MessageSquarePlus } from 'lucide-react'
import { DRAFT_ID, getRanges } from './plugin'
import { ThreadCard } from './ThreadCard'
import type { CommentsApi } from './useComments'

const GAP = 10

interface Props {
  editor: Editor
  comments: CommentsApi
  /** The element the rail and doc column share; card tops are measured against it. */
  layoutEl: HTMLElement | null
}

/**
 * The space to the right of the doc. Open comments sit level with the text they're on,
 * pushed apart so they never overlap; the active one lines up exactly with its text.
 * Hovering the empty space offers "Add a note" for the paragraph at that height.
 */
export function CommentRail({ editor, comments, layoutEl }: Props) {
  const [, setTick] = useState(0)
  const [ghost, setGhost] = useState<{ top: number; from: number; to: number } | null>(null)
  const cardEls = useRef(new Map<string, HTMLDivElement>())

  // Re-measure after edits, resizes and card size changes (batched to one per frame).
  useEffect(() => {
    let frame = 0
    const bump = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setTick((t) => t + 1))
    }
    editor.on('transaction', bump)
    const ro = new ResizeObserver(bump)
    if (layoutEl) ro.observe(layoutEl)
    cardEls.current.forEach((el) => ro.observe(el))
    window.addEventListener('resize', bump)
    return () => {
      cancelAnimationFrame(frame)
      editor.off('transaction', bump)
      ro.disconnect()
      window.removeEventListener('resize', bump)
    }
  }, [editor, layoutEl, comments.threads, comments.draft, comments.active])

  const ranges = getRanges(editor.state)
  const items = [
    ...comments.threads
      .filter((t) => t.status === 'open' && ranges.has(t.id))
      .map((t) => ({ id: t.id, thread: t, kind: t.kind })),
    ...(comments.draft && ranges.has(DRAFT_ID) ? [{ id: DRAFT_ID, thread: undefined, kind: comments.draft.kind }] : []),
  ]
    // Top to bottom, so Tab moves through the cards in reading order.
    .sort((a, b) => ranges.get(a.id)!.from - ranges.get(b.id)!.from)

  // Positions are computed during render from the editor's current layout (a read-only DOM
  // query) and the card heights measured last time, so a card appears in place immediately.
  const tops = layoutCards(editor, layoutEl, items, cardEls.current, comments.active)

  const blockAt = (clientY: number) => {
    const view = editor.view
    const rect = view.dom.getBoundingClientRect()
    const hit = view.posAtCoords({ left: rect.left + 24, top: clientY })
    if (!hit || !layoutEl) return null
    const $pos = editor.state.doc.resolve(hit.pos)
    if (!$pos.parent.isTextblock || $pos.parent.content.size === 0) return null
    const from = $pos.start()
    const top = view.coordsAtPos(from).top - layoutEl.getBoundingClientRect().top
    return { top, from, to: $pos.end() }
  }

  const onMove = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('.thread-card')) return setGhost(null)
    const b = blockAt(e.clientY)
    if (b?.from !== ghost?.from || b?.top !== ghost?.top) setGhost(b)
  }

  const onClick = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('.thread-card')) return
    const b = blockAt(e.clientY)
    if (b) comments.startDraft('block', b.from, b.to)
  }

  return (
    <aside className="rail" aria-label="Comments" onMouseMove={onMove} onMouseLeave={() => setGhost(null)} onClick={onClick}>
      {ghost && !comments.draft && (
        <div className="rail-ghost" style={{ top: ghost.top }} aria-hidden>
          <MessageSquarePlus size={14} />
          <span>Add a note</span>
        </div>
      )}
      {items.map((item) => {
        const r = ranges.get(item.id)!
        return (
          <ThreadCard
            key={item.id}
            ref={(el) => {
              if (el) cardEls.current.set(item.id, el)
              else cardEls.current.delete(item.id)
            }}
            thread={item.thread}
            kind={item.kind}
            quote={editor.state.doc.textBetween(r.from, r.to, ' ')}
            active={comments.active === item.id}
            style={{ top: tops[item.id] ?? 0 }}
            onActivate={() => comments.setActive(item.id)}
            onSubmit={(body) => (item.thread ? comments.reply(item.id, body) : comments.submitDraft(body))}
            onCancel={item.thread ? undefined : comments.cancelDraft}
            onResolve={() => comments.resolve(item.id)}
            onDelete={() => comments.deleteThread(item.id)}
            onDeleteComment={(cid) => comments.deleteComment(item.id, cid)}
          />
        )
      })}
    </aside>
  )
}

/**
 * Card tops: each card wants to sit level with its text. Without an active card, cards are
 * pushed down so they never overlap. With one, it sits exactly at its text; cards below are
 * pushed down and cards above are pushed up.
 */
function layoutCards(
  editor: Editor,
  layoutEl: HTMLElement | null,
  items: { id: string }[],
  cardEls: Map<string, HTMLDivElement>,
  active: string | null,
): Record<string, number> {
  if (!layoutEl || editor.isDestroyed) return {}
  const base = layoutEl.getBoundingClientRect().top
  const ranges = getRanges(editor.state)
  const placed = items
    .map((item) => {
      let anchor = 0
      try {
        anchor = editor.view.coordsAtPos(ranges.get(item.id)!.from).top - base
      } catch {
        // position not rendered yet
      }
      return { id: item.id, anchor, height: cardEls.get(item.id)?.offsetHeight ?? 80 }
    })
    .sort((a, b) => a.anchor - b.anchor)

  const tops: Record<string, number> = {}
  const ai = placed.findIndex((p) => p.id === active)
  if (ai === -1) {
    let y = -Infinity
    for (const p of placed) {
      tops[p.id] = Math.max(p.anchor, y)
      y = tops[p.id] + p.height + GAP
    }
    return tops
  }
  tops[placed[ai].id] = placed[ai].anchor
  for (let i = ai + 1; i < placed.length; i++) {
    const prev = placed[i - 1]
    tops[placed[i].id] = Math.max(placed[i].anchor, tops[prev.id] + prev.height + GAP)
  }
  for (let i = ai - 1; i >= 0; i--) {
    const after = placed[i + 1]
    tops[placed[i].id] = Math.min(placed[i].anchor, tops[after.id] - placed[i].height - GAP)
  }
  return tops
}
