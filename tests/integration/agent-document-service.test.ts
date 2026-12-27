import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { documentMarkdownFile } from "@/lib/markdown-export";
import { MAX_MARKDOWN_BYTES, MAX_DOCUMENT_FILE_JSON_BYTES, markdownBytes } from "@/lib/markdown-limits";
import { AgentDocumentService, DuplicateDocumentTitleError } from "@/modules/knowledge/application/agent-document-service";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import type { KnowledgeUnitOfWork } from "@/modules/knowledge/ports/unit-of-work";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { parseGenericMarkdownText } from "@/modules/sources/adapters/generic-markdown-folder-adapter";
import { seedMySpace } from "./task-knowledge-fixtures";
import { parseAgentDocumentUpdate } from "@/server/agent-document-input";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const uow = () => new MariaDbUnitOfWork(pool);
const audit = { bindingId: uuidv7(), agent: "claude-code" };

async function insertSource(workspaceId: string, actorId: string, options: { role?: "AGENT_DOCUMENTS"; name?: string; status?: "ACTIVE" | "ARCHIVED" } = {}) {
  const id = uuidv7();
  const now = new Date();
  const status = options.status ?? "ACTIVE";
  await uow().run((r) => r.sources.insert({
    id, name: options.name ?? "Agent Documents", workspaceId, sourceType: "HUB", ownership: "HUB_MANAGED",
    ...(options.role ? { sourceRole: options.role } : {}),
    status, syncVersion: 0, createdBy: actorId, updatedBy: actorId,
    archivedBy: status === "ARCHIVED" ? actorId : null, archivedAt: status === "ARCHIVED" ? now : null, createdAt: now, updatedAt: now,
  }));
  return id;
}

async function setup(withNotes = false) {
  const { owner, workspaceId } = await seedMySpace(pool);
  const caller = { ...callerFromIdentity(owner), personalWorkspaceOnly: workspaceId };
  const sourceId = await insertSource(workspaceId, owner.id, { role: "AGENT_DOCUMENTS" });
  const notesId = withNotes ? await insertSource(workspaceId, owner.id, { name: "Notes" }) : "";
  return { owner, workspaceId, caller, sourceId, notesId, service: new AgentDocumentService(uow()) };
}

const create = (s: Awaited<ReturnType<typeof setup>>, over: Partial<{ title: string; markdown: string; metadata: Record<string, never>; newDocument: boolean }> = {}) =>
  s.service.create(s.caller, s.sourceId, { title: "Login redirect", markdown: "# Login redirect\nbody", metadata: {}, newDocument: false, ...over }, audit);
const count = async (sql: string, params: unknown[]) => Number((await pool.query(sql, params))[0].n);
const docCount = (sourceId: string) => count("SELECT COUNT(*) AS n FROM knowledge_documents WHERE source_id = ?", [sourceId]);
const auditRows = (workspaceId: string, type?: string) =>
  pool.query(`SELECT * FROM workspace_audit_events WHERE workspace_id = ? ${type ? "AND event_type = ?" : "AND event_type LIKE 'AGENT_DOCUMENT_%'"}`, type ? [workspaceId, type] : [workspaceId]);
const current = (documentId: string) => uow().read((r) => r.revisions.findCurrent(documentId));
const revCount = (documentId: string) => count("SELECT COUNT(*) AS n FROM knowledge_revisions WHERE document_id = ?", [documentId]);

/** Repositories whose audit append fails (and counts its calls), to prove the write rolls back with it. */
function failingAudit() {
  const real = uow();
  const counter = { appends: 0 };
  type Repos = Parameters<Parameters<KnowledgeUnitOfWork["run"]>[0]>[0];
  const wrap = (r: Repos): Repos => ({ ...r, auditEvents: { ...r.auditEvents, append: () => { counter.appends += 1; return Promise.reject(new Error("audit down")); } } });
  const unitOfWork: KnowledgeUnitOfWork = { run: (work) => real.run((r) => work(wrap(r))), read: (work) => real.read((r) => work(wrap(r))) };
  return { counter, unitOfWork };
}

