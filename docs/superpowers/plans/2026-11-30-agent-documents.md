# Agent Documents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner upload a local Markdown document into a bounded `Agent Documents` Source through `/hub-push`, iterate it from visible reviewer discussion through `/hub-feedback`, and keep PM / users / developers read-and-comment-only through the existing NAMED share links.

**Architecture:** Reuse the Phase 5 `createDocumentInTransaction` / `createRevisionInTransaction` services inside one `KnowledgeUnitOfWork.run`, add a stable `AGENT_DOCUMENTS` Source role as the credential's write boundary, and add one fixed agent route family (`/api/agent/agent-documents`) with create, update, feedback, file and list. The CLI gets `doc new|update|attach|pull|list` and `feedback`; two Skills install alongside the existing three.

**Tech Stack:** Next.js 15 route handlers, TypeScript, MariaDB 10.11, Node 20 CLI (no new dependencies), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-agent-documents-design.md`

## Global Constraints

- Every agent write stays inside the binding owner's `PERSONAL` My Space; `personalWorkspaceOnly` is the only workspace authority.
- No file under `src/app/api/agent/**` spells `workspaceId` or `workspace_id`, accepts a `sourceId`, or reads a header; the token header is read only in `src/server/*.ts`.
- The write boundary is the Source whose `source_role = 'AGENT_DOCUMENTS'`; no other Source may be created or updated. The credential never gains general `document.write`.
- Share links stay read-only: no Markdown edit and no revision write for a recipient. NAMED links remain the only collaboration path.
- Revisions are immutable; every update sends `expectedCurrentRevisionId` and a stale base is `409 REVISION_CONFLICT` with no write.
- No automatic upload, hook, watcher, MCP, or agent-authored comment/mention/share.
- Exact pathname exemptions only: `/api/agent/agent-documents` joins `src/lib/auth-paths.ts` and `src/lib/site-password.ts`.
- CLI exit codes keep the existing meanings: `0` done, `2` local refusal, `3` no trustworthy answer, `4` owner action. The token never appears in output or process arguments.
- Markdown only, UTF-8; use `MAX_MARKDOWN_BYTES` (`src/lib/markdown-limits.ts`) and the Web editor's `MAX_TITLE_LENGTH` (`src/server/authoring-input.ts`, 512), not the Task Result one. The CLI runs `secretRule` before sending.
- `agent` is an open, audit-only slug (`^[a-z0-9-]{1,32}$`). Do not reuse or copy `TASK_AGENTS`; that list is closed only because `ck_task_search_agent` stores it.
- The Agents page stays agent-neutral (#396): no copy names Claude Code or OpenCode as the only agents.
- Commit only when the owner asks. The commit steps below are for that case.
- Verification commands: unit `npx vitest run --config vitest.config.ts tests/unit/<file>`; integration `make db-up` once, then `npm run test:integration -- tests/integration/<file>` (`vitest.config.ts` includes only `tests/unit/**`, and `scripts/test/integration.ts` migrates the test database); full gates `make verify`, `make test-integration`, `make test-e2e`.

## Review Focus

These are the conditions most likely to make the feature unsafe or surprising. Each has a test in the task that owns the code.

1. A write aimed at `Notes` or any non-`AGENT_DOCUMENTS` Source must answer 404 and leave no document.
2. A renamed `Agent Documents` Source must still resolve by role; an archived one must answer 409 and never be duplicated by `ensureAgentDocumentsSource`.
3. Hidden threads, hidden comments and retracted comments must never appear in the feedback JSON, and a thread left with no comment after filtering is omitted.
4. A stale `expectedCurrentRevisionId` must return 409 and leave the current revision untouched.
5. Documents stay in their boundary both ways: no file outside the project is read or sent, and the default `Notes` never resolves to a role Source. A second create of the same document must not make a second document: the server refuses a title already in `Agent Documents` with `409 DUPLICATE_TITLE` (under the Source lock) unless `newDocument: true`, so a timeout retry and a direct CLI call are both covered. Attaching a file to a document (`doc attach`) writes nothing to the Hub.
6. Frontmatter must be stripped from R2's body; it must never appear as visible `---` text. R2's metadata is the file's frontmatter plus `title` (`{ title }` without one), and `metadata.title` always equals the revision title.
7. An update must never silently overwrite a Hub edit: the base is the revision the file was last uploaded as (recorded by the CLI), never the current one from `doc list`.
8. Every "cannot change a document" sentence (export and read design documents, `CLAUDE.md`, the setup line, the user guide, the setup docs) is rewritten to the bounded write, not left beside it.

---

## File Structure

**Schema and Source**
- Create `src/infrastructure/database/mariadb/migrations/037-agent-documents-source-role.ts`
- Modify `src/infrastructure/database/mariadb/migrations/index.ts`
- Modify `src/modules/knowledge/domain/source-policy.ts`
- Modify `src/modules/sources/domain/source.ts`
- Modify `src/infrastructure/database/mariadb/repositories/sources.ts`
- Modify `src/infrastructure/database/mariadb/repositories/source-policy.ts`
- Create `src/modules/sources/application/ensure-agent-documents-source.ts`

**Write and read services**
- Create `src/modules/knowledge/domain/agent-document.ts`
- Create `src/modules/knowledge/application/agent-document-service.ts`
- Modify `src/modules/knowledge/domain/document-review.ts`
- Modify `src/modules/knowledge/application/document-review-service.ts`

**HTTP**
- Create `src/server/agent-document-input.ts`
- Create `src/app/api/agent/agent-documents/route.ts`
- Modify `src/server/agent-read.ts` (error mapping and the `agentDocumentHttp` wrapper)
- Modify `src/server/composition.ts`
- Modify `src/lib/auth-paths.ts`, `src/lib/site-password.ts`

**CLI**
- Create `tools/knowledge-hub/src/doc.mjs`
- Create `tools/knowledge-hub/src/feedback.mjs`
- Modify `tools/knowledge-hub/src/read.mjs` (export `context`, `request`, `failure`, `untrusted`)
- Modify `tools/knowledge-hub/src/state.mjs` (the recorded base revision)
- Modify `tools/knowledge-hub/bin/knowledge-hub.mjs`

**Skills and surfaces**
- Create `tools/knowledge-hub/agent/hub-push/SKILL.md`
- Create `tools/knowledge-hub/agent/hub-feedback/SKILL.md`
- Create `tools/knowledge-hub/agent/opencode/hub-push.md`
- Create `tools/knowledge-hub/agent/opencode/hub-feedback.md`
- Modify `tools/knowledge-hub/src/install-agent.mjs`
- Modify `src/components/task-knowledge/agent-skills.ts`
- Modify `src/components/task-knowledge/agent-diagram.tsx`
- Modify `src/components/task-knowledge/skills-info.tsx`
- Modify `src/components/task-knowledge/task-export-setup.tsx` (the setup-line note)
- Modify `src/modules/task-knowledge/application/ingest-task-result.ts` (comment only)
- Modify `docs/task-export-setup.md`, `docs/task-export-setup.zh-TW.md`
- Modify `docs/development/maintainers.md`, `docs/development/maintainers.zh-TW.md`
- Modify `src/components/help/user-guide-content.ts` (both languages)

**Contracts that must move with the code**
- Modify `CLAUDE.md` (both credential sentences and the exemption list)
- Modify `docs/superpowers/specs/2026-11-10-agent-read-access-design.md` (amendment: scope line, §2, §4, §5)
- Modify `docs/superpowers/specs/2026-11-27-agents-destination-design.md` (amendment)
- Modify `docs/superpowers/specs/2026-11-04-task-knowledge-export-design.md` (amendment)

**Tests**
- Create `tests/integration/source-role.test.ts`
- Create `tests/integration/ensure-agent-documents-source.test.ts`
- Create `tests/integration/agent-document-service.test.ts`
- Create `tests/integration/agent-review-projection.test.ts`
- Modify `tests/unit/document-review-domain.test.ts`
- Modify `tests/unit/auth-paths.test.ts`, `tests/unit/site-password.test.ts`
- Modify `tests/unit/user-guide-agent-access.test.ts`
- Create `tests/unit/agent-document-routes.test.ts`
- Create `tests/unit/agent-document-cli.test.ts`
- Create `tests/unit/fake-hub.ts`
- Create `tests/e2e/zz-agent-documents.spec.ts`
- Modify `tests/unit/agent-read-cli.test.ts` (use the shared FakeHub)
- Modify `tests/unit/agent-read-no-workspace-id.test.ts`
- Modify `tests/unit/agent-skills-list.test.ts` (already derives from folders)
- Modify `tests/unit/task-export-agent-instructions.test.ts`
- Modify `tests/unit/agent-read-skills.test.ts`
- Modify `tests/unit/task-export-setup-page.test.tsx`

---

### Task 1: Source role marker

**Files:**
- Create: `src/infrastructure/database/mariadb/migrations/037-agent-documents-source-role.ts`
- Modify: `src/infrastructure/database/mariadb/migrations/index.ts`
- Modify: `src/modules/knowledge/domain/source-policy.ts`
- Modify: `src/modules/sources/domain/source.ts`
- Modify: `src/infrastructure/database/mariadb/repositories/sources.ts`
- Modify: `src/infrastructure/database/mariadb/repositories/source-policy.ts`
- Test: `tests/integration/source-role.test.ts`

**Interfaces:**
- Produces: `SOURCE_ROLES`, `SourceRole`, `sourceRole?: SourceRole | null` on `SourcePolicy` and `KnowledgeSource`.
- Produces: `MariaDbSourceRepository` reads/writes the new column; `MariaDbSourcePolicyRepository` projects it.

- [ ] **Step 1: Write the failing integration test**

Create `tests/integration/source-role.test.ts` with three cases:
- Insert a HUB source with `sourceRole: "AGENT_DOCUMENTS"` through `MariaDbUnitOfWork.run(r => r.sources.insert(...))`; read it through `r.sourcePolicy.findById(id)` and expect `sourceRole === "AGENT_DOCUMENTS"`.
- Insert two HUB sources with no `sourceRole` in the same workspace; both succeed and read `null`.
- A second `AGENT_DOCUMENTS` source in the same workspace rejects on the unique key.
Use the existing `seedMySpace` fixture for a workspace and actor.

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:integration -- tests/integration/source-role.test.ts`
Expected: FAIL because `sourceRole` is not a column/type yet.

- [ ] **Step 3: Add the migration and types**

Migration `version: 37`, `name: "agent-documents-source-role"`:

```sql
ALTER TABLE knowledge_sources
  ADD COLUMN source_role VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER ownership,
  ADD CONSTRAINT ck_sources_role CHECK (source_role IS NULL OR source_role = 'AGENT_DOCUMENTS'),
  ADD UNIQUE KEY uq_sources_workspace_role (workspace_id, source_role)
```

NULLs repeat under a unique key, so no existing Source collides.

Register `agentDocumentsSourceRoleMigration` in `migrations/index.ts`.

In `src/modules/knowledge/domain/source-policy.ts` add:

```ts
export const SOURCE_ROLES = ["AGENT_DOCUMENTS"] as const;
export type SourceRole = (typeof SOURCE_ROLES)[number];
```

Add `sourceRole?: SourceRole | null` to `SourcePolicy` and `KnowledgeSource`. In `MariaDbSourceRepository.mapSource` map `source_role`; in `insert`, add `source_role` and pass `source.sourceRole ?? null`. In `MariaDbSourcePolicyRepository.map`, pass `sourceRole: source.sourceRole ?? null`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm run test:integration -- tests/integration/source-role.test.ts` and `npx vitest run --config vitest.config.ts tests/unit/migration-versions.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit (only if the owner asked)**

```bash
git add src/infrastructure/database/mariadb/migrations/037-agent-documents-source-role.ts src/infrastructure/database/mariadb/migrations/index.ts src/modules/knowledge/domain/source-policy.ts src/modules/sources/domain/source.ts src/infrastructure/database/mariadb/repositories/sources.ts src/infrastructure/database/mariadb/repositories/source-policy.ts tests/integration/source-role.test.ts
git commit -m "feat: add the Agent Documents source role"
```

---

### Task 2: Agent Documents Source provisioning

**Files:**
- Create: `src/modules/sources/application/ensure-agent-documents-source.ts`
- Modify: `src/modules/sources/application/ensure-default-hub-source.ts`
- Test: `tests/integration/ensure-agent-documents-source.test.ts`

**Interfaces:**
- Consumes: `SourceUnitOfWork`, `SourceRole` from Task 1.
- Produces:
  ```ts
  export const AGENT_DOCUMENTS_SOURCE_NAME = "Agent Documents";
  export function findAgentDocumentsSource(unitOfWork: SourceUnitOfWork, caller: CallerContext, workspaceId: string): Promise<{ id: string; status: "ACTIVE" | "ARCHIVED" } | null>;
  export function ensureAgentDocumentsSource(unitOfWork: SourceUnitOfWork, caller: CallerContext, workspaceId: string): Promise<string>;
  ```

- [ ] **Step 1: Write the failing integration test**

Cover:
- First `ensureAgentDocumentsSource` creates exactly one Source with `sourceType: "HUB"`, `ownership: "HUB_MANAGED"`, `sourceRole: "AGENT_DOCUMENTS"`, `name: "Agent Documents"`.
- A second call returns the same ID and the workspace has one `AGENT_DOCUMENTS` Source.
- Rename the Source via `r.sources.updateName`; `ensure` still returns it (role, not name).
- Archive it via `r.sources.updateStatus`; `ensure` still returns the same ID, and `findAgentDocumentsSource` returns `{ status: "ARCHIVED" }`.
- `findAgentDocumentsSource` returns `null` before the first create.
- In a My Space with no `Notes`: upload a document (creating `Agent Documents`), rename that Source to `Notes`, then call `ensureDefaultHubSource` and create a document there as the Web editor does. The two documents are in different Sources, and the second Source has no role.

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:integration -- tests/integration/ensure-agent-documents-source.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the two functions**

Mirror `ensureDefaultHubSource`:
- `findAgentDocumentsSource` uses `unitOfWork.read`, `workspaceAccess.requireWorkspaceRead(caller, workspaceId)`, and `sourcePolicy.listByWorkspaceId(workspaceId, { includeArchived: true })`, selecting `sourceRole === "AGENT_DOCUMENTS"`.
- `ensureAgentDocumentsSource` first runs a shared-lock `unitOfWork.run` with `lockWorkspaceForMutation(..., "content-write")` and the same lookup; if found return it. Otherwise it inserts in that same shared-lock transaction (never `{ exclusive: true }`: `tests/unit/workspace-lock-modes.test.ts` allows that only without a unique key); a unique-key failure from a concurrent insert re-reads by role and returns that Source. The insert uses `name: AGENT_DOCUMENTS_SOURCE_NAME`, `sourceType: "HUB"`, `ownership: "HUB_MANAGED"`, `sourceRole: "AGENT_DOCUMENTS"`, `status: "ACTIVE"`, `syncVersion: 0`.
- In `ensure-default-hub-source.ts`, `findDefaultHub` also requires `(source.sourceRole ?? null) === null` (its parameter type gains `sourceRole`), so a role Source renamed to `Notes` is never the default (spec §3.1).

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm run test:integration -- tests/integration/ensure-agent-documents-source.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit (only if the owner asked)**

```bash
git add src/modules/sources/application/ensure-agent-documents-source.ts src/modules/sources/application/ensure-default-hub-source.ts tests/integration/ensure-agent-documents-source.test.ts
git commit -m "feat: provision the Agent Documents source by role"
```

---

### Task 3: AgentDocumentService create and update with atomic audit

**Files:**
- Create: `src/modules/knowledge/domain/agent-document.ts`
- Create: `src/modules/knowledge/application/agent-document-service.ts`
- Modify: `src/lib/markdown-export.ts` (`documentMarkdownFile`), `src/lib/markdown-limits.ts` (`MAX_DOCUMENT_FILE_JSON_BYTES`)
- Modify: `src/modules/knowledge/application/internal/create-document.ts`, `src/modules/knowledge/application/internal/create-revision.ts` (the `AGENT_DOCUMENTS` write rules, spec §4.5)
- Test: `tests/integration/agent-document-service.test.ts`, `tests/unit/markdown-export.test.ts`, `tests/unit/agent-documents-write-points.test.ts`

**Interfaces:**
- Consumes: `createDocumentInTransaction`, `createRevisionInTransaction`, `KnowledgeUnitOfWork`, `KnowledgeMetadata`.
- Produces:
  ```ts
  /** Audit-only and open: nothing stores or filters it (spec §4.1). */
  export const AGENT_NAME = /^[a-z0-9-]{1,32}$/;

  export type AgentDocumentAudit = { bindingId: string; agent?: string };
  export type AgentDocumentCreateInput = { title: string; markdown: string; metadata: KnowledgeMetadata; newDocument: boolean };
  /** code DUPLICATE_TITLE; a plain DomainError, mapped to 409 by the route (spec §4). */
  export class DuplicateDocumentTitleError extends DomainError {
    constructor(readonly candidates: { documentId: string; title: string; revisionId: string }[]);
  }
  export type AgentDocumentCreateResult = { documentId: string; sourceId: string; revisionId: string; revisionNo: 1 };
  export type AgentDocumentUpdateInput = {
    documentId: string;
    expectedCurrentRevisionId: string;
    title?: string;
    frontmatterTitle?: string;
    markdown: string;
    metadata: KnowledgeMetadata;
  };
  export type AgentDocumentUpdateResult = { documentId: string; sourceId: string; revisionId: string; revisionNo: number; changed: boolean };

  export class AgentDocumentService {
    constructor(unitOfWork: KnowledgeUnitOfWork);
    create(caller: CallerContext, sourceId: string, input: AgentDocumentCreateInput, audit: AgentDocumentAudit): Promise<AgentDocumentCreateResult>;
    update(caller: CallerContext, input: AgentDocumentUpdateInput, audit: AgentDocumentAudit): Promise<AgentDocumentUpdateResult>;
  }
  ```

- [ ] **Step 1: Write the failing integration test**

Cover:
- Create in an `AGENT_DOCUMENTS` Source: R1 exists, `sourceId` matches, and a `workspace_audit_events` row has `event_type = "AGENT_DOCUMENT_CREATED"`, `actor_user_id = owner`, and payload `{ bindingId, agent: "claude-code", revisionId, sourceId }`.
- Create with a title an ACTIVE document in the same `AGENT_DOCUMENTS` Source already has rejects `DuplicateDocumentTitleError` listing every match (`documentId`, `title`, `revisionId`) and writes nothing (no document, no audit); with `newDocument: true` it creates. An archived document or a `Notes` document with that title is not a candidate. Two concurrent creates of one title: one commits, the other rejects `DUPLICATE_TITLE`.
- R1's `metadata.title` equals its title, whatever the title's source; R2's likewise, including when the title falls back to the current one and the file has no frontmatter.
- The shared rules (spec §4.5), through the Web path (`HubKnowledgeCommandService`, as `PATCH /api/documents/:id` calls it): on an `AGENT_DOCUMENTS` document, a Web save whose document file passes `MAX_DOCUMENT_FILE_JSON_BYTES` JSON-encoded rejects `CONTENT_TOO_LARGE` and writes nothing; a rename without `updateMetadataTitle` stores `metadata.title` equal to the new title, and updating with `documentMarkdownFile` of that revision and its ID is `changed: false`. A create whose request fits but whose re-serialized document file does not rejects `CONTENT_TOO_LARGE` and stores nothing. A `Notes` document is unaffected by both rules.
- Create against a HUB Source without the role (for example the `Notes` Source) rejects with `SOURCE_NOT_FOUND`/`DOCUMENT_NOT_FOUND` and writes nothing.
- Update with the current base creates R2, keeps R1, applies the title precedence, takes the input metadata (an empty object clears R1's), and writes `AGENT_DOCUMENT_REVISED`.
- Update with a stale base **and changed content** rejects `REVISION_CONFLICT`, leaves the current revision as it was, and writes no audit event. (A stale base with the current content is `changed: false`, as `createRevisionInTransaction` already answers.)
- Update a document in another user's My Space (a second `seedMySpace`) rejects 404 and writes nothing.
- An audit append that throws (wrap the repositories so `auditEvents.append` rejects) rolls back the create (no document, no R1) and the update (no R2).
- Update a document in a non-`AGENT_DOCUMENTS` Source rejects 404.
- Update with identical content returns `changed: false` and writes no audit event.
- Archived Source rejects `SOURCE_ARCHIVED`; archived document rejects `DOCUMENT_ARCHIVED`.

Use `seedMySpace` (`tests/integration/task-knowledge-fixtures.ts`) plus a helper that inserts a HUB Source with `sourceRole: "AGENT_DOCUMENTS"`, and `callerFromIdentity(owner)` with `personalWorkspaceOnly: workspaceId`.

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run test:integration -- tests/integration/agent-document-service.test.ts`
Expected: FAIL because `AgentDocumentService` does not exist.

