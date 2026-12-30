# Native Codex skills, selected reads and search

The baseline is `a9a55085` on `main`. These checks use synthetic records on an isolated MariaDB 10.11 server and local production builds of Knowledge Hub with Node.js 24.19.0. No personal documents, hosted models or live workspace credentials are involved.

## Check the installed client

1. Download `/cli/knowledge-hub.tgz` from the built Hub, compare it with the build artifact and install it with a temporary home directory and npm prefix. Both `kh` and `knowledge-hub` should resolve to the installed CLI.
2. Run `kh install-agent --codex`. With an empty Codex home, initialize `codex app-server` and request `skills/list` with a fresh scan. Codex CLI 0.159.0-alpha.3 reported all six skills enabled with no discovery errors. Each generated policy disables implicit invocation. The test stops at discovery and makes no model request.
3. Configure a test binding, passing the credential on stdin. Check that `kh status --json` returns the binding ID and Hub URL without the credential. Compare the order from `kh search --json API` with desktop Search and the quick search endpoint.
4. Pass a Chinese path containing a space, a document ID and another path to `kh read --batch --json`. Verify the same order in `documentIds` and Markdown. Repeat with an unavailable path, two aliases of one document and the baseline server. Each must fail with empty stdout. The older server returning a single document is a failure. Check a selection of 20 long Chinese paths against the HTTP server. If the server rejects the request length, the CLI must suggest document IDs and never fall back to 20 separate requests. In the other direction, use the baseline CLI against the upgraded server and compare the Markdown of a single read byte for byte.
5. Export a Codex task through the installed CLI. Search with `--tasks` and read the latest revision with `--task`. Confirm the agent, resolved Wiki reference, Codex filter and the result after removing that filter. Check JSON for an empty search, `doc list` and a document with no feedback. Search and mixed batch JSON matched on the minimum supported Node.js 20.19.0 and on 24.19.0.

## Read boundaries and upgrades

- Install the original and updated tarballs at the same temporary path with npm offline. After the previous default installation, `--codex` adds six skill files and six policy files while leaving the 12 Claude Code and OpenCode files byte-identical. Modify an existing skill. An all-client installation refuses to touch any target. Restore the original, upgrade all three clients and repeat. All 24 files match across installations.
- The HTTP integration tests exercise the 20-document boundary and the 256 KiB cap. They cover ambiguous paths, duplicates after normalization, unavailable documents, other workspaces, revoked or rotated credentials and the exclusion of discussions. The browser test also submits a selection containing an actual reviewed Agent Document before and after revocation.
- With task search enabled, a test places an older exact title behind more than 20 newer matches. Agent search returns it first and sets `hasMore`. The Tasks page still uses completion time and the existing cursor. With search disabled, agent task search still returns HTTP 503.
- A separate comparison used the two MariaDB repositories over the same 128 documents and 128 task projections. Mix 262 queries from Chinese, Latin, Greek, Japanese, punctuation, wildcard characters, emoji, quotes, line breaks, full-width letters, accents and a 64-character word. Use all matches to compare the ID sets independently of the new relevance order. All 6,900 document hits and 6,378 task hits agreed. The time-ordered task IDs also agreed. For the 261 searches with multiple document hits, alternate newest and oldest and compare the first 17 IDs. All agreed.
- A separate database at migration 040 held task projections for Claude Code and OpenCode. Apply migration 041, rerun the migrator, compare the two original rows and ingest a Codex task. The original rows were unchanged and the new projection accepted Codex.

## Agent HTTP requests

Start two production servers on loopback against the same isolated database. Enable task search and use the same active binding on each. Seed a folder with ten small examples and 2,000 numbered documents of about 4 KB each. Add one Agent Document, two task results and 5,000 additional task search projections with about 3.85 KB of searchable text each. Each task projection belongs to the binding and points to the latest revision number. The extra rows are for the search workload only.