describe("AgentDocumentService.create", () => {
  it("creates R1 and a same-transaction audit event", async () => {
    const s = await setup();
    const result = await create(s);
    expect(result).toMatchObject({ sourceId: s.sourceId, revisionNo: 1 });
    const rev = await current(result.documentId);
    expect(rev?.id).toBe(result.revisionId);
    const rows = await auditRows(s.workspaceId, "AGENT_DOCUMENT_CREATED");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_user_id: s.owner.id, target_type: "KNOWLEDGE_DOCUMENT", target_id: result.documentId });
    const payload = typeof rows[0].payload === "string" ? JSON.parse(rows[0].payload) : rows[0].payload;
    expect(payload).toEqual({ bindingId: audit.bindingId, agent: "claude-code", revisionId: result.revisionId, sourceId: s.sourceId });
  });

  it("omits agent from the audit payload when none is sent", async () => {
    const s = await setup();
    await s.service.create(s.caller, s.sourceId, { title: "T", markdown: "x", metadata: {}, newDocument: false }, { bindingId: audit.bindingId });
    const payload = (await auditRows(s.workspaceId))[0].payload;
    expect(Object.keys(typeof payload === "string" ? JSON.parse(payload) : payload).sort()).toEqual(["bindingId", "revisionId", "sourceId"]);
  });

  it("rejects a duplicate title naming every match, writes nothing, and allows newDocument", async () => {
    const s = await setup(true);
    const a = await create(s);
    const b = await create(s, { newDocument: true });
    const before = await docCount(s.sourceId);
    const events = (await auditRows(s.workspaceId)).length;
    const error = await create(s).catch((e) => e);
    expect(error).toBeInstanceOf(DuplicateDocumentTitleError);
    expect(error.code).toBe("DUPLICATE_TITLE");
    expect(error.candidates).toHaveLength(2);
    expect(error.candidates).toEqual(expect.arrayContaining([
      { documentId: a.documentId, title: "Login redirect", revisionId: a.revisionId },
      { documentId: b.documentId, title: "Login redirect", revisionId: b.revisionId },
    ]));
    expect(await docCount(s.sourceId)).toBe(before);
    expect((await auditRows(s.workspaceId)).length).toBe(events);
  });

  it("does not count archived documents or other Sources' documents as candidates", async () => {
    const s = await setup(true);
    const first = await create(s);
    await new HubKnowledgeCommandServiceImpl(uow()).archiveDocument(s.caller, first.documentId);
    await new HubKnowledgeCommandServiceImpl(uow()).createDocument(s.caller, { sourceId: s.notesId, parentId: null, title: "Other title", markdown: "x", metadata: {} });
    await expect(create(s)).resolves.toBeTruthy();
    await expect(create(s, { title: "Other title" })).resolves.toBeTruthy();
  });

  it("lets exactly one of two concurrent creates of one title commit", async () => {
    const s = await setup();
    const results = await Promise.allSettled([create(s), create(s)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({ code: "DUPLICATE_TITLE" });
    expect(await docCount(s.sourceId)).toBe(1);
  });

  it("stores metadata.title equal to the title, whatever else the metadata holds", async () => {
    const s = await setup();
    const r = await s.service.create(s.caller, s.sourceId, { title: "Real", markdown: "# Other H1\nx", metadata: { title: "Stale", tags: ["a"] } as never, newDocument: false }, audit);
    expect((await current(r.documentId))?.metadata).toEqual({ title: "Real", tags: ["a"] });
  });

  it("rejects a Source without the role and writes nothing", async () => {
    const s = await setup(true);
    await expect(s.service.create(s.caller, s.notesId, { title: "T", markdown: "x", metadata: {}, newDocument: false }, audit)).rejects.toMatchObject({ code: "SOURCE_NOT_FOUND" });
    expect(await docCount(s.notesId)).toBe(0);
    expect(await auditRows(s.workspaceId)).toHaveLength(0);
  });

  it("rejects an archived Source", async () => {
    const s = await setup();
    await uow().run((r) => r.sources.updateStatus(s.sourceId, "ARCHIVED", s.owner.id));
    await expect(create(s)).rejects.toMatchObject({ code: "SOURCE_ARCHIVED" });
  });

  it("rolls back the document when the audit append throws", async () => {
    const s = await setup();
    const failing = failingAudit();
    await expect(new AgentDocumentService(failing.unitOfWork).create(s.caller, s.sourceId, { title: "T", markdown: "x", metadata: {}, newDocument: false }, audit)).rejects.toThrow();
    expect(failing.counter.appends).toBe(1);
    expect(await docCount(s.sourceId)).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM knowledge_revisions r JOIN knowledge_documents d ON d.id = r.document_id WHERE d.source_id = ?", [s.sourceId])).toBe(0);
  });

  it("refuses a body under MAX_MARKDOWN_BYTES whose document file exceeds the JSON cap, storing nothing", async () => {
    const s = await setup();
    // Each quote is one byte in the body and two in the JSON-encoded file.
    const markdown = '"'.repeat(MAX_MARKDOWN_BYTES - 10);
    expect(markdownBytes(markdown)).toBeLessThan(MAX_MARKDOWN_BYTES);
    expect(markdownBytes(JSON.stringify(documentMarkdownFile({ title: "T", markdown, metadata: {} })))).toBeGreaterThan(MAX_DOCUMENT_FILE_JSON_BYTES);
    await expect(create(s, { title: "T", markdown })).rejects.toMatchObject({ code: "CONTENT_TOO_LARGE" });
    expect(await docCount(s.sourceId)).toBe(0);
  });
});

