import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import type { KnowledgeUnitOfWork } from "@/modules/knowledge/ports/unit-of-work";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { logStatements } from "../fixtures/statement-log";

/**
 * List read batching design, "Writes": a change to the tree holds its Source locked, so while it does it reads the
 * siblings, the folders above and the page it changes, and nothing of the rest of that Source.
 */
let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const uow = () => new MariaDbUnitOfWork(pool);
const hub = (unitOfWork: KnowledgeUnitOfWork = uow()) => new HubKnowledgeCommandServiceImpl(unitOfWork);

/** A page two folders down beside one other, in a Source whose other folder holds `elsewhere` pages. */
async function space(elsewhere: number) {
  const id = uuidv7();
  const identity = { id, emp_id: `TREE-${id}`, name: "Writer", org_code: "TREE" };
  await uow().run(r => r.users.upsertIdentity(identity));
  const caller = callerFromIdentity(identity);
  const { workspace } = await new PersonalWorkspaceService(uow()).ensurePersonalWorkspace(id);
  const sourceId = await ensureDefaultHubSource(uow(), caller, workspace.id);
  const page = (title: string, parentId: string | null) => hub().createDocument(caller, { sourceId, parentId, title, markdown: "Words.", metadata: {} });
  const folder = async (name: string, parentId: string | null) => (await hub().createFolder(caller, { sourceId, parentId, name })).treeNodeId;
  const outer = await folder("Outer", null), inner = await folder("Inner", outer), other = await folder("Other", null);
  for (let index = 0; index < elsewhere; index += 1) await page(`Elsewhere ${index}`, other);
  return { caller, sourceId, outer, inner, other, empty: await folder("Empty", outer), first: await page("First", inner), second: await page("Second", inner), top: await folder("Top", null) };
}
type Space = Awaited<ReturnType<typeof space>>;

describe("a change to the tree", () => {
  const SMALL = 1, LARGE = 12;
  let small: Space, large: Space;
  beforeAll(async () => { small = await space(SMALL); large = await space(LARGE); }, 60_000);

  const writes: Array<[string, (s: Space, h: HubKnowledgeCommandServiceImpl) => Promise<unknown>]> = [
    ["creating a page", (s, h) => h.createDocument(s.caller, { sourceId: s.sourceId, parentId: s.inner, title: "New", markdown: "Words.", metadata: {} })],
    ["creating a folder", (s, h) => h.createFolder(s.caller, { sourceId: s.sourceId, parentId: s.inner, name: "New folder" })],
    ["duplicating a page", (s, h) => h.duplicateDocument(s.caller, s.first.documentId)],
    ["moving a page into another folder", (s, h) => h.moveTreeNode(s.caller, { nodeId: s.second.treeNodeId, newParentId: s.outer, newPosition: 0 })],
    ["reordering a page", (s, h) => h.reorderTreeNode(s.caller, { nodeId: s.second.treeNodeId, newPosition: 1 })],
    ["renaming a folder", (s, h) => h.renameFolder(s.caller, { nodeId: s.inner, name: "Renamed" })],
    ["archiving a page", (s, h) => h.archiveDocument(s.caller, s.first.documentId)],
    ["restoring a page", (s, h) => h.restoreDocument(s.caller, s.first.documentId)],
    ["archiving a folder", (s, h) => h.archiveFolder(s.caller, s.empty)],
    ["restoring a folder", (s, h) => h.restoreFolder(s.caller, s.empty)],
  ];
  it.each(writes)("%s reads as much of a small Source as of a large one", async (_name, write) => {
    const read = async (s: Space) => {
      const log = logStatements(pool);
      await write(s, hub(new MariaDbUnitOfWork(log.pool)));
      return log.rows.map(({ statement, count }) => ({ count, statement: statement.slice(0, 160) }));
    };
    expect(await read(large)).toEqual(await read(small));
  });
});