Use two runs with fresh servers and data. For each operation, alternate which server goes first, warm each server six times and time 41 pairs. Reverse the ports, starting server and operation order on the second run. Pool the 82 measurements per operation per build and report nearest-rank percentiles. Measure elapsed time on the client through reading and parsing the JSON. Check the response status, private cache policy and result count every time. These are local timings without CLI startup, internet transit or a production workload.

For document selections, the baseline sends one GET per document in sequence. The new CLI sends a single GET with repeated `ref` values. Both use `/api/agent/documents`. Mixed selections alternate IDs and paths, beginning with an ID. The one-document control uses a single request on each version. The measured difference includes the reduction in HTTP requests and repeated authorization work.

For search, call `/api/agent/search` with the indicated query and use `kind=tasks` for the task row. The large documents contain both `API` and `gateway`, with a contiguous phrase in one third. Every synthetic task projection contains `gateway`. Expect 20 visible hits with more available for each broad query and two for `Redis failover`.

| Operation | Before, median / p95 (ms) | After, median / p95 (ms) |
| --- | ---: | ---: |
| Document search `API` | 44.02 / 63.01 | 42.69 / 62.55 |
| Document search `API gateway` | 131.47 / 192.92 | 55.01 / 81.62 |
| Document search `Redis failover` | 151.03 / 261.66 | 147.83 / 268.00 |
| Task search `gateway` | 116.45 / 195.98 | 59.99 / 106.39 |
| One document by path | 31.47 / 52.84 | 29.12 / 41.78 |
| Five documents by path | 149.64 / 194.08 | 30.45 / 56.23 |
| Five documents by ID | 110.72 / 151.63 | 26.90 / 40.71 |
| Ten documents by path and ID | 285.10 / 447.67 | 35.47 / 61.49 |
| Twenty documents by path and ID | 534.23 / 728.36 | 44.43 / 70.91 |

The 20-document selection took one request in place of 20 sequential requests. The median was 92% lower and p95 was 90% lower. With a single path, where the request count stayed the same, the median fell from 31.5 to 29.1 ms.

For `gateway` in task search, p95 fell from 196.0 to 106.4 ms. For `API gateway` in document search, p95 fell from 192.9 to 81.6 ms. The query `Redis failover` returns two documents and requires ruling out most bodies. Its p95 rose from 261.7 to 268.0 ms. The query plan still has to check document text. Timing depends on the query, corpus and server load.

## Database measurements

The following two experiments time the repository queries directly. They exclude HTTP and use one connection to the same isolated database for both versions. Alternate which query runs first in each pair, discard five warm-up pairs and take nearest-rank percentiles.

### Task results

Use 5,000 active tasks from one binding, each with a single latest search projection, a numbered title, a short summary and a searchable body beginning with `API gateway notes.` followed by 3,850 characters. Sample 61 pairs per query.

| Operation | Before, median / p95 (ms) | After, median / p95 (ms) |
| --- | ---: | ---: |
| Tasks page, 51 rows | 72.95 / 88.21 | 24.19 / 31.94 |
| Agent query `API` | 80.10 / 119.60 | 34.58 / 63.91 |
| Agent query `API gateway` | 73.93 / 103.81 | 32.99 / 39.65 |

The unfiltered page asks for 51 rows on both versions. Agent queries previously fetched 51 rows and now ask for 21, enough for the same 20 visible hits and a lookahead. The comparison includes both the smaller limit and the new query plan. The plan sorts keys first and retrieves the large text fields only for the selected revisions. In a separate single execution of each query, the session counter `Created_tmp_disk_tables` rose by one on the baseline and zero on this branch.

### Desktop documents

Use 2,000 current documents with numbered titles and about 4 KB of Markdown. Each body starts with `API notes.` and ends with a reference to `gateway` in lowercase. One third have the exact phrase `API gateway` at the end. A tenth of the titles include `部署`. No document mentions Redis or failover. Ask for a page of 21 with locations and a total. Take 63 pairs per query.

