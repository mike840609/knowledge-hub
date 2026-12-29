# Reviewing documents beside a list

The screenshots compare production builds of main at `84c69d9a` and the desktop changes at `5409f7fa`, with forced-color examples from `6c9387f4` and the long-note and JavaScript-off examples from `393b49e8`. Each pair shows the same synthetic workspace, theme and window size in Chromium with reduced motion. The high contrast examples use Chromium’s forced colors emulation. The original Search and Copy for Agent pages have no preview button. For those comparisons, the same document was opened from the sidebar on main and from the list in the new version.

The sidebar label, both Inbox filter bars, the editor detail and the Agents setup example show the relevant area of the browser. All other images show the full window. The long saved-search menu, failed requests and size error use controlled responses. The long-note example shows an intermittent timeout on main with no simulated failures. Selection, preparation, previews, archiving, pagination and deleting and restoring a search use the application API with an isolated MariaDB database.

## Checks to repeat

- Open a document beside Home at 1280px, then widen the window to 1920px. Recent should use the full list width first and then share the row with Discussions. Try the narrowest and widest sidebar settings.
- In Search, press ↓ from the query, then End and Alt+Enter. The last result should stay in view. Escape should restore focus and the previous scroll position. Enter should still open the document. Include archived results and check that they have a status and a working link.
- In Copy for Agent, press ↓ from Find documents, use Space to select two documents and preview one with Alt+Enter. Press Escape, then filter one out. Prepare context and verify both are in the Markdown. Return to the list and remove a document. The previous preview should disappear.
- Emulate forced colors in light and dark appearances. Check two documents and move focus. Both checks should stay visible. The solid focus outline should follow the keyboard while the previewed row has a dashed outline.
- Open Inbox with `?kind=mention`. The selected relationship and list should agree on the first visit and on reload. Simulate a failed filter change. Retry should keep the current filter, and Clear filters should return focus to All.
- Open a page past the end of the results. Go to first page should keep the query, dates, source, sort and archive setting. Try a keyword that matches only an archived document, include archived results, sort by newest and choose a path with no matches. Search without filters should find that document without resetting the sort.
- In Saved searches, rename a search and cancel, then delete it, undo and reload.
- Open a 10,000-paragraph document directly in a new tab and confirm that the last paragraph is editable. Type at the beginning and check that the changes save. Turn Full width on and open the discussions rail. Text should return to the usual measure until the rail closes. Use `EDITOR_BENCHMARK=1 npm run test:e2e -- zz-editor-latency` for the typing and outline checks on an idle machine.
- Turn JavaScript off and open a document by its address. Download latest Markdown should return the most recently saved version. Enable JavaScript, reload and confirm that the document replaces the loading skeleton.

## Desktop

**Home makes room for Recent when the preview is open** (1280 × 768)

| Before | After |
| --- | --- |
| ![Two columns squeeze long titles and the Discussions link wraps](2026-12-28-desktop-workflows/before-home-preview.png) | ![Recent uses the width of the list and the open document stays marked](2026-12-28-desktop-workflows/after-home-preview.png) |
| Two columns squeeze long titles and the Discussions link wraps. | Recent uses the width of the list and the open document stays marked. |

**Search keeps the result and its context together** (1440 × 840)

| Before | After |
| --- | --- |
| ![The title and snippet compete with two fixed columns](2026-12-28-desktop-workflows/before-search-preview-1440.png) | ![Metadata moves below the snippet and the previewed result stays marked](2026-12-28-desktop-workflows/after-search-preview-1440.png) |
| The title and snippet compete with two fixed columns. | Metadata moves below the snippet and the previewed result stays marked. |

**Copy for Agent can show the list and document side by side** (1280 × 768)

| Before | After |
| --- | --- |
| ![The selection column leaves little room for document names](2026-12-28-desktop-workflows/before-agent-split.png) | ![The list uses the pane and View selected reaches the selection below](2026-12-28-desktop-workflows/after-agent-split.png) |
| The selection column leaves little room for document names. | The list uses the pane and View selected reaches the selection below. |

**Preparing context leads straight to the Markdown and copy action** (1440 × 800)

| Before | After |
| --- | --- |
| ![The Markdown begins below the window even though Copy is already visible](2026-12-28-desktop-workflows/before-agent-prepared.png) | ![The focused preview, size and copy action are in view](2026-12-28-desktop-workflows/after-agent-prepared.png) |
| The Markdown begins below the window even though Copy is already visible. | The focused preview, size and copy action are in view. |