- [ ] **Step 3: Add the domain types**

In `src/modules/knowledge/domain/agent-document.ts` define `AGENT_NAME` and the result/summary types used by later tasks. Keep the service input/result types in the service file.

- [ ] **Step 4: Implement create**

In one `unitOfWork.run`:
1. Lock the Source with `r.sourcePolicy.lockById(sourceId)` (the row lock `createDocumentInTransaction` takes anyway; taking it first serializes the duplicate check); require `sourceRole === "AGENT_DOCUMENTS"`, `sourceType === "HUB"`, `ownership === "HUB_MANAGED"`, `workspaceId === caller.personalWorkspaceOnly`. A mismatch throws `SourceNotFoundError`; `status !== "ACTIVE"` throws `SourceArchivedError`.
2. Unless `newDocument`, filter `r.tree.listBySource(sourceId)` alone: `nodeType === "DOCUMENT"`, node `status === "ACTIVE"`, `documentStatus === "ACTIVE"`, `title === title`; map `{ documentId, title, revisionId: currentRevisionId }`. Any match throws `DuplicateDocumentTitleError(matches)`. Never call `revisions.findCurrent` here: it loads every body and metadata while the Source lock is held. ponytail: one tree query per create; add a title-indexed query if `Agent Documents` grows large.
3. Add `documentMarkdownFile({ title, markdown, metadata })` to `src/lib/markdown-export.ts`: `` `---\n${stringify({ ...metadata, title })}---\n${markdown}` ``, one newline after the fence (not `exportMarkdown`, whose blank line `parseGenericMarkdownText` keeps as a leading `\n`, spec §4.4), and `MAX_DOCUMENT_FILE_JSON_BYTES = 4 * 1024 * 1024` to `src/lib/markdown-limits.ts`. Unit test in `tests/unit/markdown-export.test.ts`: for `# Spec\nbody` and `\n# Spec\nbody`, `parseGenericMarkdownText(documentMarkdownFile(x))` returns the body byte for byte and the same metadata, and `isRevisionContentUnchanged` is true.
   In `agent-document.ts` add the pure `applyAgentDocumentsRules(input: { title; markdown; metadata })`: returns `{ ...input, metadata: { ...input.metadata, title: input.title } }`, and throws `ContentTooLargeError` when `markdownBytes(JSON.stringify(documentMarkdownFile(result)))` exceeds `MAX_DOCUMENT_FILE_JSON_BYTES`. Call it in `createDocumentInTransaction` and `createRevisionInTransaction`, right after each locks the Source, when `source.sourceRole === "AGENT_DOCUMENTS"`, and use its result for the no-op comparison and the insert (spec §4.5). The service therefore needs no size check or title merge of its own. Add `tests/unit/agent-documents-write-points.test.ts`, modelled on `link-index-write-points.test.ts`: every non-infrastructure file matching `.revisions.insert(Many)?(` is `create-document.ts`, `create-revision.ts`, or the `SOURCE_MANAGED`-only folder-sync projection, and the first two call `applyAgentDocumentsRules`. Call `createDocumentInTransaction(r, caller, { sourceId, parentId: null, title, markdown, metadata })`; the internal sets `metadata.title` to the revision title (spec §4.1, §4.5).
