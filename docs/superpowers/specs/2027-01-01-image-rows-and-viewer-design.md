# Image rows, the image viewer, and the image menu on a phone

Status: canonical for its four items. Extends [note images](2026-12-30-note-images-design.md) and [image size and alignment](2027-01-01-image-layout-design.md).

- Two or three pictures can stand side by side in a note, and stack where the column is narrow.
- The reader's image viewer steps through the pictures of the same article.
- The viewer answers to two fingers, one finger, a double tap and a swipe.
- On a phone the picture's `⋯` opens its actions in a sheet from the bottom of the screen.

No database, upload or permission change. No new colour, type, radius, elevation or motion token.

## 1. The Markdown of a row

A row is an ordinary paragraph of two or three pictures that ends with one comment:

```markdown
![Before](/api/assets/id-1)![After](/api/assets/id-2 "April")<!-- kh-image width=60% align=center --><!-- kh-image-row -->
```

The comment is exactly `<!-- kh-image-row -->`. It has no values, because the paragraph already says how many pictures there are and in which order.

It counts only when all of this is true:

- it is the last thing in the paragraph. In a list item it stands before the item's own `<!-- kh-block-… -->`, which stays last;
- the paragraph holds exactly two or three pictures. Each may sit in a link of its own and may carry its `kh-image` layout comment;
- nothing else is there except spaces and line ends. Text, a hard line break, another tag or a second picture in the same link does not fit.

A comment that does not fit, or that says anything else after `kh-image-row`, changes nothing. The paragraph looks as it does without it. The comment stays in the Markdown and is not shown, in the reader or in the editor. Two pictures that merely share a paragraph look and save exactly as before. A heading and a table cell cannot hold a row.

### Why last, and not before the paragraph

`kh-block` comments stand before their paragraph, so that was the first candidate. Both forms were run through the reader, the rendered editor, the server's reading of review paths and picture references, and four plain Markdown readers, in nine places each (top level, with a block link, tight list, to-do, list item with a block link, quote, toggle, with a linked picture, pictures on separate lines):

| Question | Before the paragraph | Last in the paragraph |
| --- | --- | --- |
| The editor writes back the text it read | No in a list, and no on the line directly above the pictures: a blank line is added | Yes, in all nine |
| An existing block link on the paragraph still works | No, when the row comment comes between the two | Yes |
| Comment paths agree between server and reader | No in a tight list: the reader no longer marks the item | Yes, in all nine |
| Both pictures are recorded for the revision | Yes | Yes |
| marked 18, markdown-it 15 (HTML on and off) and commonmark.js 0.31 show every picture | Only with a blank line between. Directly on the pictures' line, three of four show none | Yes, in a paragraph, a tight list and a quote |

A plain reader with HTML turned off prints the comment as text, as it does today for `kh-image`.

## 2. One reading, drawn twice

`src/shared/markdown/image-row.ts` recognises the comment in the syntax tree, removes it, and puts the pictures in one node of its own. Nothing the author wrote becomes markup, as with the other comments.

- **Reader.** The node is a `<span data-kh-image-row="2">` inside the paragraph. It is an element of its own and not a property of the `<p>`, because a tight list has no `<p>` and a to-do puts its checkbox inside it. The document page, shared document, folder, source and named pages, history, comparison, previews and the search preview all use this reader.
- **Editor.** The paragraph carries `imageRow` (2 or 3) and the same attribute. It stays an ordinary paragraph, so block links, comments, Turn into, Duplicate, moves, lists, quotes and toggles treat it as one. The comment is written only while the content still fits, so a stale attribute can never mark the wrong paragraph.
- **Clipboard.** A row copied from the editor or the reader pastes as a row.

Nothing on the server changes. Review paths, excerpts, word counts, links and `extractRevisionReferences` read a row as the paragraph of pictures it is. A comment on a block after a row stays on that block.

## 3. What a row looks like

Equal columns, tops aligned, each picture with its own proportions, nothing cropped. A picture fills its column, so a small one is enlarged as it is at `width=100%`. The row takes the text measure a single picture takes, and the same space above and below.

The row measures **its own column**, not the window (a container query), so an open side panel or a list item counts:

