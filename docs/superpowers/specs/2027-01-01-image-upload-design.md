# Image upload

A writer can add a photo as a phone or a camera made it: large pictures are shrunk and HEIC photos are converted in the browser before they are sent. Each picture shows a card at the place it will go, with its progress, and succeeds, fails and is retried by itself. On a phone the camera is one tap from the text.

This extends [images in editable notes](2026-12-30-note-images-design.md). The endpoint, its limits (one PNG, JPEG or WebP per request, 4 MiB and 24 megapixels), the stored WebP, permissions, shares and the Markdown are unchanged. What changes there: the body of a request can now be a copy the browser made, a selection is inserted picture by picture, and more pictures can be chosen while others are on their way.

## Preparing a picture

Every route leads through the same steps: the picker, paste, drop, Replace image and Take photo.

1. **Recognise.** Read the format, the dimensions and animation from the file's own bytes, never from its name or the type the browser gives it. Windows gives a HEIC no type at all, and a file's extension can be wrong. The request carries the recognised type.
2. **Refuse** what no later step can help: another format (AVIF and GIF included), an animated PNG or WebP, a HEIC sequence, more than 50 MiB or more than 120 megapixels. Re-encoding an animation would silently keep one frame. One message names the refused files and what is accepted. The other files of the selection carry on.
3. **Leave alone** a PNG, JPEG or WebP within the server's two limits. It goes up byte for byte, as before, and the server removes its metadata.
4. **Re-encode** the rest once: decode, turn upright, scale in proportion to at most 2,560 pixels on the longer side and encode. The server keeps no more pixels than that, so nothing is lost by sending fewer. Quality goes down first (0.92, 0.82, 0.72, 0.6), then the size by a fifth at a time, until the result fits 4 MiB.

Decisions:

- **The ceilings** are there because a decoded picture takes four bytes a pixel, whatever the file weighs. 120 megapixels lets the 108-megapixel setting of a phone through and a 200-megapixel one not. The dimensions come from the header, so nothing is decoded before they are known.
- **One picture at a time**, each in a worker of its own that is ended afterwards. WebAssembly never gives memory back, and ending the worker is also what Cancel and the two-minute limit do.
- **WebP where the browser can write it.** A canvas asked for a format it cannot write answers with a PNG, so the type of the result decides, not the request. Then an opaque picture becomes a JPEG, and one with transparency stays a PNG and shrinks until it fits.
- **Orientation is applied once, by us.** Browsers disagree: Chromium applies the EXIF orientation of a JPEG and a PNG but not of a WebP. The worker reads the orientation, takes it out of the bytes it decodes and turns the picture itself. A canvas writes no metadata, so a re-encoded file holds no location, camera or date.
- **An old browser** without `OffscreenCanvas` (before Safari 16.4 and Firefox 105) still uploads pictures within the limits, without thumbnails. It refuses larger ones and HEIC, and says so.

## HEIC

The server cannot read HEIC, so the browser converts it, in the same single decode, scale and encode as above.

- The browser's own decoder is asked first; Safari has one. Its answer is used only if the picture comes out with the dimensions the file says it should have once turned. A half turn, a mirroring or a turned square does not show in the dimensions, so such a file skips that decoder. Otherwise the worker loads [`libheif-js`](https://github.com/catdad-experiments/libheif-js) 1.23.7.
- The library is unmodified and in two files of its own beside the other static files: a loader, which the build only minifies, and a 1.4 MB WebAssembly binary. They are fetched when a HEIC needs them and never before. Nothing imports them, in a first load or any other; `tests/unit/composer-bundle.test.ts` checks it.
- **The page's Content-Security-Policy does not change.** It allows no WebAssembly (`script-src` has no `wasm-unsafe-eval`). A dedicated worker follows the policy of its own file, and static files carry only `img-src` and `media-src`, so the decoder runs there and cannot run in the page. A browser test holds both halves against the production build.
- A file with several pictures gives its primary one. The decoder applies the turning and mirroring the file asks for (`irot`, `imir`), and the EXIF orientation beside them, which repeats it, is ignored.
- iPhone photos are in Display P3. The decoder hands out the file's own numbers, so the worker labels them and the canvas converts them to sRGB. Colours outside sRGB are clipped. HDR gain maps, depth and Live Photo video are left behind.
- A HEIC the decoder cannot read, or not within two minutes, cannot be retried. The card says to save it as a JPEG.
- The picker asks for HEIC everywhere but on an iPhone or iPad. There the system turns a photo into a JPEG by itself for a page that does not ask for HEIC, which is quicker than any decoder of ours. A HEIC that arrives all the same, from Files for example, is converted like any other.

`libheif-js` is licensed under LGPL-3.0. [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md) records it and how the library can be replaced.

## The card

A card stands where its picture will go: a small thumbnail, the file name, what is happening and **Cancel**. What is happening is one of *Waiting*, *Preparing…*, *Uploading 45%*, *Processing…* (every byte is sent and the server is still working) or the reason it failed.

