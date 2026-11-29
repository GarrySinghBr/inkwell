import { runTool, TOOL_DEFS, type DocBridge, type ToolResult } from './tools'

/** Messages in the OpenAI chat format, which Ollama, LM Studio and llama.cpp all speak. */
export type ApiMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

const MAX_STEPS = 6
const MAX_DOC_CHARS = 24000 // small local models have short context windows

/** Stream one model reply. Text arrives through onText; tool calls are returned once complete. */
async function streamReply(messages: ApiMessage[], signal: AbortSignal, onText: (delta: string) => void) {
  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, tools: TOOL_DEFS }),
    signal,
  })
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error ?? `Ink Agent failed (${res.status})`)
  }

  let content = ''
  const calls: ToolCall[] = []
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const data = line.startsWith('data:') ? line.slice(5).trim() : ''
      if (!data || data === '[DONE]') continue
      let chunk: { choices?: { delta?: { content?: string; tool_calls?: PartialCall[] } }[]; error?: { message?: string } }
      try {
        chunk = JSON.parse(data)
      } catch {
        continue
      }
      if (chunk.error) throw new Error(chunk.error.message ?? 'The model returned an error')
      const delta = chunk.choices?.[0]?.delta
      if (delta?.content) {
        content += delta.content
        onText(delta.content)
      }
      // Tool calls arrive in pieces: an id and name first, then the arguments a bit at a time.
      for (const part of delta?.tool_calls ?? []) {
        const i = part.index ?? calls.length
        calls[i] ??= { id: part.id ?? `call_${i}`, type: 'function', function: { name: '', arguments: '' } }
        if (part.id) calls[i].id = part.id
        if (part.function?.name) calls[i].function.name += part.function.name
        if (part.function?.arguments) calls[i].function.arguments += part.function.arguments
      }
    }
  }
  return { content, calls: calls.filter(Boolean) }
}

interface PartialCall {
  index?: number
  id?: string
  function?: { name?: string; arguments?: string }
}

function systemPrompt(bridge: DocBridge | null, docName: string, selection: string): string {
  const md = bridge && !bridge.editor.isDestroyed ? bridge.editor.getMarkdown() : ''
  const doc = md.length > MAX_DOC_CHARS ? md.slice(0, MAX_DOC_CHARS) + '\n\n[… the rest of the doc is cut off]' : md
  return [
    'You are Ink Agent, the writing assistant in Inkwell, an editor for software design docs.',
    'You help the user think about, review and write the open doc. Be direct and brief.',
    'When the user asks you to write, rewrite, add or fix something, change the doc with the tools instead of',
    'pasting the text in chat; then say in one sentence what you changed. Make several small edits rather than',
    'rewriting the whole doc. When you are asked to review, leave comments with add_comment on the exact passages.',
    'When quoting the doc in a tool call, copy the passage exactly as plain text, without Markdown markers.',
    'Answer questions about the doc in chat without editing it.',
    '',
    `The open doc is "${docName}". Its current Markdown:`,
    '<doc>',
    doc || '(empty)',
    '</doc>',
    selection ? `\nThe user has selected this passage, which "this" or "the selection" refers to:\n<selection>\n${selection}\n</selection>` : '',
  ].join('\n')
}

export interface RunCallbacks {
  onText: (delta: string) => void
  onAction: (result: ToolResult) => void
}

/**
 * Run one user turn: ask the model, carry out any edits it asks for, tell it the results, and
 * repeat until it answers without asking for more (or MAX_STEPS is reached). The system prompt
 * is rebuilt each step so the model always sees the doc as it is after its last edit.
 */
export async function runTurn(opts: {
  history: ApiMessage[]
  bridge: () => DocBridge | null
  docName: string
  selection: string
  signal: AbortSignal
  callbacks: RunCallbacks
}): Promise<ApiMessage[]> {
  const history = [...opts.history]
  for (let step = 0; step < MAX_STEPS; step++) {
    const system: ApiMessage = { role: 'system', content: systemPrompt(opts.bridge(), opts.docName, opts.selection) }
    const { content, calls } = await streamReply([system, ...history], opts.signal, opts.callbacks.onText)
    history.push({ role: 'assistant', content, ...(calls.length ? { tool_calls: calls } : {}) })
    if (!calls.length) break
    for (const call of calls) {
      const result = runTool(opts.bridge(), call.function.name, call.function.arguments)
      opts.callbacks.onAction(result)
      history.push({ role: 'tool', tool_call_id: call.id, content: result.message })
    }
  }
  return history
}
