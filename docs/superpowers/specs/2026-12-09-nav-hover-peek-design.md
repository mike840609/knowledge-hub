# Navigation rail: hover peek

2026-12-09 · Draft for approval

## Intent

The desktop navigation rail collapses to 48px of icons. A reader who works
collapsed still needs the labels — and the Knowledge tree — now and then, but
making the panel stay open takes 176px away from the document they are reading.
So the rail gets a middle state that costs nothing when nobody is looking at it:

- collapsed: icons only — the workspace, Search, the primary destinations, the
  account. The Knowledge tree is not there and does not need to be.
- the pointer rests on the rail: after a short intent delay the panel **peeks**
  open over the content, showing labels and the tree. The main column never
  moves.
- the pointer leaves: it closes after a short grace.
- the toggle pins it open, exactly as today. Pinned state is the only state that
  is stored.

The expand/collapse control stops sitting in the collapsed header all the time
(an always-on button among a column of icons reads as one more destination).
It appears with the peek, and on keyboard focus, and stays in sight on devices
that cannot hover.

## What exists today

- `src/components/shell/app-shell.tsx` — `<aside>` switches `w-12` /
  `w-[17rem]`, passes `compact` down to `WorkspaceSidebarContent`, and persists
  the collapsed state in `kh:nav-collapsed` through `usePersistedJson`.
- Compact already means icons: `primary-nav.tsx`, `search-nav-item.tsx`,
  `workspace-selector.tsx` and `user-menu.tsx` all render icon-only rows with
  `Tooltip`s.
- The `PanelLeftOpen` / `PanelLeftClose` toggle is always rendered in the
  aside's 48px header row, even when collapsed.
- `:root[data-nav-collapsed="true"] [data-nav-restoring]` in `globals.css`
  reserves 48px for the first paint, before React has read storage.
- `WorkspaceKnowledgeNavigation` portals the tree into the desktop slot, which
  stays mounted and `hidden` while compact, so peeking does not refetch or
  remount it.
- Below `lg` the sidebar is a `Drawer`; nothing here touches it.
- Eight e2e specs click `Expand navigation` / `Collapse navigation`
  (`tree-arrangement`, `account-navigation`, `linear-remediation`,
  `phase3-workspace-governance`, `keyboard-shortcuts`, `zz-explorer-collapse`,
  `zz-sidebar-comparison`, `team-workspaces-coming-soon`).

## Approaches

**A — overlay peek (chosen).** The aside stays 48px in the layout; a panel
inside it grows to 272px absolutely, over the content, with the popover
elevation and its own right border. Nothing reflows. The peeking panel is a
floating surface, which is what `shadow-popover` and `z-30` are for.

**B — animate the aside's width (rejected).** The layout gets the animation for
free, but every pass of the pointer pushes the document sideways, and a 176px
reflow is visible in the text the reader is following. It also re-fires on every
crossing of the rail on the way to the window edge.

