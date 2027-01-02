# Image storage implementation plan

**Goal** Implement [image sizes, library, clean-up, space and export](../specs/2027-01-01-image-storage-design.md).

**Approach** One migration, new services beside `NoteImageService` in `sources`, new ports in `sources` and `knowledge`, adapters in `src/infrastructure`, routes through the composition root. New UI in new files. The shared editor and reader files get one line or one prop each, because other branches change them at the same time.

## 1. Sizes

- [x] Migration 043 and its migration test. `AssetStorage.get(id, width?)` and `putCopies`.
- [x] `src/server/image-copies.ts` makes the copies from stored bytes. Upload and the script share it. Copy them in `copyOwnedUploads`.
- [x] `w` on the three routes: every refused spelling answers the original, permissions and headers unchanged.
- [x] `scripts/db/make-image-copies.ts` with `--dry-run`, interrupted and repeated runs.
- [x] Dimensions of a revision's images with the document, in the read-only page and in shared views.
- [x] `srcset`, `sizes`, `width`, `height` on the inline image. Auto layout, linked images and the viewer's natural width.
- [x] Canonical addresses on paste, in the rendered editor and in Markdown.

## 2. Library

- [x] List, thumbnail and reuse in `ImageLibraryService`, with scope, duplicates across Sources, and copying under the locks.
- [x] `prepareInsertion` in `useImageUpload`.
- [x] The dialog and its menu item in the composer and the inline editor: pages, keyboard, states, phone.

## 3. Clean-up and space

- [x] `last_used_at` on upload, reuse, copy, display and prune.
- [x] Preview and deletion in `ImageStorageService`, one test per rule that keeps an image, the schema lists, and both orders of a save racing a deletion.
- [x] Totals and the largest documents.
- [x] `/profile/images`, its entry in Insights, the review grid, the confirmation, the ids of this browser's drafts.

## 4. Downloads

- [x] A streaming ZIP writer with explicit limits. A failure leaves no central directory.
- [x] One rewriting of image destinations for recovery and export.
- [x] The workspace export and the one-document ZIP, their manifest and the texts beside every download.
- [x] Unpack a real download and check every address.

## 5. Documents and checks

- [x] Features, in-app guide, operations, maintainers, `CLAUDE.md`, design language and change log, in both languages where there are two.
- [x] Full unit suite, type check, lint, build, project check, the image integration and browser tests, screenshots in both themes and at phone width.
- [x] `docs/superpowers/verification/2027-01-01-image-storage.md`.
