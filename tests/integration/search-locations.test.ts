import { afterAll, beforeAll, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { KnowledgeSearchService } from "@/modules/knowledge/application/knowledge-search-service";
import { WorkspaceQueryService } from "@/modules/workspaces/application/workspace-query-service";
import { createDocumentForAnySource, createEntryFixture, createSourceFixture, fixtureCaller } from "../fixtures/knowledge";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

it("returns file, folder and root locations without changing ranking or crossing sources", async () => {
  const uow = new MariaDbUnitOfWork(pool);
  const search = new KnowledgeSearchService(uow, new WorkspaceQueryService(uow));
  const first = await createSourceFixture(pool);
  const second = await createSourceFixture(pool);
  const imported = await createSourceFixture(pool, { managed: true });
  await pool.query("UPDATE knowledge_tree_nodes SET name='Second folder' WHERE id=?", [second.folderId]);
  const q = "breadcrumbfixture";
  const root = await createDocumentForAnySource(pool, first.source.id, null, undefined, q);
  const a = await createDocumentForAnySource(pool, first.source.id, first.folderId, undefined, q);
  const b = await createDocumentForAnySource(pool, second.source.id, second.folderId, undefined, q);
  const file = await createDocumentForAnySource(pool, imported.source.id, imported.folderId, undefined, q);
  await createEntryFixture(pool, imported.source.id, file.documentId);
  const input = { q, scope: { kind: "workspace" as const, workspaceId: first.workspaceId }, countTotal: true };
  const plain = await search.search(fixtureCaller(), input);
  const result = await search.search(fixtureCaller(), { ...input, locations: "full" });
  expect(result.total).toBe(4);
  expect(result.hits.map(hit => hit.documentId)).toEqual(plain.hits.map(hit => hit.documentId));
  const hits = new Map(result.hits.map(hit => [hit.documentId, hit]));
  expect(hits.get(a.documentId)?.folderPath).toBe("Fixture Folder");
  expect(hits.get(b.documentId)?.folderPath).toBe("Second folder");
  expect(hits.get(root.documentId)?.folderPath).toBeUndefined();
  expect(hits.get(file.documentId)?.sourcePath).toBe("docs/fixture.md");
  expect(hits.get(file.documentId)?.folderPath).toBeUndefined();
  const agent = await search.search(fixtureCaller(), { ...input, locations: "source" });
  expect(agent.hits.find(hit => hit.documentId === file.documentId)?.sourcePath).toBe("docs/fixture.md");
  expect(agent.hits.every(hit => !hit.folderPath)).toBe(true);
  const crossed = await uow.read(r => r.tree.listDocumentChains([
    { documentId: a.documentId, sourceId: second.source.id },
    { documentId: b.documentId, sourceId: first.source.id },
  ]));
  expect(crossed.size).toBe(0);
});
