# Agents page: the skills list, and the same list as terminal commands

**Status:** Implemented. Amends the [Agents destination](2026-11-27-agents-destination-design.md)
(the Skills list). The credential, the routes, the CLI's behaviour and the Content-Security-Policy are
unchanged.

## Problem

The Agents page lists the six skills (`/hub-search`, `/hub-read`, `/hub-feedback`, `/hub-revise`,
`/hub-export`, `/hub-push`), grouped by how they are used. Every one of them is a thin wrapper over a
`knowledge-hub` command that a person can run in a terminal, and engineers, who work in a terminal, often
will. Nothing in the product says so:

- The page names no `knowledge-hub …` command except the one-time setup line.
- The only complete tutorial is `docs/task-export-setup.md` (and `.zh-TW.md`). It is a file in the
  repository: the Hub does not serve it, the README does not link it, and it is named for task export.
- The in-app guide's Tasks section (`/help#tasks`) describes the skills, not the commands.
- `knowledge-hub --help` already exists (`HELP` in `tools/knowledge-hub/bin/knowledge-hub.mjs`: `help`,
  `--help` and no command print it, exit 0), but no document mentions it and no test reads it, so it can
  drift from the commands the CLI accepts.

## Decision

### One list, two spellings

The Skills block on the Agents page gets a two-way switch, **Agent skills** and **Terminal**, built from
the existing `TabsRoot`/`TabsList`/`TabsTab`/`TabsPanel` (`src/components/ui/tabs.tsx`). No new component,
no new token.

- **Agent skills** is the default and is today's list, unchanged.
- **Terminal** shows the same groups (`SKILL_FLOWS`), the same rows, in the same order, with the command
  slot showing what to type in a shell instead of the slash command. The summary and the access label
  (`Read`, `Write`, `Local edit`) are the same text as in the other view: one description per capability.
  After a machine is bound the Agent skills rows are compact (one line, summary a disclosure away). The Terminal
  rows are one line too, but with no disclosure: the commands are what a person selects and copies, and inside a
  `<summary>` a double-click folds the row instead. The summaries are in the Agent skills view.
