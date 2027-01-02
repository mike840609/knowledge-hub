# Maintainer guide

**English** · [繁體中文](maintainers.zh-TW.md)

Toolchain pins, their caveats, and the index of canonical design documents. The [README](../../README.md) covers installing, configuring and deploying Knowledge Hub.

## Publishing a patch release

1. Use a release PR to update the root version in `package.json` and `package-lock.json`, both README files and the newest dated entry immediately below `## Unreleased` in `CHANGELOG.md`. Include upgrade steps, migrations and compatibility changes. Keep the section heading format shown in the previous entry.
2. Set `tag` to the proposed stable version, for example `tag=v0.1.1`. Preview with `node scripts/release-notes.mjs "$tag"`. Labels on merged PRs drive the additional categories in [release.yml](../../.github/release.yml).
3. Merge the PR. Wait for both CI and Security to succeed on the same main commit. Fetch main, verify the commit SHA, then run `git tag "$tag" origin/main` and `git push origin "refs/tags/$tag"`.
4. Check [Publish release](../../.github/workflows/release.yml) and the [public release](https://github.com/mike840609/knowledge-hub/releases). If the tag arrived before checks finished, rerun the failed workflow after both checks pass on that main commit. Never move a published tag.

## Local pnpm

pnpm 12 is the default local package manager; `pnpm-workspace.yaml` and `pnpm-lock.yaml` are committed. npm is the fallback when pnpm is unavailable, and remains the package manager for CI, Vercel, and deployment (`npm ci`, `package-lock.json`). Install pnpm with `brew install pnpm` (or `npm install -g pnpm@12`) and confirm `pnpm -v` reports 12.x.

Keep these settings in the committed `pnpm-workspace.yaml`.

```yaml
packageImportMethod: clone-or-copy
publicHoistPattern:
  - '*'
allowBuilds:
  esbuild: true
  fsevents: true
  unrs-resolver: true
overrides:
  cross-spawn: ^7.1.1
  next>postcss: ^8.5.23
```

- `packageImportMethod: clone-or-copy` is required: without it pnpm may hardlink packages from the shared store, and `patch-package` would then modify that store for every project that uses it. The `pnpm store status` note below only holds with this setting.
- `publicHoistPattern` matches the root hoisting this repository relies on: it imports `mdast-util-to-hast`, `mdast-util-gfm`, and `@next/eslint-plugin-next` without declaring them; declaring them is the durable fix.
- `allowBuilds` names the dependencies allowed to run build scripts. If pnpm warns that build scripts were ignored (or reports `ERR_PNPM_IGNORED_BUILDS` with `strictDepBuilds`), add the named package after confirming it is expected, or run `pnpm approve-builds`.
- `overrides` repeats `package.json`'s `overrides`, which only npm reads: change both together. The one for Next's `postcss` can go once the Next version in use no longer pins a vulnerable one.

If you created either file locally before it was tracked, remove its `.git/info/exclude` entry so Git picks up the committed copy.

Install with `pnpm install`; it runs the same `patch-package` postinstall as npm. On filesystems with clone/reflink support (APFS, Btrfs), worktrees also share disk blocks; on copy-only filesystems pnpm falls back to copies and the disk saving shrinks.

The npm fallback needs the npm layout: `rm -rf node_modules .next && npm ci`. Switch back with `rm -rf node_modules .next && pnpm install`; the layouts are not interchangeable.

**When dependencies change**, keep both lockfiles in step. `package-lock.json` is what CI, Vercel, and deployment resolve, so refresh it first with `npm install --package-lock-only`, then derive `pnpm-lock.yaml` with `pnpm import && pnpm install`, and commit both. `pnpm import` prefers the versions recorded in `package-lock.json`; confirm `next` still resolves to 15.5.31 while `patches/next+15.5.31.patch` is in use.

**Do not pass `--ignore-scripts`** to `pnpm install`: it skips both the dependency build scripts and the `postinstall` that applies the Next.js patch. If you already did, a plain `pnpm install` reports "Already up to date" and does not rerun the root `postinstall`; run `pnpm install --force` (or `rm -rf node_modules .next && pnpm install`). To restore the skipped dependency builds and the patch separately, run `pnpm rebuild && pnpm exec patch-package`. In a patched layout, `pnpm store status` exits non-zero with `ERR_PNPM_MODIFIED_DEPENDENCY` for `next`; that is expected, and with `clone-or-copy` the shared store itself is not changed.

## Next.js patch

The install postinstall step uses `patch-package` to apply [`patches/next+15.5.31.patch`](../../patches/next+15.5.31.patch), which fixes two bugs in Next.js's bundled React (`19.2.0-canary-0bdb9206-20250818`):

1. Lost render pings during page navigation.
2. A page crash with "Application error" (React #310, "Rendered more hooks than during the previous render", thrown from Next's `Router`) when a redirect or other error lands during render while another navigation is still loading — for example, clicking a document while "Browse documents" is still redirecting. Without the fix, React's error recovery commits the Router half-rendered; the patch adds the one condition from [facebook/react#36911](https://github.com/facebook/react/pull/36911) to the four `react-dom` client and profiling builds.

Keep install scripts enabled. After an npm install made with `--ignore-scripts`, run `npm ci`; after a pnpm one, run `pnpm install --force` (a plain `pnpm install` will not rerun the root `postinstall` on an up-to-date tree). To restore only the patch, use `pnpm exec patch-package` on a pnpm layout or `npx patch-package` on an npm layout.

The second fix was checked against the upstream diff of #36911, and [vercel/next.js#95368](https://github.com/vercel/next.js/pull/95368) brings it into Next canary (React `ec0fca31-20260701`). The issues those PRs reference (vercel/next.js#63121 and #78396, facebook/react#33580) were read only as summaries and were not reproduced here. The `experimental` React channel under `next/dist/compiled/react-dom-experimental` is unpatched: it is only loaded when experimental React features are enabled in `next.config.ts`, which this project does not do.

When upgrading Next.js, check whether the patch is still required: [`vendored-react-ping-fix.test.ts`](../../tests/unit/vendored-react-ping-fix.test.ts) checks the bundled source for both fixes, and passes without the patch once Next bundles a React that already has them. [`router-redirect-during-navigation.spec.ts`](../../tests/e2e/router-redirect-during-navigation.spec.ts) reproduces the crash in the browser; evidence is in the [verification record](../../docs/superpowers/verification/2026-10-06-react-310-redirect-recovery-verification.md). After updating or removing the patch, clear `.next/cache` before rebuilding.

## Mermaid version

`mermaid` is pinned to `~12.2.0`. The reader draws a diagram only if its type is on an allow-list, with a list of config keys a diagram's own text may not set and a sanitiser configuration of its own ([`mermaid-queue.ts`](../../src/components/knowledge/mermaid-queue.ts)); each exists because of what that version was seen to do in a browser. Before changing the version, and again after, run:

```bash
make test-mermaid-assumptions
```

[`scripts/test/mermaid-assumptions.mjs`](../../scripts/test/mermaid-assumptions.mjs) lays every listed type out in Chromium with hostile text, under the production policy's fetch directives, and exits non-zero when an assumption no longer holds. It is not part of `make verify` or CI. The [spec](../../docs/superpowers/specs/2026-10-13-reader-mermaid-design.md) explains what each assumption guards.

## HEIC decoder version

`libheif-js` is pinned to `1.23.7`. [`prepare.worker.ts`](../../src/components/knowledge/image-upload/prepare.worker.ts) fetches its loader and its WebAssembly, two files of their own, only for a HEIC photo the browser cannot read itself. Before changing the version, and again after, run:

```bash
npm run test:e2e -- tests/e2e/zz-image-prepare.spec.ts
npx vitest run --config vitest.config.ts tests/unit/composer-bundle.test.ts
```

The first converts four small drawn HEICs in the built app, whose policy lets no page run WebAssembly. A worker follows the policy of its own file instead, which is why the decoder has to stay in one; do not add `wasm-unsafe-eval` to the page's policy. The second keeps the library out of every bundle. It is licensed under LGPL-3.0, so it stays a file of its own, and [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) has to name the version. The [spec](../../docs/superpowers/specs/2027-01-01-image-upload-design.md#heic) explains both.

## Current canonical documents

These documents define the core contracts and their implementation plans. Later focused specifications record additions; dated verification records describe evidence at that point in time.

| Area | Design | Plan | Scope |
| --- | --- | --- | --- |
| Foundation and architecture | [Spec](../../docs/superpowers/specs/2026-09-10-phase-0-foundation-architecture-design.md) | [Plan](../../docs/superpowers/plans/2026-09-10-phase-0-foundation-implementation.md) | Module boundaries, schema, transactions and workspace access. |
| Knowledge core and tree | [Spec](../../docs/superpowers/specs/2026-09-10-phase-1-knowledge-core-tree-design.md) | [Plan](../../docs/superpowers/plans/2026-09-10-phase-1-knowledge-core-tree-implementation.md) | Document identity, revisions, tree placement and lifecycle. |
| Folder import and sync | [Spec](../../docs/superpowers/specs/2026-09-12-phase-2-knowledge-source-import-sync-design.md) | [Plan](../../docs/superpowers/plans/2026-09-12-phase-2-knowledge-source-import-sync.md) | Staging, Preview, atomic Apply and source ownership. |
| Identity and workspace governance | [Spec](../../docs/superpowers/specs/2026-09-14-phase-3-identity-workspace-governance-design.md) | [Plan](../../docs/superpowers/plans/2026-09-14-phase-3-identity-workspace-governance.md) | Roles, capabilities, membership, SSO and cutover. |
| Discovery and read API | [Spec](../../docs/superpowers/specs/2026-09-16-phase-4-discovery-read-api-design.md) | [Plan](../../docs/superpowers/plans/2026-09-16-phase-4-discovery-read-api.md) | Authorized search and bounded document reads. |
| Human authoring | [Spec](../../docs/superpowers/specs/2026-09-16-phase-5-human-authoring-design.md) | [Plan](../../docs/superpowers/plans/2026-09-16-phase-5-human-authoring.md) | Upload, create, edit and revision conflicts. |
| Import into a new note | [Spec](../../docs/superpowers/specs/2026-12-22-import-markdown-into-new-note-design.md) | [Plan](../../docs/superpowers/plans/2026-12-22-import-markdown-into-new-note.md) | An empty note offers `Import Markdown file`, which fills that same note; the server refuses to import over text. |
| Document sharing | [Spec](../../docs/superpowers/specs/2026-09-23-document-share-link-design.md) | [Plan](../../docs/superpowers/plans/2026-09-23-document-share-link.md) | Expiring, revocable single-document read access. |
| Inline document review | [Spec](../../docs/superpowers/specs/2026-10-09-shared-personal-document-inline-review-design.md) | [Plan](../../docs/superpowers/plans/2026-10-09-shared-personal-document-inline-review.md) | Anonymous discussion reads, authenticated writes, owner moderation and sync-safe anchors; corporate rollout gated. |
| Owner comments rail | [Spec](../../docs/superpowers/specs/2026-10-12-owner-comments-rail-design.md) | — | The owner's discussions beside the passage they are about, in the outline's place; a drawer where the pane is narrow. |
| Review anchors and owner threads | [Spec](../../docs/superpowers/specs/2026-10-13-review-anchors-and-owner-threads-design.md) | — | Comments on table cells and code; a selection that cannot take one says why; the owner starts a discussion; a callout, task list or footnote no longer disables commenting. |
| Saved shares | [Spec](../../docs/superpowers/specs/2026-10-12-saved-shares-design.md) | [Plan](../../docs/superpowers/plans/2026-10-12-saved-shares.md) | Account-backed recipient bookmarks, separate from favorites; access remains controlled by the original link. |
| Compact personal and sharing URLs | [Spec](../../docs/superpowers/specs/2026-12-26-compact-urls-design.md) | — | URL formats, private and public scope, compatibility and staged rollout. |
| Source health on the Source's page | [Spec](../../docs/superpowers/specs/2026-12-27-source-health-section-design.md) | — | Where health is shown, how it loads, and where the old address leads. |
| New document titles and places | [Spec](../../docs/superpowers/specs/2026-12-27-new-document-titles-and-places-design.md) | — | "Untitled" as a placeholder, which title wins, where a document goes, and how to take back one made by accident. |
| Renaming a page updates its links | [Spec](../../docs/superpowers/specs/2026-12-27-rename-updates-links-design.md) | [Plan](../../docs/superpowers/plans/2026-12-27-rename-updates-links.md) | Which `[[Title]]` links a rename broke, writing the new title in the pages that have them, and what cannot be updated. |
| Where Updates, Copy for Agent, Knowledge and shares belong | [Spec](../../docs/superpowers/specs/2026-12-27-page-homes-design.md) | — | Updates under Sources, Copy for Agent under Agents, `/knowledge` to Home, and shares by name beside saved ones. |
| UI review fixes | [Spec](../../docs/superpowers/specs/2026-12-27-ui-review-fixes-design.md) | — | Eleven corrections from a review of every page: a sign for slow navigations, a steady page beside its comments, the sidebar's width and single Tab stop, where Open on a shared page leads, archived addresses, tables, wide diagrams and phones. |
| Second round of UI review fixes | [Spec](../../docs/superpowers/specs/2026-12-28-ui-review-second-round-design.md) | — | Undo for Resolve, what a sync result lists, clearing Updates, which share link new comments stand on, and what search results say. |
| Third round of UI review fixes | [Spec](../../docs/superpowers/specs/2026-12-28-ui-review-third-round-design.md) | — | An outage told apart from a dead share link, the import summary's counts, a way on from a missing page, the keyboard in Add a machine, and one message while a save waits. |
| Fourth round of UI review fixes | [Spec](../../docs/superpowers/specs/2026-12-28-ui-review-fourth-round-design.md) | — | Main actions that can be seen: a Source's sync button, Copy for Agent, the report form, task filters that apply by themselves, and an empty Source's page. |
| Folder share link | [Spec](../../docs/superpowers/specs/2026-10-29-folder-share-link-design.md) | [Plan](../../docs/superpowers/plans/2026-10-29-folder-share-link.md) | One expiring, revocable link to a My Space folder's live subtree: a tree beside the reader, in-folder links followed, the rest left as text; comments, saving and the owner's Inbox work as for a document link. |
| Source share link | [Spec](../../docs/superpowers/specs/2026-11-05-source-share-link-design.md) | [Plan](../../docs/superpowers/plans/2026-11-05-source-share-link.md) | Share one My Space Source's live document tree without exposing its settings, history or assets. |
| Named-recipient share | [Spec](../../docs/superpowers/specs/2026-11-03-named-recipient-share-design.md) | — | A share link with a named audience: it opens only for the signed-in people its owner lists, is read in the Hub rather than on `/s/:token`, never expires, and grants nothing beyond a link. |
| Shared download | [Spec](../../docs/superpowers/specs/2026-11-17-shared-download-markdown-design.md) | [Plan](../../docs/superpowers/plans/2026-11-17-shared-download-markdown.md) | Download Markdown on every shared page, built in the browser from the link's current revision and byte-identical to the ordinary export, so a link now also serves the revision's frontmatter. |
| Followed discussions | [Spec](../../docs/superpowers/specs/2026-10-23-followed-discussions-tab-design.md) | [Plan](../../docs/superpowers/plans/2026-10-23-followed-discussions-tab.md) | Shares → Discussions lists the discussions a reader follows; a reader drops their own follow without a live link. |
| Reader callouts | [Spec](../../docs/superpowers/specs/2026-10-12-reader-callouts-design.md) | — | `> [!NOTE]` and GitHub's four other kinds drawn as callouts in the reader and on shared pages; the stored Markdown is unchanged. |
| Reader HTML subset | [Spec](../../docs/superpowers/specs/2026-10-12-reader-html-subset-design.md) | — | Seven bare HTML tags drawn in the reader and on shared pages; everything else stays text, and no HTML is ever passed through. |
| Content-Security-Policy | [Spec](../../docs/superpowers/specs/2026-10-12-content-security-policy-design.md) | — | Scripts run by per-response nonce on every page; no inline script or handler. |
| Mermaid in the reader | [Spec](../../docs/superpowers/specs/2026-10-13-reader-mermaid-design.md) | [Plan](../../docs/superpowers/plans/2026-10-13-reader-mermaid.md) | A `mermaid` block drawn as an image in the reader and on shared pages, never as markup; left as code, with a reason, when it cannot be. |
| Image rows and the image viewer | [Spec](../../docs/superpowers/specs/2027-01-01-image-rows-and-viewer-design.md) | [Plan](../../docs/superpowers/plans/2027-01-01-image-rows-and-viewer.md) | Two or three images side by side and the marker that stores them, stepping through an article's images with keys and touches, and an image's menu as a sheet on phones. |
| Editor reader hints | [Spec](../../docs/superpowers/specs/2026-10-12-editor-reader-hints-design.md) | — | The editor hints at a callout and the inline HTML subset with decorations; the marks stay and the saved Markdown is unchanged. |
| Source tree loading | [Spec](../../docs/superpowers/specs/2026-10-24-lazy-source-trees-design.md) | [Plan](../../docs/superpowers/plans/2026-10-24-lazy-source-trees.md) | Current source initially; other trees load on expansion, with retry and shared move-dialog data. |
| Image storage | [Spec](../../docs/superpowers/specs/2027-01-01-image-storage-design.md) | [Plan](../../docs/superpowers/plans/2027-01-01-image-storage.md) | Smaller copies of an upload served by width, the library of earlier uploads, deleting unused ones, what they take up, and downloads that hold them; builds on [note images](../../docs/superpowers/specs/2026-12-30-note-images-design.md). |
| Document composer | [Spec](../../docs/superpowers/specs/2026-09-28-document-composer-design.md) | [Plan](../../docs/superpowers/plans/2026-09-28-document-composer.md) | Rendered editing and Markdown source mode. |
| Inline editing | [Spec](../../docs/superpowers/specs/2026-10-16-inline-editing.md) | — | Editing in the reader with autosave and passage discussions; checkpoint history is a follow-up policy. |
| Knowledge links and graph | [Spec](../../docs/superpowers/specs/2026-09-29-personal-workspace-knowledge-graph-design.md) | [Plan](../../docs/superpowers/plans/2026-09-29-personal-workspace-knowledge-graph.md) | Wikilinks, backlinks, heading anchors and derived graph data. |
| Personal daily use | [Spec](../../docs/superpowers/specs/2026-09-29-personal-daily-driver-design.md) | [Plan](../../docs/superpowers/plans/2026-09-29-personal-daily-driver.md) | Wikilink preservation, completion, code blocks and organization. |
| Personal workspace rollout | [Spec](../../docs/superpowers/specs/2026-09-30-personal-workspace-design.md) | [Plan](../../docs/superpowers/plans/2026-09-30-personal-workspace.md) | Account drafts, favorites, revision restoration and export. |
| Task knowledge export | [Spec](../../docs/superpowers/specs/2026-11-04-task-knowledge-export-design.md) | [Plan](../../docs/superpowers/plans/2026-11-04-task-knowledge-export.md) | `$hub-export` in Codex or `/hub-export` in Claude Code or OpenCode saves a finished task to My Space through one restricted, revocable binding; manual, idempotent, no MCP. Setup: [task export setup](../../docs/task-export-setup.md). |
| Agent read access | [Spec](../../docs/superpowers/specs/2026-11-10-agent-read-access-design.md) | [Plan](../../docs/superpowers/plans/2026-11-10-agent-read-access.md) | `/hub-search` and `/hub-read` read the owner's active documents and past task results in My Space through the same export token. Repeated `ref` parameters on `GET /api/agent/documents` return an ordered `{documentIds, markdown}` bundle (up to 20 documents, 256 KiB, no discussions). One ref retains `{documentId, markdown}`. |
| Agent Documents | [Spec](../../docs/superpowers/specs/2026-11-30-agent-documents-design.md) | [Plan](../../docs/superpowers/plans/2026-11-30-agent-documents.md) | `/hub-push` adds a local Markdown document to the `Agent Documents` Source of My Space, or updates the version uploaded earlier, and `/hub-feedback` reads its visible discussions, through the same export token; `/hub-revise` uses those discussions to revise the local Markdown file and show the diff. Hub writes remain scoped to Agent Documents. |
| Page lock | [Spec](../../docs/superpowers/specs/2026-12-05-page-lock-design.md) | [Plan](../../docs/superpowers/plans/2026-12-05-page-lock.md) | Any editor can lock a page from its `⋯` menu, the palette or the Locked chip; a locked page reads and takes comments, share links and duplicates, and refuses every content and structure write (save, checkpoint, restore, icon, its own move and reorder, archive, the agent update) with 409 `DOCUMENT_LOCKED` until unlocked. A lock is a document attribute (migration 039), not a revision, and is audited. |
| Home continue | [Spec](../../docs/superpowers/specs/2026-10-19-home-continue-design.md) | [Plan](../../docs/superpowers/plans/2026-10-19-home-continue.md) | Drafts, recent documents and favorites on Home. |
| Discovery and Copy for Agent | [Spec](../../docs/superpowers/specs/2026-10-04-mvp-discovery-agent-design.md) | [Plan](../../docs/superpowers/plans/2026-10-04-mvp-discovery-agent.md) | Folder scope, filtered search and reviewed Markdown bundles. |
| Sample wiki and import guide | [Spec](../../docs/superpowers/specs/2026-10-06-sample-wiki-import-guide-design.md) | [Plan](../../docs/superpowers/plans/2026-10-06-sample-wiki-import-guide.md) | Bundled bilingual sample wiki and the in-app import guide with live limits. |
| Retrieval-first shell | [Spec](../../docs/superpowers/specs/2026-10-28-retrieval-first-shell-design.md) | — | The explorer becomes a drawer at 1024–1279px; Favorites and Recent open by default; search stays the primary entry. |
| Google demo login | [Spec](../../docs/superpowers/specs/2026-10-25-google-login-design.md) | [Plan](../../docs/superpowers/plans/2026-10-25-google-login.md) | An additive Google provider for the public demo. |
| Vercel + Layerbase deployment | [Spec](../../docs/superpowers/specs/2026-10-24-vercel-layerbase-deployment-design.md) | [Plan](../../docs/superpowers/plans/2026-10-24-vercel-layerbase-deployment.md) | Single-operator deployment with a site password, build-time migrations and the link index repair after them ([amendment](../../docs/superpowers/specs/2026-12-09-deploy-link-reindex-design.md)). |
| Source rename | [Spec](../../docs/superpowers/specs/2026-10-26-source-rename-design.md) | [Plan](../../docs/superpowers/plans/2026-10-26-source-rename.md) | A source's display label can change without changing its folder identity. |
| Inbox split view | [Spec](../../docs/superpowers/specs/2026-10-29-inbox-split-view-design.md) | — | A list and the selected discussion beside it at 75rem; narrower windows keep the list. |
| Users account | [Spec](../../docs/superpowers/specs/2026-10-29-users-account-design.md) | [Plan](../../docs/superpowers/plans/2026-10-29-users-account.md) | Company SSO account and optional English name stored for future mention autocomplete. |

## GitHub profile

Use an authenticated GitHub CLI account with repository administration write access. Run `bash scripts/github-profile.sh` to preview the English description and 19 discovery topics. Run `bash scripts/github-profile.sh --apply` to apply them and enable private vulnerability reporting and Discussions on `mike840609/knowledge-hub`. The script stops before replacing unknown topics and preserves the existing website and Wiki settings.

After enabling Discussions, check the [categories](https://github.com/mike840609/knowledge-hub/discussions). Keep Announcements, Ideas, Q&A and Show and tell, and add AI Agent Workflows and Self-hosting. Use the Q&A format for Self-hosting so authors can mark answers.

For link cards, download [social-preview.png](../images/social-preview.png) and upload it in [Settings → General → Social preview](https://github.com/mike840609/knowledge-hub/settings). The README screenshots and the GitHub link card are separate assets.
