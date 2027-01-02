# Stored images: sizes, library, clean-up, space and export

Uploaded images ([note images](2026-12-30-note-images-design.md)) are kept as one WebP each, up to 2560 px wide, and nothing looks after them once they are stored. This adds five things, all on the existing MariaDB tables:

1. A page loads a size that fits. The original loads only when it is enlarged.
2. **Image library** offers a person their own earlier uploads again.
3. Images nobody uses can be deleted, after a preview and a confirmation.
4. One page says what the images take up, and which documents take the most.
5. A download can hold the images, with addresses that work offline.

Markdown does not change. It holds `/api/assets/<uuid>` and nothing else: no width, token or variant.

## 1. Sizes

### What is kept

| Width | For | Photos | Screenshots |
|---|---|---|---|
| 320 | Library and storage thumbnails, a 25% image at 1x | 9 KB | 4 KB |
| 1080 | The 812 px column at 1x and 1.25x, half the column at 2x, most phones at 3x | 49 KB | 14 KB |
| 1680 | The column at 1.5x and 2x | 101 KB | 31 KB |
| original | The viewer, Open original, the browser's own image menu | 338 KB | 42 KB |

The bytes are averages over 16 photographs and 24 screenshots of this product put through the upload pipeline. Together the copies add 42% to photographs (140 KB each) and 38% to screenshots (16 KB each), and about 0.3 s to the upload of a photograph. Without the 1080 copy they would add about a third less, and 1x screens and phones would load twice the bytes. Chromium takes the first candidate that is dense enough, so the largest copy has to reach 812 × 2 = 1624 px. At 1600 a 2x screen would load the original.

Copies are WebP at quality 80, made from the stored image when it is uploaded. Their width is exactly the named width, which is what a `w` descriptor promises. A copy is kept only if the original is wider and the copy is at most half its bytes. A limit of 75% was tried first: an original only a little wider than a copy, a screenshot above all, then took almost twice its space (63% more for the screenshots) to save a reader 5 KB.

`knowledge_asset_copies` holds them and cascades from the asset. Anything that copies an upload (Save a copy, the library) copies them too.

### Asking for one

The three image routes take `w=320`, `w=1080` or `w=1680`. Anything else (another number, two values, another spelling) and a size that was not kept answer the original. The permission check, the 404s and the headers are those of the original, a request still never counts as a view, and no request makes the server resize.

### Drawing one

A page reads the real width and height of the images its revision refers to, and which copies exist, in one query through `knowledge_revision_assets`, and only when its Markdown mentions an upload. The reader and shared pages then write `srcset`, `sizes`, `width` and `height`. An image without that information (an address in another form, an external path, a preview) is drawn as before.

- `width` and `height` are the original's. Without them `sizes` would stretch a 600 px image to the column, which a test holds. They also reserve the space before the image arrives. They describe the image without its 1 px border, which therefore stands outside them: counted in, it drew a 600 px image at 598 px and blurred it.
- `sizes` is `auto` followed by a list. With `loading="lazy"`, Chromium measures the box the image really gets, which covers tables, a side pane and Full width. Browsers without `auto` skip that word and use the list: 812 px, or the viewport less its padding, times the image's own width setting. An image set to 50% therefore loads the size for half a column.
- The list describes the standard column, so in a browser without `auto` an image on a Full width page can be softer than it could be. It is never drawn at the wrong size.
- `src` stays the original. The viewer, Open original, selection copy and paste read it.
- Right-click or a long press drops `srcset` from that image first, so that the browser's **Copy image address**, **Save image as** and **Open image in new tab** act on the original as they did. Safari on a phone sends no such event, so its menu acts on the size on screen.

A sized address can therefore still be copied, or dragged. Pasting one into the rendered editor or the Markdown field stores the canonical address. In the rendered editor code is left as it was written; the Markdown field does not know code from text, so there the whole paste loses the size.

### Not sized

- The editor loads originals. Its size and alignment controls read the image's natural width, which `srcset` changes. A person's own unlocked page opens in the editor, so what is drawn while it loads is drawn with the original too, or the page would load both.
- Quick previews and the Inbox. A side peek is the document page in a narrow pane, and is sized.

### Older images

`npm run db:make-image-copies` makes the copies of images uploaded before this. It takes one image at a time, each in a transaction of its own, so it can be stopped and run again. `--dry-run` only counts. Until it has run, those images load the original.

## 2. Image library

**Image library** is beside **Insert image** in the document menu of the composer and the inline editor. It opens a dialog with the caller's own uploads in that workspace, newest first, 24 at a time, as 320 px thumbnails. Choose one or several, and Insert puts them in the order they were chosen, at the place the cursor had, in the rendered editor or in Markdown.

