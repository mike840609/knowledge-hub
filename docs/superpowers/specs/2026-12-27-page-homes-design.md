# Four pages move to where they belong

## Intent

The 2026-12-27 page review found four pages a reader reaches but cannot place. The owner chose all four:

1. **Updates (`/updates`)** is the change feed of the folders in Sources, but the page switch raises
   nothing on it and Sources does not lead to it. It is opened from Home, the palette or a bookmark.
2. **Copy for Agent (`/agent-context`)** already reads as inside Agents, but Agents' tabs do not show it.
3. **Knowledge (`/knowledge`)** has no content of its own: it opens the first document of the first
   Source by name, which is rarely the one the reader wants. "Cancel" on the new-document form and
   "Return to Knowledge" on the error page both land there.
4. **Saved shares** holds two kinds of thing: links the reader saved, and shares that name the
   reader, which nobody saves. Its search covers only the first.

## Decision

### 1. Sources has two tabs; Updates keeps its address

Sources and Updates share one header, **Sources**, and under it `NavTabs` ("Sources"): **All sources**
(`/sources`) and **Updates** (`/updates`). They are links with `aria-current="page"`, as Agents' are
([page merges](2026-12-24-page-merges-design.md) §1). Updates keeps its filters, pagination and browser
title. Import folder stays on All sources only. The page switch raises Sources on Updates.

This is not Updates into Inbox, which the owner declined on 2026-12-24: the feed stays whole, about folders.

### 2. Copy for Agent is Agents' third tab

**Copy for Agent** (`/agent-context`) follows Overview and Task results. Its address, its preselection
(`?document=`, `?around=`, `?depth=`), its palette row and its row in document menus are unchanged.

### 3. `/knowledge` leads Home

`/knowledge` redirects to Home, whose Drafts and Recent answer "which document" better than the first one
by name. `/knowledge/<source>` still opens that Source's first document; it is what a Source's "Browse
documents" means.

- The palette loses "Go to Knowledge"; "Go to My Space home" is found by "browse documents".
- The new-document form's location reads **My Space**, and its Cancel goes Home, unless the form was
  opened from a document, to which Cancel still returns.
- The error page offers **Go to Home**, and nothing on Home itself, where it would lead to the page
  that just failed.
- An empty My Space no longer has a page of its own. Home's guide carries both ways in, so its first
  step links to them ("Import a folder", "write one here") rather than to `/knowledge`, which
  would lead back to the guide. The explorer beside it offers the same two, as on every page.
- "Browse documents" on an empty search and on Shares goes Home and says so ("Go to Home"). The guide's
  "Browse your imported folder", shown when no imported document can be read, goes to Sources.

### 4. Saved shares becomes Shared with me

The tab reads **Shared with me** (`/shares?tab=saved`, unchanged). Under one search and one status
filter it has two sections: **Shared by name**, the shares whose owner named the reader, and
**Saved**, the links the reader saved. The heading Saved is drawn only when both are there; one list
needs no name.

The search now covers both, by title and by the person sharing. A named share is listed only while it
opens, so it counts as Available: the Unavailable filter leaves the section out. It is not paged: it is
on the first page only, up to the 100 newest, as before, and the search looks through those 100.

## Not changed

Who may open what. Every address stays readable, `/w/<ws>/…` included, and each page authorizes as before.
A named share's title is read under the same per-request judgement as its row was; the search filters rows
the reader is already shown and asks for nothing new.

## Verification

Unit: both tab strips and which tab is current, the page switch on Updates, the `/knowledge` redirect, the
palette rows, the guide's first step, the error page on Home and elsewhere, and named shares under a search,
each status and a later page. Integration: the named list filtered by title and sender. E2E: the empty
workspace's way in from `/knowledge`, the new-document Cancel, and the named share found by search.