- **In the rendered editor** the card is a widget decoration, mapped through every edit. It is no part of the document: Markdown, drafts, autosave, revisions, undo, the clipboard, comments and the link index never see it. Typing at the card goes after it, so a writer can carry on below the pictures they chose. Nothing can be typed right in front of it until the picture is in.
- **In Markdown mode** a text field cannot hold a card. The same cards stand in a list above the field, which stays in view under the page's pinned bars while the text scrolls, and scrolls by itself when it is long.
- **A card whose place is gone** stands in that list too, in either mode.
- The thumbnail is made in the worker, at most 160 pixels, and shown from a `blob:` URL that is revoked with the card. A browser without that worker shows an icon.
- Progress is a named `progress` element. Screen readers hear one sentence when pictures start and one when the last is done, never a percentage; a failure is announced with its reason.
- Cancelling or removing a card returns the focus to the text. Pressing a button on a card does not take the focus, so the phone's keyboard stays. A keyboard user leaves the text with Escape, which selects the whole block; the cursor then stands where the card was, so the next key does not replace the block.
- The bars around a table follow a cell that grows by a card or a loaded picture.

## One picture at a time

Pictures are prepared one after another and sent one after another. The next can be prepared while one is sent. Each has a place of its own in the text from the moment it is chosen and goes in there as soon as it is stored. Those chosen together stand in the order they were chosen, whichever arrives first and however late one is retried. Nothing goes in while an input method is composing a word, which would end the composition; it waits for the word, or for three seconds without a key.

**Cancel** ends one picture. With several on their way, **Cancel uploads** ends all of them. Pictures already in the text stay.

**One failure stops nothing else.** The failed card keeps its place, with the reason and **Remove**, and **Retry** where trying again can help. Retry sends that one picture again, without converting it again, and does not send one again that is stored and only lacks a place. There is no automatic retry and no Retry for all: several failures have the same cause, and the first Retry shows whether it is over.

| Failure | Retry |
| --- | --- |
| The network, the server (500, 503), 408 or 429 | Yes |
| The sign-in has expired (401) | Yes, after signing in again |
| The converter could not be loaded | Yes |
| Editing was interrupted, because the page was found to be locked for example | Yes, in its own place, once the page can be edited again |
| The place in the text is gone, or another version of the note was opened | Yes, at the cursor |
| The server refuses for a lock, an archive or lost access (403, 404, 409) | No |
| The server or the browser cannot read the picture (413, 415) | No |
| The picture to replace was changed or removed meanwhile, which is noticed before anything is sent for it | No |

Lost access is still reported with `requestWorkspaceAccessCheck`.

A refusal that the next picture would meet as well (401, 403, 404, 409) stops the pictures that are not stored yet, before they are sent. Their cards say that editing was interrupted, and can be retried. A picture that is stored already still goes in.

**A picture is dropped only by the writer, by its format, or by leaving the page.** A photo just taken may exist nowhere else. So everything else that goes wrong leaves its card, even choosing a picture with the cursor in a code block: the card says where the cursor has to be, and Retry uses it.

**Where a place is lost.** Editing around a card moves it. Moving its block, or making it another kind of block, takes the card along. Deleting or replacing the text it stands in takes the place away. Adopting another tab's version does, for every card. Switching modes does not: nothing switches while pictures are on their way, and a failed card's place is carried over to the other mode's text. Where the other text has no equivalent, the place is lost.

**Replace image** is the same path with the old picture as the place. The card stands right after the picture, which stays until the new one is stored, and for good if that fails. Replace image is offered while nothing else is on its way, as before. The Markdown view has no Replace image, so a failed card for one loses its place there: it says so and can only be removed.

## Undo, saving and leaving

- One Undo takes back one picture, never the typing beside it. (Before, it took back the whole selection.) In Markdown mode the browser's own undo does not know the insertion, as before.
- Saving, creating and the actions that need the saved text wait for pictures on their way, as before; switching modes is held back. Cards that failed hold nothing back: not saving, autosave, modes or other actions.
- Leaving with pictures on their way is as before. A link waits with a message, closing the tab asks, and going Back says the upload was interrupted. So does a page that turns into the locked view of the note, because another tab locked it.
- Leaving with failed cards only is not held back. A message on the next page says how many pictures were not added. Nothing is kept for a later visit: a file cannot be read again without the writer choosing it.

## On a phone

- **Take photo** stands beside **Insert image** in the document's actions, and beside its button in focus mode. It is offered where `(hover: none) and (pointer: coarse)` matches, like the formatting bar, and never on a desktop. It is a file input with `capture="environment"`, so the phone opens its own camera and we ask for no permission.
- The [formatting bar above the keyboard](2026-12-05-mobile-format-bar-design.md) had no way to add a picture. It gets one button, **Insert image**, among the frequent ones. A phone's own picker offers both the library and the camera there, and the bar's two rows had one place left on a phone 412 pixels wide, so there is no second button for the camera.
- The camera or the picker takes over the screen: the text loses focus and the page is hidden. The cursor's place is the editor's own state, which neither touches, so the picture goes where the cursor was.

## Limits

- Two lossy steps follow each other for a re-encoded picture, here at 0.92 and on the server. The server still makes the stored file.
- Converting a 12-megapixel HEIC took about 4 seconds and a 48-megapixel one about 12 on a desktop, without the browser's own decoder. A phone needs longer.
- An Android phone short of memory can close the page while the camera is open. The draft is kept; the photo is not.
- Safari's own HEIC decoder, real phones' cameras and real screen readers were not available for verification. The same path without them was.