describe("AgentDocumentService.update", () => {
  const update = (s: Awaited<ReturnType<typeof setup>>, r1: { documentId: string; revisionId: string }, over: Record<string, unknown> = {}) =>
    s.service.update(s.caller, { documentId: r1.documentId, expectedCurrentRevisionId: r1.revisionId, markdown: "# Login redirect\nchanged", metadata: {}, ...over }, audit);

  it("creates R2 on the current base, keeps R1, applies title precedence and audits", async () => {
    const s = await setup();
    const r1 = await create(s, { metadata: { owner: "a" } as never });
    const r2 = await update(s, r1, { metadata: {} });
    expect(r2).toMatchObject({ documentId: r1.documentId, sourceId: s.sourceId, revisionNo: 2, changed: true });
    expect(await revCount(r1.documentId)).toBe(2);
    const cur = await current(r1.documentId);
    expect(cur).toMatchObject({ id: r2.revisionId, title: "Login redirect", metadata: { title: "Login redirect" } });
    const rows = await auditRows(s.workspaceId, "AGENT_DOCUMENT_REVISED");
    expect(rows).toHaveLength(1);
    const payload = typeof rows[0].payload === "string" ? JSON.parse(rows[0].payload) : rows[0].payload;
    expect(payload).toEqual({ bindingId: audit.bindingId, agent: "claude-code", revisionId: r2.revisionId, sourceId: s.sourceId });

    const r3 = await update(s, { documentId: r1.documentId, revisionId: r2.revisionId }, { frontmatterTitle: "From file", markdown: "x" });
    expect((await current(r1.documentId))).toMatchObject({ id: r3.revisionId, title: "From file", metadata: { title: "From file" } });
    const r4 = await update(s, { documentId: r1.documentId, revisionId: r3.revisionId }, { frontmatterTitle: "From file", title: "Explicit", markdown: "y" });
    expect((await current(r1.documentId))).toMatchObject({ id: r4.revisionId, title: "Explicit", metadata: { title: "Explicit" } });
    const r5 = await update(s, { documentId: r1.documentId, revisionId: r4.revisionId }, { markdown: "z" });
    expect((await current(r1.documentId))).toMatchObject({ id: r5.revisionId, title: "Explicit", metadata: { title: "Explicit" } });
  });

  it("treats identical content as changed:false with no audit event", async () => {
    const s = await setup();
    const r1 = await create(s);
    const events = (await auditRows(s.workspaceId)).length;
    const again = await update(s, r1, { markdown: "# Login redirect\nbody" });
    expect(again).toMatchObject({ changed: false, revisionId: r1.revisionId, revisionNo: 1 });
    expect((await auditRows(s.workspaceId)).length).toBe(events);
    expect(await revCount(r1.documentId)).toBe(1);
  });

  it("rejects a stale base with changed content and writes nothing", async () => {
    const s = await setup();
    const r1 = await create(s);
    const r2 = await update(s, r1);
    const events = (await auditRows(s.workspaceId)).length;
    await expect(update(s, r1, { markdown: "third" })).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
    expect((await current(r1.documentId))?.id).toBe(r2.revisionId);
    expect((await auditRows(s.workspaceId)).length).toBe(events);
  });

  it("accepts the current base written in upper case through the route parser, and still refuses a stale one", async () => {
    const s = await setup();
    const r1 = await create(s);
    const body = (revisionId: string, markdown: string) =>
      parseAgentDocumentUpdate({ documentId: r1.documentId.toUpperCase(), expectedCurrentRevisionId: revisionId.toUpperCase(), filename: "login.md", markdown });
    const r2 = await s.service.update(s.caller, body(r1.revisionId, "# Login redirect\nchanged"), audit);
    expect(r2).toMatchObject({ documentId: r1.documentId, revisionNo: 2, changed: true });
    await expect(s.service.update(s.caller, body(r1.revisionId, "# Login redirect\nthird"), audit)).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
    expect((await current(r1.documentId))?.id).toBe(r2.revisionId);
  });

  it("answers 404 for another user's My Space and writes nothing", async () => {
    const s = await setup();
    const r1 = await create(s);
    const other = await setup();
    await expect(other.service.update(other.caller, { documentId: r1.documentId, expectedCurrentRevisionId: r1.revisionId, markdown: "x", metadata: {} }, audit)).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
    expect(await revCount(r1.documentId)).toBe(1);
  });

  it("answers 404 for a document in a Source without the role", async () => {
    const s = await setup(true);
    const doc = await new HubKnowledgeCommandServiceImpl(uow()).createDocument(s.caller, { sourceId: s.notesId, parentId: null, title: "N", markdown: "x", metadata: {} });
    await expect(update(s, doc)).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
    expect(await revCount(doc.documentId)).toBe(1);
  });

  it("rejects an archived Source and an archived document", async () => {
    const s = await setup();
    const r1 = await create(s);
    const r2 = await create(s, { title: "Second" });
    await new HubKnowledgeCommandServiceImpl(uow()).archiveDocument(s.caller, r2.documentId);
    await expect(update(s, r2)).rejects.toMatchObject({ code: "DOCUMENT_ARCHIVED" });
    await uow().run((r) => r.sources.updateStatus(s.sourceId, "ARCHIVED", s.owner.id));
    await expect(update(s, r1)).rejects.toMatchObject({ code: "SOURCE_ARCHIVED" });
  });

  it("rolls back R2 when the audit append throws", async () => {
    const s = await setup();
    const r1 = await create(s);
    const failing = failingAudit();
    await expect(new AgentDocumentService(failing.unitOfWork).update(s.caller, { documentId: r1.documentId, expectedCurrentRevisionId: r1.revisionId, markdown: "new", metadata: {} }, audit)).rejects.toThrow();
    expect(failing.counter.appends).toBe(1);
    expect(await revCount(r1.documentId)).toBe(1);
    expect((await current(r1.documentId))?.id).toBe(r1.revisionId);
  });
});

