import { describe, expect, it, vi } from "vitest";
import type { Pool } from "mariadb";
import { failFastWhenSaturated } from "@/infrastructure/database/mariadb/pool-saturation";
import { mapDatabaseError } from "@/infrastructure/database/mariadb/repositories/shared";
import { toImportErrorResponse, toWorkspaceErrorResponse } from "@/server/http-error-response";
import { DatabaseBusyError } from "@/shared/domain/errors";

/** What the driver throws when its acquire timeout ends on a refused connection: the refusal rides as `cause`. */
const acquireTimeout = () => Object.assign(new Error("pool failed to retrieve a connection"), { errno: 45028, cause: Object.assign(new Error("Too many connections"), { errno: 1040 }) });

function fake(opts: { active?: number; idle?: number; fail?: () => Error }) {
  const getConnection = vi.fn(async () => { if (opts.fail) throw opts.fail(); return { release() {} }; });
  const query = vi.fn(async () => { if (opts.fail) throw opts.fail(); return [{ ok: 1 }]; });
  const pool = { getConnection, query, activeConnections: () => opts.active ?? 0, idleConnections: () => opts.idle ?? 0 } as unknown as Pool;
  return { pool, getConnection, query };
}

describe("failFastWhenSaturated", () => {
  it("turns a refused-for-capacity acquire into DatabaseBusyError, then answers at once while it holds no connection", async () => {
    let t = 1000;
    const { pool, getConnection, query } = fake({ fail: acquireTimeout });
    const guarded = failFastWhenSaturated(pool, () => t);
    await expect(guarded.getConnection()).rejects.toBeInstanceOf(DatabaseBusyError);
    expect(getConnection).toHaveBeenCalledTimes(1);
    // Inside the window nothing is attempted: neither a transaction's connection nor a plain query.
    await expect(guarded.getConnection()).rejects.toBeInstanceOf(DatabaseBusyError);
    await expect(guarded.query("SELECT 1")).rejects.toBeInstanceOf(DatabaseBusyError);
    expect(getConnection).toHaveBeenCalledTimes(1);
    expect(query).not.toHaveBeenCalled();
    // After the window one request tries again.
    t += 10_001;
    await expect(guarded.getConnection()).rejects.toBeInstanceOf(DatabaseBusyError);
    expect(getConnection).toHaveBeenCalledTimes(2);
  });

  it("still queues for a connection the process holds, even inside the window", async () => {
    const { pool, getConnection } = fake({ fail: acquireTimeout, idle: 1 });
    const guarded = failFastWhenSaturated(pool, () => 1000);
    await expect(guarded.getConnection()).rejects.toBeInstanceOf(DatabaseBusyError);
    await expect(guarded.getConnection()).rejects.toBeInstanceOf(DatabaseBusyError);
    expect(getConnection).toHaveBeenCalledTimes(2);
  });

  it("recovers: a success inside no window passes through, and other errors are left alone", async () => {
    const ok = fake({});
    await expect(failFastWhenSaturated(ok.pool).query("SELECT 1")).resolves.toEqual([{ ok: 1 }]);
    const other = fake({ fail: () => Object.assign(new Error("deadlock"), { errno: 1213 }) });
    await expect(failFastWhenSaturated(other.pool).query("x")).rejects.toThrow("deadlock");
    // A cold wake's connect timeout is not a capacity refusal, so it is not turned into one.
    const cold = fake({ fail: () => Object.assign(new Error("connect ETIMEDOUT"), { errno: 45028, cause: Object.assign(new Error("timeout"), { errno: 45009 }) }) });
    await expect(failFastWhenSaturated(cold.pool).getConnection()).rejects.toThrow("connect ETIMEDOUT");
  });
});

describe("DatabaseBusyError mapping", () => {
  it("survives a unit of work, and a raw 1040 becomes it", () => {
    const busy = new DatabaseBusyError();
    expect(mapDatabaseError(busy)).toBe(busy);
    expect(mapDatabaseError(Object.assign(new Error("Too many connections"), { errno: 1040 }))).toBeInstanceOf(DatabaseBusyError);
  });
  it("answers 503 with its code on the workspace and import routes", () => {
    const busy = new DatabaseBusyError();
    expect(toWorkspaceErrorResponse(busy).status).toBe(503);
    expect(toWorkspaceErrorResponse(busy).body.error.code).toBe("DATABASE_BUSY");
    expect(toImportErrorResponse(busy).status).toBe(503);
  });
});
