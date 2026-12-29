# Desktop performance measurements

The baseline build is `0c45b3d1`, which has the same tree as `main` at `f53646b5`. The first timing comparison uses `9deac111`. The fresh server checks use the Copy for Agent row optimization at `5c70ad27`. The picker interaction tests and browser resource counts include the filter update at `6b447061`. The Home comparisons include the checklist in `c80ae340` and the short-window layout in `71c95a4b`.

All builds ran locally with Next.js 15.5.31 production builds, Node 24.19 and MariaDB 10.11. The two sides used the same synthetic data, accounts and revisions. These numbers describe the fixtures and machine below. Network latency and production concurrency will change them.

## Reading and editing

The first workspace contains long notes and mixed Markdown. The plain notes have 1,000 or 10,000 numbered paragraphs separated by blank lines, starting with `Paragraph 0 with some text.` The mixed cases repeat 100 or 360 sections with English and Chinese text, emphasis, tasks, quotes, wiki and relative links, a table and a fenced JavaScript example every fifth section.

### Server response

After warming each route on each build, send one request at a time to alternating builds, reversing the starting build on each pair. Use nine measured pairs and take each build's median from fetch start through reading the complete response body. Sizes are decoded HTML and a separate gzip of that HTML. The gzip numbers estimate compressibility independently of the server's transport settings.

| Direct document visit | Complete response (ms) | HTML (bytes) | Gzip (bytes) |
| --- | ---: | ---: | ---: |
| Short note with a checklist | 119 → 73 | 79,567 → 79,566 | 15,082 → 15,087 |
| 1,000 paragraphs | 210 → 199 | 294,526 → 203,463 | 34,939 → 28,112 |
| 10,000 paragraphs | 1,599 → 1,070 | 2,333,482 → 1,406,965 | 185,010 → 123,758 |
| The same 10,000 paragraphs at revision 1 | 1,598 → 988 | 2,337,135 → 1,410,610 | 184,373 → 123,178 |
| 1,041 mixed blocks | 812 → 449 | 844,355 → 844,354 | 46,154 → 46,158 |
| 3,745 mixed blocks | 2,232 → 1,192 | 2,665,959 → 2,665,958 | 101,691 → 101,696 |
| 1,505 blocks without document links | 556 → 482 | 989,116 → 989,115 | 56,111 → 56,112 |
| 48 fenced code examples | 287 → 259 | 986,263 → 986,262 | 46,293 → 46,298 |

On the mixed notes the link extractor, outline and article used to parse the same Markdown three times. One read-only parse now serves all three in the same server render. The renderer clones the tree before transforms. The plain notes still need only one parse. The 10,000-paragraph response contains 1,330 → 232 script elements. Every paragraph still has its own review path.

### Chromium

Use a new browser context per visit, 1440 × 900, reduced motion and the same language and time zone. On a direct visit to the 10,000-paragraph document, observe the first animation frame containing a paragraph in the unhidden article, then wait for the rendered editor to be visible. Check that the editor contains all 10,000 paragraphs. These are separate milestones from first contentful paint, which can be the loading UI. Each column is the median of nine visits.

| Milestone | Median time (ms) |
| --- | ---: |
| First contentful paint | 1,816 → 1,376 |
| Article present in the reading pane | 2,861 → 2,395 |
| Rendered editor visible | 5,660 → 5,083 |

The loading UI varied across runs. Another nine-pair session had first contentful paint at 1,284 → 1,368 ms, article at 2,649 → 2,310 ms and editor at 5,636 → 4,713 ms. The reader and editor comparisons are more useful here than the first paint alone.

The opt-in Playwright benchmark ran each scenario three times. All nine runs passed without changing thresholds. Each typing run checks both the input and the saved state.

| Scenario | p95 over 40 samples per run (ms) | Budget (ms) |
| --- | ---: | ---: |
| Type in 1,000 paragraphs | 20.3, 16.8, 29.8 | 50 |
| Type in 10,000 paragraphs | 42.7, 59.6, 47.6 | 100 |
| Scroll the outline with 200 headings | 1.2, 5.7, 1.1 | Checks the active heading |

## Desktop lists and previews

For each list, load it in five fresh Chromium contexts per build, alternating the order. Keep the pointer away from the rows. Count Resource Timing entries through one second after page load and font readiness. Count document prefetches from requests for a document's RSC route. JavaScript size is the sum of decoded bodies for script files.

