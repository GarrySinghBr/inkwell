import { execFileSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HttpError } from './files.js'

/**
 * User settings, kept in ~/.inkwell/config.json (override with INKWELL_CONFIG).
 * The docs folder is where `inkwell` opens when run without a path; the author name is put on
 * your comments (unset means "use the default", see defaultAuthorName).
 */
export interface Config {
  docsFolder: string
  authorName?: string
  /** The local model the assistant uses (see ai.ts). */
  ai?: AiConfig
}

export interface AiConfig {
  /** An OpenAI-style API, e.g. http://localhost:11434/v1 for Ollama. */
  baseUrl: string
  model: string
}

let cachedDefaultAuthor: string | undefined

/** Your git user.name, or your login name if git has none. */
export function defaultAuthorName(): string {
  if (cachedDefaultAuthor !== undefined) return cachedDefaultAuthor
  let name = ''
  try {
    name = execFileSync('git', ['config', '--get', 'user.name'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
      windowsHide: true,
    }).trim()
  } catch {
    // git missing or no name set
  }
  if (!name) {
    try {
      name = os.userInfo().username
    } catch {
      // no user info
    }
  }
  cachedDefaultAuthor = name || 'You'
  return cachedDefaultAuthor
}

export function authorNameOf(config: Config): string {
  return config.authorName || defaultAuthorName()
}

export function configPath(): string {
  return process.env.INKWELL_CONFIG ?? path.join(os.homedir(), '.inkwell', 'config.json')
}

/** The user's Documents folder. On Windows it's often moved (into OneDrive, for one), so ask the registry. */
function documentsDir(): string {
  if (process.platform === 'win32') {
    try {
      const out = execFileSync(
        'reg',
        ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', '/v', 'Personal'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000, windowsHide: true },
      )
      const match = /Personal\s+REG_\w+\s+(.+)/.exec(out)
      if (match) {
        const dir = match[1].trim().replace(/%([^%]+)%/g, (whole, name: string) => process.env[name] ?? whole)
        if (path.isAbsolute(dir) && !dir.includes('%')) return dir
      }
    } catch {
      // fall back below
    }
  }
  return path.join(os.homedir(), 'Documents')
}

export function defaultDocsFolder(): string {
  return path.join(documentsDir(), 'Inkwell')
}

export async function loadConfig(): Promise<Config> {
  try {
    const raw = JSON.parse(await fs.readFile(configPath(), 'utf8'))
    const docsFolder =
      typeof raw?.docsFolder === 'string' && path.isAbsolute(raw.docsFolder) ? raw.docsFolder : defaultDocsFolder()
    const authorName = typeof raw?.authorName === 'string' && raw.authorName.trim() ? raw.authorName.trim() : undefined
    const ai =
      typeof raw?.ai?.baseUrl === 'string' && typeof raw?.ai?.model === 'string'
        ? { baseUrl: raw.ai.baseUrl, model: raw.ai.model }
        : undefined
    return { docsFolder, authorName, ai }
  } catch {
    // missing or unreadable: use defaults
  }
  return { docsFolder: defaultDocsFolder() }
}

export async function saveConfig(config: Config): Promise<void> {
  const file = configPath()
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, JSON.stringify(config, null, 2) + '\n', 'utf8')
}

/** Validate a folder path typed by the user, creating the folder if it doesn't exist yet. */
export async function prepareFolder(input: unknown): Promise<string> {
  if (typeof input !== 'string' || !input.trim()) throw new HttpError(400, 'Choose a folder')
  let dir = input.trim().replace(/^["']|["']$/g, '')
  if (dir === '~' || dir.startsWith('~/') || dir.startsWith('~\\')) dir = path.join(os.homedir(), dir.slice(1))
  if (!path.isAbsolute(dir)) throw new HttpError(400, 'Use a full path, like C:\\Users\\you\\Documents\\Inkwell')
  dir = path.resolve(dir)
  try {
    const stat = await fs.stat(dir)
    if (!stat.isDirectory()) throw new HttpError(400, 'That path is a file, not a folder')
  } catch (err) {
    if (err instanceof HttpError) throw err
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw new HttpError(400, `Can't use that folder`)
    try {
      await fs.mkdir(dir, { recursive: true })
    } catch {
      throw new HttpError(400, `Couldn't create ${dir}`)
    }
  }
  return dir
}

const HIDDEN_DIRS = new Set(['node_modules', '$RECYCLE.BIN', 'System Volume Information'])

/** Subfolders of a folder, for the folder picker in Settings. */
export async function listFolders(input: unknown): Promise<{ path: string; parent: string | null; dirs: string[] }> {
  const dir = typeof input === 'string' && path.isAbsolute(input) ? path.resolve(input) : os.homedir()
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    throw new HttpError(404, `Can't open ${dir}`)
  }
  const dirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !HIDDEN_DIRS.has(e.name))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  const parent = path.dirname(dir)
  return { path: dir, parent: parent === dir ? null : parent, dirs }
}
