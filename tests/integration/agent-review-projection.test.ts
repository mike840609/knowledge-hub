import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { RandomShareTokenIssuer } from "@/infrastructure/security/random-share-token-issuer";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { AgentDocumentService } from "@/modules/knowledge/application/agent-document-service";
import { DocumentReviewService } from "@/modules/knowledge/application/document-review-service";
import { DocumentShareService } from "@/modules/knowledge/application/document-share-service";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { CONTEXT_MAX_BYTES, ContextTooLargeError } from "@/modules/knowledge/domain/agent-context";
import type { ReviewAnchor, ReviewComment } from "@/modules/knowledge/domain/document-review";
import { projectReviewBlocks } from "@/modules/knowledge/domain/review-anchor";
import type { KnowledgeUnitOfWork } from "@/modules/knowledge/ports/unit-of-work";
import { ensureAgentDocumentsSource } from "@/modules/sources/application/ensure-agent-documents-source";
import { parseGenericMarkdownText } from "@/modules/sources/adapters/generic-markdown-folder-adapter";
import { documentMarkdownFile } from "@/lib/markdown-export";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { newIdentity, seedMySpace } from "./task-knowledge-fixtures";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const MARKDOWN = "A secret passage here.";
const audit = { bindingId: uuidv7() };
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;

async function fixture(markdown = MARKDOWN) {
  const uow = new MariaDbUnitOfWork(pool);
  const { owner, workspaceId } = await seedMySpace(pool);
  const reviewer = newIdentity("Reviewer"), second = newIdentity("Second Person");
  await uow.run(async (r) => { await r.users.upsertIdentity(reviewer); await r.users.upsertIdentity(second); });
  // The agent credential's caller: the owner's identity pinned to their My Space.
  const caller = { ...callerFromIdentity(owner), personalWorkspaceOnly: workspaceId };
  const viewer = callerFromIdentity(reviewer);
  const sourceId = await ensureAgentDocumentsSource(uow, caller, workspaceId);
  const agentDocuments = new AgentDocumentService(uow);
  const created = await agentDocuments.create(caller, sourceId, { title: "Spec", markdown, metadata: {}, newDocument: false }, audit);
  const token = (await new DocumentShareService(uow, new RandomShareTokenIssuer()).create(caller, { documentId: created.documentId })).path.slice(3);
  const service = new DocumentReviewService(uow, undefined, () => true);
  const block = projectReviewBlocks(markdown)[0];
  const anchor: ReviewAnchor = { schemaVersion: 1, blockPath: block.path, blockKind: block.kind, startUtf16: 2, endUtf16: 16, exact: "secret passage", prefix: "A ", suffix: " here." };
  const start = (body: string, mentions?: string[]) => service.createForLink(viewer, { token, expectedRevisionId: created.revisionId, anchor, body, idempotencyKey: randomUUID(), ...(mentions ? { mentions } : {}) });
  const reply = (threadId: string, body: string) => service.replyForLink(viewer, { token, threadId, body, idempotencyKey: randomUUID() });
  return { uow, owner, workspaceId, reviewer, second, caller, viewer, agentDocuments, service, token, start, reply, ...created };
}

/** Direct SQL lifecycle change that satisfies the provenance check (the services have no path that archives and restores for a test). */
const setStatus = (table: "documents" | "sources", id: string, status: "ACTIVE" | "ARCHIVED", actor: string) =>
  pool.query(`UPDATE knowledge_${table} SET status = ?, archived_by = ?, archived_at = ${status === "ARCHIVED" ? "NOW()" : "NULL"} WHERE id = ?`, [status, status === "ARCHIVED" ? actor : null, id]);