| Idle page | Document prefetches | Resource requests | JavaScript (bytes) |
| --- | ---: | ---: | ---: |
| Home | 8 → 0 | 75 → 55 | 1,329,232 → 1,048,405 |
| Search results | 12 → 0 | 78 → 54 | 1,307,645 → 1,029,223 |
| Copy for Agent | 13 → 0 | 81 → 56 | 1,306,146 → 1,028,389 |

Pause on a row for 120 ms or focus a link with the keyboard to prepare it. The lists and sidebar share a budget of eight destinations in ten seconds. Touch devices retain viewport prefetching. The desktop workflow tests also cover pointer hover, keyboard focus, opening the preview and returning to the list.

### Selecting documents

In a workspace with 800 documents, open Copy for Agent with 100 visible rows. After network idle, toggle 16 different checkboxes once each, then toggle each again. Start each click on an animation frame and verify the selection count. Discard the first two clicks on each of seven fresh pages per build. Next, filter from an empty field to `Record 0050` and back in 18 steps. Check the one matching result and the restored list. Send ArrowDown immediately after narrowing to a different match and verify that the correct checkbox has focus.

These measurements use synthetic DOM events and exclude hardware input latency. For result availability, sample on animation frames until the list has finished updating. The browser can show the typed characters before the results finish rendering.

| Operation per build | Median (ms) | p95 (ms) |
| --- | ---: | ---: |
| 210 clicks, synchronous work and the first microtask | 17.5 → 1.7 | 46.3 → 3.5 |
| Click to the next animation frame | 28.1 → 17.0 | 66.0 → 26.0 |
| 126 filter inputs, synchronous work and the first microtask | 16.7 → 0.9 | 66.8 → 2.2 |
| Input to the next animation frame | 23.4 → 17.0 | 127.0 → 39.2 |
| Input to a frame with updated results | 23.5 → 17.0 | 127.0 → 85.1 |

An intermediate implementation made the whole list inert on every keystroke. It took a median of 42.6 ms to show results in that session, up from 19.7 ms. The final version keeps the list interactive when its visible rows are unchanged. Replacing all 100 rows still costs more than keeping the existing ones.

### Database work

Use another account with 800 documents named `Record 0000` through `Record 0799`. Each links to the records at offsets 1, 2, 10, 121, 73 and 70 modulo 800, plus two missing titles. This gives 6,400 indexed links. Search for `week` to match the text and `inconcevablexk` for an empty result. Use the first record for the preview and surrounding graph.

Count MariaDB driver query and execute calls and rows returned to the application for the whole request, including layout and authorization. These counts exclude rows scanned internally by the database. Collect them separately from timings. For the response medians, warm each route and measure 31 alternating pairs as above.

| Route | Statements | Rows returned | Complete response (ms) |
| --- | ---: | ---: | ---: |
| Home | 57 → 28 | 844 → 820 | 102 → 84 |
| Search results | 26 → 18 | 64 → 56 | 64 → 75 |
| Empty search | 20 → 13 | 819 → 13 | 43 → 37 |
| Search with no matches | 27 → 19 | 825 → 18 | 50 → 41 |
| Empty Shares list | 18 → 18 | 815 → 16 | 39 → 40 |
| Copy for Agent | 20 → 13 | 817 → 812 | 74 → 83 |
| Copy for Agent with a two-hop selection | 27 → 20 | 8,022 → 8,017 | 133 → 111 |
| Full side preview | 46 → 46 | 8,048 → 7,249 | 78 → 51 |
| Original brief preview | 21 → 21 | 7,224 → 7,224 | 55 → 43 |
| Inbox discussion preview | 21 → 17 | 7,224 → 816 | 60 → 25 |
| Inbox list | 12 → 10 | 12 → 10 | 28 → 30 |
| Document with links | 46 → 44 | 8,046 → 8,044 | 113 → 93 |
| Document with a two-hop graph | 46 → 44 | 8,046 → 8,044 | 178 → 147 |
| Workspace graph | 16 → 16 | 7,214 → 7,214 | 179 → 152 |
| Sources | 22 → 14 | 20 → 12 | 32 → 29 |

