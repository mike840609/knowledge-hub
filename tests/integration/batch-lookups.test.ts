import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { RandomShareTokenIssuer } from "@/infrastructure/security/random-share-token-issuer";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { DocumentShareService } from "@/modules/knowledge/application/document-share-service";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import type { KnowledgeRepositories } from "@/modules/knowledge/ports/unit-of-work";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { logStatements } from "../fixtures/statement-log";

/** List read batching design: the lookups a list's judgements and titles are read by, each many rows in one statement. */
let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const uow = () => new MariaDbUnitOfWork(pool);
const shares = () => new DocumentShareService(uow(), new RandomShareTokenIssuer());

async function owner(name: string) {
  const id = uuidv7();
  const identity = { id, emp_id: `BATCH-${id}`, name, org_code: "BATCH" };
  await uow().run(r => r.users.upsertIdentity(identity));
  const caller = callerFromIdentity(identity);
  const { workspace } = await new PersonalWorkspaceService(uow()).ensurePersonalWorkspace(id);
  const sourceId = await ensureDefaultHubSource(uow(), caller, workspace.id);
  const hub = new HubKnowledgeCommandServiceImpl(uow());
  const { treeNodeId: folderNodeId } = await hub.createFolder(caller, { sourceId, parentId: null, name: `${name}'s folder` });
  const document = await hub.createDocument(caller, { sourceId, parentId: folderNodeId, title: `${name}'s page`, markdown: "Body.", metadata: {} });
  return { id, caller, workspaceId: workspace.id, sourceId, folderNodeId, hub, ...document };
}
type Owner = Awaited<ReturnType<typeof owner>>;

let ann: Owner, ben: Owner;
beforeAll(async () => { ann = await owner("Ann"); ben = await owner("Ben"); });

/** A lookup's answer and how many statements it took. */
async function lookup<T>(work: (repositories: KnowledgeRepositories) => Promise<T>) {
  const log = logStatements(pool);
  const found = await new MariaDbUnitOfWork(log.pool).read(work);
  return { found, statements: log.statements.length };
}
const missing = uuidv7();

describe("rows by id", () => {
  it("reads many Workspaces, Sources and folder nodes as their own findById does, and leaves out ids that are not there", async () => {
    const r = await lookup(async repositories => ({
      workspaces: await repositories.workspaces.findByIds([ann.workspaceId, missing, ben.workspaceId]),
      sources: await repositories.sourcePolicy.findByIds([ann.sourceId, missing, ben.sourceId]),
      nodes: await repositories.tree.findByIds([ann.folderNodeId, missing, ben.folderNodeId]),
    }));
    expect(r.statements).toBe(3);
    const alone = await uow().read(async repositories => ({
      workspaces: [await repositories.workspaces.findById(ann.workspaceId), await repositories.workspaces.findById(ben.workspaceId)],
      sources: [await repositories.sourcePolicy.findById(ann.sourceId), await repositories.sourcePolicy.findById(ben.sourceId)],
      nodes: [await repositories.tree.findById(ann.folderNodeId), await repositories.tree.findById(ben.folderNodeId)],
    }));
    const byId = (rows: Array<{ id: string } | null>) => new Map(rows.map(row => [row!.id, row]));
    expect(byId(r.found.workspaces)).toEqual(byId(alone.workspaces));
    expect(byId(r.found.sources)).toEqual(byId(alone.sources));
    expect(byId(r.found.nodes)).toEqual(byId(alone.nodes));
  });

  it("asks nothing when there is nothing to ask for", async () => {
    const r = await lookup(async repositories => [
      await repositories.workspaces.findByIds([]), await repositories.sourcePolicy.findByIds([]), await repositories.tree.findByIds([]),
      await repositories.workspaceMemberships.findMany([]), await repositories.shareLinks.listNaming(ann.id, []),
      await repositories.shareLinks.listByFolders([]), await repositories.revisions.listCurrentTitles([]),
      [...await repositories.shareLinks.countRecipientsOf([])],
    ]);
    expect(r.found).toEqual([[], [], [], [], [], [], [], []]);
    expect(r.statements).toBe(0);
  });
});

