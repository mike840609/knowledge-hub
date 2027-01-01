# Image storage implementation plan

**Goal** Implement [image sizes, library, clean-up, space and export](../specs/2027-01-01-image-storage-design.md).

**Approach** One migration, new services beside `NoteImageService` in `sources`, new ports in `sources` and `knowledge`, adapters in `src/infrastructure`, routes through the composition root. New UI in new files. The shared editor and reader files get one line or one prop each, because other branches change them at the same time.

## 1. Sizes

- [ ] Migration 043 and its migration test. `AssetStorage.get(id, width?)` and `putCopies`.
- [ ] `src/server/image-copies.ts` makes the copies from stored bytes. Upload and the script share it. Copy them in `copyOwnedUploads`.
- [ ] `w` on the three routes: every refused spelling answers the original, permissions and headers unchanged.
- [ ] `scripts/db/make-image-copies.ts` with `--dry-run`, interrupted and repeated runs.
- [ ] Dimensions of a revision's images with the document, in the read-only page and in shared views.
- [ ] `srcset`, `sizes`, `width`, `height` on the inline image. Auto layout, linked images and the viewer's natural width.
- [ ] Canonical addresses on paste, in the rendered editor and in Markdown.

## 2. Library

- [ ] List, thumbnail and reuse in `ImageLibraryService`, with scope, duplicates across Sources, and copying under the locks.
- [ ] `prepareInsertion` in `useImageUpload`.
- [ ] The dialog and its menu item in the composer and the inline editor: pages, keyboard, states, phone.

## 3. Clean-up and space

- [ ] `last_used_at` on upload, reuse, copy, display and prune.
- [ ] Preview and deletion in `ImageStorageService`, one test per rule that keeps an image, the schema lists, and both orders of a save racing a deletion.
- [ ] Totals and the largest documents.
- [ ] `/profile/images`, its entry in Insights, the review grid, the confirmation, the ids of this browser's drafts.

## 4. Downloads

- [ ] A streaming ZIP writer with explicit limits. A failure leaves no central directory.
- [ ] One rewriting of image destinations for recovery and export.
- [ ] The workspace export and the one-document ZIP, their manifest and the texts beside every download.
- [ ] Unpack a real download and check every address.

## 5. Documents and checks

- [ ] Features, in-app guide, operations, maintainers, `CLAUDE.md`, design language and change log, in both languages where there are two.
- [ ] Full unit suite, type check, lint, build, project check, the image integration and browser tests, screenshots in both themes and at phone width.
- [ ] `docs/superpowers/verification/2027-01-01-image-storage.md`.