**The wide Inbox offers one way out of an empty filter** (1920 × 1080)

| Before | After |
| --- | --- |
| ![The list has no discussions but the pane says to select one](2026-12-28-desktop-workflows/before-inbox-wide.png) | ![The pane explains why it is empty and offers Clear filters](2026-12-28-desktop-workflows/after-inbox-wide.png) |
| The list has no discussions but the pane says to select one. | The pane explains why it is empty and offers Clear filters. |

<details>
<summary>Additional desktop comparisons (26 pairs)</summary>

**Selected documents stand out while moving through the list** (1440 × 840)

| Before | After |
| --- | --- |
| ![Small checks are the only selection cues](2026-12-28-desktop-workflows/before-agent-keyboard.png) | ![The selected rows are highlighted and the keyboard hints are visible](2026-12-28-desktop-workflows/after-agent-keyboard.png) |
| Small checks are the only selection cues. | The selected rows are highlighted and the keyboard hints are visible. |

**System colors distinguish a checked document from the focused one** (1440 × 860)

| Before | After |
| --- | --- |
| ![Both checked documents look unchecked and many controls appear focused](2026-12-28-desktop-workflows/before-agent-high-contrast.png) | ![Both documents have checkmarks and only Release checklist has a focus outline](2026-12-28-desktop-workflows/after-agent-high-contrast.png) |
| Both checked documents look unchecked and many controls appear focused. | Both documents have checkmarks and only Release checklist has a focus outline. |

**The previewed search result stays marked in forced colors** (1440 × 860)

| Before | After |
| --- | --- |
| ![Outlines cover every result and obscure the document open at the right](2026-12-28-desktop-workflows/before-search-high-contrast.png) | ![A dashed outline identifies the previewed result while the close button has keyboard focus](2026-12-28-desktop-workflows/after-search-high-contrast.png) |
| Outlines cover every result and obscure the document open at the right. | A dashed outline identifies the previewed result while the close button has keyboard focus. |

**The current tab and Unread checkbox in dark forced colors, shown in detail** (494 × 176)

| Before | After |
| --- | --- |
| ![The active filter and checked state are hard to distinguish](2026-12-28-desktop-workflows/before-inbox-high-contrast.png) | ![Mentions has an underline and the Unread checkbox shows a check](2026-12-28-desktop-workflows/after-inbox-high-contrast.png) |
| The active filter and checked state are hard to distinguish. | Mentions has an underline and the Unread checkbox shows a check. |

**Task checks and link markers in a dark high contrast editor, shown in detail** (916 × 352)

| Before | After |
| --- | --- |
| ![The completed tasks look open and the Agenda arrow and link marker are missing](2026-12-28-desktop-workflows/before-editor-high-contrast.png) | ![Two completed tasks, the disclosure arrow and the external link marker are visible](2026-12-28-desktop-workflows/after-editor-high-contrast.png) |
| The completed tasks look open and the Agenda arrow and link marker are missing. | Two completed tasks, the disclosure arrow and the external link marker are visible. |

**Opening a 10,000-paragraph document on a full page load** (1280 × 790)

| Before | After |
| --- | --- |
| ![A slow opening can time out and leave the document in Markdown](2026-12-28-desktop-workflows/before-large-note.png) | ![The same note opens in the rendered editor with all 10,000 paragraphs](2026-12-28-desktop-workflows/after-large-note.png) |
| A slow opening can time out and leave the document in Markdown. | The same note opens in the rendered editor with all 10,000 paragraphs. |

**A document still offers a download with JavaScript off** (1280 × 790)

| Before | After |
| --- | --- |
| ![The page stays on the loading skeleton](2026-12-28-desktop-workflows/before-noscript-doc.png) | ![The reader explains how to open the page and offers the latest Markdown](2026-12-28-desktop-workflows/after-noscript-doc.png) |
| The page stays on the loading skeleton. | The reader explains how to open the page and offers the latest Markdown. |

**The bookmarked relationship in a 1220px desktop window, shown in detail** (476 × 170)

| Before | After |
| --- | --- |
| ![Opening a Mentions bookmark leaves All highlighted](2026-12-28-desktop-workflows/before-inbox-controls.png) | ![Mentions is highlighted as soon as the Inbox opens](2026-12-28-desktop-workflows/after-inbox-controls.png) |
| Opening a Mentions bookmark leaves All highlighted. | Mentions is highlighted as soon as the Inbox opens. |

**Search supports previewing a result in dark mode** (1920 × 1080)

