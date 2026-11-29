import type { Context } from 'hono'
import { HttpError } from './files.js'
import { loadConfig, saveConfig, type AiConfig } from './config.js'

/**
 * The assistant talks to a local model through any OpenAI-style server: Ollama
 * (http://localhost:11434/v1), LM Studio (http://localhost:1234/v1) or llama.cpp. Requests go
 * through Inkwell's server rather than straight from the browser, so the model server never has
 * to accept requests from web pages.
 */

export const DEFAULT_AI: AiConfig = { baseUrl: 'http://localhost:11434/v1', model: '' }

function normalizeBaseUrl(input: unknown): string {
  if (typeof input !== 'string' || !input.trim()) throw new HttpError(400, 'Enter the model server address')
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    throw new HttpError(400, 'That address is not a valid URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new HttpError(400, 'Use an http:// address')
  return url.toString().replace(/\/+$/, '')
}

export async function aiStatus() {
  const ai = (await loadConfig()).ai ?? DEFAULT_AI
  try {
    const res = await fetch(`${ai.baseUrl}/models`, { signal: AbortSignal.timeout(3000) })
    if (!res.ok) throw new Error(`The server answered ${res.status}`)
    const body = (await res.json()) as { data?: { id?: unknown }[] }
    const models = (body.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string')
    return { ...ai, reachable: true, models, error: null }
  } catch (err) {
    const message =
      err instanceof Error && (err.name === 'TimeoutError' || /fetch failed|ECONNREFUSED/i.test(err.message))
        ? `Nothing is answering at ${ai.baseUrl}. Is Ollama (or LM Studio) running?`
        : (err as Error).message
    return { ...ai, reachable: false, models: [] as string[], error: message }
  }
}

export async function saveAi(body: { baseUrl?: unknown; model?: unknown }) {
  const config = await loadConfig()
  const ai = { ...(config.ai ?? DEFAULT_AI) }
  if (body.baseUrl !== undefined) ai.baseUrl = normalizeBaseUrl(body.baseUrl)
  if (body.model !== undefined) {
    if (typeof body.model !== 'string') throw new HttpError(400, 'Model must be text')
    ai.model = body.model.trim().slice(0, 200)
  }
  await saveConfig({ ...config, ai })
  return aiStatus()
}

/**
 * Forward a chat request to the model and stream its answer back unchanged (server-sent events
 * in the OpenAI format). The browser sends the messages and tool definitions; the model and
 * address come from settings.
 */
export async function proxyChat(c: Context) {
  const body = await c.req.json<{ messages?: unknown; tools?: unknown }>()
  if (!Array.isArray(body.messages)) throw new HttpError(400, 'Missing messages')
  const ai = (await loadConfig()).ai ?? DEFAULT_AI
  if (!ai.model) throw new HttpError(400, 'Pick a model first')

  let upstream: Response
  try {
    upstream = await fetch(`${ai.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ai.model,
        messages: body.messages,
        ...(Array.isArray(body.tools) && body.tools.length ? { tools: body.tools } : {}),
        stream: true,
        temperature: 0.3,
      }),
      signal: c.req.raw.signal, // stop the model when the page stops reading
    })
  } catch {
    throw new HttpError(500, `Couldn't reach the model at ${ai.baseUrl}`)
  }
  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text().catch(() => '')
    throw new HttpError(500, `The model server said ${upstream.status}: ${text.slice(0, 300)}`)
  }
  return new Response(upstream.body, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
  })
}
