import type { ImageOwner, ImagePage, ImagePlace, OwnImage, OwnImageRepository } from "@/modules/sources/ports/own-image-repository";
import { asDate, readByIds, type DbRow, type QueryConnection } from "./shared";

/** Uploads of one person (`uploaded_by`) in one Workspace. Files of synced folders have no uploader, so none of this touches them. */
export const OWN = `FROM knowledge_assets a
  JOIN knowledge_sources s ON s.id = a.source_id AND s.workspace_id = ? AND s.ownership = 'HUB_MANAGED'
  WHERE a.uploaded_by = ? AND a.mime_type = 'image/webp'`;
export const scope = ({ workspaceId, userId }: ImageOwner) => [workspaceId, userId];
const EPOCH = "'1970-01-01 00:00:00.000000'";
/** An upload, and the time its page is ordered by. */
export const image = (orderedBy: "created_at" | "last_used_at") => `a.id, a.created_at, TIMESTAMPDIFF(MICROSECOND, ${EPOCH}, a.${orderedBy}) AS at,
  JSON_VALUE(a.metadata, '$.width') AS width, JSON_VALUE(a.metadata, '$.height') AS height`;
/** Only what comes after a place, in this order. Its parameters are `placed(after)`. */
export const following = (orderedBy: "created_at" | "last_used_at", sign: "<" | ">") =>
  `AND a.${orderedBy} ${sign}= ${EPOCH} + INTERVAL ? MICROSECOND AND (a.${orderedBy} ${sign} ${EPOCH} + INTERVAL ? MICROSECOND OR a.id ${sign} ?)`;
export const placed = ({ at, id }: ImagePlace) => [at, at, id];

export const mapImage = (row: DbRow): OwnImage =>
  ({ id: String(row.id), width: Number(row.width), height: Number(row.height), uploadedAt: asDate(row.created_at) });
/** From one row more than asked for, which tells whether a further page exists. */
export function pageOf<Image>(rows: DbRow[], limit: number, map: (row: DbRow) => Image): ImagePage<Image> {
  const shown = rows.slice(0, limit);
  const last = shown.at(-1);
  return { images: shown.map(map), next: rows.length > limit && last ? { at: String(last.at), id: String(last.id) } : null };
}
/** Characters before and after an address: a description, its brackets and a title. */
const AROUND = 500;

export class MariaDbOwnImageRepository implements OwnImageRepository {
  constructor(private readonly connection: QueryConnection) {}

  async page(owner: ImageOwner, after: ImagePlace | null, limit: number) {
    const rows = await this.connection.query<DbRow[]>(
      `SELECT ${image("created_at")} ${OWN}
         ${after ? following("created_at", "<") : ""}
         AND NOT EXISTS (
           SELECT 1 FROM knowledge_sources elsewhere
           JOIN knowledge_assets newer ON newer.source_id = elsewhere.id AND newer.source_path_hash = a.source_path_hash
           WHERE elsewhere.workspace_id = s.workspace_id AND elsewhere.ownership = 'HUB_MANAGED' AND newer.uploaded_by = a.uploaded_by
             AND (newer.created_at > a.created_at OR (newer.created_at = a.created_at AND newer.id > a.id)))
       ORDER BY a.created_at DESC, a.id DESC LIMIT ?`,
      [...scope(owner), ...(after ? placed(after) : []), limit + 1],
    );
    return pageOf(rows, limit, mapImage);
  }

  async findSources(owner: ImageOwner, assetIds: readonly string[]) {
    const rows = await readByIds(assetIds, (places, batch) => this.connection.query<{ id: string; source_id: string }[]>(
      `SELECT a.id, a.source_id ${OWN} AND a.id IN (${places})`, [...scope(owner), ...batch]));
    return new Map(rows.map(row => [row.id, row.source_id]));
  }

  async passages(assetIds: readonly string[]) {
    const rows = await readByIds(assetIds, (places, batch) => this.connection.query<{ asset_id: string; passage: string }[]>(
      `SELECT shown.asset_id, SUBSTRING(r.markdown, GREATEST(1, LOCATE(CONCAT('/api/assets/', shown.asset_id), r.markdown) - ${AROUND}), ${2 * AROUND}) AS passage
       FROM (
         SELECT a.id AS asset_id, (
           SELECT newest.id FROM knowledge_revision_assets ra JOIN knowledge_revisions newest ON newest.id = ra.revision_id
           WHERE ra.asset_id = a.id ORDER BY newest.created_at DESC, newest.id DESC LIMIT 1) AS revision_id
         FROM knowledge_assets a WHERE a.id IN (${places})) shown
       JOIN knowledge_revisions r ON r.id = shown.revision_id`, batch));
    return new Map(rows.map(row => [row.asset_id, row.passage]));
  }
}
