# Source health is a section of the Source's page

## Intent

A Source has a page, and its health had another (`/sources/<id>/health`), behind "Check source health". The
second page holds one short list, often one sentence: "No link issues or recorded import warnings." A
reader has to open it to learn there is nothing to see. The owner chose, on 2026-12-27, to show it where the Source is.

## Decision

- An active Source's page has a section **Source health** between Overview and Import history: the same
  issues, in the same words, 50 at a time. The header's "Check source health" goes.
- **The page does not wait for it.** The check reads every link of the Workspace, so the section is streamed
  under its own `Suspense`, and says "Checking links and import warnings…" until it arrives. If the check
  fails, the section says so and the rest of the page stands; the old page answered 404.
- An archived Source has no such section, as it had no health page.
- Later issues are `?after=<cursor>#source-health` on the Source's page. A page of them has **First issues**
  beside **Next issues**; so does a cursor that cannot be read.
- `/sources/<id>/health` redirects to the section, its `after` kept, in both address forms.

## Not changed

What is checked, and who may see it: `GetSourceHealthService` authorizes each request by itself. The
overview's old address `/sources/health` still leads to Sources' synced folders.

## Cost, accepted

The check now runs on each visit to a Source's page, and again when the page refreshes, not only when asked
for. A Source's page is opened to manage it, not to read. If that load shows, the section can wait for a click.

## Verification

Unit: the section's three states (issues, none, failed), its links, no section on an archived Source, and the
redirect with and without a cursor. E2E: from Sources to the section, and the old address landing on it.
