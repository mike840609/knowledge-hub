# The search page's filters are buttons, not a form

| | |
|---|---|
| Date | 2026-12-22 |
| Status | Implemented |
| Follows | `2026-12-22-list-filter-controls-design.md` (the same row, for a page that must work without JavaScript) |
| Contract | `frontend-design-language.md` |

## Why

The search page already searched as the reader typed, and still showed a 40px primary Search button that did nothing more.
Its filters sat behind "Advanced filters", which opened a form of seven fields over four lines and pushed the results
down. "Saved searches · 0/20 · Personal" held a line of its own on every visit, used or not. On a phone the results
began below all of it.

## The row

```text
[ 🔍 Search documents…                                   ]
[This workspace ▾] [All sources ▾] [Updated ▾] [Path ▾]        [Display]
 Updated from: 2026-01-01 ×   Clear filters
```

- **No visible Search button.** Typing applies after the pause, a choice applies at once. Enter still works from every
  text field, because a visually hidden submit button is the form's default button; a form with several text fields and
  no submit button ignores Enter. With JavaScript off, `<noscript>` shows the button, as on Updates.
- **Scope and Source** are native `Select`s whose values name them ("All sources"). Scope is not shown while team
  workspaces are off: its only other value could not be chosen. It is shown if the URL already asks for all workspaces.
- **Updated, Path and Display** are `FilterPanel`s: a `<details>` whose summary is a `quiet` button (`soft` while
  something in it is in force) and whose body is a popover-look panel under it. Display holds the sort and Include
  archived.
- **Chips stay**, now under the row. They say what the value is and remove it in one press.

### Why `<details>` and not a Base UI popover or the `popover` attribute

The fields must be in the form, and usable, before or without hydration. A Base UI popover renders nothing until its
script runs. The `popover` attribute works without script, but placing it under its button needs CSS anchor
positioning, which Firefox does not have. `FilterPanel` adds what `<details>` lacks when script is there: Escape closes
it and returns focus to its button, pressing or tabbing outside closes it, and Enter in a field closes it as it
applies. The panels share a `name`, so opening one closes the others even without script.

Below 640px a panel spans the row and opens under all of it, so no button's position can push it off the screen. From
640px it opens under its button, and moves left by as much as it would pass the row's end.

## A removed filter stays removed

The fields are uncontrolled, so a chip, Clear filters or a saved search changed the URL and left the old value in its
field; the next keystroke then sent it again. The form now compares what the page answers with what it last sent. When
the address changed for another reason, the fields take the address's values. A late answer to the reader's own typing
is not another reason, so it never overwrites what they are typing.

Pressing a link to another search (a chip, Clear filters, a saved search) writes that search into the fields at once,
before its page arrives, so words typed meanwhile are added to it and are not lost. It also ends the wait for anything
sent earlier: a search that was typed and undone is never answered, and Back or a later link to it must still be followed.

## Saved searches

A button in the page header opens them in a popover: the list, each with Rename and Delete, and a field to save the
current search. Closing it abandons a rename that was not finished. The limit of 20 is mentioned once it is reached. Storage, validation and conflict handling are unchanged.

## Not in this change

Agent Tasks' search form keeps its labels and its Apply filters button (replaced: `2026-12-28-ui-review-fourth-round-design.md` §4). The URL parameters are the same.
