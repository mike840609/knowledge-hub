import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { AGENT_DOCUMENTS_SOURCE_NAME, ensureAgentDocumentsSource, findAgentDocumentsSource } from "@/modules/sources/application/ensure-agent-documents-source";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { seedMySpace } from "./task-knowledge-fixtures";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const uow = () => new MariaDbUnitOfWork(pool);
const listAll = (workspaceId: string) => uow().run((r) => r.sourcePolicy.listByWorkspaceId(workspaceId, { includeArchived: true }));

describe("ensureAgentDocumentsSource", () => {
  it("finds nothing before the first create", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    expect(await findAgentDocumentsSource(uow(), callerFromIdentity(owner), workspaceId)).toBeNull();
  });

  it("creates one role Source and reuses it", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const caller = callerFromIdentity(owner);
    const first = await ensureAgentDocumentsSource(uow(), caller, workspaceId);
    const second = await ensureAgentDocumentsSource(uow(), caller, workspaceId);
    expect(second).toBe(first);
    const roleSources = (await listAll(workspaceId)).filter((s) => s.sourceRole === "AGENT_DOCUMENTS");
    expect(roleSources).toHaveLength(1);
    expect(roleSources[0]).toMatchObject({ id: first, name: AGENT_DOCUMENTS_SOURCE_NAME, sourceType: "HUB", ownership: "HUB_MANAGED", sourceRole: "AGENT_DOCUMENTS" });
  });

  it("creates exactly one Source under concurrent first calls", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const caller = callerFromIdentity(owner);
    const [a, b] = await Promise.all([
      ensureAgentDocumentsSource(uow(), caller, workspaceId),
      ensureAgentDocumentsSource(uow(), caller, workspaceId),
    ]);
    expect(a).toBe(b);
    expect((await listAll(workspaceId)).filter((s) => s.sourceRole === "AGENT_DOCUMENTS")).toHaveLength(1);
  });

  it("still finds it after a rename (role, not name)", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const caller = callerFromIdentity(owner);
    const id = await ensureAgentDocumentsSource(uow(), caller, workspaceId);
    await uow().run((r) => r.sources.updateName(id, "Renamed", owner.id));
    expect(await ensureAgentDocumentsSource(uow(), caller, workspaceId)).toBe(id);
  });

  it("returns the same archived Source and reports its status", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const caller = callerFromIdentity(owner);
    const id = await ensureAgentDocumentsSource(uow(), caller, workspaceId);
    await uow().run((r) => r.sources.updateStatus(id, "ARCHIVED", owner.id));
    expect(await ensureAgentDocumentsSource(uow(), caller, workspaceId)).toBe(id);
    expect(await findAgentDocumentsSource(uow(), caller, workspaceId)).toEqual({ id, status: "ARCHIVED" });
  });

  it("never lets a role Source renamed to Notes be the default Hub Source", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const caller = callerFromIdentity(owner);
    const agentDocumentsId = await ensureAgentDocumentsSource(uow(), caller, workspaceId);
    await uow().run((r) => r.sources.updateName(agentDocumentsId, "Notes", owner.id));
    const hubId = await ensureDefaultHubSource(uow(), caller, workspaceId);
    expect(hubId).not.toBe(agentDocumentsId);
    const hub = (await listAll(workspaceId)).find((s) => s.id === hubId);
    expect(hub?.sourceRole ?? null).toBeNull();
  });

  it("lists the role on the Source view, and null on every other Source", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const caller = callerFromIdentity(owner);
    const hubId = await ensureDefaultHubSource(uow(), caller, workspaceId);
    const agentId = await ensureAgentDocumentsSource(uow(), caller, workspaceId);
    const views = await new KnowledgeQueryServiceImpl(uow()).listSources(caller, workspaceId);
    expect(views.find((v) => v.id === agentId)?.sourceRole).toBe("AGENT_DOCUMENTS");
    expect(views.find((v) => v.id === hubId)?.sourceRole).toBeNull();
  });
});
