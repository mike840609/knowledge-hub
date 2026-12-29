import { insertLegacySpace } from "../fixtures/legacy-workspaces";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbTaskKnowledgeUnitOfWork } from "@/infrastructure/database/mariadb/task-knowledge-transaction";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { RandomShareTokenIssuer } from "@/infrastructure/security/random-share-token-issuer";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import type { UserIdentity } from "@/modules/identity/domain/user-identity";
import { AgentContextService } from "@/modules/knowledge/application/agent-context-service";
import { DocumentReviewService } from "@/modules/knowledge/application/document-review-service";
import { DocumentShareService } from "@/modules/knowledge/application/document-share-service";
import { createDocumentForAnySource } from "../fixtures/knowledge";
import { KnowledgeSearchService } from "@/modules/knowledge/application/knowledge-search-service";
import { SavedShareService } from "@/modules/knowledge/application/saved-share-service";
import { revisionContentHash } from "@/modules/knowledge/domain/content";
import { AgentReadAccessService } from "@/modules/task-knowledge/application/agent-read-access";
import { IngestTaskResultService } from "@/modules/task-knowledge/application/ingest-task-result";
import { ManageExportBindingService } from "@/modules/task-knowledge/application/manage-export-binding";
import { TaskLifecycleService } from "@/modules/task-knowledge/application/manage-task-lifecycle";
import { parseTaskSearchQuery } from "@/modules/task-knowledge/domain/task-search-query";
import { TaskResultReadService } from "@/modules/task-knowledge/application/read-task-results";
import { WorkspaceQueryService } from "@/modules/workspaces/application/workspace-query-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { insertFolderSource, insertSyncedDocument, seedMySpaceWithFolderSource } from "./task-knowledge-fixtures";

const injected = vi.hoisted(() => ({ services: null as unknown }));
vi.mock("@/server/composition", () => ({ agentReadServices: () => injected.services }));

import { GET as readDocument } from "@/app/api/agent/documents/route";
import { GET as searchAgent } from "@/app/api/agent/search/route";
import { GET as readTask } from "@/app/api/agent/tasks/route";

let pool: Pool;
beforeAll(() => {
  pool = createDatabasePool(databaseConfig("test"));
  injected.services = buildAgentServices();
});
afterAll(async () => { await pool.end(); });
afterEach(() => vi.unstubAllEnvs());

/** The real services `agentReadServices()` wires, through the same search projection it uses. */
function buildAgentServices() {
  const unitOfWork = new MariaDbUnitOfWork(pool);
  const taskUnitOfWork = new MariaDbTaskKnowledgeUnitOfWork(pool);
  return {
    access: new AgentReadAccessService(taskUnitOfWork),
    search: new KnowledgeSearchService(unitOfWork, new WorkspaceQueryService(unitOfWork)),
    context: new AgentContextService(unitOfWork),
    tasks: new TaskResultReadService(taskUnitOfWork),
  };
}

const TOKEN_HEADER = "x-knowledge-hub-export-token";
const artifactBase = JSON.parse(readFileSync(path.join(process.cwd(), "tests/fixtures/task-artifact/artifact/valid.json"), "utf8"));

function get(pathname: string, token: string): Request {
  return new Request(`https://km.example.com${pathname}`, { headers: { [TOKEN_HEADER]: token } });
}

async function exporter() {
  const seed = await seedMySpaceWithFolderSource(pool);
  const caller = callerFromIdentity(seed.owner);
  const bindings = new ManageExportBindingService(new MariaDbTaskKnowledgeUnitOfWork(pool));
  const { bindingId, token } = await bindings.create(caller, { workspaceId: seed.workspaceId, label: "laptop" });
  const ingest = (body: Record<string, unknown>) =>
    new IngestTaskResultService(new MariaDbTaskKnowledgeUnitOfWork(pool)).ingest(token, new TextEncoder().encode(JSON.stringify({ ...artifactBase, ...body })));
  return { ...seed, caller, bindings, bindingId, token, ingest };
}

