import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { AgentContextService } from "@/modules/knowledge/application/agent-context-service";
import { KnowledgeSearchService } from "@/modules/knowledge/application/knowledge-search-service";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import type { UserIdentity } from "@/modules/identity/domain/user-identity";
import { WorkspaceQueryService } from "@/modules/workspaces/application/workspace-query-service";
import { WorkspaceNotFoundError } from "@/modules/workspaces/domain/errors";
import { createPersonalWorkspaceInsert } from "@/modules/workspaces/domain/workspace";
import { createSystemPersonalMembership } from "@/modules/workspaces/domain/workspace-membership";
import { uuidv7 } from "@/shared/ids/uuidv7";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const member: UserIdentity = { id: "00000000-0000-0000-0000-000000000411", emp_id: "P4-MEMBER", name: "Member", org_code: "HRSD" };
const outsider: UserIdentity = { id: "00000000-0000-0000-0000-000000000412", emp_id: "P4-OUTSIDER", name: "Outsider", org_code: "HRSD" };
const grouped: UserIdentity = { id: "00000000-0000-0000-0000-000000000413", emp_id: "P4-GROUPED", name: "Grouped", org_code: "RD" };

function service(): KnowledgeSearchService {
  const unitOfWork = new MariaDbUnitOfWork(pool);
  return new KnowledgeSearchService(unitOfWork, new WorkspaceQueryService(unitOfWork));
}


/** A workspace with one document containing `needle`. */
async function createWorkspaceWithDocument(options: { owner: UserIdentity; needle: string }): Promise<string> {
  const unitOfWork = new MariaDbUnitOfWork(pool);
  options.owner.id = uuidv7();
  options.owner.emp_id = options.owner.id;
  const workspaceId = uuidv7();
  const sourceId = uuidv7();
  const now = new Date();
  await unitOfWork.run(async (repositories) => {
    for (const identity of [member, outsider, grouped]) await repositories.users.upsertIdentity(identity);
    await repositories.workspaces.insert(createPersonalWorkspaceInsert({ id: workspaceId, name: "My Space", ownerUserId: options.owner.id, now }));
    await repositories.workspaceMemberships.insert(createSystemPersonalMembership({ workspaceId, userId: options.owner.id, createdBy: options.owner.id, now }));
    await repositories.sources.insert({
      id: sourceId, name: "Source", workspaceId, sourceType: "HUB", ownership: "HUB_MANAGED", status: "ACTIVE", syncVersion: 0,
      createdBy: options.owner.id, updatedBy: options.owner.id, archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
    });
  });
  await new HubKnowledgeCommandServiceImpl(unitOfWork).createDocument(callerFromIdentity(options.owner), {
    sourceId, parentId: null, title: "Shared 文件", markdown: `${options.needle} 內容`, metadata: {},
  });
  return workspaceId;
}