describe("the Agent Documents rules on the Web path (spec §4.5)", () => {
  it("refuses a Web save whose document file exceeds the cap, writing nothing", async () => {
    const s = await setup();
    const r1 = await create(s);
    const hub = new HubKnowledgeCommandServiceImpl(uow());
    const markdown = '"'.repeat(MAX_MARKDOWN_BYTES - 10);
    await expect(hub.createRevision(s.caller, { documentId: r1.documentId, expectedCurrentRevisionId: r1.revisionId, title: "Login redirect", markdown, metadata: {} })).rejects.toMatchObject({ code: "CONTENT_TOO_LARGE" });
    expect(await revCount(r1.documentId)).toBe(1);
  });

  it("stores metadata.title on a rename without updateMetadataTitle, so the pulled file re-uploads unchanged", async () => {
    const s = await setup();
    const r1 = await create(s, { metadata: { title: "Login redirect" } as never });
    const hub = new HubKnowledgeCommandServiceImpl(uow());
    const cur1 = (await current(r1.documentId))!;
    // What PATCH /api/documents/:id carries forward without updateMetadataTitle: the current metadata, stale title included.
    const renamed = await hub.createRevision(s.caller, { documentId: r1.documentId, expectedCurrentRevisionId: r1.revisionId, title: "Renamed", markdown: cur1.markdown, metadata: cur1.metadata as never });
    const cur = (await current(r1.documentId))!;
    expect(cur.id).toBe(renamed.revisionId);
    expect(cur.metadata).toEqual({ title: "Renamed" });
    // The real round trip: pull the file, parse it as the route does, upload it back.
    const parsed = parseGenericMarkdownText({ sourcePath: "spec.md", text: documentMarkdownFile(cur), sourceFileHash: "h" });
    const again = await s.service.update(s.caller, {
      documentId: r1.documentId, expectedCurrentRevisionId: cur.id, markdown: parsed.markdown, metadata: parsed.metadata, frontmatterTitle: parsed.resolvedTitle,
    }, audit);
    expect(again).toMatchObject({ changed: false, revisionId: cur.id });
  });

  it("accepts a CRLF body whose newline-normalized document file fits", async () => {
    const s = await setup();
    // "\r\n" is 2 bytes in the body and 4 in JSON; normalized it is 1 and 2. Fits only when measured normalized.
    const markdown = "\r\n".repeat(Math.floor(MAX_DOCUMENT_FILE_JSON_BYTES / 3) - 100);
    expect(markdownBytes(JSON.stringify(documentMarkdownFile({ title: "T", markdown, metadata: {} })))).toBeGreaterThan(MAX_DOCUMENT_FILE_JSON_BYTES);
    expect(markdownBytes(markdown)).toBeLessThan(MAX_MARKDOWN_BYTES);
    const r = await create(s, { title: "T", markdown });
    expect((await current(r.documentId))?.markdown).toBe("\n".repeat(Math.floor(MAX_DOCUMENT_FILE_JSON_BYTES / 3) - 100));
  });

  it("refuses a Duplicate whose \" copy\" H1 pushes the body over MAX_MARKDOWN_BYTES, writing nothing", async () => {
    const s = await setup();
    const head = "# Login redirect\n";
    const markdown = head + "a".repeat(MAX_MARKDOWN_BYTES - head.length);
    expect(markdownBytes(markdown)).toBe(MAX_MARKDOWN_BYTES);
    const r1 = await create(s, { markdown });
    const hub = new HubKnowledgeCommandServiceImpl(uow());
    await expect(hub.duplicateDocument(s.caller, r1.documentId)).rejects.toMatchObject({ code: "CONTENT_TOO_LARGE" });
    expect(await docCount(s.sourceId)).toBe(1);
  });

  it("leaves a Notes document untouched by both rules", async () => {
    const s = await setup(true);
    const hub = new HubKnowledgeCommandServiceImpl(uow());
    const doc = await hub.createDocument(s.caller, { sourceId: s.notesId, parentId: null, title: "N", markdown: "x", metadata: {} });
    const rev = await hub.createRevision(s.caller, { documentId: doc.documentId, expectedCurrentRevisionId: doc.revisionId, title: "Renamed", markdown: '"'.repeat(MAX_MARKDOWN_BYTES - 10), metadata: {} });
    expect((await current(doc.documentId))).toMatchObject({ id: rev.revisionId, metadata: {} });
  });
});