/** A synced document with one current revision, so it can be searched and read. */
async function syncedDocument(seed: { owner: { id: string }; sourceId: string }, sourcePath: string, title: string, markdown: string) {
  const documentId = await insertSyncedDocument(pool, seed.sourceId, seed.owner.id, sourcePath);
  const revisionId = uuidv7();
  const content = { title, markdown, metadata: {} };
  await new MariaDbUnitOfWork(pool).run(async (repositories) => {
    await repositories.revisions.insert({
      id: revisionId, documentId, revisionNo: 1, ...content,
      contentHash: revisionContentHash(content), createdBy: seed.owner.id, createdAt: new Date(),
    });
    await repositories.documents.setCurrentRevision(documentId, revisionId, seed.owner.id);
    await repositories.documents.assertComplete(documentId);
  });
  return { documentId, revisionId };
}

/** A document in a Team Workspace the owner belongs to; the credential's My Space scope must not reach it. */
async function teamDocument(owner: UserIdentity): Promise<string> {
  const workspaceId = await insertLegacySpace(pool, owner.id);
  const sourceId = uuidv7();
  const now = new Date();
  const unitOfWork = new MariaDbUnitOfWork(pool);
  await unitOfWork.run(async (repositories) => {
    await repositories.users.upsertIdentity(owner);
    await repositories.sources.insert({
      id: sourceId, name: "Team Notes", workspaceId, sourceType: "HUB", ownership: "HUB_MANAGED", status: "ACTIVE", syncVersion: 0,
      createdBy: owner.id, updatedBy: owner.id, archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
    });
  });
  const created = await createDocumentForAnySource(pool, sourceId, null, owner, "TEAMWORD lives here.");
  return created.documentId;
}

