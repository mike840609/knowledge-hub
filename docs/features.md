# Features

[English](features.md) · [繁體中文](features.zh-TW.md) · [Knowledge Hub](../README.md) / [Documentation](README.md)

| Source | How it fits into a research project |
| --- | --- |
| [**Knowledge**](../public/sample-wiki/tour/editor.png) | Capture interview findings in **Notes** using the block editor or Markdown source. |
| [**Agent**](../public/sample-wiki/tour/agent.png) | Run `$hub-push` in Codex or `/hub-push` in Claude Code or OpenCode to send a design proposal to **Agent Documents**. |
| [**Sync Folder**](../public/sample-wiki/tour/folder.png) | Import a Markdown handbook into **Synced folders**. Edit the original files, then select the folder again to preview and apply updates. |

## Feature reference

| Feature | What it provides |
| --- | --- |
| **Personal workspace** | My Space, Home, Inbox, personal notes, drafts, favorites, and recently read documents. Reading history stays on the device. On desktop the getting started guide places illustrations beside the steps in short windows and uses a checklist when the sidebar or a preview narrows Home. |
| **Inbox** | Follow unread activity and open a filtered bookmark. Use ↑ and ↓ to move between discussions. When there is room beside the list, moving to a discussion opens it and marks it read. You can reply, resolve or hide it there |
| **Markdown editing** | Rendered editing and Markdown source modes, slash insertions, tables, toggles, callouts, code blocks, an outline, and keyboard shortcuts |
| **Drafts and revisions** | Account-backed autosave, local recovery on failure, immutable revision history, comparison and restore, and stale-editor conflict checks |
| **Import and sync** | Import a Markdown folder through Preview → Apply; select the folder again to review later changes; exclude paths, inspect source health, and rename a source |
| **Organization** | Document and folder trees, move, rename, archive, and restore; source-managed content is read-only in the Hub |
| **Search and retrieval** | Filter by source, path and date. Relevance puts exact titles first and favors whole words such as API over matches inside words such as Capital. Multi-word excerpts favor the complete phrase. Use `⌘K` / `Ctrl+K` for quick search and recent documents. On desktop, press `Alt+Enter` on an active result or Home document to read it beside the list, then `Esc` to return. Cancelling a candidate with `Esc` while typing keeps the preview and sidebar filter open. Save a search with its filters, rename it or use **Undo** after deleting it |
| **Knowledge links** | `[[wikilinks]]`, relative `.md` links, backlinks, and workspace and local graphs; picking one of two same-title pages links the page you picked |
| **Discussions** | Owner discussions beside the passage, comments on shared pages, replies, resolve and hide, unread notifications, and followed discussions |
| **Sharing** | Anonymous read-only My Space document links with expiry and revocation; permanent links named for chosen signed-in people; recipient-owned saved shares; owner moderation |
| **Export** | Download a document as Markdown, or as a ZIP with its images. Export My Space as a ZIP with the directory structure, the images and a stable ID/path manifest. With JavaScript off, a document address offers the latest Markdown, even on a revision link. |
| **Agent context** | Copy for Agent includes discussions. From **Find documents**, use ↓ to reach the list, Space to select a document and `Alt+Enter` to preview it. **View selected** skips to your choices even when filtered out. Review the Markdown before copying it. Workspace-scoped read/context APIs follow the application's access rules |

With system high contrast enabled, checkmarks show which items are selected. A solid outline follows keyboard focus. A dashed outline marks the document open beside the list.

### Context menus

Right-click a [search result](images/2027-01-01-contextual-actions/search-after.png), an article in **Insights**, a backlink or a document in **Graph**. You can preview it, open it in a new tab, copy its private link or change its favorite status. Archived results offer only the new tab and copy actions. You can also use **⋯** or focus the item and press `Shift+F10`. Press `Esc` to close the menu.

- In the editor, right-click a block handle or a table row or column handle. A handle inside a selection of blocks acts on the whole selection.
- Right-click a source row, the status of a link in **My shares**, or the author or time of a comment or reply. The available actions depend on your permissions and the item's current state.
- The browser menu stays available on body text, inline links, images and text fields.

### Images in editable notes

Drag an image into the editor. A line shows where the image will go. Release it to upload and insert it there. You can also place the cursor in a paragraph and paste a screenshot or choose **Insert image** from **⋯ (Document actions)**. In focus mode, use the image button on the toolbar.

On a phone or tablet, **Take photo** in the same menu opens the camera, and the formatting bar above the keyboard has an **Insert image** button.

