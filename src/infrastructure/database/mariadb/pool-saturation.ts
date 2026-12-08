import type { Pool } from "mariadb";
import { DatabaseBusyError } from "@/shared/domain/errors";

/** How long, after the database refuses a connection, a process holding none answers at once. */
const WINDOW_MS = 10_000;

/** ER_CON_COUNT_ERROR, on the error itself or, for an acquire timeout, on the failure it gives up on. */
function refusedForCapacity(error: unknown): boolean {
  for (let current = error, depth = 0; typeof current === "object" && current !== null && depth < 3; depth++) {
    if ((current as { errno?: unknown }).errno === 1040) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * The driver retries a refused connection until its acquire timeout (35 s here, for a cold wake), so a
 * database at its connection cap leaves every page spinning that long before it fails. Once one acquire
 * has ended on ER_CON_COUNT_ERROR, a process that holds no connection at all (none in use, none idle to
 * queue for) answers the next ones at once with `DatabaseBusyError` (503) for a short window; then one
 * request tries again. A process that holds any connection still queues for it as before.
 * ponytail: the first request after a quiet spell still waits out the acquire timeout; a shorter probe would also cut a cold wake.
 */
export function failFastWhenSaturated(pool: Pool, now: () => number = Date.now): Pool {
  let until = 0;
  const watch = async <T>(run: () => Promise<T>): Promise<T> => {
    if (now() < until && pool.activeConnections() === 0 && pool.idleConnections() === 0) throw new DatabaseBusyError();
    try {
      return await run();
    } catch (error) {
      if (!refusedForCapacity(error)) throw error;
      until = now() + WINDOW_MS;
      throw new DatabaseBusyError();
    }
  };
  const query = pool.query.bind(pool) as (...args: unknown[]) => Promise<unknown>;
  const getConnection = pool.getConnection.bind(pool);
  (pool as unknown as { query: unknown }).query = (...args: unknown[]) => watch(() => query(...args));
  pool.getConnection = () => watch(getConnection);
  return pool;
}
