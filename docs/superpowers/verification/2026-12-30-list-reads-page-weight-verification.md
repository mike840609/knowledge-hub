# Fixed list reads and lighter pages: measurements

Compare `aec0739b`, the merge of #606, with the change described in [Lists read in a fixed number of statements](../specs/2026-12-30-list-read-batching-design.md), which also covers folder syncs, and [What a page sends, what its first use waits for, and what a key costs](../specs/2026-12-30-page-weight-design.md). In every cell the baseline comes first. #607 was merged while this was measured. It changes the footer and the pointer of the search palette. The changed side has it in what was measured after that, where it plays no part: folder syncs, typing, and a server that has just started or was left alone.

Both sides are Next.js 15.5.31 production builds under `next start`, with Node 22.24.0 and MariaDB 10.11.14 on one virtual machine with four cores. Each app has two database connections, as on Vercel. All people and texts are invented. These numbers describe that data and that machine. Nothing was measured on Vercel, on a cold database or with people using the Hub.

## Data

One reader has 1,186 documents in ten Sources: 801 of their own in a tree of 841 nodes, ten agent documents, and 375 files in eight synced folders that ran 36 times. The documents write 7,525 links, and there are 150 task results. Three databases differ in how much the reader discusses.

| | Busy | Few | None |
| --- | ---: | ---: | ---: |
| Discussions on their documents | 64 | 9 | 0 |
| Comments in those discussions | 182 | 22 | 0 |
| Discussions they follow | 50 | 10 | 0 |
| Mentions of them | 30 | 6 | 0 |
| Shares that name them | 20 | 4 | 0 |
| Shares they saved | 20 | 4 | 0 |
| Links they made, open to anyone and to named people | 19, 15 | 6, 2 | 2, 0 |

## Statements

A relay in front of MariaDB reads its protocol and counts what one warm request sends and gets back. Statements are counted apart from the timings.

| Route | Busy | Few | None | Read from the database, busy (KB) |
| --- | ---: | ---: | ---: | ---: |
| Home | 1,727 → 54 | 456 → 54 | 102 → 27 | 2,837 → 502 |
| Unread list | 1,635 → 34 | 364 → 34 | 10 → 7 | 2,485 → 246 |
| Inbox | 1,027 → 32 | 234 → 33 | 10 → 7 | 1,526 → 204 |
| Unread count | 998 → 27 | 222 → 27 | 9 → 7 | 1,462 → 154 |
| Inbox, mentions only | 889 → 29 | 208 → 30 | 8 → 6 | 1,335 → 154 |
| Shares → Shared with me | 698 → 34 | 162 → 34 | 19 → 13 | 959 → 174 |
| Shares → My shares, Discussions | 554 → 25 | 130 → 25 | 15 → 11 | 812 → 153 |
| Discussion of one document, its owner | 162 → 11 | 27 → 11 | 11 → 8 | 140 → 62 |
| Discussion of one document, through a link | 163 → 12 | 28 → 12 | 12 → 9 | 141 → 63 |
| Favourites, recent and unread of a Workspace | 79 → 7 | 79 → 7 | 79 → 7 | 115 → 20 |
| Updates | 56 → 16 | 56 → 16 | 56 → 16 | 121 → 96 |
| A document, five kinds | 35–38 → 32–35 | 35–38 → 32–35 | 35–37 → 32–34 | 713–1,208 → 650–974 |
| A Source's tree | 18 → 15 | 18 → 15 | 18 → 15 | 492 → 255 |
| Side preview | 33 → 27 | 33 → 27 | 33 → 27 | 646 → 642 |
| Share links of a document | 20 → 15 | 20 → 15 | 20 → 15 | 15 → 14 |
| Links to hand over with a mention | 17 → 9 | 17 → 9 | 17 → 9 | 17 → 9 |

Ten more routes send two or three statements fewer: a shared document, a shared folder, a share opened in the Hub, two Sources’ pages, a sync run, share counts, shared folders, mention candidates and the state of a saved share. The other 25 routes send as many as before.

The statements of every route were counted again on the finished code: the numbers are the same. Which kinds of entries a reader has can add statements; how many there are of a kind cannot. The databases above hold no proposals to share. Two of them add two statements to Home and to the unread list.

#609 was merged after this. It reads what a share link opens in one read-only snapshot, which takes three statements. With it a shared document sends 13, a shared folder 17 and a share opened in the Hub 23, which is what they sent before this change or one more (12, 17 and 22). The other 53 routes send as many as before that merge, with the busy and with the few data.

### A whole visit

A page costs more than its own request. The shell asks for the badge, the shortcuts and the tree, and links are fetched in advance. Count from the start of a visit in a new 1440 × 900 window until the browser has been quiet for a second and a half, with the busy data.

