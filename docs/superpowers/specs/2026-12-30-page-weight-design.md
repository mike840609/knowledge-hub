# What a page sends, what its first use waits for, and what a key costs

December 30, 2026

The browser's half of the review that `2026-12-30-list-read-batching-design.md` covers on the server.

## Baseline

The production build at `aec0739`, with the same synthetic data as the server's half.

- **Every workspace page starts with 306 KB of scripts** (gzip; 952 KB unpacked), before anything of its own. Among them are the
  Markdown parser and the discussion list, for a badge, a constant and one error class that the shell takes from their modules.
- **A page fetches the pages behind its links in advance**, one request for each link in view: 31 on Tasks, 26 on Sources, 21 on
  Shares, 15 on Home. Most of those pages have no loading screen, and all that comes back for one of them is its own address.
- **The first opening of a part that is fetched on demand takes a third of a second**: the side preview, the share and move dialogs, the
  small graph under Links. The code is there after a few milliseconds. React waits.
- **So does opening a document**, wherever it is opened from: 390 to 510 ms at 20 Mbit/s and 40 ms. The document is here after 130 to
  200 ms, behind its loading screen, and React waits again.
- **A self-hosted server compresses no JSON.** A tree of 841 nodes is sent as 237 KB; compressed it is 29.
- **Every document page lays its neighbourhood out on the server** (11 to 74 ms of CPU), for a tab that most readers never open.
- **Each autosave is followed by a read mark** for the version it made: 10 of the 21 requests in 15 seconds of writing.
- **A key takes longer the longer the note is.** With to-dos, tables, lists and links in it, a letter takes 25 ms to show at 12,000
  characters, 64 at 60,000 and 435 at 220,000; in plain headings and paragraphs it takes 17 at 148,000. At 60,000 characters Enter takes
  about 240 ms and deleting a block 360 to 540.

## What stays

- Document text, titles and lists are in the server's HTML, and read without JavaScript.
- The document has a loading screen, and a link shows it at once when it was fetched in advance.
- The Graph page is laid out on the server (2026-09-29 graph design, D7).
- Scripts run by nonce. A part fetched on demand is a chunk of this build, loaded by a script that is already trusted.
- What a touch screen fetches in advance of documents: it has no hover, so it keeps fetching those in view.
- No answer is cached by the browser that was not cached before.

## Design

### Scripts of the shell

What the shell needs from a heavy module moves into a module of its own: `lib/untitled.ts` (the placeholder title),
`review-request.ts` (the request helper and its error) and `lib/when-idle.ts`. The old modules import them.

In a wide window the Inbox shows a discussion beside its list, and that pane brings the reader and the editor of comments. The page now
starts without them. The pane's code is fetched at once when the address names a discussion, otherwise once the browser is idle, and not
at all in a window without a pane. If it cannot be fetched the pane says so and the list goes on working.

`tests/unit/composer-bundle.test.ts` holds the list of what a page must not start with.

### Parts fetched on demand

`onDemand` (`lib/on-demand.tsx`) replaces `next/dynamic` everywhere. `next/dynamic` waits through Suspense, and React keeps a fallback it
has shown for 300 ms, an empty one too. Without a fallback of its own the part suspends into the page's, whose skeleton hides the page.
`onDemand` waits in state: it draws nothing, or what it is given, until the code is here, and then the part.

- A failure to fetch goes to the page's error boundary as before, unless the part has something to say in its place. It is not
  remembered: the next one to ask fetches again.
- `preload()` fetches ahead without drawing.

`tests/unit/lazy-component-suspense.test.ts` refuses `next/dynamic` and `React.lazy`, and fails when React's 300 ms change.

### The document's loading screen

React keeps a Suspense fallback it has shown for 300 ms when what ends it is that the content has arrived. The record of 2026-09-21 found
this, kept the skeleton all the same, and saw nothing in between. **This deviates from it**: React holds nothing that a transition brings.
`PageArrival` (`components/shell/page-arrival.tsx`) uses that.

1. The page function reads nothing. It returns `PageArrival` at once, with the loading screen and, as children, the component that reads.
2. The router puts this first part of the answer in place in a transition of its own, so one loading screen takes over from the other
   without a hold. They are the same screen.
3. Once drawn, the screen asks for the page in a transition. React waits until all of the page is here, and draws it at once.

