# Working with images in a note

This extends [image layout](2027-01-01-image-layout-design.md) for the rendered editor, the new-note composer and their existing upload paths.

## Editing an occurrence

1. Add or edit a plain text caption beneath a photo. Enter saves, Escape cancels and clearing removes it. Show it in reading, history and sharing views. Keep alt text, title, links, layout and asset permissions independent. Use the same adjacent `kh-image` comment as layout, with an optional final `caption=` field. Encode syntax characters so arbitrary text cannot terminate a comment or introduce a link, tag or table cell. A caption alone must not force an explicit width. Preserve clipboard, source caret and image insertion boundaries.
2. Drag an existing image within the rendered editor to move it, with the same insertion indicator as an incoming file. Resolve the exact occurrence, retain marks, metadata and source, and use one undo step. Invalid or stale moves and dropping back on the image do nothing. Do not upload during a move. Preserve normal text and block drags.
3. Show one compact image toolbar on hover, selection or tap. Offer left, center, right, enlarge and the existing Image actions menu. Keep the resize grips, size panel, replacement, alt text and removal available. Keep browser context actions and the existing document header. Include keyboard access and stay inside the visible pane.
4. Double-click opens the same zoom and original-image controls as the reader. A single click selects. Respect blocked sources, the current share URL and explicit reader links.

## Bringing in files

5. Pass still PNG, JPEG and WebP files up to 4 MiB through unchanged. For larger files verify the header, pixel budget and still format before browser decoding, then resize proportionally and re-encode to fit one request. Preserve transparency and orientation. Keep the server's independent 4 MiB, 24 megapixel and access checks. Stop on cancellation and release resources.
6. Offer Image via `/image` and `/圖片` in the existing slash menu wherever the rendered editor accepts it. Remove the command, keep surrounding text, and use the existing file chooser and insertion flow.
8. Process files independently in selection order. Show failures by file with retry and dismissal. Preserve successful images and put a retry in its original order while the insertion context is valid. Never retarget a different note or replacement. Stop for loss of access. Cancellation of a pending batch leaves that batch out of the note. Keep draft, navigation and save guards in force.

No database migration, new storage service, extra format, upload placeholder, gallery or new mobile menu is part of this change.
