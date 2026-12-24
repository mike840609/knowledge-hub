# Agents destination

## Intent

Coding agents can already work with My Space. They save finished tasks with `/hub-export`
([task knowledge export](2026-11-04-task-knowledge-export-design.md)), and they search and read
with `/hub-search` and `/hub-read` ([agent read access](2026-11-10-agent-read-access-design.md)).
None of it could be found from the expanded sidebar. Tasks was compact-only; the binding page
sat at `/tasks/setup`, behind Tasks; and no page said which skills exist.

Agents will be able to do more later, such as creating documents. So the place is named
**Agents**, not Tasks: Task Results are one thing agents produce, not the whole feature.

## Decision

- **Page switch.** A personal workspace with search gets a fifth item, **Agents** (`Bot`),
  after Shares. It goes through `knowledgeDestinations`, so the collapsed rail lists it too.
  The rail's separate Tasks item is removed, because it used the same icon. A team sees no
  Agents. This amends [the page switch](2026-11-23-knowledge-destination-icons-design.md)
  ("Which items", "Unchanged").
- **Width.** Five items leave the current page's label too little room at `px-2`, so each switch item's side padding is `px-1.5`. `zz-explorer-collapse.spec.ts` checks that each of Graph, Sources, Shares and Agents fits when it is the current page, in both densities.
- **`/w/<ws>/agents`** has two layouts, chosen by whether a binding exists. In the no-binding layout a header
  action, **Task results**, links to `/tasks`. *(Amended 2026-12-24: that action is gone; Agents and
  Task results are two tabs under one header, [page merges](2026-12-24-page-merges-design.md) §1.)*
  - **No binding yet** (and while the first binding's setup line is still on screen): the
    diagram, then three numbered steps, each holding its own control. ① Create a binding
    (the form). ② Run the setup line on that machine (a muted preview until the binding
    exists, then the one-time line). ③ Type a skill in your agent (the skills list).
  - **Bindings exist (amended 2026-11-30):** two columns that follow the page's own width
    (a container query on the page box, `kh-agents`, from 50rem of content; below that they
    stack, results first). Left: **Recent task results**, the latest five with their agent,
    binding and time, "View all" to `/tasks`, and a teaching line when there are none. Right:
    **Bindings** (name, status, date; Rotate token and Revoke in a "⋯" menu; the form behind
    **Add a machine**; the once-per-machine note under the list) and **Skills** (command and
    Read/Write on one line, the summary below). Both columns open with a 32px heading row,
    so their headings and first hairlines line up. Below, full width: the diagram, then a
    collapsed "How to connect another machine". A freshly issued setup line shows above the
    columns. The header's **Task results** action is only for the no-binding layout, since
    the results now have their own place.
- **The diagram** carries the explanation; one caption line is its footnote. Two dashed
  frames: *On your machine* holds the AI agent (Claude Code, OpenCode) and the
  `knowledge-hub` command with its binding token; *Knowledge Hub* holds My Space, with
  Documents (Read) and Task results (Read · Write). Two arrows cross between them, Read and
  Write. The command is drawn on the machine, not inside the Hub, because it is the CLI the
  reader installs, which shares only its name with the product. Task results are drawn
  readable as well as writable because `/hub-search --tasks` and `/hub-read --task` read them.
  Documents are drawn read-only because agents cannot write one yet; when they can, Documents
  gains Write. Colours are the page tokens, so it follows light and dark.
- **A binding is once per machine.** The page says so where a reader would wonder: step 2 ("Once per machine ... in any project"), a note under step 3 (no need to bind again unless the token is rotated or the binding revoked), and a line under Bindings.
- **Not limited to two agents (amended 2026-11-30).** The page does not name Claude Code or OpenCode as the only agents. The diagram's machine frame holds Claude Code, OpenCode and a dashed *Other agents*, captioned "Any AI agent that runs commands". An info icon beside the Skills heading (and beside step 3's title) shows, on hover or keyboard focus only, what is true today: skills are installed for Claude Code and OpenCode, and saving task results is supported for those two, because the export's `agent` field is a closed list (`TASK_AGENTS`, and the `ck_task_search_agent` CHECK); any other agent that can run shell commands can search and read with the `knowledge-hub` command. Opening export to other agents is a change to the task-knowledge export design, not to this page.
- **Skills** are labelled Read or Write: `/hub-search` and `/hub-read` read, `/hub-export`
  writes a Task Result.