- **Every row starts with `kh`.** The CLI ships a second bin name, `kh`, for `knowledge-hub`
  (`tools/knowledge-hub/package.json`, same file), and each Terminal row shows `kh search <words> [--tasks]`, so a
  copied row runs as it is. A line above the list says `kh` is short for `knowledge-hub` and either name works.
  (Amended 2026-12-10: the prefix was said once because `knowledge-hub` on every row wrapped a command to two or three
  lines in the page's narrow column, about 20rem; `kh ` is three characters, so that reason is gone.)
- A row with no terminal command, `hub-revise` (the agent edits a local file; no CLI command does that),
  stays in place and says "Agent only" where the command would be, so the two views line up row for row.
- Under the Terminal list, one line names the commands that have no skill: `status`, `doc list`,
  `doc pull` and `doc attach` (`configure` and `install-agent` are the setup line's), and says that `kh --help` lists
  every command and flag. A link, "Terminal guide", goes to `/help#tasks`, the public in-app guide.
- The switch state lives in component state only. Nothing is written to `localStorage`, a cookie or the
  URL; a reload returns to Agent skills.
- **Server and client split.** `Skills` (now in `skills-list.tsx`, so a test can render it) stays a server
  component and renders both lists. A small client
  component holds only the active tab and receives the two rendered lists as props. No data is fetched in
  the client.
- Keyboard and assistive technology come from the existing tabs (`role="tablist"`, arrow keys). The
  Terminal commands are `<code>` and wrap (`break-words`) rather than scroll sideways, as the setup line
  does.

### Data: a `cli` field, checked against the CLI

`AGENT_SKILLS` (`src/components/task-knowledge/agent-skills.ts`) gains `cli: readonly string[]`: the
commands the skill wraps, as a person would type them, without the `knowledge-hub ` prefix and without
`--profile`:

| Skill | `cli` |
|---|---|
| `hub-search` | `search <words> [--tasks]` |
| `hub-read` | `read <path-or-id>`, `read --task <taskResultId>` |
| `hub-feedback` | `feedback <documentId> [--all]` |
| `hub-revise` | none (empty) |
| `hub-export` | `export --new < task.json`, `export --task <taskId> < task.json` (the content is JSON on stdin, which an agent writes; the setup document shows its shape) |
| `hub-push` | `doc new --file <path>`, `doc update --file <path>` |

A second export, `TERMINAL_ONLY`, lists the commands above that have no skill, in the same form (with their
arguments; the page shows only their names).

A new unit test runs `node tools/knowledge-hub/bin/knowledge-hub.mjs --help` and requires that:

1. every `cli` and `TERMINAL_ONLY` entry names a command in that output: its leading words (up to the
   first `<`, `[` or `--`) begin a help line, and every flag in the entry appears on that same line;
2. every command the help output lists (by its first word, or its subcommand for `doc`) is covered by a
   `cli` entry or a `TERMINAL_ONLY` entry, apart from `configure` and `install-agent`, which the test names;
   so a command added to the CLI cannot be left off the page without a decision. `export --retry` and
   `--discard` are covered by `export` and are not listed on their own.

The existing `agent-skills-list.test.ts` (every skill on disk is listed, each in exactly one flow) is
unchanged.

### Words elsewhere

- **In-app guide**, Tasks section (`/help#tasks`), both languages: one item saying the same
  token works from a terminal, naming the commands and `knowledge-hub --help`. It is visible text in the section, not
  in a disclosure, because the Agents page's "Terminal guide" link opens that section.
  `user-guide-agent-access.test.ts` keeps passing; one assertion is added for the new item.
- **`docs/task-export-setup.md` and `.zh-TW.md`:** a short "Using the commands yourself" paragraph at the
  start of §4 pointing at `--help`, and a line in each that the Agents page lists the commands.
- **README (`.md` and `.zh-TW.md`):** one bullet in the documentation list linking the setup document, so
  the tutorial can be found.

## Goals

- A person who opens the Agents page can see, beside each skill, the command to run it in a terminal.
- The page and the CLI cannot disagree without a failing test.
- The setup flow stays where it is; the switch adds one tab row (about 37px) and nothing else on Agent skills.

## Non-goals

- A TUI, or any new CLI behaviour or command. (A TUI for unresolved discussions is a separate
  discussion, and depends on a decision about acting as the signed-in user, which this change does not
  touch.)
- Putting the full tutorial, the exit-code table or the `doc attach` recovery on the page. They stay in
  `docs/task-export-setup.md`.
- Serving `docs/*.md` from the Hub.
- Persisting the chosen tab.
- A Chinese Agents page. The page is English; the guide and the document are the localised places.

## Anti-goals

- The Terminal view must not make the token or the setup line easier to leak: it shows no token, and
  every command is a placeholder (`<path>`, `<documentId>`), never an example secret.
- It must not suggest the token can do more than it can. The Terminal view repeats nothing about
  scope; the text already on the page says what the token can read and write.

## Approaches considered

1. **A collapsed "Use from a terminal" section beside the Skills list.** Smallest change, but it splits
   one capability across two places, and a skill and its command are no longer read together.
2. **Show both spellings in every row.** No state, nothing hidden, but each row gets two lines of
   monospace and the compact list stops being compact.
3. **A switch over the same list (chosen).** The grouping and the per-row summary are said once, each
   capability is read in whichever spelling the reader works in, and the page is no taller. The cost is
   that one view is hidden, so Agent skills, today's list and the page's main path, is the default.

## Verification

- Unit: the CLI-help test above; a component test that Agent skills is selected on first render, that
  selecting Terminal shows the `cli` commands for all rows in the same group order, that `hub-revise`
  shows "Agent only", and that arrow keys move between the tabs.
- `make verify`.
- Before/after screenshots of the Agents page with and without a binding, both views, light and dark, and
  at a narrow width.

## Left to the builder

- The exact wording of the "Agent only" label and of the line under the Terminal list.
- Whether the switch is a `TabsList` above the Skills heading's list or sits in the heading row; it follows
  the design language's existing tab placement.
- Whether `TERMINAL_ONLY` and the test's exclusion list live in `agent-skills.ts` or beside the test:
  `TERMINAL_ONLY` is in `agent-skills.ts`, the two exclusions are in the test.

## Deviations from the draft

- The `knowledge-hub ` prefix is stated once above the list instead of on each row (see above), found by looking
  at the narrow column before the first commit.
- Verification screenshots come from a static harness that renders `SkillsWithTerminal` with the real Tailwind
  build in light and dark and at three widths; the page itself needs MariaDB, which this machine has not.
- Review (2026-12-09) found that `export` reads its content from stdin, so the bare command waits on the
  terminal; the rows show `< task.json`, and the guide item leaves `export` out. It also found that the "Terminal
  guide" link opened a collapsed disclosure, and that commands inside a compact `<summary>` could not be selected.