Until an image is in, a card holds its place with a small preview, its progress and **Cancel**. You can keep writing or add more images meanwhile. If one fails, the others carry on. Its card stays with the reason, **Remove** and, where it can help, **Retry**, and does not hold up saving. The cards are not part of your note. In Markdown mode they are in a list above the text.

Hover over an image or tap it. Drag either [side handle](images/2027-01-01-image-layout/grips-en.png) to resize it and keep its proportions. Release to save, press Esc to cancel a drag, or use Ctrl+Z (⌘Z on Mac) to undo.

Open [**⋯ (Image actions) → Size and alignment**](images/2027-01-01-image-layout/panel-en.png) to preview a width from 25% to 100% of the available space. Use the slider or a preset and choose **Left**, **Center** or **Right**, then **Apply**. **Auto** restores the image's natural width up to the column width and keeps its alignment. Keyboard users can select the image and press Tab, then Enter, to open its menu.

The same menu lets you replace the image, edit its alt text or remove it from the note. Each change affects only that occurrence. Resizing keeps the original file and URL. In Markdown, keep the layout comment next to its image, as in `![Plan](/api/assets/<id>)<!-- kh-image width=50% align=center -->`.

To put images side by side, choose **Put beside previous image** or **Put beside next image** in the same menu. Up to three images that follow one another share a row. **Move left**, **Move right** and **Take out of row** change it, one undo each. The columns are equal and nothing is cropped. In a narrow column or on a phone, the images stand below one another. A width and alignment you set earlier wait until the image is on its own again. In Markdown, a row is one paragraph of images that ends with `<!-- kh-image-row -->`.

On a phone, **⋯ (Image actions)** opens from the bottom of the screen with the same actions. Swipe it down or tap outside it to close it.

Use still PNG, JPEG, WebP or HEIC images of up to 50 MiB and 120 megapixels each. Your browser makes an image over 4 MiB or 24 megapixels smaller and converts HEIC photos before it sends them. The copy it sends holds no metadata, such as where a photo was taken. The server corrects orientation, reduces the longer edge to 2,560 pixels if needed, removes metadata and stores a WebP in MariaDB. No object storage account is required.

In Markdown, edit the description in `![Diagram](/api/assets/<id>)`. Only you can read an unpublished upload. A share displays images referenced in the selected document's current revision. The same audience, expiry and revocation rules apply to each image request.

Click an image on a shared page, in a synced document, in an earlier version or in the side preview to enlarge it. The Left and Right keys, or **Previous** and **Next**, show the other images of that document, and a count such as 2 of 7 says where you are. Zoom with the buttons, a double-click or Ctrl and the wheel, and drag to move. On a touch screen, pinch to zoom, drag with one finger, double-tap to look closer and swipe left or right for another image. Escape takes you back to the image you looked at last.

Choose **Image library** from **⋯ (Document actions)** to use images you uploaded earlier. Pick one or more, and they go in at the cursor in the order you picked them.

For a ZIP of a document and its images, choose **Download with images** from the same menu. The My Space export holds the images too. Both point to the images with relative paths, so they open without this Hub. **Download Markdown** keeps the links, which need access to this Hub.

**Insights → Image storage** shows how many images you uploaded, the space they use and the documents that use the most. **Find unused images** lists those nobody has used for a month and no document, earlier version, draft or comment mentions. Look through them and choose which to delete. Deleting cannot be undone.

A page you only read loads each image at a size that fits, and the original when you open the image. The editor always loads originals. Images uploaded before migration 043 get their smaller sizes when the operator [runs a script once](operations/self-hosting.md#make-smaller-copies-of-older-images).

Back up the image tables with the database. Taking an image out of a note does not free its space.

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
Private URLs resolve using the signed-in owner’s My Space.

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

- Folder Sync keeps references to local images and attachments. To upload an image, use **Insert image** in a Hub-managed note.
- The My Space ZIP includes the latest saved versions of archived documents and the images uploaded to them, but excludes drafts, revision history, and the files of synced folders. The limits are 64 MiB of text, 9,999 documents, and 4 GB for the ZIP.
- Documents use archive and restore for their lifecycle; there is no general end-user permanent deletion. Unused images are the one exception.
- Search is keyword-based. An MCP server, semantic/hybrid retrieval, and advanced agent memory are future directions, not shipped features.
- Each account has one My Space. Sharing a link grants access only to its target.
- Discussion writes are separately gated by `KM_REVIEW_WRITES_ENABLED`. Existing discussion reads and owner moderation remain available when writes are off.
- Hiding a discussion does not physically erase stored data.

---

[← Getting started](getting-started.md) · [Documentation](README.md) · [Configuration →](configuration.md)
