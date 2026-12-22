# One look for list filters, and quieter lists

| | |
|---|---|
| Date | 2026-12-22 |
| Status | Implemented |
| Amends | `2026-11-04-inbox-discussion-index-design.md` (the Unread control, the page's sentence and its empty state), `2026-09-29-personal-workspace-knowledge-graph-design.md` (where the graph's switches sit) |
| Contract | `frontend-design-language.md` |

## Why

A scan of the app against Linear and Notion found four ways to narrow a list: bare checkboxes on Sources and Graph, a
checkbox beside a native select on Updates, and a pressed button on Inbox. The same scan found page sentences that never
go away, empty states of four shapes, search excerpts that still show Markdown, and, on a phone, a code block whose
language and Copy button cover its first line.

## Filters

| Question | Control | Where |
|---|---|---|
| Does one condition hold? | `FilterToggle` | Needs attention (Sources), Unread only (Updates), Unread (Inbox) |
| Which one of several? | `SelectMenu` (or `Select`, below) | Source (Graph), Folder (Updates), Status (Inbox) |
| How is the list arranged, and what does it include? | `DisplayMenu` | Order and Show archived (Sources), Unlinked documents and Unresolved links (Graph) |

- `FilterToggle` is a native checkbox drawn as a `quiet` button (a new variant: a ghost with the plain `border`), and as `soft` while checked. It stays a checkbox, not an
  `aria-pressed` button, because Updates is a GET form that works without JavaScript. A count follows the name; zero is
  not shown.
- `DisplayMenu` is a `quiet` button named Display that opens a menu of checkbox and radio rows. It turns `soft`, and says
  "changed" to assistive technology, while anything in it differs from the default: a choice kept in a closed menu must
  still show that it was made.
- Updates keeps its native `Select`. The page is server-rendered and its filters work without JavaScript; replacing the
  list to match the others would cost that.
- "Orphans" and "Unresolved" become "Unlinked documents" and "Unresolved links", so the "About graph filters" disclosure
  that explained them is gone. The URL keeps `orphans` and `unresolved`.
- The graph's totals, its number of matches and its actions share one line. What the find box does is said by its
  placeholder, and in full to assistive technology.

## Sentences and empty states

- Inbox no longer opens with its sentence in the one-column layout. The empty list says it, and the two-column layout
  keeps it where nothing is selected.
- The Shares sentences are one line each. They still say what a link gives access to: that is a fact about access, not
  help.
- Inbox, Updates and Source health use `EmptyState`. Its `description` becomes optional, for a state whose title and
  action say everything.

## Lists, excerpts and code

- An Insights document list uses the row Recent has on Home: an icon, the title, where it is, and when its current
  revision was saved.
- `plainSearchSnippet` drops task boxes, code fences with their language, and rules, including a table's. It runs when a
  result is shown, so no index is rebuilt. `/api/agent/search` returns the stored text and does not change.
- Below 640px a code block leaves room above its first line for the corner, in the reader and in the editor.

## Not in this change

The search page's form, the share dialog, workspace settings and the sidebar's page switch.
