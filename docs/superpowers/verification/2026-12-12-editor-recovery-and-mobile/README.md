# Editor reliability in PR #451

Chromium production builds with matching sample notes in an isolated workspace. The phone uses touch emulation at 390 × 680. Desktop screenshots use matching crops from a 1280 × 820 viewport.

### A1 · Phone formatting

At 390px the toolbar shrinks from 137px to 91px, freeing 46px for the note. Tap the ellipsis to reach the other commands.

| Before · `3c95478e` | After · `98a16185` | After · More formatting |
| --- | --- | --- |
| [![Three toolbar rows, with Hide keyboard on its own row](mobile-before.png)](mobile-before.png) | [![Two rows with common tools and an ellipsis](mobile-after.png)](mobile-after.png) | [![Second page with additional commands and Pin shortcut](more-after.png)](more-after.png) |

### A2 · Conflicting edits

Two writers changed the interview date on the same line. Compare changes shows the saved Tuesday and the local Thursday before the writer chooses a copy or a replacement.

| Before · `3c95478e` | After · `98a16185` |
| --- | --- |
| [![Conflict with download and reload options](conflict-before.png)](conflict-before.png) | [![Conflict with Compare changes beside Download my changes](conflict-after.png)](conflict-after.png) |

#### See the new Compare changes dialog

[![Line comparison with Save a copy and Keep my version](compare-after.png)](compare-after.png)

### A3 · Typing after an automatic merge

A second save changed the time to 11 am while the writer added ` Chen` to the facilitator’s name. After the merge, the same input ` (confirmed)` was sent without clicking again. On the base revision the editor lost focus and the text did not appear. In the PR it followed Morgan Chen.

| Before · `3c95478e` | After · `98a16185` |
| --- | --- |
| [![The merged note ends the facilitator line at Morgan Chen](merge-before.png)](merge-before.png) | [![The same line includes the next input after Morgan Chen](merge-after.png)](merge-after.png) |

### A4 · Recovering an older draft

The saved checklist includes a signup check. The older draft includes a mobile check. Preview draft shows the title and text changes before restoring anything.

| Before · `3c95478e` | After · `98a16185` |
| --- | --- |
| [![Recovered checklist with discard and download actions](draft-before.png)](draft-before.png) | [![Recovered checklist with a Preview draft action](draft-after.png)](draft-after.png) |

#### See the new Preview draft dialog

[![Title and checklist differences with Save a copy and Restore draft](preview-after.png)](preview-after.png)
