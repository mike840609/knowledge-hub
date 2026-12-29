# Task export setup

To save a finished task in Knowledge Hub, type `$hub-export` in Codex or
`/hub-export` in Claude Code or OpenCode. Each machine uses a binding to your
own My Space. It lets the agent save task results and read active documents
and task results there. It can create and update documents only in the
**Agent Documents** source. Run a skill explicitly to start each action.

[English](task-export-setup.md) · [繁體中文](task-export-setup.zh-TW.md) · [Documentation](README.md) · [Knowledge Hub](../README.md)

## Upgrade note

On self-hosted installations, back up the database and apply [migration 041](operations/task-search-rollout.md) before exporting a Codex task. It accepts `codex` in the task search table and keeps existing tasks and bindings.

For existing bindings, reinstall the CLI from your upgraded Hub, then run `knowledge-hub install-agent --codex` or use `knowledge-hub install-agent` to update all clients. Start a new session. Your binding and token stay the same. Older servers can answer only single reads. The CLI discards that partial response to a batch.

### Earlier changes to document access

To get the document commands, update in two steps: reinstall the CLI (`npm install -g` with the tarball URL the Agents page shows), then run `knowledge-hub install-agent` again to install `/hub-push`, `/hub-feedback` and `/hub-revise`. The tarball has no hook that copies Skills, so without the second step the commands work in a terminal but the document Skills are missing. Existing tokens already carry the bounded write; they need no action.

The original read-access notice still applies. Batch reads use the same permissions.

> From this release an export token can also read your My Space: every active document and task result in it. Tokens issued earlier gain this without any action. If a token may have been exposed, rotate it on the Agents page. To stop a token reading altogether, revoke it on the Agents page; revoking also ends export.

## 1. Create a binding

In Knowledge Hub open **Agents** in your My Space sidebar, give the binding a
label (for example the machine it runs on), and create it. The page shows one
setup line for this binding, once. The line contains the binding's secret, so
copy it now with its **Copy setup line** button; it is not shown again. If you
lose it, use **Rotate token** on the Agents page for a new line.

The page shows the secret masked (`khx_••••••••` and its last four characters),
so a screenshot or screen share of the page does not carry it; the Copy button
still copies the whole working line. Press **Show token** to see it in full, and
again to mask it. Do not copy the masked text by hand: `knowledge-hub configure`
refuses a token containing `•` (exit 2) and tells you to use **Copy setup line** or
**Show token** instead.

## 2. Run the setup line, once per machine

Node.js 20.19 or later is required. Run the line the page shows:

```bash
npm install -g https://km.example.com/cli/knowledge-hub.tgz && knowledge-hub install-agent && knowledge-hub configure --hub-url https://km.example.com --binding-id <binding-id> --token <secret>
```

- `npm install -g` installs the `knowledge-hub` command the Hub itself serves, so
  its version always matches the server.
- `install-agent` installs six skills for all three clients by default. Use `knowledge-hub install-agent --codex` for Codex alone. You can combine `--codex`, `--claude` and `--opencode`. The installer stops before overwriting edited files unless you choose `--force`.
  - Codex reads skills such as `~/.agents/skills/hub-export/SKILL.md`. Each skill includes an `agents/openai.yaml` policy for explicit invocation only. Start a new session and type `$hub-search` or `$hub-read`. Use `$` in place of the slash for all six skills in this guide. Terminal commands are the same.
  - Claude Code reads files such as `~/.claude/skills/hub-export/SKILL.md`. OpenCode commands such as `~/.config/opencode/commands/hub-export.md` read these same files, so `--opencode` also installs the shared skills.
- `configure` stores the Hub URL, the binding and the secret in your user config
  directory, readable only by you. It never prints the secret and never writes it
  into a project. Without `--token` it asks for the secret at a hidden prompt instead.

**Treat the line as a secret.** It carries the secret, so it stays in your shell
history and, while it runs, in the process list that other users of a shared
machine can read. Run it only on your own machine, and if the line was shown or
pasted anywhere else, rotate the secret on the Agents page: that makes the old
line useless at once.

