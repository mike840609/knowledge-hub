import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { CreateFolderImportService } from "@/modules/sources/application/create-folder-import";
import { UploadFolderImportEntriesService } from "@/modules/sources/application/upload-folder-import-entries";
import { FinalizeFolderImportService } from "@/modules/sources/application/finalize-folder-import";
import { ApplyFolderImportService } from "@/modules/sources/application/apply-folder-import";
import { GetImportScopeService } from "@/modules/sources/application/get-import-scope";
import { DocumentReviewService } from "@/modules/knowledge/application/document-review-service";
import { randomUUID } from "node:crypto";
import { AgentContextService } from "@/modules/knowledge/application/agent-context-service";
import { parseSearchFilters } from "@/modules/knowledge/domain/search-filters";
import { createDocumentFixture, createDocumentForAnySource, createSourceFixture, secondFixtureIdentity, fixtureCaller, fixtureIdentity } from "../fixtures/knowledge";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });
beforeEach(async () => { await pool.query("DELETE FROM source_import_snapshots"); });
const caller = fixtureCaller();
async function stage(workspaceId: string, paths: string[], scopePaths: string[], sourceId?: string, expectedSourceVersion?: number) {
  const uow = new MariaDbUnitOfWork(pool);
  const bytes = new TextEncoder().encode("# Context guide\n\nMVP search content.");
  const base = { rootName: "wiki", manifest: paths.map((path, i) => ({ uploadKey: `m${i}`, relativePath: path, kind: "MARKDOWN" as const, size: bytes.length })), importScope: { paths: scopePaths, excludedCount: 1 } };
  const create = new CreateFolderImportService(uow);
  const session = sourceId ? await create.createResync(caller, { ...base, sourceId, expectedSourceVersion }) : await create.createInitial(caller, { ...base, workspaceId, sourceName: "MVP folder" });
  await new UploadFolderImportEntriesService(uow).upload(caller, { snapshotId: session.snapshotId, entries: paths.map((_, i) => ({ uploadKey: `m${i}`, bytes })) });
  const preview = await new FinalizeFolderImportService(uow).finalize(caller, session.snapshotId);
  return { session, preview, uow };
}
it("persists first-import rules only with Apply and uses the guarded source version", async () => {
  const fixture = await createSourceFixture(pool);
  const { session, preview, uow } = await stage(fixture.workspaceId, ["docs/a.md"], ["private"]);
  expect(preview.importScope).toEqual({ paths: ["private"], previousPaths: [], excludedCount: 1 });
  const result = await new ApplyFolderImportService(uow).apply(caller, session.snapshotId);
  if (result.kind !== "APPLIED") throw new Error("Expected Apply");
  expect(await new GetImportScopeService(uow).get(caller, result.sourceId)).toEqual({ paths: ["private"], configured: true, syncVersion: 1 });
  await expect(new CreateFolderImportService(uow).createResync(caller, { sourceId: result.sourceId, rootName: "wiki", manifest: [{ uploadKey: "a", relativePath: "docs/a.md", kind: "MARKDOWN", size: 0 }], importScope: { paths: [], excludedCount: 0 }, expectedSourceVersion: 0 })).rejects.toMatchObject({ code: "SOURCE_VERSION_CONFLICT" });
  const next = await stage(fixture.workspaceId, ["docs/a.md"], ["tmp"], result.sourceId, 1);
  expect(next.preview.importScope?.previousPaths).toEqual(["private"]);
  await expect(new ApplyFolderImportService(uow, { failurePoint: "before-run" }).apply(caller, next.session.snapshotId)).rejects.toMatchObject({ code: "TEST_IMPORT_FAILURE" });
  expect((await new GetImportScopeService(uow).get(caller, result.sourceId)).paths).toEqual(["private"]);
  await new ApplyFolderImportService(uow).apply(caller, next.session.snapshotId);
  expect((await new GetImportScopeService(uow).get(caller, result.sourceId)).paths).toEqual(["tmp"]);
});
it("filters literal path boundaries and inclusive date ranges using content revision times", async () => {
  const fixture = await createSourceFixture(pool);
  const { session, uow } = await stage(fixture.workspaceId, ["doc%_!/a.md", "doc%_!extra/b.md", "other/c.md"], []);
  const result = await new ApplyFolderImportService(uow).apply(caller, session.snapshotId); if (result.kind !== "APPLIED") throw new Error("Expected Apply");
  await pool.query("UPDATE knowledge_revisions r JOIN knowledge_documents d ON d.current_revision_id=r.id SET r.created_at=? WHERE d.source_id=?", [new Date("2026-10-03T16:00:00Z"), result.sourceId]);
  const criteria = { terms: [] as string[], workspaceIds: [fixture.workspaceId], sourceId: result.sourceId, includeArchived: false, limit: 21, offset: 0, filters: parseSearchFilters({ path: "doc%_!", from: "2026-10-04", to: "2026-10-04", offset: "480", sort: "newest" }) };
  const hits = await uow.run(r => r.search.search(criteria));; expect(hits).toHaveLength(1);
  await pool.query("UPDATE knowledge_revisions r JOIN knowledge_documents d ON d.current_revision_id=r.id SET r.created_at=? WHERE d.id=?", [new Date("2026-10-04T16:00:00Z"), hits[0].documentId]);
  expect(await uow.run(r => r.search.search(criteria))).toHaveLength(0);
  expect(await uow.run(r => r.search.search({ ...criteria, workspaceIds: [] }))).toHaveLength(0);
});
it("builds a personal context with saved paths and rejects mixed-workspace and archived selections", async () => {
  await createSourceFixture(pool);
  const uow = new MariaDbUnitOfWork(pool);
  const { workspace } = await new PersonalWorkspaceService(uow).ensurePersonalWorkspace(fixtureIdentity.id);
  const first = await stage(workspace.id, ["docs/agent.md", "docs/ref.md"], []);
  const result = await new ApplyFolderImportService(uow).apply(caller, first.session.snapshotId); if (result.kind !== "APPLIED") throw new Error("Expected Apply");
  const docs = await pool.query<{ id: string }[]>("SELECT id FROM knowledge_documents WHERE source_id=? ORDER BY id", [result.sourceId]);
  const service = new AgentContextService(uow);
  const reviews = new DocumentReviewService(uow, () => new Date(), () => true);
  const revision = await uow.run(r => r.revisions.findCurrent(docs[0].id));
  const created = await reviews.createForOwner(caller, { documentId: docs[0].id, expectedRevisionId: revision!.id, anchor: { schemaVersion: 1, blockPath: [1], blockKind: "paragraph", startUtf16: 0, endUtf16: 3, exact: "MVP", prefix: "", suffix: " search content." }, body: "Review before using", idempotencyKey: randomUUID() });
  const threadId = created.id;
  await reviews.replyForOwner(caller, { documentId: docs[0].id, threadId, body: "Decision retained", idempotencyKey: randomUUID() });
  await reviews.setResolution(caller, { documentId: docs[0].id, threadId, status: "RESOLVED" });
  const bundle = await service.build(caller, workspace.id, docs.map(d => d.id)); expect(bundle.documentCount).toBe(2); expect(bundle.markdown).toContain("docs/agent.md"); expect(bundle.markdown).toContain("?revision=1");
  expect(bundle).toMatchObject({ threadCount: 1, commentCount: 2 });
  expect(bundle.markdown).toContain("Review before using");
  expect(bundle.markdown).toContain("Decision retained");
  expect(bundle.markdown).toContain('"status":"RESOLVED"');
  const other = await createSourceFixture(pool, { owner: secondFixtureIdentity });
  const foreign = await createDocumentFixture(pool, other.source.id, other.folderId, secondFixtureIdentity);
  await expect(service.build(caller, workspace.id, [docs[0].id, foreign.documentId])).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
  await pool.query("UPDATE knowledge_tree_nodes SET status='ARCHIVED',archived_by=?,archived_at=NOW() WHERE document_id=?", [fixtureIdentity.id, docs[0].id]);
  await expect(service.build(caller, workspace.id, [docs[0].id])).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
});
it("checks every ancestor and the combined UTF-8 body budget before assembling a selection", async () => {
  await createSourceFixture(pool);
  const uow = new MariaDbUnitOfWork(pool);
  const { workspace } = await new PersonalWorkspaceService(uow).ensurePersonalWorkspace(fixtureIdentity.id);
  const { session } = await stage(workspace.id, ["notes/a.md", "notes/sub/b.md"], []);
  const imported = await new ApplyFolderImportService(uow).apply(caller, session.snapshotId);
  if (imported.kind !== "APPLIED") throw new Error("Expected Apply");
  const first = await createDocumentForAnySource(pool, imported.sourceId, null, fixtureIdentity, "字".repeat(45_000));
  const second = await createDocumentForAnySource(pool, imported.sourceId, null, fixtureIdentity, "週".repeat(45_000));
  const ids = [second.documentId, first.documentId];
  const load = (limit: number) => uow.read(r => r.revisions.loadContextDocuments(workspace.id, ids, limit));
  expect(await load(270_000)).toHaveLength(2);
  expect(await load(269_999)).toBeNull();
  const service = new AgentContextService(uow);
  await expect(service.build(caller, workspace.id, ids)).rejects.toThrow(/exceeds 256 KiB/);
  const [{ document_id: nested }] = await pool.query<{ document_id: string }[]>(
    "SELECT document_id FROM source_entries WHERE source_id=? AND source_path='notes/sub/b.md'", [imported.sourceId],
  );
  const selected = [second.documentId, nested];
  const bundle = await service.build(caller, workspace.id, selected);
  expect(bundle.markdown.indexOf(second.documentId)).toBeLessThan(bundle.markdown.indexOf(nested));
  expect(bundle.markdown).toContain("notes/sub/b.md");
  await pool.query("UPDATE knowledge_tree_nodes SET status='ARCHIVED', archived_by=?, archived_at=NOW(6) WHERE source_id=? AND node_type='FOLDER' AND parent_id IS NULL", [fixtureIdentity.id, imported.sourceId]);
  await expect(service.build(caller, workspace.id, selected)).rejects.toMatchObject({ code: "INVALID_PARENT" });
});