- Only the caller's own uploads, and only for someone who may write in that workspace. The list, the thumbnails and the insertion each check it. An id proves nothing.
- The same image uploaded to two Sources is listed once.
- An image in another Source cannot be attached to this document. Insert asks the server first: under the usual Source → Workspace → Document locks it copies the image into the destination's Source, or finds the identical one already there, and answers the canonical address. All of the chosen images are answered, or none, and at most 50 at once.
- **Alt text.** A reused image takes the description it has in the newest saved revision that refers to it, up to 200 characters, without those that could end the alt text early. One that no saved revision refers to, or that is written as a reference (`![text][name]`), gets "Image", as an upload without a usable file name does. The same text is its label in the dialog. File names are not kept, and the editor's Edit alt text changes it afterwards.
- The grid is one Tab stop: arrow keys, Home and End go through the images and Space chooses. A chosen image shows its number in the order. After Insert the focus is in the text behind the images. Every other way out returns it to the menu button and changes nothing.
- `useImageUpload` gives `prepareInsertion()`, which takes the place before the dialog takes the focus. Called with no images, it lets the place go. If the place is gone by the time of Insert (the document was replaced meanwhile), the page says so where it does for an upload.

## 3. Unused images

Deleting is for good, so every doubt keeps the image.

### Who and when

Only the owner of a My Space, only images that person uploaded there, in archived Sources too. Nothing is deleted on a schedule or as a side effect. The person asks for the search, sees the images with their number and size, chooses which to delete ("Select all" is there, but nothing is chosen in advance), and confirms. The list does not lead to the full image: opening it would count as a use and keep it for another month.

### What keeps an image

1. **It was used in the last 30 days.** `knowledge_assets.last_used_at` is set when the image is uploaded or uploaded again, reused or copied, when a save records it for a revision, and when `/api/assets/:id` shows it. It is written at most twice a day per image, and the limit is 31 days, so never less than 30. Showing an image never waits for the mark and does not fail without it. Thumbnails in the library and on the storage page do not count, and shared pages need not: what they show is referred to by a current revision. Existing uploads start at the migration.

   An image taken out of a document needs no mark of its own. Its last save with the image set one, and as long as a revision of that save is kept, the reference protects it too. A revision that is thinned out of the history had been replaced within about two minutes of being saved.
2. **A kept revision refers to it**, in `knowledge_revision_assets`. The foreign key refuses the deletion as well.
3. **Its id stands anywhere in kept text**, in any case and any form of address, for any document, workspace or person:

| Place | Holds |
|---|---|
| `knowledge_revisions.markdown`, `metadata` | Every kept revision of every document: history, archived, duplicates, synced folders, Agent Documents. A plain link and a synced file record no reference, so only this finds them. |
| `personal_items.payload` | Drafts kept on the server |
| `source_import_snapshot_entries.raw_markdown`, `markdown`, `metadata` | Folder previews waiting for Apply |
| `task_result_revisions.artifact_json` | Task results |
| `document_review_comments.body`, `document_review_threads.anchor_json` | Comments and the passages they quote |
| `feedback_reports.description` | Feedback reports |

4. **This browser mentions it.** The page sends every id it finds in its own `localStorage` and `sessionStorage`: drafts, recovery copies, comment drafts and note templates.

The remaining columns long enough to hold an id are not searched. They hold names, paths, hashes, messages and counts, or are derived from a column above (`knowledge_document_links`, `task_result_search`). `tests/integration/image-cleanup.test.ts` lists them with the reason and fails when a migration adds a column that is in neither list.

### How

**Searching the text.** One pass through each place, in the order of its primary key, with one pattern that holds all of the ids. The pattern spells out what the ids share only once: uploads of one time begin alike, and a 3 MB text full of such addresses took 9 s with a plain list of 500 ids and 0.06 s like this. That matters for the time limit too, which MariaDB checks between two texts and not within one. Each statement stops at the first text that holds one; the next starts at the same text without that id, because a text can hold several. A text MariaDB cannot search counts as holding all of them. 274 MB took 0.2 to 0.45 s with the pages in memory, up to 1.9 s without.

**The preview** takes the 200 images unused the longest, applies rules 1, 2 and 4 and then searches the text. If that keeps all of them it goes on with the next 200, so that old images somebody still links to do not hide the ones behind them. It answers how many were kept because they may still be in use. It does not say which text holds an id: that may be another person's.

**Deleting** takes at most 100 of the shown images per request, in one transaction:

1. Lock the Sources the images are in, then the person's drafts in this Workspace, then the Workspace exclusively, then the images.
2. Check rules 1 to 4 again, each in a statement that starts after the locks are held.
3. Delete what is still unused. The bytes and smaller copies go with the image, and the foreign key of a saved reference would refuse the whole statement. One audit event, `IMAGES_DELETED`, keeps the ids and the size, because no other content can be deleted for good.

Every save, upload and folder Apply in that Workspace takes its Source and then the Workspace, so either its reference is there when the check runs, or it waits and finds the image gone. Drafts come before the Workspace because a new draft holds its own row while it waits for the Workspace's; the other way round the two would wait for each other.

