import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { uuidv7 } from "@/shared/ids/uuidv7";

// Ordinary transactions rely on the pool's READ COMMITTED default. Public
// reads can request a snapshot scoped to a single transaction.
let pool: Pool;

beforeAll(() => {
  pool = createDatabasePool({ ...databaseConfig("test"), connectionLimit: 1 });
});
afterAll(async () => {
  await pool.end();
});

async function isolationInsideTransaction(): Promise<string> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const rows = await connection.query<{ level: string }[]>("SELECT @@tx_isolation AS level");
    await connection.rollback();
    return rows[0].level;
  } finally {
    connection.release();
  }
}

describe("pooled connections", () => {
  // Each statement is a round trip in front of the first read, on every connection the pool opens.
  it("are set up in two statements: UTC, by the driver, and the isolation level", async () => {
    const [set] = await pool.query<{ Value: string }[]>("SHOW SESSION STATUS LIKE 'Com_set_option'");
    expect(Number(set.Value)).toBe(2);
    const [session] = await pool.query<{ zone: string }[]>("SELECT @@session.time_zone AS zone");
    expect(session.zone).toBe("+00:00");
  });

  it("run transactions READ COMMITTED although the server default is not", async () => {
    const rows = await pool.query<{ level: string }[]>("SELECT @@global.tx_isolation AS level");
    expect(rows[0].level).toBe("REPEATABLE-READ");
    expect(await isolationInsideTransaction()).toBe("READ-COMMITTED");
  });

  it("stay READ COMMITTED when a connection is reused after a unit of work", async () => {
    const unitOfWork = new MariaDbUnitOfWork(pool);
    await unitOfWork.run(async () => undefined);
    await expect(unitOfWork.run(async () => { throw new Error("rolled back"); })).rejects.toThrow();
    expect(await isolationInsideTransaction()).toBe("READ-COMMITTED");
  });

  it("restores ordinary writes after both a committed and a rolled back read-only snapshot", async () => {
    const uow = new MariaDbUnitOfWork(pool);
    const id = uuidv7();
    const identity = { id, emp_id: "POOL-" + id, name: "Snapshot test", org_code: "POOL" };
    const snapshot = { readOnlySnapshot: true } as const;
    await expect(uow.run(r => r.users.findById(id), snapshot)).resolves.toBeNull();
    await uow.run(r => r.users.upsertIdentity(identity));
    const update = { ...identity, name: "After rollback" };
    await expect(uow.run(r => r.users.upsertIdentity(update), snapshot))
      .rejects.toMatchObject({ cause: { code: "ER_CANT_EXECUTE_IN_READ_ONLY_TRANSACTION" } });
    await uow.run(r => r.users.upsertIdentity(update));
    await expect(uow.run(r => r.users.findById(id))).resolves.toEqual(update);
    expect(await isolationInsideTransaction()).toBe("READ-COMMITTED");
  });
});
