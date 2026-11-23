// Dev-only entry: API server for `npm run dev`. Vite serves the UI and proxies /api here.
// Set INKWELL_ROOT to edit a different folder; defaults to ./examples. Settings changed in dev
// go to ./.inkwell-dev/config.json, not your real ~/.inkwell config.
import path from 'node:path'
import { startServer } from './start.js'

process.env.INKWELL_CONFIG ??= path.resolve('.inkwell-dev/config.json')

const root = path.resolve(process.env.INKWELL_ROOT ?? 'examples')
const { url } = await startServer({ root, port: 4747 })
console.log(`Inkwell API on ${url}, editing ${root}`)
console.log('Open the UI at http://localhost:5173')
