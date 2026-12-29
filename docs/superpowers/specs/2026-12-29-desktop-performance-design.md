# Desktop reading and navigation performance

December 29, 2026

## Baseline and priorities

Measurements use the production build at `0c45b3d1` (the same tree as `main` at `f53646b5`), an isolated personal workspace and generated documents. A CPU profile of opening 1,041 mixed Markdown blocks shows three full CommonMark + GFM parses, one each for outgoing links, the outline and the article. At 10,000 paragraphs, repeated sibling searches in tree visitors and the amount of streamed React data also stand out. Opening Home issues 56 database statements in this fixture, including repeated reads of the same workspace.

1. Reuse the parse within one authorized document render. Keep the same parser, block order, heading slugs, review paths, link extraction and HTML allowlist. Each transforming pipeline must own its mutable tree. Send the full article on direct visits, historical revisions and reloads. Preserve the latest Markdown download with JavaScript off. Only the existing editor navigation path can use a temporary prefix.
2. Reduce the cost of traversing large Markdown trees, shipping the reader and preparing the editor. Keep actual links, text, markup, keyboard behavior and the saved document unchanged.
3. Remove repeated work in link resolution, Home and search where the measurements justify it. Preserve the checks in the application services. Never reuse content, a permission decision or a mutable database record between requests, callers or writes.
4. Check work during input and navigation with a production browser, including request counts and typing latency. Avoid spending time on unrelated layout changes.

## Data limits

- The list pages use the desktop sidebar’s existing prefetch budget. Touch devices retain automatic viewport prefetching.
- Share navigation and source reads in a single server render. Check membership, source and document visibility at the application service on every content read.
- For a side preview use the document’s path through the current source, including archived folders where the reader requires them. Keep the explorer’s workspace, membership and source checks. Home and Copy for Agent can request active source paths with the authorized document summaries. Omit paths on archived drafts.
- Resolve links against the current authorized catalog. Keep graph ordering and the first spelling of unresolved names. Read only the referenced line of each backlink. The Inbox needs outgoing links only, so it can opt into `?brief&links=outgoing`. Existing calls to `?brief` and the side preview keep their full responses.

## Desktop checks

In Copy for Agent a selection should update only rows whose checked or disabled state changes. Keep typing responsive when all 100 visible choices change. ArrowDown after entering a query must reach a current result. The keyboard tests also exercise the 20-document cap.

A first-use Home with a 480 px sidebar in a 1024 px window exposes a layout problem when a preview opens. The four illustrated steps still use two columns in 224 px of remaining content. Use a checklist in narrow desktop panes. At the default sidebar width, the first document can still land below the fold in a short laptop window. Place the illustrations beside the steps when the pane is wide enough and the window is short. Preserve the full-height illustrations on roomy desktops and the existing layout on phones. Test opening and closing a preview with both keyboard and pointer while guidance is enabled.

A first click halfway down a long document in Firefox can place the caret at the top when the browser delivers `selectionchange` after the editor’s focus check. On a mouse press that brings focus into the editor, preserve the browser’s caret in the clicked text. Leave composition, text drags and clicks in an already focused editor to their usual handlers.

## Evidence

Use identical data and viewport sizes before and after. Record server response sizes and medians separately from browser readiness, SQL counts and typing latency. Cover mixed syntax, historical reads, missing indexes, untrusted HTML, separate workspaces, edit and save, and navigation. Use correctness and operation counts in deterministic tests. Keep timing comparisons out of the default test gate. Keep any measurements with the verification evidence.
