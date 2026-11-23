import { promises as fs } from 'node:fs'
import path from 'node:path'

export const MARKDOWN_EXT = /\.(md|markdown)$/i
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage'])
const MAX_DEPTH = 6
const MAX_FILES = 2000

export interface DocInfo {
  /** Path relative to the workspace root, always with forward slashes. */
  path: string
  name: string
  mtime: number
  openComments: number
}

export class HttpError extends Error {
  constructor(
    public status: 400 | 403 | 404 | 409 | 415 | 500,
    message: string,
  ) {
    super(message)
  }
}

/** Resolve a client-supplied relative path, refusing anything outside the root or not Markdown. */
export function resolveDocPath(root: string, rel: unknown): string {
  if (typeof rel !== 'string' || rel.length === 0) throw new HttpError(400, 'Missing document path')
  const abs = path.resolve(root, rel)
  const relative = path.relative(root, abs)
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new HttpError(403, 'Path is outside the workspace')
  }
  if (!MARKDOWN_EXT.test(abs)) throw new HttpError(400, 'Only Markdown files can be opened')
  return abs
}

export function toRel(root: string, abs: string): string {
  return path.relative(root, abs).split(path.sep).join('/')
}

export async function listDocs(root: string): Promise<DocInfo[]> {
  const out: DocInfo[] = []
  async function walk(dir: string, depth: number) {
    if (depth > MAX_DEPTH || out.length >= MAX_FILES) return
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const abs = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) await walk(abs, depth + 1)
      } else if (entry.isFile() && MARKDOWN_EXT.test(entry.name)) {
        const [stat, openComments] = await Promise.all([fs.stat(abs), countOpenComments(abs)])
        out.push({ path: toRel(root, abs), name: entry.name, mtime: stat.mtimeMs, openComments })
        if (out.length >= MAX_FILES) return
      }
    }
  }
  await walk(root, 0)
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

export async function readDoc(abs: string): Promise<{ content: string; mtime: number }> {
  try {
    const [content, stat] = await Promise.all([fs.readFile(abs, 'utf8'), fs.stat(abs)])
    return { content, mtime: stat.mtimeMs }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new HttpError(404, 'File not found')
    throw err
  }
}

/**
 * Save a document without risking a half-written file: write a temp file next to it,
 * then rename over the original. If the file changed on disk since the client loaded it
 * (baseMtime no longer matches) and the disk content differs, refuse with 409.
 */
export async function writeDoc(
  abs: string,
  content: string,
  baseMtime: number | null,
): Promise<{ mtime: number }> {
  if (baseMtime !== null) {
    try {
      const stat = await fs.stat(abs)
      if (stat.mtimeMs !== baseMtime) {
        const onDisk = await fs.readFile(abs, 'utf8')
        if (onDisk !== content) throw new HttpError(409, 'File changed on disk since it was opened')
      }
    } catch (err) {
      // Deleted (or moved) since it was opened: don't quietly recreate it.
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new HttpError(404, 'This file was deleted')
      throw err
    }
  }

  await atomicWrite(abs, content)
  const stat = await fs.stat(abs)
  return { mtime: stat.mtimeMs }
}

/** Delete a doc and its comments file. */
export async function deleteDoc(abs: string): Promise<void> {
  try {
    await fs.rm(abs)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new HttpError(404, 'File not found')
    throw err
  }
  await fs.rm(commentsPathFor(abs), { force: true })
}

/** Throw 404 unless the doc exists (comments can't be saved for a deleted doc). */
export async function assertDocExists(abs: string): Promise<void> {
  try {
    await fs.stat(abs)
  } catch {
    throw new HttpError(404, 'This file was deleted')
  }
}

/** Turn a title into a file name: "Auth redesign" → "auth-redesign". */
export function slugify(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '')
  if (!slug) return 'untitled'
  // Names Windows reserves for devices.
  return /^(con|prn|aux|nul|com\d|lpt\d)$/.test(slug) ? `${slug}-doc` : slug
}

/** Create a new doc in `dir`, named after its title; adds -2, -3… if the name is taken. */
export async function createDoc(root: string, dir: string, title: string, content: string): Promise<string> {
  const base = slugify(title)
  for (let n = 1; n < 1000; n++) {
    const abs = path.join(dir, `${n === 1 ? base : `${base}-${n}`}.md`)
    try {
      await fs.writeFile(abs, content, { encoding: 'utf8', flag: 'wx' })
      return toRel(root, abs)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
  }
  throw new HttpError(409, 'Too many docs with that name')
}

async function atomicWrite(abs: string, content: string) {
  const tmp = path.join(path.dirname(abs), `.inkwell-tmp-${process.pid}-${Date.now()}`)
  await fs.writeFile(tmp, content, 'utf8')
  try {
    await renameWithRetry(tmp, abs)
  } catch {
    // Some Windows tools (antivirus, editors) briefly lock files; fall back to a direct write.
    await fs.rm(tmp, { force: true })
    await fs.writeFile(abs, content, 'utf8')
  }
}

// ---------- Comments ----------
// Stored next to the doc as `<name>.md.comments.json`, so the Markdown itself stays clean.
// The server treats threads as opaque JSON; the client owns their shape.

export function commentsPathFor(docAbs: string): string {
  return `${docAbs}.comments.json`
}

export async function readComments(docAbs: string): Promise<{ threads: unknown[] }> {
  let raw: string
  try {
    raw = await fs.readFile(commentsPathFor(docAbs), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { threads: [] }
    throw err
  }
  try {
    const data = JSON.parse(raw)
    if (Array.isArray(data?.threads)) return { threads: data.threads }
  } catch {
    // fall through
  }
  // Refuse rather than return empty: the client would then save over a file it couldn't read.
  throw new HttpError(500, `Can't read ${path.basename(commentsPathFor(docAbs))}; fix or move it to use comments`)
}

export async function writeComments(docAbs: string, threads: unknown[]): Promise<void> {
  const file = commentsPathFor(docAbs)
  if (threads.length === 0) {
    await fs.rm(file, { force: true })
    return
  }
  await atomicWrite(file, JSON.stringify({ version: 1, threads }, null, 2) + '\n')
}

async function countOpenComments(docAbs: string): Promise<number> {
  try {
    const { threads } = await readComments(docAbs)
    return threads.filter((t) => (t as { status?: string })?.status === 'open').length
  } catch {
    return 0
  }
}

async function renameWithRetry(from: string, to: string, attempts = 5) {
  for (let i = 0; ; i++) {
    try {
      return await fs.rename(from, to)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (i >= attempts - 1 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw err
      await new Promise((r) => setTimeout(r, 50 * (i + 1)))
    }
  }
}
