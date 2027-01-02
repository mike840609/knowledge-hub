import { ImageCheckTimeoutError } from "@/modules/sources/domain/image-use";
import type { ImageOwner, ImagePlace } from "@/modules/sources/ports/own-image-repository";
import type { UnusedImage, UnusedImageRepository } from "@/modules/sources/ports/unused-image-repository";
import { BYTES, following, image, mapImage, OWN, pageOf, placed, scope, UNUSED } from "./own-images";
import type { DbRow, QueryConnection } from "./shared";

/**
 * Where the Hub keeps text that somebody wrote, by primary key. Everything else long enough to hold an id is listed
 * with the reason in `tests/integration/image-cleanup.test.ts`, which fails for a column that is in neither list.
 */
export const KEPT_TEXT = [
  { table: "knowledge_revisions", key: ["id"], columns: ["markdown", "metadata"] },
  { table: "personal_items", key: ["user_id", "workspace_id", "item_key"], columns: ["payload"] },
  { table: "source_import_snapshot_entries", key: ["id"], columns: ["raw_markdown", "markdown", "metadata"] },
  { table: "task_result_revisions", key: ["id"], columns: ["artifact_json"] },
  { table: "document_review_comments", key: ["id"], columns: ["body"] },
  { table: "document_review_threads", key: ["id"], columns: ["anchor_json"] },
  { table: "feedback_reports", key: ["id"], columns: ["description"] },
];
/** MariaDB reports a max_statement_time interruption as errno 1969. */
const TIMEOUT_ERRNO = 1969;

const SELECT_UNUSED = `SELECT ${image("last_used_at")}, ${BYTES} AS bytes ${OWN} AND ${UNUSED}`;
const mapUnused = (row: DbRow): UnusedImage => ({ ...mapImage(row), bytes: Number(row.bytes) });
const places = (ids: readonly string[]) => ids.map(() => "?").join(", ");

/**
 * A pattern for any of these different ids that spells out what they share only once. Uploads of one time begin alike,
 * and a list of whole ids would be compared one by one at every place in a text that begins like them.
 */
function oneOf(ids: readonly string[], from = 0): string {
  const [first] = ids;
  if (ids.length === 1) return first.slice(from);
  let end = from;
  while (ids.every(id => id[end] === first[end])) end += 1;
  const next = [...new Set(ids.map(id => id[end]))];
  return `${first.slice(from, end)}(?:${next.map(character => oneOf(ids.filter(id => id[end] === character), end)).join("|")})`;
}

/** `(a, b, c) >= (?, ?, ?)`, in the form that finds its place by the primary key. */
function startingAt([column, ...rest]: string[]): string {
  return rest.length ? `(${column} > ? OR (${column} = ? AND ${startingAt(rest)}))` : `${column} >= ?`;
}
const start = (values: unknown[]) => values.flatMap((value, i) => (i < values.length - 1 ? [value, value] : [value]));

export class MariaDbUnusedImageRepository implements UnusedImageRepository {
  constructor(private readonly connection: QueryConnection) {}

  async find(owner: ImageOwner, after: ImagePlace | null, limit: number) {
    const rows = await this.connection.query<DbRow[]>(
      `${SELECT_UNUSED} ${after ? following("last_used_at", ">") : ""} ORDER BY a.last_used_at, a.id LIMIT ?`,
      [...scope(owner), ...(after ? placed(after) : []), limit + 1],
    );
    return pageOf(rows, limit, mapUnused);
  }

  /**
   * One pass through every place, in the order of its key. Each statement looks for any of the ids and stops at the
   * first text that holds one; the next starts at that text again, without this id, because it may hold more.
   */
  async mentioned(assetIds: readonly string[], seconds: number) {
    const until = performance.now() + seconds * 1000;
    const missing = new Set(assetIds);
    const found = new Set<string>();
    for (const { table, key, columns } of KEPT_TEXT) for (const column of columns) {
      let from: unknown[] | null = null;
      while (missing.size) {
        const row: DbRow | undefined = await this.firstMention(table, key, column, [...missing], from, (until - performance.now()) / 1000);
        if (!row) break;
        const id = String(row.found);
        // MariaDB could not search this text, so it may hold any of them.
        if (!missing.delete(id)) return new Set(assetIds);
        found.add(id);
        from = key.map(name => row[name]);
      }
    }
    return found;
  }

  private async firstMention(table: string, key: string[], column: string, ids: string[], from: unknown[] | null, seconds: number) {
    // To MariaDB a limit of 0 means none.
    if (!(seconds >= 0.001)) throw new ImageCheckTimeoutError();
    const pattern = `(?i)${oneOf(ids)}`;
    try {
      const rows = await this.connection.query<DbRow[]>(
        `SET STATEMENT max_statement_time=${seconds.toFixed(3)} FOR
         SELECT ${key.join(", ")}, LOWER(REGEXP_SUBSTR(${column}, ?)) AS found FROM ${table}
         WHERE ${column} IS NOT NULL AND (${column} REGEXP ?) IS NOT FALSE ${from ? `AND ${startingAt(key)}` : ""}
         ORDER BY ${key.join(", ")} LIMIT 1`, [pattern, pattern, ...(from ? start(from) : [])]);
      return rows[0];
    } catch (error) {
      if ((error as { errno?: number }).errno === TIMEOUT_ERRNO) throw new ImageCheckTimeoutError();
      throw error;
    }
  }

  async lockDrafts({ userId, workspaceId }: ImageOwner) {
    await this.connection.query("SELECT item_key FROM personal_items WHERE user_id = ? AND workspace_id = ? FOR UPDATE", [userId, workspaceId]);
  }

  async lock(owner: ImageOwner, assetIds: readonly string[]) {
    if (!assetIds.length) return [];
    // The index is named because MariaDB would rather read a small table whole, and a locking read waits for every row it passes.
    await this.connection.query(
      `SELECT a.id FROM knowledge_assets a FORCE INDEX (PRIMARY) WHERE a.id IN (${places(assetIds)}) AND a.uploaded_by = ? FOR UPDATE`,
      [...assetIds, owner.userId]);
    // A statement of its own sees what was committed while the one above waited.
    const rows = await this.connection.query<DbRow[]>(`${SELECT_UNUSED} AND a.id IN (${places(assetIds)})`, [...scope(owner), ...assetIds]);
    return rows.map(mapUnused);
  }

  async delete(owner: ImageOwner, assetIds: readonly string[]) {
    // The bytes and copies go with the image. Should a version refer to it after all, its foreign key refuses the whole statement.
    await this.connection.query(
      `DELETE a FROM knowledge_assets a FORCE INDEX (PRIMARY) WHERE a.id IN (${places(assetIds)}) AND a.uploaded_by = ?`, [...assetIds, owner.userId]);
  }
}
