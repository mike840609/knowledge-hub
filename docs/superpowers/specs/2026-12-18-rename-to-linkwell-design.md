# Rename to Linkwell

Status: proposed, 2026-12-18.

## Intent

The project is about to be promoted on Reddit. "Knowledge Hub" is too generic to search for or remember, so the
project takes one name, **Linkwell**, everywhere a reader or a user meets it. Someone who reads a post about Linkwell
should find Linkwell in the repository, the app, the docs and the command they type. People who already installed the
CLI or connected an agent must not notice anything breaking.

## Approaches

1. **Brand text only.** Change what people read (the app, README, docs) and leave every technical name as it is. Nothing
   breaks, but a reader who has just met "Linkwell" is told to run `knowledge-hub install-agent`.
2. **Rename everything, and keep the old names working (chosen).** New names everywhere. Each old technical name stays
   accepted beside the new one, so installed CLIs, agents and scripts keep working.
3. **Rename everything, with no compatibility.** The cleanest result, but every installed CLI and agent stops working
   until it is reinstalled.

Approach 2 was chosen because new users only ever see Linkwell, and existing users need to do nothing.

## What changes

Display name **Linkwell**; identifier **`linkwell`**.

- **User-facing text**: the page title, the sign-in page, the sidebar brand, the shared page and shared folder brand,
  in-app help (the user guide and import guide, English and 繁體中文), the sample tour page, README (both languages), user
  docs under `docs/` (both languages), the issue templates and the release title.
- **CLI**: the folder moves from `tools/knowledge-hub` to `tools/linkwell`, and its primary command is `linkwell` (the
  npm package name stays `knowledge-hub`; see Compatibility). CLI messages say `linkwell`.
- **Tarball**: the build packs `public/cli/linkwell.tgz`, which the server serves at `/cli/linkwell.tgz`. Docs and the
  in-app guide give this URL.
- **Token header**: the CLI sends `x-linkwell-export-token`.
- **Environment variable**: the CLI reads `LINKWELL_TIMEOUT_MS`.
- **CLI config and state directory**: `linkwell` (for example `~/.config/linkwell`).
- **Repository links** in docs, README, templates and scripts point to `github.com/mike840609/linkwell`. GitHub
  redirects the old URLs once the repository is renamed.
- **Maintainer-facing docs**: `CLAUDE.md` and `docs/development/maintainers.md` (with its `.zh-TW.md` companion) name
  the new paths and the compatibility aliases below.

## Compatibility (the old names keep working)

Every alias carries a `ponytail:` comment naming it as a compatibility alias. Remove it when the project drops
support for CLIs older than this release.

- **CLI commands**: `knowledge-hub` and `kh` stay as bin aliases of the same entry point.
- **npm package name** (amended after review): `tools/linkwell/package.json` stays named `knowledge-hub`. An earlier
  install owns the `knowledge-hub` and `kh` links in npm's global bin directory, and npm refuses (EEXIST) to let a package
  of another name claim them, so a `linkwell`-named package could not be installed over it. Users never type the package
  name; the folder, tarball, command and messages are all `linkwell`.
- **Tarball**: `/cli/knowledge-hub.tgz` still serves the same bytes as `/cli/linkwell.tgz`. Both paths are exempt from
  the site password and Google sign-in, each by exact pathname only (`src/lib/auth-paths.ts`,
  `src/lib/site-password.ts`).
- **Token header**: `/api/task-results/ingest` and `/api/agent/*` accept either `x-linkwell-export-token` or
  `x-knowledge-hub-export-token`. If both are present, the new one is used. If CORS preflight lists the old header
  anywhere, it lists the new one too.
- **Environment variable**: `LINKWELL_TIMEOUT_MS` is read first, then `KNOWLEDGE_HUB_TIMEOUT_MS`.
- **Config directory**: the CLI uses the old `knowledge-hub` directory if it exists, and `linkwell` otherwise. Nothing
  is moved or copied, so stored credentials and profiles keep working and cannot end up split across two directories.

## Deliberately unchanged

- **The self-hosted Compose project name (`knowledge-hub-self-hosted`) and its database name and user
  (`knowledge_hub`).** Changing either would make Docker create fresh volumes, so an existing install would appear
  empty.
- **The default image tag `knowledge-hub:local` and `KH_IMAGE`.** They are tied to `scripts/self-host-ops.sh` upgrades
  of existing installs.
- **The `<!-- knowledge-hub-recovery-title:v1:… -->` marker.** It is a stored data format inside documents and exports.
  Documents already written must still parse.
- **Internal prefixes**: `kh-` CSS classes, `kh.` localStorage keys (renaming them would reset every reader's saved
  preferences), the `KM_*` server environment variables, and the `/knowledge` base path.
- **The agent slash commands** `/hub-push`, `/hub-feedback`, `/hub-revise`, `/hub-search`, `/hub-read` and
  `/hub-export`, so people don't have to relearn them.
- **The historical records under `docs/superpowers/`** (specs, plans, verification, roadmaps). They describe what was
  true when they were written. This document records the change instead, and the "Current canonical documents" table
  links it.

## Outside the repository (for the owner)

- Rename the GitHub repository to `linkwell` when this change merges. Links in the change point there, and GitHub
  redirects the old URLs.
- After the rename, the container workflow publishes to `ghcr.io/mike840609/linkwell`; the deployment docs already name it.
- Add a new Vercel demo domain if wanted. Until then the docs keep linking `knowledge-hub-pied.vercel.app`.

## Spec deviation recorded

The task knowledge export design (Amendment 2) and the agent read access design (§4) name `/cli/knowledge-hub.tgz` and
`x-knowledge-hub-export-token`. This document amends both: the new names are primary, and the old ones remain exact
aliases with the same exemptions and authority, and nothing more.

## Verification

- The existing tests move to the new names.
- New tests show each old name still works:
  - The old header is accepted on ingest and on each agent route.
  - `/cli/knowledge-hub.tgz` serves the same bytes as `/cli/linkwell.tgz` with no session.
  - `KNOWLEDGE_HUB_TIMEOUT_MS` is honoured.
  - An existing `knowledge-hub` config directory is used.
  - The `knowledge-hub` and `kh` bins run.
- The tests that keep the share-link and task-export exceptions single (`share-link-single-exception`,
  `task-export-single-exception`, `agent-read-no-workspace-id`) still pass. They are updated only where they name a
  path.
- `make verify`, then the e2e specs for task export, agent read and agent documents.
- A search of the code for "Knowledge Hub" and `knowledge-hub` outside `docs/superpowers/` returns only the
  intentionally unchanged items and aliases listed above.

## Left to the builder

- The exact wording of each piece of help text, keeping its meaning.
- Whether the tarball alias is a second packed file or a route that serves the same file.