The search has a time limit: 20 s in the preview, 10 s under the locks, when saves in that Workspace wait. If it runs out, or anything else fails, nothing is deleted and the page says so. More than 100 chosen images go in several requests, each of them whole or not at all; if a later one fails, the page says how many were deleted. Without an answer it cannot know, says that, and lets the person search again.

### What it cannot see

- A draft kept only in another browser or another tab, and an editor left open for over a month whose Undo would bring the image back. The 30 days are for these. Every editor and page that shows an image counts as a use on the day it loads it.
- Text that is being written in the same second where the deletion holds no lock: another Workspace, a folder preview, a comment, a task result. An image unused for a month would have to be mentioned there in that second.
- A plain link that spells the id with character references or percent signs. An image written that way is found by its reference.
- Markdown outside the Hub: a download, a file an agent holds.

## 4. Image storage

**Insights › Image storage** (`/profile/images`) holds both the numbers and the clean-up. Insights is where My Space is counted, and its Images section leads there, so the sidebar and the palette get no new destination.

- **Images** and **space used**: the person's uploads in My Space, one per stored file. Smaller copies are included in the space and named beside it.
- **Documents that use the most**: the ten documents whose current version shows the most bytes, each linked, archived ones marked. Older versions are not counted, an image used in two documents counts in both, and the heading says "current version".
- **Could be freed**: "up to" the images that rules 1 and 2 leave, because searching the text waits for the review.
- **Unused images**: the clean-up of §3, when there is something it could free.

Two queries besides the access check, each limited to the person's uploads; the Insights section needs only the first. Files of synced folders are not stored in the Hub and are not counted.

## 5. Downloads with images

- **The My Space export** now holds `images/<id>.webp`, once per image, and each document's image addresses become relative (`../../images/<id>.webp`). They only go up and into `images`, so no folder name, in any script, is part of an address.
- **A document** keeps **Download Markdown** as one `.md`. Where the page shows an uploaded image, its menu and the palette also have **Download with images**, a ZIP of the document, its images and a manifest. The header judges by the text being written, so the choice appears with the first image, and like the other download it waits until the page is saved. A tree row does not know what a document shows and offers only the `.md`. The address is the same with `?images=1`, and a document without uploaded images answers the `.md`.
- Only the destination of a real image, or of a definition an image uses, is rewritten (a link that shares that definition then opens the same file). Code, look-alikes, links, alt text, titles and layout comments stay.
- The document is read under today's check, and each image under the one of `/api/assets/:id`. An uploaded image that cannot be read, or whose address is not the one the Hub writes, keeps its address, and the manifest lists it under the document as `imagesNotIncluded`. Images from other places keep theirs as well; the manifest's note says so without listing them, which would mean parsing every synced document.
- File names are those the export has had: the title without the characters Windows or macOS refuse, and the document's id, which also keeps names like `CON` apart from Windows' devices. A title is cut at a whole character.
- `manifest.json` (format 2) lists the documents, the images with their size, and what was left out.

The archive is streamed. Document text is read first, within today's limits (64 MiB, 9,999 documents), and which images can be read is settled in one short transaction. Then the images follow one at a time, each judged again and read in a short transaction of its own when the one before has been handed over. So neither the images nor a connection is held, and no mark of use is written. The classic ZIP limits are constants: 65,534 files and 4 GiB. The total is known from metadata and refused before the first byte. If a read fails halfway the connection is broken off without the central directory, so neither the browser nor an unzip tool takes the file for complete. Next.js removes a `Content-Length` a route sets, so a browser shows what has arrived but not how much is to come.

Shared pages still download Markdown only, made in the reader's browser from what the page shows, and their button says so.

## Storage

Migration 043:

- `knowledge_asset_copies` (`asset_id`, `width`, `height`, `size_bytes`, `data`), keyed by asset and width, cascading from the asset.
- `knowledge_assets.last_used_at`, never empty, by default the time the row is written. Existing uploads get the time of the migration, and so do those the previous release stores while the two run side by side.
- An index on `knowledge_assets (uploaded_by, created_at, id)` for the library's pages.

Assets without `uploaded_by` belong to folder sync. No query here reads, counts or deletes them.

## What this changes elsewhere

- [Note images](2026-12-30-note-images-design.md) said bytes are kept when text changes and that downloads hold no images. Both are amended there.
- `CLAUDE.md` says there is no hard delete. Unused uploads are the one named exception.

## Verification

Unit: the width parameter, the image attributes with and without information, pasted addresses, the library and clean-up dialogs, the ZIP writer and the rewriting of addresses. Integration: copies through upload, Save a copy and the script, the three routes, the library's scope and copying, each rule that keeps an image, the schema lists, and a save and a deletion racing in both orders. Browser: the size a page loads at 1x, 2x and on a phone, narrow images, the library in both modes and by keyboard, the clean-up, and a real export unpacked and checked file by file.