If React shows the page by itself first, it stays where it was drawn, with what was typed in it. When the browser loads the page nothing
changes: the HTML has the route's own loading screen, and `PageArrival` leaves it alone.

Two things would bring the hold back:

- **The page's scripts are not here when the answer is.** `PageArrival` cannot be drawn then, and the route's loading screen can a moment
  later, so React shows that one. `ScriptsFirst` stands above `loading.tsx` and makes the router wait for them. No loading screen comes later
  for it, because the screen is one of those scripts. It is left out when the browser loads the page, which is when `Accept` names HTML: what
  stands above a loading screen has to be here before any of the page can be used, the sidebar included.
- **An `error.tsx` beside the page**, below `loading.tsx`. The router first hears of its script in the answer, and waits for it behind the
  loading screen. The document's long address had one. The Source's now speaks for the document too, in the same words, as `d/error.tsx`
  has always stood above the loading screen of the short address.

`tests/e2e/reading-loading.spec.ts` stops the page's clock at the click. A document that waits for the hold then never appears.

### Links fetched in advance

- **A link to a document** goes through `DocumentRowLink`, as on Home, Search and Copy for Agent before. It is now also used on Updates,
  Shares, Agents, a task and the Graph page's list, and for the links in and under a document. With a mouse it is fetched after the pointer
  or the focus has rested on it for 120 ms, at most eight in ten seconds, counted together with those of the tree and the sidebar.
- **A link to another page** takes `prefetch` from `pagePrefetch`. Next brings back a page made per request only as far as its loading
  screen. Four have one: a document, a Source's tree, Graph and Profile. The others answer with nothing to show, and waiting for the click
  is as fast: a row on Tasks opens in 60 ms and one on Sources in 62, against 66 and 85 when fetched in advance. A new `loading.tsx`
  belongs in `pagePrefetch` as well.
- **The scripts of the document page** used to arrive with the first of those requests. With a mouse they are now fetched once, on their
  own, when the browser is idle. Without that the first click of a visit waits for them.

`whenIdle` runs nothing in a hidden page, offline, or on a connection that is slow or saves data.

### Creating a document

`/new` creates the document and then replaces itself with it, so the document page is always next. Its scripts and the editor are fetched
while the request that creates the document is under way. The shell used to bring many of them along; without this, now that it does not,
the first document of a visit waits for them after it has been created (839 against 551 ms with cached scripts).

### Graphs

- **On their way to the browser** the edges of a graph are places in its list of nodes (`packGraph`), not pairs of 36-character ids.
- **The small graph under Links is laid out in the browser**, when the tab shows it. **This deviates from D7** of the graph design, which
  keeps the simulation out of the browser. It is the same function with the same result, at most 60 nodes, in a module that loads with
  the tab. It runs in slices of 16 ms, so that a slow machine goes on answering. The Graph page, with up to 1,000 nodes, stays on the
  server.

### JSON from a self-hosted server

`next start` compresses an answer when its type is a string. A route handler's own type reaches the response as a list, so no JSON was
compressed. `next.config.ts` names the type of the eight routes whose answers grow with the library, a discussion or a document; the
handler then leaves it alone. Each is named exactly, never by a pattern: a route that answers with anything else would send two types.
Vercel's CDN compresses JSON itself, so nothing changes there.

### Read marks while writing

A version the page saves itself is the writer's own, and the next one is usually a second away. Such a version is marked read once it has
stood for ten seconds. A mark on its way is given up when a newer version comes. The version a page opens with is marked at once, as
before. A page left within ten seconds of its last save leaves that version unmarked. Nothing is lost by it: for a document written in the
Hub only that a mark exists counts, and opening the document again makes one.

### Typing

What a key costs may depend on the block it is typed in, not on the note around it. Five things did not keep to that.

- **The boxes of to-dos.** ProseMirror keeps a control as long as its key stays the same, and the key held the to-do's position. Every
  letter moved all the to-dos below it, and all their boxes were drawn again. The key now holds what the box shows. Where it stands, the
  box asks when it is pressed.
- **`space-*` and `divide-*`.** Tailwind 3 writes them as `> :not([hidden]) ~ :not([hidden])`. A `~` that names nothing on either side can
  concern any element, so whenever one is put in or taken out, anywhere on the page, Chromium restyles all that comes after it, with
  everything inside: the rest of the note at each Enter. `tailwind.config.ts` makes its own, `> :not([hidden]):not(:first-child)`: the same
  margins and lines with the same weight. The one difference is a hidden first child, which now counts as the first. The one list that
  had one has it last.