| Page | Statements | Pages fetched in advance |
| --- | ---: | ---: |
| Document | 2,996 → 142 | 13 → 2 |
| Home | 2,846 → 113 | 15 → 1 |
| Inbox | 2,122 → 97 | 6 → 1 |
| Shares | 1,746 → 101 | 21 → 3 |
| Updates | 1,199 → 75 | 17 → 1 |
| Agents | 1,136 → 76 | 19 → 1 |
| Sources | 1,100 → 70 | 26 → 1 |
| Graph | 1,100 → 70 | 6 → 0 |
| Tasks | 1,099 → 69 | 31 → 2 |
| Search | 1,099 → 69 | 7 → 1 |
| Copy for Agent | 1,097 → 67 | 8 → 1 |

## Response times

Send one request at a time and time it from the start of the fetch to the last byte of its body. Warm each route up four times on each build, then alternate the builds, changing which goes first. Take 40 requests per build and route on the same machine and 20 with a delay, or ten where the baseline needs more than a second and a half. All of them were answered with status 200 and none was left out. Medians and p95 use the nearest rank.

The delay is added by the relay: every packet waits 1 ms each way, so each statement takes 2 ms longer. A database on another machine behaves like this.

Then start all processes again with the ports and relays of the two builds exchanged, and repeat. Where a cell has two lines, the second is this second session. The machine itself was faster by then, so compare within a line.

| Median (ms) | Busy | Few | Few, 2 ms away | Busy, 2 ms away |
| --- | ---: | ---: | ---: | ---: |
| Home | 445 → 91<br>322 → 78 | 187 → 83<br>100 → 59 | 1,104 → 172<br>1,032 → 151 | 4,771 → 214 |
| Unread list | 339 → 34<br>275 → 32 | 109 → 26<br>61 → 18 | 1,052 → 114<br>1,002 → 108 | 4,630 → 127 |
| Inbox | 286 → 42<br>180 → 35 | 91 → 29<br>42 → 17 | 677 → 114<br>651 → 105 | 2,805 → 116 |
| Inbox, mentions only | 191 → 34<br>174 → 33 | 66 → 25<br>37 → 17 | 605 → 104<br>579 → 97 | 2,457 → 102 |
| Unread count | 212 → 27<br>170 → 25 | 59 → 20<br>39 → 15 | 652 → 93<br>627 → 84 | 2,826 → 98 |
| Shares → Shared with me | 172 → 43<br>126 → 36 | 68 → 36<br>56 → 32 | 469 → 112<br>448 → 102 | 2,024 → 129 |
| Shares → My shares | 157 → 49<br>109 → 39 | 74 → 39<br>48 → 30 | 375 → 86<br>356 → 77 | 1,604 → 102 |
| Shares → Discussions | 142 → 38<br>102 → 33 | 57 → 31<br>48 → 28 | 376 → 80<br>357 → 76 | 1,594 → 103 |
| Discussion of one document, its owner | 41 → 16<br>32 → 12 | 14 → 11<br>8.8 → 8.1 | 86 → 40<br>80 → 38 | 457 → 43 |
| Discussion of one document, through a link | 46 → 17<br>33 → 14 | 15 → 12<br>10.4 → 9.0 | 91 → 45<br>84 → 41 | 464 → 48 |
| Favourites, recent and unread of a Workspace | 30 → 10<br>19 → 7.0 | 25 → 9.2<br>18 → 7.5 | 234 → 28<br>228 → 27 | 224 → 26 |
| Updates | 70 → 51<br>65 → 48 | 90 → 65<br>53 → 45 | 214 → 93<br>191 → 75 | 210 → 90 |
| A document with 30 discussions, or 3 | 78 → 67<br>67 → 53 | 92 → 74<br>64 → 54 | 116 → 91<br>105 → 80 | 133 → 104 |
| A document with 60 versions | 77 → 63<br>67 → 53 | 86 → 71<br>75 → 62 | 116 → 95<br>98 → 80 | 127 → 106 |
| A document of 700 sections | 236 → 233<br>197 → 194 | 237 → 238<br>224 → 216 | 282 → 256<br>241 → 230 | 280 → 278 |
| A Source's tree | 31 → 23<br>23 → 18 | 32 → 25<br>25 → 19 | 53 → 42<br>48 → 39 | 56 → 44 |
| Graph | 119 → 99<br>108 → 88 | 137 → 116<br>105 → 86 | 150 → 137<br>122 → 104 | 155 → 135 |
| Links to hand over with a mention | 10.1 → 8.5<br>5.8 → 5.2 | 8.0 → 6.8<br>5.9 → 4.6 | 54 → 31<br>53 → 31 | 49 → 28 |

The slow answers got steadier too. For somebody who discusses a little, with the database 2 ms away, the p95 of Home went from 1,132 to 188 ms (1,080 to 165 in the second session), and that of the unread count from 663 to 97 ms (643 to 91).

## Scripts and first use

### Scripts

The gzip size of every script a page loads first, from the manifests of the two builds.

