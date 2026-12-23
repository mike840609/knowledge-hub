# Sharing opens under its button, and says less

| | |
|---|---|
| Date | 2026-12-23 |
| Status | Implemented |
| Follows | `2026-12-22-search-page-filters-design.md` |
| Amends | `2026-09-23-document-share-link-design.md` §10, `2026-10-09-shared-personal-document-inline-review-design.md` (dialog text), `2026-11-03-named-recipient-share-design.md` "Owner management", `2026-11-05-source-share-link-design.md` §9: the wording and place of what the dialog says, never what it discloses |
| Contract | `frontend-design-language.md` |

## Why

Sharing a page took over the screen: a dimmed page, a 36rem dialog, two large cards for the audience whose hints were said
again in a paragraph below, labels above every field, and a disclosure under every link that held a number and an
address nobody types. Linear and Notion open sharing under its button and leave the page in view.

## Where it opens

- **From a button, a popover under that button**: the document header, the scrolled header, the side preview and a
  source's Share. The button says it is open (`aria-expanded`, the open look), and pressing it again closes it.
- **From a menu or ⌘K, the centred dialog as before.** Their row is gone by the time it opens, so there is nothing to
  open under. The content is one component in both.
- The popover traps Tab like the dialog did, so choosing an expiry or a busy moment never closes it. Escape, the × and a
  press outside close it, never while a request is under way. It closes when the page changes, because its button is gone.
- Its own button does not close it during a request either. Changing page does, and a request that then fails says so in
  a toast.
- Closing gives focus back to the button, unless the press that closed it put focus somewhere else, such as the text.
- A refused request pauses the workspace's permissions and takes the Share button off the page. The popover stays where
  the button was, with the reason.
- A link's line wraps its buttons below its name rather than squeezing the name, so a revoke always shows what it is for.
- It is 28rem wide, or the window less its margins, and as tall as the room it has.

`requestShare(target, anchor?)` carries the button. The host keeps it while the reader switches from a document to the
shared folder or source it is also visible through.

## What it says

```text
Share link                                              ×
[ Anyone with the link ][ Specific people ]
[ Label (optional)            ] [ 30 days ▾ ] [Create link]
Opens without signing in and expires after 30 days. Shows
the latest version, with Markdown and frontmatter to download.
Comments can be read; adding one needs a sign-in.
────────────────────────────────────────────────────────
Current access
🌐 Anyone with the link (1)
For the backend team                    [Copy link] Revoke
Expires Jan 22, 2027, 10:30 · 3 views
```

Every fact the owner was given stays, in fewer words, and stays visible without opening anything:

| Fact | Where |
|---|---|
| Who opens it, with or without signing in | The sentence under the form |
| When it stops, or that it does not | The same sentence, and each link's line |
| Readers see later changes; Markdown and frontmatter can be downloaded | The same paragraph |
| A folder or source link covers documents added later | The first sentence, for a folder or a source |
| Holders of a link can read comments, and adding one needs a sign-in or is off | The last sentence |
| A person removed below can still read through a public link | Beside the named group, unchanged |
| Also visible through a shared folder or source | Under Current access, unchanged |

What goes: the hints inside the audience buttons (the paragraph says them), the field labels on screen (the fields keep
their names for assistive technology), "Link details" (its views join the link's line), the address field, and Done,
which did what × and Escape do. The address field appears only when the browser refuses the clipboard, which is the only
time the address has to be read.

## Not in this change

Who can open a link, how it expires, what is stored and every request are the same. Shares → My shares is the same.
