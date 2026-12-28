# Third round of the UI review: five messages that mislead or leave no way on

| Item | Content |
| --- | --- |
| Date | 2026-12-28 |
| Type | Design specification |
| Why | Five more findings of second rank from the review of every page (`2026-12-28-ui-review-second-round-design.md` holds the first five). |
| Amends | Document share links (`2026-09-23`) §6.1 and §6.3 on a failure that is not the link's |

## 1. An outage is not a dead link

With the database unreachable, `/s/<token>` said the link "may have expired or been revoked", and the
recipient went back to the sender for a new one. The page now says it is temporarily unavailable, with
**Try again**, and answers 500 rather than 404 (Next gives a page no way to answer 503).

- Only when **no database connection could be had**: that is known before the token is looked up, so
  it is the same for every token and says nothing about this one.
- Every other failure keeps the one not-available page and its 404. A document whose revision is
  missing, or a query that fails half way, happens only behind a link that exists.
- What is thrown carries a fixed message: Next logs it, and a driver's error may quote its parameters.
- `/s/<token>/open` answers alike.
- Finding no connection takes the pool's 35 s, and Next renders a page that threw again to show its error. One finding stands for 2 s, so the reader waits once.

## 2. The import preview mentions what is there

The summary drew fourteen counts, most of them 0, and the page asked to "Resolve blockers" where there
were none. A count of 0 is not written, a row with nothing left is not drawn (Documents then says
"None"), and blockers are mentioned only when there are some.

## 3. A missing page leads somewhere

"Not found or no access" inside a Workspace offers **Go to Home** and **Search**, wherever it is shown.
An unknown Source answers a real 404 at `/knowledge/<id>`, `/sources/<id>` and `/sources/<id>/update`: they
returned the message with a 200. It still never says whether the thing exists.

## 4. Add a machine keeps the keyboard

Its button is replaced by a form, so the focus fell to the top of the page. The form takes the focus in
its field, has **Cancel**, and closes on Escape (not while an input method is composing). Closed, by
either or by a binding being made, the focus returns to **Add a machine**. The first-binding steps do not
take the focus: there the form is part of the page.

## 5. One message while a save waits

Offline, the editor showed five lines, and "Please try again" stood beside "Trying again automatically".
While a failed save is being tried again there is one message:

- **Offline:** "You're offline. Your text is kept here and will save when you reconnect.", and **Download my changes**.
- **Online:** "Couldn't save just now. Your text is kept here. Trying again automatically.", with
  **Retry save**, **Load latest version** and **Download my changes**.

It stays through each attempt, instead of leaving and returning every few seconds. A refusal (a conflict, a
lock, an archived page, an expired sign-in) keeps its own message; offline then says only that you are offline.

## Verification

Unit tests for each part, and a browser test for the statuses, the keyboard and the offline editor. The
outage page is checked in a browser against a server whose database is stopped.