| Page | Before (KB) | After (KB) |
| --- | ---: | ---: |
| The shell alone | 306 | 237 |
| Inbox | 421 | 267 |
| Sources | 342 | 276 |
| Shares | 330 | 267 |
| New document | 329 | 289 |
| Home | 324 | 256 |
| Search | 322 | 259 |
| Tasks | 319 | 250 |
| Copy for Agent | 318 | 250 |
| Document | 402 | 407 |
| Share opened in the Hub | 336 | 340 |
| Shared page, `/s/` | 278 | 278 |

A document draws with the parser and the discussions, so its page keeps them. #609 was merged after this. Its image upload adds 3 KB to a document and to a new document, and 1 KB to Home.

### The first opening of a part that is fetched on demand

From the action to what the reader asked for, the first time it is used in a page that has been open for a second and a half. Ten openings per cell, medians in milliseconds with the p95 in brackets. The builds took turns. The second line is a second session with the ports of the two builds exchanged. The first was measured before the last part of the change, the document's loading screen, which nothing here waits for.

| Opened for the first time | Network not limited | 20 Mbit/s and 40 ms | Not limited, scripts cached |
| --- | ---: | ---: | ---: |
| Side preview, until its document is there | 368 (377) → 103 (131)<br>387 (444) → 131 (169) | 374 (412) → 171 (194)<br>384 (403) → 195 (214) | 374 (388) → 102 (135)<br>379 (402) → 104 (137) |
| Share dialog | 321 (328) → 29 (34)<br>325 (340) → 35 (44) | 323 (331) → 79 (83)<br>329 (330) → 89 (92) | 323 (329) → 30 (35)<br>326 (330) → 29 (36) |
| Small graph under Links | 312 (324) → 94 (112)<br>321 (326) → 101 (135) | 314 (325) → 112 (145)<br>322 (326) → 119 (141) | |
| Search palette, until its first preview | 64 (71) → 61 (65)<br>76 (91) → 65 (86) | 133 (153) → 119 (130)<br>133 (152) → 129 (138) | 36 (51) → 37 (57)<br>32 (78) → 33 (41) |

The palette was never held, because its preview is fetched while the search is still being answered. The small graph now includes the time to lay it out, which the server used to spend.

### Opening a document

From the click on a document in a list to its text on the screen, in a browser that has nothing cached except in the last column. The page is watched frame by frame. Ten openings per cell with the data of somebody who discusses a little, medians in milliseconds. The builds took turns, and which went first changed from row to row. A second line is a second session with the ports exchanged.

| From, on what connection | Clicked at once | After resting on it for 250 ms | Clicked at once, everything cached |
| --- | ---: | ---: | ---: |
| Search, 20 Mbit/s and 40 ms | 514 → 198<br>530 → 209 | 164 → 142 | 166 → 151<br>184 → 164 |
| Home, 20 Mbit/s and 40 ms | 392 → 210<br>400 → 232 | 400 → 187 | 417 → 187<br>402 → 180 |
| Shares, 20 Mbit/s and 40 ms | 469 → 241<br>457 → 223 | 457 → 224 | 455 → 201 |
| Search, 5 Mbit/s and 80 ms | 704 → 321 | 364 → 233 | 219 → 212 |
| Home, 5 Mbit/s and 80 ms | 406 → 337 | 407 → 246 | 399 → 231 |
| Search, 1.6 Mbit/s and 150 ms | 1,118 → 555 | 1,014 → 492 | 446 → 284 |
| Home, 1.6 Mbit/s and 150 ms | 381 → 610<br>358 → 575 | 382 → 520 | 378 → 305 |
| Search, 20 Mbit/s, database 6 ms away | 656 → 244 | 464 → 237 | |
| Home, 20 Mbit/s, database 6 ms away | 388 → 262 | 408 → 277 | |
| Search, 20 Mbit/s, database 20 ms away | 5,221 → 551 | 4,875 → 532 | |
| Home, 20 Mbit/s, database 20 ms away | 2,205 → 590 | 1,906 → 568 | |

Three things work together here. React no longer holds a document that is ready: with its scheduler recorded, none of 24 openings waited for its 300 ms. A link is fetched when the pointer rests on it, and the page's scripts are here before the click. And with the database further away, the badge and the pages fetched in advance used to hold both connections when the click came.

The two cells that got worse are under "What got slower". The Graph page is held as before when it is opened from the sidebar (420 to 480 ms on both builds).

When the browser itself loads the document's address nothing was meant to change. Two rounds at 20 Mbit/s and 40 ms, until the article is visible: 169 → 178 and 160 → 164 ms with nothing cached, 373 → 349 and 369 → 355 with the scripts cached.

### First visits

From the start of a visit in a new window, at 20 Mbit/s and 40 ms, until React has taken the list over or the editor can be typed in. Ten visits per cell, 14 for the editors. Here too the first line is from before that last part of the change, and the second is the finished build.

