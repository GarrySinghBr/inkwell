import { serve } from '@hono/node-server'
import { createApp, type AppOptions } from './app.js'

export interface StartOptions extends AppOptions {
  port: number
  /** Try the next ports if the requested one is taken. */
  findFreePort?: boolean
}

export async function startServer(opts: StartOptions): Promise<{ url: string; port: number }> {
  const app = createApp(opts)
  const tries = opts.findFreePort ? 20 : 1
  for (let i = 0; i < tries; i++) {
    const port = opts.port + i
    try {
      await new Promise<void>((resolve, reject) => {
        const server = serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => resolve())
        server.once('error', reject)
      })
      return { url: `http://localhost:${port}`, port }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE' || i === tries - 1) throw err
    }
  }
  throw new Error('No free port found')
}
