# Rename to Linkwell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every place a reader or user meets the project name says Linkwell. Every old technical name keeps working.

**Architecture:** Three compatibility seams, each with its own test:
- the export token header, read once through one helper;
- the CLI tarball, packed under both names and exempt from sign-in by both exact paths;
- the CLI's own names: its bins, its environment variable and its config directory.

The rest is a rename of text and paths, with a final sweep that proves only the listed exceptions remain.

**Tech Stack:** Next.js 15 / TypeScript, Node ESM CLI (`.mjs`), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-rename-to-linkwell-design.md`

## Global Constraints

- Display name `Linkwell`; identifier `linkwell`.
- New names:
  - header `x-linkwell-export-token`;
  - tarball `/cli/linkwell.tgz`;
  - environment variable `LINKWELL_TIMEOUT_MS`;
  - config directory `linkwell`;
  - repository URL `https://github.com/mike840609/linkwell`.
- Old names stay accepted:
  - `x-knowledge-hub-export-token`;
  - `/cli/knowledge-hub.tgz`;
  - `KNOWLEDGE_HUB_TIMEOUT_MS`;
  - an existing `knowledge-hub` config directory;
  - the bins `knowledge-hub` and `kh`.
- Each compatibility alias carries a `ponytail:` comment of the form `// ponytail: <old name> kept for CLIs older than the Linkwell rename; drop with them.`
- Unchanged, per the spec:
  - `knowledge-hub-self-hosted`, `knowledge_hub`, `knowledge-hub:local`, `KH_IMAGE`;
  - the `knowledge-hub-recovery-title:v1` marker and the `khx_` token prefix;
  - `kh-` CSS, `kh.` localStorage, `KM_*`, `/knowledge`, the `hubUrl` config key;
  - `/hub-*` agent commands;
  - everything under `docs/superpowers/` except this plan, the spec and the canonical-documents table;
  - past `CHANGELOG.md` entries;
  - the Vercel demo URL `knowledge-hub-pied.vercel.app`.
- "Hub" inside "GitHub" is never touched. "the Hub" as a short name for the product becomes "Linkwell" in user-facing prose (README, `docs/*.md`, in-app help, CLI messages), never in identifiers (`hubUrl`, `/hub-push`, "Hub URL" flag names).

## Review Focus

1. **A request carrying both headers with different tokens.** The new header wins, and the old one is never consulted. Test in Task 1.
2. **An empty new header beside a valid old one.** It authenticates with the old one, as an old CLI behind a proxy that adds an empty header would. Test in Task 1.
3. **A user with an existing `~/.config/knowledge-hub` and no `linkwell` directory.** Profiles and credentials keep resolving, and no `linkwell` directory is created. Test in Task 3.
4. **`LINKWELL_TIMEOUT_MS` unset, `KNOWLEDGE_HUB_TIMEOUT_MS` set.** The old value is honoured. Test in Task 3.
5. **Paths near the two exempt tarball paths** (`/cli/linkwell.tgz/x`, `/cli/linkwell.tgz.map`, `/api/cli/linkwell.tgz`). They stay behind sign-in, as their `knowledge-hub` counterparts do. Test in Task 2.

---

### Task 1: Accept both export token headers

**Files:**
- Create: `src/lib/export-token-header.ts`
- Modify: `src/server/agent-read.ts` (drop `AGENT_TOKEN_HEADER`; both `request.headers.get(AGENT_TOKEN_HEADER)` calls use the helper)
- Modify: `src/app/api/task-results/ingest/route.ts` (drop `TOKEN_HEADER`; use the helper)
- Test: `tests/unit/export-token-header.test.ts`
- Modify: every test that imports `AGENT_TOKEN_HEADER`, or names the old header as the one the CLI sends, moves to `EXPORT_TOKEN_HEADER`. Find them with `git grep -n "x-knowledge-hub-export-token\|AGENT_TOKEN_HEADER" -- tests`.

