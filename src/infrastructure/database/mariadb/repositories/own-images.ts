import type { ImageOwner, OwnImageRepository } from "@/modules/sources/ports/own-image-repository";
import { asDate, readByIds, type DbRow, type QueryConnection } from "./shared";

/** Uploads of one person (`uploaded_by`) in one Workspace. Files of synced folders have no uploader, so none of this touches them. */
const OWN = `FROM knowledge_assets a
  JOIN knowledge_sources s ON s.id = a.source_id AND s.workspace_id = ? AND s.ownership = 'HUB_MANAGED'
  WHERE a.uploaded_by = ? AND a.mime_type = 'image/webp'`;
const scope = ({ workspaceId, userId }: ImageOwner) => [workspaceId, userId];
const EPOCH = "'1970-01-01 00:00:00.000000'";
/** Characters before and after an address: a description, its brackets and a title. */
const AROUND = 500;

export class MariaDbOwnImageRepository implements OwnImageRepository {
  constructor(private readonly connection: QueryConnection) {}

  async page(owner: ImageOwner, after: { at: string; id: string } | null, limit: number) {
    // One more than asked for tells whether a further page exists.
    const rows = await this.connection.query<DbRow[]>(
      `SELECT a.id, a.created_at, TIMESTAMPDIFF(MICROSECOND, ${EPOCH}, a.created_at) AS at,
              JSON_VALUE(a.metadata, '$.width') AS width, JSON_VALUE(a.metadata, '$.height') AS height
       ${OWN}
         ${after ? `AND a.created_at <= ${EPOCH} + INTERVAL ? MICROSECOND AND (a.created_at < ${EPOCH} + INTERVAL ? MICROSECOND OR a.id < ?)` : ""}
         AND NOT EXISTS (
           SELECT 1 FROM knowledge_sources elsewhere
           JOIN knowledge_assets newer ON newer.source_id = elsewhere.id AND newer.source_path_hash = a.source_path_hash
           WHERE elsewhere.workspace_id = s.workspace_id AND elsewhere.ownership = 'HUB_MANAGED' AND newer.uploaded_by = a.uploaded_by
             AND (newer.created_at > a.created_at OR (newer.created_at = a.created_at AND newer.id > a.id)))
       ORDER BY a.created_at DESC, a.id DESC LIMIT ?`,
      [...scope(owner), ...(after ? [after.at, after.at, after.id] : []), limit + 1],
    );
    const shown = rows.slice(0, limit);
    const last = shown.at(-1);
    return {
      images: shown.map(row => ({ id: String(row.id), width: Number(row.width), height: Number(row.height), uploadedAt: asDate(row.created_at) })),
      next: rows.length > limit && last ? { at: String(last.at), id: String(last.id) } : null,
    };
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
