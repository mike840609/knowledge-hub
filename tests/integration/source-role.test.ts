import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import type { SourceRole } from "@/modules/knowledge/domain/source-policy";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { seedMySpace } from "./task-knowledge-fixtures";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

async function insertHubSource(workspaceId: string, actorId: string, sourceRole?: SourceRole) {
  const id = uuidv7();
  const now = new Date();
  await new MariaDbUnitOfWork(pool).run((r) =>
    r.sources.insert({
      id, name: `Hub ${id.slice(-6)}`, workspaceId, sourceType: "HUB", ownership: "HUB_MANAGED", sourceRole,
      status: "ACTIVE", syncVersion: 0, createdBy: actorId, updatedBy: actorId,
      archivedBy: null, archivedAt: null, createdAt: now, updatedAt: now,
    }),
  );
  return id;
}

const policyOf = (id: string) => new MariaDbUnitOfWork(pool).run((r) => r.sourcePolicy.findById(id));

describe("source role", () => {
  it("round-trips AGENT_DOCUMENTS through the source policy", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const id = await insertHubSource(workspaceId, owner.id, "AGENT_DOCUMENTS");
    expect((await policyOf(id))?.sourceRole).toBe("AGENT_DOCUMENTS");
  });

  it("leaves unmarked sources null and allows many", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    const a = await insertHubSource(workspaceId, owner.id);
    const b = await insertHubSource(workspaceId, owner.id);
    expect((await policyOf(a))?.sourceRole).toBeNull();
    expect((await policyOf(b))?.sourceRole).toBeNull();
  });

  it("rejects a second AGENT_DOCUMENTS source in one workspace", async () => {
    const { owner, workspaceId } = await seedMySpace(pool);
    await insertHubSource(workspaceId, owner.id, "AGENT_DOCUMENTS");
    await expect(insertHubSource(workspaceId, owner.id, "AGENT_DOCUMENTS")).rejects.toThrow();
  });
});
