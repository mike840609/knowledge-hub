# Image upload implementation plan

**Goal** Implement [image upload](../specs/2027-01-01-image-upload-design.md): large pictures shrunk and HEIC converted in the browser, a card with progress where each picture will go, one failure that stops nothing else, and the camera on a phone.

**Approach** Three parts that do not know each other: a pipeline with plain inputs and outputs (recognise, decode, scale, encode), a queue without a framework (states, order, retry, cancel), and the cards that draw it. The places in the text are a ProseMirror plugin for the rendered editor and the existing tracker for the Markdown field. `use-image-upload.tsx` joins them and keeps its contract. The server does not change.

## 1. Specification and decoder

- [x] Prove in a production build that a same-origin worker may run WebAssembly and that the page may not. Decode a plain and a rotated HEIC there.
- [x] Commit the specification with its amendments, then the dependency with both lockfiles and its licence record.

## 2. Pipeline

- [x] Recognise PNG, JPEG, WebP, HEIC and everything else from bytes: dimensions, animation, orientation, and the primary picture, turning and profile of a HEIC. Compare the answers with sharp's for the same files.
- [x] Fit a picture to a size in bytes with an encoder passed in: quality first, then dimensions, and the fallback where WebP cannot be written.
- [x] One worker per picture that decodes, turns, scales and encodes, with a thumbnail. A client that runs one at a time and ends the worker on cancel, timeout and completion.
- [x] Guard that no import reaches the decoder.

## 3. Queue

- [x] Send one picture with progress, and tell a failure that can be retried from one that cannot.
- [x] States, order, cancel one and all, retry one, a failure that does not stop the rest, and the promise that saving waits for.

## 4. Places in the text

- [x] Rendered editor: several remembered places with cards as widget decorations, order kept at one position, places lost and told, one undo step a picture. Keep `prepareImageInsertion`.
- [x] Markdown field: several places in one tracker that follow each other's insertions. Keep `prepareSourceInsertion`.
- [x] Carry a failed card's place from one mode to the other.

## 5. Hook, cards and phone

- [x] Join them in `use-image-upload.tsx`. Draw the cards in the text and in the list above it, with keyboard, screen reader, both themes and a narrow phone.
- [x] Use the same path for Replace image.
- [x] Offer Take photo on touch devices, and Insert image in the formatting bar above the keyboard.

## 6. Documentation

- [x] Design language, both feature guides, the in-app guide, the change log, the operations table and the maintainer guide.

## 7. Verification

- [x] Browser tests against the production build for each item, with the existing image, format bar and latency specs.
- [x] Full unit suite, types, lint, build, project checks and the image integration tests. Screenshots on a desktop and a phone in both themes.
- [x] Record the results in `docs/superpowers/verification/2027-01-01-image-upload.md`.