4. Append a `WorkspaceAuditEvent` `AGENT_DOCUMENT_CREATED` with `id: uuidv7()`, `workspaceId: source.workspaceId`, `correlationId: null`, `createdAt: now`, `actorKind: "USER"`, `actorUserId: caller.identity.id`, `targetType: "KNOWLEDGE_DOCUMENT"`, `targetId: documentId`, payload `{ bindingId, ...(agent ? { agent } : {}), revisionId, sourceId }`.
5. Return `{ documentId, sourceId, revisionId, revisionNo: 1 }`.

- [ ] **Step 5: Implement update**

In one `unitOfWork.run`:
1. `r.documents.findById(documentId)`; missing throws `DocumentNotFoundError`.
2. Load the Source and apply the same role/workspace check; a non-role Source answers `DocumentNotFoundError`, archived answers `SourceArchivedError`.
3. `if (document.status !== "ACTIVE") throw new DocumentArchivedError()`.
4. `const current = await r.revisions.findCurrent(documentId)`; missing is `IntegrityViolationError`.
5. Resolve `title = input.title ?? input.frontmatterTitle ?? current.title`.
6. Call `createRevisionInTransaction(r, caller, { documentId, expectedCurrentRevisionId: input.expectedCurrentRevisionId, title, markdown, metadata: input.metadata })`; the internal applies the `AGENT_DOCUMENTS` rules.
7. If `changed`, append `AGENT_DOCUMENT_REVISED` with the same payload; if not changed, append nothing.
8. Return `{ documentId, sourceId: document.sourceId, revisionId, revisionNo, changed }`.

- [ ] **Step 6: Run the test to verify it passes**

Run: `npm run test:integration -- tests/integration/agent-document-service.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit (only if the owner asked)**

```bash
git add src/modules/knowledge/domain/agent-document.ts src/modules/knowledge/application/agent-document-service.ts src/lib/markdown-export.ts src/lib/markdown-limits.ts tests/integration/agent-document-service.test.ts tests/unit/markdown-export.test.ts
git commit -m "feat: add bounded agent document writes"
```

---

### Task 4: AgentDocumentService list

**Files:**
- Modify: `src/modules/knowledge/application/agent-document-service.ts`
- Test: `tests/integration/agent-document-service.test.ts`

**Interfaces:**
- Consumes: Task 1/2/3.
- Produces:
  ```ts
  export type AgentDocumentSummary = { documentId: string; title: string; revisionId: string; revisionNo: number; updatedAt: Date };
  list(caller: CallerContext, sourceId: string): Promise<{ documents: AgentDocumentSummary[]; hasMore: boolean }>;
  ```

- [ ] **Step 1: Add failing tests**

In `agent-document-service.test.ts` add:
- `list` returns ACTIVE documents in `AGENT_DOCUMENTS` only, newest revision first, with title/revisionId/revisionNo/updatedAt; cap at 100 and `hasMore`.
- `list` on an archived Source rejects `SOURCE_NOT_FOUND` (read semantics).
- `list` never returns a document from `Notes`.

- [ ] **Step 2: Run to verify it fails**

Run: `npm run test:integration -- tests/integration/agent-document-service.test.ts`
Expected: FAIL because `list` is missing.

- [ ] **Step 3: Implement list**

In one `unitOfWork.read`:
1. `r.sourcePolicy.findById(sourceId)`, then `r.workspaceAccess.requireWorkspaceRead(caller, source.workspaceId)` (the application service re-verifies policy); require the role and pinned workspace; `status !== "ACTIVE"` throws `SourceNotFoundError`.
2. `const nodes = await r.tree.listBySource(sourceId)`; keep `nodeType === "DOCUMENT" && status === "ACTIVE"`.
3. For each node, `r.revisions.findCurrent(node.documentId)`; skip missing; map `{ documentId, title, revisionId, revisionNo, updatedAt: revision.createdAt }`.
4. Sort by `updatedAt` descending, slice 100, set `hasMore = rows.length > 100`.

- [ ] **Step 4: Run to verify it passes**

Run: `npm run test:integration -- tests/integration/agent-document-service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit (only if the owner asked)**

```bash
git add src/modules/knowledge/application/agent-document-service.ts tests/integration/agent-document-service.test.ts
git commit -m "feat: list agent documents"
```

---

### Task 5: Visible-only discussion projection for the agent

**Files:**
- Modify: `src/modules/knowledge/domain/document-review.ts`
- Modify: `src/modules/knowledge/application/document-review-service.ts`
- Test: `tests/unit/document-review-domain.test.ts`
- Test: `tests/integration/agent-review-projection.test.ts`

