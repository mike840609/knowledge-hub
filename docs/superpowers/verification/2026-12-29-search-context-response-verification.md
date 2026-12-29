# Search and Copy for Agent response times

Compare `6af297f4` (the merge of #603) with `7fe19e65`, the last application change. Later commits cover only tests and verification. Both sides are production builds of Knowledge Hub running locally with Next.js 15.5.31, Node 24.19.0 and MariaDB 10.11.19. All accounts and notes are synthetic. The numbers describe the test machine and workloads below. We have no measurements from live users.

## How to read the results

Each arrow goes from the baseline to this branch. Time starts immediately before a loopback HTTP fetch and ends when the decoded response body is fully read. It includes the server, transport and local client. Browser painting, typing debounce and clipboard writes are separate. Times are milliseconds. Percentiles use nearest rank, with no samples dropped after warm-up. A lower p95 means a faster response at the slow end of the sampled workload. The gap between p95 and the median helps distinguish a smaller tail from a uniform speedup.

Both processes use the same database and local identity. Send one request to each build, switching the starting build on every pair. Repeat in fresh processes with the ports, starting order and order of scenarios reversed. Run per-route warm-ups on both processes before collecting samples. Check every HTTP status, then compare representative bodies and browser views separately. Run SQL and CPU tracing separately from the uninstrumented comparisons.

## Everyday desktop operations

Use one personal workspace with 800 saved documents and 6,400 indexed links. Each document has a numbered title, Chinese and English text, six links to other records and two missing names. Search for `week` across 800 matches. The page shows 20 results with a total, the palette shows eight, and the picker shows its first 100 with all 800 available to filter. Prepare one or 20 linked documents in selection order. Open a two-hop neighbourhood from the first record.

Each row includes 162 samples per build, from two runs of 14 warm-ups and 81 measured pairs. RSC denotes a direct React Server Components request without a router state header.

| Request | Median (ms) | p95 (ms) | p95 change | p99 (ms) | p95 minus median (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Search results | 111.4 → 70.0 | 197.0 → 111.2 | -43.6% | 248.7 → 181.7 | 85.6 → 41.2 |
| Copy for Agent picker | 106.1 → 77.9 | 168.5 → 141.8 | -15.8% | 303.2 → 253.6 | 62.5 → 63.9 |
| Search RSC | 59.9 → 41.8 | 106.2 → 65.4 | -38.4% | 142.4 → 103.7 | 46.3 → 23.6 |
| Picker RSC | 50.2 → 34.8 | 88.5 → 67.1 | -24.2% | 157.6 → 108.8 | 38.3 → 32.3 |
| Quick search | 34.7 → 27.1 | 63.0 → 48.3 | -23.3% | 134.4 → 94.1 | 28.3 → 21.2 |
| Prepare one document | 88.0 → 33.8 | 186.5 → 58.5 | -68.6% | 287.5 → 117.1 | 98.4 → 24.7 |
| Prepare 20 documents | 225.6 → 47.4 | 451.7 → 163.1 | -63.9% | 1013.3 → 295.2 | 226.0 → 115.7 |
| Two-hop selection | 162.5 → 107.0 | 272.0 → 176.1 | -35.3% | 350.1 → 198.8 | 109.5 → 69.0 |

The request includes caller setup, permission checks, database access and rendering. Individual runs still varied. For instance, the picker p95 moved from 166.6 to 112.3 ms in one run and from 185.6 to 207.0 ms in the other. Its combined median and p95 fell, while the gap between them grew by 1.4 ms. The first run also had a cluster of slow 20-document preparations on both processes. Its p95 was 636.2 → 240.1 ms. The second run measured 381.8 → 69.7 ms.

### Navigating within the app

In Chromium, enter `week` on the empty search page and press Enter. From the Agents overview, follow the **Copy for Agent** tab. Both builds sent one navigation request per action and used the same URL and Next.js router state headers. Replay those requests against both builds, including the real router state, with the same two-run protocol. These values measure the server response to each navigation.

| Request | Median (ms) | p95 (ms) | p95 change | p99 (ms) | p95 minus median (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Submit a search | 66.6 → 41.8 | 98.3 → 66.4 | -32.5% | 153.2 → 233.0 | 31.7 → 24.6 |
| Open the Copy for Agent tab | 46.5 → 33.8 | 71.9 → 63.0 | -12.3% | 146.2 → 90.5 | 25.4 → 29.2 |

### Time until response headers and body size

The header timing measures when fetch returns the response object. Streaming may still have substantial work left. Sizes are the median decoded response length before parsing.

| Request | Median (ms) | p95 (ms) | Decoded bytes |
| --- | ---: | ---: | ---: |
| Search results | 82.4 → 55.4 | 148.0 → 93.9 | 193,376 → 140,947 |
| Copy for Agent picker | 90.5 → 60.6 | 150.6 → 115.1 | 376,883 → 283,386 |
| Search RSC | 11.4 → 13.8 | 22.8 → 23.9 | 79,307 → 34,228 |
| Picker RSC | 12.5 → 12.5 | 31.8 → 24.8 | 147,129 → 64,820 |
| Quick search | 34.5 → 26.8 | 62.8 → 46.1 | 3,603 → 3,603 |
| Prepare one document | 87.8 → 33.5 | 185.0 → 57.5 | 2,084 → 2,084 |
| Prepare 20 documents | 225.2 → 46.8 | 450.5 → 162.1 | 32,867 → 32,867 |
| Two-hop selection | 142.2 → 89.8 | 237.9 → 153.2 | 394,680 → 301,183 |

| Request | Median (ms) | p95 (ms) | Decoded bytes |
| --- | ---: | ---: | ---: |
| Submit a search | 12.8 → 13.5 | 22.9 → 27.0 | 69,407 → 24,348 |
| Open the Copy for Agent tab | 12.9 → 12.7 | 22.1 → 26.9 | 137,542 → 55,233 |

The Next.js build reports 182 → 184 kB of first-load JavaScript on Search and 170 → 170 kB on Copy for Agent. The results list now hydrates from display values, including prepared plain-text snippets. Repeated source information crosses the server component boundary once per source. Both pages retain their full initial lists in the server-rendered HTML.

### Reproducing the data and requests

Build both revisions separately with `npm run build`. Use an isolated local database and the same local test identity in both `next start` processes. Enable compact URLs for the timings. Create the fixture once through `POST /api/workspaces/{workspaceId}/documents` and keep the returned IDs in creation order. Number the titles from `Record 0000` through `Record 0799`. Each body starts with its title as an H1, then an Agenda H2, three repetitions of “整理專案紀錄，供下次會議追蹤。 Team updates, decisions and action items from the week of review.” and a Follow up H2. End with wiki links to the records at offsets 1, 2, 10, 121, 73 and 70, wrapping at the end of the catalog, then `[[Minutes]]` and `[[Project calendar]]`.

| Action | Request |
| --- | --- |
| Results and picker | `GET /search?q=week` and `GET /agent-context` |
| Direct RSC | Same URLs with `RSC: 1` and `Accept: text/x-component` |
| Palette | `GET /api/workspaces/{workspaceId}/quick-search?q=week` |
| Preparation | `POST /api/workspaces/{workspaceId}/agent-context` with the local origin, JSON content type and a `documentIds` array of the first one or 20 IDs |
| Two-hop selection | `GET /agent-context?around={firstId}&depth=2` |

## Repeated desktop workflow

In a 162-request run, the p99 is the second-slowest sample. Check that tail again over a longer session with changing request types. Rotate through a full search, a submitted search, quick search, a full picker load, the picker tab, one document and 20 documents. Each operation still goes to both builds before starting the next. Reverse the starting build on every operation and reverse the order of operations and ports in the second run. Allow 14 warm-up cycles and measure 200 cycles per run for 400 samples per row per build.

| Request | Median (ms) | p95 (ms) | p95 change | p99 (ms) | p95 minus median (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Search results | 99.4 → 68.1 | 185.0 → 115.4 | -37.6% | 267.2 → 201.5 | 85.6 → 47.3 |
| Submit a search | 63.4 → 38.8 | 113.1 → 72.5 | -35.9% | 171.2 → 120.7 | 49.7 → 33.7 |
| Quick search | 38.7 → 28.6 | 71.3 → 50.7 | -28.9% | 129.1 → 113.9 | 32.6 → 22.1 |
| Copy for Agent picker | 104.1 → 77.4 | 185.9 → 136.8 | -26.4% | 261.9 → 223.8 | 81.8 → 59.4 |
| Open the Copy for Agent tab | 45.2 → 32.8 | 83.5 → 63.5 | -23.9% | 140.6 → 104.0 | 38.2 → 30.7 |
| Prepare one document | 95.6 → 36.1 | 155.7 → 64.4 | -58.6% | 226.8 → 82.0 | 60.2 → 28.3 |
| Prepare 20 documents | 206.4 → 41.7 | 353.7 → 80.9 | -77.1% | 455.6 → 106.3 | 147.3 → 39.2 |

All seven operations had lower median, p95 and p99 times in the longer mixed workload. The p95 gap narrowed for all seven. In the shorter navigation test above, the submitted search p99 rose from 153.2 to 233.0 ms and both p95 header times rose by about 4–5 ms. Those slow samples remain in the tables. Streaming starts before the complete results are available.

| Request | Median absolute deviation (ms) | Longest (ms) |
| --- | ---: | ---: |
| Search results | 15.6 → 12.7 | 386.0 → 236.0 |
| Submit a search | 10.6 → 6.5 | 273.1 → 137.0 |
| Quick search | 6.5 → 4.6 | 173.8 → 151.4 |
| Copy for Agent picker | 18.5 → 13.7 | 399.7 → 308.7 |
| Open the Copy for Agent tab | 6.7 → 6.0 | 170.2 → 134.7 |
| Prepare one document | 13.5 → 5.8 | 354.0 → 111.8 |
| Prepare 20 documents | 33.7 → 6.6 | 523.0 → 168.3 |

## Concurrent requests and database latency

### Four simultaneous requests

Run five warm-up groups and 32 measured groups of four simultaneous requests to the same route on each build, alternating builds between groups. Each row contains 128 requests per build from the same local account. Requests in a group share load and are correlated.

| Request | Median (ms) | p95 (ms) | p95 change |
| --- | ---: | ---: | ---: |
| Search results | 308.4 → 222.0 | 421.1 → 304.6 | -27.7% |
| Copy for Agent picker | 332.2 → 261.8 | 539.7 → 394.7 | -26.9% |
| Quick search | 67.9 → 62.7 | 139.2 → 118.0 | -15.3% |
| Prepare 20 documents | 493.3 → 92.9 | 617.0 → 181.8 | -70.5% |

### Extra round-trip time

Add a local TCP relay between the app and the same MariaDB instance. Delay each direction by a nominal 3 ms, about 6 ms extra per database round trip. Use two runs of nine warm-ups and 41 measured pairs per operation. The actual delay includes the local scheduler and protocol overhead. This is a controlled sensitivity check, independent of any production network.

| Request | Median (ms) | p95 (ms) | p95 change |
| --- | ---: | ---: | ---: |
| Search results | 228.0 → 127.3 | 347.4 → 253.0 | -27.2% |
| Copy for Agent picker | 183.5 → 114.4 | 288.2 → 191.8 | -33.4% |
| Quick search | 170.0 → 84.0 | 276.0 → 128.0 | -53.6% |
| Prepare one document | 262.2 → 134.0 | 375.0 → 201.3 | -46.3% |
| Prepare 20 documents | 1319.9 → 142.4 | 1643.1 → 196.6 | -88.0% |

## Other data shapes

### Larger catalog

3,200 documents, 25,600 links. Every fifth document repeats the bilingual paragraph 120 times, the rest three times. Two runs of nine warm-ups and 41 measured pairs per operation.

| Request | Median (ms) | p95 (ms) | p95 change |
| --- | ---: | ---: | ---: |
| Search results | 134.4 → 97.6 | 219.1 → 209.2 | -4.5% |
| Copy for Agent picker | 170.6 → 119.0 | 232.4 → 164.0 | -29.4% |
| Quick search | 57.1 → 46.4 | 78.1 → 58.2 | -25.4% |
| Prepare 20 documents | 429.6 → 73.8 | 607.5 → 117.2 | -80.7% |
| Two-hop selection | 346.0 → 232.9 | 510.3 → 357.9 | -29.9% |

### Long Markdown

24 documents of about 128 KB each. The word `week` and the quoted phrase `"action items"` are near the end. The word `Record` matches the title alone. Quick search uses `week`. Eight warm-ups and 41 measured pairs.

| Request | Median (ms) | p95 (ms) | p95 change |
| --- | ---: | ---: | ---: |
| Term near end | 295.5 → 162.0 | 438.5 → 301.5 | -31.3% |
| Title match | 200.0 → 111.2 | 302.4 → 140.4 | -53.6% |
| Quoted phrase | 175.2 → 116.4 | 255.0 → 157.3 | -38.3% |
| Source filter only | 90.0 → 58.5 | 121.2 → 84.3 | -30.4% |
| Quick search | 128.2 → 80.3 | 424.5 → 132.7 | -68.7% |

### Many sources and discussions

20 sources, each with one folder and one document. Each document links to the next and has one discussion with two comments. Two runs of ten warm-ups and 51 measured pairs.

| Request | Median (ms) | p95 (ms) | p95 change |
| --- | ---: | ---: | ---: |
| Search results | 138.1 → 82.2 | 299.3 → 177.8 | -40.6% |
| Quick search | 43.8 → 25.5 | 69.2 → 53.0 | -23.3% |
| Prepare one document | 39.3 → 28.9 | 57.2 → 41.6 | -27.3% |
| Prepare 20 documents | 203.4 → 51.2 | 329.7 → 77.9 | -76.4% |

Also isolate a single document in this fixture. This case has little redundant work in the baseline. Repeat with fresh processes, 14 warm-ups and 201 measured pairs in each order.

| Request | Median (ms) | p95 (ms) | p95 change |
| --- | ---: | ---: | ---: |
| Prepare one document | 40.8 → 36.3 | 63.2 → 55.1 | -12.9% |

The longer single-document test had a smaller p95 improvement (63.2 → 55.1 ms) than the initial 102 pairs (57.2 → 41.6 ms). The larger gains on the 800-document fixture come from avoiding links and tree rows unrelated to the selection.

### Other searches and preselection

Use the 800-document fixture for a specific record, a deep page, newest-first sorting, an unmatched word, an empty query, a source-only filter, a quoted phrase, the Chinese term `專案紀錄` and selecting the first-created document on entry. Eight warm-ups and 35 measured pairs.

| Request | Median (ms) | p95 (ms) | p95 change |
| --- | ---: | ---: | ---: |
| Specific title | 88.5 → 63.1 | 260.3 → 90.1 | -65.4% |
| Page 32 | 117.3 → 71.9 | 251.3 → 129.9 | -48.3% |
| Newest first | 103.5 → 71.2 | 142.5 → 101.5 | -28.7% |
| No matches | 65.5 → 56.6 | 129.2 → 99.5 | -23.0% |
| Source filter only | 94.4 → 65.3 | 157.4 → 80.0 | -49.1% |
| Quoted phrase | 108.3 → 61.5 | 259.5 → 102.5 | -60.5% |
| Chinese query | 106.0 → 61.1 | 146.0 → 116.5 | -20.2% |
| Empty search | 52.0 → 42.4 | 74.9 → 68.6 | -8.5% |
| Preselected document | 108.8 → 75.0 | 165.1 → 126.3 | -23.5% |

## Slow requests and limits

### Repeating the large catalog measurement

Run each search another 151 times in each order after 16 warm-ups per build. These 302 pairs per row use fresh processes and the same 3,200-document workspace. The quick search median fell in both comparisons. Its slower p95 and p99 here show that the palette still has occasional long waits at this size.

| Request | Median (ms) | p95 (ms) | p95 change | p99 (ms) | p95 minus median (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Search results | 143.7 → 100.0 | 213.8 → 179.9 | -15.8% | 305.7 → 229.8 | 70.1 → 79.9 |
| Quick search | 69.8 → 54.3 | 112.0 → 120.0 | +7.1% | 240.4 → 251.8 | 42.2 → 65.7 |

### Where the time goes

In separate runs, record driver timings and when the HTTP server finishes a response. Alternate builds on each pair after 20 warm-ups. The search column measures the driver call that matches and ranks the documents. The last column starts when the last database query returns and ends at the server's response finish event. These marginal p95 values can come from different requests. Timing hooks add overhead, so keep these samples separate from the main comparisons.

| Operation | Pairs | Full response p95 (ms) | Keyword query p95 (ms) | Last query to finish p95 (ms) |
| --- | ---: | ---: | ---: | ---: |
| Submit a search, 800 documents | 301 | 126 → 82 | 23 → 24 | 36 → 13 |
| Picker, 800 documents | 301 | 185 → 128 | — | 115 → 76 |
| Search results, 3,200 documents | 201 | 237 → 174 | 74 → 55 | 93 → 63 |
| Quick search, 3,200 documents | 401 | 108 → 78 | 50 → 43 | 4 → 5 |

The 3,200-document quick search still checks each candidate for the requested text before returning eight matches. Both plans used indexed source, document, revision and placement lookups and neither created a disk temporary table. Replaying only the two keyword statements on one MariaDB connection for 151 alternating pairs after six warm-ups gave a median of 33.2 → 28.5 ms and p95 of 60.6 → 53.6 ms. Even here the slowest query took 181 → 148 ms.

The delays in the traced API requests occurred at different stages. Among the eight slowest requests on the new build, three spent 98–108 ms in the keyword call and two spent 100–106 ms before the first query. Connection acquisition took about 1 ms at p95 on the new build. These samples give no single explanation for the change between runs. The variation above is a reason to track both the server and query times on larger collections.

This test uses long-lived, warmed local processes and a shared machine for the app, client and database. It does not measure a production cold start, external sign-in, a live database under other users' load or browser painting. Substring matching still reads candidate text, and a larger picker still sends more titles. First-byte improvements alone do not predict when a streamed page is usable.

## Database work

Count MariaDB driver query and execute calls and result rows over complete requests, including the shell, caller checks and onboarding. Exclude transaction control, protocol messages and rows scanned internally. Count in separate runs with the same fixtures. The ordinary workspace samples span 33 baseline requests and nine after the change per route. The 20-source workspace uses seven requests per route on each build. The counts below are per request.

| Operation | Queries | Rows returned |
| --- | ---: | ---: |
| Search results | 18 → 10 | 56 → 30 |
| Quick search | 15 → 8 | 28 → 15 |
| No results | 19 → 12 | 18 → 11 |
| Copy for Agent picker | 13 → 8 | 812 → 807 |
| Two-hop selection | 20 → 9 | 8,017 → 7,207 |
| Prepare one document | 19 → 13 | 8,014 → 818 |
| Prepare 20 documents | 152 → 13 | 8,109 → 1,027 |
| Search across 20 folders in 20 sources | 37 → 11 | 94 → 88 |
| Quick search across those sources | 22 → 9 | 36 → 31 |
| Prepare 20 documents with 20 threads across those sources | 192 → 16 | 250 → 227 |

- The search window ranks narrow rows. Titles, source and workspace names and paths come from the bounded page. A second derived table in the same statement holds positions for at most 21 excerpts. MariaDB created one more in-memory temporary table for the word search, with no on-disk table in either plan. The 161st Unicode character determines whether to clip the excerpt.
- Replaying the picker query with MariaDB session counters showed one disk temporary table before and none after. Sorting the projected choices in the app retains the six-digit timestamp tie break. The picker still reads the entire list of eligible titles for immediate filtering.
- The 20-document preparation reads 160 outgoing links instead of 6,400. It resolves against the complete active catalog when needed. The neighbourhood picker still reads incoming and outgoing links. It uses adjacency lists for selection, counts repeated links for ranking, and reuses identical wiki spellings within one source for that request. Source checks, tree ancestry, saved revisions and discussion reads now work in batches. More than 100 visible threads require additional batches.
- Returning callers with an identical resolved Hub identity and existing personal workspace avoid two write transactions. Each service still reads its own current workspace and grant. An identity change takes the original transactional conflict-check path.

### Neighbourhood calculation

With the catalog and indexed links already loaded, compare the picker’s selection with building a drawable local graph on the same data. Alternate both algorithms over 12 warm-up pairs and 81 measured pairs. Change the starting document each time and use both depths. In the 3,200-document workspace the calculation took a median 64.9 → 15.7 ms and p95 160.7 → 39.8 ms. This comparison excludes SQL and page rendering. The selected IDs, order and eligible totals matched. A separate comparison checked 512 cases in generated catalogs with repeated names, multiple sources, relative paths, missing links and explicit IDs.

## Correctness and desktop comparisons

- The timing runs above include 7,082 requests per build and the extended large-catalog comparison adds 604 per build. All returned HTTP 200. Checked the paired response sizes, then compared 82 representative response pairs from the main runs and four from the larger follow-up. Checked server-rendered row text, highlighted terms, timestamps, shortcut attributes, destinations, pagination, status and selection. Checked the presence of results in server component responses and compared the browser lists after real navigation. Quick search JSON and prepared context matched the baseline, including Markdown and byte counts, after normalizing the localhost port in document links.
- Ran the two production builds in Chromium at 1440 × 900 with compact URLs and 1280 × 720 with workspace-prefixed URLs. With JavaScript disabled, both served 20 results and 100 picker rows in the visible lists. Checked the hydrated lists, keyboard hints, filtering, a preselection outside the initial 100, two-hop selection, side peek and preparation of one and 20 documents. In Chromium the clipboard matched the Markdown preview. Light and dark lists matched. The six 1440 × 900 pairs below are byte-identical PNG files.
- Repeated the hydrated checks in Firefox at 1280 × 720 and WebKit at 1920 × 1080. Both matched list data, selection, preview and generated text. Inspected small differences in tooltip rendering and the hover fill on the preparation button. There were no page errors, failing requests or horizontal page overflow in these checks.
- Compared another 153 paired API calls across the bilingual, multi-source and long Markdown fixtures. The 122 successes and 31 rejections matched on status code, cache policy and JSON. They covered mixed case, full-width characters, phrases, wildcard punctuation, Unicode and overlong terms, selection order, duplicate and mixed-case IDs, foreign workspaces, unknown IDs and overflow.

### Regression tests

The focused unit and MariaDB integration tests cover clipping at Unicode boundaries, literal and phrase matching, visibility after grant revocation, source and folder boundaries, ordering, bundle byte limits, retracted discussions, identity conflicts and link selection. The final neighbourhood change passed 104 related unit and 53 integration tests. Run these six browser specs against freshly provisioned test databases to check both private URL formats. The two URL assertions use the fixture's reference encoding and check the exact document.

```sh
npm run test:e2e -- phase4-search mvp-discovery-agent mvp-saved-searches zz-desktop-workflows zz-neighbourhood-agent-context zz-side-peek
KM_E2E_COMPACT_URLS=true npm run test:e2e -- phase4-search mvp-discovery-agent mvp-saved-searches zz-desktop-workflows zz-neighbourhood-agent-context zz-side-peek
```

### Desktop screenshots

**Search results**

| Before | After |
| --- | --- |
| ![Search results before](2026-12-29-search-context-response/before-search.png) | ![Search results after](2026-12-29-search-context-response/after-search.png) |

**Preview from search**

| Before | After |
| --- | --- |
| ![Preview from search before](2026-12-29-search-context-response/before-search-peek.png) | ![Preview from search after](2026-12-29-search-context-response/after-search-peek.png) |

**Copy for Agent**

| Before | After |
| --- | --- |
| ![Copy for Agent before](2026-12-29-search-context-response/before-agent.png) | ![Copy for Agent after](2026-12-29-search-context-response/after-agent.png) |

**Documents filtered by title**

| Before | After |
| --- | --- |
| ![Documents filtered by title before](2026-12-29-search-context-response/before-agent-filter.png) | ![Documents filtered by title after](2026-12-29-search-context-response/after-agent-filter.png) |

**Two-hop selection**

| Before | After |
| --- | --- |
| ![Two-hop selection before](2026-12-29-search-context-response/before-near.png) | ![Two-hop selection after](2026-12-29-search-context-response/after-near.png) |

**Prepared Markdown**

| Before | After |
| --- | --- |
| ![Prepared Markdown before](2026-12-29-search-context-response/before-near-prepare.png) | ![Prepared Markdown after](2026-12-29-search-context-response/after-near-prepare.png) |
