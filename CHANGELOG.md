# Changelog

## Unreleased

- Insert photos as your camera made them. An image over 4 MiB or 24 megapixels is made smaller in your browser before it is uploaded, up to 50 MiB and 120 megapixels. It keeps its transparency and the right way up, and where it was taken is not sent.
- iPhone photos (HEIC) can be chosen, pasted or dropped into a note. A browser that cannot read them loads a converter the first time you pick one.
- Each image on its way has a card in its place with a small preview, its progress and **Cancel**. You can keep writing and add more meanwhile. If one fails, the others carry on, and its card stays with the reason and **Retry**. A failed image does not hold up saving.
- On a phone or tablet, **Take photo** is beside **Insert image**, and the formatting bar above the keyboard has an **Insert image** button.
- Home, Inbox, Shares, Updates and the unread badge read the database a fixed number of times, however many discussions, mentions and shares you have.
- Most pages start with about a fifth less script, and the Inbox with over a third less. On desktop, pausing over a link prepares its document in every list and in the text of a document.
- A document opened from a list or a link appears as soon as it is here, where its loading screen used to stay for a third of a second. The side preview, the share dialog and the small graph under Links no longer wait like that the first time you open them.
- Put two or three images side by side from an image's **⋯** menu. Nothing is cropped, and on a phone or in a narrow column they stand below one another.
- Enlarge an image and go through the document's other images with the arrow keys, **Previous** and **Next**, or a swipe. Pinch, drag and double-tap to look closer, or double-click, drag and Ctrl + wheel with a mouse.
- On a phone, an image's **⋯** menu opens from the bottom of the screen.
- Long documents stay quick to write in. At 60,000 characters, Enter, a letter in a heading or deleting a block took a quarter to half a second and now takes about a tenth or less. Code blocks and diagrams below a deleted block are no longer drawn again.
- Saving a long document takes about 40% less work on the server. A version you are still writing is marked as read once it has stood for ten seconds.
- Syncing a folder writes its changes together instead of note by note. With the database on another machine, a sync that changes every one of 1,000 notes takes about 3 seconds instead of 44, and renaming the folder above them half a second instead of 38.
- The server goes on answering everybody else while a large folder is imported, a large graph opens or a whole space is exported.
- With company sign-in, importing a folder no longer holds up your other requests. The stored `last_seen_at` is now accurate to ten minutes.
- A self-hosted server compresses its large JSON answers, such as the document tree.
- A page you read loads each image at a size that fits, and the original when you open the image. On a phone a photo takes about a sixth of the data it did. The editor still loads originals. This needs migration `043`. Images uploaded earlier get their smaller sizes from `make db-image-copies`, or `make image-copies` on a self-hosted server.
- **Image library**, in a document's ⋯ menu, inserts images you uploaded earlier.
- **Insights → Image storage** shows how many images you uploaded, the space they use and the documents that use the most. It also finds images nobody has used for a month and no document, version, draft or comment mentions, for you to look through and delete.
- The My Space ZIP holds the images of your documents, and **Download with images** gives the same for one document. Their Markdown points to the files beside it, so both open without the Hub.
- Install the six Knowledge Hub skills in Codex with `knowledge-hub install-agent --codex`. The Agents page shows their `$` commands. Migration 041 adds Codex to task export and filtering.
- Read 2–20 selected documents in one request with `knowledge-hub read --batch`. The bundle follows your order and excludes discussions.
- Add `--json` to `search`, `read`, `feedback`, `doc list` or `status` for machine-readable results, including empty lists.
- Search ranks whole words in titles above embedded matches and shows more relevant multi-word excerpts. Agent task searches rank before the 20-result cutoff. The Tasks page keeps completion order and loads summaries only for the visible page and its lookahead.
- In Firefox, the first click in a long document now keeps the caret in the clicked paragraph when selection updates arrive late.
- Home keeps Search, Create document and Recent in reach. On desktop the getting started guide moves illustrations beside the text in shorter windows and switches to a checklist in narrow panes.
- Long documents open faster and send less data to the browser. On desktop, Home, Search and Copy for Agent prepare a document when you pause over its link or focus it with the keyboard.
- Home and Copy for Agent load document paths with the list. Empty Search and Shares pages check for one document. Inbox discussions open without loading the workspace’s backlinks.
- On desktop, use **Alt+Enter** on a document in Home, Search or Copy for Agent to read it beside the list. The list adapts to its remaining width. Escape closes the preview and returns to the document row.
- Cancelling an input method candidate with Escape keeps the current preview, sidebar filter and comment open.
- Inbox opens on the bookmarked filter. A failed filter change offers **Retry** without showing stale results. In a wide window, the empty pane explains what to do next. Inbox, Shares and Agents keep their tabs in view at small widths.
- Search labels archived results and offers a return to page one with filters intact when a page no longer exists. Saved searches load on demand, support keyboard navigation and offer **Undo** after deletion.
- In Copy for Agent, use the arrow keys and Space to select documents. **View selected** skips to the selection and **Prepare context** brings the Markdown preview and copy button into view.
- High contrast mode distinguishes keyboard focus, the current tab and the document open beside a list. Checkmarks, disclosure arrows and external link icons stay visible in the editor.
- Large notes are less likely to switch to Markdown while the rendered editor loads.
- With JavaScript off, a document page explains how to open it and offers a download of the latest Markdown.
- Renaming a document offers to update the `[[links]]` to it in your other documents. Each one gets a version named "Links updated"; locked and synced documents are listed and left as they are.
- "Untitled" is a placeholder in the title field, and a title you typed is kept when the text opens with a heading.
- New documents go into the folder they were asked for in any Hub source, and Notes can be renamed. This needs migration `040`; replace running servers when you migrate.
- Archive an empty document from its page. Home lists every empty document, and untitled ones show their first words.
- Updates is a tab of Sources, and Copy for Agent a tab of Agents. `/knowledge` opens Home. Shares → Shared with me lists shares that name you beside the links you saved, under one search.
- API writes that a browser sends for another site are refused with `403 CROSS_SITE_REQUEST`. Behind a proxy that does not pass the original host on, set `KM_PUBLIC_ORIGIN`.
- A page that takes long to open shows a line along the top of the window.
- A document with comments stands still while it opens, and an open comments panel steps aside for a side peek instead of covering it.
- Drag the edge of the sidebar to make it wider. Document names use its whole width, and Tab stops at one row of the document tree instead of every row.
- **Open in Knowledge Hub** keeps you on the shared document when you have no access to the original.
- An archived document opens at its own address, with **Restore** above its title.
- The first paragraph of a callout takes comments in the editor.
- Tables keep words whole, and a diagram wider than the page can be enlarged and scrolled with the keyboard.
- On a phone, fields no longer make the page zoom, a document's name has more room, and the Menu button shows when the Inbox has something unread.
- Resolving a comment offers **Undo**.
- A sync result lists the files that changed first. Unchanged files with warnings are one line, with a link to their list.
- **Mark all read** on Updates clears every folder at once. A folder's first import no longer counts as unread, on Updates or Insights, and each sync can be folded.
- In Shares, "new" stands on the link the comments came through.
- Search results say how many there are and which page you are on, their excerpts leave out callout markers, tags and diagram source, and the Search page opens with the cursor in its field.
- When the Hub is down, a shared page says it is temporarily unavailable instead of calling the link expired.
- The import preview lists only the counts there are, and mentions blockers only when there are some.
- A page that is not found offers Home and Search, and an unknown source answers 404.
- **Add a machine** puts the cursor in its field, and has **Cancel**; Escape closes it too.
- While a save waits for the connection, the editor shows one message and the download of your text.
- A synced source's main button has words: **Update from folder**, or **Check for changes** once this browser remembers the folder.
- In Copy for Agent, the copy button is the main one as soon as the context is ready.
- **Report a problem** no longer starts at the category Sync, and says what is missing when you send.
- The task filters apply by themselves, and their dates name your time zone from the start.
- An empty source's page shows the source's name, and an empty Notes offers **Create document**.
- A document you rename has its new title in the sidebar and on Home at once, also when you leave it before the save has ended.

