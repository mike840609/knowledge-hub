# Home's folder path and a quiet favourite star in the tree

**Status:** Implemented. Date: 2026-12-10. Follows the Notion comparison of the deployed site (items 1 and 3).

## Problem

1. **Home prints a file path where its spec asks for a folder.** `2026-10-19-home-continue-design.md` says a row's
   provenance is "source name, then folder path". `personal-home.tsx` prints `sourcePath`, the synced file's whole
   path, so a row titled 本機設定與驗證 reads `Knowledge Hub Design Doc · development/local-setup.zh-TW.md`. The
   file name repeats the title in another form and pushes the time out of the row.
2. **The tree keeps every favourite's star lit in the accent.** A favourite document's star in the explorer is
   filled and drawn in `text-kh-selected-text` at all times. Four favourites put four blue stars beside the
   tree's selected row, so the accent stops meaning "where you are". Favourites already have their own list,
   opened from the star button in the Knowledge heading.

## Decisions

1. **Home shows the folder, not the file.** Provenance is the source name (on the rows the existing rule picks),
   then the folder that holds the document: `sourcePath` without its last segment. A document at the Source's
   root has no folder, so it shows the source name alone, or nothing. Hub-managed documents have no
   `sourcePath` and are unchanged. The folder is computed where the row is built; nothing on the server changes.
2. **A tree row's star shows on hover and focus, as its other row actions do.** Favourite or not, the star is a
   `kh-row-action` in `text-kh-text-muted`. A favourite's star stays filled, so a hovered or focused row still says
   whether the document is a favourite. Its accessible name ("Remove from favorites: …") is unchanged, and so are
   the click and the row menu's Add/Remove from favorites. On a coarse pointer, where there is no hover, every
   row action is already shown at rest, the star included.
   *Amended 2026-12-27 (`2026-12-27-ui-review-fixes-design.md` §3): the star kept 28px of every row free for itself,
   seen or not. It now floats over the end of the name beside the preview and the menu. On a coarse pointer the menu
   stands there alone, and the star is in it.*

## Unchanged

- Home's own star stays filled in `text-kh-selected-text`. The home-continue spec names it as one of Home's
  accents, and Home lists only a handful of rows.
- The Favorites menu, the document's overflow item and the narrow topbar's star.
- Search results and the ⌘K palette keep a synced document's file path: there a result may need its file to be
  told apart from another with the same title, and a search reads row by row rather than at a glance.

## Verification

- A unit test renders Home with a synced document at `guides/setup.md` and with one at the Source's root. It
  reads `Team wiki · guides` for the first and only the source name for the second, with no `.md` anywhere.
- A unit test renders the tree with one favourite: its star button is a `kh-row-action`, is muted, is not
  `text-kh-selected-text`, and its icon is still filled.
