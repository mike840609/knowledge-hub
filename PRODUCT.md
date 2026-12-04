# Product

## Register

product

## Users

Internal teams in one company, on a self-hosted instance: engineers, PMs and the people they work with. Each person keeps notes in a personal My Space, imports synced Markdown folders, and shares pages with colleagues for review. Engineers also connect a coding agent (Claude Code, OpenCode) that searches and reads My Space, saves finished tasks, and pushes documents for review. They come to a screen with a job in mind: find a note, read it, edit it, answer a discussion, or check what their agent did.

## Product Purpose

Knowledge Hub keeps a team's Markdown knowledge in one place: write or import it, link it, search it, share it for discussion, and export it back out as Markdown. It succeeds when people find and act on the right document quickly, and when an agent's output arrives where people already read and review.

## Brand Personality

Quiet, precise, dependable. A workbench, not a showcase: the content and the next action carry the screen, and the chrome stays out of the way. The voice is plain and specific, saying what something does and what it grants, without marketing tone.

## Anti-references

- Flashy SaaS marketing style: heavily rounded cards, gradients, hero metrics, decorative illustration, sections that announce themselves louder than their content.
- Anything that trades density and scanning speed for spectacle.

## Design Principles

- **Density serves scanning.** Compact rows, clear hierarchy and consistent separators let people find the item and act; decoration earns no space.
- **Say it once.** Each fact (a skill's access, a link's grant, a document's state) has one place on a page; other places point to it.
- **The next action is obvious.** Every screen leads with what the person came to do, and empty states say how to get started.
- **Honest about access.** What a link, token or role grants is stated plainly where it is granted; the UI never implies more than the server allows.
- **One system, two themes.** Every surface reads from the shared tokens and works equally in light and dark.

## Accessibility & Inclusion

WCAG 2.2 AA. Text contrast is enforced by tests (`tests/unit/button-contrast.test.ts`), keyboard and focus behaviour are specified in the frontend design language, motion is minimal and respects reduced motion, and colour is never the only carrier of meaning.

The visual contract (tokens, radii, type, surfaces) lives in `docs/superpowers/specs/frontend-design-language.md`.