To keep the secret out of shell history, open **Keep the token out of shell
history** under the line: it gives the same line without `--token`, and the
token on its own. `configure` then asks for the token at a hidden prompt; paste
it there.

That is all: every project and worktree on this machine can now export. There is
nothing to configure per project.

- **Another machine:** create another binding for it on the Agents page and run
  its line there. Do not rotate this one's secret for it: rotating stops the
  machine that uses the old secret. Both machines export to the same My Space.
- **A second binding on one machine:** add `--profile <name>` to `configure` and to every
  `export`.
- **Rotating the secret:** rotate it on the Agents page, which shows a new setup
  line; running it replaces the stored secret. (`knowledge-hub configure --rotate
  <binding-id>` also works: paste the value after `--token` in that line at the
  prompt.)

A Wiki reference the Agent writes as a path links to the page when exactly one
synced folder in My Space has that path.

## 3. Export a task

After finishing a task, type `$hub-export` in Codex or `/hub-export` in Claude Code or OpenCode. The Agent writes a short description
of the task, pipes it to `knowledge-hub export --new`, and reports the URL and the
Task ID. To update that export later, ask the Agent to update it; it runs
`knowledge-hub export --task <task-id>`.

The content the Agent writes looks like this; the command adds the completion time:

<!-- example-content -->
```json
{
  "agent": "claude-code",
  "status": "completed",
  "title": "Fix login redirect loop",
  "summary": "Stopped the sign-in page from redirecting to itself when the session cookie had expired.",
  "verification": { "status": "passed", "checks": ["npm test -- auth: 12 passed"] },
  "references": [
    { "type": "WIKI", "path": "architecture/auth.md" },
    { "type": "CODE_FILE", "path": "src/auth/redirect.ts" }
  ]
}
```

## 4. Search and read My Space

The same token also reads your My Space: every active document and task result
in it. Ask for `/hub-search` or `/hub-read` (in Codex, `$hub-search` or
`$hub-read`). Both are read-only. The next section covers writing documents.

You can also run every command below yourself, without an agent. The Agents page lists each skill's command
(switch its Skills list to **Terminal**), and `knowledge-hub --help` lists every command and flag.

- `knowledge-hub search <words>` searches active documents. Add `--tasks` to
  search your task results instead. Each hit prints as an ID, a path (or `-`), a
  title, and an indented snippet. `No results.` is a normal answer and still
  exits 0. Document and task searches rank titles before taking the first 20
  hits. For example, `API` favors `Public API` over `Capital budget`. The
  Tasks page keeps its completion-time order.
- `knowledge-hub read <path-or-id>` prints one document's current Markdown,
  by source path or document ID. `knowledge-hub read --task <task-result-id>`
  prints one task result as JSON.
- `knowledge-hub read --batch <path-or-id> <path-or-id> ...` fetches 2–20
  distinct documents in one request. You can mix paths and IDs. The Markdown
  follows your order and excludes discussions. A missing, ambiguous or repeated
  document or a bundle over 256 KiB yields no content. Use IDs for long paths.
  Put `--` after the flags if a path starts with dashes.
- `knowledge-hub status` reads this machine's local configuration only. It
  makes no requests and prints no secret. Exit 0 means a binding and its token
  are present.

For scripts, add `--json` to `search`, `read`, `feedback`, `doc list` or `status`.
On exit 0, stdout contains a single JSON object. On failure, stdout stays
empty and diagnostics go to stderr. Check the exit code before parsing.

- Search returns `kind` (`documents` or `tasks`), `hits` and `hasMore`. Each
  hit has `id`, `path` (possibly null), `title` and `snippet`. An empty `hits`
  array is a successful search. If `hasMore` is true, narrow the query.
- Document reads return `markdown` and `documentId` or an ordered `documentIds`
  array. Task reads keep `taskResultId`, `revisionNo`, `content` and `references`.
- Feedback and lists include `threads` and `documents` even when empty.
  Local status returns `configured`, `bindingId` and `hubUrl`.