describe("memberships of many pairs", () => {
  it("answers for exactly the pairs asked, never for one Workspace with another pair's user", async () => {
    const own = await lookup(r => r.workspaceMemberships.findMany([{ workspaceId: ann.workspaceId, userId: ann.id }, { workspaceId: ben.workspaceId, userId: ben.id }]));
    expect(own.statements).toBe(1);
    expect(own.found.map(row => [row.workspaceId, row.userId, row.role, row.membershipSource]).sort()).toEqual([
      [ann.workspaceId, ann.id, "OWNER", "SYSTEM_PERSONAL"], [ben.workspaceId, ben.id, "OWNER", "SYSTEM_PERSONAL"],
    ].sort());
    const crossed = await lookup(r => r.workspaceMemberships.findMany([{ workspaceId: ann.workspaceId, userId: ben.id }, { workspaceId: ben.workspaceId, userId: ann.id }]));
    expect(crossed.found).toEqual([]);
  });
});

describe("current titles", () => {
  it("gives each document's Source and the title it has now, and never its body", async () => {
    const page = await ben.hub.createDocument(ben.caller, { sourceId: ben.sourceId, parentId: null, title: "First title", markdown: "Secret body.", metadata: {} });
    await ben.hub.createRevision(ben.caller, { documentId: page.documentId, expectedCurrentRevisionId: page.revisionId, title: "Second title", markdown: "Secret body.", metadata: {} });
    const r = await lookup(repositories => repositories.revisions.listCurrentTitles([ann.documentId, missing, page.documentId]));
    expect(r.statements).toBe(1);
    expect(new Map(r.found.map(row => [row.documentId, row]))).toEqual(new Map([
      [ann.documentId, { documentId: ann.documentId, sourceId: ann.sourceId, title: "Ann's page" }],
      [page.documentId, { documentId: page.documentId, sourceId: ben.sourceId, title: "Second title" }],
    ]));
  });
});

describe("share links of many", () => {
  it("says which links name a user, how many people each names, and lists several folders' links newest first", async () => {
    const both = await shares().create(ann.caller, { documentId: ann.documentId, recipients: [ben.id, (await owner("Cat")).id] });
    const other = await shares().create(ann.caller, { documentId: ann.documentId, recipients: [(await owner("Dan")).id] });
    const { treeNodeId: second } = await ann.hub.createFolder(ann.caller, { sourceId: ann.sourceId, parentId: ann.folderNodeId, name: "Inner" });
    const [older, inner, newer] = [
      await shares().createForFolder(ann.caller, { folderNodeId: ann.folderNodeId }), await shares().createForFolder(ann.caller, { folderNodeId: second }),
      await shares().createForFolder(ann.caller, { folderNodeId: ann.folderNodeId }),
    ];
    const r = await lookup(async repositories => ({
      naming: await repositories.shareLinks.listNaming(ben.id, [both.id, other.id, missing]),
      counts: await repositories.shareLinks.countRecipientsOf([both.id, other.id, older.id]),
      folders: await repositories.shareLinks.listByFolders([ann.folderNodeId, second, ben.folderNodeId]),
      outer: await repositories.shareLinks.listByFolder(ann.folderNodeId),
    }));
    expect(r.statements).toBe(4);
    expect(r.found.naming).toEqual([both.id]);
    // A link that names no one is absent, as a document that is not there is.
    expect(r.found.counts).toEqual(new Map([[both.id, 2], [other.id, 1]]));
    expect(r.found.folders.map(link => link.id)).toEqual([newer.id, inner.id, older.id]);
    expect(r.found.folders.filter(link => link.target.kind === "FOLDER" && link.target.folderNodeId === ann.folderNodeId)).toEqual(r.found.outer);
  });
});