- **`/tasks/setup` redirects to `/agents`**, so old links and the CLI's messages still land.
  The Tasks page and its empty state link to Agents. The Tasks page's location reads
  `Agents`.
- **The skills list** lives in `src/components/task-knowledge/agent-skills.ts`.
  `tests/unit/agent-skills-list.test.ts` fails when it differs from the skill folders that
  `tools/knowledge-hub/agent/` ships. A new skill must therefore appear on the page.
- **Unchanged.** Authorization is unchanged: bindings exist only in the caller's own My Space,
  and every other workspace answers not found. The credential, the routes and the CLI are
  unchanged. Home's actions menu keeps Open Tasks.

Not now: an activity log of what agents read or wrote, and moving `/tasks` under `/agents`.
Both wait until there is a second kind of agent output. *(Amended 2026-12-24: Agent Documents
was that second kind; Task results became an Agents tab at its own address,
[page merges](2026-12-24-page-merges-design.md) §1. The activity log is still not now.)*

## Amendment (2026-11-30): bounded Documents Write

[Agent Documents](2026-11-30-agent-documents-design.md) lets agents write documents in `Agent Documents`, so the page changes in these places and no others:

- **Diagram.** The Documents line reads `Read · Write (Agent Documents)`; "Documents are drawn read-only because agents cannot write one yet" no longer holds. Its `aria-label` says agents write task results and, in Agent Documents only, documents.
- **Caption.** "Runs only when you type a skill. Agents write documents only in Agent Documents, and reach only this My Space."
- **Skills tooltip.** Its last sentence: "Any other agent that can run shell commands can search and read My Space, and write documents in Agent Documents, with the `knowledge-hub` command." Saving task results stays limited to Claude Code and OpenCode.
- **Setup-line note.** "The token can read every document and task result in your My Space, add task results, and create and update documents in Agent Documents; it cannot change any other document."
- **Skills list.** Three document skills: `/hub-revise` (Local edit, revises a local Markdown file from open discussions and shows the diff), `/hub-feedback` (Read, "Reads the visible discussions on one document.") and `/hub-push` (Write, "Creates or updates a document in Agent Documents.").

The agent-neutral rule stands: the page description names no agent.

## Amendment (2026-12-02): skills grouped by flow

Six skills in one flat list did not say which to type first or what follows. The Skills list (step 3, and the Skills column once a binding exists) now groups them by how they are used, from `SKILL_FLOWS` in `src/components/task-knowledge/agent-skills.ts`:

- **Look things up:** `/hub-search`, `/hub-read`.
- **Save a finished task:** `/hub-export`.
- **Work on a document**, a numbered cycle: 1 `/hub-push`, 2 *Share it in the Hub* (labelled You: the owner shares, reviewers comment; no skill does this), 3 `/hub-feedback`, 4 `/hub-revise`, then a line with Lucide `Repeat`: "Then /hub-push again to save the revision, and repeat."