| Before | After |
| --- | --- |
| ![The preview opens from the tree and its matching result is unmarked](2026-12-28-desktop-workflows/before-search-dark.png) | ![The preview opens from the result and the selected row remains visible](2026-12-28-desktop-workflows/after-search-dark.png) |
| The preview opens from the tree and its matching result is unmarked. | The preview opens from the result and the selected row remains visible. |

**A focused search result offers a preview** (1440 × 840)

| Before | After |
| --- | --- |
| ![A focused result can only open the document](2026-12-28-desktop-workflows/before-search-keyboard.png) | ![A separate preview control appears on the focused row](2026-12-28-desktop-workflows/after-search-keyboard.png) |
| A focused result can only open the document. | A separate preview control appears on the focused row. |

**Removing a path restriction keeps archived matches and the selected sort** (1280 × 728)

| Before | After |
| --- | --- |
| ![Removing the path also hides the only matching document](2026-12-28-desktop-workflows/before-archived-recovery.png) | ![The retired template appears and the chosen display settings remain in place](2026-12-28-desktop-workflows/after-archived-recovery.png) |
| Removing the path also hides the only matching document. | The retired template appears and the chosen display settings remain in place. |

**Search distinguishes archived hits from active documents** (1366 × 768)

| Before | After |
| --- | --- |
| ![An archived template looks like a current result](2026-12-28-desktop-workflows/before-archived.png) | ![The retired template is marked Archived and keeps its full-page link](2026-12-28-desktop-workflows/after-archived.png) |
| An archived template looks like a current result. | The retired template is marked Archived and keeps its full-page link. |

**Search filters fit the pane beside a wide sidebar** (1280 × 768)

| Before | After |
| --- | --- |
| ![The source selector and filter controls are squeezed together](2026-12-28-desktop-workflows/before-filter-width.png) | ![The source selector and filter buttons use the available width](2026-12-28-desktop-workflows/after-filter-width.png) |
| The source selector and filter controls are squeezed together. | The source selector and filter buttons use the available width. |

**Returning to page one keeps the original search** (1180 × 700)

| Before | After |
| --- | --- |
| ![An empty third page suggests changing filters](2026-12-28-desktop-workflows/before-past-end.png) | ![Go to first page keeps the query, sort and archive choice](2026-12-28-desktop-workflows/after-past-end.png) |
| An empty third page suggests changing filters. | Go to first page keeps the query, sort and archive choice. |

**Pagination offers larger, labelled targets** (1366 × 768)

| Before | After |
| --- | --- |
| ![Page navigation uses compact text links](2026-12-28-desktop-workflows/before-pagination-desktop.png) | ![The previous page link has a larger target and a visible boundary](2026-12-28-desktop-workflows/after-pagination-desktop.png) |
| Page navigation uses compact text links. | The previous page link has a larger target and a visible boundary. |

**Renaming a saved search keeps the active item visible** (1280 × 760)

| Before | After |
| --- | --- |
| ![The old name is loaded without moving focus](2026-12-28-desktop-workflows/before-saved.png) | ![The item is marked and its name is ready to replace](2026-12-28-desktop-workflows/after-saved.png) |
| The old name is loaded without moving focus. | The item is marked and its name is ready to replace. |

**A short window keeps both rename actions within reach** (844 × 390)

| Before | After |
| --- | --- |
| ![The search list pushes the form below the window](2026-12-28-desktop-workflows/before-rename.png) | ![The list scrolls separately and both actions fit](2026-12-28-desktop-workflows/after-rename.png) |
| The search list pushes the form below the window. | The list scrolls separately and both actions fit. |

**A deleted saved search can be restored from the confirmation** (1024 × 690)

| Before | After |
| --- | --- |
| ![The confirmation only acknowledges deletion](2026-12-28-desktop-workflows/before-undo.png) | ![The confirmation offers Undo](2026-12-28-desktop-workflows/after-undo.png) |
| The confirmation only acknowledges deletion. | The confirmation offers Undo. |

**A size error appears beside the action in dark mode** (1280 × 768)

| Before | After |
| --- | --- |
| ![The preparation error is separated from the selection](2026-12-28-desktop-workflows/before-agent-error.png) | ![The message sits below the preparation controls](2026-12-28-desktop-workflows/after-agent-error.png) |
| The preparation error is separated from the selection. | The message sits below the preparation controls. |

**At the document limit, the selection explains how to continue** (1920 × 1080)

