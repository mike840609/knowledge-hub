import { afterAll, beforeAll, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { migrations } from "@/infrastructure/database/mariadb/migrations";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { runMigrations, type IsolatedDatabaseHandle } from "../../scripts/db/migrate";
import { disposeIsolatedDatabase, provisionIsolatedDatabase } from "../../scripts/db/test-database";

let handle: IsolatedDatabaseHandle;
let pool: Pool;
beforeAll(async () => {
  handle = await provisionIsolatedDatabase("test");
  const previous = process.env.KM_TEST_DB_NAME;
  process.env.KM_TEST_DB_NAME = handle.databaseName;
  try { pool = createDatabasePool(databaseConfig("test")); } finally {
    if (previous === undefined) delete process.env.KM_TEST_DB_NAME; else process.env.KM_TEST_DB_NAME = previous;
  }
});
afterAll(async () => { await pool.end(); await disposeIsolatedDatabase(handle); });

type Row = { name: string; type?: "HUB" | "FOLDER_SYNC"; role?: string; status?: "ACTIVE" | "ARCHIVED"; at?: string };

async function workspaceWith(rows: Row[]): Promise<string> {
  const [user, workspace] = [uuidv7(), uuidv7()];
  await pool.query("INSERT INTO users (id, emp_id, name, org_code) VALUES (?, ?, 'Person', 'X')", [user, user]);
  await pool.query("INSERT INTO workspaces (id, name, workspace_type, personal_owner_user_id, created_by) VALUES (?, 'My Space', 'PERSONAL', ?, ?)", [workspace, user, user]);
  for (const row of rows) {
    const archived = row.status === "ARCHIVED";
    await pool.query(
      `INSERT INTO knowledge_sources (id, name, workspace_id, source_type, ownership, source_role, status, sync_version, created_by, updated_by, archived_by, archived_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, NOW(6))`,
      [uuidv7(), row.name, workspace, row.type ?? "HUB", row.type === "FOLDER_SYNC" ? "SOURCE_MANAGED" : "HUB_MANAGED", row.role ?? null,
        row.status ?? "ACTIVE", user, user, archived ? user : null, archived ? new Date() : null, row.at ?? "2026-01-02 00:00:00"],
    );
  }
  return workspace;
}

async function marked(workspace: string): Promise<string[]> {
  const rows = await pool.query<{ name: string }[]>("SELECT name FROM knowledge_sources WHERE workspace_id = ? AND source_role = 'NOTES'", [workspace]);
  return rows.map((row) => row.name);
}

it("marks each workspace's Notes, also one that was renamed, and guesses nothing else", async () => {
  await runMigrations(pool, migrations, { to: 39 });
  const plain = await workspaceWith([{ name: "Notes" }, { name: "Team wiki", at: "2026-01-01 00:00:00" }, { name: "Vault", type: "FOLDER_SYNC" }]);
  const twice = await workspaceWith([{ name: "Notes" }, { name: "Notes", at: "2026-01-01 00:00:00" }]);
  const renamed = await workspaceWith([{ name: "My notes" }, { name: "Agent Documents", role: "AGENT_DOCUMENTS" }, { name: "Vault", type: "FOLDER_SYNC" }]);
  const unclear = await workspaceWith([{ name: "A" }, { name: "B" }]);
  const archived = await workspaceWith([{ name: "Notes", status: "ARCHIVED" }]);
  await runMigrations(pool, migrations);
  expect(await marked(plain)).toEqual(["Notes"]);
  expect(await marked(twice)).toEqual(["Notes"]);
  expect(await marked(renamed)).toEqual(["My notes"]);
  expect(await marked(unclear)).toEqual([]);
  expect(await marked(archived)).toEqual([]);
});
