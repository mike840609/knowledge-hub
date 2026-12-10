# Agent Documents: the newest comments across all documents

**Status:** Draft, awaiting approval. Extends [Agent Documents](2026-11-30-agent-documents-design.md)
(§4.3, the feedback read, and §6.2, `hub-feedback`). The credential, its scope (the owner's own My Space,
the `Agent Documents` Source for documents), the routes' authentication and the Content-Security-Policy
are unchanged. One read is added to an existing route.

## Problem

An engineer who pushes a design document with `/hub-push` and shares it for review has to ask, document by
document, whether anyone has commented:

```bash
knowledge-hub doc list                       # titles only
knowledge-hub feedback <documentId>          # one document's open threads, as JSON
```

`feedback` answers one question well (what is open on this document) and cannot answer the one an
engineer asks first: **what was said most recently, across everything I have out for review?** Nothing lists
documents by their comments, nothing orders comments by time across documents, and "No discussions." is
the only signal that a document is quiet. With ten documents the loop is ten commands and a JSON read.

## Decision

### One read: the newest comments, newest first

`GET /api/agent/agent-documents?recent=1[&limit=<n>][&within=<seconds>][&all=1]`, beside `id=`, `file=1`
and `list=1`. It answers

```json
{
  "comments": [
    {
      "documentId": "…", "title": "Login redirect RFC",
      "threadId": "…", "commentId": "…", "threadStatus": "OPEN",
      "authorName": "Alice", "own": false, "reply": false,
      "createdAt": "2026-12-09T08:12:00.000Z",
      "excerpt": "這段可以改用 session cookie 嗎？", "truncated": false
    }
  ],
  "hasMore": true
}
```

- **Scope** is exactly what `feedback` already reads, over every document in the caller's `Agent Documents`
  Source: the Source has the `AGENT_DOCUMENTS` role, belongs to the caller's pinned My Space, and is ACTIVE;
  the document is ACTIVE and the caller owns it (the `agentDocumentScope` checks of §4.3, once for the
  Source and a join for the documents). No Source yet is not an error: `{ comments: [], hasMore: false }`,
  as `list=1` answers.
- **Which comments.** A comment is listed when its thread is `VISIBLE`, the comment is `VISIBLE` and not
  deleted. A thread with no such comment contributes nothing, which is how `projectAgentFeedbackThreads`
  already drops a retracted or fully hidden thread. Hidden bodies are never read, not even as a count.
- **Open threads by default;** `all=1` adds `RESOLVED` ones with their `threadStatus`, as `id=` does.
- **Order:** the comment's `createdAt`, newest first, then its ID. It is the comment's time, not the
  thread's, so a reply in an old thread rises. An edit does not make a comment new (`editedAt` is not used).
- **Limit:** `limit` defaults to 10 and is at most 50; the server reads `limit + 1` rows only to answer
  `hasMore`. `within` is a number of seconds (1 to 31,536,000), judged against the server's clock, so a
  machine with a wrong clock cannot hide comments. A bad `limit`, `within` or `recent` value is
  `422 INVALID_REQUEST`, as the other query errors are.
- **`reply`** is true when the comment is not the first in its thread, so a reader sees "new thread" apart
  from "someone answered". **`own`** is true for the caller's own comments; they are listed, not hidden,
  because the owner's reply is what tells a reader that an earlier comment was answered. (Alternative taken
  below.)
- **What is not in it:** no anchor or quoted text, no mentions, no user, employee ID or email, no hidden
  content, no document body. An `excerpt` is the first 120 characters of the body (`QUOTE_LIMIT`, counted in
  code points, as the Inbox's quote line is), with `truncated` set when it was cut. The full comment, its
  thread and its anchor are one `feedback <documentId>` away. The whole answer is at most 50 excerpts of
  120 characters, far under the agent read cap (`CONTEXT_MAX_BYTES`), so this read has no `413`.
- **One SQL read, no per-document loop.** A new method on the comment repository joins comments, threads,
  documents and the Source and returns the rows already filtered and ordered; the service adds titles (the
  current revision's) and author names (`users.findByIds`, display name only) in two more batched reads. It
  never calls `views()`, so it relocates no anchors and reads no document body. That is also why the answer
  has no anchor: relocating needs each document's Markdown.
- `Cache-Control: private, no-store`, the route's other rules (`force-dynamic`, exact-match auth exemption,
  the same method list) and its error mapping are unchanged. `parseAgentDocumentGet` gains the `recent`
  kind and refuses `recent` together with `id`, `list` or `file`.

### The CLI

`knowledge-hub feedback --recent [<n>] [--since <duration>] [--all] [--json] [--profile …]`, a mode of the
existing command (it reads feedback; `feedback <documentId>` is unchanged).

```
$ knowledge-hub feedback --recent 3
2h ago   Login redirect RFC    Alice  OPEN      這段可以改用 session cookie 嗎？
5h ago   Deploy runbook        Bob    OPEN      Step 3 is missing the rollback.
1d ago   Login redirect RFC    you    OPEN  ↳   OK, I will change it to…
(more: run with a larger number, or knowledge-hub feedback <documentId> for one document)
```

- One line per comment: age, title, author (`you` for `own`), thread status, `↳` for a reply, the excerpt
  (`…` when `truncated`). Output is in the order the server answers. With no comments:
  `No comments.` and exit 0.
- `<n>` is the limit (1 to 50, default 10). `--since 30m|12h|2d` is `within`: a positive integer and one of
  `m`, `h`, `d`, converted to seconds in the CLI; anything else is a usage error (exit 2).
- `--all` is the same flag `feedback <documentId> --all` has: resolved threads included.
- `--json` prints the server's answer unchanged, for a script or an agent. Without it the lines are for a
  person; titles and excerpts are written with control characters replaced, as the other commands print
  untrusted text (`untrusted()` in `read.mjs`).
- Exit codes are the read commands' (§5 of the agent documents design): 0 done (also when there are no
  comments), 2 local usage, 3 no trustworthy answer, 4 needs the user (token refused).