| Before | After |
| --- | --- |
| ![There is no explanation for the disabled options at the limit](2026-12-28-desktop-workflows/before-selection-limit.png) | ![The selection explains how to make room for another document](2026-12-28-desktop-workflows/after-selection-limit.png) |
| There is no explanation for the disabled options at the limit. | The selection explains how to make room for another document. |

**A failed filter change offers a retry** (1680 × 945)

| Before | After |
| --- | --- |
| ![Mentions still lists an unrelated discussion from All](2026-12-28-desktop-workflows/before-inbox-error.png) | ![The error replaces stale results and offers Retry](2026-12-28-desktop-workflows/after-inbox-error.png) |
| Mentions still lists an unrelated discussion from All. | The error replaces stale results and offers Retry. |

**Home actions fit beside the widest sidebar and a preview** (1024 × 720)

| Before | After |
| --- | --- |
| ![The search field has no room for its name](2026-12-28-desktop-workflows/before-home-narrow-pane.png) | ![Create document moves below the full search button](2026-12-28-desktop-workflows/after-home-narrow-pane.png) |
| The search field has no room for its name. | Create document moves below the full search button. |

**Narrow desktop panes keep all three Agents tabs readable** (1024 × 720)

| Before | After |
| --- | --- |
| ![The selected tab is cut off beside the preview](2026-12-28-desktop-workflows/before-copy-narrow-pane.png) | ![Tab labels wrap within a single row with aligned underlines](2026-12-28-desktop-workflows/after-copy-narrow-pane.png) |
| The selected tab is cut off beside the preview. | Tab labels wrap within a single row with aligned underlines. |

**Sources fits the 240px sidebar in a 1280px window, shown in detail** (240 × 168)

| Before | After |
| --- | --- |
| ![Sources is truncated with the sidebar at 240px](2026-12-28-desktop-workflows/before-sidebar-detail.png) | ![The whole label fits at 240px](2026-12-28-desktop-workflows/after-sidebar-detail.png) |
| Sources is truncated with the sidebar at 240px. | The whole label fits at 240px. |

**The folder format guide is easier to find in the import dialog** (1080 × 704)

| Before | After |
| --- | --- |
| ![The guide blends into the text](2026-12-28-desktop-workflows/before-modal.png) | ![The guide is underlined](2026-12-28-desktop-workflows/after-modal.png) |
| The guide blends into the text. | The guide is underlined. |

**The Agents installation example in a 1200px window, shown in detail** (598 × 180)

| Before | After |
| --- | --- |
| ![The command uses faint text](2026-12-28-desktop-workflows/before-agent-setup.png) | ![The example uses higher contrast](2026-12-28-desktop-workflows/after-agent-setup.png) |
| The command uses faint text. | The example uses higher contrast. |

</details>

<details>
<summary>Narrow window compatibility (5 pairs)</summary>

**Shares keeps its last tab in view** (320 × 640)

| Before | After |
| --- | --- |
| ![Part of the Discussions tab is off the edge](2026-12-28-desktop-workflows/before-discussions.png) | ![The entire Discussions tab is visible](2026-12-28-desktop-workflows/after-discussions.png) |
| Part of the Discussions tab is off the edge. | The entire Discussions tab is visible. |

**Agents keeps Copy for Agent in view** (320 × 640)

| Before | After |
| --- | --- |
| ![Part of the active tab falls outside the row](2026-12-28-desktop-workflows/before-copy.png) | ![All three destinations fit](2026-12-28-desktop-workflows/after-copy.png) |
| Part of the active tab falls outside the row. | All three destinations fit. |

**Home keeps a short search label** (320 × 660)

| Before | After |
| --- | --- |
| ![The search label is cut short](2026-12-28-desktop-workflows/before-home.png) | ![The Search label fits beside the action](2026-12-28-desktop-workflows/after-home.png) |
| The search label is cut short. | The Search label fits beside the action. |

**Search keeps its header and filters together** (320 × 640)

| Before | After |
| --- | --- |
| ![Saved searches and Display wrap](2026-12-28-desktop-workflows/before-search.png) | ![The actions fit in their rows](2026-12-28-desktop-workflows/after-search.png) |
| Saved searches and Display wrap. | The actions fit in their rows. |

**View selected skips over a long list** (360 × 680)

| Before | After |
| --- | --- |
| ![Reaching the selection requires scrolling past the list](2026-12-28-desktop-workflows/before-selection.png) | ![View selected jumps to the chosen documents](2026-12-28-desktop-workflows/after-selection.png) |
| Reaching the selection requires scrolling past the list. | View selected jumps to the chosen documents. |

</details>