| Until this can be used | Nothing cached | Scripts cached |
| --- | ---: | ---: |
| Home, its list | 615 (690) → 490 (531)<br>593 (682) → 478 (499) | 273 (317) → 234 (273)<br>326 (400) → 265 (297) |
| Search, its results | 491 (501) → 443 (501)<br>504 (574) → 457 (482) | 219 (242) → 216 (233)<br>250 (317) → 240 (277) |
| Shares, its list | 592 (612) → 514 (531)<br>565 (632) → 511 (552) | 286 (316) → 235 (288)<br>233 (387) → 275 (329) |
| Inbox, its rows | 907 (973) → 887 (930)<br>943 (959) → 872 (929) | |
| `/new`, the editor of the new document | 1,404 (1,626) → 1,167 (1,227)<br>1,335 (1,534) → 1,128 (1,178) | 594 (982) → 646 (863)<br>518 (581) → 632 (675) |
| A document, its editor | 1,027 (1,062) → 1,085 (1,134)<br>1,034 (1,126) → 1,089 (1,173) | 488 (530) → 460 (486)<br>527 (655) → 509 (599) |

Both lines of the Inbox are from the second session. A new document made from inside the app, with the button on Home, has its editor after 484 → 453 ms (16 each, scripts cached).

With the processor slowed four times and nothing cached, eight visits each, medians in milliseconds:

| | First paint | Loaded | Task time beyond 50 ms, summed over the visit |
| --- | ---: | ---: | ---: |
| Home | 304 → 252<br>352 → 268 | 675 → 590<br>745 → 612 | 642 → 627<br>683 → 676 |
| Search | 240 → 240<br>260 → 256 | 584 → 533<br>600 → 589 | 439 → 416<br>455 → 480 |
| Inbox | 172 → 160<br>192 → 168 | 572 → 430<br>592 → 459 | 524 → 409<br>581 → 451 |
| Graph | 240 → 212<br>304 → 268 | 699 → 624<br>826 → 681 | 769 → 764<br>1,056 → 881 |

Some of the work moves behind the load, because the scripts of a document are fetched once the browser is idle. Long tasks after the load went from 647 to 710 ms on Home (772 to 838 in the second session) and from 331 to 330 ms on the Inbox (417 to 598).

## Writing

Counts are for one request, times the median of repeated ones. The long document has 117,449 characters.

| Request | Statements | Read from the database (KB) | Time (ms) |
| --- | ---: | ---: | ---: |
| Create a short document | 21 → 20 | 481 → 41 | 72 → 64 |
| Create a long document | 23 → 22 | 481 → 41 | 230 → 207 |
| Mark a short document read | 18 → 15 | 14 → 10 | |
| Mark a long document read | 18 → 13 | 243 → 9 | 28 → 13 |
| Mark a document’s discussions read | 10 → 9 | | |
| Autosave a short document | 21 → 21 | 16 → 16 | |
| Autosave a long document | 23 → 23 | 245 → 245 | 375 → 268<br>250 → 155 |

- **Saving a long document.** Twelve saves, twice: 254 → 151 and 270 → 152 ms, with 258 → 151 and 269 → 155 ms of CPU. Parsing its Markdown took 177 → 90 and 191 → 91 ms of that.
- **Fifteen seconds of writing.** 31 words on both builds. 21 requests become 13: ten autosaves, ten read marks and one question for the discussions, against twelve autosaves and that question. 381 statements become 260, and 295 KB read from the database 202.

## Typing

A window of 1440 × 900 and an idle machine. Each time is from the key to the frame that shows it. The mixed notes repeat one section: a heading, two paragraphs with links, a nested list, two to-dos, a quote, a table and, in every fifth, a code block.

80 letters in a paragraph, one every 90 ms; three rounds, the build that goes first changing. Median / 95th percentile / longest: the middle one of the three medians and of the three percentiles, and the longest of all 240 keys.

| Note | Characters | Elements | Time (ms) | Long tasks meanwhile (ms) |
| --- | ---: | ---: | ---: | ---: |
| 2 mixed sections | 1,264 | 166 | 12.3 / 18.5 / 38 → 6.7 / 12.5 / 29 | 0 → 0 |
| 20 mixed sections | 12,099 | 1,282 | 25.3 / 34.9 / 65 → 9.3 / 19.0 / 65 | 53 → 0 |
| 100 mixed sections | 60,835 | 6,269 | 63.5 / 110 / 424 → 21.7 / 40.8 / 116 | 3,257 → 404 |
| 360 mixed sections | 221,775 | 22,545 | 435 / 866 / 1,751 → 55.2 / 145 / 498 | 15,827 → 914 |
| 1,000 plain paragraphs | 30,889 | 1,000 | 10.8 / 17.0 / 59 → 8.8 / 15.7 / 52 | 0 → 0 |
| 700 headings and paragraphs | 147,602 | 1,402 | 17.3 / 21.1 / 67 → 14.7 / 18.8 / 78 | 58 → 68 |

Medians of other keys: at 12,099 characters the slower one of two rounds, at 60,835 the middle one of three. A paragraph was chosen three times on each build, and deleted and brought back 15 times.