## [0.1.1](https://github.com/mike840609/knowledge-hub/releases/tag/v0.1.1) — 2026-12-16

### Editing and navigation

- Keep the reading column steady during loading and the handoff to the editor. Document menus put destructive actions last.
- Reduce repeated outline and comment work on long notes. Long articles share one paragraph comment button with keyboard navigation.
- Load optional tools on demand and reuse short-lived workspace data. Reopening an unchanged note can reuse its validated editor document.
- On desktop, warm note routes after sustained hover or focus. Keep automatic loading in the mobile drawer.

### Getting started and contributing

- Explore the [public tour](https://knowledge-hub-pied.vercel.app/sample-wiki/tour.html), bilingual setup guides and illustrated agent review workflow.
- Find starter issues through the [community guide](https://github.com/mike840609/knowledge-hub/issues/488). CI now uses the documented Node.js version and checks dependency changes and source code.

### Upgrade from v0.1.0

No database migration, new environment variable or breaking API change is required. Back up existing data, check out the tag, install dependencies, rebuild and restart the server using the [deployment guide](https://github.com/mike840609/knowledge-hub/blob/v0.1.1/docs/deployment.md). Local demo identity remains for development.

## [0.1.0](https://github.com/mike840609/knowledge-hub/releases/tag/v0.1.0) — 2026-12-14

Knowledge Hub's first public release brings a Markdown editor, linked notes and a review workflow for people and AI agents into a self-hosted workspace.

### Highlights

- Write in blocks or Markdown source. Use slash commands, tables, toggles, focus mode and typewriter scrolling.
- Connect notes with wikilinks and backlinks. Explore a graph or search by keyword, path and date.
- Preview changes before importing a Markdown folder. Export a note or download a ZIP of My Space.
- Recover drafts, compare revisions and resolve conflicting edits. Share read-only links and optionally enable passage comments.
- Use Claude Code or OpenCode to find notes, save task results and revise proposals in response to reviewer feedback. Document writes are limited to Agent Documents.

### Get started

Follow the [quick start](https://github.com/mike840609/knowledge-hub/blob/v0.1.0/README.md#quick-start) with Node.js 24 and Docker Compose. To run this exact version, check out `v0.1.0` after cloning. Try **Import folder → Try with a sample wiki** for sample content in English or Traditional Chinese.

Read the [deployment guide](https://github.com/mike840609/knowledge-hub/blob/v0.1.0/README.md#deployment) before exposing a server. Local demo identity is for development. Configure production identity, database credentials and backups.

### Known limitations

This initial version is under active development. Folder imports require a manual refresh and imported notes are read-only. Search uses keywords. ZIP exports omit attachment bytes, drafts and revision history. Team workspaces and new review comments require explicit configuration. See the [full limitations](https://github.com/mike840609/knowledge-hub/blob/v0.1.0/README.md#current-limitations-and-future-direction).