The full preview and legacy `?brief` JSON match the original responses, including the breadcrumb where supplied and six backlinks. The Inbox requests `?brief&links=outgoing`. Its text, title, revision, status and outgoing links match the previous response. It skips the backlinks and graph metadata. Other callers keep the original contract.

The slower search and picker samples above warranted a second check. Restart **both** builds without profiling hooks, warm each route ten times, then alternate 41 more pairs. Restart again with the ports and test order swapped. Both sessions are shown below in the original before → after order. Home improved in both. At this scale, the main benefit on populated Search and Copy for Agent pages is fewer background requests. Server times for those lists are variable.

| Fresh processes, complete response (ms) | First session | Ports and order reversed |
| --- | ---: | ---: |
| Home | 88 → 71 | 83 → 68 |
| Search results | 64 → 66 | 66 → 66 |
| Copy for Agent | 73 → 68 | 64 → 64 |
| Empty Shares list | 35 → 31 | 39 → 31 |
| Inbox list | 23 → 23 | 26 → 25 |

### Additional checks

- In 31 alternating repository calls, reading the path of a top-level document in a source with 800 documents took a median of 10.10 ms for the old full tree, 2.52 ms for a two-query prototype and 1.50 ms for the single recursive query. MariaDB used the unique document index and primary key lookups for the ancestors. Loading the list and source paths took 14.89 → 11.67 ms for 800 identical summaries.
- Request lines 1, 3, 5, 7 and 9 from five different synthetic documents. The text returned to the application went from 733,929 bytes to 148. Each line and its displayed context matched. The last paragraph at line 19,999 matched too. SQL still reads the revision in the database.
- Compare both implementations across 180 generated catalogs with repeated titles, mixed case, Unicode, paths and missing links. All 46,829 link resolutions, 540 workspace graphs and 1,080 one-hop and two-hop graphs matched.
- In a stress case with 1,500 documents named `Readme` and 200 wiki links, resolving the links took 2,362 → 4.8 ms. In a catalog of 8,000 distinct titles with 64,000 links, resolving edges and building a two-hop neighborhood and backlinks took 213 → 112 ms. Nine alternating pairs used the same inputs, with a deep equality check before timing. These measure in-process functions only.

## Correctness and reproduction

- Compare the reader with revisions of seven documents, checking text, elements, links, review paths and attributes after normalizing generated React IDs and time-dependent labels. With JavaScript disabled, compare the downloaded Markdown and review paths on eight visits, including the historical URL. Both builds returned 10,000 distinct paths and the last paragraph.
- On the Inbox fixture, open a selected discussion with one outgoing link and one backlink. The browser requests `?brief` on the old build and `?brief&links=outgoing` on the new one. Check the highlighted quote, the comment and the link to “Release checklist”.
- On desktop, load Search without hovering. Focus a document, then hover another document. Only those two targets should be prefetched. Press Alt+Enter and Escape to confirm the focus returns to the opener.
- Narrow Copy for Agent to one match and immediately press ArrowDown. Verify that the match receives focus. Select documents, remove one at the limit of 20, and verify that the remaining boxes can be used again.

- In Chromium, Firefox and WebKit, reach the last of 10,000 paragraphs. In a 1,000-paragraph editor, toggle full width, resize the window and place the caret in the last paragraph. Verify the 640 px reading measure comes back when the window narrows or the setting is turned off.
- With the guide open, try a 1024 × 720 window with the sidebar at its default width and at its 480 px limit, then a 1280 × 800 window at the default width. In all three engines, Search and Create document are visible before and after opening a preview. Escape restores focus to the recent document’s preview button. The steps fit their container.

### Commands for a local test database

Use the project’s usual test database and browser setup. Run the opt-in timing tests on an idle machine.

```sh
npm run typecheck
npm run lint
npm run build
make check-project
npm run test:unit
npm run test:integration
npm run test:e2e -- zz-desktop-workflows zz-side-peek zz-reader-measure zz-editor-handoff-shift zz-neighbourhood-agent-context
EDITOR_BENCHMARK=1 npm run test:e2e -- zz-editor-latency
EDITOR_BENCHMARK=1 npm run test:unit -- tests/unit/long-note-performance.test.ts
KM_TASK_SEARCH_PERF=1 npm run test:integration -- tests/integration/task-search-performance.test.ts
```