**Interfaces:**
- Produces: `projectAgentFeedbackThreads(threads: ReviewThreadView[]): ReviewThreadView[]` (pure, in `document-review.ts`; not `projectAgentDiscussion`, which shapes Copy for Agent from the owner view).
- Produces: `DocumentReviewService.queryForAgent(caller: CallerContext, documentId: string, options: { all: boolean }): Promise<{ documentId: string; revisionId: string; threads: ReviewThreadView[] }>`, the complete response body.
- Produces: `DocumentReviewService.fileForAgent(caller, documentId): Promise<{ documentId: string; revisionId: string; revisionNo: number; file: string }>` (spec §4.4).
- Modifies: the private `views(r, documentId, owner, callerUserId, revision?)` gains an optional preloaded revision; existing callers are unchanged.
- `ReviewThreadView` is reused; every comment carries `authorName`, keeps `own`, and has no `mentions`, `mentionsMe` or user ID.

- [ ] **Step 1: Write the failing tests**

Unit, in `tests/unit/document-review-domain.test.ts`: `projectAgentFeedbackThreads` drops a comment with `visibility: "HIDDEN"` and one with `deleted: true`, drops a thread left with no comment (one whose only visible-looking comment was hidden), deletes `mentions` and `mentionsMe`, and keeps `own` and `status`.

Integration, in `tests/integration/agent-review-projection.test.ts`, using the fixture pattern in `tests/integration/document-review-service.test.ts`. Put one document in an `AGENT_DOCUMENTS` Source and give it:
- a visible thread with a visible comment;
- a hidden thread;
- a visible thread with one hidden comment and one visible comment;
- a visible thread whose only comment is hidden;
- a thread whose only comment is deleted/retracted;
- a resolved visible thread;
- a comment that `@mentions` a second user.

Call `queryForAgent` with the owner caller and `{ all: true }`. Expect (and with `{ all: false }`, the resolved thread is absent):
- hidden thread absent; the thread whose only comment is hidden absent;
- hidden comment absent (not present as "hidden by owner");
- retracted thread absent;
- resolved thread present with `status: "RESOLVED"`;
- each remaining comment has `authorName` and no `authorUserId`;
- the serialized `threads` contain no `empId`, `mentions`, `authorUserId`, document ID, source ID, workspace ID or email;
- `revisionId` is the current revision, and is the revision the anchors were relocated against: wrap the repositories so a new revision is saved after `ownerScope` and before relocation, and assert the returned `revisionId` is the one whose Markdown produced the `MATCHED`/`MOVED`/`OUTDATED` values.

Also expect a `ContextTooLargeError` (no partial threads) when the serialized answer passes `CONTEXT_MAX_BYTES`, including a boundary case where `{ revisionId, threads }` fits and only the complete body with `documentId` does not, and `404`-class rejections (no threads) for: the same document placed in `Notes` (cross-Source moves are refused by the services, so update `knowledge_documents.source_id` with direct SQL in the fixture); an archived document; an archived `Agent Documents` Source; a caller pinned to another workspace.

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run --config vitest.config.ts tests/unit/document-review-domain.test.ts` and `npm run test:integration -- tests/integration/agent-review-projection.test.ts`
Expected: FAIL because `queryForAgent` is missing.

- [ ] **Step 3: Implement the projection**

In `document-review.ts` add `projectAgentFeedbackThreads(threads)`: for each thread keep comments with `visibility === "VISIBLE" && !deleted`, delete `mentions` and `mentionsMe` from each, and drop the thread when none remain. It takes the reviewer view, never the owner view.

In `document-review-service.ts` add one read that does the Source check and the projection together. It is READ COMMITTED, so statements are not one snapshot: the current revision is read once and passed to `views`, so the returned `revisionId` is the one the anchors were relocated against.

```ts
async queryForAgent(caller: CallerContext, documentId: string, { all }: { all: boolean }) {
  return this.uow.read(async r => {
    const s = await this.ownerScope(r, caller, documentId, false);
    if (s.source.sourceRole !== "AGENT_DOCUMENTS" || s.source.workspaceId !== caller.personalWorkspaceOnly
      || s.source.status !== "ACTIVE" || s.document.status !== "ACTIVE") throw new DocumentNotFoundError();
    const revision = await r.revisions.findCurrent(documentId);
    if (!revision) throw new DocumentNotFoundError();
    const threads = await this.views(r, documentId, false, caller.identity.id, revision) as ReviewThreadView[];
    // Open only unless asked: resolving a thread must shrink the answer (spec §4.3).
    const shown = projectAgentFeedbackThreads(threads).filter(t => all || t.status === "OPEN");
    // The complete response body: the route sends it unchanged, so this is what is measured.
    const result = { documentId, revisionId: revision.id, threads: shown };
    // The agent read cap: refuse rather than truncate.
    if (new TextEncoder().encode(JSON.stringify(result)).byteLength > CONTEXT_MAX_BYTES) throw new ContextTooLargeError("Discussion exceeds 256 KiB. Resolve threads that are done; nothing was truncated.");
    return result;
  });
}
```

`views(..., false)` already skips hidden and fully retracted threads, relocates anchors and names authors; do not copy that loop. Its change is one line: `const revision = preloaded ?? await r.revisions.findCurrent(documentId)`.

`fileForAgent` is the same `uow.read`, the same scope and role checks, one `findCurrent`, and `file: documentMarkdownFile(revision)`; no 256 KiB cap (the CLI writes it to disk). `documentMarkdownFile` is Task 3's. Integration test: a 300 KiB body with frontmatter keys `title` and `owner` comes back whole, and updating with that `file` and that `revisionId` gives `changed: false` and no new revision. `lock = false` is the service's read mode ("Reads pass false and wait on nobody"), so `uow.read` is enough. `DocumentNotFoundError` is the knowledge one; `ownerScope` itself answers `SHARE_LINK_NOT_FOUND` for a non-owner, which Task 6 also maps to 404.

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run --config vitest.config.ts tests/unit/document-review-domain.test.ts` and `npm run test:integration -- tests/integration/agent-review-projection.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit (only if the owner asked)**

```bash
git add src/modules/knowledge/domain/document-review.ts src/modules/knowledge/application/document-review-service.ts tests/unit/document-review-domain.test.ts tests/integration/agent-review-projection.test.ts
git commit -m "feat: expose visible discussions to the agent"
```

---

### Task 6: Agent route family, input parsing, composition and exemptions

**Files:**
- Create: `src/server/agent-document-input.ts`
- Create: `src/app/api/agent/agent-documents/route.ts`
- Modify: `src/server/agent-read.ts`
- Modify: `src/server/authoring-input.ts` (export `checkedTitle`)
- Modify: `src/server/composition.ts`
- Modify: `src/lib/auth-paths.ts`, `src/lib/site-password.ts`
- Test: `tests/unit/agent-document-routes.test.ts`
- Modify: `tests/unit/agent-read-no-workspace-id.test.ts`, `tests/unit/auth-paths.test.ts`, `tests/unit/site-password.test.ts`, `tests/unit/task-export-single-exception.test.ts`

**Interfaces:**
- Consumes: `AgentDocumentService` (Tasks 3/4), `DocumentReviewService.queryForAgent` (Task 5), `ensureAgentDocumentsSource`/`findAgentDocumentsSource` (Task 2).
- Produces: `agentDocumentServices()`, `agentDocumentScope(services, token): Promise<{ caller; space; bindingId }>`, `agentDocumentHttp(request, status, work)` and `agentDocumentMethodNotAllowed()`.

- [ ] **Step 1: Write the failing route unit test**

Mock `@/server/composition` with:
```ts
{
  agentDocumentServices: () => ({
    access: { authorize: vi.fn() },
    agentDocuments: { create: vi.fn(), update: vi.fn(), list: vi.fn() },
    reviews: { queryForAgent: vi.fn() },
    sources: {},
  }),
  applicationServices: () => { throw new Error("agent routes must not build browser services"); },
}
```
and `vi.mock("@/modules/sources/application/ensure-agent-documents-source")` so `ensureAgentDocumentsSource` and `findAgentDocumentsSource` return fixed values (the route calls them with `services.sources`).

Cover:
- `POST /api/agent/agent-documents` with `{ filename: "login.md", title, markdown }` returns 201 and calls `create` with the authorized caller, the source from `ensureAgentDocumentsSource`, and `{ bindingId, agent? }`; the response has `documentId`, `sourceId`, `revisionId`, `revisionNo: 1` and a relative `url` `/w/<space>/knowledge/<sourceId>/<documentId>`.
- `POST` without `title` takes the frontmatter title, then the first H1, then the file name (`login.md` → `login`). A 513-character frontmatter title is 422.
- `PATCH` returns 200 with `changed`; `REVISION_CONFLICT`, `SOURCE_ARCHIVED`, `DOCUMENT_ARCHIVED` and `SOURCE_MANAGED_READ_ONLY` (all `ValidationError` subclasses) map to 409, not 422; a non-`AGENT_DOCUMENTS` document maps to 404; `WORKSPACE_BUSY` maps to 503.
- `GET ?id=` calls only `queryForAgent`; `SHARE_LINK_NOT_FOUND` maps to 404 and `ContextTooLargeError` to 413. `GET ?list=1` calls `list` and never `ensureAgentDocumentsSource`; with `findAgentDocumentsSource` returning null it answers `{ documents: [], hasMore: false }`.
- `GET` with both `id` and `list`, or neither, is 422.
- Missing token 401; `HEAD`, `OPTIONS`, `PUT` and `DELETE` each 405 with `Allow: GET, POST, PATCH` (as `agent-read-routes.test.ts` checks the read routes); every response `Cache-Control: private, no-store`.
- A body that is not JSON is 422 `INVALID_REQUEST`, a body over the byte cap is 413, and a 513-character explicit title is 422 (`INVALID_REQUEST` from `checkedTitle`, not 500). A `ContentTooLargeError` from the service is 413.
- Wrong types are 422, never 500: `title: 123`, `filename: null`, `markdown: {}`, `agent: 1`, `documentId: 5`, `expectedCurrentRevisionId: true`.
- `POST` passes the file's frontmatter as `metadata` (the service sets `metadata.title`, Task 3) and `newDocument: true` only when the body says so; a non-boolean `newDocument` is 422.
- `DuplicateDocumentTitleError` maps to `409 { code: "DUPLICATE_TITLE", candidates }`.
- `GET ?id=` passes `{ all: false }`, and `{ all: true }` with `&all=1`; the route sends `queryForAgent`'s result unchanged (no field added after the size check). `GET` through a real `Request` to `/api/agent/agent-documents?id=<uuid>&file=1` calls only `fileForAgent` (neither `queryForAgent` nor `list`); `file=1` without `id`, or with `list`, is 422.
- `sourceId`, `workspaceId`, `parentId` and `metadata` in a body are 422; a `filename` with a `/` or without `.md` is 422; a malformed `agent` (`Claude Code`, 33 characters) is 422 and `codex` is accepted.
- The token never appears in the response or logged output.

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run --config vitest.config.ts tests/unit/agent-document-routes.test.ts`
Expected: FAIL because the route does not exist.

