import mariadb, { type Pool, type PoolConnection } from "mariadb";
import type { DatabaseConfig } from "./config";
import { guardPool } from "./packet-limit";
import { failFastWhenSaturated } from "./pool-saturation";

/**
 * Transactions default to READ COMMITTED. Set once per connection rather than
 * before each transaction, which cost a round trip every time. A pool built
 * any other way must run this too, or its transactions fall back to the
 * server default (REPEATABLE READ).
 */
export const SESSION_ISOLATION_SQL = "SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED";

/**
 * The application mixes driver-written UTC dates with server-side
 * CURRENT_TIMESTAMP defaults, so the session has to agree with the driver's
 * `timezone: "Z"`. A deployed database whose host defaults to a local zone
 * would otherwise store offsets the app never intended.
 */
export const SESSION_UTC_SQL = "SET SESSION time_zone = '+00:00'";

export const SESSION_INIT_SQL: string[] = [SESSION_ISOLATION_SQL, SESSION_UTC_SQL];

/**
 * mariadb 3.5 converts DATETIME to and from Date in the Node process's own zone
 * and ignores `timezone` for it, so outside UTC every CURRENT_TIMESTAMP default
 * read back shifted by the local offset. Production's Node already runs in UTC;
 * this makes a developer's machine, tests and scripts do the same.
 * ponytail: process-wide; a typeCast plus Date-parameter conversion would scope it to the driver if anything else ever needs local time.
 */
export const PROCESS_TIME_ZONE = "UTC";

export function createDatabasePool(config: DatabaseConfig): Pool {
  process.env.TZ = PROCESS_TIME_ZONE;
  if (config.ssl && config.ssl.rejectUnauthorized === false) {
    console.warn("KM_DB_SSL=trust disables database certificate verification; use verify unless the endpoint cannot present a valid certificate.");
  }
  return failFastWhenSaturated(guardPool(mariadb.createPool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    connectionLimit: config.connectionLimit ?? 10,
    // Serverless: do not hold idle sockets open. Layerbase releases idle pooler
    // clients after five minutes and caps them per plan; 60 s keeps us well
    // below both, and a cold wake reconnects instead of failing.
    minimumIdle: 0,
    idleTimeout: 60,
    acquireTimeout: config.acquireTimeout ?? 10_000,
    connectTimeout: config.connectTimeout ?? 10_000,
    timezone: "Z",
    bigIntAsNumber: true,
    insertIdAsNumber: true,
    ssl: config.ssl,
    initSql: SESSION_INIT_SQL,
    // The driver pipelines concurrent commands on one connection by default.
    // A transaction that issues `Promise.all` queries then sends them before
    // the previous result arrives. Layerbase's pooled endpoint closes the
    // socket on that pattern (ER_SOCKET_UNEXPECTED_CLOSE), which surfaced as a
    // 500 on every workspace with at least one source. Serializing commands
    // keeps the same call sites working through a pooler; the affected reads
    // are a handful of small index probes.
    pipelining: false,
  })));
}

export type DatabaseConnection = PoolConnection;
