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

// ---------- Comments ----------

export interface Comment {
  id: string
  body: string
  createdAt: string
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
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`)
  return body as T
}

export const api = {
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