describe("DocumentReviewService.queryForAgent", () => {
  it("shows the agent only what a reviewer could see, by name, with no identifiers", async () => {
    const f = await fixture();
    const visible = await f.start("VISIBLE-THREAD");
    const hiddenThread = await f.start("HIDDEN-THREAD-SECRET");
    await f.service.setVisibility(f.caller, { documentId: f.documentId, threadId: hiddenThread.id, visibility: "HIDDEN" });
    const mixed = await f.start("MIXED-FIRST");
    const hiddenReply = await f.reply(mixed.id, "HIDDEN-REPLY-SECRET");
    await f.service.setVisibility(f.caller, { documentId: f.documentId, threadId: mixed.id, commentId: hiddenReply.id, visibility: "HIDDEN", reason: "PRIVATE-REASON" });
    await f.service.replyForOwner(f.caller, { documentId: f.documentId, threadId: mixed.id, body: "OWNER-ANSWER", idempotencyKey: randomUUID() });
    const onlyHidden = await f.start("ONLY-HIDDEN-COMMENT-SECRET");
    await pool.query("UPDATE document_review_comments SET visibility = 'HIDDEN', hidden_by = ?, hidden_at = NOW() WHERE thread_id = ?", [f.owner.id, onlyHidden.id]);
    const retracted = await f.start("RETRACTED-SECRET");
    await f.service.deleteForLink(f.viewer, { token: f.token, threadId: retracted.id, commentId: retracted.comments[0].id });
    const resolved = await f.start("RESOLVED-THREAD");
    await f.service.setResolution(f.caller, { documentId: f.documentId, threadId: resolved.id, status: "RESOLVED" });
    const mentioning = await f.start("@Second Person please look", [f.second.id]);
    // The reviewer view does carry the mention, so its absence below is the projection's doing.
    expect(JSON.stringify(await f.service.queryForLink(null, f.token))).toContain(f.second.emp_id);

    const all = await f.service.queryForAgent(f.caller, f.documentId, { all: true });
    expect(all.documentId).toBe(f.documentId);
    expect(all.revisionId).toBe(f.revisionId);
    expect(all.threads.map((t) => t.id).sort()).toEqual([visible.id, mixed.id, resolved.id, mentioning.id].sort());
    expect(all.threads.find((t) => t.id === resolved.id)?.status).toBe("RESOLVED");
    const mixedView = all.threads.find((t) => t.id === mixed.id)!;
    expect(mixedView.comments.map((c) => c.body)).toEqual(["MIXED-FIRST", "OWNER-ANSWER"]);
    expect(mixedView.comments.map((c) => c.own)).toEqual([false, true]);
    for (const comment of all.threads.flatMap((t) => t.comments)) {
      expect(comment.authorName).toBeTruthy();
      expect(comment).not.toHaveProperty("authorUserId");
    }
    const text = JSON.stringify(all.threads);
    for (const secret of ["HIDDEN-THREAD-SECRET", "HIDDEN-REPLY-SECRET", "PRIVATE-REASON", "ONLY-HIDDEN-COMMENT-SECRET", "RETRACTED-SECRET", "hidden by document owner"]) expect(text).not.toContain(secret);
    for (const key of ["empId", "mentions", "authorUserId", "mentionsMe"]) expect(text).not.toContain(`"${key}"`);
    for (const id of [f.documentId, f.sourceId, f.workspaceId, f.owner.id, f.reviewer.id, f.second.id, f.owner.emp_id, f.reviewer.emp_id, f.second.emp_id]) expect(text).not.toContain(id);

    const open = await f.service.queryForAgent(f.caller, f.documentId, { all: false });
    expect(open.threads.map((t) => t.id)).not.toContain(resolved.id);
    expect(open.threads.map((t) => t.id).sort()).toEqual([visible.id, mixed.id, mentioning.id].sort());
  });

  it("returns the revision the anchors were relocated against when a new one is saved mid-read", async () => {
    const f = await fixture();
    await f.start("anchored here");
    const hub = new HubKnowledgeCommandServiceImpl(f.uow);
    // After the first findCurrent in a read, another writer saves a revision with different text: a second findCurrent would see it.
    let reads = 0;
    const racing: KnowledgeUnitOfWork = {
      run: (work) => f.uow.run(work),
      read: (work) => f.uow.read((r) => work({
        ...r,
        revisions: new Proxy(r.revisions, {
          get: (target, key) => key !== "findCurrent" ? Reflect.get(target, key).bind(target) : async (documentId: string) => {
            const found = await target.findCurrent(documentId);
            if (reads++ === 0) await hub.createRevision(f.caller, { documentId: f.documentId, expectedCurrentRevisionId: f.revisionId, title: "Spec", markdown: "Nothing alike remains.", metadata: {} });
            return found;
          },
        }),
      })),
    };
    const result = await new DocumentReviewService(racing).queryForAgent(f.caller, f.documentId, { all: true });
    expect(reads).toBe(1);
    expect((await f.uow.read((r) => r.revisions.findCurrent(f.documentId)))?.id).not.toBe(f.revisionId);
    expect(result.revisionId).toBe(f.revisionId);
    expect(result.threads[0].currentAnchor.match).toBe("MATCHED");
    // And the next read agrees with the new revision.
    const later = await f.service.queryForAgent(f.caller, f.documentId, { all: true });
    expect(later.revisionId).not.toBe(f.revisionId);
    expect(later.threads[0].currentAnchor.match).toBe("OUTDATED");
  });

  it("refuses a document outside the caller's Agent Documents Source as not found, with no threads", async () => {
    const f = await fixture();
    await f.start("SECRET-THREAD");
    const gone = (promise: Promise<unknown>) => expect(promise).rejects.toSatisfy((e) => ["DOCUMENT_NOT_FOUND", "SHARE_LINK_NOT_FOUND"].includes((e as { code?: string }).code ?? ""));

    await gone(f.service.queryForAgent({ ...f.caller, personalWorkspaceOnly: uuidv7() }, f.documentId, { all: true }));
    await gone(f.service.queryForAgent({ ...f.caller, personalWorkspaceOnly: undefined }, f.documentId, { all: true }));
    await gone(f.service.queryForAgent(callerFromIdentity(f.reviewer), f.documentId, { all: true }));

    await setStatus("documents", f.documentId, "ARCHIVED", f.owner.id);
    await gone(f.service.queryForAgent(f.caller, f.documentId, { all: true }));
    await setStatus("documents", f.documentId, "ACTIVE", f.owner.id);

    await setStatus("sources", f.sourceId, "ARCHIVED", f.owner.id);
    await gone(f.service.queryForAgent(f.caller, f.documentId, { all: true }));
    await setStatus("sources", f.sourceId, "ACTIVE", f.owner.id);
    expect((await f.service.queryForAgent(f.caller, f.documentId, { all: true })).threads).toHaveLength(1);
  });

  it("refuses the same document once it sits in Notes", async () => {
    const f = await fixture();
    await f.start("SECRET-THREAD");
    const notes = uuidv7(), now = new Date();
    await f.uow.run((r) => r.sources.insert({
      id: notes, name: "Notes", workspaceId: f.workspaceId, sourceType: "HUB", ownership: "HUB_MANAGED", status: "ACTIVE", syncVersion: 0,
      createdBy: f.owner.id, updatedBy: f.owner.id, archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
    }));
    // Cross-Source moves are refused by the services, so move the document and its tree node with FK checks off.
    const connection = await pool.getConnection();
    try {
      await connection.query("SET FOREIGN_KEY_CHECKS = 0");
      await connection.query("UPDATE knowledge_tree_nodes SET source_id = ? WHERE document_id = ?", [notes, f.documentId]);
      await connection.query("UPDATE knowledge_documents SET source_id = ? WHERE id = ?", [notes, f.documentId]);
    } finally {
      await connection.query("SET FOREIGN_KEY_CHECKS = 1");
      await connection.release();
    }
    await expect(f.service.queryForAgent(f.caller, f.documentId, { all: true })).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
    await expect(f.service.fileForAgent(f.caller, f.documentId)).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
  });

  it("refuses rather than truncates beyond the cap, measured on the complete body", async () => {
    const f = await fixture();
    const thread = await f.start("seed");
    const insert = async (body: string) => {
      const id = uuidv7();
      const comment: ReviewComment = {
        id, threadId: thread.id, authorUserId: f.reviewer.id, body, visibility: "VISIBLE", hiddenBy: null, hiddenAt: null, hiddenReason: null,
        createdAt: new Date(), editedAt: null, deletedAt: null, idempotencyKey: randomUUID(), requestHash: "h",
      };
      await f.uow.run((r) => r.reviewComments.insert(comment));
      return id;
    };
    for (let i = 0; i < 70; i++) await insert("x".repeat(3000));
    const padId = await insert("p".repeat(1000));
    const setPad = (length: number) => pool.query("UPDATE document_review_comments SET body = ? WHERE id = ?", ["p".repeat(length), padId]);
    const measure = async () => {
      const r = await f.service.queryForAgent(f.caller, f.documentId, { all: true });
      return { full: bytes(r), without: bytes({ revisionId: r.revisionId, threads: r.threads }) };
    };
    const base = await measure();
    const idBytes = base.full - base.without;
    expect(idBytes).toBeGreaterThan(0);

    // The complete body is exactly the cap: still served.
    await setPad(1000 + CONTEXT_MAX_BYTES - base.full);
    expect(await measure()).toEqual({ full: CONTEXT_MAX_BYTES, without: CONTEXT_MAX_BYTES - idBytes });

    // `{ revisionId, threads }` is exactly the cap and only `documentId` pushes it over: refused, nothing partial.
    await setPad(1000 + CONTEXT_MAX_BYTES - base.without);
    const error = await f.service.queryForAgent(f.caller, f.documentId, { all: true }).catch((e) => e);
    expect(error).toBeInstanceOf(ContextTooLargeError);
    expect(JSON.stringify(error)).not.toContain("xxxx");
  }, 60000);
});

