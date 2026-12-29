# Search and Copy for Agent response time

Use `6af297f4` (PR #603) as the baseline. The earlier desktop measurements showed variable response times on both populated lists. Measure each request through the end of the body, including server rendering. Report the median and p95 from alternating warm requests against the same personal workspace. Check fresh processes, reverse the ports and include simultaneous requests. Use SQL and CPU traces in separate runs.

## Search

Keep the trusted caller, visible workspace, search capability and service read checks. Rank narrow rows and count all eligible matches before pagination. Resolve captions and excerpts only on the bounded page. A file has its imported path, a root document needs no folder lookup, and a nested document has its path only through folders in its source. Preserve the five-second statement limit, literal and phrase matching, title ranking, filters, sort order, totals, clipping and archive rules. The palette needs eight rows without totals.

## Copy for Agent

Opening the chooser should read the active titles, sources and paths it actually offers. Avoid sorting long text in a temporary table on disk. Preserve current revision order including ties and the selection-first rule. Keep all choices available for immediate local filtering with the first 100 rows shown. The desktop keyboard, tooltip, preview and copy flows must stay usable.

When assembling a bundle, verify each selected document in the requested active personal workspace and check its active ancestry before reading content. Only selected documents can contribute outgoing links. Resolve those against the entire eligible catalog so that an existing but unselected target cannot become a missing link. The neighbourhood picker needs incoming and outgoing links and must agree with the local graph at each depth. Preserve degree ranking, the 60-node cap and bridges through missing targets. An identical wiki spelling may reuse a resolution only in the same source and request. Resolve relative paths from the file that contains them. Preserve saved revision references, discussions and visibility, link counts, selection order, and the 256 KiB UTF-8 bound with the existing map fallback. No data or authorization result should be cached across requests.

## Shared reads on the request path

Database round trips also affect the time before a search or a copy can start. Re-read the resolved Hub identity on every request. Use the transactional upsert with its conflict checks for any missing or changed field. An exact match on both unique identifiers and both profile fields needs no write transaction. Look up an existing personal workspace without a transaction and keep provisioning atomic.

Read the workspace and the caller's grant in one statement for each access check. Apply the same personal owner, scope, grant source and role requirements as the locked write path. Keep the existing locking protocol. Verify that revoking a grant takes effect on the next service call for the same caller and measure the effect of extra round-trip latency separately.

## Checks

Compare the HTML and hydrated desktop lists including the results of a search, a selection beyond the first 100 documents, the associated preview, and a neighbourhood. Compare generated Markdown and quick search responses against the baseline. Include permission, cross-workspace, archive, missing-link, ordering, overflow and discussion cases in the test run.