```bash
knowledge-hub search "login redirect" --json
knowledge-hub read architecture/auth.md
knowledge-hub read --batch architecture/auth.md 'guides/Sign in.md'
knowledge-hub status
```

Add `--profile <name>` to use another binding on this machine. An unknown
flag stops the command with exit 2. To search for a literal flag, put it
after `--`, as in `knowledge-hub search --json -- --retry`.

A search or read that does not go through exits with the same code meanings as
an export:

| Exit | Meaning | What to do |
|---|---|---|
| 0 | Done; a search with no hits says so | Nothing |
| 2 | Local usage error, or this machine is not configured | Fix the command, or run the `configure` line it prints |
| 3 | No trustworthy answer (network, timeout, redirect, server error, task search unavailable) | Ask for the same search or read again |
| 4 | You must act (token refused, path matches several documents, content too large, not found) | Follow the printed next step |

## 5. Documents

In Codex, use `$hub-push`, `$hub-feedback` and `$hub-revise` for the three skills below. The examples use the slash commands for Claude Code and OpenCode.

A document here is a Markdown file you keep in a project: an RFC, a proposal, a design
document or a runbook. `/hub-push docs/rfc-login.md` saves it as a document
in the `Agent Documents` Source of your My Space (the Hub creates the Source the first
time), `/hub-feedback` reads what reviewers said about it, and `/hub-push` of the same
file again saves your changes. Both run only when you type them. The token can create and update documents in `Agent Documents` and
nowhere else; every other document stays read-only to it.

Use `/hub-revise docs/rfc-login.md <documentId>` to apply open feedback to the local file. Review the diff and any deferred discussions, then request `/hub-push` when ready.

**Example: one `/hub-revise` pass on a fictional proposal (`docs/rfc-login.md`)**

1. **Local Markdown excerpt before review:**

<!-- example-content -->
```markdown
## Session timeout
Sessions expire after 8 hours of inactivity and return the user to `/login`.
```

2. **Open reviewer question in Knowledge Hub:**
   > "What happens if the session expires while a draft has unsaved edits? Please state whether the form is preserved."

3. **Resulting local diff after `/hub-revise docs/rfc-login.md doc-example-001`:**

<!-- example-content -->
```diff
 ## Session timeout
-Sessions expire after 8 hours of inactivity and return the user to `/login`.
+Sessions expire after 8 hours of inactivity and return the user to `/login`, preserving unsaved form input in local storage until sign-in completes.
```