- **Rules that hung on the whole page or the whole editor.** `body:has(…)` looked for an open Turn into menu at every key; the toolbar now
  says so with an attribute. ProseMirror gives the whole editor a class while a block is chosen, and two rules hung on it; they now stand on
  the chosen block. `frontend-design-language.md` §3 has the three patterns, and `tests/unit/style-invalidation.test.ts` refuses two of
  them in the compiled stylesheet.
- **A block that goes.** The discussion finds its blocks by a path on each of them (`data-review-path`), and the first change takes all
  the paths away. ProseMirror knows a block again by its text and its decorations. With the paths gone in the same update as a deleted
  block, it knew none of the later ones and drew them all anew, code and diagrams too. The paths now go in a second update, inside the
  same dispatch, before a paint or any other event.
- **What React draws in the note**, wiki links and the corners and diagrams of code blocks, was keyed by its place in a list. When one
  went, all the later ones were drawn anew. Each has a key of its own now.

## What gets slower

- **A first visit straight to a document, with nothing cached:** the editor is ready 55 to 60 ms later (1.09 s against 1.03 s at 20 Mbit/s
  and 40 ms). The compressed tree arrives 140 to 150 ms earlier and is drawn first. The article is on screen as early as before, and tree
  and editor together are ready sooner. With cached scripts the editor is ready about 20 ms earlier.
- **`/new` opened directly with cached scripts:** 50 to 115 ms later, for the same reason. On the visits where React used to hold the new
  document it is 130 ms sooner. From inside the app it is 31 ms faster.
- **The first discussion opened the moment the Inbox shows its list**, with nothing cached: 130 ms later, because its pane is fetched
  then. A second and a half later the difference is 5 ms. The list itself is not later.
- **The first document opened from Home on a very slow connection** (1.6 Mbit/s and 150 ms): 140 ms later after resting on its link, 220 to
  230 when clicked at once. Home used to fetch every document in view, asked for or not. Its list can be used 380 ms sooner there. From
  5 Mbit/s on, and with cached scripts, the document comes sooner too.
- **The Search page:** 1 ms of server time. The scripts of its document links are one more than before and are named with every row.
- **A source tree or the link targets from a self-hosted server on the reader's own machine:** 2 to 3 ms later, the time it takes to
  compress them. Asked for without compression, both builds answer alike. Over a network they arrive sooner.

The tree could be drawn at a lower priority. That would trade the sidebar for the editor on every document page, to help one kind of
visit, so it stays.

## Left as it is

- **The loading screens of Graph and Profile.** React holds them for 300 ms too. To release them, their scripts would have to stand above
  their `loading.tsx`, and the sidebar's links would then bring those scripts to every page, for two pages a visit may never open.
- **A document that the browser itself loads.** Its HTML is complete after 74 to 96 ms, and the article is seen after about 350: the inline
  script React puts into streamed HTML holds the loading screen in the same way. Only a private variable of that script could change it,
  or a page without a loading screen, which would show nothing at all while a long document is read.
- **"Checking links and import warnings…" on a Source's page.** That boundary is what lets the server send the rest of the page first.
- **Formatting a selection in a long note** (Bold: about 135 ms at 60,000 characters, 40 at 12,000). While something is selected, the
  discussion has to know at once where the selection is, and parses the note again after each change.
- **What follows a pause in typing.** The autosave writes the whole note out as Markdown (about 55 ms at 60,000 characters), and the paths of
  the discussion are found again. Neither happens at a key. At 220,000 characters the two hold the page for about 0.2 s each.
- **The other rules with `:has()`.** Together they cost 6 ms for each block put into a note of 60,000 characters.
- **The emoji catalogue** in the document page (11 KB). Splitting it off means taking the popover's focus handling over from its library.
- **What the parser includes and the reader does not use** (8 of 44 KB). There is one parser configuration, on purpose.
- **The discussion on a shared page.** It is part of what that page is for.
- **A 13 KB chunk fetched twice** on a document page, the second time when the browser is idle. Next splits it so.

## Evidence

Counts are in the tests: which modules a page starts with, how many links are fetched in advance, which routes name their type. Sizes and
times are recorded with the verification evidence and stay out of the test gate.