| | 12,099 characters (ms) | 60,835 characters (ms) |
| --- | ---: | ---: |
| A letter in a heading | 61.5 → 20.3 | 259 → 54.6 |
| A letter in a to-do | 22.6 → 9.7 | 77.5 → 21.8 |
| A letter in a list | 23.7 → 11.1 | 87.5 → 22.9 |
| A letter in a table | 28.7 → 16.6 | 92.9 → 29.6 |
| A letter in code | 23.5 → 12.2 | 76.2 → 28.2 |
| Backspace | 23.7 → 10.5 | 87.4 → 18.7 |
| Enter and Backspace | 60.4 → 20.3 | 243 → 35.0 |
| `/` and Escape | 33.5 → 19.2 | 109 → 44.8 |
| Undo and redo | 31.3 → 19.3 | 93.8 → 39.9 |
| Escape, which chooses a paragraph | 63 → 26 | 176 → 31 |
| Backspace, which deletes it | 111 → 45 | 442 → 113 |
| Undo of that | 117 → 35 | 377 → 96 |
| Shift and an arrow | 23.4 → 25.2 | 33.0 → 27.0 |
| Tab from cell to cell | 30.2 → 25.2 | 48.0 → 46.2 |
| Bold on and off | 41.9 → 42.3 | 139 → 134 |

Shift and an arrow, measured by itself four times on each build at 12,099 characters, takes 19.6 to 23.3 against 17.8 to 21.5 ms.

**The causes**, in the note of 60,835 characters:

- One letter used to take out and put in 400 elements, the boxes of 200 to-dos. It now changes a text and nothing else in the note.
- Putting one block into a still copy of the note takes 129 to 140 ms of style. Without the 21 rules of the stylesheet that have a `+` or a `~` it takes 6.5 to 7.2, and with any single one of the 13 that `space-*` and `divide-*` made, 114 to 133 again. Other spellings of that rule, two runs each: `:not(:first-child)` 12.9 and 34.7 ms, `:not(:last-child)` 12.2 and 35.1, `:nth-child(n + 2 of …)` 39.9 and 41.1, `* + *` 138 and 133, Tailwind's own 141 and 148.
- Setting the class `ProseMirror-hideselection` on the editor took 170 ms, and taking it away 179. Each of the two rules under it was enough for that. With the rules on the chosen block it takes 0.8 and 0.5.
- Deleting one paragraph used to take 738 blocks out of the page and put new ones in. It now takes out one.

**An input method.** 80 Chinese words composed on each build, eight in a paragraph, a heading, a list, a to-do and a table of the notes of 12,000 and of 60,000 characters. No composition was broken off, and the saved text is right on both. A step of a composition shows after 21 to 25 → 9 to 14 ms in the shorter note and 64 to 77 → 21 to 27 in the longer one.

**The same look.** 44 pages at 1440 and at 390 pixels, each drawn twice at the same moment, under the stylesheet with Tailwind's own `space-*` and `divide-*` and under the new one: of 77,440 elements, 6,585 of them in such a list, none has another box, margin or border. With one rule left out on purpose the comparison reported 120 on two pages.

## Folder sync

One Source goes through nine syncs: a first import of 1,000 notes of about 4 KB in 60 folders with 100 images, and then the change each row names. Each build syncs a Source of its own through the application services, on two connections, with the relay in between. The builds took turns, five rounds on the same machine and three with the database 2 ms away. Medians, with the longest in brackets.

| Apply | Statements | Read from the database (MB) | Time (ms) | Time, 2 ms away (ms) |
| --- | ---: | ---: | ---: | ---: |
| First import | 498 → 53 | 12.6 → 9.0 | 3,804 (5,073) → 3,842 (4,502) | 4,895 (5,239) → 3,607 (4,054) |
| Nothing changed | 28 → 21 | 15.3 → 5.1 | 288 (351) → 131 (138) | 354 (355) → 158 (192) |
| 10 notes changed | 170 → 35 | 19.2 → 5.2 | 414 (511) → 195 (212) | 860 (879) → 279 (281) |
| The first note of every folder gone | 1,509 → 25 | 15.5 → 4.9 | 750 (1,162) → 137 (146) | 4,639 (4,732) → 197 (199) |
| Nothing changed after that | 1,028 → 21 | 15.1 → 4.8 | 680 (710) → 135 (141) | 3,238 (3,275) → 159 (179) |
| Every note changed | 14,191 → 84 | 31.3 → 13.4 | 8,511 (10,708) → 3,527 (4,074) | 43,841 (44,149) → 3,141 (3,517) |
| Top folder renamed | 13,131 → 44 | 24.9 → 6.4 | 5,795 (6,061) → 324 (344) | 38,110 (38,479) → 440 (471) |
| Half of the notes removed | 3,965 → 29 | 17.0 → 3.2 | 1,750 (2,014) → 167 (184) | 11,859 (11,889) → 248 (248) |
| That half back | 3,966 → 29 | 19.1 → 5.1 | 2,197 (2,339) → 196 (208) | 11,887 (12,142) → 259 (264) |

