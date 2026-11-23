import { promises as fs } from 'node:fs'
import path from 'node:path'
import { Hono } from 'hono'
import {
  HttpError,
  listDocs,
  readComments,
  readDoc,
  resolveDocPath,
  toRel,
  writeComments,
  writeDoc,
} from './files.js'

export interface AppOptions {
  /** Absolute path of the folder whose Markdown files Inkwell edits. */
  root: string
  /** Absolute path of the built client (dist/client). Omit in dev, where Vite serves it. */
  clientDir?: string
  /** Document to open first, relative to root. */
  initialDoc?: string
}

export function createApp({ root, clientDir, initialDoc }: AppOptions) {
  const app = new Hono()

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status)
    console.error(err)
    return c.json({ error: 'Internal error' }, 500)
  })

  app.get('/api/workspace', async (c) => {
    const files = await listDocs(root)
    return c.json({ root, name: path.basename(root), initialDoc: initialDoc ?? null, files })
  })

  app.get('/api/doc', async (c) => {
    const abs = resolveDocPath(root, c.req.query('path'))
    const doc = await readDoc(abs)
    return c.json({ path: toRel(root, abs), ...doc })
  })

  app.put('/api/doc', async (c) => {
    const body = await c.req.json<{ path?: string; content?: unknown; baseMtime?: unknown }>()
    const abs = resolveDocPath(root, body.path)
    if (typeof body.content !== 'string') throw new HttpError(400, 'Missing content')
    const baseMtime = typeof body.baseMtime === 'number' ? body.baseMtime : null
    const result = await writeDoc(abs, body.content, baseMtime)
    return c.json({ path: toRel(root, abs), ...result })
  })

  app.get('/api/comments', async (c) => {
    const abs = resolveDocPath(root, c.req.query('path'))
    return c.json(await readComments(abs))
  })

  app.put('/api/comments', async (c) => {
    const body = await c.req.json<{ path?: string; threads?: unknown }>()
    const abs = resolveDocPath(root, body.path)
    if (!Array.isArray(body.threads)) throw new HttpError(400, 'Missing threads')
    await writeComments(abs, body.threads)
    return c.json({ ok: true })
  })

  if (clientDir) {
    // Serve the built UI; unknown paths fall back to index.html.
    app.get('*', async (c) => {
      const requested = path.resolve(clientDir, '.' + decodeURIComponent(c.req.path))
      const inside = !path.relative(clientDir, requested).startsWith('..')
      for (const file of inside ? [requested, path.join(clientDir, 'index.html')] : []) {
        try {
          const data = await fs.readFile(file)
          const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
          return c.body(data, 200, { 'Content-Type': type })
        } catch {
          // try the next candidate
        }
      }
      return c.notFound()
    })
  }

  return app
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
}
