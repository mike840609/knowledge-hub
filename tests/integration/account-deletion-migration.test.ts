import { expect, it } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { migrations } from "@/infrastructure/database/mariadb/migrations";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { assertRolloutIdentityLinksComplete } from "@/modules/workspaces/application/workspace-readiness";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { runMigrations } from "../../scripts/db/migrate";
import { disposeIsolatedDatabase, provisionIsolatedDatabase } from "../../scripts/db/test-database";

const nil = "00000000-0000-0000-0000-000000000000";

it("upgrades an existing user, reserving one non-login actor solely for shared history", async () => {
  const handle = await provisionIsolatedDatabase("test");
  const pool = createDatabasePool({ ...databaseConfig("test"), database: handle.databaseName });
  try {
    await runMigrations(pool, migrations, { to: 42 });
    // Never reinterpret an existing account as the shared marker during an upgrade.
    await pool.query("INSERT INTO users (id, emp_id, name, org_code) VALUES (?, 'legacy', 'Legacy', 'X')", [nil]);
    await expect(runMigrations(pool)).rejects.toThrow(/nil UUID/);
    expect(await pool.query("SELECT 1 FROM schema_migrations WHERE version=43")).toHaveLength(0);
    expect(await pool.query("SELECT name FROM users WHERE id=?", [nil])).toMatchObject([{ name: "Legacy" }]);
    await pool.query("DELETE FROM users WHERE id=?", [nil]);
    const id = uuidv7();
    await pool.query("INSERT INTO users (id, emp_id, name, org_code) VALUES (?, 'real', 'Alice', 'X')", [id]);
    await pool.query("INSERT INTO external_identity_links (id, provider, subject_bytes, hub_user_id) VALUES (?, 'company-sso', 'example', ?)", [uuidv7(), id]);
    await runMigrations(pool);
    await runMigrations(pool);
    await expect(pool.query("INSERT INTO users (id, emp_id, name, org_code) VALUES (?, 'other', 'Someone', 'X')", [nil])).rejects.toMatchObject({ errno: 4025 });
    await pool.query("INSERT INTO users (id, emp_id, name, org_code) VALUES (?, ?, 'Deleted account', '-')", [nil, nil]);
    await expect(pool.query("UPDATE users SET account = 'linked' WHERE id = ?", [nil])).rejects.toMatchObject({ errno: 4025 });
    await expect(pool.query("INSERT INTO external_identity_links (id, provider, subject_bytes, hub_user_id) VALUES (?, 'google', 'other', ?)", [uuidv7(), nil])).rejects.toMatchObject({ errno: 4025 });
    await expect(pool.query("INSERT INTO workspaces (id, name, workspace_type, personal_owner_user_id) VALUES (?, 'My Space', 'PERSONAL', ?)", [uuidv7(), nil])).rejects.toMatchObject({ errno: 4025 });
    const team = uuidv7();
    await pool.query("INSERT INTO workspaces (id, name, workspace_type) VALUES (?, 'Team', 'TEAM')", [team]);
    await expect(pool.query("INSERT INTO workspace_memberships (workspace_id, user_id, role, membership_source) VALUES (?, ?, 'OWNER', 'DIRECT')", [team, nil])).rejects.toMatchObject({ errno: 4025 });
    const unit = new MariaDbUnitOfWork(pool);
    await unit.read(async ({ users }) => {
      expect(await users.findById(id)).toMatchObject({ emp_id: "real", name: "Alice" });
      expect(await users.findById(nil)).toBeNull();
      expect(await users.findByEmpId(nil)).toBeNull();
      expect(await users.findByIds([id, nil])).toMatchObject([{ id }]);
      expect(await users.searchExisting("deleted", 10)).toEqual([]);
      expect(await users.searchExisting(nil, 10)).toEqual([]);
    });
    expect(await assertRolloutIdentityLinksComplete((sql, params) => pool.query(sql, params), "company-sso")).toEqual({ linkedUsers: 1, rolloutUsers: 1 });
  } finally {
    await pool.end();
    await disposeIsolatedDatabase(handle);
  }
});
