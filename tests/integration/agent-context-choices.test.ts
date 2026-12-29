import { afterAll, beforeAll, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { AgentContextService } from "@/modules/knowledge/application/agent-context-service";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { createDocumentForAnySource, createEntryFixture, createSourceFixture, fixtureCaller, fixtureIdentity, secondFixtureIdentity } from "../fixtures/knowledge";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

it("matches the active inventory, preserving revision microseconds, tied ids and file paths", async () => {
  const uow = new MariaDbUnitOfWork(pool);
  const context = new AgentContextService(uow);
  const caller = fixtureCaller();
  const { workspaceId, source, folderId } = await createSourceFixture(pool);
  const imported = await createSourceFixture(pool, { managed: true });
  const first = await createDocumentForAnySource(pool, source.id, folderId);
  const second = await createDocumentForAnySource(pool, source.id, null);
  const file = await createDocumentForAnySource(pool, imported.source.id, imported.folderId);
  await createEntryFixture(pool, imported.source.id, file.documentId);
  await pool.query("UPDATE knowledge_revisions SET created_at='2026-12-15 04:05:06.000001' WHERE id IN (?, ?)", [first.revisionId, second.revisionId]);
  await pool.query("UPDATE knowledge_revisions SET created_at='2026-12-15 04:05:06.000002' WHERE id=?", [file.revisionId]);

  const { choices } = await context.loadPicker(caller, workspaceId);
  const ids = [first.documentId, second.documentId, file.documentId];
  const summaries = await new KnowledgeQueryServiceImpl(uow).listDocumentSummaries(caller, workspaceId, { includeSourcePaths: true });
  expect(choices.map(c => c.documentId)).toEqual(summaries.map(c => c.documentId));
  expect(choices.filter(c => ids.includes(c.documentId)).map(c => c.documentId)).toEqual([file.documentId, first.documentId, second.documentId]);
  expect(choices.find(c => c.documentId === file.documentId)).toEqual({
    documentId: file.documentId, sourceId: imported.source.id, title: "Fixture Document", sourceName: imported.source.name, sourcePath: "docs/fixture.md",
  });
  expect(choices.find(c => c.documentId === second.documentId)?.sourcePath).toBeNull();
  await expect(context.loadPicker(callerFromIdentity(secondFixtureIdentity), workspaceId)).rejects.toMatchObject({ code: "WORKSPACE_NOT_FOUND" });

  await pool.query("UPDATE knowledge_tree_nodes SET status='ARCHIVED', archived_by=?, archived_at=NOW() WHERE document_id=?", [fixtureIdentity.id, first.documentId]);
  await pool.query("UPDATE knowledge_documents SET status='ARCHIVED', archived_by=?, archived_at=NOW() WHERE id=?", [fixtureIdentity.id, second.documentId]);
  await pool.query("UPDATE knowledge_sources SET status='ARCHIVED', archived_by=?, archived_at=NOW() WHERE id=?", [fixtureIdentity.id, imported.source.id]);
  expect((await context.loadPicker(caller, workspaceId)).choices.filter(c => ids.includes(c.documentId))).toEqual([]);
});
