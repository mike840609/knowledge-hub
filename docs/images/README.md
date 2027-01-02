# README screenshot provenance

## January 2027 full editor walkthrough

On 2027-01-02, Playwright captured the full editor in Chromium using a local production build of [8a3edde9](https://github.com/mike840609/knowledge-hub/commit/8a3edde991f4fbfb34aad160afa4ebf55281873a). The workspace API created a fictional **Field notes** folder with **Tide chart**, **Harbor steps**, **Salt marsh walk** and **Lighthouse loop** on a disposable test database. The 1200 × 450 coastal illustration came from an original vector drawing of a lighthouse and a red gate.

The [19-second silent walkthrough](2027-01-02-full-editor/full-editor.mp4) is a 1360 × 850 H.264 recording of the block editor. It shows a file dropped above **At the fork**, resized to 75% and centered. The writer places the caret before “gate”, switches to Markdown, edits the phrase to `**red gate**` and returns to the rendered editor with the caret at the end of that phrase. The recording adds a pointer, click halo and drag thumbnail for visibility. It was trimmed and sped up.

Fresh browser sessions captured the saved note after autosave, without the recording overlays.

| Capture | Viewport and content |
| --- | --- |
| [Desktop](../../public/sample-wiki/tour/full-editor-desktop.png) | 1360 × 850, English manuscript and interface |
| [Desktop with Traditional Chinese text](2027-01-02-full-editor/full-editor-desktop.zh-TW.png) | 1360 × 850, translated manuscript in the English interface |
| [Phone](../../public/sample-wiki/tour/full-editor-phone.png) | 390 × 844, English manuscript with a browser-emulated phone viewport |

The [public screenshot tour](../../public/sample-wiki/tour.html) pairs these new **Images** and **Mobile** views with the December screenshots below. We captured both versions with the default **Overview** selection in Chromium, served from local static files with JavaScript disabled. The original page is from [71c127dc](https://github.com/mike840609/knowledge-hub/commit/71c127dc6f8697b4ca02da065107b1e423f9178e).

| Tour viewport | Before | After |
| --- | --- | --- |
| 1440 × 900 desktop | [Full page](2027-01-02-full-editor/before-desktop.png) | [Full page](2027-01-02-full-editor/after-desktop.png) |
| 390 × 844 emulated phone | [Full page](2027-01-02-full-editor/before-phone.png) | [Full page](2027-01-02-full-editor/after-phone.png) |

## December 2026 product tour

The three README illustrations use lossless WebP for all six theme and viewport variants. The full-size note captures remain PNGs.

The [tour source](../../public/sample-wiki/tour.html) uses screenshots of a fictional design study captured on 2026-12-14 with Playwright and the production build of [2cbcfda0](https://github.com/mike840609/knowledge-hub/commit/2cbcfda02318cd58ba01d002ec4ee3cc1a314f69). The three-source workspace contains five notes, two documents uploaded through the agent API and three Markdown files imported through Preview and Apply. Both READMEs switch between [Mist Blue](sources.webp) and [Minimal Dark](sources-dark.webp) based on the reader’s color scheme. The tour keeps the [original Mist Blue PNG](../../public/sample-wiki/tour/sources.png) for its page and social preview. Each 2000 × 1040 image pairs the editor screenshot with Inter labels, Lucide icons and guide lines to the three source rows. The tour links to the full captures without annotations. The desktop viewport was 1440 × 880 and mobile was 390 × 844. The [GIF](blocks-and-links.gif) uses cropped frames from the slash menu and wikilink picker. The [Soft Glow social preview](social-preview.png) is a 1280 × 640 layout with the project mark and editor screenshot.

### One note. A network of ideas.

On 2026-12-15 we captured the same research note in [light mode](note-links.png) and [dark mode](note-links-dark.png) using the production build above and isolated test workspaces. Each workspace contains nine fictional notes. We collapsed the sidebar and selected **1 link** to show the eight directly connected notes. Playwright captured the 1180 × 760 viewport at 2× resolution.

Both READMEs show the [Mist Blue banner](note-connections.webp) by default and [the dark interface](note-connections-dark.webp) for readers who prefer dark mode. Both 2000 × 1342 banners use a pale blue background and an Inter headline. Each pairs two crops from the same capture, enlarging the Links panel so the graph labels are easier to read.

[Capture metadata and checksums](tour-capture.json)

### Agent review cycle

The [review cycle](agent-review-cycle.webp) uses Inter, Lucide icons and the [Knowledge Hub mark](../../src/app/icon.svg) on a Mist Blue background. The four illustrations show a draft, a review invitation, comments and a local edit. The desktop layout reads from left to right and loops back after the diff check. At viewport widths of 640 px or less, the [two-column layout](agent-review-cycle-mobile.webp) reads clockwise from the top left. The [agent setup guide](../task-export-setup.md#5-documents) includes the full Mermaid diagram and command reference.

## October 2026 archive

These screenshots were captured on **2026-10-29 (Asia/Taipei)** from a production build of commit [`ba699b4e37ed5fdc22f3633e468aff6ef5a1704d`](https://github.com/mike840609/knowledge-hub/commit/ba699b4e37ed5fdc22f3633e468aff6ef5a1704d). They replace the October 5 screenshots that showed the earlier shell.

- Build ID: `7aWv1H9ksnG-Cg6MbGbmL`; `npm run build` passed, including lint and type validation.
- Runtime: `next start`, bound to loopback only. The build used the separate `.next-demo` output directory so it could run beside the development server. Local test identity was enabled for this screenshot session; this is not a production deployment configuration.
- Application source matches the commit above. The only local change is the separate build output directory; it does not alter the rendered UI. The later Inbox split view and users-account changes do not touch the pictured pages.
- Account: **Documentation Demo**, a dedicated local persona. The workspace contains the bundled English sample wiki (`public/sample-wiki/en`) and three synthetic personal notes. No existing personal notes or real content were used.
- Viewport: **1440 × 900**, light theme, compact density, desktop layout. Captures are unedited browser JPEGs at quality 90.
- Layout: the 176px primary rail and the inline Knowledge explorer are visible at this width. Below 1280px the explorer becomes a drawer; below 1024px the primary navigation moves into the Menu drawer.
- Pages checked: Home, the Leave policy reader, Search, the Sample wiki source detail/history, and Graph. Content rendered, navigation worked, and no framework error overlay was present. One RSC prefetch request returned 404 during a navigation; every page still rendered and no user-facing error appeared.

| Image | Content |
| --- | --- |
| `personal-home.jpg` | Home with Recent documents, Discussions, Favorites, Search, and New note |
| `document-reader.jpg` | The Leave policy document with the explorer, outline, resolved links, backlinks, and the read-only cue for a synced source |
| `search.jpg` | Search results for `leave`, with source and original path shown for each match |
| `source-history.jpg` | The Sample wiki source detail with ownership, document count, import history, and the Update from folder control |
| `knowledge-graph.jpg` | Ten documents connected by seventeen links, with orphan nodes hidden |

[Machine-readable capture metadata](capture.json) records the commit, build ID, viewport, account, and SHA-256 of each image. The historical before/after images under `docs/ui-comparisons/` are separate evidence from feature PRs; they are not the main README's current captures.

## Banner

`banner-light.svg` and `banner-dark.svg` are generated by [`scripts/docs/build-banner.py`](../../scripts/docs/build-banner.py), not captured; the script's docstring lists its dependencies and how to run it. They draw the app icon (`src/app/icon.svg`) beside the title and tagline, set in the vendored Inter (`src/app/font-assets`, SIL Open Font License) and converted to paths, so they render the same without the font installed. Colours follow the `--kh-*` tokens in `src/app/globals.css`. These banners are archived from the earlier README layout. To change the title, tagline or colours, edit the script and rerun it; do not edit the SVGs by hand.

## Replacing screenshots

For replacements, use a dedicated synthetic account and the bundled sample wiki, build production output, wait for content to finish rendering, inspect every image, and update both READMEs and the metadata. These screenshots are project documentation covered by the repository license.