What is left where many notes are written is mostly the reading of each for its links, before anything is locked. The transaction itself, which holds the Source and its Workspace, was timed in runs of their own: three on the same machine and two with the database 2 ms away.

| The locks are held | Time (ms) | Time, 2 ms away (ms) |
| --- | ---: | ---: |
| First import | 713 (731) → 473 (538) | 1,912 (2,046) → 686 (715) |
| 10 notes changed | 261 (312) → 110 (133) | 669 (767) → 216 (219) |
| Every note changed | 4,245 (5,883) → 480 (520) | 40,288 (42,545) → 790 (796) |
| Top folder renamed | 5,116 (5,734) → 260 (267) | 38,187 (38,336) → 441 (464) |
| Half of the notes removed | 1,087 (1,128) → 136 (152) | 11,659 (11,752) → 224 (240) |

- **Upload.** The 1,000 notes of the first import go up in 50 requests: 2,250 → 350 statements, 1,584 (1,639) → 462 (498) ms, and 6,805 (6,837) → 1,296 (1,324) with the database 2 ms away.
- **Creating the import and Finalize** send the 11 to 12 and 23 to 27 statements they sent before. Finalize took 666 (812) → 721 (762) ms for the first import, and 653 (712) → 665 (823) with the database 2 ms away. Its 1,000 pauses take 1.3 ms in all when nobody is waiting.
- **One flat folder.** Each change used to number all its siblings again. With 1,000 short notes in one folder, three rounds on the same machine, renaming that folder takes 11,538 → 43 statements and 22,943 (24,061) → 235 (268) ms.
- **The batch of an `UPDATE`.** 1,000 rows with a value each: 32.5, 29.5, 28.3 and 37.5 ms in batches of 50, 100, 200 and 500, and 132 ms one by one.

## One thread

A timer that should fire every 2 ms notes how long it could not. Beside the import, somebody else sends a request of 27 statements every 100 ms. It is timed from the moment it was due, so one that cannot even start counts as waiting. 1,000 notes of about 4 KB, two connections, three rounds of each build in turn; the cells give the range of the three. The rows with 5,000 notes are one run of each build. The graph and the export had nobody beside them: three and two runs of each build, on a space of 5,000 notes.

| | Longest hold (ms) | The other request, median (ms) | The longest of them (ms) |
| --- | ---: | ---: | ---: |
| First import, Apply | 3,006–3,653 → 60–83 | 1,244–1,513 → 86–111 | 3,002–3,664 → 133–150 |
| First import, Finalize | 330–416 → 56–64 | 59–113 → 16–24 | 263–354 → 24–39 |
| Every note changed, Apply | 2,938–3,441 → 44–57 | 58–374 → 84–121 | 2,912–3,439 → 140–183 |
| Every note changed, Finalize | 170–277 → 76–98 | 16–48 → 13–15 | 206–271 → 80–123 |
| First import of 5,000 notes, Apply | 17,905 → 254 | 7,621 → 101 | 18,055 → 323 |
| All 5,000 notes changed, Apply | 16,833 → 203 | | 16,915 → 282 |
| 5,000 notes, Finalize | 868–1,527 → 196–403 | | |
| Layout of the Graph page, 1,000 nodes | 1,360–1,846 → 57–75 | | |
| Export of the space, 18 MB | 944–1,035 → 70–101 | | |

The export itself takes 1,496 and 1,525 → 520 and 552 ms, because the checksums are no longer computed in JavaScript. The layout takes as long as before, 1,360 to 1,846 against 1,553 to 1,817 ms.

## A server that has just started, or was left alone

A new `next start` for each sample, seven for each build and route in turn, with the "few" data on the same machine. The first request comes 0.3 s after the server is ready.

| Median (ms) | First answer | Second | Third |
| --- | ---: | ---: | ---: |
| `/api/health` | 229 → 221 | 9 → 9 | 6 → 6 |
| Home | 626 → 530 | 196 → 123 | 149 → 93 |
| A document | 616 → 556 | 168 → 132 | 137 → 108 |

In a profile of the first Home, about half of the busy time is the loading of modules. The parts that Home does not use, the Markdown and YAML parsers, are 13 ms of it.

After a minute without a request the pool has closed its connections. The next page then makes new ones, and the process itself is slower after resting. With the database 2 ms away, both processes started anew and warmed alike, medians of five or six pauses of 62.5 s:

| Median (ms) | After a pause | Connections open |
| --- | ---: | ---: |
| Home | 1,166 → 235 | 1,123 → 195 |
| A document | 275 → 208 | 193 → 146 |
| Inbox | 63 → 59 | 33 → 35 |

By itself, 40 times each: two reads at once on an empty pool have their connections after 13.3 and 25.8 ms when each connection sets its time zone twice, and after 11.0 and 20.8 when it does so once. With 10 ms there and back it is 50.0 and 99.2 against 39.7 and 78.4 (20 times each).

## Pressing everything

On 33 pages, everything that opens, folds, filters or switches was pressed or typed into once: 379 presses on each build. One took more than 200 ms on each, 240 and 248 ms, both in the document of 700 sections, and 36 → 30 took 100 or more. Nothing else to fix came out of it.