describe("Phase 4 search authorization", () => {
  it("returns hits from a workspace the caller can read", async () => {
    const needle = `needle${uuidv7().slice(0, 8)}`;
    const workspaceId = await createWorkspaceWithDocument({ owner: member, needle });
    const result = await service().search(callerFromIdentity(member), { q: needle, scope: { kind: "workspace", workspaceId } });
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0].workspaceId).toBe(workspaceId);
  });

  it("rechecks the grant on every search, picker and bundle read for the same caller", async () => {
    const needle = "access-change";
    const workspaceId = await createWorkspaceWithDocument({ owner: member, needle });
    const uow = new MariaDbUnitOfWork(pool);
    const search = service();
    const context = new AgentContextService(uow);
    const navigation = new WorkspaceQueryService(uow);
    const caller = { ...callerFromIdentity(member), personalWorkspaceOnly: workspaceId, identitySynced: true as const };
    const query = () => search.search(caller, { q: needle, scope: { kind: "workspace", workspaceId } });
    const { documentId } = (await query()).hits[0];
    expect((await context.loadPicker(caller, workspaceId)).choices).toHaveLength(1);
    expect((await context.build(caller, workspaceId, [documentId])).documentCount).toBe(1);
    expect(await navigation.listWorkspaces(caller)).toHaveLength(1);

    await pool.query("UPDATE workspace_memberships SET membership_source = 'DIRECT' WHERE workspace_id = ? AND user_id = ?", [workspaceId, member.id]);
    await expect(query()).rejects.toBeInstanceOf(WorkspaceNotFoundError);
    await expect(context.loadPicker(caller, workspaceId)).rejects.toBeInstanceOf(WorkspaceNotFoundError);
    await expect(context.build(caller, workspaceId, [documentId])).rejects.toBeInstanceOf(WorkspaceNotFoundError);
    expect(await navigation.listWorkspaces(caller)).toEqual([]);

    await pool.query("UPDATE workspace_memberships SET membership_source = 'SYSTEM_PERSONAL' WHERE workspace_id = ? AND user_id = ?", [workspaceId, member.id]);
    expect((await query()).hits.map(hit => hit.documentId)).toEqual([documentId]);
  });

  it("puts the page a quoted title names first, as it does without the marks", async () => {
    const workspaceId = await createWorkspaceWithDocument({ owner: member, needle: "Deploy Guide" });
    const unitOfWork = new MariaDbUnitOfWork(pool);
    const [source] = await pool.query<{ id: string }[]>("SELECT id FROM knowledge_sources WHERE workspace_id = ?", [workspaceId]);
    const hub = new HubKnowledgeCommandServiceImpl(unitOfWork);
    for (const title of ["Deploy Guide", "Notes on the Deploy Guide change"]) await hub.createDocument(callerFromIdentity(member), { sourceId: source.id, parentId: null, title, markdown: "x", metadata: {} });
    for (const q of ["Deploy Guide", '"Deploy Guide"']) {
      const { hits } = await service().search(callerFromIdentity(member), { q, scope: { kind: "workspace", workspaceId } });
      expect(hits.map((hit) => hit.title), q).toEqual(["Deploy Guide", "Notes on the Deploy Guide change", "Shared 文件"]);
    }
  });

  it("hides a non-member's workspace behind a non-enumerating not-found", async () => {
    const needle = `needle${uuidv7().slice(0, 8)}`;
    const workspaceId = await createWorkspaceWithDocument({ owner: member, needle });
    await expect(service().search(callerFromIdentity(outsider), { q: needle, scope: { kind: "workspace", workspaceId } }))
      .rejects.toBeInstanceOf(WorkspaceNotFoundError);
  });

  it("never leaks content of unreadable workspaces in an all-scope search", async () => {
    const needle = `needle${uuidv7().slice(0, 8)}`;
    await createWorkspaceWithDocument({ owner: member, needle });
    const result = await service().search(callerFromIdentity(outsider), { q: needle, scope: { kind: "all" } });
    expect(result.hits).toEqual([]);
  });

  it("reports an over-long query without touching the database", async () => {
    const result = await service().search(callerFromIdentity(member), { q: "x".repeat(201), scope: { kind: "all" } });
    expect(result).toMatchObject({ tooLong: true, hits: [], hasNext: false });
  });

  it("reports hasNext using one extra row beyond the page size", async () => {
    const needle = `needle${uuidv7().slice(0, 8)}`;
    const workspaceId = await createWorkspaceWithDocument({ owner: member, needle });
    const unitOfWork = new MariaDbUnitOfWork(pool);
    const sourceId = (await unitOfWork.run((repositories) => repositories.sourcePolicy.listByWorkspaceId(workspaceId)))[0].id;
    const hub = new HubKnowledgeCommandServiceImpl(unitOfWork);
    for (let index = 0; index < 20; index += 1) {
      await hub.createDocument(callerFromIdentity(member), {
        sourceId, parentId: null, title: `Extra ${index}`, markdown: `${needle} 內容`, metadata: {},
      });
    }
    const first = await service().search(callerFromIdentity(member), { q: needle, scope: { kind: "workspace", workspaceId } });
    expect(first.hits).toHaveLength(20);
    expect(first.hasNext).toBe(true);
    const second = await service().search(callerFromIdentity(member), { q: needle, scope: { kind: "workspace", workspaceId }, page: 2 });
    expect(second.hits).toHaveLength(1);
    expect(second.hasNext).toBe(false);
  });
});