| Column | Two pictures | Three pictures |
| --- | --- | --- |
| under 26rem | one above the other | one above the other |
| 26rem to under 36rem | side by side | two, and the third below the first at the same size |
| 36rem and wider | side by side | three side by side |

A phone held upright has a column of about 25rem or less, so it always stacks. The standard text measure is 40rem.

A picture's own width and alignment stay in its Markdown, are not applied in a row, and are not offered there. They return when the picture leaves the row.

## 4. Editing around a row

A row has pictures and no text, so there is no text caret between them or after the last one. A click or a key that would put one there selects the nearest picture. The one caret that remains is before the first picture: without it, nobody could write above a row that opens a note. The browser paints that caret under the picture, so the stylesheet draws it just left of the picture.

| In a row | With a picture selected | Caret before the first picture |
| --- | --- | --- |
| Typing, an input method, paste | a new paragraph under the row | a new paragraph above it |
| Enter | a new paragraph under the row, or the next list item | an empty paragraph above it |
| Shift+Enter | a new paragraph under the row, in the same list item | a new paragraph above it |
| Left, Right | the picture before or after, then the text around the row | Right selects the first picture |
| Up, Down | the picture above or below where the row is stacked, otherwise the block above or below | as in any paragraph |
| Backspace, Delete | removes the picture | Backspace removes an empty paragraph above, otherwise goes to the end of the text above. Delete removes the first picture |

- Backspace at the start of the text after a row, and Delete at the end of the text before it, select the picture next to the caret, so a row is never broken by joining text to it. An empty paragraph there is removed first. Where that picture is inside a closed toggle, the toggle is selected instead: nobody sees the picture.
- A row of three that loses one is a row of two. A row of two that loses one is an ordinary picture with its own width and alignment again.
- Replacing a picture keeps the row.
- Inserting, pasting or dropping a picture on a row puts it in a paragraph of its own after the row, never into it. Markdown mode does the same when the caret is in a row's line.
- A row copied whole is pasted as a row, in a paragraph of its own.
- Bold, colour and other formatting over a row does nothing to its pictures: they keep a link each at most, which is all the Markdown form allows (§2). Two pictures side by side with a link to the same address get a space between them, because Markdown would otherwise write one link around both, which is no row.
- Anything else that makes the content no longer fit ends the row, in the same undo step: the paragraph keeps its pictures and shows them as before. The other way round, a comment that did not fit (one picture too many, say) makes a row once what kept it from fitting is deleted, as the reader would show it.

## 5. Making and changing a row

The picture's `⋯` offers only what is possible at that moment:

- **Put beside previous image**, **Put beside next image**. For a picture that is not in a row, in a paragraph outside a table. The other picture must be next to it with nothing but space or empty paragraphs between, in the same list item, quote, toggle or level of the note, and its row must have room. Text that shares a paragraph with either picture keeps a paragraph of its own.
- **Move left**, **Move right**. For a picture in a row. They read **Move up** and **Move down** while the two pictures are drawn one above the other.
- **Take out of row**. The first picture goes above the row, any other below it.

Each is one undo step, keeps the picture selected and leaves the focus in the note. A block link that pointed at either paragraph's pictures goes with them; where both had one, the first is kept. Read-only and locked notes show the row and none of the actions. Dragging pictures into a row is not part of this design.

## 6. The viewer steps through the article

`image-viewer.tsx` takes a list of `{ src, alt, title? }` and the index to open at. It knows nothing about documents. The reader gives it the pictures of the article the opened one stands in, in reading order.

- **The set** is every picture of that rendered document that can be opened. Blocked, broken and linked pictures are not buttons, so they are not in it. Pictures inside a closed toggle are left out: nobody could be returned to them. Two rendered documents on one page never mix. The viewer stays open, and the focus stays where it is, when the page around the document is drawn again. A search preview renders its note in parts and counts them as one article, as far as it is loaded.
- **Left** and **Right**, **Previous** and **Next** step. A count such as "2 of 7" stands between the buttons and is announced. The ends do not wrap: the button at an end is unavailable, so that "1 of 7" is the beginning. An article with one picture shows none of this.
- Zoom starts at 100% with each picture.
- Closing returns the focus to the picture last shown and scrolls it into view when it is not.
- The picture on screen loads in full. Its two neighbours load after it, and nothing else does. One that takes longer than 300 ms shows a skeleton. One that fails says "Image unavailable", and the steps go on past it.
- The first focus is on the dialog itself. The arrow keys step at once, and no button looks chosen.
- The viewer keeps one size while stepping, so the buttons stay under the pointer. It fills the screen on a phone. Escape, the focus trap, the zoom buttons, Reset, Open original, Close and their names are as before.