describe("DocumentReviewService.fileForAgent", () => {
  it("returns the whole file of a 300 KiB body, and uploading it back changes nothing", async () => {
    const body = "# Spec\n" + "line of a large document body\n".repeat(12000);
    expect(body.length).toBeGreaterThan(300 * 1024);
    const f = await fixture(body);
    const hub = new HubKnowledgeCommandServiceImpl(f.uow);
    const rev2 = await hub.createRevision(f.caller, { documentId: f.documentId, expectedCurrentRevisionId: f.revisionId, title: "Spec", markdown: body, metadata: { title: "Spec", owner: "platform" } });
    const out = await f.service.fileForAgent(f.caller, f.documentId);
    expect(out).toMatchObject({ documentId: f.documentId, revisionId: rev2.revisionId, revisionNo: 2 });
    expect(out.file.length).toBeGreaterThan(300 * 1024);
    expect(out.file.startsWith("---\n")).toBe(true);
    expect(out.file).toContain("owner: platform");
    expect(out.file).toContain("---\n# Spec\n");
    const cur = (await f.uow.read((r) => r.revisions.findCurrent(f.documentId)))!;
    expect(out.file).toBe(documentMarkdownFile(cur));

    const parsed = parseGenericMarkdownText({ sourcePath: "spec.md", text: out.file, sourceFileHash: "h" });
    const again = await f.agentDocuments.update(f.caller, {
      documentId: f.documentId, expectedCurrentRevisionId: out.revisionId, markdown: parsed.markdown, metadata: parsed.metadata, frontmatterTitle: parsed.resolvedTitle,
    }, audit);
    expect(again).toMatchObject({ changed: false, revisionId: out.revisionId });
    expect(Number((await pool.query("SELECT COUNT(*) AS n FROM knowledge_revisions WHERE document_id = ?", [f.documentId]))[0].n)).toBe(2);
  });

  it("refuses another workspace pin, an archived document and an archived Source", async () => {
    const f = await fixture();
    await expect(f.service.fileForAgent({ ...f.caller, personalWorkspaceOnly: uuidv7() }, f.documentId)).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
    await setStatus("documents", f.documentId, "ARCHIVED", f.owner.id);
    await expect(f.service.fileForAgent(f.caller, f.documentId)).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
    await setStatus("documents", f.documentId, "ACTIVE", f.owner.id);
    await setStatus("sources", f.sourceId, "ARCHIVED", f.owner.id);
    await expect(f.service.fileForAgent(f.caller, f.documentId)).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
  });
});
