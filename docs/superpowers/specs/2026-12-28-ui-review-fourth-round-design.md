# Fourth round of UI review fixes

Status: accepted 2026-12-28. Five more findings of the review of every page. Each is a main action that
could not be seen, or was easy to get wrong. No migration, permission or API change.

## 1. A Source's page names its main action

The one filled button at the top of a synced Source was an icon. The action that leads now has words:
**Update from folder** when this browser remembers no folder, **Check for changes** when it does. The other
one stays an icon beside it. The Sources list keeps its icons: there every row has them.

## 2. Copy for Agent leads once there is something to copy

**Prepare context** is the primary button until the context is ready. Then **Copy for Agent** is, and
Prepare context is secondary. Changing the selection takes the prepared context away, and the order returns.

## 3. Report a problem does not choose for the reporter

- **Category** starts empty ("Choose a category"). It started at Sync, so a report sent as it stood was
  filed there. It is empty again after a report is sent.
- **Send report** is the primary button and is always available. With something missing it sends nothing,
  says what is missing, and moves the focus to it.
- **Employee ID**, which cannot be changed, comes last.

`SelectMenu` takes `null` with a `placeholder` for a choice not made yet.

## 4. The task filters apply by themselves

This replaces "Agent Tasks' search form keeps its labels and its Apply filters button" in
`2026-12-22-search-page-filters-design.md`. The form uses the Search page's live search: a choice applies
at once, typing after a pause, Enter at once. Without JavaScript a Search button is shown.

- **Completed** reads **Completed date**; it looked like a status. It is the Search page's `FilterPanel`. It
  is no longer opened by a date already in force, because it would cover the results: the button is marked
  and the chip gives the dates.
- The panel names the browser's own UTC offset from the start. It said UTC+00:00 and then sent the
  browser's. An offset in the address still wins while a date is in force, and none is sent without a date.
- The fields hold what was typed, not what the search made of it. Otherwise the answer would take a
  trailing space away from under the cursor, and a search that is refused would empty the field.

## 5. An empty Source says where you are

The page has the header every page has, **Sources › name**, and the Source's row in the sidebar is marked as
the current page. What it offers follows the Source:

- **Notes**, for someone who may write: **Create document**, then **Go to Sources**.
- **Any other Source:** **Go to Sources**. A new document without a folder is made in Notes, so offering it
  here would put it somewhere else. The text no longer asks for it either.

## Verification

Unit tests for each part, and browser tests for the task filters, the report form and the empty Source.
