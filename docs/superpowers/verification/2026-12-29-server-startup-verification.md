# Time to the first Search or Copy for Agent request

Compare `6af297f4` (the merge of #603) with `9e495c11`. The only runtime change is `experimental.preloadEntriesOnStart: false` in `next.config.ts`. This comparison covers the full Next.js 15.5.31 production server. Development and minimal mode already skip this work in that version. There is no live traffic, Vercel measurement or cold database in this test.

**When this helps.** A process that accepts traffic as soon as it reports readiness can finish early requests sooner and used less memory in this test. A process that completes preloading before any traffic arrives can serve a previously unused route faster with the original setting. Consider both cases when choosing the startup policy. For application and SQL changes on running servers, see [#604](https://github.com/mike840609/knowledge-hub/pull/604).

## Standalone production server

Build each revision separately with `KM_DOCKER_BUILD=1 npm run build`. Complete each standalone directory with `public` and `.next/static` as in the Dockerfile. Start `node server.js` on loopback with Node 24.19.0 and a running MariaDB 10.11.19. These timings use the packaged app outside Docker. Compare the embedded configuration in `server.js` and check the flag in `.next/required-server-files.json`. The server configurations differ only by this flag. Both app manifests have the same 164 entries.

Use the same local test identity and an isolated personal workspace with 800 synthetic bilingual notes, 6,400 links and compact URLs. The [fixture and requests](https://github.com/mike840609/knowledge-hub/blob/c7678c11b66c27ec224cf33e9ded58ada92f59ef/docs/superpowers/verification/2026-12-29-search-context-response-verification.md#reproducing-the-data-and-requests) are the ones used for the application comparison. Time each HTTP fetch through reading its entire decoded response body. Record launch time from process creation to the ready message separately. Totals sum the indicated intervals per run, omitting test harness work. Arrows show the baseline then the candidate. Launch totals use each run’s measurements, so the median total can differ from the sum of the medians. Percentiles use nearest rank. With 36 pairs, p95 is the second slowest sample in each group.

Start one fresh process at a time. Pair identical sequences and alternate the starting build and port assignment across rounds. The first request starts at readiness. Then visit Search, Copy for Agent, quick search, 20-document preparation, Home and one document in that order, skipping an already visited route. Repeat Search, quick search, Copy for Agent and preparation. A sequence has ten responses or eleven when it starts with `/api/health`. All 366 measured requests per build succeeded. The runner retried one incomplete pair on fresh ports when Node blocked destination port 3659 before sending a request. All 36 complete pairs are included.

| Stage | Pairs | Median (ms) | Median change | p95 (ms) | Faster pairs |
| --- | ---: | ---: | ---: | ---: | ---: |
| Launch until ready | 36 | 804 → 785 | -2.3% | 1,175 → 1,182 | 18/36 |
| First response after ready | 36 | 2,719 → 974 | -64.2% | 3,262 → 1,286 | 36/36 |
| Launch through first response | 36 | 3,580 → 1,699 | -52.6% | 4,209 → 2,227 | 36/36 |
| All HTTP responses | 36 | 4,941 → 3,194 | -35.4% | 5,519 → 3,682 | 36/36 |
| Launch through final response | 36 | 5,786 → 4,064 | -29.8% | 6,712 → 4,447 | 36/36 |
| Following requests combined | 36 | 2,189 → 2,224 | +1.6% | 2,835 → 2,946 | 15/36 |
| Last four requests combined | 36 | 633 → 614 | -3.0% | 871 → 886 | 23/36 |

The first response and the complete sequence were faster in each of the 36 pairs. The first response took 2,160 to 3,441 ms on the baseline and 414 to 1,447 ms with on-demand loading. Median resident memory after the last response fell from 306 to 190 MiB. Its p95 fell from 319 to 192 MiB. These readings use Linux `VmRSS` at the end of this sequence. They do not establish peak memory or memory after visiting the whole app.

| First request | Pairs | Median (ms) | Entire sequence, median (ms) |
| --- | ---: | ---: | ---: |
| Search results | 6 | 2,928 → 1,031 | 4,836 → 3,202 |
| Copy for Agent picker | 6 | 2,840 → 987 | 4,995 → 3,148 |
| Quick search | 6 | 2,389 → 526 | 4,842 → 3,132 |
| Prepare 20 documents | 6 | 2,921 → 920 | 4,909 → 3,066 |
| Health check | 6 | 2,490 → 428 | 5,066 → 3,205 |
| Home | 6 | 2,694 → 1,159 | 4,813 → 3,234 |

### What happens on a later visit?

The next table excludes runs that started on the indicated route. The first Search after a health check alone took a median 423 → 603 ms in six pairs. This matters for containers where the health probe runs before a person opens the site.

| First visit after another route | Pairs | Median (ms) | p95 (ms) |
| --- | ---: | ---: | ---: |
| Search results | 30 | 346 → 505 | 530 → 741 |
| Copy for Agent picker | 30 | 251 → 252 | 393 → 463 |
| Quick search | 30 | 77 → 117 | 142 → 221 |
| Prepare 20 documents | 30 | 380 → 314 | 580 → 588 |
| Home | 30 | 273 → 206 | 371 → 365 |
| Document | 36 | 429 → 482 | 691 → 681 |

To isolate the first real page from the cost of server startup, request `/_next/static/{BUILD_ID}/_buildManifest.js` at readiness in 16 additional fresh process pairs, then request the indicated operation twice. Each cell is a median. The total includes the file and both visits.

| Request after static file | Pairs | Static file (ms) | First visit (ms) | Repeat (ms) | Total (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Search results | 4 | 2,236 → 29 | 606 → 983 | 235 → 163 | 3,099 → 1,301 |
| Copy for Agent picker | 4 | 2,302 → 30 | 670 → 861 | 210 → 192 | 3,227 → 1,009 |
| Quick search | 4 | 2,293 → 31 | 314 → 487 | 52 → 42 | 2,682 → 649 |
| Prepare 20 documents | 4 | 2,242 → 29 | 679 → 853 | 238 → 278 | 3,230 → 1,103 |
| All operations | 16 | 2,293 → 31 | 606 → 861 | 211 → 192 | 3,099 → 1,103 |

### Concurrent requests

On another 12 pairs of fresh processes, send all four operations at readiness. Rotate their order, wait for all four to finish, then send the group again. Compare the returned search totals, picker content, quick search matches and prepared Markdown. Times are medians. The four requests in a group share a server and are correlated.

| Concurrent requests | First group (ms) | Second group (ms) |
| --- | ---: | ---: |
| Search results | 3,559 → 1,669 | 626 → 499 |
| Copy for Agent picker | 3,521 → 1,625 | 592 → 443 |
| Quick search | 3,347 → 1,157 | 516 → 366 |
| Prepare 20 documents | 3,714 → 1,801 | 744 → 665 |
| All four complete | 3,715 → 1,808 | 746 → 666 |

### Repeated requests on running servers

Start both builds, warm each operation 14 times per build, then measure 41 alternating request pairs. Run again with the starting build, ports and operation order reversed. Each row has 82 samples per build. The median moved by less than 7 ms in each case. The p95 grew on three operations. Search p95 rose by 34% on the first run and fell by 19% on the second.

| Request | Median (ms) | p95 (ms) | p95 change |
| --- | ---: | ---: | ---: |
| Search results | 109.8 → 103.0 | 156.1 → 179.0 | +14.7% |
| Copy for Agent picker | 107.3 → 103.4 | 147.3 → 162.2 | +10.1% |
| Quick search | 38.3 → 37.5 | 49.8 → 47.4 | -4.7% |
| Prepare 20 documents | 193.1 → 195.1 | 320.1 → 333.4 | +4.2% |

Repeat with a longer session. Alternate a full search, quick search, the picker and preparation of 20 documents, sending each request to both servers before starting the next operation. Reverse the operation order and ports in the second run. Use 14 warm-up cycles and 120 measured cycles per run for 240 samples per operation per build. The mixed runs had lower p95 for Search and the picker, with slightly higher p95 for quick search and preparation. The p99 for Search rose from 280 to 328 ms. The slowest Search took 353 → 820 ms and the slowest quick search took 159 → 357 ms. The slowest picker and preparation times fell from 607 to 299 ms and 647 to 431 ms, respectively. The results on already running servers vary by operation and run. They do not establish a consistent benefit after startup.

| Request | Median (ms) | p95 (ms) | p95 change | p99 (ms) | p95 minus median (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Search results | 104.5 → 101.8 | 181.8 → 160.9 | -11.5% | 279.6 → 328.2 | 77.4 → 59.2 |
| Quick search | 38.6 → 38.4 | 61.0 → 62.8 | +2.9% | 101.7 → 100.2 | 22.3 → 24.4 |
| Copy for Agent picker | 100.4 → 97.9 | 179.0 → 160.4 | -10.4% | 359.0 → 283.8 | 78.6 → 62.5 |
| Prepare 20 documents | 202.9 → 201.6 | 323.6 → 331.3 | +2.4% | 452.0 → 421.2 | 120.7 → 129.7 |

For comparison, these are the p95 response times in milliseconds for each individual run. Per-route runs measure the same operation repeatedly before moving to the next one. Mixed runs switch operations on each pair.

| Request | Per-route 1 | Per-route 2 | Mixed 1 | Mixed 2 |
| --- | ---: | ---: | ---: | ---: |
| Search results | 136.0 → 181.8 | 170.5 → 138.7 | 151.5 → 139.9 | 193.9 → 173.1 |
| Quick search | 44.4 → 45.8 | 50.0 → 47.5 | 54.3 → 59.2 | 63.2 → 71.0 |
| Copy for Agent picker | 128.5 → 133.5 | 160.9 → 175.4 | 149.1 → 142.9 | 187.2 → 188.5 |
| Prepare 20 documents | 254.4 → 316.4 | 342.2 → 340.1 | 291.5 → 284.7 | 333.9 → 358.1 |

## What the server loaded

In Next.js 15.5.31, the full production server calls [unstable_preloadEntries](https://github.com/vercel/next.js/blob/v15.5.31/packages/next/src/server/next-server.ts#L327-L430) by default. It walks the page and app manifests and initializes the Webpack modules for the app entries. The ready message can appear before that work finishes.

In six additional pairs, count compiled `app/**/page.js` and `app/**/route.js` entries in Node's module cache when the server receives its first HTTP request event, and after each response. All six baseline processes had 164 entries loaded before handling the first request. All six candidate processes had zero then, and six or seven after the full sequence. The measured time between request and response events grew from a median 544 to 964 ms on the first request, while the time in the first fetch outside those events fell from 2,282 to 5 ms. That difference includes client and transport overhead. Instrumented runs are separate from the timings above.

Compare both policies again with `next start` using one compiled app per revision and changing the runtime configuration. The #604 revision uses `7fe19e65`, the last application change in that PR. These are independent checks of each policy on each codebase. All cells below show medians.

| Server | Pairs | First response (ms) | All responses (ms) | Final RSS (MiB) |
| --- | ---: | ---: | ---: | ---: |
| Standalone | 36 | 2,719 → 974 | 4,941 → 3,194 | 306 → 190 |
| next start on #603 | 12 | 2,741 → 825 | 5,086 → 3,213 | 369 → 275 |
| next start on #604 | 12 | 2,809 → 740 | 4,465 → 2,385 | 362 → 259 |

## Correctness and release checks

- Each startup sequence returned HTTP 200 with 800 search results, picker entries, eight quick hits without a timeout, 20 prepared documents and the expected note. All health probes returned a healthy database response.
- We used ordinary, multi-source and long Markdown fixtures. All 153 API pairs matched on status, cache policy and JSON, including 122 successes and 31 rejections. Test server ports were normalized in links.
- We checked the original and new standalone builds in Chromium at 1440 × 900. The initial lists had 20 search results and 100 picker rows with JavaScript disabled. We checked light and dark lists, keyboard tooltip focus, side peek, filtering, preselection and two-hop selection. The prepared Markdown matched for one and 20 documents after normalizing local ports. Both clipboard copies matched their previews. Twelve of 13 screenshot pairs matched byte for byte, including the two below. In the picker tooltip capture four pixels differed along a single row next to the trigger. No browser errors or horizontal page overflow were reported.
- All 27 focused unit tests passed for the health route, database pool, saturation and content security policy. Type checking and ESLint on `next.config.ts` passed.
- Recheck startup and later first visits when upgrading Next.js. To restore its default, remove `experimental.preloadEntriesOnStart` and rebuild. No database migration or environment variable is required.

**Search results**

| Before | After |
| --- | --- |
| ![Search results before](2026-12-29-server-startup/before-search.png) | ![Search results after](2026-12-29-server-startup/after-search.png) |

**Copy for Agent**

| Before | After |
| --- | --- |
| ![Copy for Agent before](2026-12-29-server-startup/before-agent.png) | ![Copy for Agent after](2026-12-29-server-startup/after-agent.png) |
