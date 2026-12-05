import type { Migration, MigrationReadConnection } from "./types";

const COMPLETED_AT = "JSON_VALUE(artifact_json, '$.completedAt')";
const field = (start: number, length: number) => `CAST(SUBSTRING(${COMPLETED_AT}, ${start}, ${length}) AS SIGNED)`;

/**
 * Artifact V1's completedAt (`YYYY-MM-DDTHH:MM:SS[.f{1,9}](Z|±HH:MM)`) as UTC epoch milliseconds, exactly as
 * `Date.parse` normalizes it for the search projection: fractions past the millisecond are truncated toward the
 * prior millisecond. Pure integer arithmetic (days-from-civil), because DATETIME cannot hold year 0000 with a
 * positive offset or 9999-12-31 with a negative one, and TO_DAYS is not defined before 1582.
 */
export function completedAtEpochMsSql(): string {
  const year = field(1, 4);
  const month = field(6, 2);
  const shiftedYear = `(${year} - (${month} <= 2))`;
  const era = `FLOOR(${shiftedYear} / 400)`;
  const yearOfEra = `(${shiftedYear} - ${era} * 400)`;
  const dayOfYear = `((153 * (${month} + IF(${month} > 2, -3, 9)) + 2) DIV 5 + ${field(9, 2)} - 1)`;
  const dayOfEra = `(${yearOfEra} * 365 + ${yearOfEra} DIV 4 - ${yearOfEra} DIV 100 + ${dayOfYear})`;
  const days = `(${era} * 146097 + ${dayOfEra} - 719468)`;
  const seconds = `(${field(12, 2)} * 3600 + ${field(15, 2)} * 60 + ${field(18, 2)})`;
  const offsetMinutes = `IF(RIGHT(${COMPLETED_AT}, 1) = 'Z', 0, IF(SUBSTRING(${COMPLETED_AT}, -6, 1) = '-', -1, 1) * ` +
    `(CAST(SUBSTRING(${COMPLETED_AT}, -5, 2) AS SIGNED) * 60 + CAST(SUBSTRING(${COMPLETED_AT}, -2, 2) AS SIGNED)))`;
  const millis = `IF(SUBSTRING(${COMPLETED_AT}, 20, 1) = '.', ` +
    `CAST(RPAD(REGEXP_SUBSTR(SUBSTRING(${COMPLETED_AT}, 21, 3), '^[0-9]+'), 3, '0') AS SIGNED), 0)`;
  return `((${days} * 86400 + ${seconds} - ${offsetMinutes} * 60) * 1000 + ${millis})`;
}

/** The exact Artifact V1 completedAt shape (`task-artifact.ts` ISO_INSTANT), as a MariaDB regular expression. */
const COMPLETED_AT_SHAPE = "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,9})?(Z|[+-][0-9]{2}:[0-9]{2})$";

/** Refuses, before any ledger row, when a stored revision has no completedAt the column could derive. */
export async function assertEveryRevisionHasCompletedAt(connection: MigrationReadConnection): Promise<void> {
  const rows = await connection.query<{ missing: unknown }[]>(
    `SELECT COUNT(*) AS missing FROM task_result_revisions
      WHERE ${COMPLETED_AT} IS NULL OR NOT (${COMPLETED_AT} REGEXP BINARY ?)`,
    [COMPLETED_AT_SHAPE],
  );
  const missing = Number(rows[0]?.missing ?? 0);
  if (missing > 0) {
    throw new Error(`Migration 038 refused: ${missing} task revision(s) have no Artifact V1 completedAt; repair them, then rerun the migration.`);
  }
}

/**
 * Completion time on each immutable task revision, derived by MariaDB from its own artifact
 * (2026-12-05 tasks page completion order design). A PERSISTENT generated column: computed for every
 * existing row by this ALTER, never written by the application, and so never a second source of truth
 * and never in need of a backfill. The legacy Tasks list sorts by it while task search is off.
 */
export const taskRevisionCompletedAtMigration: Migration = {
  version: 38,
  name: "task-revision-completed-at",
  statements: [
    `ALTER TABLE task_result_revisions
  ADD COLUMN completed_at_epoch_ms BIGINT SIGNED AS (${completedAtEpochMsSql()}) PERSISTENT,
  ADD CONSTRAINT ck_task_revisions_completed_at CHECK (completed_at_epoch_ms IS NOT NULL)`,
  ],
  beforeApply: assertEveryRevisionHasCompletedAt,
};
