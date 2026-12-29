# Desktop reading and navigation performance

December 29, 2026

## Baseline and priorities

Measurements use the production build at `0c45b3d1`, an isolated personal workspace and generated documents. A CPU profile of opening 1,041 mixed Markdown blocks shows three full CommonMark + GFM parses, one each for outgoing links, the outline and the article. At 10,000 paragraphs, repeated sibling searches in tree visitors and the amount of streamed React data also stand out. Opening Home issues 56 database statements in this fixture, including repeated reads of the same workspace.

1. Reuse the parse within one authorized document render. Keep the same parser, block order, heading slugs, review paths, link extraction and HTML allowlist. Each transforming pipeline must own its mutable tree. Keep full articles on direct visits, historical revisions and reloads, including without JavaScript. Only the existing editor navigation path can use a temporary prefix.
2. Reduce the cost of traversing large Markdown trees, shipping the reader and preparing the editor. Keep actual links, text, markup, keyboard behavior and the saved document unchanged.
3. Remove repeated work in link resolution, Home and search where the measurements justify it. Preserve the checks in the application services. Never reuse content, a permission decision or a mutable database record between requests, callers or writes.
4. Check work during input and navigation with a production browser, including request counts and typing latency. Avoid spending time on unrelated layout changes.

## Evidence

Use identical data and viewport sizes before and after. Record server response sizes and medians separately from browser readiness, SQL counts and typing latency. Cover mixed syntax, historical reads, missing indexes, untrusted HTML, separate workspaces, edit and save, and navigation. Use correctness and operation counts in deterministic tests. Keep timing comparisons out of the default test gate. Keep any measurements with the verification evidence.