- `--recent` takes no document ID and `<documentId>` takes no `--recent`, `<n>` or `--since`; either mix is a
  usage error. `knowledge-hub --help` and the Agents page's Terminal list
  (`TERMINAL_ONLY` / `agent-skills.ts`, checked against `--help` by `agent-skills-cli.test.ts`) gain the
  line, so the page cannot disagree with the CLI.

### The skill

`hub-feedback` (Read) gets one branch: when the user asks what is new or recent and names no document, run
`knowledge-hub feedback --recent` (with `--since` if they gave a period), show the lines, and ask which
document to open; then it follows its existing steps for that document. It still never reads on its own
and never contacts Knowledge Hub any other way. The Agents page's row summary for `hub-feedback`
("Reads the visible discussions on one document.") becomes "Reads the visible discussions on a document, or
the newest comments across all of them."; its `cli` entries gain `feedback --recent [n]`.

## Goals

- One command answers "what was said most recently on the documents I have out for review", in a terminal,
  in under a screen, without opening a browser.
- It says nothing `feedback <documentId>` does not already say to the same caller.
- The page, the guide and the CLI describe it from one source each, with the existing drift test guarding the
  Terminal list.

## Non-goals

- Anything outside `Agent Documents`: comments on other My Space documents, on a Team workspace's documents,
  mentions of the caller, followed discussions and the Inbox. The credential does not stand for the user
  anywhere else, and this change does not move that line. (Reaching them needs the agent identity model of
  Phase 7, or a user-level terminal login; that is a separate decision.)
- A TUI, a watch or follow mode, notifications, or a read/unread state. A time window and a count answer
  "what is new" without the server remembering who read what.
- Anchors and quotes in the list; resolving, replying or any write. The token cannot comment.
- Changing `feedback <documentId>`, its answer, its cap or its `413`.

## Anti-goals

- A route or query that takes a workspace, source or binding ID. The Source comes from the credential's
  binding, as for every other agent-documents read.
- Any answer that reveals a hidden comment, a hidden thread, or that one exists.
- A second implementation of the visibility rules that can drift from `feedback`: the new query's
  predicate is tested against `queryForAgent` over the same data (below).

## Approaches considered

1. **CLI loops `feedback <id>` over `doc list`.** No server change, but up to 100 requests, each of which
   relocates anchors against that document's Markdown and can `413` on its own. It would also mean 100
   round trips for a ten-comment answer. Rejected.
2. **A new route `/api/agent/recent-feedback`.** A fifth exact-match auth exemption in `auth-paths.ts` and
   `site-password.ts`, a fifth entry in CLAUDE.md's list of caller-less paths, and a new method-guard set,
   for one more GET. The existing route already carries the feedback reads and `list=1`. Rejected.
3. **A query on the existing route (chosen).** No new path, so the exemption list and the invariant text in
   CLAUDE.md change only in saying the route has one more read.
4. **Hide the owner's own comments** (`own` omitted by default). It shows only what others said, but then a
   thread the owner already answered looks unanswered. Taken instead: list them, marked `you`/`own`.

## Verification

- Unit: `parseAgentDocumentGet` (`recent` alone; with `id`, `list` or `file`; `limit` 0, 51, `1.5`, `abc`;
  `within` 0, negative, over a year, `abc`); the CLI's argument handling and its line formatting (age buckets,
  `you`, `↳`, truncation marker, control characters replaced, `No comments.`); the `--help` drift test with the
  new line; the guide and the setup document state it.
- Integration (MariaDB): the comment query against `queryForAgent` over one fixture: for each of visible,
  hidden thread, hidden comment, deleted comment, fully retracted thread, resolved thread, archived document,
  another user's Agent Documents, a document outside `Agent Documents`, the set of comments `recent` lists
  (with `all=1`) equals the comments `feedback` lists across the documents. Ordering by comment time with a
  reply in an old thread; `limit`/`hasMore`; `within`; no Source yet.
- Route: a missing or wrong token answers as the other reads do; `405` for the same methods; the
  `no-store` header; the answer has no `mentions`, user ID, employee ID or email.
- `tests/unit/agent-read-no-workspace-id.test.ts` and `task-export-single-exception.test.ts` keep passing
  with no change to what they enforce.
- `make verify` and the integration job.

## Documents to change

- CLAUDE.md: where it lists the `/api/agent/agent-documents` route's reads, "and the newest comments across
  its documents".
- The agent documents design §4 table and §4.3, §6.2: a pointer to this document (the canonical table in
  `docs/development/maintainers.md` and its `.zh-TW.md` companion).
- `docs/task-export-setup.md` and `.zh-TW.md` §5; the in-app guide's Tasks section (en and zh-TW); the
  `hub-feedback` `SKILL.md` and its Agents page summary.

## Left to the builder

- The repository method's name and SQL, and the index it needs if the query plan over comments and threads
  needs one (a migration only if the plan shows it).
- The age buckets of the CLI's `2h ago` column and its column widths.
- Whether `--json` is also accepted by `feedback <documentId>` (it already prints JSON; leave it as it is).