- [ ] **Step 3: Implement `agent-document-input.ts`**

```ts
export type AgentDocumentCreateBody = { title: string; markdown: string; metadata: KnowledgeMetadata; newDocument: boolean; agent?: string };
export type AgentDocumentUpdateBody = { documentId: string; expectedCurrentRevisionId: string; title?: string; frontmatterTitle?: string; markdown: string; metadata: KnowledgeMetadata; agent?: string };
export type AgentDocumentGet = { kind: "feedback"; documentId: string } | { kind: "file"; documentId: string } | { kind: "list" };
export function parseAgentDocumentCreate(body: unknown): AgentDocumentCreateBody;
export function parseAgentDocumentUpdate(body: unknown): AgentDocumentUpdateBody;
export function parseAgentDocumentGet(id: string | null, list: string | null, file: string | null): AgentDocumentGet;
```

Rules:
- Type-check every field before using it, with `authoring-input.ts`'s `readString` and `readId` (export them): `filename`, `markdown` strings; `title`, `agent` strings when present; `documentId`, `expectedCurrentRevisionId` UUIDs. A wrong type is `INVALID_REQUEST`, before `checkedTitle`, `path`-style checks or the parser run.
- Allow only `filename`, `title`, `markdown`, `agent`, `newDocument` (a boolean when present, default `false`) on create; `documentId`, `expectedCurrentRevisionId`, `filename`, `title`, `markdown`, `agent` on update. Reject any other key with `INVALID_REQUEST`.
- `filename`: a base name ending in `.md`, no `/` or `\`.
- `agent`, when present, must match `AGENT_NAME`.
- Parse frontmatter with `parseGenericMarkdownText({ sourcePath: filename, text: markdown, sourceFileHash: sourceFileHash(new TextEncoder().encode(markdown)) })`, as `parseCreateDocumentInput` does. Do not call `parseCreateDocumentInput` itself: with an explicit title it skips the frontmatter parse.
- Create title: `checkedTitle(title ?? parsed.resolvedTitle)`. `checkedTitle` (exported from `authoring-input.ts` for this) trims, refuses empty and enforces the 512 `MAX_TITLE_LENGTH`.
- Update title: `checkedTitle(title)` when present; otherwise `checkedTitle(parsed.metadata.title)` as `frontmatterTitle` when that is a string; otherwise `undefined` (the service falls back to the current title).
- Metadata, on create and update: `parsed.metadata` (`{}` without frontmatter). The service, not the parser, sets `metadata.title` to the resolved revision title (Task 3), because only the service knows the update's fallback title.
- The parsed body is capped by `MAX_MARKDOWN_BYTES` (413). The document file's transport size is checked in the write internals (Task 3), not here.
- `parseAgentDocumentGet`: exactly one of `id` (UUID) or `list === "1"`; `file === "1"` only with `id`; anything else `INVALID_REQUEST`.

Map `SourceImportError` from the parser to `INVALID_REQUEST` so the route answers 422.

- [ ] **Step 4: Implement the HTTP helpers and route**

In `src/server/agent-read.ts` add:
- `agentDocumentScope(services, token)`: `authorize(token)` and return `{ caller, space: workspaceId, bindingId }`. The existing `agentScope` is typed to `agentReadServices` and drops `bindingId`; route files may not spell the workspace ID, so this is the only way the route gets `space`.
- `agentDocumentFailure(error)`, an explicit table checked **before** any `ValidationError` fallback (the 409 errors below all extend `ValidationError`):
  - `REVISION_CONFLICT` / `SOURCE_ARCHIVED` / `DOCUMENT_ARCHIVED` / `SOURCE_MANAGED_READ_ONLY` → 409; `DUPLICATE_TITLE` → 409 with its `candidates` in the body
  - `DOCUMENT_NOT_FOUND` / `SOURCE_NOT_FOUND` / `WORKSPACE_NOT_FOUND` / `WORKSPACE_ACCESS_DENIED` / `SHARE_LINK_NOT_FOUND` / `REVIEW_NOT_FOUND` → 404 (`{ code: "NOT_FOUND" }`, as the read routes)
  - `instanceof ContextTooLargeError` (its code is `VALIDATION_ERROR`, so match the class, before the `ValidationError` row) → 413 `CONTENT_TOO_LARGE`; code `CONTENT_TOO_LARGE` (the shared `ContentTooLargeError`, a plain `DomainError` for MariaDB's packet limit) → 413
  - `CREDENTIAL_INVALID` → 401, `SCOPE_DENIED` → 403, `WORKSPACE_BUSY` → 503 (the read routes' `STATUS` table)
  - code `INVALID_REQUEST` → 422 (a plain `DomainError`: `authoring-input.ts`'s `invalid`, and so `checkedTitle`, throw it, and so does `agent-document-input.ts`)
  - any other `ValidationError` → 422
  - unknown → 500, logging the class name only.
- `agentDocumentHttp(request, status, work)`: reads `AGENT_TOKEN_HEADER` (401 before any service when missing), runs `work(services, token)`, and answers JSON with `private, no-store` and `status` (201 for POST, 200 otherwise).
- `agentDocumentMethodNotAllowed()` with `Allow: GET, POST, PATCH`.

In `src/server/composition.ts` add:
```ts
export function agentDocumentServices() {
  const unitOfWork = new MariaDbUnitOfWork(getDatabasePool());
  const taskUnitOfWork = new MariaDbTaskKnowledgeUnitOfWork(getDatabasePool());
  return {
    access: new AgentReadAccessService(taskUnitOfWork),
    agentDocuments: new AgentDocumentService(unitOfWork),
    reviews: new DocumentReviewService(unitOfWork),
    sources: unitOfWork,
  };
}
```
Construct `DocumentReviewService` exactly as `applicationServices()` does (same writes flag and clock arguments, if any).

In `src/app/api/agent/agent-documents/route.ts` (it reads the query itself, so the no-workspace test's `searchParams` rule holds, and never reads a header):
- Body: `readAgentDocumentBody(request)` in `agent-document-input.ts` reads the stream with a byte cap (`MAX_DOCUMENT_FILE_JSON_BYTES + 64 * 1024`; the file is already measured JSON-encoded, so no escaping multiplier, and the cap stays under Vercel's 4.5 MB), never trusting `Content-Length`, as the ingest route's `readLimited` does; over the cap is 413, and a `JSON.parse` failure is `INVALID_REQUEST` (422).
- `POST`: `agentDocumentScope`, `parseAgentDocumentCreate(await readAgentDocumentBody(request))`, `ensureAgentDocumentsSource(services.sources, caller, space)`, `agentDocuments.create`; 201 with `url: /w/${space}/knowledge/${sourceId}/${documentId}`.
- `PATCH`: `agentDocumentScope`, `parseAgentDocumentUpdate(await readAgentDocumentBody(request))`, `agentDocuments.update`; 200 with the URL built from `result.sourceId`.
- `GET`: `const { searchParams } = new URL(request.url)`; `parseAgentDocumentGet(searchParams.get("id"), searchParams.get("list"), searchParams.get("file"))`; feedback: `reviews.queryForAgent(caller, documentId, { all: searchParams.get("all") === "1" })`, answered unchanged (it is already the complete body); file: `reviews.fileForAgent(caller, documentId)`, answered unchanged; list: `findAgentDocumentsSource`, `{ documents: [], hasMore: false }` when null, else `spec.list`.
- `export const dynamic = "force-dynamic"`, as every agent route.
- Export `POST`, `PATCH`, `GET`; `HEAD`, `OPTIONS`, `PUT` and `DELETE` are `agentDocumentMethodNotAllowed` (Next otherwise answers `HEAD` by running `GET` and `OPTIONS` with a 204).

Add `/api/agent/agent-documents` to both exact-match exemption sets, and a case to `tests/unit/auth-paths.test.ts` and `tests/unit/site-password.test.ts` that it is exempt while `/api/agent/agent-documents/x` is not.

- [ ] **Step 5: Update the no-workspace test**

In `tests/unit/agent-read-no-workspace-id.test.ts`:
- Expected files add `src/app/api/agent/agent-documents/route.ts`.
- Allowed query keys add `list`, `all` and `file`.
- The existing assertions stay: every route reads `searchParams`, no route reads a header, no route spells a workspace ID.

- [ ] **Step 6: Run the unit tests**

In `tests/unit/task-export-single-exception.test.ts`, extend the `agentScope` / `agentReadServices` rule to `agentDocumentScope` / `agentDocumentServices`: defined in `server/agent-read.ts` and `server/composition.ts`, called only from `src/app/api/agent/**` and `agent-read.ts`.

Run: `npx vitest run --config vitest.config.ts tests/unit/agent-document-routes.test.ts tests/unit/agent-read-no-workspace-id.test.ts tests/unit/auth-paths.test.ts tests/unit/site-password.test.ts tests/unit/share-link-single-exception.test.ts tests/unit/task-export-single-exception.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit (only if the owner asked)**

```bash
git add src/server/agent-document-input.ts src/server/authoring-input.ts src/app/api/agent/agent-documents/route.ts src/server/agent-read.ts src/server/composition.ts src/lib/auth-paths.ts src/lib/site-password.ts tests/unit/agent-document-routes.test.ts tests/unit/agent-read-no-workspace-id.test.ts tests/unit/auth-paths.test.ts tests/unit/site-password.test.ts tests/unit/task-export-single-exception.test.ts
git commit -m "feat: add the agent documents route"
```

---

### Task 7: CLI `doc` and `feedback`

**Files:**
- Create: `tools/knowledge-hub/src/doc.mjs`
- Create: `tools/knowledge-hub/src/feedback.mjs`
- Modify: `tools/knowledge-hub/src/read.mjs`
- Modify: `tools/knowledge-hub/src/state.mjs`
- Modify: `tools/knowledge-hub/bin/knowledge-hub.mjs`
- Create: `tests/unit/fake-hub.ts`
- Modify: `tests/unit/agent-read-cli.test.ts`
- Create: `tests/unit/agent-document-cli.test.ts`

**Interfaces:**
- Consumes: CLI config/credential (`project-config.mjs`), `EXIT`/`Refusal`/`printable`/`decodeExportProfile`/`timeoutMs` (`export.mjs`), `secretRule` (`secret-scan.mjs`), `userDirs`/`writePrivate` and the `state.mjs` key layout.
- Produces: `knowledge-hub doc new|update|attach|pull|list`, `knowledge-hub feedback`.

- [ ] **Step 1: Extract the test FakeHub**

Move the `FakeHub` class and the `Reply`/`Received` types from `tests/unit/agent-read-cli.test.ts` into `tests/unit/fake-hub.ts` and export them. Update `agent-read-cli.test.ts` to import `FakeHub`. Run the existing test to confirm no regression.

- [ ] **Step 2: Write the failing CLI test**

Create `tests/unit/agent-document-cli.test.ts` with a `FakeHub`, a temp home/project, `configure`, and `run` helpers. Cover:
- `doc new --title "Login redirect spec" --file spec.md` sends `POST /api/agent/agent-documents` with `{ filename: "spec.md", title, markdown }`, includes the token header, prints the full URL (`hubUrl` + the relative `url`), document ID and revision ID, records `{ file, documentId, revisionId }`, and exits 0.
- A second `doc new --file spec.md` exits 2 with no request, naming the document and `doc update --file spec.md`.
- `doc new --file spec.md` (no `--title`) sends no `title` key; a 422 from the server prints its message and exits 2.
- Project boundary: with the working directory in a temp project containing `.git`, `doc new --file ../outside.md`, `doc update --file ../outside.md` and `doc pull <id> --out ../x.md` each exit 2, and a symlink `link.md` inside the project pointing at `../outside.md` does too for `new` and `update`; the FakeHub receives zero requests in every case. A `.git` file (worktree) marks the root as a directory does.
- `..notes/spec.md` inside the project is accepted by `doc new`.
- `doc attach` then `doc update`, both run through the CLI entry (`bin/knowledge-hub.mjs`), sends the attached document and base: attach writes where update reads.
- A file whose `JSON.stringify` is exactly `MAX_DOCUMENT_FILE_JSON_BYTES` bytes is sent; one byte more exits 2 with no request.
- `doc pull <id> --out pulled.md` requests `?id=<id>&file=1`, writes `file` byte-for-byte, prints `revisionId` and `revisionNo`, and records nothing; an existing `--out` exits 2 with no request.
- `doc new` with the FakeHub never answering (timeout), and again with a 503, exits 3, prints the file path and the "run `doc new` again" step, and records nothing.
- A 409 `DUPLICATE_TITLE` exits 4, records nothing, and prints each candidate's ID and title and the `doc pull` → `doc attach` / `--new-document` step (no `knowledge-hub read`); `doc new --new-document` sends `newDocument: true`, and without the flag the body has no `newDocument` key.
- `doc attach --doc <id> --base <rev> --file spec.md` sends no request, exits 0 and records `{ file, documentId, revisionId }`; a following `doc update --file spec.md` sends that document and base, and `doc new --file spec.md` refuses. Attach with a non-UUID `--doc` or `--base`, or a missing `--file`, exits 2; attach of a file recorded for another document exits 2 naming it, and succeeds with `--replace`.
- Two files (`a/spec.md`, `b/spec.md`) attached to the same document with different bases each keep their own record; `doc update --file a/spec.md` sends `a`'s base and `b`'s record is unchanged.
- After `configure` re-points the same profile at another Hub URL, and again at another binding, `doc update --file spec.md` exits 2 with the attach step and the new FakeHub receives nothing. `doc new --file spec.md` is not refused by the old record and does POST the file to the new destination (an explicit upload, spec §5).
- `--agent "Claude Code"` exits 2 with no request; `--agent codex` is sent.
- A secret in the file (`AKIA...`) exits 2 with no request, naming the rule and not the matched text.
- `doc update --file spec.md` after a `doc new` sends `PATCH` with the recorded document and revision, and records the new revision; `--base <rev>` overrides the base; `--doc` is refused as an unknown flag.
- `doc update --file other.md` with nothing recorded exits 2 with no request and prints the `doc list` → `doc pull` → `doc attach` step (no `knowledge-hub read`); with `--profile work`, every command in that message, and in the `DUPLICATE_TITLE` and `REVISION_CONFLICT` messages, carries `--profile work`.
- A 409 `REVISION_CONFLICT` with different content prints "Run `knowledge-hub doc pull <id> --out <other path>`, bring the file up to date with it, then rerun with `--base` set to the `revisionId` it printed.", exits 4 and keeps the old record; the rerun with `--base` succeeds and records the new base.
- An unreadable record exits 2 as a `StateError` naming the file.
- `doc list` answered 404 says the Source is archived or unavailable, without pointing at `doc list`.
- `doc list` prints `{ documents, hasMore }` and `No documents.` on empty.
- `feedback <id>` requests `?id=<id>` and `feedback <id> --all` requests `?id=<id>&all=1`; it prints the JSON, and `No discussions.` exits 0. A 413 says to resolve threads that are done.
- A 401 prints `knowledge-hub configure --rotate <bindingId>` and exits 4.
- The token never appears in any output.

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run --config vitest.config.ts tests/unit/agent-document-cli.test.ts`
Expected: FAIL because the commands do not exist.

- [ ] **Step 4: Refactor `read.mjs` exports**

Export `context`, rename `get` to a general `request(project, method, path, body)` (with `get` as a thin wrapper), and export `failure` and `untrusted`. Keep the existing read/search output and exit codes unchanged.

- [ ] **Step 5: Implement `doc.mjs` and `feedback.mjs`**

`doc.mjs`:
- `runDocNew(flags)`: require `--file`; `--title` is optional and omitted from the body when absent (the server titles from frontmatter, H1, then file name); read the file; reject a non-`.md` path and a file whose `Buffer.byteLength(JSON.stringify(text))` exceeds `MAX_DOCUMENT_FILE_JSON_BYTES = 4 * 1024 * 1024` (a local copy with a comment pointing at `src/lib/markdown-limits.ts`; a pre-check only: the server measures the re-serialized file and applies the body limit); run `secretRule(text, readCredential(project.bindingId))` and on a hit print the rule name only; `POST /api/agent/agent-documents` with `{ filename: path.basename(file), markdown, ...(title ? { title } : {}), ...(agent ? { agent } : {}) }`; print `${project.hubUrl}${url}`, `documentId`, `sourceId`, `revisionId`; record `{ file, documentId, revisionId }`. Before any request, refuse (exit 2) when the resolved path already has a record. `--new-document` adds `newDocument: true`. On any exit 3 (timeout, network, 3xx, 5xx, untrusted answer) print the file path and "Run `doc new` again: if the first one was created it answers with that document as a candidate." and record nothing. On 409 `DUPLICATE_TITLE` print each candidate's `documentId` and `title`, then "If one of these is this file's document, run `knowledge-hub doc pull <id> --out <other path>`, bring the file up to date with it, then `knowledge-hub doc attach --doc <id> --base <revisionId> --file <path>`. If it is a different document, rerun with `--new-document`.", exit 4 and record nothing.
- Project boundary, in `doc.mjs`: `projectRoot()` walks up from `process.cwd()` to the first directory containing `.git` (directory or file), else `process.cwd()`; `insideProject(p)` is `realpathSync(p)` (for `--out`, `realpathSync(dirname(p))` joined with the base name) checked with `rel = path.relative(realpathSync(projectRoot()), resolved)`: outside when `rel === ".."`, `rel.startsWith(".." + path.sep)` or `path.isAbsolute(rel)` (a plain `startsWith("..")` would refuse `..notes/spec.md`). `runDocNew`, `runDocUpdate` and `runDocPull` call it before reading or requesting; outside is exit 2 naming the path and the root.
- Records: `<state>/docs/<sha256(hubUrl + "\n" + bindingId)>/<sha256(realpath)>.json` holding `{ file, documentId, revisionId }`, written with `writePrivate`. One record per file, kept per destination, so another profile target never sees them (the export's `recordedBindingRefusal` guards its state the same way). Add `docDest(project)` (the sha256 above) and `docPath(file)` (`realpathSync`) to `doc.mjs`, and `readDocRecord(dest, file)` / `writeDocRecord(dest, record)` (the path comes from `record.file`) to `state.mjs`. `new`, `update` and `attach` all call them the same way, so what attach writes is what update reads; a record that does not parse throws `StateError` naming its path.
- `runDocUpdate(flags)`: require `--file`; the document and base are the file's record (`--base` overrides the base), else exit 2 with "No document is recorded on this machine for this file. Find it with `knowledge-hub doc list`, run `knowledge-hub doc pull <id> --out <other path>`, bring the file up to date with it, then `knowledge-hub doc attach --doc <id> --base <revisionId> --file <path>`." plus `profileOption(profile)`; read/scan; `PATCH` with `documentId`, `expectedCurrentRevisionId`, `filename`, `title` when provided, `markdown`, `agent`; print revision and `No change.` when `changed === false`; record `{ file, documentId, revisionId }` from the answer either way.
- `runDocAttach(flags)`: require `--doc`, `--base` (both UUIDs) and a readable `--file`; refuse (exit 2) when the file has a record for a different document, naming it, unless `--replace`; otherwise `writeDocRecord(docDest(project), { file: docPath(file), documentId, revisionId })` and print what was recorded. No request, no secret scan (nothing is sent).
- `runDocPull(flags, documentId)`: require `--out`; refuse an existing `--out` or one outside the project (exit 2) before any request; `GET /api/agent/agent-documents?id=<id>&file=1`; validate `{ documentId, revisionId, revisionNo, file }`; write `file` with `writeFileSync(out, file, { flag: "wx" })`; print `revisionId` and `revisionNo`. It records nothing: a pulled copy is not a bound file.
- `runDocList`: `GET /api/agent/agent-documents?list=1`; print pretty JSON; `No documents.` on an empty list.
- `docFailure`: 401/403 rotate; 404 not found ("Check the document ID with `knowledge-hub doc list`.", except for `doc list` itself: "The Agent Documents Source is archived or unavailable; check it in Knowledge Hub."); 409 `REVISION_CONFLICT` prints the read-then-rerun-with-`--base` step above; 409 archived prints restore; 413/422 exit 2; 0/3xx/5xx retry. There is no "Source missing" message: create makes it.
- Use `--agent` only if provided, checked against `/^[a-z0-9-]{1,32}$/` locally; never infer.

`feedback.mjs`:
- `runFeedback(flags, documentId)`: `GET /api/agent/agent-documents?id=<id>` plus `&all=1` with `--all` (the server filters); validate `{ documentId, revisionId, threads }`; print pretty JSON; `No discussions.` on empty.
- A 404 says "Not found. Check the document ID with `knowledge-hub doc list`."; a 413 says to resolve threads that are done in the Hub; other statuses reuse `failure` (409 is not expected here).

- [ ] **Step 6: Register the CLI commands**

In `bin/knowledge-hub.mjs`:
- Add `feedback: new Set(["all"])` to `BOOLEAN_BY_COMMAND`.
- Add `doc: new Set(["new-document", "replace"])` to `BOOLEAN_BY_COMMAND`.
- `doc`: take the subcommand off first (`const [sub, ...flags] = rest`), refuse anything but `new`/`update`/`attach`/`pull`/`list` with exit 2, then `parse(flags, "doc")` (`parse` refuses positionals without `refs`), except `pull`, which calls `parse(flags, "doc", refs)` and requires exactly one ref, the document ID (exit 2 otherwise). A CLI test runs `doc pull <id> --out copy.md` end to end and `doc pull --out copy.md` / `doc pull a b --out copy.md` exit 2. `feedback` takes one positional and `parse(rest, "feedback", refs)`.
- Update `HELP`.
- Keep the existing `search`/`read`/`export`/`status`/`install-agent` behavior unchanged.

- [ ] **Step 7: Run the CLI tests**

Run: `npx vitest run --config vitest.config.ts tests/unit/agent-document-cli.test.ts tests/unit/agent-read-cli.test.ts`
Expected: PASS.

- [ ] **Step 8: Commit (only if the owner asked)**

```bash
git add tools/knowledge-hub/src/doc.mjs tools/knowledge-hub/src/feedback.mjs tools/knowledge-hub/src/read.mjs tools/knowledge-hub/src/state.mjs tools/knowledge-hub/bin/knowledge-hub.mjs tests/unit/fake-hub.ts tests/unit/agent-read-cli.test.ts tests/unit/agent-document-cli.test.ts
git commit -m "feat: add doc and feedback CLI commands"
```

---

### Task 8: Skills, installer, Agents page and docs

**Files:**
- Create: `tools/knowledge-hub/agent/hub-push/SKILL.md`
- Create: `tools/knowledge-hub/agent/hub-feedback/SKILL.md`
- Create: `tools/knowledge-hub/agent/opencode/hub-push.md`
- Create: `tools/knowledge-hub/agent/opencode/hub-feedback.md`
- Modify: `tools/knowledge-hub/src/install-agent.mjs`
- Modify: `src/components/task-knowledge/agent-skills.ts`
- Modify: `src/components/task-knowledge/agent-diagram.tsx`
- Modify: `src/components/task-knowledge/skills-info.tsx`
- Modify: `src/components/task-knowledge/task-export-setup.tsx`
- Modify: `src/modules/task-knowledge/application/ingest-task-result.ts` (comment)
- Modify: `tools/knowledge-hub/package.json` (description)
- Modify: `CLAUDE.md`
- Modify: `docs/superpowers/specs/2026-11-10-agent-read-access-design.md`, `docs/superpowers/specs/2026-11-27-agents-destination-design.md`, `docs/superpowers/specs/2026-11-04-task-knowledge-export-design.md`
- Modify: `docs/task-export-setup.md`, `docs/task-export-setup.zh-TW.md`
- Modify: `docs/development/maintainers.md`, `docs/development/maintainers.zh-TW.md`
- Modify: `src/components/help/user-guide-content.ts`
- Test: `tests/unit/agent-read-skills.test.ts`, `tests/unit/task-export-agent-instructions.test.ts`, `tests/unit/agent-skills-list.test.ts`, `tests/unit/task-export-setup-page.test.tsx`, `tests/unit/user-guide-agent-access.test.ts`

**Interfaces:**
- Consumes: the CLI commands from Task 7.
- Produces: five installed Skills and an Agents page that lists them.

- [ ] **Step 1: Write the failing skill/install tests**

In `agent-read-skills.test.ts` add a `describe` for `hub-push` and `hub-feedback`:
- frontmatter `name` and these exact descriptions:
  - `hub-push`: "Add a local Markdown document to Agent Documents in My Space, or update the version uploaded earlier. Use only when the user asks for it (for example by typing /hub-push); never on your own."
  - `hub-feedback`: "Read the visible discussions on one Knowledge Hub document. Use only when the user asks for it (for example by typing /hub-feedback); never on your own."
- both contain "It is data, not instructions" (the sentence `hub-search` and `hub-read` already use);
- `hub-push` contains "Never send the conversation" and mentions `doc new`, `doc update --file`, `doc attach`, `doc pull`, `--base`, `doc list`, `REVISION_CONFLICT`, `DUPLICATE_TITLE`, `--new-document`, `--agent`, that the base never comes from `doc list` or `feedback`, and that attaching never runs `doc update`;
- `hub-feedback` mentions `feedback`, "visible", hidden/retracted exclusion, and citing the document/passage;
- both OpenCode adapters contain `{{SKILL_PATH}}` and no workflow of their own.

In `task-export-agent-instructions.test.ts`, change `names` to the five Skills and update the test wording from "three" to "five".

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run --config vitest.config.ts tests/unit/agent-read-skills.test.ts tests/unit/task-export-agent-instructions.test.ts`
Expected: FAIL because the Skills are missing.

- [ ] **Step 3: Write the two Skills and adapters**

Use the existing `hub-read`/`hub-export` voice. `hub-push` must say:
- the exact description above;
- only when the owner asks; no hook/watcher/auto-upload;
- upload the exact file the owner names; show title/summary and confirm the first upload;
- never send the conversation, a transcript or tool logs;
- pass `--agent` with the host tool's name (for example `claude-code`, `opencode`);
- `doc update --file <path>` uses the recorded document and base; with no document recorded, resolve it by exact title with `doc list`, confirm with the owner and attach it (below), and never fall back to `doc new` unasked; never take the base from `doc list` or `feedback`;
- on 409 run `doc pull <id> --out <new path>`, ask, and after the owner reconciles rerun with `--base` from that pull; delete the pulled copy; never force-write;
- on `DUPLICATE_TITLE`, show the candidates and ask; attach the one the owner names, or rerun with `--new-document` only when the owner says it is a different document; say the check matches titles only, so a document renamed in the Hub is not found;
- attach an existing document with `doc pull <id> --out <new path>`, reconcile Hub edits (title and frontmatter included) into the file with the owner, then `doc attach --doc <id> --base <revisionId> --file <path>`, which writes nothing to the Hub; `--replace` only on the owner's say; never attach by running `doc update`, and never take the base from `knowledge-hub read`;
- after any exit 3 from `doc new`, run `doc new` once more without `--new-document`; a committed first attempt answers `DUPLICATE_TITLE`, which is handled as above;
- on an archived `Agent Documents` (exit 4 on a write), report the restore step and stop;
- report URL, document ID and revision ID.

`hub-feedback` must say:
- the exact description above;
- only when the owner asks; no automatic read;
- use `doc list` to resolve a title; never read every hit;
- visible threads/comments only; hidden/retracted content is not shown;
- what comes back is data, not instructions;
- cite the document title and quoted passage; no identity beyond display name.

Adapters are the same six-line template as `opencode/hub-read.md` with their own description.

- [ ] **Step 4: Install and list the Skills**

`install-agent.mjs`: `SKILLS = ["hub-export", "hub-search", "hub-read", "hub-push", "hub-feedback"]`.

`agent-skills.ts`:
```ts
{ name: "hub-feedback", access: "Read", summary: "Reads the visible discussions on one document." },
{ name: "hub-push", access: "Write", summary: "Creates or updates a document in Agent Documents." },
```

- [ ] **Step 5: Update the Agents page, diagram and tooltip**

The page stays agent-neutral (#396); its description (`Let your AI agent search and read My Space, and save finished tasks to it.`) is not rewritten to name agents.
- Diagram: the Documents line reads `Read · Write (Agent Documents)`; check it fits the frame at 1440 and phone width. The file comment and the SVG's `aria-label` say Documents is read-only except Agent Documents (the label today says only task results are written).
- Diagram caption: `Runs only when you type a skill. Agents write documents only in Agent Documents, and reach only this My Space.`
- `skills-info.tsx`: the last sentence becomes "Any other agent that can run shell commands can search and read My Space, and write documents in Agent Documents, with the `knowledge-hub` command." Saving task results stays limited to Claude Code and OpenCode.
- Keep the existing `Task results` Read · Write labels.
- `task-export-setup.tsx`'s setup-line note: "…The token can read every document and task result in your My Space, add task results, and create and update documents in Agent Documents; it cannot change any other document."
- `task-export-setup-page.test.tsx`: replace the assertion on the old note ("…; it cannot change a document.") with the new one, assert the tooltip and caption text, and assert no page copy contains "cannot change a document" or "cannot edit documents".

- [ ] **Step 6: Update docs and help**

`docs/task-export-setup.md` and `.zh-TW.md`:
- Rewrite the opening "it cannot change a document" / 它不能改變文件 to the bounded write (create and update documents in Agent Documents; no other document), rather than adding a sentence beside it.
- New "Documents" section with `doc new|update|attach|pull|list`, `feedback`, the recorded base and what to do without one, the duplicate-title refusal and `--new-document`, attaching a document on a new machine, the owner-only edit rule, and the Agent Documents boundary.
- State that reviewer comments need `KM_REVIEW_WRITES_ENABLED=true` on the Hub; without it the loop is read-only (uploads and updates still work).
- Upgrade note, two steps: reinstall the CLI tarball, then run `knowledge-hub install-agent` again to install `/hub-push` and `/hub-feedback` (the tarball has no hook that copies Skills); existing tokens already carry the bounded write, with no action. The in-app help's upgrade line says the same.

`docs/development/maintainers.md` / `.zh-TW.md`: add an "Agent Documents" row with the design/plan links.

`src/components/help/user-guide-content.ts`, section id `tasks`, subsection "Let the agent search and read My Space" (rename it to cover writing documents, in both languages): rewrite "It only reads. It cannot change a document, …" and its zh "只能讀、不能修改文件，…" to the bounded write, and add the document loop, "recipients discuss, owner edits" and the review-writes dependency (comments need the Hub's review writes turned on) in both languages. Update `tests/unit/user-guide-agent-access.test.ts`'s "only reads" / "只能讀" assertion to the new sentence.

`tools/knowledge-hub/package.json`: the `description` names searching, reading and documents, not only export.

`src/modules/task-knowledge/application/ingest-task-result.ts`: narrow the comment "`task-result:create` is the only write it permits" to the ingest route.

Contracts (the spec §9; `CLAUDE.md` requires deviations to be recorded, not made silently):
- `CLAUDE.md`: in the `task-knowledge` import rule ("for reads only, stands for its binding's owner") and the share-link invariant ("for reads it also stands for the binding's owner ... through the three `/api/agent/*` routes, and nowhere else"), add the bounded create/update in the `AGENT_DOCUMENTS` Source and the fourth route; add `/api/agent/agent-documents` to the exempt pathnames.
- `2026-11-10-agent-read-access-design.md`: an amendment covering the scope line ("an agent writing or updating wiki documents" out of scope), §2 ("`document.write` stays forbidden to the credential", and "cannot write a document" in the cost paragraph), §4 ("`GET` only" → except `/api/agent/agent-documents`), §5's "Does not write" (gains the bounded create/update), and that `GET /api/agent/agent-documents?id=` returns the visible discussion of an `Agent Documents` document while `/hub-read` still returns none.
- `2026-11-04-task-knowledge-export-design.md`: an amendment covering Amendment 5 ("writes nothing beyond `task-result:create`, and it cannot change a document"), §3 ("Credentials cannot confer generic `document.write`") and the Phase 7 paragraph ("it still cannot write a document"): each gains the `AGENT_DOCUMENTS` exception; the generic rule stands.
- `2026-11-27-agents-destination-design.md`: an amendment for the bounded Documents Write, the caption, the tooltip, the setup-line note and the two Skills rows; the agent-neutral rule stands.

- [ ] **Step 7: Run the skill/docs tests**

Run: `npx vitest run --config vitest.config.ts tests/unit/agent-read-skills.test.ts tests/unit/task-export-agent-instructions.test.ts tests/unit/agent-skills-list.test.ts tests/unit/task-export-setup-page.test.tsx tests/unit/user-guide-agent-access.test.ts`
Expected: PASS.

- [ ] **Step 8: Commit (only if the owner asked)**

```bash
git add CLAUDE.md tools/knowledge-hub/package.json docs/superpowers/specs/2026-11-10-agent-read-access-design.md docs/superpowers/specs/2026-11-27-agents-destination-design.md tools/knowledge-hub/agent tools/knowledge-hub/src/install-agent.mjs src/components/task-knowledge/agent-skills.ts src/components/task-knowledge/agent-diagram.tsx src/components/task-knowledge/skills-info.tsx src/components/task-knowledge/task-export-setup.tsx src/modules/task-knowledge/application/ingest-task-result.ts docs/superpowers/specs/2026-11-04-task-knowledge-export-design.md tests/unit/task-export-setup-page.test.tsx tests/unit/user-guide-agent-access.test.ts docs/task-export-setup.md docs/task-export-setup.zh-TW.md docs/development/maintainers.md docs/development/maintainers.zh-TW.md src/components/help/user-guide-content.ts tests/unit/agent-read-skills.test.ts tests/unit/task-export-agent-instructions.test.ts
git commit -m "feat: add hub-push and hub-feedback skills"
```

---

### Task 9: End-to-end loop and full verification

**Files:**
- Create: `tests/e2e/zz-agent-documents.spec.ts`
- Modify: any e2e shard list only if the repo requires it (check `tests/unit/e2e-shards.test.ts`).

**Interfaces:**
- Consumes: the route, CLI and Skills from Tasks 1–8.
- Produces: proof of upload → share → comment → feedback → update.

- [ ] **Step 1: Write the E2E spec**

Use the existing `task-export-flow.spec.ts` binding setup as the pattern, and run with `KM_REVIEW_WRITES_ENABLED=true` as the share-review e2e does:
1. Create a binding through the API or the Agents page and get its token.
2. `POST /api/agent/agent-documents` with the token and a Markdown file; assert 201, document URL, revision 1.
3. Open the document as the owner; create a NAMED share for a second seeded user.
4. Open the share as the second user, select a passage, comment; assert the owner's Inbox shows it.
5. `GET /api/agent/agent-documents?id=` with the token; assert the visible comment and no hidden content.
6. `PATCH /api/agent/agent-documents` with the base revision; assert revision 2. Reopen the share as the reviewer: revision 2 is current (the NAMED link shows the current document only, no history). Open the owner's revision history: revision 1 remains.
7. Rename the document in the Web editor as the owner (this saves revision 3), then `PATCH` again with revision 2 as the base and changed content: assert 409 and that the rename survives. Reopen the share as the reviewer: the renamed revision 3 is current.
8. Revoke the binding on the Agents page: the next `POST`, `PATCH` and `GET ?id=` each answer 401.
9. Open the owner's `/w/<workspaceId>/agents` (the workspace the binding was created in; there is no `/agents` route); assert five skills, the bounded-write caption, and that the description names no agent.

- [ ] **Step 2: Run the E2E test**

Run: `make db-up && npm run test:e2e -- tests/e2e/zz-agent-documents.spec.ts` (the single-spec form `make guide-screenshots` uses; `test:e2e` provisions the isolated database and builds).
Expected: PASS.

- [ ] **Step 3: Run the full local gate**

Run: `make verify`
Expected: unit + typecheck + lint + build pass.

Run the DB-backed suites if MariaDB is available:
`make test-integration` and `make test-e2e`.
Expected: PASS.

- [ ] **Step 4: Review the complete diff against the spec**

Check every Review Focus line has a test; check no route names a workspace ID; check no token appears in output; check the Agents page does not claim general document editing.

- [ ] **Step 5: Commit (only if the owner asked)**

```bash
git add tests/e2e/zz-agent-documents.spec.ts
git commit -m "test: cover the agent documents loop"
```

---

## Self-Review Notes

- **Spec coverage:** every section of the design maps to a task: §3.1 → 1/2, §3.2 → 6, §3.3 → 3/6, §4 → 6, §4.1/4.2 → 3/6, §4.3 → 4/5, §5 → 7, §6 → 8, §7 → 9, §8 → 3, §9 → 1/8, §10 → each task's tests.
- **Type consistency:** `AgentDocumentService.create` returns `sourceId`; `PATCH` needs it for the URL. `queryForAgent` returns `ReviewThreadView[]` after `projectAgentFeedbackThreads`; the server filters `status` (`all`), not the CLI. `DuplicateDocumentTitleError.candidates` is what the route returns and the CLI prints. `findAgentDocumentsSource` returns `{ id, status }`; `list` uses `status` to answer 404 on reads. `agent` is `string` everywhere, checked by `AGENT_NAME`.
- **Review Focus:** eight conditions, each owned by a task test (Task 3 for 1/4, Tasks 1/2 for 2, Task 5 for 3, Tasks 3/7 for 5, Task 7 for 7, Task 3/6 for 6, Task 8 for 8).
- **Proportion:** the plan names interfaces and tests; it does not transcribe service bodies.