**Interfaces:**
- Produces:
  - `EXPORT_TOKEN_HEADER = "x-linkwell-export-token"`
  - `LEGACY_EXPORT_TOKEN_HEADER = "x-knowledge-hub-export-token"`
  - `readExportToken(headers: Headers): string | null`
- Task 3 sends `EXPORT_TOKEN_HEADER`'s value from the CLI. The CLI cannot import TS, so it repeats the literal.

- [ ] **Step 1: Write the failing tests** in `tests/unit/export-token-header.test.ts`:
  - `"reads the Linkwell header"`: `readExportToken(new Headers({ "x-linkwell-export-token": "a" }))` is `"a"`.
  - `"still reads the Knowledge Hub header"`: `{ "x-knowledge-hub-export-token": "b" }` gives `"b"`.
  - `"prefers the Linkwell header when both are sent"`: both, `"a"` and `"b"`, gives `"a"`.
  - `"falls back when the Linkwell header is empty"`: new `""` and old `"b"` give `"b"`.
  - `"answers null with neither"`: `new Headers()` gives `null`.
- [ ] **Step 2:** Run `npx vitest run --config vitest.config.ts tests/unit/export-token-header.test.ts`. It should fail: the module is not found.
- [ ] **Step 3: Implement** `readExportToken` as `headers.get(EXPORT_TOKEN_HEADER) || headers.get(LEGACY_EXPORT_TOKEN_HEADER)`, with the ponytail comment on the legacy constant. Wire both routes through it.
- [ ] **Step 4: Add the old-header route cases:**
  - In `tests/unit/agent-read-routes.test.ts` and `tests/unit/agent-document-routes.test.ts`: one case each where a request with only `x-knowledge-hub-export-token` gets the same 200 as the new header.
  - In `tests/integration/task-export-http.test.ts`: one ingest case with only the old header, answering 201 or 200 as the existing new-header case does.
- [ ] **Step 5:** Run `npx vitest run --config vitest.config.ts tests/unit/export-token-header.test.ts tests/unit/agent-read-routes.test.ts tests/unit/agent-document-routes.test.ts`. Everything passes.
- [ ] **Step 6:** Commit: `feat: accept the x-linkwell-export-token header beside the old one`.

### Task 2: Serve and exempt the tarball under both names

**Files:**
- Modify: `scripts/pack-cli.mjs`. Write `linkwell.tgz`, then copy it to `knowledge-hub.tgz`: `copyFileSync` into the staging directory, then `renameSync`, keeping the atomic rename for both.
- Modify: `src/lib/auth-paths.ts` (add `/cli/linkwell.tgz`; keep the old path with the ponytail comment)
- Modify: `src/lib/site-password.ts` (the same in `EXEMPT_EXACT`, and in its doc comment)
- Modify: `tests/unit/task-export-cli-download.test.ts`

**Interfaces:**
- Produces: `public/cli/linkwell.tgz` and `public/cli/knowledge-hub.tgz`, identical bytes.
- Consumes: Task 3's CLI folder `tools/linkwell`. In this task `pack-cli.mjs` still reads `tools/knowledge-hub`, and Task 3 moves the path.

- [ ] **Step 1: Update the tests** in `tests/unit/task-export-cli-download.test.ts`:
  - `DOWNLOAD` becomes `/cli/linkwell.tgz`. Add `LEGACY_DOWNLOAD = "/cli/knowledge-hub.tgz"`.
  - Both are public for Google sign-in and the site password.
  - The `it.each` list of near paths adds the `linkwell` forms: `/cli/linkwell.tgz/x`, `/cli/linkwell.tgz.map`, `/api/cli/linkwell.tgz`. All stay protected.
  - The packer writes exactly `["knowledge-hub.tgz", "linkwell.tgz"]` (sorted), with no staging directory left, also under the spaced path.
  - `readFileSync` of both is byte-equal.