## Desktop comparison

### Home with the getting started guide open

For a laptop window at 1024 × 720 with the default 272 px sidebar, the first recent document was entirely below the viewport. Opening its preview scrolled the main pane down by 423 px. When a desktop window is shorter than 50 rem but the Home content area is at least 40 rem wide, illustrations now sit next to the steps. In the same window, the guide takes 285 px instead of 555 px. The first four documents are visible and opening the first by keyboard keeps the pane at the top.

At 1024 × 720 with the 480 px sidebar, opening a recent document in a preview used to put the list 525 px down the page. Search and Create document were above the viewport. The two-column guide occupied 871 px in a pane with just 224 px for content. The checklist uses 361 px and leaves the list at the top. All four step descriptions, available links, progress and the dismiss action remain. At 1280 × 800 with the default sidebar, the guide next to a preview shrank from 593 to 273 px.

Only desktop windows of at least 64 rem with a Home content area narrower than 40 rem use the checklist. In Chromium the same fixture matched pixel for pixel at 1280 × 800 and 1440 × 900 without the preview and at 390 × 844.

**Home on a short laptop with the default sidebar, 1024 × 720**

| Before | After |
| --- | --- |
| ![Home on a short laptop with the default sidebar, 1024 × 720 before the change](2026-12-29-desktop-performance/before-guide-laptop.png) | ![Home on a short laptop with the default sidebar, 1024 × 720 after the change](2026-12-29-desktop-performance/after-guide-laptop.png) |

**The same laptop after opening the first recent document in a preview, 1024 × 720**

| Before | After |
| --- | --- |
| ![The same laptop after opening the first recent document in a preview, 1024 × 720 before the change](2026-12-29-desktop-performance/before-guide-laptop-peek.png) | ![The same laptop after opening the first recent document in a preview, 1024 × 720 after the change](2026-12-29-desktop-performance/after-guide-laptop-peek.png) |

**Home and the first four recent documents, 1366 × 768**

| Before | After |
| --- | --- |
| ![Home and the first four recent documents, 1366 × 768 before the change](2026-12-29-desktop-performance/before-guide-wide.png) | ![Home and the first four recent documents, 1366 × 768 after the change](2026-12-29-desktop-performance/after-guide-wide.png) |

**Home with the widest sidebar and a document preview, 1024 × 720**

| Before | After |
| --- | --- |
| ![Home with the widest sidebar and a document preview, 1024 × 720 before the change](2026-12-29-desktop-performance/before-guide-peek.png) | ![Home with the widest sidebar and a document preview, 1024 × 720 after the change](2026-12-29-desktop-performance/after-guide-peek.png) |

**Home with the widest sidebar before opening the preview, 1024 × 720**

| Before | After |
| --- | --- |
| ![Home with the widest sidebar before opening the preview, 1024 × 720 before the change](2026-12-29-desktop-performance/before-guide-home.png) | ![Home with the widest sidebar before opening the preview, 1024 × 720 after the change](2026-12-29-desktop-performance/after-guide-home.png) |

**Home with the default sidebar and a document preview, 1280 × 800**

| Before | After |
| --- | --- |
| ![Home with the default sidebar and a document preview, 1280 × 800 before the change](2026-12-29-desktop-performance/before-guide-split.png) | ![Home with the default sidebar and a document preview, 1280 × 800 after the change](2026-12-29-desktop-performance/after-guide-split.png) |

### First click in a long note

In Firefox, open the 10,000-paragraph note, scroll until `Paragraph 4999` is at the center, then click in the paragraph before the editor has focus and press End. The browser sometimes delivered `selectionchange` after ProseMirror’s focus check. In those runs the editor replaced the new caret with its old one. The first subsequent edit could end up in the wrong paragraph.

For the screenshots, hold the selection notification for 120 ms on both builds to reproduce the same event order. The click and keystroke are real browser input. The baseline selection ended in `Paragraph 0`, with the scroll position at 197 px. After the change it ended in `Paragraph 4999` and the scroll position stayed at 169,723 px. The unit test in `tests/unit/editor-mouse-range.test.ts` also controls notification order, without depending on machine speed.

**First click in a long document, Firefox at 1440 × 900**