async function threadedDocument() {
  await createSourceFixture(pool);
  const uow = new MariaDbUnitOfWork(pool);
  const { workspace } = await new PersonalWorkspaceService(uow).ensurePersonalWorkspace(fixtureIdentity.id);
  const staged = await stage(workspace.id, ["docs/threaded.md"], []);
  const result = await new ApplyFolderImportService(uow).apply(caller, staged.session.snapshotId); if (result.kind !== "APPLIED") throw new Error("Expected Apply");
  const [{ id: documentId }] = await pool.query<{ id: string }[]>("SELECT id FROM knowledge_documents WHERE source_id=?", [result.sourceId]);
  const revision = await uow.run(r => r.revisions.findCurrent(documentId));
  await new DocumentReviewService(uow, () => new Date(), () => true).createForOwner(caller, { documentId, expectedRevisionId: revision!.id, anchor: { schemaVersion: 1, blockPath: [1], blockKind: "paragraph", startUtf16: 0, endUtf16: 3, exact: "MVP", prefix: "", suffix: " search content." }, body: "MARKER-COMMENT", idempotencyKey: randomUUID() });
  return { service: new AgentContextService(uow), workspaceId: workspace.id, documentId };
}
it("omits discussions when asked, and loads none", async () => {
  const { service, workspaceId, documentId } = await threadedDocument();
  const bundle = await service.build(caller, workspaceId, [documentId], "", { includeDiscussions: false });
  expect(bundle.markdown).not.toContain("MARKER-COMMENT");
  expect(bundle.markdown).not.toMatch(/discussion/i);
  expect(bundle.threadCount).toBe(0);
  expect(bundle.commentCount).toBe(0);
});
it("keeps discussions by default", async () => {
  const { service, workspaceId, documentId } = await threadedDocument();
  expect((await service.build(caller, workspaceId, [documentId])).markdown).toContain("MARKER-COMMENT");
});