The cycle is an `<ol>` with plain muted numbers (not the setup steps' circles, so it does not read as more setup); the other groups are `<ul>`, since `/hub-read` needs no search first. Above the cycle's list, `SkillCycleDiagram` draws the same four steps as a loop (inline SVG at a natural 320px, shrinking with the column, page tokens with Read and Write coloured as in the page diagram, the Hub step dashed as the one no skill does, and an `aria-label` that reads the cycle). Each list is named by its heading through `aria-labelledby`; rows keep the command, access label and summary they had. `tests/unit/agent-skills-list.test.ts` fails unless every shipped skill sits in exactly one flow. Nothing else on the page changes.

![The Agents page skills grouped by flow](../../images/agents/skills-flow.png)

## Amendment (2026-12-03): the document cycle gets its own section

Inside the Skills list the cycle's diagram, numbers and repeat line read as part of the skill reference. The Skills list is now only that reference: each flow's skills as plain `<ul>` rows (*Work on a document* lists `/hub-push`, `/hub-feedback`, `/hub-revise`; the Hub step, being no skill, is not a row there). The cycle moves to its own section, **How to work on a document** (`DocumentFlow` in the Agents page, passed to `TaskExportSetup` as `documentFlow`): a one-line intro that also names the one step no skill does (*share it in the Hub so reviewers can comment on passages*), `SkillCycleDiagram`, and the `Repeat` line, at `max-w-panel`. It lists no skill again: the 2026-12-02 numbered `<ol>` is dropped, because it repeated each skill's summary and access from the Skills list and the diagram's order beside it. The Skills list is the one place a skill is described; the diagram, whose `aria-label` reads the cycle, is the one place the order is. `SKILL_FLOWS` is now plain groups of skill names (no Hub step, no `cycle` text). Without a binding it follows the three setup steps; with one it sits in the left column under recent results, beside Skills, so it is in view rather than below the taller right column. Nothing else changes.

Agent documents stay where they live, in the `Agent Documents` Source in the tree (the 2026-11-30 agent documents design §2 placement is unchanged); the Agents page only points there, from a section of its own. Once a binding exists the left column holds **Agent documents** under Recent task results, above the cycle: the five most recently updated (title, revision number, updated time), each opening the document, and **Open Agent Documents →** to the Source page. Before the first `/hub-push`, or with the Source archived, it shows an empty line naming `/hub-push` and no link. The list comes from `AgentDocumentService.listRecent`, a caller-checked read (workspace read, then the Source by its `AGENT_DOCUMENTS` role); the agent route's `list` is not reused, because it is scoped to an export credential's My Space.

![The document cycle in its own section](../../images/agents/document-flow.png)

## Amendment (2026-12-04): activity above, how it works below

A layout review (`PRODUCT.md`: density serves scanning; say it once) moved what the page teaches below what it reports.

- **With a binding**, the two columns are activity and reference only: left, Recent task results then Agent documents; right, Bindings then Skills, both stacks at `space-y-6`. (The left column had `space-y-8`, which the replaced spacing scale does not name, so its sections had no gap at all.) Below the columns, behind one `border-t`, sit **How to work on a document** and **How your agent connects** (the page diagram under its own heading), then *How to connect another machine*. A returning reader scans activity first; on a phone the order is the same, so Bindings and Skills now come before the teaching.
- **Without a binding** the three steps are unchanged; the document cycle follows them behind a `border-t`.
- Every section opens with the same heading row (`min-h-8`, heading left, link right); the cycle section no longer draws its own top border.
- `AgentDiagram` has a natural width of 640px (`max-w-full`, its frame fitted to it) instead of filling the row, where it scaled its 13px labels to about 17px, larger than the page's body text. `SkillCycleDiagram`'s base text goes from 11px to 12px, the page's caption size.
- The page description now names documents: "Let your AI agent search and read My Space, save finished tasks to it, and push documents for review." It still names no agent.

![The Agents page with activity above and how it works below](../../images/agents/layout-review.png)

## Amendment (2026-12-04, second): critique fixes

A heuristic critique of the bound page at desktop width (26/40; two P1s) led to:

- **Rotate token asks first.** It cuts off the machine on the old token as surely as Revoke does, so it now opens the same `ConfirmDialog` ("Rotate the token for <label>?"; the machine stops working until the new setup line runs on it) before issuing a token. Revoke is unchanged.
- **Headings and rows are told apart.** Row titles (recent task results, agent documents, binding labels) are regular weight; the section `h2`s are the page's only medium-weight text at body size.
- **Skills is compact once a machine is bound.** Each skill is one line, command and access, with its summary behind a native `<details>`; before the first binding (the setup steps) the rows keep their summaries open. The Skills column no longer runs twice the height of the activity beside it.
- **One label for "the whole list".** Both section links read "View all →", named for assistive technology as "View all task results" and "View all agent documents".
- The connection diagram's frame is `rounded-md`, the panel radius.

Not changed: whether an agent document is shared and how many discussions are open (needs a new read; its own spec), and the page description's length (the shared `PageHeader`).

A second critique (28/40, no P0/P1) added two fixes. Section headings on the page (the setup steps' titles, Recent task results, Agent documents, Bindings, Skills, How to work on a document, How your agent connects) are `text-title` (16px) medium, one step above the 14px regular rows, so heading and row differ in size as well as weight, as `EmptyState` and the audit settings heading already do. The connection diagram's 11px labels are 12px: at its natural width they are no longer scaled up, and 11px sat below the caption size.

## Amendment (2026-12-04, third): skills beside the document cycle

With a binding, the upper half of the page now holds data only and the lower half holds explanation only. Skills moves out of the upper right column, where it sat under Bindings, into the lower half.

- **Upper grid:** Recent task results and Agent documents on the left; Bindings alone on the right.
- **Lower grid:** It sits behind the same `border-t` and uses the same `kh-agents-grid` columns (2fr / 1fr). How to work on a document and How your agent connects are on the left, where both diagrams have room. Skills is on the right, beside the cycle that puts its document steps in order.
- **What it costs:** Bindings is usually one or two rows, so the upper right column ends before the activity beside it. That space is left empty rather than filled with explanation.
- **Narrow screens:** On one column, Skills comes after both diagrams.
- **Without a binding:** Skills is still step 3 of the setup.

![Agents page: data above, explanation below, with skills beside the document cycle](../../images/agents/skills-beside-cycle.png)

Recent task results and Agent documents now use Home's Recent row. Before, each row took two lines with a divider between rows, about 58px each. Now each row is one line of `min-h-8`:

- **Layout:** an icon (`ListChecks` for results, `FileText` for documents), then the title, then the time on the right in `tabular-nums`. The list is `-mx-3 space-y-0.5`, with no dividers, and uses `kh-interactive-row` for hover and focus.
- **Task results:** the agent and binding (`Claude Code · work laptop`) follow the title in caption text. On a phone they fold under it, as Home's provenance does.
- **Agent documents:** `Rev N · time` on the right.
- **Kept from the page, not Home:**
  - Row titles stay regular weight, unlike Home's medium, so they do not compete with this page's 16px medium section headings.
  - The section headings keep this page's style.
  - Rows carry no context menu or row actions: these lists only link to the item.
- **Empty states** lose their top border, since the rows no longer have one.

**Recent task results** lists the five most recently completed results, by the time the agent finished (`completedAt`), not the time the result arrived.

- `taskResults.list` returns results in completion order whether task search is on or off, and the page takes the first five.
- **The Tasks page itself** uses the same order. Before 2026-12-05, with search off, the list came newest-created first, and this page reordered only those 50. See [Tasks page completion order](2026-12-05-tasks-page-completion-order-design.md).

## Amendment (2026-12-05): the setup line, masked

The one-time setup line is shown with its token masked (`khx_••••••••` and the last four characters); **Copy setup line** copies the working line from component state, and a pressed **Show token** toggle reveals it. A collapsed *Keep the token out of shell history* offers the existing hidden prompt of `knowledge-hub configure` (the line without `--token`, and the token alone). The words around the line say what it installs and saves, that it is secret and shown once, and that a lost line comes back through Rotate token. The setup-line note above ("Setup-line note") is unchanged. See [Agents page: a setup line that does not leave the token on screen](2026-12-05-agents-setup-line-design.md).

![Agents page: a freshly issued setup line, token masked](../../images/agents-setup-line/issued-masked.png)
