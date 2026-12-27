import { insertLegacyGrant } from "../fixtures/legacy-workspaces";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import type { UserIdentity } from "@/modules/identity/domain/user-identity";
import { DEFAULT_HUB_SOURCE_NAME, ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { WorkspaceAccessDeniedError } from "@/modules/workspaces/domain/errors";
import { createPersonalWorkspaceInsert } from "@/modules/workspaces/domain/workspace";
import { createSystemPersonalMembership } from "@/modules/workspaces/domain/workspace-membership";
import { uuidv7 } from "@/shared/ids/uuidv7";

let pool: Pool;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

const owner: UserIdentity = { id: "00000000-0000-0000-0000-000000000511", emp_id: "P5-OWNER", name: "Owner", org_code: "HRSD" };
const viewer: UserIdentity = { id: "00000000-0000-0000-0000-000000000512", emp_id: "P5-VIEWER", name: "Viewer", org_code: "HRSD" };

async function createWorkspace(): Promise<string> {
  const unitOfWork = new MariaDbUnitOfWork(pool);
  owner.id = uuidv7();
  owner.emp_id = owner.id;
  const workspaceId = uuidv7();
  const now = new Date();
  await unitOfWork.run(async (repositories) => {
    for (const identity of [owner, viewer]) await repositories.users.upsertIdentity(identity);
    await repositories.workspaces.insert(createPersonalWorkspaceInsert({ id: workspaceId, name: "My Space", ownerUserId: owner.id, now }));
    await repositories.workspaceMemberships.insert(createSystemPersonalMembership({ workspaceId, userId: owner.id, createdBy: owner.id, now }));
  });
  await insertLegacyGrant(pool, workspaceId, viewer.id, "VIEWER");
  return workspaceId;
}

describe("ensureDefaultHubSource (spec §5)", () => {
  it("creates a Notes source on first use", async () => {
    const workspaceId = await createWorkspace();
    const unitOfWork = new MariaDbUnitOfWork(pool);
    const sourceId = await ensureDefaultHubSource(unitOfWork, callerFromIdentity(owner), workspaceId);
    const sources = await unitOfWork.run((repositories) => repositories.sourcePolicy.listByWorkspaceId(workspaceId));
    expect(sources).toHaveLength(1);
    expect(sources[0]).toMatchObject({ id: sourceId, name: DEFAULT_HUB_SOURCE_NAME, sourceType: "HUB", ownership: "HUB_MANAGED", status: "ACTIVE" });
  });

  it("is idempotent: a second call reuses the same source", async () => {
    const workspaceId = await createWorkspace();
    const unitOfWork = new MariaDbUnitOfWork(pool);
    const caller = callerFromIdentity(owner);
    const first = await ensureDefaultHubSource(unitOfWork, caller, workspaceId);
    const second = await ensureDefaultHubSource(unitOfWork, caller, workspaceId);
    expect(second).toBe(first);
    const sources = await unitOfWork.run((repositories) => repositories.sourcePolicy.listByWorkspaceId(workspaceId));
    expect(sources).toHaveLength(1);
  });

  it("stays the same source after it is renamed", async () => {
    const workspaceId = await createWorkspace();
    const unitOfWork = new MariaDbUnitOfWork(pool);
    const caller = callerFromIdentity(owner);
    const first = await ensureDefaultHubSource(unitOfWork, caller, workspaceId);
    await unitOfWork.run((repositories) => repositories.sources.updateName(first, "My notes", owner.id));
    expect(await ensureDefaultHubSource(unitOfWork, caller, workspaceId)).toBe(first);
  });

  it("marks a Notes source an older server made, instead of adding another", async () => {
    const workspaceId = await createWorkspace();
    const unitOfWork = new MariaDbUnitOfWork(pool);
    const caller = callerFromIdentity(owner);
    const first = await ensureDefaultHubSource(unitOfWork, caller, workspaceId);
    await pool.query("UPDATE knowledge_sources SET source_role = NULL WHERE id = ?", [first]);
    expect(await ensureDefaultHubSource(unitOfWork, caller, workspaceId)).toBe(first);
    const sources = await unitOfWork.run((repositories) => repositories.sourcePolicy.listByWorkspaceId(workspaceId));
    expect(sources).toMatchObject([{ id: first, sourceRole: "NOTES" }]);
  });

  it("makes a new one, which takes the mark, when the marked one is archived", async () => {
    const workspaceId = await createWorkspace();
    const unitOfWork = new MariaDbUnitOfWork(pool);
    const caller = callerFromIdentity(owner);
    const first = await ensureDefaultHubSource(unitOfWork, caller, workspaceId);
    await unitOfWork.run((repositories) => repositories.sources.updateStatus(first, "ARCHIVED", owner.id));
    const second = await ensureDefaultHubSource(unitOfWork, caller, workspaceId);
    expect(second).not.toBe(first);
    expect(await ensureDefaultHubSource(unitOfWork, caller, workspaceId)).toBe(second);
    const archived = await unitOfWork.run((repositories) => repositories.sources.findById(first));
    expect(archived).toMatchObject({ status: "ARCHIVED", sourceRole: null });
  });

  it("creates exactly one source under concurrent first writes", async () => {
    const workspaceId = await createWorkspace();
    const caller = callerFromIdentity(owner);
    const results = await Promise.all([
      ensureDefaultHubSource(new MariaDbUnitOfWork(pool), caller, workspaceId),
      ensureDefaultHubSource(new MariaDbUnitOfWork(pool), caller, workspaceId),
    ]);
    expect(results[0]).toBe(results[1]);
    const sources = await new MariaDbUnitOfWork(pool).run((repositories) => repositories.sourcePolicy.listByWorkspaceId(workspaceId));
    expect(sources).toHaveLength(1);
  });

  it("refuses a caller without document.write", async () => {
    const workspaceId = await createWorkspace();
    await expect(ensureDefaultHubSource(new MariaDbUnitOfWork(pool), callerFromIdentity(viewer), workspaceId))
      .rejects.toBeInstanceOf(WorkspaceAccessDeniedError);
  });
});