The reader shows no new control over a picture, and copying one from the page copies the address it is displayed with.

## 7. Gestures in the viewer

Zoom runs from 100% (the whole picture, never enlarged past its own size) to 300%, and the buttons go by 50%. A picture that is larger than that at its own size, such as a long screenshot, goes on to its own size, a quarter more with each press.

- **Two fingers** zoom about the point between them, and move the picture with them.
- **One finger** moves a zoomed picture. It stops at the picture's edges.
- **Double tap**, and a double click, go to 200% at that point, and back to 100%. Where 200% would still leave it a strip, as a landscape photo on a phone or a long screenshot, it goes on until it fills the stage, at most to its own size.
- **A swipe** at 100% goes to the next or previous picture. It must travel a fifth of the stage's width, 80px at most, and be more sideways than up or down in its first 10px. A movement that starts vertical never switches. Once a second finger was down, nothing switches until every finger is up. At an end the picture follows the finger a little and returns.
- **`pointercancel`** puts the picture back where the gesture found it.
- A mouse drags a zoomed picture and never swipes. Ctrl with the wheel, which is how a trackpad pinch arrives in Chromium and Firefox, zooms at the pointer. The wheel alone moves a zoomed picture.
- With the picture itself focused and zoomed in, the arrow keys move it. Everywhere else Left and Right step.

Only the viewer's stage sets `touch-action: none`. The page's own zoom works everywhere else. The stage also cancels the browser's own handling of a moving finger: Chromium otherwise takes a quick swipe for a fling, and a tap on a button in the next few hundred milliseconds only ends that. The step is a 160ms slide, which the page's reduced-motion rule removes. The buttons stay for anyone who cannot make these gestures. The arithmetic is a pure module, `image-gestures.ts`.

## 8. The picture's menu on a phone

Where `(hover: none) and (pointer: coarse)` matches, which is what the editor already calls a touch screen, `⋯` opens a sheet from the bottom. Elsewhere the menu is unchanged. One list of actions feeds both.

- The rows are still a menu: the first one has the focus, and the arrow keys walk them. They are 44px high, and the sheet clears the phone's safe area. It is at most 36rem wide, centred on a tablet.
- Escape, a tap outside, the × and a swipe down of 80px or a quarter of its height close it, and the focus returns to `⋯`. So does Cancel in the edits below. An edit that was made gives the focus to the text, as on a desktop.
- **Size and alignment** and **Edit alt text** open in the same sheet. While sizing, the page is not dimmed and the picture is scrolled to the room above the sheet, because the preview is the picture. For as long as the sheet is open the text has its height to spare at the end, so that the last picture of a note can come up too.
- The sheet stands on the visual viewport, so the on-screen keyboard pushes it up and does not cover the field.

`components/ui/bottom-sheet.tsx` is the primitive. Only this menu uses it.

## 9. Changes to other documents

- [Image size and alignment](2027-01-01-image-layout-design.md): a layout is not applied or offered while its picture is in a row, and the phone opens the same panel in the sheet.
- [Frontend design language](frontend-design-language.md): §8 "Images and tables in a document" gains the row and the viewer as it now is, and §15 gains the bottom sheet.

## 10. Limits

- Three pictures at most, equal columns only, one row per paragraph. No captions under the pictures of a row and no dragging into one. Those belong to other work.
- A row written by hand must have its comment on the last picture's line. On a line of its own the comment is a separate block, which Markdown readers do not join to the paragraph, and it does nothing.
- Dropping plain text, or dragging a fourth picture with the browser's own drag, into a row ends the row. One undo brings it back.
- A trackpad pinch in Safari arrives as gesture events that the viewer does not read. The buttons and the double click work there.
- Touch was checked in Chromium with emulated multi-touch, not on a physical phone.
