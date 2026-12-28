import { DatabaseBusyError } from "@/shared/domain/errors";

/** The pool gave up on finding a connection, or one was refused before it was opened. */
const CODES: ReadonlySet<unknown> = new Set(["ER_GET_CONNECTION_TIMEOUT", "ER_POOL_NO_CONNECTION", "ER_CONNECTION_TIMEOUT", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH"]);

/**
 * Whether work failed because no database connection could be had, so not one statement of it ran.
 * A connection lost on the way (`ECONNRESET`, a socket timeout) is not that: something was read first.
 */
export function noConnection(error: unknown): boolean {
  return error instanceof DatabaseBusyError || (typeof error === "object" && error !== null && CODES.has((error as { code?: unknown }).code));
}