## What got slower

- **The first document opened from Home on a very slow connection**, 1.6 Mbit/s and 150 ms, with nothing cached: 381 → 610 and 358 → 575 ms when clicked at once, 382 → 520 after resting on its link. Home used to fetch every document in view, asked for or not. Its list can be used sooner there, 2,792 → 2,409 ms. With cached scripts, and from 5 Mbit/s on, the document comes sooner too.
- **The first discussion opened the moment the Inbox shows its rows**, with nothing cached: 86 (108) → 218 (282) ms, because the pane is fetched then. Opened a second and a half later it takes 91 → 96.
- **`/new` opened directly with cached scripts:** 594 → 646 and 518 → 632 ms. The compressed tree is here before the new document and is drawn first. The baseline varies: in a run of 16 React held the document in 12 visits, and the medians were 859 → 730.
- **The editor on a first visit straight to a document**, with nothing cached: 1,027 → 1,085 and 1,034 → 1,089 ms, for the same reason. The tree is drawn after 1,115 → 943 and 1,104 → 929 ms, and both are ready after 1,127 → 1,103 and 1,117 → 1,088.
- **The Search page on the server:** 27.8 → 28.8 ms, with the same statements (150 requests from two processes each). Each result names the scripts of its link, and with one more their list passes the length from which React sends it in a piece of its own. Sources, Tasks, Copy for Agent and quick search stay within 0.3 ms.
- **Compressing on the reader's own machine**, where no network gives the time back: 13.9 → 16.6 ms for the link targets and 10.3 → 13.4 for a Source's tree (120 requests each). Asked for without compression they take 13.9 → 14.1 and 10.3 → 10.6.
- **The document page** loads 5 KB more script.
- **An import beside other people's requests**, because they go first now. With ten requests a second beside it, Apply of the first import of 1,000 notes took 3,647 to 4,423 ms and takes 3,939 to 4,859. By itself it takes as long as before.

## Sizes

What a self-hosted server sends for one request, with the busy data. JSON used to go out as it is. Vercel compresses JSON itself, so there these numbers do not change.

| Answer | Unpacked (KB) | Sent (KB) |
| --- | ---: | ---: |
| Graph page | 1,617 → 1,060 | 176 → 140 |
| Home | 587 → 586 | 53 → 52 |
| A document of 700 sections | 994 → 994 | 52 → 52 |
| A Source's tree | 237 → 237 | 237 → 29 |
| Link targets | 219 → 219 | 219 → 25 |
| Discussion of one document, its owner | 70 → 70 | 70 → 5.5 |
| Discussion of one document, through a link | 44 → 44 | 44 → 5.0 |
| Inbox | 68 → 68 | 68 → 10 |

The unread mark of a document page asks a route of its own, `/api/review-notifications/unread-threads`, in place of the whole unread list. With the busy data that is 3 statements against 34, and 10 KB against 91.

## Company sign-in

With two connections to MariaDB, one transaction adds a row that names a person and stays open. An `UPDATE` of that person's row that changes nothing then waits for it: 2,304 ms, against 9 ms when nothing is open. Every request made with a company session used to begin with such an `UPDATE`. It now begins with one read, and writes only what differs.

## Compared before choosing

- **Updates.** 20 runs of 3,000 changes each, median of five. One grouped count and a `UNION ALL` of the first rows took 136 ms where 40 statements took 222 and one window over every change 167. Asked for unread changes only, the window was the fastest of the three (205 against 289 ms), but the page opens on all changes.
- **Pages without a loading screen.** Time from a click on a link to the heading of the next page, with and without fetching it in advance: 66 against 60 ms on Tasks and 85 against 62 on Sources. With 150 ms added to every request it is 220 against 210 and 235 against 214. Nothing is gained by asking first.
- **The links of a Workspace.** 1,186 documents and 7,525 links: resolving them takes 0.9 ms in place of 2.8, and the graph around one document 2.1 in place of 3.7. Both versions gave the same graph for 3,000 generated libraries with 138,322 edges.
- **The small graph's layout.** 11 ms for 15 nodes, 67 to 74 for 60, and about a second for 1,000, on one core. The server no longer spends it on a document page. The Graph page keeps it.

## Correctness and reproduction

- **The same answers.** Reseed the three databases, then ask both builds for the same 56 routes. On all three, the 26 API routes gave the same status, address, type, cache header and body, byte for byte. The 30 pages gave the same visible HTML and the same data for React, except for what the change is about:
  - `prefetch` settings, and the mark on a link that is fetched when the pointer rests on it;
  - the links of the Graph page as places instead of ids, and the positions of the small graph, which the browser now computes. The documents on the Graph page stand where they stood;
  - the loading screen's new wrapper around a document, with the ids React derives from it, and a second, hidden copy of that screen that a Source's page no longer sends.

  As a check of the comparison itself, four pages asked for at another address were all reported. The API routes were asked again on the finished code, and gave the same. So did the ZIP export of the three spaces: 1,187, 1,323 and 1,498 files, each with the same name, place, bytes, date and compression.
