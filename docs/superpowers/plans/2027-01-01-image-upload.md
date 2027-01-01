# Image upload implementation plan

**Goal** Implement [image upload](../specs/2027-01-01-image-upload-design.md): large pictures shrunk and HEIC converted in the browser, a card with progress where each picture will go, one failure that stops nothing else, and the camera on a phone.

**Approach** Three parts that do not know each other: a pipeline with plain inputs and outputs (recognise, decode, scale, encode), a queue without a framework (states, order, retry, cancel), and the cards that draw it. The places in the text are a ProseMirror plugin for the rendered editor and the existing tracker for the Markdown field. `use-image-upload.tsx` joins them and keeps its contract. The server does not change.

## 1. Specification and decoder

- [ ] Prove in a production build that a same-origin worker may run WebAssembly and that the page may not. Decode a plain and a rotated HEIC there.
- [ ] Commit the specification with its amendments, then the dependency with both lockfiles and its licence record.

## 2. Pipeline

- [ ] Recognise PNG, JPEG, WebP, HEIC and everything else from bytes: dimensions, animation, orientation, and the primary picture, turning and profile of a HEIC. Compare the answers with sharp's for the same files.
- [ ] Fit a picture to a size in bytes with an encoder passed in: quality first, then dimensions, and the fallback where WebP cannot be written.
- [ ] One worker per picture that decodes, turns, scales and encodes, with a thumbnail. A client that runs one at a time and ends the worker on cancel, timeout and completion.
- [ ] Guard that no import reaches the decoder.

## 3. Queue

- [ ] Send one picture with progress, and tell a failure that can be retried from one that cannot.
- [ ] States, order, cancel one and all, retry one, a failure that does not stop the rest, and the promise that saving waits for.

## 4. Places in the text

- [ ] Rendered editor: several remembered places with cards as widget decorations, order kept at one position, places lost and told, one undo step a picture. Keep `prepareImageInsertion`.
- [ ] Markdown field: several places in one tracker that follow each other's insertions. Keep `prepareSourceInsertion`.
- [ ] Carry a failed card's place from one mode to the other.

## 5. Hook, cards and phone

- [ ] Join them in `use-image-upload.tsx`. Draw the cards in the text and in the list above it, with keyboard, screen reader, both themes and a narrow phone.
- [ ] Use the same path for Replace image.
- [ ] Offer Take photo on touch devices, and Insert image in the formatting bar above the keyboard.

## 6. Documentation

- [ ] Design language, both feature guides, the in-app guide, the change log, the operations table and the maintainer guide.

## 7. Verification

- [ ] Browser tests against the production build for each item, with the existing image, format bar and latency specs.
- [ ] Full unit suite, types, lint, build, project checks and the image integration tests. Screenshots on a desktop and a phone in both themes.
- [ ] Record the results in `docs/superpowers/verification/2027-01-01-image-upload.md`.
