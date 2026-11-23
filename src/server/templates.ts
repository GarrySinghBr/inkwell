import os from 'node:os'

/** Starting content for new docs. The client lists the same ids in NewDocDialog. */
export const TEMPLATES: Record<string, (title: string) => string> = {
  blank: (title) => `# ${title}\n`,
  'design-doc': (title) => `# ${title}

**Author:** ${author()} · **Status:** Draft · **Last updated:** ${today()}

## Summary

One paragraph: what are we building, and why now?

## Goals

- What this must do
- How we'll know it worked

## Non-goals

- What we are deliberately leaving out

## Proposal

Describe the design. Diagrams, data flow, APIs.

## Alternatives considered

| Option | Pros | Cons |
| ------ | ---- | ---- |
| A      |      |      |
| B      |      |      |

## Risks and open questions

- [ ] Open question one
- [ ] Open question two

## Rollout

How this ships, and how we roll it back.
`,
}

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function author(): string {
  try {
    return os.userInfo().username || 'you'
  } catch {
    return 'you'
  }
}
