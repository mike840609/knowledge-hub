import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { AGENT_SPECS_SOURCE_NAME, ensureAgentSpecsSource, findAgentSpecsSource } from "@/modules/sources/application/ensure-agent-specs-source";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { seedMySpace } from "./task-knowledge-fixtures";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const uow = () => new MariaDbUnitOfWork(pool);
const listAll = (workspaceId: string) => uow().run((r) => r.sourcePolicy.listByWorkspaceId(workspaceId, { includeArchived: true }));

describe("ensureAgentSpecsSource", () => {
  it("finds nothing before the first create", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    expect(await findAgentSpecsSource(uow(), callerFromIdentity(owner), workspaceId)).toBeNull();
  });

  it("creates one role Source and reuses it", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const caller = callerFromIdentity(owner);
    const first = await ensureAgentSpecsSource(uow(), caller, workspaceId);
    const second = await ensureAgentSpecsSource(uow(), caller, workspaceId);
    expect(second).toBe(first);
    const roleSources = (await listAll(workspaceId)).filter((s) => s.sourceRole === "AGENT_SPECS");
    expect(roleSources).toHaveLength(1);
    expect(roleSources[0]).toMatchObject({ id: first, name: AGENT_SPECS_SOURCE_NAME, sourceType: "HUB", ownership: "HUB_MANAGED", sourceRole: "AGENT_SPECS" });
  });

  it("creates exactly one Source under concurrent first calls", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const caller = callerFromIdentity(owner);
    const [a, b] = await Promise.all([
      ensureAgentSpecsSource(uow(), caller, workspaceId),
      ensureAgentSpecsSource(uow(), caller, workspaceId),
    ]);
    expect(a).toBe(b);
    expect((await listAll(workspaceId)).filter((s) => s.sourceRole === "AGENT_SPECS")).toHaveLength(1);
  });

  it("still finds it after a rename (role, not name)", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const caller = callerFromIdentity(owner);
    const id = await ensureAgentSpecsSource(uow(), caller, workspaceId);
    await uow().run((r) => r.sources.updateName(id, "Renamed", owner.id));
    expect(await ensureAgentSpecsSource(uow(), caller, workspaceId)).toBe(id);
  });

  it("returns the same archived Source and reports its status", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const caller = callerFromIdentity(owner);
    const id = await ensureAgentSpecsSource(uow(), caller, workspaceId);
    await uow().run((r) => r.sources.updateStatus(id, "ARCHIVED", owner.id));
    expect(await ensureAgentSpecsSource(uow(), caller, workspaceId)).toBe(id);
    expect(await findAgentSpecsSource(uow(), caller, workspaceId)).toEqual({ id, status: "ARCHIVED" });
  });

  it("never lets a role Source renamed to Notes be the default Hub Source", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const caller = callerFromIdentity(owner);
    const specsId = await ensureAgentSpecsSource(uow(), caller, workspaceId);
    await uow().run((r) => r.sources.updateName(specsId, "Notes", owner.id));
    const hubId = await ensureDefaultHubSource(uow(), caller, workspaceId);
    expect(hubId).not.toBe(specsId);
    const hub = (await listAll(workspaceId)).find((s) => s.id === hubId);
    expect(hub?.sourceRole ?? null).toBeNull();
  });
});
