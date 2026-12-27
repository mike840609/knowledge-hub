# Operation gaps: before and after

Pictures for the four parts of `docs/superpowers/specs/2026-12-27-operation-gaps-design.md`, merged as #585 to #588. Each pair comes from production builds of the commit before and the commit of its pull request, on a database holding only synthetic data, at 1280 × 640.

## #585

Save the open page before actions that read or close it. Builds of `4277904` and `d194c09`.

### Duplicate, right after typing “and send it to finance”

| Before | After |
| --- | --- |
| ![The copy lacks the last words](2026-12-27-operation-gaps/before-duplicate.png) | ![The copy has the last words](2026-12-27-operation-gaps/after-duplicate.png) |
| The copy lacks the last words. | The copy has the last words. |

### Archive, while the last words cannot be saved

| Before | After |
| --- | --- |
| ![The page is archived without them and says nothing](2026-12-27-operation-gaps/before-archive-unsaved.png) | ![The page stays open and says it was not archived](2026-12-27-operation-gaps/after-archive-unsaved.png) |
| The page is archived without them and says nothing. | The page stays open and says it was not archived. |

### Restore, after another tab saved: first press

| Before | After |
| --- | --- |
| ![An error, and the comparison still shows the old version](2026-12-27-operation-gaps/before-restore-first-press.png) | ![The comparison shows the current version and asks to restore again](2026-12-27-operation-gaps/after-restore-first-press.png) |
| An error, and the comparison still shows the old version. | The comparison shows the current version and asks to restore again. |

### Restore: second press

| Before | After |
| --- | --- |
| ![The same error again](2026-12-27-operation-gaps/before-restore-second-press.png) | ![The version is restored](2026-12-27-operation-gaps/after-restore-second-press.png) |
| The same error again. | The version is restored. |

In the second pair the test answers every save with a server error. The two restore pairs are one run: another tab saves the page after it was opened, then the button is pressed twice.

## #586

Offer the way out when a save stops. Builds of `d194c09` and `fc6d61a`.

### Sign-in expired

| Before | After |
| --- | --- |
| ![Sign in required, with no way to do it](2026-12-27-operation-gaps/before-sign-in.png) | ![A link to sign in again in a new tab](2026-12-27-operation-gaps/after-sign-in.png) |
| Sign in required, with no way to do it. | A link to sign in again in a new tab. |

### Archived elsewhere

| Before | After |
| --- | --- |
| ![Only Retry save and Load latest version](2026-12-27-operation-gaps/before-archived.png) | ![Restore and save, and Open archived page](2026-12-27-operation-gaps/after-archived.png) |
| Only Retry save and Load latest version. | Restore and save, and Open archived page. |

### Locked elsewhere

| Before | After |
| --- | --- |
| ![Told to unlock, with no button for it](2026-12-27-operation-gaps/before-locked.png) | ![An Unlock and save button](2026-12-27-operation-gaps/after-locked.png) |
| Told to unlock, with no button for it. | An Unlock and save button. |

## #587

Check what is typed, pasted, dropped and imported. Builds of `fc6d61a` and `6007169`.

### A title pasted over several lines

| Before | After |
| --- | --- |
| ![The title takes three lines](2026-12-27-operation-gaps/before-pasted-title.png) | ![The title is one line](2026-12-27-operation-gaps/after-pasted-title.png) |
| The title takes three lines. | The title is one line. |

### A pasted picture

| Before | After |
| --- | --- |
| ![Nothing happens](2026-12-27-operation-gaps/before-pasted-picture.png) | ![A message says only text is kept](2026-12-27-operation-gaps/after-pasted-picture.png) |
| Nothing happens. | A message says only text is kept. |

### Importing under a name that is taken

| Before | After |
| --- | --- |
| ![The preview says nothing about it](2026-12-27-operation-gaps/before-same-name.png) | ![The preview names the existing source and links to it](2026-12-27-operation-gaps/after-same-name.png) |
| The preview says nothing about it. | The preview names the existing source and links to it. |

### A folder with no Markdown

| Before | After |
| --- | --- |
| ![Apply changes can be pressed](2026-12-27-operation-gaps/before-no-markdown.png) | ![Apply changes is off, with the reason](2026-12-27-operation-gaps/after-no-markdown.png) |
| Apply changes can be pressed. | Apply changes is off, with the reason. |

## #588

Smaller corrections to everyday operations, and faster long pages. Builds of `7561258` and `7d3f468`.

### After archiving “Zeta project”, the last page in the list

| Before | After |
| --- | --- |
| ![The first page of the source opens](2026-12-27-operation-gaps/before-archive-next.png) | ![The page next to it opens](2026-12-27-operation-gaps/after-archive-next.png) |
| The first page of the source opens. | The page next to it opens. |

### A cleared title

| Before | After |
| --- | --- |
| ![A blank space](2026-12-27-operation-gaps/before-cleared-title.png) | ![Untitled is shown](2026-12-27-operation-gaps/after-cleared-title.png) |
| A blank space. | Untitled is shown. |

### The comparison, where only the first line changed

| Before | After |
| --- | --- |
| ![1 lines added, 2 lines removed, with an empty removed line](2026-12-27-operation-gaps/before-comparison.png) | ![1 line added, 1 line removed](2026-12-27-operation-gaps/after-comparison.png) |
| 1 lines added, 2 lines removed, with an empty removed line. | 1 line added, 1 line removed. |

### The full-width `／`

| Before | After |
| --- | --- |
| ![Nothing opens](2026-12-27-operation-gaps/before-full-width-slash.png) | ![The block menu opens](2026-12-27-operation-gaps/after-full-width-slash.png) |
| Nothing opens. | The block menu opens. |

### Quoted search

| Before | After |
| --- | --- |
| ![No results](2026-12-27-operation-gaps/before-quoted-search.png) | ![The page with the phrase is found](2026-12-27-operation-gaps/after-quoted-search.png) |
| No results. | The page with the phrase is found. |

### Share dialog, after choosing “Specific people”

| Before | After |
| --- | --- |
| ![No field has the caret](2026-12-27-operation-gaps/before-specific-people.png) | ![The people field has the caret](2026-12-27-operation-gaps/after-specific-people.png) |
| No field has the caret. | The people field has the caret. |

The speed of pages with thousands of headings, also in #588, does not show in a picture.
