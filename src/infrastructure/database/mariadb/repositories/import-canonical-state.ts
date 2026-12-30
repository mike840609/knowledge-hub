import { stripLegacyMarkdownSourceIdentity } from "@/modules/sources/domain/markdown-source-identity";
import type { KnowledgeMetadata } from "@/modules/knowledge/domain/content";
import { fingerprintReconciliationContent } from "@/modules/sources/domain/reconciliation-fingerprint";
import { importError } from "@/modules/sources/domain/import-errors";
import type { CanonicalAssetState, CanonicalFolderState, CanonicalImportOutline, CanonicalImportState } from "@/modules/sources/domain/import-plan";
import type { ImportCanonicalStateRepository } from "@/modules/sources/ports/import-canonical-state-repository";
import { asNumber, type DbRow, type QueryConnection } from "./shared";

function jsonObject(value: unknown): Record<string, unknown> {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw importError("CANONICAL_STATE_INVALID", "Canonical metadata is not a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

export class MariaDbImportCanonicalStateRepository implements ImportCanonicalStateRepository {
  constructor(private readonly connection: QueryConnection) {}

  /** Every entry of the Source by path, folders apart from documents, and nothing missing that one of them needs. */
  private async entries(sourceId: string, contentColumns = ""): Promise<{ documentRows: DbRow[]; folders: CanonicalFolderState[] }> {
    const rows = await this.connection.query<DbRow[]>(
      `SELECT e.id AS entry_id, e.external_id, e.source_path, e.entry_type, e.status AS entry_status,
              e.document_id, e.tree_node_id,
              r.id AS revision_id, r.revision_no, r.title${contentColumns},
              t.node_type AS tree_node_type
       FROM source_entries e
       LEFT JOIN knowledge_documents d ON d.id=e.document_id AND d.source_id=e.source_id
       LEFT JOIN knowledge_revisions r ON r.id=d.current_revision_id AND r.document_id=d.id
       LEFT JOIN knowledge_tree_nodes t ON t.id=e.tree_node_id AND t.source_id=e.source_id
       WHERE e.source_id=?
       ORDER BY e.source_path, e.id`,
      [sourceId],
    );

    const seenPaths = new Set<string>();
    const documentRows: DbRow[] = [];
    const folders: CanonicalFolderState[] = [];
    for (const row of rows) {
      const sourcePath = String(row.source_path);
      if (seenPaths.has(sourcePath)) {
        throw importError("CANONICAL_PATH_CONFLICT", `Canonical source contains duplicate path: ${sourcePath}`);
      }
      seenPaths.add(sourcePath);
      const entryType = String(row.entry_type);
      if (entryType === "FOLDER") {
        if (row.tree_node_id === null || String(row.tree_node_type) !== "FOLDER") {
          throw importError("CANONICAL_STATE_INVALID", "Folder source entry is missing its folder tree node.");
        }
        folders.push({
          entryId: String(row.entry_id),
          treeNodeId: String(row.tree_node_id),
          sourcePath,
          status: String(row.entry_status) as "ACTIVE" | "ARCHIVED",
        });
        continue;
      }
      if (entryType !== "DOCUMENT" || row.document_id === null || row.tree_node_id === null || row.revision_id === null || String(row.tree_node_type) !== "DOCUMENT") {
        throw importError("CANONICAL_STATE_INVALID", "Document source entry is incomplete.");
      }
      documentRows.push(row);
    }
    return { documentRows, folders };
  }

  async outline(sourceId: string): Promise<CanonicalImportOutline> {
    const { documentRows, folders } = await this.entries(sourceId);
    const documents = documentRows.map((row) => ({
      documentId: String(row.document_id),
      sourcePath: String(row.source_path),
      currentRevision: { id: String(row.revision_id), revisionNo: asNumber(row.revision_no, "canonical revision"), title: String(row.title) },
    }));
    return { documents, folders };
  }

  async load(sourceId: string): Promise<CanonicalImportState> {
    const { documentRows, folders } = await this.entries(sourceId, ", r.markdown, r.metadata, r.content_hash");
    const documents = documentRows.map((row) => {
      const metadata = jsonObject(row.metadata) as KnowledgeMetadata;
      const markdown = String(row.markdown);
      return {
        entryId: String(row.entry_id),
        documentId: String(row.document_id),
        treeNodeId: String(row.tree_node_id),
        externalId: row.external_id === null ? null : String(row.external_id),
        sourcePath: String(row.source_path),
        status: String(row.entry_status) as "ACTIVE" | "ARCHIVED",
        currentRevision: {
          id: String(row.revision_id),
          revisionNo: asNumber(row.revision_no, "canonical revision"),
          title: String(row.title),
          markdown,
          metadata,
          contentHash: String(row.content_hash),
        },
        reconciliationFingerprint: fingerprintReconciliationContent({ markdown, metadata: stripLegacyMarkdownSourceIdentity(metadata) }),
      };
    });

    const assetRows = await this.connection.query<DbRow[]>(
      "SELECT id, source_path, source_path_hash, content_hash, mime_type, metadata FROM knowledge_assets WHERE source_id=? ORDER BY source_path, id",
      [sourceId],
    );
    const assets: CanonicalAssetState[] = assetRows.map((row) => ({
      id: String(row.id),
      sourcePath: String(row.source_path),
      sourcePathHash: String(row.source_path_hash),
      contentHash: row.content_hash === null ? null : String(row.content_hash),
      mimeType: row.mime_type === null ? null : String(row.mime_type),
      metadata: jsonObject(row.metadata),
    }));
    return { documents, folders, assets };
  }
}