describe("duplicate check and the trimmed title", () => {
  it("compares the trimmed title the revision will store", async () => {
    const s = await setup();
    await create(s);
    await expect(create(s, { title: "  Login redirect " })).rejects.toMatchObject({ code: "DUPLICATE_TITLE" });
  });

  it("knows a title stored over two lines before titles were one line", async () => {
    const s = await setup();
    const { revisionId } = await create(s);
    await pool.query("UPDATE knowledge_revisions SET title = ? WHERE id = ?", ["Login\nredirect", revisionId]);
    await expect(create(s)).rejects.toMatchObject({ code: "DUPLICATE_TITLE" });
  });
});

describe("AgentDocumentService.list", () => {
  const stamp = (revisionId: string, at: Date) => pool.query("UPDATE knowledge_revisions SET created_at = ? WHERE id = ?", [at, revisionId]);

  it("lists ACTIVE documents newest-updated first with their current revision, never Notes or archived documents", async () => {
    const s = await setup(true);
    const a = await create(s, { title: "A" });
    const b = await create(s, { title: "B" });
    const c = await create(s, { title: "C" });
    await new HubKnowledgeCommandServiceImpl(uow()).createDocument(s.caller, { sourceId: s.notesId, parentId: null, title: "Note", markdown: "x", metadata: {} });
    await new HubKnowledgeCommandServiceImpl(uow()).archiveDocument(s.caller, c.documentId);
    const a2 = await s.service.update(s.caller, { documentId: a.documentId, expectedCurrentRevisionId: a.revisionId, markdown: "changed", metadata: {} }, audit);
    await stamp(b.revisionId, new Date("2026-01-01T00:00:00Z"));
    await stamp(a2.revisionId, new Date("2026-02-01T00:00:00Z"));
    const { documents, hasMore } = await s.service.list(s.caller, s.sourceId);
    expect(hasMore).toBe(false);
    expect(documents).toEqual([
      { documentId: a.documentId, title: "A", revisionId: a2.revisionId, revisionNo: 2, updatedAt: new Date("2026-02-01T00:00:00Z") },
      { documentId: b.documentId, title: "B", revisionId: b.revisionId, revisionNo: 1, updatedAt: new Date("2026-01-01T00:00:00Z") },
    ]);
  });

  it("caps at 100 and reports hasMore, keeping the newest", async () => {
    const s = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 101; i += 1) ids.push((await create(s, { title: `T${i}`, newDocument: true })).revisionId);
    await Promise.all(ids.map((id, i) => stamp(id, new Date(Date.UTC(2026, 0, 1, 0, 0, i)))));
    const { documents, hasMore } = await s.service.list(s.caller, s.sourceId);
    expect(documents).toHaveLength(100);
    expect(hasMore).toBe(true);
    expect(documents[0].title).toBe("T100");
    expect(documents.map((d) => d.title)).not.toContain("T0");
  }, 60_000);

  it("reads one summary query: no revision body, at most 101 rows", async () => {
    const s = await setup();
    await create(s, { title: "A" });
    await create(s, { title: "B" });
    const real = uow();
    type Repos = Parameters<Parameters<KnowledgeUnitOfWork["read"]>[0]>[0];
    const limits: number[] = [];
    const noBody = () => Promise.reject(new Error("list must not load a revision body"));
    const wrap = (r: Repos): Repos => ({
      ...r,
      revisions: { ...r.revisions, findCurrent: noBody, findById: noBody, findByIds: noBody },
      tree: { ...r.tree, listCurrentRevisionSummaries: (id, limit) => { limits.push(limit); return r.tree.listCurrentRevisionSummaries(id, limit); } },
    });
    const service = new AgentDocumentService({ run: (work) => real.run((r) => work(wrap(r))), read: (work) => real.read((r) => work(wrap(r))) });
    const { documents, hasMore } = await service.list(s.caller, s.sourceId);
    expect(documents.map((d) => d.title).sort()).toEqual(["A", "B"]);
    expect(hasMore).toBe(false);
    expect(limits).toEqual([101]);
  });

  it("answers an archived, a non-Agent-Documents and another workspace's Source as not found", async () => {
    const s = await setup(true);
    const other = await setup();
    await expect(s.service.list(s.caller, s.notesId)).rejects.toMatchObject({ code: "SOURCE_NOT_FOUND" });
    // Not a member there: the workspace read gate answers first, also a 404-class error.
    await expect(s.service.list(s.caller, other.sourceId)).rejects.toMatchObject({ code: "WORKSPACE_NOT_FOUND" });
    await uow().run((r) => r.sources.updateStatus(s.sourceId, "ARCHIVED", s.owner.id));
    await expect(s.service.list(s.caller, s.sourceId)).rejects.toMatchObject({ code: "SOURCE_NOT_FOUND" });
  });
});
