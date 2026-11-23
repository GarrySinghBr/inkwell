import { Extension } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

/**
 * Tracks where each comment thread sits while the doc is edited and draws its highlight.
 * Ranges are mapped through every edit; a range whose text is deleted entirely drops out
 * (the thread becomes "detached" rather than disappearing).
 */

export interface LiveRange {
  from: number
  to: number
  kind: 'text' | 'block'
}

export interface CommentsPluginState {
  ranges: Map<string, LiveRange>
  /** Thread ids to highlight (open threads plus any draft). */
  visible: Set<string>
  active: string | null
  decorations: DecorationSet
}

export type CommentsMeta =
  | { type: 'reset'; ranges: Map<string, LiveRange> }
  | { type: 'add'; id: string; range: LiveRange }
  | { type: 'remove'; id: string }
  | { type: 'view'; visible: Set<string>; active: string | null }

export const commentsKey = new PluginKey<CommentsPluginState>('comments')

export const DRAFT_ID = 'draft'

/** What the React side exposes to the editor (clicking a highlight). */
export interface CommentsController {
  startDraft: () => void
  onClickThread: (id: string | null) => void
}

export function getRanges(state: EditorState): Map<string, LiveRange> {
  return commentsKey.getState(state)?.ranges ?? new Map()
}

function buildDecorations(doc: PMNode, s: Omit<CommentsPluginState, 'decorations'>): DecorationSet {
  const decos: Decoration[] = []
  for (const [id, r] of s.ranges) {
    if (!s.visible.has(id) && id !== s.active) continue
    const cls = id === s.active ? ' is-active' : ''
    if (r.kind === 'block') {
      const $from = doc.resolve(Math.min(r.from, doc.content.size))
      if ($from.depth > 0 && $from.parent.isTextblock) {
        decos.push(
          Decoration.node($from.before(), $from.after(), { class: `comment-block${cls}`, 'data-thread': id }),
        )
      }
    } else if (r.to > r.from) {
      decos.push(Decoration.inline(r.from, r.to, { class: `comment-hl${cls}`, 'data-thread': id }))
    }
  }
  return DecorationSet.create(doc, decos)
}

export const Comments = Extension.create<{ controller: { current: CommentsController | null } }>({
  name: 'comments',

  addOptions() {
    return { controller: { current: null } }
  },

  // Ctrl+Alt+M is handled by a window listener in useComments: on Windows, Ctrl+Alt reads as
  // AltGr, which ProseMirror's keymap deliberately ignores.

  addProseMirrorPlugins() {
    const controller = this.options.controller
    return [
      new Plugin<CommentsPluginState>({
        key: commentsKey,
        state: {
          init: (_, state) => ({
            ranges: new Map(),
            visible: new Set(),
            active: null,
            decorations: DecorationSet.create(state.doc, []),
          }),
          apply(tr, prev, _old, newState) {
            let { ranges, visible, active } = prev
            let changed = false

            if (tr.docChanged) {
              const next = new Map<string, LiveRange>()
              for (const [id, r] of ranges) {
                // Text typed right at either edge stays outside the comment.
                const from = tr.mapping.map(r.from, 1)
                const to = tr.mapping.map(r.to, -1)
                if (to > from) next.set(id, { ...r, from, to })
              }
              ranges = next
              changed = true
            }

            const meta = tr.getMeta(commentsKey) as CommentsMeta | undefined
            if (meta) {
              changed = true
              if (meta.type === 'reset') ranges = new Map(meta.ranges)
              else if (meta.type === 'add') ranges = new Map(ranges).set(meta.id, meta.range)
              else if (meta.type === 'remove') {
                ranges = new Map(ranges)
                ranges.delete(meta.id)
              } else if (meta.type === 'view') {
                visible = meta.visible
                active = meta.active
              }
            }

            if (!changed) return prev
            const s = { ranges, visible, active }
            return { ...s, decorations: buildDecorations(newState.doc, s) }
          },
        },
        props: {
          decorations: (state) => commentsKey.getState(state)?.decorations,
          handleClick: (_view, _pos, event) => {
            const el = (event.target as HTMLElement | null)?.closest('[data-thread]')
            controller.current?.onClickThread(el?.getAttribute('data-thread') ?? null)
            return false // still place the cursor normally
          },
        },
      }),
    ]
  },
})