| Operation | Before, median / p95 (ms) | After, median / p95 (ms) |
| --- | ---: | ---: |
| `api` | 22.32 / 50.80 | 23.86 / 46.25 |
| `api`, newest first | 20.71 / 32.44 | 21.56 / 32.55 |
| `api gateway` | 114.23 / 206.79 | 34.49 / 52.35 |
| `api Gateway` | 105.38 / 145.68 | 111.01 / 164.66 |
| `gateway API` | 103.25 / 123.88 | 106.34 / 133.04 |
| `"api gateway"` | 87.50 / 132.45 | 87.11 / 128.08 |
| `部署` | 89.34 / 239.98 | 90.83 / 187.94 |
| `api failover` | 101.06 / 125.63 | 108.95 / 161.98 |
| `Redis failover` | 113.00 / 146.49 | 116.86 / 179.91 |

The first word uses the original Unicode comparison. For later words a byte match in the body can skip the more expensive Unicode check. The order and spelling of the terms affect this saving. Searching for `api gateway` benefits from an exact hit late in the body. Searching for `api Gateway` requires the fallback. With `gateway API` the first term must already scan to the end. A miss on the second term can cost more because the server checks both representations. The search keeps case, accent and width folding, literal wildcard characters and line breaks within quoted phrases.

Checking title boundaries also adds work on broad searches. A standalone `API` now beats `Capital`, and an excerpt for `Redis failover` can show the failover steps even if the title already mentions Redis. The excerpt calculation still runs only for the bounded page.

### Resolving paths

Use one synced folder with 2,000 distinct document paths. Compare the initial batch implementation using `IN` with the final query using the existing `idx_entries_source_path` prefix index. This is a comparison of two implementations on the branch. The baseline supports only one path per HTTP request.

On MariaDB 10.11, `ANALYZE FORMAT=JSON` showed the first plan reading all 2,000 entries via the tree index. The final plan made one probe per path and read one entry per probe on this fixture. With 21 samples after five warm-ups, median times for 1, 5 and 20 paths fell from 5.20, 5.41 and 5.88 ms to 1.82, 2.43 and 3.23 ms. The number of candidate entries can increase with multiple sources or shared prefixes. An integration test checks full binary equality beyond the 255-character prefix, case, trailing spaces and Unicode paths.

### Scale check

Run `KM_TASK_SEARCH_PERF=1 npm run test:integration -- --reporter=default tests/integration/task-search-performance.test.ts` on an isolated database. This separate fixture uses shorter task summaries. Five samples per query make its nearest-rank p95 the maximum. Values below are milliseconds on the new code. The test emits EXPLAIN plans, checks the five-second statement limit and requires exactly 21 rows from each ranked lookup.

| Task projections | All tasks | One keyword | Combined filters | Agent relevance |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 6.12 | 3.92 | 4.34 | 5.43 |
| 1,000 | 12.53 | 9.19 | 8.99 | 9.50 |
| 10,000 | 91.42 | 58.68 | 38.15 | 82.52 |

At every size the ranked plan used the owner index on bindings and the binding index on task results. It joined the latest search projection by primary key, sorted the matches and joined back to the projection by primary key for the bounded page.

## Desktop checks

Use a synthetic personal workspace with a synced engineering handbook. Test a new user, then add one machine, two exported tasks and an Agent Document. Compare the baseline and branch at the same viewport, theme and URL. Export a Codex task from the packaged CLI before taking the new filtered Tasks screenshot. The older build cannot ingest that task.

The Next.js production build estimates 191 → 192 kB of first-load JavaScript on `/agents`, 185 → 185 kB on `/search` and 125 → 125 kB on `/tasks`.

