# Take your notes and images offline

[繁體中文](portable-export.zh-TW.md)

1. Open **Home** and choose **Home actions** (⋯) → **Export Markdown ZIP with images**.
2. Extract all of `my-space.zip` to a new folder. Keep the top-level `assets/` folder alongside the source folders.
3. Open a Markdown file in a viewer that can read local WebP images. The note uses a relative path to each uploaded picture, so you can move the entire folder and keep reading offline.

For example, a note two folders below its source uses a link like `![Map](../../../assets/<image-id>.webp)`. Each uploaded image ID has one file even when several notes use it. The ZIP includes the WebP stored by the Hub. Image descriptions, titles and size/alignment comments travel with the Markdown. Other viewers may ignore the layout comments.

## What travels with the ZIP

- Each note's latest saved revision, including archived notes and sources, with its title, YAML metadata and folder hierarchy. Stable IDs distinguish items with the same name.
- To avoid truncation during extraction, paths over 768 UTF-8 bytes are shortened to the source’s `_deep/` folder. For those notes, `manifest.json` records the extracted location in `path` and the full hierarchy in `originalPath`.
- Images attached to those revisions in their own source. The Hub never fetches external URLs during export. Folder Sync files, external links and unavailable images keep their original destinations. For synced images, keep a copy of your local source folder.
- `manifest.json` lists saved documents and image files. `unavailableImageCount` counts local image IDs that could not be included, once per note. A nonzero count means some original Hub links remain. Check the affected notes while you still have access.

**Keep the extracted folder private.** Anyone with a copy can open the included notes and images without signing in. Share-link expiry and revocation do not affect downloaded copies.

## Smaller downloads and older exports

The ZIP is limited to **64 MiB and 10,000 files**, including its manifest and images. A hosting provider may impose a smaller limit. If a ZIP is too large, choose **Export without images**. This keeps the original Markdown links and the earlier format-1 manifest. Individual note downloads likewise keep Hub links. Those links require access to the original Hub.

Older ZIPs contain no uploaded image files. To get an offline copy, export again from the Hub while the saved images are still available. Export omits drafts, previous revisions, discussions and access settings. To restore a self-hosted instance, use a [database backup](operations/self-hosting.md).