- [ ] **Step 2:** Run `npx vitest run --config vitest.config.ts tests/unit/task-export-cli-download.test.ts`. It fails on the new path and file names.
- [ ] **Step 3:** Implement the packer and exempt-path changes above.
- [ ] **Step 4:** Rerun the test from Step 2, then `tests/unit/share-link-single-exception.test.ts`, `tests/unit/task-export-single-exception.test.ts` and `tests/unit/agent-read-no-workspace-id.test.ts`. All pass. If one of the last three lists exempt paths, it gains `/cli/linkwell.tgz` and nothing else.
- [ ] **Step 5:** Commit: `feat: serve the CLI at /cli/linkwell.tgz and keep the old path`.

### Task 3: Rename the CLI to linkwell

**Files:**
- Move: `git mv tools/knowledge-hub tools/linkwell`, then `git mv tools/linkwell/bin/knowledge-hub.mjs tools/linkwell/bin/linkwell.mjs`.
- Modify: `tools/linkwell/package.json`:
  - `"name": "linkwell"`;
  - `"bin": { "linkwell": "bin/linkwell.mjs", "knowledge-hub": "bin/linkwell.mjs", "kh": "bin/linkwell.mjs" }`;
  - description says Linkwell.
- Modify: `tools/linkwell/src/project-config.mjs`. `userDirs()` returns the `knowledge-hub` config and state directories when the old config directory exists, otherwise the `linkwell` ones, on Windows and elsewhere alike. It creates nothing.
- Modify: `tools/linkwell/src/export.mjs`. `timeoutMs()` reads `LINKWELL_TIMEOUT_MS ?? KNOWLEDGE_HUB_TIMEOUT_MS ?? 30_000`.
- Modify: `tools/linkwell/src/export.mjs` and `tools/linkwell/src/read.mjs`. Send `"x-linkwell-export-token"`.
- Modify: every message, usage line and help text in `tools/linkwell/` names `linkwell` as the command and Linkwell as the product. "the Hub" becomes "Linkwell" in messages. The `--hub-url` flag and the `hubUrl` key stay.
- Modify: the agent skills in `tools/linkwell/agent/**`: commands become `linkwell …`, and the product name becomes Linkwell.
- Modify: every reference to the folder or bin path. Find them with `git grep -n "tools/knowledge-hub\|bin/knowledge-hub" -- . ':!docs/superpowers'`. This covers `scripts/pack-cli.mjs`, `scripts/build.mjs`, `Dockerfile`, `.dockerignore`, `src/components/task-knowledge/agent-skills.ts` and the CLI tests.
- Test: the existing CLI tests (`tests/unit/task-export-cli.test.ts`, `agent-read-cli.test.ts`, `agent-document-cli.test.ts`, `agent-read-skills.test.ts`, `agent-skills-cli.test.ts`, `agent-skills-list.test.ts`, `task-export-agent-instructions.test.ts`, `tests/e2e/task-export-flow.spec.ts`) move to the new path, command name, header and `LINKWELL_TIMEOUT_MS`. Add `tests/unit/linkwell-cli-compat.test.ts`.

**Interfaces:**
- Consumes: Task 1's header value `x-linkwell-export-token`.
- Produces: `userDirs(): { config: string; state: string }`, unchanged shape.

- [ ] **Step 1: Write the failing tests** in `tests/unit/linkwell-cli-compat.test.ts`:
  - `"keeps knowledge-hub and kh as bins of the same entry"`: the bin map in `tools/linkwell/package.json` equals `{ linkwell: "bin/linkwell.mjs", "knowledge-hub": "bin/linkwell.mjs", kh: "bin/linkwell.mjs" }`.
  - `"uses an existing knowledge-hub config directory and creates no linkwell one"`:
    - set up a temp `XDG_CONFIG_HOME` holding `knowledge-hub/profiles.json`;
    - `userDirs().config` ends with `knowledge-hub`;
    - after a `configure` run through the bin, no `linkwell` directory exists.
  - `"uses linkwell when no old directory exists"`: an empty temp `XDG_CONFIG_HOME` gives `userDirs().config` ending with `linkwell`.
  - `"honours KNOWLEDGE_HUB_TIMEOUT_MS when LINKWELL_TIMEOUT_MS is unset"`: with `{ KNOWLEDGE_HUB_TIMEOUT_MS: "1234" }`, `timeoutMs()` is `1234`. With both set, `LINKWELL_TIMEOUT_MS` wins.
