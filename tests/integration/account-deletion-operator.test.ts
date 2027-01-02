import { randomUUID } from "node:crypto";
import type { Pool } from "mariadb";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { uuidv7 } from "@/shared/ids/uuidv7";
import { runAccountDeletion } from "../../scripts/db/delete-account";

let pool: Pool;
const database = databaseConfig("test").database;
beforeAll(() => { pool = createDatabasePool(databaseConfig("test")); });
afterAll(async () => { await pool.end(); });

async function local() {
  const id = uuidv7();
  const emp = randomUUID();
  await pool.query("INSERT INTO users (id, emp_id, name, org_code) VALUES (?, ?, ?, 'LOCAL')", [id, emp, "Synthetic\nOwner"]);
  return { id, emp, args: ["--database", database, "--user-id", id], answer: `DELETE ${id} FROM ${database}` };
}

function terminal(reply: string) {
  return { log: vi.fn<(text: string) => void>(), ask: vi.fn(async () => reply) };
}

async function exists(id: string) {
  const rows = await pool.query("SELECT 1 FROM users WHERE id=?", [id]);
  return rows.length > 0;
}

it("requires the live database and exact Hub id, even on a dry run", async () => {
  const one = await local();
  const io = terminal(one.answer);
  for (const args of [[], ["--database", database], ["--database", "other", "--user-id", one.id],
    ["--database", database, "--user-id", one.emp.slice(1)], [...one.args, "--yes"], [...one.args, "--user-id", one.id]]) {
    await expect(runAccountDeletion(pool, args, io)).rejects.toThrow();
  }
  expect(io.ask).not.toHaveBeenCalled();
  expect(io.log).not.toHaveBeenCalled();
  expect(await exists(one.id)).toBe(true);
});

it("previews a Local account without changing it and refuses unattended or mistyped confirmation", async () => {
  const one = await local();
  const io = terminal("DELETE");
  await runAccountDeletion(pool, one.args, io);
  expect(io.log.mock.calls.flat().join(" ")).toContain(one.emp);
  expect(io.log.mock.calls.flat().join(" ")).toContain("Synthetic\\nOwner");
  expect(io.ask).not.toHaveBeenCalled();
  const apply = [...one.args, "--apply"];
  await expect(runAccountDeletion(pool, apply, { log: io.log })).rejects.toThrow(/terminal/);
  await expect(runAccountDeletion(pool, apply, io)).rejects.toThrow(/confirmation/i);
  expect(io.ask).toHaveBeenCalledOnce();
  expect(await exists(one.id)).toBe(true);
});

it("erases only the chosen Local account and refuses an account changed during confirmation", async () => {
  const one = await local();
  const other = await local();
  const apply = [...one.args, "--apply"];
  const io = terminal(one.answer);
  io.ask.mockImplementationOnce(async () => {
    await pool.query("UPDATE users SET emp_id=? WHERE id=?", [randomUUID(), one.id]);
    return one.answer;
  });
  await expect(runAccountDeletion(pool, apply, io)).rejects.toThrow();
  expect(await exists(one.id)).toBe(true);
  await runAccountDeletion(pool, apply, io);
  expect(await exists(one.id)).toBe(false);
  expect(await exists(other.id)).toBe(true);
  await expect(runAccountDeletion(pool, apply, io)).rejects.toThrow(/no account/i);
  expect(io.ask).toHaveBeenCalledTimes(2);
});

it("deletes a personal workspace with a company SSO identity and its external mapping", async () => {
  const one = await local();
  const workspaceId = uuidv7();
  await pool.query(`INSERT INTO workspaces
    (id, name, workspace_type, personal_owner_user_id, lifecycle_state, created_by, created_at, updated_at)
    VALUES (?, 'My Space', 'PERSONAL', ?, 'ACTIVE', ?, NOW(6), NOW(6))`, [workspaceId, one.id, one.id]);
  await pool.query(`INSERT INTO external_identity_links (id, provider, subject_bytes, hub_user_id)
    VALUES (?, 'company-sso', ?, ?)`, [uuidv7(), randomUUID(), one.id]);
  await runAccountDeletion(pool, [...one.args, "--apply"], terminal(one.answer));
  expect(await exists(one.id)).toBe(false);
  expect(await pool.query("SELECT 1 FROM external_identity_links WHERE hub_user_id=?", [one.id])).toHaveLength(0);
  expect(await pool.query("SELECT 1 FROM workspaces WHERE id=?", [workspaceId])).toHaveLength(0);
});
