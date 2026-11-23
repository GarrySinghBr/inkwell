import { existsSync, promises as fs, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import open from 'open'
import { loadConfig } from './config.js'
import { MARKDOWN_EXT, toRel } from './files.js'
import { startServer } from './start.js'

const HELP = `inkwell — a minimal local editor for Markdown docs

Usage:
  inkwell                 open your docs folder (change it in Settings;
                          starts as Documents/Inkwell)
  inkwell .               open the current folder
  inkwell <folder>        open a folder of Markdown files
  inkwell <file.md>       open one file (created if it doesn't exist)

Options:
  --port <n>              port to use (default 4747, next free one if taken)
  --no-open               don't open a browser tab
  -h, --help              show this help
`

async function main(argv: string[]) {
  let target: string | null = null
  let port = 4747
  let shouldOpen = true
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') return void console.log(HELP)
    else if (arg === '--no-open') shouldOpen = false
    else if (arg === '--port') port = Number(argv[++i])
    else target = arg
  }
  if (!Number.isInteger(port) || port <= 0) throw new Error('--port must be a number')

  if (target === null) {
    const { docsFolder } = await loadConfig()
    if (!existsSync(docsFolder)) {
      await fs.mkdir(docsFolder, { recursive: true })
      console.log(`Created your docs folder: ${docsFolder}`)
    }
    target = docsFolder
  }

  const abs = path.resolve(target)
  let root = abs
  let initialDoc: string | undefined

  if (MARKDOWN_EXT.test(abs) && (!existsSync(abs) || statSync(abs).isFile())) {
    root = path.dirname(abs)
    if (!existsSync(abs)) {
      await fs.mkdir(root, { recursive: true })
      await fs.writeFile(abs, `# ${path.basename(abs).replace(MARKDOWN_EXT, '')}\n`, 'utf8')
      console.log(`Created ${abs}`)
    }
    initialDoc = toRel(root, abs)
  } else if (!existsSync(abs) || !statSync(abs).isDirectory()) {
    throw new Error(`Not a folder or Markdown file: ${abs}`)
  }

  const clientDir = fileURLToPath(new URL('../client', import.meta.url))
  if (!existsSync(path.join(clientDir, 'index.html'))) {
    throw new Error('The editor UI is not built yet. Run `npm run build` in the inkwell repo.')
  }

  const { url } = await startServer({ root, clientDir, initialDoc, port, findFreePort: true })
  const pageUrl = initialDoc ? `${url}/?doc=${encodeURIComponent(initialDoc)}` : url
  console.log(`Inkwell is editing ${root}`)
  console.log(`  ${pageUrl}`)
  console.log('Press Ctrl+C to stop.')
  if (shouldOpen) await open(pageUrl)
}

main(process.argv.slice(2)).catch((err) => {
  console.error(`inkwell: ${err instanceof Error ? err.message : err}`)
  process.exit(1)
})
