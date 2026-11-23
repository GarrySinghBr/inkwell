# Inkwell

A minimal local editor for Markdown design docs. Run it on a file or folder and it opens in a
browser tab where you write formatted text, like Google Docs, while the file on disk stays plain
Markdown that still works in VS Code, GitHub, or anywhere else.

## Use it

```sh
npm install
npm run build
npm link            # makes the `inkwell` command available everywhere

inkwell                 # open your docs folder (Documents/Inkwell until you change it)
inkwell .               # edit the Markdown files in the current folder
inkwell docs/           # edit a folder
inkwell docs/auth.md    # open one file (created if missing)
```

Options: `--port <n>` (default 4747; the next free port is used if it's taken), `--no-open`.

## Docs folder and new docs

- **Docs folder:** running `inkwell` with no path opens your docs folder. It starts as
  `Documents/Inkwell` and is created the first time. Change it in **Settings** (bottom of the
  sidebar): type a path or click **Browse** to pick one. Inkwell switches to it right away
- **New doc:** the button at the top of the sidebar. Give it a title and pick **Blank** or
  **Design doc** (a template with summary, goals, proposal, alternatives, risks and rollout).
  The file is named from the title (`Auth redesign` → `auth-redesign.md`, or `-2` if that's taken)
  and saved in the folder you're viewing
- **Delete a doc:** right-click it in the sidebar and choose **Delete…**. The dialog asks twice
  (Delete, then Delete permanently) before removing the file and its comments from the folder.
  It can't be undone
- If a doc is deleted outside Inkwell while it's open, Inkwell stops saving it and says so,
  rather than quietly recreating the file; **Save it again** brings it back
- Settings live in `~/.inkwell/config.json`. Theme (System, Light, Dark) is in Settings too

## What works now

- **`/` commands:** type `/` for a menu of block types. Filter by typing (`/h1`, `/todo`, `/table`)
  and press Enter, or type an exact shortcut plus a space (`/h2 `) to convert straight away
- **Formatted / Markdown toggle** in the top bar: switch to the file's plain Markdown text, edit it
  directly (saved exactly as typed), and switch back
- **Block-type dropdown** in the top bar (Text, Heading 1–4, lists, quote, code), like Google Docs
- **Enter moves to the next line** with no gap, like Google Docs; press it twice for a blank line
- Markdown shortcuts as you type (`## ` for headings, `- ` for lists, `**bold**`, and so on)
- A selection menu for bold, italic, strikethrough, code, links, headings and quotes
- Task lists, tables, code blocks, blockquotes
- Autosave about 0.8s after you stop typing, plus `Ctrl+S`
- Atomic saves: a temp file is written first, then swapped in, so a crash can't leave a half-written doc
- Conflict check: if the file changed on disk since you opened it, Inkwell asks before overwriting
- YAML front matter and Windows line endings are preserved
- Light and dark themes (follows your system; change it in Settings)
- Sidebar listing every Markdown file in the folder, with a badge for open comments

## Comments

- **Comment on text:** select it and press `Ctrl+Alt+M` (or the speech-bubble button in the selection menu)
- **Note on a paragraph:** click the empty space to the right of it. A hint shows where the note will go
- Comments sit beside the text they're on, pushed apart so they never overlap
- Reply, resolve, reopen and delete. The speech-bubble button in the top bar opens a list of every
  comment with Open / Resolved / All filters; click one to jump to its text
- When the window is too narrow for the side space, comments open in that slide-out list instead
- Stored next to the doc as `<name>.md.comments.json`, so the Markdown stays clean. Each comment
  remembers its text plus a little context and finds it again when the doc is reopened, even after
  edits elsewhere. If its text is deleted, the comment moves to a "Detached" section rather than
  disappearing

## Develop

```sh
npm run dev        # API on :4747 + UI with hot reload on :5173
npm run typecheck
npm run build      # outputs dist/client (UI) and dist/server (CLI + API)
```

The dev server edits docs in `.inkwell-dev/docs` (git-ignored); set `INKWELL_ROOT=/some/folder` to
use a different folder. Settings changed while developing are saved to `.inkwell-dev/config.json`,
not your real `~/.inkwell` config.

### Layout

```
bin/inkwell.js        CLI entry (runs dist/server/cli.js)
src/server/           Hono API: list, read and save docs; serves the built UI
src/client/           React + TipTap editor UI
```

## Known Markdown round-trip quirks

The editor re-serializes the whole doc on save, so some source formatting is normalized after
your first edit (opening a file never rewrites it):

- Table columns are padded to line up
- `*italic*` and `_italic_` both come out as one style
- Raw `<angle brackets>` in text are saved as `&lt;angle brackets&gt;`
- Each line you start with Enter is its own Markdown paragraph (a blank line apart in the file).
  A blank line you add on purpose is saved as `&nbsp;`, since Markdown would otherwise drop it;
  GitHub shows it as an empty line too

## Roadmap

1. ~~Scaffold~~
2. ~~Core editor and autosave~~
3. Workspace: ~~create docs, docs folder setting~~; next: rename, delete and search docs, and
   reload live when files change outside Inkwell
4. ~~Comments in the side space~~ (next: editing a comment; re-attaching a detached comment
   after undo without reopening the doc)
5. Polish: ~~raw Markdown view~~; next: outline, focus mode, word count
6. Install: global CLI, optional desktop app