4. **Inspect before pushing:** `/hub-revise` updates only the local file, reports which threads were applied or deferred, and leaves Hub threads open. Review the before/after diff (in the Agent's summary or via `git diff docs/rfc-login.md`), then run `/hub-push docs/rfc-login.md` explicitly when you are ready to save the new revision to the Hub.

- `knowledge-hub doc new --file <path> [--title <title>] [--agent <name>]` uploads
  a new document and prints its URL, document ID and revision ID. The Agent passes
  `--agent` with its own name (`claude-code`, `opencode`, `codex` or another).
- `knowledge-hub doc update --file <path>` saves a new revision of a document you
  uploaded before. The command records the document and the revision it last saw,
  per file and per binding, and sends that revision as the base. If the Hub moved
  on since, the update is refused (`REVISION_CONFLICT`, exit 4) rather than
  overwritten: `knowledge-hub doc pull <id> --out <pulled copy>` fetches the latest
  revision, you reconcile it into the file, and you rerun `doc update` with
  `--base <revisionId>` from that pull.
- **No record for the file** (a new machine, a lost record): `doc update` says so
  and writes nothing. `knowledge-hub doc list` finds the document by title (or, past
  100 documents, take the ID from its URL); `doc pull`
  it to a pulled copy, reconcile the Hub's version (title and frontmatter included) into
  your file, then `knowledge-hub doc attach --doc <id> --base <revisionId> --file <your file>`.
  Put a pulled copy in a temporary directory that git ignores (a `.gitignore` of `*`
  inside it), never commit or upload it, never attach it, and delete it when you are done.
  Attaching writes nothing to the Hub; it only records the file. Add `--replace` only
  if the file was recorded against the wrong document. Never take the base from
  `doc list`, `feedback` or `read`.
- **Duplicate title:** `doc new` refuses a title that already exists in `Agent Documents`
  (`DUPLICATE_TITLE`, exit 4) and lists the candidates. If one is this document, attach it as
  above. If it is a different document, rerun with `--new-document`. The check matches titles
  only, so a document renamed in the Hub is not found by it. If `doc new` got no answer
  (exit 3) it may have been saved: run it once more without `--new-document`, and a saved
  one answers with `DUPLICATE_TITLE` naming it.
- `knowledge-hub feedback <documentId> [--all]` prints the visible discussions on a document:
  the open threads, or with `--all` the resolved ones too. Hidden and retracted
  comments never appear. Use `doc list` to find the ID from a title. It lists the 100
  most recently updated documents; when it says `"hasMore": true`, take the ID from the
  document's URL instead, since an older document may share the title.
- `--profile <name>` works on every one of them, as for the other commands; a name that
  is not a plain slug goes as `--profile-b64 <encoded>`. The Skills use a second binding
  only when you name its profile in the request; otherwise they use the default one.

**How the skills fit together.** The Agents page groups the skills the same way:

```mermaid
flowchart LR
  subgraph lookup ["Look up"]
    S["/hub-search"] ~~~ R["/hub-read"]
  end
  subgraph save ["Save a task"]
    E["/hub-export"]
  end
  subgraph cycle ["Document cycle"]
    P["/hub-push"] --> H["Share in the Hub (you)"] --> F["/hub-feedback"] --> V["/hub-revise"] --> P
  end
```

**Who edits.** Recipients of a share link discuss; the owner edits. Sharing a document
stays a human action in the Hub: you create a share for the people you want, they
comment on passages, and you ask the Agent to read the feedback and update the file.
The token cannot share, comment, or change any document outside `Agent Documents`. A new
revision does not notify reviewers; tell them.

**Reviewer comments need review writes on the Hub:** set `KM_REVIEW_WRITES_ENABLED=true`
on the server. Without it recipients can read a share but not comment, so `/hub-feedback`
finds only existing discussions. Uploading and updating documents work either way.

If `Agent Documents` has been archived, writes are refused (exit 4); restore the Source in
Knowledge Hub and run the command again.

## When an export does not go through

Every export is saved locally before it is sent, and the command prints the next
step. The exit code says what kind of step it is:

| Exit | Meaning | What to do |
|---|---|---|
| 0 | Saved in Knowledge Hub | Nothing |
| 2 | Refused locally; nothing was sent | Fix the content, or retry the listed exports first |
| 3 | No trustworthy answer (network, timeout, server error) | `knowledge-hub export --retry <task-id>` later |
| 4 | Needs your action (rotated secret, archived task, rejected revision) | Follow the printed next step |

- An export that got no answer **may already be stored**. Retry it with
  `knowledge-hub export --retry <task-id>`: the Hub recognises an exact replay, so a
  retry never creates a second copy.
- While an earlier export is unconfirmed, `--new` is refused and lists it. Retry
  it first.
- `knowledge-hub export --discard <task-id>` drops an unconfirmed export locally.
  It removes nothing from Knowledge Hub; prefer `--retry` when the export may
  already be stored.

## What Knowledge Hub answers

`POST /api/task-results/ingest` takes only the export secret, in its own header;
a browser session or an `Authorization` header is never accepted there.

| HTTP | Meaning | CLI exit |
|---|---|---|
| 201 / 200 | New revision stored / exact replay of a stored one | 0 |
| 401 | Secret unknown, rotated or revoked | 4 (`configure --rotate`, or `--discard`) |
| 403 | The binding's My Space no longer accepts writes | 4 |
| 409 | `TASK_ARCHIVED` (restore, then `--retry`), `REVISION_CONFLICT`, `REVISION_OUT_OF_ORDER` | 4 |
| 413 / 422 | Over 64 KiB / fails the content contract | 4 |
| 5xx, timeout | No trustworthy answer | 3 (`--retry`) |
