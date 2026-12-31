import { UNTITLED_TEXT_LENGTH, untitledHint, type UntitledDocument } from "@/lib/untitled-hint";
import { batchesOf } from "@/shared/batches";
import { rememberOrigin } from "@/shared/error-origin";
import { IntegrityError, IntegrityViolationError } from "@/modules/knowledge/domain/errors";
import { importError } from "@/modules/sources/domain/import-errors";
import { ContentTooLargeError, DatabaseBusyError, WorkspaceBusyError } from "@/shared/domain/errors";
import type { DatabaseConnection } from "../pool";
import { insertBudget, PacketTooLargeError } from "../packet-limit";

export type DbRow = Record<string, unknown>;
export type QueryConnection = Pick<DatabaseConnection, "query">;

export function asDate(value: unknown): Date {
  if (value instanceof Date) return value;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new IntegrityError("Database returned an invalid timestamp.");
  return date;
}

export function asNullableDate(value: unknown): Date | null {
  return value === null || typeof value === "undefined" ? null : asDate(value);
}

export function asNumber(value: unknown, field: string): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0) throw new IntegrityError(`Database returned an invalid ${field}.`);
  return result;
}

export function asRequiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new IntegrityError(`Database returned an invalid ${field}.`);
  }
  return value;
}

export function asJsonObject(value: unknown, field: string): Record<string, unknown> {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new IntegrityError(`Database returned invalid ${field} JSON.`);
  }
  return parsed as Record<string, unknown>;
}

const INTEGRITY_CODES = ["ER_DUP_ENTRY", "ER_NO_REFERENCED_ROW_2", "ER_ROW_IS_REFERENCED_2", "ER_CHECK_CONSTRAINT_VIOLATED", "ER_NO_REFERENCED_ROW", "ER_CONSTRAINT_FAILED"];
const INTEGRITY_ERRNOS = [1062, 1452, 1451, 3819, 1216, 4025];

/**
 * Deadlock / lock wait timeout is retryable, not an internal error: the
 * transaction rolled back, so nothing changed and the same request can run
 * again. It is reported as WORKSPACE_BUSY for every caller; Apply maps it to
 * its own IMPORT_APPLY_RETRYABLE (design §17.3). `mariadb`'s `SqlError` sets both `errno`
 * (1213 / 1205) and the `code` string it derives from `errno`, but `code` falls
 * back to `"UNKNOWN"` when the errno is absent from the driver's table, so both
 * are matched here.
 */
const RETRYABLE_CODES = ["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"];
const RETRYABLE_ERRNOS = [1213, 1205];

/**
 * Defense-in-depth for source-provided values that slip past validation:
 * an over-long string fails the insert with ER_DATA_TOO_LONG and an
 * out-of-range temporal fails with ER_TRUNCATED_WRONG_VALUE_FOR_FIELD.
 * Both mean the request payload was invalid, so they map to a 400-level
 * import error whose message carries no driver internals.
 */
const DATA_BOUND_CODES = ["ER_DATA_TOO_LONG", "ER_TRUNCATED_WRONG_VALUE_FOR_FIELD"];
const DATA_BOUND_ERRNOS = [1406, 1292];

/**
 * A statement over max_allowed_packet: refused before sending (`PacketTooLargeError`), or by a server
 * that answers with an error rather than closing the connection (1153, or 1301 for a function result).
 * The writer is told how much fits, never asked to try the same thing again.
 */
const PACKET_ERRNOS = [1153, 1301];

export function mapDatabaseError(error: unknown): Error {
  const message = error instanceof Error ? error.message : "Database operation failed.";
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  const errno = typeof error === "object" && error !== null && "errno" in error ? Number(error.errno) : Number.NaN;
  if (error instanceof PacketTooLargeError || code === "ER_NET_PACKET_TOO_LARGE" || PACKET_ERRNOS.includes(errno)) {
    return error instanceof PacketTooLargeError ? error : new ContentTooLargeError();
  }
  if (error instanceof DatabaseBusyError || errno === 1040) return error instanceof DatabaseBusyError ? error : new DatabaseBusyError();
  if (RETRYABLE_CODES.includes(code) || RETRYABLE_ERRNOS.includes(errno)) {
    return new WorkspaceBusyError();
  }
  if (DATA_BOUND_CODES.includes(code) || DATA_BOUND_ERRNOS.includes(errno)) {
    return importError("INVALID_IMPORT_MANIFEST", "Import manifest contains a value that exceeds the database storage limit.");
  }
  if (INTEGRITY_CODES.includes(code) || INTEGRITY_ERRNOS.includes(errno)) {
    return new IntegrityViolationError();
  }
  const wrapped = new Error("Database operation failed.");
  wrapped.cause = { code, message };
  return rememberOrigin(wrapped, error);
}

export function affectedRows(result: unknown): number {
  if (typeof result !== "object" || result === null || !("affectedRows" in result)) return 0;
  return Number((result as { affectedRows: number }).affectedRows);
}

/**
 * Splits rows for multi-row INSERTs: at most `maxRows` a statement, and about `maxBytes` of
 * payload, a quarter of the server's max_allowed_packet (`insertBudget`). A single row larger than
 * that still goes alone, as a one-row insert always did.
 */
export function insertBatches<T>(items: readonly T[], bytesOf: (item: T) => number = () => 0, maxRows = 500, maxBytes = insertBudget()): T[][] {
  return batchesOf(items, maxRows, bytesOf, maxBytes);
}

/** One statement per `size` ids, well under MariaDB's placeholder limit; none at all for no ids. */
export async function readByIds<T>(ids: readonly string[], read: (placeholders: string, batch: string[]) => Promise<T[]>, size = 500): Promise<T[]> {
  const found: T[] = [];
  for (let start = 0; start < ids.length; start += size) {
    const batch = ids.slice(start, start + size);
    found.push(...await read(batch.map(() => "?").join(", "), batch));
  }
  return found;
}

/**
 * Rows for one UPDATE that gives each its own value. MariaDB looks a row up in the CASE from the top,
 * so the work grows with the square of the batch; 200 cost the least of 50, 100, 200 and 500.
 */
export const UPDATE_ROWS = 200;

/** `CASE id WHEN ? THEN ? … END`: each row's own value. The parameters are id, value, id, value, … */
export function caseById(rows: number): string {
  return `CASE id ${Array(rows).fill("WHEN ? THEN ?").join(" ")} END`;
}

/** `(?, ?, …), (?, ?, …)` for `rows` rows of `columns` parameters. */
export function valueRows(rows: number, columns: number): string {
  const row = `(${Array(columns).fill("?").join(", ")})`;
  return Array(rows).fill(row).join(", ");
}

/**
 * For a list row called "Untitled": the start of its text and when it was written, to tell it from the next one.
 * A titled document's text is never read (`untitled-hint.ts`). Expects the current revision as `r`.
 */
export const UNTITLED_COLUMNS = `CASE WHEN BINARY r.title = 'Untitled' THEN LEFT(r.markdown, ${UNTITLED_TEXT_LENGTH}) END AS untitled_text, r.created_at AS untitled_at`;

export function untitledOf(row: DbRow): { untitled?: UntitledDocument } {
  if (row.untitled_text === null || row.untitled_text === undefined) return {};
  return { untitled: { hint: untitledHint(String(row.untitled_text)), editedAt: asDate(row.untitled_at).toISOString() } };
}