- [ ] **Step 2:** Run `npx vitest run --config vitest.config.ts tests/unit/linkwell-cli-compat.test.ts`. It fails: `tools/linkwell` does not exist.
- [ ] **Step 3:** Implement the moves and changes listed under Files.
- [ ] **Step 4:** Run `npx vitest run --config vitest.config.ts tests/unit/linkwell-cli-compat.test.ts tests/unit/task-export-cli.test.ts tests/unit/agent-read-cli.test.ts tests/unit/agent-document-cli.test.ts tests/unit/agent-read-skills.test.ts tests/unit/agent-skills-cli.test.ts tests/unit/agent-skills-list.test.ts tests/unit/task-export-agent-instructions.test.ts tests/unit/task-export-cli-download.test.ts`. Everything passes.
- [ ] **Step 5:** Commit: `feat: rename the CLI to linkwell, keeping knowledge-hub and kh`.

### Task 4: Rename the product in the app

**Files:**
- Modify every user-visible string and code comment that names the product under `src/`, found with `git grep -n "Knowledge Hub\|knowledge-hub" -- src`. Leave these as they are:
  - `src/lib/recovered-title.ts`;
  - the legacy constants from Tasks 1 and 2;
  - `src/modules/task-knowledge/domain/export-credential.ts`, apart from its comment's product name. `khx_` stays.

  Notable places:
  - `src/app/layout.tsx` (`title: "Linkwell"`), `src/app/login/page.tsx`, `src/app/s/[token]/page.tsx`, `src/app/s/[token]/shared-folder-page.tsx`;
  - `src/components/shell/app-shell.tsx`, `src/components/shell/topbar.tsx`;
  - the `src/middleware.ts` Basic realm (`"Linkwell"`);
  - `src/components/task-knowledge/task-export-setup.tsx`: the setup line is `npm install -g ${origin}/cli/linkwell.tgz && linkwell install-agent && linkwell configure …`;
  - `src/components/task-knowledge/skills-list.tsx`: the Terminal rows start with `linkwell`, and the note says `kh` and `knowledge-hub` also work;
  - `src/components/task-knowledge/agent-diagram.tsx`;
  - `src/components/help/user-guide-content.ts` and `src/components/imports/import-guide-content.ts`, English and 繁體中文, with "the Hub" changed to "Linkwell" in prose;
  - `public/sample-wiki/tour.html`.
- Test: every unit and e2e test asserting the old text or setup line, found with `git grep -n "Knowledge Hub\|knowledge-hub" -- tests`. That includes `tests/e2e/task-export-my-space.spec.ts`, which also fetches `/cli/linkwell.tgz` and `/cli/knowledge-hub.tgz` and expects equal bodies, and `tests/unit/skills-list-terminal.test.tsx`.

**Interfaces:**
- Consumes: Task 2's `/cli/linkwell.tgz`, Task 3's `linkwell` command.

- [ ] **Step 1:** Update the tests listed above to the new text. The e2e tarball check fetches both paths and asserts `expect(await legacy.body()).toEqual(await current.body())`.
- [ ] **Step 2:** Run `npx vitest run --config vitest.config.ts tests/unit/skills-list-terminal.test.tsx`. It fails on the old text.
- [ ] **Step 3:** Change the strings.
- [ ] **Step 4:** Run `npx vitest run --config vitest.config.ts`. The full unit suite passes.
- [ ] **Step 5:** Commit: `feat: call the product Linkwell in the app`.

