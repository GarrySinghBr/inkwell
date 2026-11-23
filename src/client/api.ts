export interface DocInfo {
  path: string
  name: string
  mtime: number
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
}
