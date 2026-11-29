import { promises as fs } from 'node:fs'
import path from 'node:path'
import { Hono } from 'hono'
import {
  authorNameOf,
  configPath,
  defaultAuthorName,
  defaultDocsFolder,
  listFolders,
  loadConfig,
  prepareFolder,
  saveConfig,
} from './config.js'
import {
  assertDocExists,
  createDoc,
  deleteDoc,
  HttpError,
  listDocs,
  readComments,
  readDoc,
  resolveDocPath,
  toRel,
  writeComments,
  writeDoc,
} from './files.js'
import { TEMPLATES } from './templates.js'
import { aiStatus, proxyChat, saveAi } from './ai.js'

export interface AppOptions {
  /** Absolute path of the folder whose Markdown files Inkwell edits. */
  root: string
  /** Absolute path of the built client (dist/client). Omit in dev, where Vite serves it. */
  clientDir?: string
  /** Document to open first, relative to root. */
  initialDoc?: string
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

export function createApp({ root: startRoot, clientDir, initialDoc: startDoc }: AppOptions) {
  const app = new Hono()
  // The folder being edited. Settings can switch it to another folder while running.
  let root = startRoot
  let initialDoc = startDoc

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status)
    console.error(err)
    return c.json({ error: 'Internal error' }, 500)
  })

  // Only this machine's browser may use the API: refuse other host names (DNS rebinding), and
  // require JSON for writes so a web page can't send a "simple" cross-site POST.
  app.use('/api/*', async (c, next) => {
    const host = (c.req.header('host') ?? '').replace(/:\d+$/, '')
    if (!LOCAL_HOSTS.has(host)) throw new HttpError(403, 'Inkwell only accepts requests from this computer')
    if (c.req.method !== 'GET' && !c.req.header('content-type')?.startsWith('application/json')) {
      throw new HttpError(415, 'Expected JSON')
    }
    await next()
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

  app.delete('/api/doc', async (c) => {
    const body = await c.req.json<{ path?: string }>()
    await deleteDoc(resolveDocPath(root, body.path))
    return c.json({ ok: true })
  })

  app.post('/api/doc', async (c) => {
    const body = await c.req.json<{ title?: unknown; template?: unknown }>()
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 200) : 'Untitled'
    const template = TEMPLATES[typeof body.template === 'string' ? body.template : 'blank']
    if (!template) throw new HttpError(400, 'Unknown template')
    const rel = await createDoc(root, root, title, template(title, authorNameOf(await loadConfig())))
    return c.json({ path: rel }, 201)
  })

  const settings = async () => {
    const config = await loadConfig()
    return {
      docsFolder: config.docsFolder,
      authorName: authorNameOf(config),
      defaultAuthorName: defaultAuthorName(),
      defaultDocsFolder: defaultDocsFolder(),
      configPath: configPath(),
      root,
    }
  }

  app.get('/api/settings', async (c) => c.json(await settings()))

  /**
   * Change settings. A new docs folder is created if missing and switched to. An empty author
   * name goes back to the default (your git user.name).
   */
  app.put('/api/settings', async (c) => {
    const body = await c.req.json<{ docsFolder?: unknown; authorName?: unknown }>()
    const config = await loadConfig()
    if (body.authorName !== undefined) {
      if (typeof body.authorName !== 'string') throw new HttpError(400, 'Name must be text')
      const name = body.authorName.trim().slice(0, 80)
      config.authorName = name && name !== defaultAuthorName() ? name : undefined
    }
    if (body.docsFolder !== undefined) config.docsFolder = await prepareFolder(body.docsFolder)
    await saveConfig(config)
    if (body.docsFolder !== undefined) {
      root = config.docsFolder
      initialDoc = undefined
    }
    return c.json(await settings())
  })

  app.get('/api/ai', async (c) => c.json(await aiStatus()))
  app.put('/api/ai', async (c) => c.json(await saveAi(await c.req.json())))
  app.post('/api/ai/chat', proxyChat)

  app.get('/api/folders', async (c) => {
    const requested = c.req.query('path') || path.dirname((await loadConfig()).docsFolder)
    return c.json(await listFolders(requested))
  })

  app.get('/api/comments', async (c) => {
    const abs = resolveDocPath(root, c.req.query('path'))
    return c.json(await readComments(abs))
  })

  app.put('/api/comments', async (c) => {
    const body = await c.req.json<{ path?: string; threads?: unknown }>()
    const abs = resolveDocPath(root, body.path)
    if (!Array.isArray(body.threads)) throw new HttpError(400, 'Missing threads')
    await assertDocExists(abs)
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