### Task 5: Rename the product in docs, repository files and scripts

**Files:**
- Modify:
  - `README.md`, `README.zh-TW.md`;
  - every `docs/*.md` and its `.zh-TW.md`;
  - `docs/operations/*`, `docs/development/*`, `docs/images/README.md`;
  - the `docs/images/banner-*.svg` text;
  - `CONTRIBUTING*.md`, `SECURITY*.md`;
  - `.github/ISSUE_TEMPLATE/*`;
  - `.github/workflows/release.yml` (release title `Linkwell $GITHUB_REF_NAME`);
  - `scripts/github-profile.sh`, `scripts/release-notes.mjs` (repo `mike840609/linkwell`);
  - `scripts/screenshots/folder-sync-first-wave.ts` (temp dir name).

  In all of these, GitHub URLs move to `mike840609/linkwell`, and "Knowledge Hub" and "the Hub" become Linkwell in prose.
- Modify: the root `package.json` (`"name": "linkwell"`), then `npm install --package-lock-only`. Check `pnpm-lock.yaml`; run `pnpm import && pnpm install` only if it changed. Also `scripts/test/reporting/package.json` and its lock `name` fields (`linkwell-e2e-reporting`).
- Modify: `CHANGELOG.md`. Add an `Unreleased` entry: "Renamed to Linkwell. The `knowledge-hub` and `kh` commands, `/cli/knowledge-hub.tgz` and the old token header keep working." Past entries stay.
- Modify: `CLAUDE.md`:
  - the exempt paths name `/cli/linkwell.tgz`, with `/cli/knowledge-hub.tgz` kept as an alias;
  - the header and folder references;
  - a line pointing to the rename spec.
- Modify: `docs/development/maintainers.md` and `.zh-TW.md`. Add the rename spec to the "Current canonical documents" table.
- Leave: `compose.self-hosted.yaml`, `.github/workflows/container.yml`, `scripts/self-host-ops.sh` (see Global Constraints).

- [ ] **Step 1:** Make the changes listed above.
- [ ] **Step 2:** Read `scripts/release-notes.mjs` and confirm its heading assertion now expects `https://github.com/mike840609/linkwell/releases/tag/`. The next release's `CHANGELOG.md` heading must use that URL. No test covers this script.
- [ ] **Step 3:** Run the sweep: `git grep -n -i -E "knowledge[ _-]?hub" -- . ':!docs/superpowers' ':!CHANGELOG.md'`. Every remaining line is one of the Global Constraints exceptions or a compatibility alias with its ponytail comment. Fix anything else.
- [ ] **Step 4:** Run `git grep -n -E "\b[Tt]he Hub\b" -- README*.md docs/*.md src/components/help src/components/imports tools/linkwell`. Nothing is left, or only identifiers.
- [ ] **Step 5:** Commit: `docs: rename the project to Linkwell`.

### Task 6: Verify the whole branch

- [ ] **Step 1:** Run `make verify`. Unit tests, typecheck, lint and build all pass. The build packs both tarballs.
- [ ] **Step 2:** Run e2e with local MariaDB: `npm run test:e2e -- tests/e2e/task-export-flow.spec.ts tests/e2e/task-export-my-space.spec.ts tests/e2e/task-search-my-space.spec.ts tests/e2e/zz-agent-documents.spec.ts tests/e2e/user-guide-screenshots.spec.ts --trace off`. Everything passes.
- [ ] **Step 3:** Run integration: `npx vitest run --config vitest.integration.config.ts tests/integration/task-export-http.test.ts tests/integration/agent-read-http.test.ts`. Everything passes.
- [ ] **Step 4:** Run a whole-branch review against the spec. Fix what it finds, then rerun Steps 1–3 if code changed.