Claude Code's own desktop and web clients use A: the panel peeks over the page,
a click on the toggle pins it, leaving closes it after a grace, `Esc` closes a
peek, and hovering waits for a moment of intent before opening
([dsh-claude-style changelog](https://github.com/Nwflower/dsh-claude-style/blob/HEAD/docs/CHANGELOG.md),
[dsh-sidebar-hover](https://github.com/ingeb0rga/dsh-sidebar-hover)). This
design copies those rules; the numbers are ours.

## Behaviour

The peek is one boolean (`peeking`) in a small hook, `use-nav-peek.ts`.

**Amended after the first implementation (2026-12-10):** the trigger is `pointermove` inside the rail, not
`pointerenter`, and an `armed` flag holds the rail shut after an explicit close (`Esc`, a pin, a route change) until
the pointer leaves and comes back. The pointer can already be over the rail when the panel collapses or before React
has hydrated, and an enter that never fires would leave the peek unreachable. The rest of this section reads as written.

1. **When a peek may start:** viewport is `lg`+, storage has been read
   (`navReady`), the panel is collapsed, and the pointer that enters is a mouse
   or a pen. A tap is a pointer too, so the event's `pointerType` — not a
   `matchMedia` capability report — decides; headless Chromium on Linux reports
   `hover: none` while still delivering a real mouse.
2. **Enter the rail** → after **180ms** of intent, peek.
3. **Leave the rail** → after **220ms** grace, close. A fresh entry peeks again.
4. **Click the toggle during a peek** → pin: `kh:nav-collapsed = false`, peek
   ends, panel is in the flow at 272px.
5. **Route change while peeking** → close. Clicking inside the panel does not
   close it unless it navigates (expanding a tree folder keeps the peek).
6. **`Esc` while peeking** → close. A menu or dialog that is open owns its own
   `Esc` (the existing `defaultPrevented` guard).
7. **An open popup holds the peek.** A menu or dialog portaled outside the panel
   would otherwise lose its trigger when the pointer travels onto it. While
   peeking, a document-level `pointermove` closes the peek only once the pointer
   is outside the rail *and* no `[role="menu"]`, `[role="dialog"]` or
   `[role="alertdialog"]` is drawn. **Drawn** matters: the block editor mounts its
   menus at rest, hidden and with `role="menu"`, so a document page always has some,
   and counting them held the peek shut on every document page (PR #439 critique,
   2026-12-10). `popupIsOpen()` skips what is hidden or inside a hidden container.
8. **Peeking never writes `kh:nav-collapsed`.** It is transient; a refresh
   starts from the stored state.
9. **Focus is not dropped by the swap.** The peek replaces compact rows with
   wide ones, so a focused row would unmount. If focus is inside the aside's
   content when the peek starts, focus the toggle first; it stays mounted and
   sits in the same corner.
10. **Pinned means pinned.** While expanded by the toggle, hovering does
    nothing; leaving does nothing.

## Layout

- The `<aside>` becomes `relative` and keeps `bg-kh-bg-sunken` and `border-r`.
  Its width stays `w-12` while collapsed and `w-[17rem]` while pinned, as today.
- Inside it, one panel (`absolute inset-y-0 left-0 z-30 overflow-hidden` while
  collapsed, `static w-full` while pinned) holds the header and
  `WorkspaceSidebarContent`. Widths: `w-12` at rest, `w-[17rem]` peeking.
  `transition-[width] duration-160 ease-out` applies only while collapsed; the
  pin/collapse click stays instant, as it is now.
- The panel's inner column is a fixed `w-[17rem]` whenever it is expanded, so
  the animation reveals a column that is already laid out instead of reflowing
  text. The close is the reverse (compact content, shrinking panel).
- Peeking adds `border-r border-kh-border bg-kh-bg-sunken shadow-popover`.
- `compact` passed to the content is `navCollapsed && !peeking`; both states are
  the existing rendering, so the tree, badges and tooltips follow for free.
- `z-30` sits above the main column and below menus (`z-50`) and tooltips
  (`z-[80]`).
- The pre-hydration rule keeps working: before `navReady` the panel is static
  and the aside is clipped to 48px by `data-nav-restoring`.

## The toggle's visibility

- Collapsed and not peeking: `opacity-0`, revealed by
  `focus-visible:opacity-100`, and always visible under `[@media(hover:none)]`
  so a touch device can still expand. The header keeps the 48×48 slot, so
  nothing shifts when it fades in.
- Peeking: visible with the panel, drawn as a pin (`Pin`) and its tooltip reads "Keep navigation open", because a
  click pins the panel. A sighted reader sees "keep this", and the pinned panel is told from a peek by the same
  mark. The control carries `data-peeking`.
- Its name and `aria-expanded` describe the pinned state, never the peek:
  "Expand navigation" / false while collapsed (even mid-peek), "Collapse
  navigation" / true while pinned. A pointer peek is not a disclosure a screen
  reader can be in, and a name that changes mid-hover breaks the pointer's
  target. Only the icon and the tooltip change while peeking; the name does not.

## Accessibility

- Peek is pointer-only and never required: keyboard users keep the tooltips for
  names and reach the toggle on the first Tab, which reveals it.
- `prefers-reduced-motion` is honoured by the global rule.
- Coarse pointers get no peek and a standing toggle.

## Tests

- **E2E** (new `tests/e2e/nav-hover-peek.spec.ts`): hover shows the labels and
  the tree; leaving returns to the 48px rail; the document does not move; the
  toggle stays hidden at rest and shows on hover; clicking the toggle during a
  peek pins; collapsing while the pointer rests on the rail does not re-open;
  `Esc` closes a peek; a route change closes it; the workspace menu survives
  moving onto it; a focused compact row hands focus to the toggle; a touch
  viewport keeps the toggle in sight.
- **Update** the eight specs that press the toggle: expanding by button now
  wants the hover that reveals it, or `⌘\`.

## Non-goals and limits

- No push-to-open mode, no rail resize, no peek on touch, no peek in the drawer.
- A tree row dragged out of a peeking panel ends the peek when the pointer
  leaves the panel. Dragging is a pinned-rail job; this is documented, not
  solved here.
- The design language's §11 gains one paragraph: a peek is a transient
  affordance, never a stored state.

## What is left to the builder

- Exact hook shape (`useNavPeek`) and how timers are cleared on unmount.
- Whether the intent/grace numbers above survive a hands-on pass; they are the
  first thing to tune.
- The focus hand-off in rule 9, verified with keyboard and pointer together.
