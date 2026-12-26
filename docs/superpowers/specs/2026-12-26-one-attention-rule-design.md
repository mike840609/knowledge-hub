# One "needs attention" rule for Home and Sources

## Intent

Home said "110 sources need attention · Review sources". Its link opened Sources, where every row
read a green "Synced", the **Needs attention** filter left 0 rows, and the 110 folders Home meant were
listed under "Folders to review" about 5,000px down. The number was right and the page it led to
denied it.

The cause was two rules under one name. Home and "Folders to review" used `knowledgeFreshness`
(awaiting Apply, failed, never imported, or older than the reader's threshold); the Sources filter
counted only awaiting Apply and failed. [Page merges](2026-12-24-page-merges-design.md) found this and left it
as a separate item ("Not changed"). This is that item, and it replaces that paragraph for Home and Sources.

## Decision

1. **One rule.** In My Space, a Source needs attention when `knowledgeFreshness` says so at the
   reader's threshold. Sources' filter, its count, the "Attention first" order and Home's number all
   come from that function over the same `getSourceListModel` items, so they agree by construction. A
   team has no freshness preference and no Home; its filter keeps awaiting Apply and failed.
2. **Home's link opens what it counted**: `/w/<ws>/sources?attention=1`. With one reminder Home still
   links straight to that folder's next step.
3. **The filter lives in the address.** `?attention=1` is the filter being on. Turning it on or off
   replaces the address without a request, so reload and Back return to the same rows. Removing an
   Insights sync filter keeps it.
4. **A row says why it is there.** An old folder reads "Check for folder updates" with the pending
   glyph where it read "Synced"; failed, never synced and awaiting Apply rows already said theirs.
   "Attention first" orders failed, awaiting Apply, never imported, then old: Home's order.
5. **"Folders to review" goes.** It would be the filtered list a second time. Each of its actions is on
   the Source's row (the folder button, "Awaiting Apply · Review preview"). The threshold setting stays
   and moves under the toolbar, shown while the filter is on: it decides which folders are listed, so
   it belongs beside them. A changed threshold applies to the list at once,
   and refreshes the pages kept for Back, so Home does not return with the old count.

## Not changed

Insights' sync overview counts attempts, not attention, and keeps its own predicate and filter.
A new folder's preview has no Source and is in neither count. An archived Source, or one that is not a
synced folder, never needs attention: there is nothing to sync, and Home never counted it. The stored
preference, its API and who may read or write either page are unchanged.

## Verification

Unit: Home's count equals the filter's for one set of items in all four states; team rule; address in and out;
order; row wording; threshold change. E2E: Home's link opens the counted rows (`mvp-freshness.spec.ts`).
