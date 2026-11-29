# Inkwell

## Motivation

Design docs tend to live in two bad places. Google Docs is easy to write and comment in, but the
doc ends up far from the code and nobody updates it. A Markdown file in the repo stays close to
the code, but editing raw Markdown is clunky and there's nowhere to leave a note like "check this
with the API team" without it ending up in the doc itself.

Inkwell is a local editor that sits in between. You write in a normal-feeling editor, comments go
in the margin, and the file on disk is still plain Markdown you can commit, diff and read on
GitHub. The aim is to make a design doc something you keep working on, not something you write
once and forget.

## Setup

Needs Node 20.19 or newer.

```sh
npm install
npm run build
npm link
```

`npm link` puts the `inkwell` command on your PATH.

## Usage

```sh
inkwell                # your docs folder (Documents/Inkwell by default)
inkwell .              # the current folder
inkwell path/to/docs   # any folder
inkwell auth.md        # one file, created if it doesn't exist
```

It opens a tab at `http://localhost:4747`. Use `--port` to pick another port and `--no-open` to
skip opening the browser.

The basics:

- Docs save on their own as you type. `Ctrl+S` saves straight away.
- Type `/` for headings, lists, to-dos, tables and code blocks.
- Select text and press `Ctrl+Alt+M` to comment on it, or click the empty space beside a
  paragraph to leave a note on the whole paragraph. Comments can be replied to, resolved and
  reopened.
- New doc is at the top of the sidebar, with a blank option and a design doc template.
- Right-click a doc in the sidebar to delete it. It asks you to confirm twice.
- The Markdown toggle in the top bar shows the raw file, which you can edit directly.
- Settings, at the bottom of the sidebar, is where you change your name, the docs folder and theme.
  Your name goes on your comments and defaults to your git name.

## Ink Agent

The Ink Agent button in the top bar opens a chat on the right. You can ask it about the doc, or
have it write and edit: draft a section, reword the text you've selected, or review the doc and
leave comments in the margin. Its edits land in the doc straight away and `Ctrl+Z` undoes them.

It runs on a model on your own computer, through any OpenAI-style server: Ollama, LM Studio or
llama.cpp. Nothing is sent anywhere else. With Ollama:

```sh
ollama pull qwen2.5:7b
```

Then open Ink Agent, check the server address (`http://localhost:11434/v1` for Ollama) and
pick the model. A 7–8B model runs well on a GPU with 8 GB of memory.

## How files are stored

Each doc is a normal `.md` file. Comments are kept next to it in `name.md.comments.json`, so the
Markdown stays clean. Settings are in `~/.inkwell/config.json`.

Inkwell rewrites the Markdown in its own style when you edit a doc. Opening a doc without
changing it leaves the file alone. A few things to know:

- Table columns get padded so they line up.
- `*italic*` and `_italic_` are saved the same way.
- A blank line you add on purpose is saved as `&nbsp;`, because Markdown would otherwise drop it.
- YAML front matter and Windows line endings are kept as they are.

If the file changes on disk while it's open, Inkwell asks before overwriting it. If it's
deleted, Inkwell stops saving and lets you put it back.

## Development

```sh
npm run dev         # UI on :5173 with hot reload, API on :4747
npm run typecheck
npm run build
```

The dev server edits docs in `.inkwell-dev/docs`, which git ignores. Set `INKWELL_ROOT` to use
another folder.

The server is in `src/server` (Hono) and the editor is in `src/client` (React and TipTap).

## License

MIT