| Before | After |
| --- | --- |
| ![The first click returns to the beginning of the note](2026-12-29-desktop-performance/before-caret.png) | ![The editor stays at paragraph 4999 after the same click](2026-12-29-desktop-performance/after-caret.png) |

### Other desktop views

Both sides of each pair use the same data and viewport in Chromium at 1440 × 900, except for the discussion pane at 1600 × 900. With the sidebar expanded, a 1200 px content area is required for the split. The screenshot clock is fixed in the browser. The original PNGs match pixel for pixel in 12 of 13 pairs. In the mixed Markdown editor, six pixels in the lower left corner of a code block differ by at most two levels on a 0–255 scale.

**Home with recent documents**

| Before | After |
| --- | --- |
| ![Home with recent documents before optimization](2026-12-29-desktop-performance/before-home.png) | ![Home with recent documents after optimization](2026-12-29-desktop-performance/after-home.png) |

**Search results for “week”**

| Before | After |
| --- | --- |
| ![Search results for “week” before optimization](2026-12-29-desktop-performance/before-search.png) | ![Search results for “week” after optimization](2026-12-29-desktop-performance/after-search.png) |

**A search result open in the side preview**

| Before | After |
| --- | --- |
| ![A search result open in the side preview before optimization](2026-12-29-desktop-performance/before-peek.png) | ![A search result open in the side preview after optimization](2026-12-29-desktop-performance/after-peek.png) |

**Copy for Agent document picker**

| Before | After |
| --- | --- |
| ![Copy for Agent document picker before optimization](2026-12-29-desktop-performance/before-agent.png) | ![Copy for Agent document picker after optimization](2026-12-29-desktop-performance/after-agent.png) |

**Copy for Agent with two documents selected**

| Before | After |
| --- | --- |
| ![Copy for Agent with two documents selected before optimization](2026-12-29-desktop-performance/before-selection.png) | ![Copy for Agent with two documents selected after optimization](2026-12-29-desktop-performance/after-selection.png) |

**Inbox with no discussions**

| Before | After |
| --- | --- |
| ![Inbox with no discussions before optimization](2026-12-29-desktop-performance/before-inbox.png) | ![Inbox with no discussions after optimization](2026-12-29-desktop-performance/after-inbox.png) |

**Inbox with a selected discussion (1600 × 900)**

| Before | After |
| --- | --- |
| ![Inbox with a selected discussion (1600 × 900) before optimization](2026-12-29-desktop-performance/before-discussion.png) | ![Inbox with a selected discussion (1600 × 900) after optimization](2026-12-29-desktop-performance/after-discussion.png) |

**Workspace graph**

| Before | After |
| --- | --- |
| ![Workspace graph before optimization](2026-12-29-desktop-performance/before-graph.png) | ![Workspace graph after optimization](2026-12-29-desktop-performance/after-graph.png) |

**A short editable note**

| Before | After |
| --- | --- |
| ![A short editable note before optimization](2026-12-29-desktop-performance/before-note.png) | ![A short editable note after optimization](2026-12-29-desktop-performance/after-note.png) |

**An editable note with 1,000 paragraphs**

| Before | After |
| --- | --- |
| ![An editable note with 1,000 paragraphs before optimization](2026-12-29-desktop-performance/before-mid.png) | ![An editable note with 1,000 paragraphs after optimization](2026-12-29-desktop-performance/after-mid.png) |

**An editable note with 10,000 paragraphs**

| Before | After |
| --- | --- |
| ![An editable note with 10,000 paragraphs before optimization](2026-12-29-desktop-performance/before-big.png) | ![An editable note with 10,000 paragraphs after optimization](2026-12-29-desktop-performance/after-big.png) |

**Revision 1 of the 10,000-paragraph note**

| Before | After |
| --- | --- |
| ![Revision 1 of the 10,000-paragraph note before optimization](2026-12-29-desktop-performance/before-bigview.png) | ![Revision 1 of the 10,000-paragraph note after optimization](2026-12-29-desktop-performance/after-bigview.png) |

**Mixed English and Chinese Markdown**

| Before | After |
| --- | --- |
| ![Mixed English and Chinese Markdown before optimization](2026-12-29-desktop-performance/before-mixed.png) | ![Mixed English and Chinese Markdown after optimization](2026-12-29-desktop-performance/after-mixed.png) |
