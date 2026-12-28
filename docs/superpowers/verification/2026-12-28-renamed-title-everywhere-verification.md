# A new title is shown wherever the page is named: before and after

Pictures for the amendment of 2026-12-28 in `docs/superpowers/specs/2026-11-19-creation-flow-design.md` (part 4), from production builds of `4722657` (`main`) and of the change on top of it, on a database holding only synthetic data. “Leave policy draft” is renamed to “Leave policy”.

## Left for Home at once, four seconds after the save

| Before | After |
| --- | --- |
| ![The sidebar and Recent have the old title](2026-12-28-renamed-title-everywhere/before-left-at-once.png) | ![Both have the new title](2026-12-28-renamed-title-everywhere/after-left-at-once.png) |
| The sidebar and Recent have the old title. | Both have the new title. |

## Dark

| Before | After |
| --- | --- |
| ![The old title in dark](2026-12-28-renamed-title-everywhere/before-left-at-once-dark.png) | ![The new title in dark](2026-12-28-renamed-title-everywhere/after-left-at-once-dark.png) |
| The old title in dark. | The new title in dark. |

## The page is open, its source closed and opened again

| Before | After |
| --- | --- |
| ![The sidebar is back to the old title](2026-12-28-renamed-title-everywhere/before-source-reopened.png) | ![The sidebar keeps the new title](2026-12-28-renamed-title-everywhere/after-source-reopened.png) |
| The sidebar is back to the old title. | The sidebar keeps the new title. |

## Moving on while the title is being saved

On the build with the change, a page was renamed, its save held back by 0 to 400 ms, and the reader moved on at once. Every round arrived where it was going, with the title saved.

| What followed the rename | Arrived |
| --- | --- |
| Create document | 18 of 18 |
| Archive document | 17 of 17 |
| A source, which redirects to its first document | 22 of 22 |
| Home, then a document up to 300 ms later | 18 of 18 |
