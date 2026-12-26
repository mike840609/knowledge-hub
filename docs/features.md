# Features

[English](features.md) · [繁體中文](features.zh-TW.md) · [Knowledge Hub](../README.md) / [Documentation](README.md)

| Source | How it fits into a research project |
| --- | --- |
| [**Knowledge**](../public/sample-wiki/tour/editor.png) | Capture interview findings in **Notes** using the block editor or Markdown source. |
| [**Agent**](../public/sample-wiki/tour/agent.png) | Run `/hub-push` in Claude Code or OpenCode to send a design proposal to **Agent Documents**. |
| [**Sync Folder**](../public/sample-wiki/tour/folder.png) | Import a Markdown handbook into **Synced folders**. Edit the original files, then select the folder again to preview and apply updates. |

## Feature reference

| Feature | What it provides |
| --- | --- |
| **Personal workspace** | My Space, Home, Inbox, personal notes, drafts, favorites, and recently read documents; reading history stays on the device |
| **Inbox** | Unread updates and activity; at wide widths the selected discussion opens beside the list for reply, resolve and hide |
| **Markdown editing** | Rendered editing and Markdown source modes, slash insertions, tables, toggles, callouts, code blocks, an outline, and keyboard shortcuts |
| **Drafts and revisions** | Account-backed autosave, local recovery on failure, immutable revision history, comparison and restore, and stale-editor conflict checks |
| **Import and sync** | Import a Markdown folder through Preview → Apply; select the folder again to review later changes; exclude paths, inspect source health, and rename a source |
| **Organization** | Document and folder trees, move, rename, archive, and restore; source-managed content is read-only in the Hub |
| **Search and retrieval** | Workspace search with source, path and date filters; quick search and recent documents in the `⌘K` / `Ctrl+K` palette; saved searches |
| **Knowledge links** | `[[wikilinks]]`, relative `.md` links, backlinks, and workspace and local graphs; picking one of two same-title pages links the page you picked |
| **Discussions** | Owner discussions beside the passage, comments on shared pages, replies, resolve and hide, unread notifications, and followed discussions |
| **Sharing** | Anonymous read-only My Space document links with expiry and revocation; permanent links named for chosen signed-in people; recipient-owned saved shares; owner moderation |
| **Export** | Individual Markdown downloads and a My Space ZIP with directory structure and a stable ID/path manifest |
| **Agent context** | Copy for Agent and workspace-scoped read/context APIs that follow the application's access rules, including discussions |
| **Team workspaces** *(opt-in)* | Workspace administration, membership, roles and capabilities, external group mapping, and audit records |

### Private and shared addresses

In the default personal setup, Home is `/`, a new note starts at `/new`, and
a note opens at `/d/<code>`. **Copy private link** copies an address for your
own use. Anyone opening it still needs permission to read the note.

To grant access, open **Share link…**, choose an audience, then choose
**Create share link** and **Copy share link**. Anyone with a public
`/s/<code>` link can read until it expires or you revoke it. Treat the
address as private. Named links end in `/open` and check the signed-in reader.
An article selected with `?d=<code>` in a shared folder or source still
allows access to the rest of that share. To share just one article, create a
link on the article itself.

Old bookmarks and UUID share links continue to work. Revoking a link
disables both spellings of that link. Other links keep their own access.
Team-enabled deployments keep workspace IDs in private addresses.

### Page links

Picking a page from the editor's `[[` or `@` list writes `[[Page title]]`. If
another page in the workspace has the same title, including the page you are
writing, the pick writes `[[kh:doc:<document-id>|Page title]]` instead. That
link opens the page you picked, and keeps opening it after a rename or move.
Only Knowledge Hub reads this form; exports and other Markdown tools show it as
written. Links you type by hand keep the usual title rules.

### Content ownership

- **Folder Sync (`SOURCE_MANAGED`)** — the original folder is the source of truth. Edit the original Markdown files, generate a new preview, and apply it. The Hub does not edit synced content directly or watch your local folder in the background.
- **Web Create / individual Upload (`HUB_MANAGED`)** — the Hub manages the content after creation or upload. Edit it in the browser; saving creates a new revision.

A preview is a fixed, staged snapshot. Resolve blocking diagnostics before applying it. If the source version changes, Apply returns a conflict and you must generate a new preview.

### Current limitations and future direction

- Assets store metadata and references only; there is no binary attachment storage yet. Local images and attachments are not guaranteed to open online.
- ZIP exports include the latest saved versions of archived documents, but exclude drafts, revision history, and attachment bytes. The limit is 64 MiB / 9,999 documents.
- Documents use archive and restore for their lifecycle; there is no general end-user permanent deletion.
- Search is keyword-based. An MCP server, semantic/hybrid retrieval, and advanced agent memory are future directions, not shipped features.
- The default rollout opens My Space directly. Team workspaces and the workspace switcher appear when `KM_TEAM_WORKSPACES_ENABLED=true`. Production identity still requires its own configuration.
- Discussion writes are separately gated by `KM_REVIEW_WRITES_ENABLED`. Existing discussion reads and owner moderation remain available when writes are off.
- Hiding a discussion does not physically erase stored data.

---

[← Getting started](getting-started.md) · [Documentation](README.md) · [Configuration →](configuration.md)
