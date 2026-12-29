# Reviewing documents beside a list

## 1. Size each list to the space it has

At a 1280px window with the usual 272px sidebar, opening a side peek leaves Home just 456px inside its gutters. Recent and Discussions still sat beside each other. The discussions link wrapped and most of the recent titles were cut short. Copy for Agent left 144px for its entire list, including the checkbox and Read link.

Use the content width of the existing page container. Give Home two columns when it has at least 47rem, Search aligned metadata and Copy for Agent its adjacent selection at 40rem. At smaller sizes put the second group below the first. At 28rem the Home search label and keyboard hint fit and the search filters can share a row. Leave the reader's measure and the 50/50 split unchanged. When the sidebar is dragged down to 240px, allow enough space for the full name of the current destination, including Sources.

At 1024px with the sidebar at 480px beside a preview, the list can have just 224px inside its gutters. Let Create document move below Search when necessary. Below 16rem, route tabs can wrap their text to a second line within a single row.

## 2. Read a search hit alongside the results

Offer the row preview control already used on Home. The control appears on hover or keyboard focus on desktop. Alt+Enter on an active document in Home, Search or Copy for Agent opens the same preview as in quick search. Escape returns to the same control. A plain link, including its modified clicks and the search arrival highlight, still opens the page. Previewing does not navigate or queue a highlight on a later page. Keep the native GET form and document links usable without JavaScript.

A normal peek reads an active document in an active source. Label archived hits and hits in archived sources, retaining the full-page link with its archive setting. Do not offer a preview that will fail or change what the server allows.

Escape during input method composition belongs to the input method. Cancelling a candidate must leave the preview, sidebar filter and comment form in place. Check both the composition flag and the final key reported as 229. An ordinary Escape should still close one control at a time.

When a search has no matches, removing the source, path or date restrictions should keep the keyword, display order and any archived matches. When only the current page is empty, return to page one with all filters intact.

## 3. Select, check and copy

From Find documents, Down reaches the first available checkbox. Up from the first goes back to Find documents. Down, Up, Home and End move within a column of checkboxes or Read links. Space toggles the focused checkbox. Keep these keys out of text editing and IME composition. Distinguish checked rows by both their native check and the selected surface. Filtering or clearing the search keeps the selection. A direct path to the selection avoids tabbing through up to 100 matches.

Preparing context brings the Markdown, its size and its copy action into view together. The reader can return to the selection without losing it. A failed request reports the problem beside the action. A failed clipboard write still selects the text for manual copying. Changing the selection discards any prepared text and cancels an outstanding request.

## 4. Inbox at desktop widths

In a 1920px window an empty list said there were no matches on the left, yet the pane on the right asked the reader to select a discussion. Give the empty message and its recovery action the unused pane. Keep the filters, shared items and proposals in place. Only ask for a selection when the list has rows. A failed load gets a retry and must not show the previous filter's rows as matches.

Arrow keys, Home and End start from the focused discussion. In the split Inbox they select and open the discussion, preserving the existing mark-as-read behaviour. When there is no adjacent pane, move focus only and leave Enter to the link. Modified keys, input method composition and Mark read buttons do not open a discussion.

## 5. Opening a document

On a direct visit the server sends the whole article. With a long flat list of paragraphs React can send a separate insertion script for almost every block. That work competes with the editor while it is trying to give the browser time to respond to input. Group adjacent top-level nodes into React fragments after Markdown processing. Keep the same DOM, including whitespace, heading IDs, comment paths and interactive elements. Keep the existing timeouts and fallbacks.

If scripting is disabled the browser cannot finish assembling a streamed page. In place of a permanent document skeleton, explain how to open the page and offer a download of the latest Markdown on a document address. Use the existing export endpoint, which checks access. It always serves the current revision, including when the address points to a historical revision. Label the link accordingly. Never use a draft or source ID for that download.

## 6. Verification

Exercise normal and wide sidebars, search and preview by pointer and keyboard, archived items, Home with a peek open, and selections inside and outside a filter. Compare desktop captures from the same synthetic workspaces on both revisions. Include light and dark themes and reduced motion.

With forced colors active, check a document and move focus to another. The check should stay visible and the focus outline should move. Open a preview and look for the dashed outline on its original row. In Inbox, the current tab and the Unread check should stay distinct from keyboard focus.

Open a long document from its address, check that the last paragraph is present and editable and test autosave. With scripting disabled, follow the download link and verify the contents of the file.
