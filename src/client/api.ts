export interface DocInfo {
  path: string
  name: string
  mtime: number
  openComments: number
}

export interface Workspace {
  root: string
  name: string
  initialDoc: string | null
  files: DocInfo[]
}

export interface LoadedDoc {
  path: string
  content: string
  mtime: number
}

export class ConflictError extends Error {}

/** The file isn't there any more (deleted or moved outside Inkwell). */
export class MissingError extends Error {}

export interface Settings {
  /** Where `inkwell` opens with no path, and where new docs go after you pick it. */
  docsFolder: string
  /** Put on your comments. */
  authorName: string
  /** What authorName falls back to: your git user.name. */
  defaultAuthorName: string
  defaultDocsFolder: string
  configPath: string
  /** The folder Inkwell is showing right now. */
  root: string
}

export interface FolderListing {
  path: string
  parent: string | null
  dirs: string[]
}

export interface AiStatus {
  baseUrl: string
  model: string
  reachable: boolean
  models: string[]
  error: string | null
}

export type TemplateId = 'blank' | 'design-doc'

// ---------- Comments ----------

export interface Author {
  name: string
  /** 'ai' marks comments written by an assistant, so they can be told apart from people's. */
  type: 'person' | 'ai'
}

export interface Comment {
  id: string
  body: string
  createdAt: string
  /** Missing on comments made before authors were recorded. */
  author?: Author
}

/** Where a thread points in the doc: the exact text plus a little context to find it again. */
export interface Anchor {
  quote: string
  prefix: string
  suffix: string
}

export interface Thread {
  id: string
  /** 'text': a selected span. 'block': a note pinned to a whole paragraph from the margin. */
  kind: 'text' | 'block'
  anchor: Anchor
  status: 'open' | 'resolved'
  createdAt: string
  resolvedAt?: string
  comments: Comment[]
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (res.status === 409) throw new ConflictError('File changed on disk')
  const body = await res.json().catch(() => ({}))
  if (res.status === 404) throw new MissingError(body.error ?? 'File not found')
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`)
  return body as T
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export const api = {
  deleteDoc: (path: string) => request<{ ok: true }>('/api/doc', json('DELETE', { path })),
  createDoc: (title: string, template: TemplateId) =>
    request<{ path: string }>('/api/doc', json('POST', { title, template })),
  settings: () => request<Settings>('/api/settings'),
  aiStatus: () => request<AiStatus>('/api/ai'),
  saveAi: (patch: { baseUrl?: string; model?: string }) => request<AiStatus>('/api/ai', json('PUT', patch)),
  saveSettings: (patch: { docsFolder?: string; authorName?: string }) =>
    request<Settings>('/api/settings', json('PUT', patch)),
  folders: (path?: string) =>
    request<FolderListing>(`/api/folders${path ? `?path=${encodeURIComponent(path)}` : ''}`),
  workspace: () => request<Workspace>('/api/workspace'),
  load: (path: string) => request<LoadedDoc>(`/api/doc?path=${encodeURIComponent(path)}`),
  save: (path: string, content: string, baseMtime: number | null) =>
    request<{ path: string; mtime: number }>('/api/doc', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, content, baseMtime }),
    }),
  loadComments: (path: string) => request<{ threads: Thread[] }>(`/api/comments?path=${encodeURIComponent(path)}`),
  saveComments: (path: string, threads: Thread[]) =>
    request<{ ok: true }>('/api/comments', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, threads }),
    }),
}