- Chromium at 1440 × 960 supplied the before and after screenshots. Check the workflow on Firefox at 1280 × 800 and WebKit at 1536 × 864 as well. All three use the desktop layout. A second Chromium pass after the final SQL changes produced 16 byte-identical images. The remaining two had differences of at most two levels in any RGB channel across 28 and 9 pixels respectively.
- Select Codex by keyboard and check the six skill names, the steps in the diagram on the left and the accessible SVG label. Switch to Terminal. The browser regression test also returns to slash commands. Check for horizontal overflow and clipped tab labels after fonts load. Verify the terminal reference in both themes. The options in `kh search <words> [--tasks] [--json]` stay intact on wrapped lines. Selecting the whole command yields the exact text, including the ordinary ASCII hyphens.
- Search for `API`. Check that `API gateway`, `Partner API checklist` and `Public API reference` precede `APIv2 retirement` and `Capital planning`. Preserve the body-only match `Local development`. Open a preview with Alt+Enter and close it with Escape.
- Search for `Redis failover`. One document has a contiguous phrase deep in its body. The other has `Redis` in the title and the steps for failover deep in the body. Check that both excerpts now show failover.
- Open the Traditional Chinese user guide and check the new setup screen. Capture the guide's four task illustrations in both themes through the Playwright guide fixture. The fixture verifies that the one-time token is absent.

### Screenshot index

| Desktop view | Before | After |
| --- | --- | --- |
| Agents before the first binding | [Before](2026-12-29-agent-skills-search/before-setup.png) | [After](2026-12-29-agent-skills-search/after-setup.png) |
| First use | [Before](2026-12-29-agent-skills-search/before-first-use.png) | [After](2026-12-29-agent-skills-search/after-first-use.png) |
| Codex and the document cycle | [Before](2026-12-29-agent-skills-search/before-skills.png) | [After](2026-12-29-agent-skills-search/after-skills.png) |
| Terminal reference in dark mode | [Before](2026-12-29-agent-skills-search/before-terminal-dark.png) | [After](2026-12-29-agent-skills-search/after-terminal-dark.png) |
| Task results with the same Codex filter in the URL | [Before](2026-12-29-agent-skills-search/before-tasks-direct.png) | [After](2026-12-29-agent-skills-search/after-tasks-direct.png) |
| Document search for API | [Before](2026-12-29-agent-skills-search/before-search.png) | [After](2026-12-29-agent-skills-search/after-search.png) |
| Excerpts for Redis failover in dark mode | [Before](2026-12-29-agent-skills-search/before-excerpts-dark.png) | [After](2026-12-29-agent-skills-search/after-excerpts-dark.png) |
| Traditional Chinese user guide | [Before](2026-12-29-agent-skills-search/before-guide.png) | [After](2026-12-29-agent-skills-search/after-guide.png) |
| Binding and skill instructions in the guide | [Before](2026-12-29-agent-skills-search/before-guide-setup.png) | [After](2026-12-29-agent-skills-search/after-guide-setup.png) |

## Checks and limitations

- `make check-project typecheck lint build` passed. The browser test harness also built production bundles for the desktop tests.
- `npm run test:integration` passed 1,343 tests before the last two SQL changes. The opt-in scale check above ran separately and passed. The path lookup change passed 48 unit and 64 integration tests. The body match change passed 69 unit and 59 integration tests. These focused runs overlap and include the two new integration cases.
- `KM_GUIDE_ONLY=tasks` with the user guide capture fixture produced eight PNGs. A run alongside other work exceeded the 30-second limit after saving the images. The standalone run on the same production build finished in 26.7 seconds under the original timeout. The eight pairs of files were byte-identical.
- `npm run test:e2e --` with the task export, task search, document search, help, discovery, Agent Document and neighbourhood specs passed 30 cases across eight files. `npx playwright test -c tests/demo/playwright.config.ts` passed all seven signed-out cases.
- Local `make verify` stopped in the unit suite. It reported 8,277 passes, three skips and 11 failures across seven files. Rerunning those files serially passed 370 of 371 cases. The cold and replaced long-note case in `markdown-editor.test.ts` exceeded the default five seconds both here and on the unmodified baseline. Running that file with `--maxWorkers=1 --testTimeout=30000` passed all 90 cases. This command only changes the limit for that diagnostic run. The repository still uses its original limits.
