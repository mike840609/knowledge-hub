# Image size and alignment

Authors can resize an image directly in the rendered note and set its horizontal placement. Desktop hover or selection reveals a grip on each edge. Touch users can tap an image to reveal the same controls. Dragging a grip previews the width. Releasing commits once, and Escape, interruption or a stale target cancels. Only the grip claims the drag. Long press and right-click on the image keep their browser actions.

The existing Image actions menu opens Size and alignment. A slider and Auto, 25%, 50%, 75% and 100% presets cover the same range as the grips. Choose left, center or right independently. Preserve aspect ratio, limit the image to its content column and keep zoom available in the reader. Auto uses the intrinsic width subject to the column limit. A new layout defaults to left placement. An untouched image keeps its current rendering.

## Storage and rendering

Save each occurrence with its own adjacent Markdown comment, for example `![Plan](/api/assets/id "April")<!-- kh-image width=60% align=center -->`. Recognize only a valid integer percentage from 25 through 100 or auto, and one of the three alignment values. Apply this metadata only to the immediately preceding image. A Markdown reader without the extension can still display the image. Keep the source, title, alt text, enclosing links, asset references and permissions intact. No database or upload changes are needed.

Use the same validation and layout rules in Milkdown, the reader, shared notes and historical versions. Clipboard round trips retain valid metadata. Source-mode inserts treat a layout as part of its image. Replacing a file keeps the placement. Removing an image removes its layout. Saving, restoring and undo use the document's existing revision pipeline.

## Boundaries

In a picture row the layout stays in the Markdown, is not applied and is not offered. It returns when the picture leaves the row ([image rows](2027-01-01-image-rows-and-viewer-design.md) §3). On a phone the same panel opens in the sheet from the bottom of the screen (§8 there).

No crop, rotation or original file changes. Respect read-only states, blocked URLs, zoom, browser context menus, keyboard access and native scrolling. A resize must never apply to another occurrence after a document change.