- **The same judgement.** `tests/integration/list-reads-judgement.test.ts` puts links in 22 situations: open, named, expired, revoked, on or in something archived, asked about a document outside their folder, made by somebody who has left or does not own the document, and more. For four viewers each, a judgement made from rows read together has to equal the one made from the database for that link alone.
- **A fixed number.** `tests/integration/list-read-statements.test.ts` counts the statements a real connection carries for each list with two entries and with five, and requires the same number.
- **The same syncs.** 87 random histories of folder syncs ran on both versions, one after the other: 77 of 41 syncs that start from 20 notes, and ten of 11 or 13 syncs that start from 520 and make up to 150 changes at a time. 37 of the 87 ran on the finished code. After each of the 3,277 syncs the whole Source was compared: every node's path, identity, parent, place among its siblings, status, entry and revisions, the links, the images, the record of what changed, and which times had moved. All were the same, also the 353 syncs that were refused. Together they create 9,228 notes, move 4,309, revise 2,681, archive 2,769 and restore 1,425.

  As a check of the comparison itself, ten faults were put into the new code one at a time. Eight were reported. The other two change nothing the database shows: numbering the group that a node left matters only where older data has gaps, and the new id of an image that is already there is ignored.
- **A sync in batches.** `tests/integration/folder-sync-batches.test.ts` compares one sync of many changes with one sync for each change, and with a first import of the resulting folder. `folder-sync-statements.test.ts` requires the same statements for 18 notes as for 3 in every kind of change.
- **Turns for others.** Unit tests count how often somebody else would have got the thread: after each note in Finalize and in Apply, and after each tick of a layout, which has to give the coordinates it gave before.
- **No hold.** `tests/e2e/reading-loading.spec.ts` stops the page's clock at the click on a document. A document that waits for the 300 ms then never appears. 40 of 40 runs pass; without `PageArrival` 13 of 16 failed.
- **Compression.** The routes named in `next.config.ts` answer with one `Content-Type`, compressed when asked, and with the same bytes once unpacked. A 404, 400, 405 and `HEAD` answer as before, the site password's 401 keeps `text/plain`, and the ZIP export keeps `application/zip`. `tests/e2e/zz-json-compression.spec.ts` asks for the tree, the link targets and the export.

### Test runs

On the finished code, `43c6e51`:

- **Unit:** 8,493 passed, 3 skipped. **Integration:** 1,444 passed, 1 skipped. Typecheck, lint, `make check-project` and the build end without an error. The build prints the two warnings about `jose` it printed before.
- **End to end**, in the four groups CI uses: 897 passed, 9 skipped, 2 failed. A run at `415ad29` had 896, 9 and 3. The cause of each failure is there on `aec0739b` too:
  - `zz-toggle-title-link.spec.ts:118`, "follows the link without toggling the disclosure, and the keyboard reaches it", opens `example.com`. The network of this machine refuses it.
  - `document-composer-navigation.spec.ts:307`, "Upload .md is a focusable button that opens the file picker", starts to listen for the picker right before it presses Enter. It failed in 6 of 20 runs on the baseline and in 9 of 20 on the change. With the listener 100 ms earlier it failed in none on either.
  - `zz-editor-notion-keys.spec.ts:46`, "a mark ends at its closing delimiter, and typographic replacements undo with one Backspace", failed in the earlier run only. It presses Control+End within 20 ms of focusing the editor, while ProseMirror's own timer is still to set the selection. It failed in 9 of 20 runs on the baseline and in 12 of 20 on the change.
- **Hidden first children.** The new `space-*` and `divide-*` count a hidden first child as the first. During the last run the pages the tests opened were watched for one: 1,389 page loads began with such lists, and no list had a hidden element first, then or later. A list made for the purpose was reported.
- The repository's own CI ran on this change at `b6be0e6` and passed: 8,493 unit, 1,444 integration and 899 end-to-end tests. The three cases above are among them.
- On `aec0739b`, `phase2-import-finalize-races.test.ts`, "serializes a concurrent double-finalize into one READY and one IMPORT_SNAPSHOT_STATE_CONFLICT", failed once in a whole integration run and passed three times by itself. It has not failed on the change.

Then `main` was merged in at `60c1f3c`, with the image uploads of #609:

- **Unit:** 8,619 passed, 3 skipped. **Integration:** 1,473 passed, 1 skipped. Typecheck, lint, `make check-project` and the build end without an error. The end-to-end tests of the merged code run in the CI of the pull request, #608.
- `list-read-statements.test.ts` now requires that a page behind a share link opens in one snapshot that cannot write. `document-save-parse.test.ts` saves a page with pictures too, and requires one parse for its headings, links and images. Without the shared parse it fails.

### Commands for a local test database

```sh
npm run typecheck
npm run lint
npm run build
make check-project
npm run test:unit
npm run test:integration
npm run test:e2e
```