describe("agent read over HTTP", () => {
  it("reads a document and a Task Result from its own My Space", async () => {
    const box = await exporter();
    const { documentId } = await syncedDocument(box, "architecture/auth.md", "Auth design", "The auth body lives here.");
    const { taskResultId } = await box.ingest({ taskId: randomUUID(), artifactRevision: 1, title: "Earlier task" });

    const document = await readDocument(get(`/api/agent/documents?${new URLSearchParams({ ref: "architecture/auth.md" })}`, box.token));
    expect(document.status).toBe(200);
    expect(document.headers.get("Cache-Control")).toBe("private, no-store");
    const bundle = await document.json();
    expect(bundle.documentId).toBe(documentId);
    expect(bundle.markdown).toContain("The auth body lives here.");

    const task = await readTask(get(`/api/agent/tasks?id=${taskResultId}`, box.token));
    expect(task.status).toBe(200);
    const answer = await task.json();
    expect(answer).toMatchObject({ taskResultId, revisionNo: 1 });
    expect(answer.content.title).toBe("Earlier task");
  });

  it("preserves selection order across normalized paths and IDs, up to 20 documents", async () => {
    const box = await exporter();
    const refs = new URLSearchParams();
    const ids = [];
    for (let i = 19; i >= 0; i--) {
      const path = `手冊/A & B ${i}.md`;
      const { documentId } = await syncedDocument(box, path, `Guide ${i}`, `SECTION-${i}.`);
      refs.append("ref", i % 2 ? "./" + path : documentId.toUpperCase());
      ids.push(documentId);
    }
    const response = await readDocument(get(`/api/agent/documents?${refs}`, box.token));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const bundle = await response.json();
    expect(bundle.documentIds).toEqual(ids);
    expect(bundle.markdown.match(/SECTION-\d+\./g)).toEqual(ids.map((_, i) => `SECTION-${19 - i}.`));
  });

  it("fails the entire selection on missing, foreign, duplicate, archived or ambiguous documents", async () => {
    const box = await exporter();
    const first = await syncedDocument(box, "one.md", "One", "PRIVATE-BODY");
    const other = await syncedDocument(await exporter(), "other.md", "Other", "FOREIGN-BODY");
    const old = await syncedDocument(box, "old.md", "Old", "ARCHIVED-BODY");
    await pool.query("UPDATE knowledge_documents SET status='ARCHIVED', archived_by=?, archived_at=NOW(6) WHERE id=?", [box.owner.id, old.documentId]);
    const second = await insertFolderSource(pool, box.workspaceId, box.owner.id);
    const a = await syncedDocument(box, "dup.md", "A", "A-BODY");
    const b = await syncedDocument({ ...box, sourceId: second }, "dup.md", "B", "B-BODY");
    for (const [ref, status] of [["ONE.md", 404], [other.documentId, 404], ["other.md", 404], [old.documentId, 404],
      ["old.md", 404], ["./one.md", 422], [first.documentId.toUpperCase(), 422], ["dup.md", 409]] as const) {
      const response = await readDocument(get(`/api/agent/documents?ref=one.md&ref=${ref}`, box.token));
      expect(response.status).toBe(status);
      const body = await response.json();
      expect(Object.keys(body)).toEqual(["error"]);
      expect(JSON.stringify(body)).not.toContain("-BODY");
      if (status === 409) {
        expect(body.error.message).toContain("Reference 2");
        expect(body.error.candidateDocumentIds).toEqual(expect.arrayContaining([a.documentId, b.documentId]));
      }
      if (status === 404) expect(body.error).toEqual({ code: "NOT_FOUND", message: "Not found." });
    }
  });

  it("applies the size cap to the whole selection", async () => {
    const box = await exporter();
    await syncedDocument(box, "a.md", "A", "甲".repeat(45000));
    await syncedDocument(box, "b.md", "B", "乙".repeat(45000));
    const response = await readDocument(get("/api/agent/documents?ref=a.md&ref=b.md", box.token));
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: { code: "CONTENT_TOO_LARGE", message: expect.any(String) } });
  });

  it("finds a document by a word in its body, with its source path", async () => {
    const box = await exporter();
    const { documentId } = await syncedDocument(box, "guides/deploy.md", "Deployment guide", "A unique ZEBRAFISH word.");
    const response = await searchAgent(get(`/api/agent/search?${new URLSearchParams({ q: "ZEBRAFISH" })}`, box.token));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.kind).toBe("documents");
    expect(body.hits).toEqual([
      { id: documentId, title: "Deployment guide", path: "guides/deploy.md", snippet: expect.stringContaining("ZEBRAFISH") },
    ]);
    expect(body.hasMore).toBe(false);
  });

  it("answers 404 for a document ID in another Workspace", async () => {
    const mine = await exporter();
    const other = await exporter();
    const { documentId } = await syncedDocument(other, "private/other.md", "Other", "OTHERWORD body.");

    expect((await readDocument(get(`/api/agent/documents?ref=${documentId}`, mine.token))).status).toBe(404);
    const hits = await (await searchAgent(get("/api/agent/search?q=OTHERWORD", mine.token))).json();
    expect(hits.hits).toEqual([]);
  });

  it("answers 404 for a Task Result owned through another binding's My Space", async () => {
    const mine = await exporter();
    const other = await exporter();
    const { taskResultId } = await other.ingest({ taskId: randomUUID(), artifactRevision: 1 });
    expect((await readTask(get(`/api/agent/tasks?id=${taskResultId}`, mine.token))).status).toBe(404);
  });

  it("answers 404 for an ARCHIVED document, by ID and by path", async () => {
    const box = await exporter();
    const { documentId } = await syncedDocument(box, "old/gone.md", "Gone", "ARCHIVEDWORD body.");
    await pool.query("UPDATE knowledge_documents SET status='ARCHIVED', archived_by=?, archived_at=NOW(6) WHERE id=?", [box.owner.id, documentId]);
    expect((await readDocument(get(`/api/agent/documents?ref=${documentId}`, box.token))).status).toBe(404);
    expect((await readDocument(get(`/api/agent/documents?${new URLSearchParams({ ref: "old/gone.md" })}`, box.token))).status).toBe(404);
  });

  it("answers 404 for an ARCHIVED Task Result", async () => {
    const box = await exporter();
    const { taskResultId } = await box.ingest({ taskId: randomUUID(), artifactRevision: 1, title: "Archived task" });
    await new TaskLifecycleService(new MariaDbTaskKnowledgeUnitOfWork(pool)).archive(box.caller, box.workspaceId, taskResultId);
    const response = await readTask(get(`/api/agent/tasks?id=${taskResultId}`, box.token));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "NOT_FOUND", message: "Not found." } });
  });

  it("does not read a Team Workspace document the owner is a member of", async () => {
    const box = await exporter();
    const documentId = await teamDocument(box.owner);
    expect((await readDocument(get(`/api/agent/documents?ref=${documentId}`, box.token))).status).toBe(404);
    const hits = await (await searchAgent(get("/api/agent/search?q=TEAMWORD", box.token))).json();
    expect(hits.hits).toEqual([]);
  });

  it("does not read a document saved from someone else's share link", async () => {
    const sender = await exporter();
    const reader = await exporter();
    const { documentId } = await syncedDocument(sender, "shared/plan.md", "Plan", "SAVEDWORD body.");
    const unitOfWork = new MariaDbUnitOfWork(pool);
    const link = await new DocumentShareService(unitOfWork, new RandomShareTokenIssuer()).create(sender.caller, { documentId });
    await new SavedShareService(unitOfWork).save(reader.caller, link.path.slice(3));

    expect((await readDocument(get(`/api/agent/documents?ref=${documentId}`, reader.token))).status).toBe(404);
    const hits = await (await searchAgent(get("/api/agent/search?q=SAVEDWORD", reader.token))).json();
    expect(hits.hits).toEqual([]);
  });

  it("returns a bundle with no discussion", async () => {
    const box = await exporter();
    const { documentId, revisionId } = await syncedDocument(box, "docs/threaded.md", "Threaded", "# Context guide\n\nMVP search content.");
    await new DocumentReviewService(new MariaDbUnitOfWork(pool), () => new Date(), () => true).createForOwner(box.caller, {
      documentId, expectedRevisionId: revisionId, body: "MARKER-COMMENT", idempotencyKey: randomUUID(),
      anchor: { schemaVersion: 1, blockPath: [1], blockKind: "paragraph", startUtf16: 0, endUtf16: 3, exact: "MVP", prefix: "", suffix: " search content." },
    });

    const response = await readDocument(get(`/api/agent/documents?ref=${documentId}`, box.token));
    expect(response.status).toBe(200);
    const { markdown } = await response.json();
    expect(markdown).toContain("MVP search content.");
    expect(markdown).not.toContain("MARKER-COMMENT");
    expect(markdown).not.toMatch(/discussion/i);

    await syncedDocument(box, "other.md", "Other", "ANOTHER-BODY");
    const batch = await readDocument(get(`/api/agent/documents?ref=other.md&ref=${documentId}`, box.token));
    const combined = (await batch.json()).markdown;
    expect(combined).toContain("ANOTHER-BODY");
    expect(combined).toContain("MVP search content.");
    expect(combined).not.toContain("MARKER-COMMENT");
  });

  it("answers 401 on the next request after revoke, and for the old token after rotate", async () => {
    const box = await exporter();
    const { token: next } = await box.bindings.rotate(box.caller, { workspaceId: box.workspaceId, bindingId: box.bindingId });
    expect((await searchAgent(get("/api/agent/search?q=x", box.token))).status).toBe(401);
    expect((await searchAgent(get("/api/agent/search?q=x", next))).status).toBe(200);
    await box.bindings.revoke(box.caller, { workspaceId: box.workspaceId, bindingId: box.bindingId });
    expect((await searchAgent(get("/api/agent/search?q=x", next))).status).toBe(401);
  });

  it("answers 503 and no rows for kind=tasks while the flag is off", async () => {
    const box = await exporter();
    await box.ingest({ taskId: randomUUID(), artifactRevision: 1, title: "Hidden task" });
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "false");
    const response = await searchAgent(get("/api/agent/search?q=Hidden&kind=tasks", box.token));
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toEqual({ error: { code: "TASK_SEARCH_UNAVAILABLE", message: expect.any(String) } });
    expect(JSON.stringify(body)).not.toContain("Hidden task");
  });

  it("ranks an older exact task title before the 20-hit cutoff while the Tasks page keeps completion order", async () => {
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "true");
    const box = await exporter();
    const exact = await box.ingest({
      taskId: randomUUID(), artifactRevision: 1, agent: "codex", title: "API gateway", completedAt: "2025-01-01T01:02:03.000Z",
    });
    for (let i = 0; i < 21; i++) {
      await box.ingest({
        taskId: randomUUID(), artifactRevision: 1, title: `Rollout ${i}`, summary: "API gateway notes",
        completedAt: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
      });
    }
    const response = await searchAgent(get("/api/agent/search?q=api+gateway&kind=tasks", box.token));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.hasMore).toBe(true);
    expect(body.hits).toHaveLength(20);
    expect(body.hits[0].id).toBe(exact.taskResultId);
    expect(body.hits[1].title).toBe("Rollout 20");
    const ui = await new TaskResultReadService(new MariaDbTaskKnowledgeUnitOfWork(pool)).list(box.caller, box.workspaceId, {
      search: parseTaskSearchQuery({ q: "api gateway" }), limit: 2,
    });
    expect(ui.items.map(item => item.title)).toEqual(["Rollout 20", "Rollout 19"]);
    expect(ui.nextCursor).toBeTruthy();
  });

  it("matches a desktop title token and shows the relevant passage through the agent API", async () => {
    const box = await exporter();
    const doc = await syncedDocument(box, "design/api.md", "Public API", "API basics. " + "Introduction. ".repeat(35) + "API gateway setup");
    await syncedDocument(box, "finance.md", "Capital project", "Gateway costs");
    const response = await searchAgent(get("/api/agent/search?q=API", box.token));
    expect((await response.json()).hits[0].id).toBe(doc.documentId);
    const detail = await searchAgent(get("/api/agent/search?q=API+gateway", box.token));
    const answer = await detail.json();
    expect(answer.hits.find((hit: { id: string }) => hit.id === doc.documentId).snippet).toContain("API gateway setup");
  });

  it("searches the token's own ACTIVE Task Results when task search is enabled", async () => {
    vi.stubEnv("TASK_SEARCH_READ_ENABLED", "true");
    const box = await exporter();
    const other = await exporter();
    const active = await box.ingest({ taskId: randomUUID(), artifactRevision: 1, title: "ZEBRALOOM active task" });
    const archived = await box.ingest({ taskId: randomUUID(), artifactRevision: 1, title: "ZEBRALOOM archived task" });
    const foreign = await other.ingest({ taskId: randomUUID(), artifactRevision: 1, title: "ZEBRALOOM other owner" });
    await new TaskLifecycleService(new MariaDbTaskKnowledgeUnitOfWork(pool)).archive(box.caller, box.workspaceId, archived.taskResultId);

    const response = await searchAgent(get("/api/agent/search?q=ZEBRALOOM&kind=tasks", box.token));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.kind).toBe("tasks");
    expect(body.hits.map((hit: { id: string }) => hit.id)).toEqual([active.taskResultId]);
    expect(body.hits.map((hit: { id: string }) => hit.id)).not.toContain(archived.taskResultId);
    expect(body.hits.map((hit: { id: string }) => hit.id)).not.toContain(foreign.taskResultId);
  });

  it("leaves the owner's users row unchanged after a search", async () => {
    const box = await exporter();
    await syncedDocument(box, "keep/row.md", "Keep", "Row word.");
    const before = await pool.query("SELECT * FROM users WHERE id = ?", [box.owner.id]);
    expect((await searchAgent(get("/api/agent/search?q=Row", box.token))).status).toBe(200);
    expect(await pool.query("SELECT * FROM users WHERE id = ?", [box.owner.id])).toEqual(before);
  });

  it.each(["/etc/passwd", "../other/a.md", "a/../../b.md", "x".repeat(5000), ""])("answers 404 or 422 for ref %j", async (ref) => {
    const box = await exporter();
    const response = await readDocument(get(`/api/agent/documents?${new URLSearchParams({ ref })}`, box.token));
    expect([404, 422]).toContain(response.status);
    expect(await response.text()).not.toContain("documentId");
  });
});
